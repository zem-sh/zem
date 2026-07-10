import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path"
import tailwindcss from "@tailwindcss/vite"

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss()
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "@zem/proto": path.resolve(__dirname, "../../gen"),
      "@zem/lib/connect-client": path.resolve(__dirname, "./src/lib/connect-client"),
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    proxy: {
      '/zem.ZemService': {
        target: 'http://127.0.0.1:50051',
        changeOrigin: true,
      },
    },
  },
});
