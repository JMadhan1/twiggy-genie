import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In dev the web app runs on :5173 and proxies API/MCP calls to the server on
// :8080. In prod the server serves the built app, so these proxies are unused.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:8080", changeOrigin: true },
      "/mcp": { target: "http://localhost:8080", changeOrigin: true },
      "/health": { target: "http://localhost:8080", changeOrigin: true },
    },
  },
  build: { outDir: "dist" },
});
