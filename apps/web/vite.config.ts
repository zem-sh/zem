import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path"
import tailwindcss from "@tailwindcss/vite"
import { fileURLToPath } from 'node:url'

const __dirname_var = path.dirname(fileURLToPath(import.meta.url))
const workspaceRoot = path.resolve(__dirname_var, '..', '..')

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss()
  ],
  define: {
    __ZEM_WORKSPACE_ROOT__: JSON.stringify(workspaceRoot),
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@zem/lib/api-client": path.resolve(__dirname, "./src/lib/api-client"),
    },
  },
  clearScreen: false,
  build: {
    // These are resolved at runtime through the import map in index.html
    // (shared with dynamically loaded pane extensions), so they must not be
    // bundled into the app output.
    rollupOptions: {
      external: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "@zem/pane"],
    },
  },
  server: {
    port: 1420,
    strictPort: true,
  },
});
