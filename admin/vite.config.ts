import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig(({ command }) => ({
  base: command === "build" ? "/admin/" : "/",
  define: {
    "import.meta.env.VITE_COLOCATED_ADMIN": JSON.stringify(
      process.env.VITE_COLOCATED_ADMIN ?? (command === "build" ? "true" : "false"),
    ),
  },
  plugins: [react()],
  server: { port: 5173, proxy: { "/api": "http://localhost:4000", "/health": "http://localhost:4000" } },
  test: { environment: "jsdom", setupFiles: ["./src/test-setup.ts"] },
}));
