/**
 * Vite plugin — dev host for extension bundles.
 *
 * Mirrors the connections gateway: the host serves extensions to the web app
 * instead of the zem server. Files are read from ~/.zem/extensions (where the
 * desktop shell / CLI installs them) and served under /__zem/extensions/<id>/…,
 * the same path a static host or the Tauri shell exposes in production.
 *
 * JS is delegated to Vite's /@fs handler so a bundle's bare imports (react,
 * @zem-sh/pane, …) resolve to the app's own instances — pane and app share one
 * React and one paneRegistry. Relative asset requests (fonts, css) under the
 * same prefix resolve back through this gateway automatically.
 *
 * The plugin also exposes the install/uninstall endpoints the web app's
 * extension management calls (the desktop shell uses its own IPC commands):
 *
 *   POST /__zem/extensions/__install    { source, tag? }  → InstallResult
 *   POST /__zem/extensions/__uninstall  { id }            → {}
 *
 * The host owns that directory, so the browser never writes it itself.
 */
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import {
  CORE_REPOSITORY,
  installExtensionFromGithub,
  uninstallExtension,
  type InstallResult,
} from './extension-installer'

const GATEWAY_PATH = '/__zem/extensions'
const INSTALL_PATH = `${GATEWAY_PATH}/__install`
const UNINSTALL_PATH = `${GATEWAY_PATH}/__uninstall`

export function extensionsGatewayPlugin(extensionsDir: string, zemMajor: number): Plugin {
  const root = path.resolve(extensionsDir)

  // Coalesce concurrent installs of the same release (e.g. an impatient
  // double click); different extensions install independently.
  const installing = new Map<string, Promise<InstallResult>>()

  return {
    name: 'zem:extensions-gateway',
    apply: 'serve',
    transformIndexHtml(html) {
      const bridge = JSON.stringify({ baseUrl: `${GATEWAY_PATH}/`, installUrl: INSTALL_PATH, uninstallUrl: UNINSTALL_PATH })
      const script = `<script>window.__zemExtensions = ${bridge};</script>`
      return html.replace('</head>', `${script}\n</head>`)
    },
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        const [pathname, query] = (req.url ?? '').split('?')

        if (pathname === INSTALL_PATH) {
          if (req.method !== 'POST') {
            res.statusCode = 405
            res.setHeader('Allow', 'POST')
            res.end('Method not allowed')
            return
          }
          let body = ''
          req.on('data', chunk => { body += chunk })
          req.on('end', () => {
            let source = ''
            let tag: string | undefined
            try {
              const parsed = body ? JSON.parse(body) as { source?: string; tag?: string } : {}
              source = parsed.source?.trim() ?? ''
              tag = parsed.tag?.trim() || undefined
            } catch {
              res.statusCode = 400
              res.end('invalid JSON body')
              return
            }
            if (!source) {
              res.statusCode = 400
              res.end('missing source')
              return
            }
            // Only the core release is pinned to the app's major version.
            const major = source === CORE_REPOSITORY ? zemMajor : undefined
            const key = `${source}@${tag ?? ''}`
            if (!installing.has(key)) {
              installing.set(
                key,
                installExtensionFromGithub({ extensionsDir: root, source, tag, major })
                  .finally(() => installing.delete(key)),
              )
            }
            installing.get(key)!
              .then((result) => {
                res.statusCode = 200
                res.setHeader('Content-Type', 'application/json')
                res.end(JSON.stringify(result))
              })
              .catch((error: unknown) => {
                res.statusCode = 500
                res.setHeader('Content-Type', 'text/plain; charset=utf-8')
                res.end(error instanceof Error ? error.message : String(error))
              })
          })
          return
        }

        if (pathname === UNINSTALL_PATH) {
          if (req.method !== 'POST') {
            res.statusCode = 405
            res.setHeader('Allow', 'POST')
            res.end('Method not allowed')
            return
          }
          let body = ''
          req.on('data', chunk => { body += chunk })
          req.on('end', () => {
            let id = ''
            try {
              const parsed = body ? JSON.parse(body) as { id?: string } : {}
              id = parsed.id?.trim() ?? ''
            } catch {
              res.statusCode = 400
              res.end('invalid JSON body')
              return
            }
            if (!id) {
              res.statusCode = 400
              res.end('missing id')
              return
            }
            uninstallExtension(root, id)
              .then(() => {
                res.statusCode = 200
                res.setHeader('Content-Type', 'application/json')
                res.end('{}')
              })
              .catch((error: unknown) => {
                res.statusCode = 500
                res.setHeader('Content-Type', 'text/plain; charset=utf-8')
                res.end(error instanceof Error ? error.message : String(error))
              })
          })
          return
        }

        if (pathname !== GATEWAY_PATH && !pathname.startsWith(`${GATEWAY_PATH}/`)) {
          return next()
        }
        const target = path.resolve(root, `.${decodeURIComponent(pathname.slice(GATEWAY_PATH.length))}`)
        // Never serve outside the extensions directory.
        if (target !== root && !target.startsWith(root + path.sep)) {
          res.statusCode = 403
          res.end('Forbidden')
          return
        }
        // Hand off to Vite's /@fs transform (shares the app runtime in dev).
        req.url = `/@fs${target}${query ? `?${query}` : ''}`
        next()
      })
    },
  }
}
