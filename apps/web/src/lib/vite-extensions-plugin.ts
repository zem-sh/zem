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
 * The plugin also exposes `POST /__zem/extensions/__install`, which downloads
 * the core extension from GitHub into the extensions dir. The host owns that
 * directory, so the browser cannot install it itself; the web app calls this
 * endpoint (Tauri uses its own IPC command instead).
 */
import path from 'node:path'
import type { Plugin, ViteDevServer } from 'vite'
import { installCoreExtension } from './install-core-extension'

const GATEWAY_PATH = '/__zem/extensions'
const INSTALL_PATH = `${GATEWAY_PATH}/__install`

export function extensionsGatewayPlugin(extensionsDir: string, zemMajor: number): Plugin {
  const root = path.resolve(extensionsDir)

  // Coalesce concurrent installs (e.g. an impatient double click).
  let installing: Promise<{ version: string; files: number }> | null = null

  return {
    name: 'zem:extensions-gateway',
    apply: 'serve',
    transformIndexHtml(html) {
      const bridge = JSON.stringify({ baseUrl: `${GATEWAY_PATH}/`, installUrl: INSTALL_PATH })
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
          installing ??= installCoreExtension(root, zemMajor).finally(() => {
            installing = null
          })
          installing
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
