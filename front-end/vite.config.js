import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    fs: {
      allow: [
        fileURLToPath(new URL(".", import.meta.url)),
        fileURLToPath(new URL("../back-end/src/shared/eventTiming.js", import.meta.url)),
        fileURLToPath(new URL("../back-end/src/shared/interestCatalog.js", import.meta.url)),
      ],
    },
    proxy: {
      "/api": "http://localhost:5000",
      "/static": "http://localhost:5000",
    },
  },
});
