var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from 'node:url';
import { connectionsInjectPlugin } from './src/lib/vite-connections-plugin';
import { extensionsGatewayPlugin } from './src/lib/vite-extensions-plugin';
import { isSharedExternal, SHARED_SPECS } from '../../scripts/shared-runtime.mjs';
var __dirname_var = path.dirname(fileURLToPath(import.meta.url));
var workspaceRoot = path.resolve(__dirname_var, '..', '..');
// The dev host installs the core extension from the release matching this
// client's major version (same rule as the server/desktop installers).
var zemMajor = Number.parseInt(JSON.parse(readFileSync(path.join(__dirname_var, 'package.json'), 'utf8')).version, 10) || 0;
// Core extension bundles live in ~/.zem/extensions (installed by the host from
// github.com/zem-sh/base). The dev gateway plugin serves that dir under
// /__zem/extensions/*, delegating JS to Vite's /@fs transform; the shared-runtime
// plugin below redirects the bundle's bare externals to the app's own instances,
// so pane and app share one React, one paneRegistry, and the bundle adds no new
// deps for the optimizer to discover.
var extensionsDir = path.join(homedir(), '.zem', 'extensions');
var APP_MAIN = path.resolve(__dirname, 'src/main.tsx');
/** Resolves host-provided shared packages (react, codemirror, zustand, …) from
 *  the app root so pane bundles share the exact modules the app uses. */
function sharedRuntimePlugin() {
    return {
        name: 'zem-shared-runtime',
        resolveId: function (source) {
            if (!isSharedExternal(source))
                return null;
            return this.resolve(source, APP_MAIN, { skipSelf: true });
        },
    };
}
// https://vite.dev/config/
export default defineConfig({
    plugins: [
        react(),
        tailwindcss(),
        connectionsInjectPlugin(),
        extensionsGatewayPlugin(extensionsDir, zemMajor),
        sharedRuntimePlugin(),
    ],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
            "@zem/lib/api-client": path.resolve(__dirname, "./src/lib/api-client"),
        },
    },
    optimizeDeps: {
        // Pre-bundle the shared runtime so pane bundles never trigger lazy
        // dependency discovery (which would full-reload the page).
        //
        // @zem-sh/pane and @zem-sh/ui are linked workspace packages: prebundling
        // them freezes the source in the dep-optimizer cache, so edits would keep
        // serving the stale prebundle. Let Vite serve them as source instead — the
        // app imports them at boot, so loading an extension adds no new discovery,
        // and app + extension still resolve the same module instance.
        //
        // The host bridge packages are only reached through dynamic imports, so
        // Vite's startup scan misses them; without this, the first `invoke()`
        // resolves to an unoptimized URL (HTTP 504) and the desktop app loses its
        // config, connection and dialog bridge until the dev server restarts.
        include: __spreadArray(__spreadArray([], SHARED_SPECS.filter(function (spec) { return spec !== '@zem-sh/pane' && spec !== '@zem-sh/ui'; }), true), [
            '@tauri-apps/api/core',
            '@tauri-apps/plugin-dialog',
            '@tauri-apps/plugin-notification',
        ], false),
        // Discovery can still pre-bundle the linked workspace packages even when
        // they are left out of `include` (freezing stale source in the cache), so
        // exclude them explicitly.
        exclude: ['@zem-sh/pane', '@zem-sh/ui'],
    },
    clearScreen: false,
    build: {
        // These are resolved at runtime through the import map in index.html
        // (shared with dynamically loaded pane extensions), so they must not be
        // bundled into the app output.
        rollupOptions: {
            external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@zem-sh/pane"],
        },
    },
    server: {
        port: 1420,
        strictPort: true,
        fs: {
            allow: [workspaceRoot, extensionsDir],
        },
    },
});
