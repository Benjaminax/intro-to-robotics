import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

declare const process:
  | { env?: Record<string, string | undefined> }
  | undefined;

const backendHttp = process?.env?.VITE_BACKEND_HTTP || "http://127.0.0.1:8000";
const backendWs = process?.env?.VITE_BACKEND_WS || "ws://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy: {
      "/api": {
        target: backendHttp,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
      "/ws": {
        target: backendWs,
        ws: true,
        changeOrigin: true,
      },
    },
  },
  preview: {
    host: true,
    port: 5173,
    allowedHosts: true,
  },
});
