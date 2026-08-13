/**
 * Vite plugin — injects `window.__zemConnections` into the served HTML so the
 * web client sees the same server list as the CLI (shared connections.json).
 *
 * This mirrors what the Tauri shell does in setup() (eval) and what a static
 * web server would do with a `<script>` tag: the host injects connections
 * before the React app mounts; the web app only reads the bridge.
 */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'

const CONNECTIONS_PATH = path.join(homedir(), '.zem', 'connections.json')

function readConnectionsJson(): string {
  try {
    const raw = readFileSync(CONNECTIONS_PATH, 'utf8').trim()
    if (!raw) return ''
    // Validate it parses before injecting.
    JSON.parse(raw)
    return raw
  } catch {
    return ''
  }
}

export function connectionsInjectPlugin(): Plugin {
  return {
    name: 'zem:inject-connections',
    apply: 'serve',
    transformIndexHtml(html) {
      const connections = readConnectionsJson()
      if (!connections) return html
      const script = `<script>window.__zemConnections = ${connections};</script>`
      return html.replace('</head>', `${script}\n</head>`)
    },
    // Dev endpoint so the web client can re-read connections.json on demand
    // (keeps it in sync when the CLI adds/removes connections while the app
    // is open). Reads the file fresh on every request.
    configureServer(server) {
      server.middlewares.use('/__zem/connections', (_req, res) => {
        const connections = readConnectionsJson()
        if (!connections) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(connections)
      })
    },
  }
}
