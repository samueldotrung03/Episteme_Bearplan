import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// Production: `npm run build` writes dist/, which the FastAPI service serves on 127.0.0.1:8765.
// Development: `npm run dev` serves on 127.0.0.1:5173 and proxies /api to a running service.
// changeOrigin stays false so the service's same-origin check sees matching Host and Origin.
export default defineConfig({
  // Tailwind v4 serves only the Liquid Glass kit (src/glass.css); app screens keep their own CSS.
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": decodeURIComponent(new URL("./src", import.meta.url).pathname) } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: "http://127.0.0.1:8765", changeOrigin: false },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test-setup.ts"],
  },
});
