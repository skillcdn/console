import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import consolePages from "./vite.config.js";

/** Where the `api` role listens by default, as `vite.config.ts` has it. */
const API_URL = "http://127.0.0.1:11199";

// The front door's own pages (ADR-0367), added to web/dist beside the console's by a build of
// their own, run after it: what a console's pages load is the same whether or not there are such
// pages, and what the front door's load is theirs alone.
export default defineConfig({
  ...consolePages,
  server: {
    ...consolePages.server,
    // What the console's own pages send to a running `api`, and the front door's routes with it.
    proxy: {
      ...consolePages.server?.proxy,
      "/front": { target: API_URL, changeOrigin: false },
      "/operator/v1": { target: API_URL, changeOrigin: false },
    },
  },
  build: {
    ...consolePages.build,
    emptyOutDir: false,
    rollupOptions: { input: fileURLToPath(new URL("front.html", import.meta.url)) },
  },
});
