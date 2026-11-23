/**
 * Vite plugin — injects `window.__zemConnections` into the served HTML so the
 * web client sees the same server list as the CLI (shared connections.json).
 *
 * This mirrors what the Tauri shell does in setup() (eval) and what a static
 * web server would do with a `<script>` tag: the host injects connections
 * before the React app mounts; the web app only reads the bridge.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
var CONNECTIONS_PATH = path.join(homedir(), '.zem', 'connections.json');
function readConnectionsJson() {
    try {
        var raw = readFileSync(CONNECTIONS_PATH, 'utf8').trim();
        if (!raw)
            return '';
        // Validate it parses before injecting.
        JSON.parse(raw);
        return raw;
    }
    catch (_a) {
        return '';
    }
}
export function connectionsInjectPlugin() {
    return {
        name: 'zem:inject-connections',
        apply: 'serve',
        transformIndexHtml: function (html) {
            var connections = readConnectionsJson();
            if (!connections)
                return html;
            var script = "<script>window.__zemConnections = ".concat(connections, ";</script>");
            return html.replace('</head>', "".concat(script, "\n</head>"));
        },
        // Dev endpoint so the web client can re-read connections.json on demand
        // (keeps it in sync when the CLI adds/removes connections while the app
        // is open). Reads the file fresh on every request.
        configureServer: function (server) {
            server.middlewares.use('/__zem/connections', function (_req, res) {
                var connections = readConnectionsJson();
                if (!connections) {
                    res.statusCode = 404;
                    res.end('Not found');
                    return;
                }
                res.setHeader('Content-Type', 'application/json');
                res.end(connections);
            });
        },
    };
}
