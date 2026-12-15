import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  base: command === "build" ? "/admin/" : "/",
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:4000", "/health": "http://localhost:4000", "/images": "http://localhost:3000" } },
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"] },
}));
