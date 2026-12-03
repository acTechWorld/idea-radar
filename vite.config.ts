import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import istanbul from "vite-plugin-istanbul";

export default defineConfig({
  plugins: [
    react(),
    ...(process.env.VITE_COVERAGE
      ? [istanbul({
          include: ["src/domain.ts"],
          exclude: ["node_modules/**", "cypress/**"],
          extension: [".js", ".ts", ".tsx"],
          requireEnv: false,
          cypress: true,
        })]
      : []),
  ],
  server: {
    allowedHosts: ["mac-mini-de-antoine.tail6086c9.ts.net"],
    proxy: {
      "/api": "http://localhost:8000",
    },
  },
});
