import { readFile } from "node:fs/promises";
import { createServer as createListener } from "node:http";
import { fileURLToPath } from "node:url";
import { createServer, normalizePath, type Plugin } from "vite";
import { FIXTURE_PATH } from "./browser-console.js";
import { oneOriginRedirect } from "./preview-plugins.js";

// Test support: the pages served from their sources in front of a console on this machine
// (`pnpm dev`). Vite's development server answers at the one address a browser opens, with the
// package read from its sources and the pages changing as those do, and sends what the console
// answers itself, the API with the event stream and the plugins' frames, signing in, the probes
// and the fixture's sign-in, on to the console listening behind it, which knows that address as
// its own (`pagesAt`); but for the stylesheet a plugin's frame reads, answered here from the
// sources as the pages' own is. The web app's own configuration stays what a custom console copies: what
// is of this repository alone, the package's sources beside the app and the page that shows
// every part by itself (`/parts`), is said here. Not compiled.

/** The web app's configuration: the page and its plugins. */
const WEB_CONFIG = fileURLToPath(new URL("../../web/vite.config.ts", import.meta.url));

/** The package's sources, which the pages are read from in place of what the package built. */
const PACKAGE_SOURCE = normalizePath(
  fileURLToPath(new URL("../../../../packages/console/src", import.meta.url)),
);

/**
 * What the console answers itself, by how the path begins: the API with the plugins' frames and
 * the event stream, signing in, the probes, and the fixture's sign-in. Every other path is a
 * page, which routes in the browser. The first four are the ones the web app's configuration
 * sends to an `api` role, named as it names them so that these take their place.
 */
export const CONSOLE_PATHS: readonly string[] = [
  "/api",
  "/auth",
  "/healthz",
  "/readyz",
  FIXTURE_PATH,
];

/** Where every part of the pages is shown by itself (`web/parts.html`): a page of this server alone. */
export const PARTS_PATH = "/parts";

/**
 * The page of this server's own a request asks for, as the file Vite reads and transforms, with
 * what the address asks kept: the parts' page at `/parts` and `/parts/`. Nothing for every other
 * path, which is the console's to route.
 */
export function ownPage(url: string): string | undefined {
  const at = url.indexOf("?");
  const path = at < 0 ? url : url.slice(0, at);
  if (path !== PARTS_PATH && path !== `${PARTS_PATH}/`) {
    return undefined;
  }
  return `${PARTS_PATH}.html${at < 0 ? "" : url.slice(at)}`;
}

/**
 * Where a plugin's frame reads the console's stylesheet (docs/specs/plugins/the-frame.md, "The
 * frame").
 */
export const FRAME_STYLESHEET_PATH = "/api/v1/plugin-runtime/console.css";

/**
 * The console's stylesheet as its sources have it now: the manifest's imports, each replaced by
 * the file it names, as the package's build joins them (ADR-0106). The console behind the pages
 * answers the one that was built when it started; a frame is given this one, so that a rule
 * changed in a part shows in a plugin's page when the page is opened again, with no restart.
 */
export async function frameStylesheet(stylesDir: string): Promise<string> {
  const manifest = await readFile(`${stylesDir}/console.css`, "utf8");
  const names = [...manifest.matchAll(/^@import "\.\/([\w/-]+\.css)";$/gm)].map(
    (match) => match[1] ?? "",
  );
  const files = await Promise.all(
    names.map(async (name) => `/* ${name} */\n${await readFile(`${stylesDir}/${name}`, "utf8")}`),
  );
  return files.join("\n");
}

/** Answers a frame's stylesheet from the sources, with the headers the console answers it under but for how long it is kept. */
const frameStyles: Plugin = {
  name: "console:frame-styles",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = request.url ?? "/";
      const at = url.indexOf("?");
      if (request.method !== "GET" || (at < 0 ? url : url.slice(0, at)) !== FRAME_STYLESHEET_PATH) {
        next();
        return;
      }
      frameStylesheet(`${PACKAGE_SOURCE}/styles`).then(
        (css) => {
          response.writeHead(200, {
            "content-type": "text/css; charset=utf-8",
            "cache-control": "no-store",
            "cross-origin-resource-policy": "cross-origin",
            "access-control-allow-origin": "*",
            "x-content-type-options": "nosniff",
          });
          response.end(css);
        },
        // The sources could not be read as they stand: the console's built one is better than none.
        () => next(),
      );
    });
  },
};

export interface LivePagesOptions {
  /** The port a browser opens, on the loopback. */
  readonly port: number;
  /** Where the console behind it listens: `http://127.0.0.1:<port>`. */
  readonly console: string;
}

export interface LivePages {
  /** The one address of the pages and of the console behind them. */
  readonly origin: string;
  /** Stops serving the pages; the console behind them is ended by whoever started it. */
  close(): Promise<void>;
}

/** A browser that came by another of the machine's names goes on at the one origin. */
const oneOrigin = (origin: string): Plugin => ({
  name: "console:one-origin",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const there = oneOriginRedirect(request.headers.host, origin, request.url ?? "/");
      if (there === undefined) {
        next();
        return;
      }
      response.writeHead(307, { location: there, "cache-control": "no-store" });
      response.end();
    });
  },
});

/**
 * The parts' page, a second page beside the console's: named here, before Vite looks for a file,
 * so that Vite serves it as it serves the console's page, transformed, with its script and the
 * reloading. The build never reads it: its input is the console's page alone.
 */
const ownPages: Plugin = {
  name: "console:own-pages",
  configureServer(server) {
    server.middlewares.use((request, _response, next) => {
      const page = ownPage(request.url ?? "/");
      if (page !== undefined) {
        request.url = page;
      }
      next();
    });
  },
};

/**
 * Starts the pages at `http://127.0.0.1:<port>`. Vite runs as the middleware of a listener made
 * here, not as a server of its own: one of its own ends the whole process when its input ends,
 * as the input of a process started in the background does at once, and the console's database
 * would then be left behind.
 */
export async function startLivePages(options: LivePagesOptions): Promise<LivePages> {
  const origin = `http://127.0.0.1:${options.port}`;
  const listener = createListener();
  const vite = await createServer({
    configFile: WEB_CONFIG,
    clearScreen: false,
    logLevel: "warn",
    plugins: [oneOrigin(origin), ownPages, frameStyles],
    // The package from its sources, so that a component or a rule of the stylesheet changed
    // there shows in the page at once; a build reads what the package built, as whoever
    // installs it does.
    resolve: {
      alias: [
        { find: /^@skillcdn\/console$/, replacement: `${PACKAGE_SOURCE}/index.ts` },
        {
          find: /^@skillcdn\/console\/console\.css$/,
          replacement: `${PACKAGE_SOURCE}/styles/console.css`,
        },
      ],
      // The package's sources name React from the package's own folder: one copy still.
      dedupe: ["react", "react-dom"],
    },
    server: {
      middlewareMode: { server: listener },
      // The reloading speaks over the same listener: one port, one origin.
      ws: { server: listener },
      // The host the browser named stays on the request: the console answers as that origin.
      proxy: Object.fromEntries(
        CONSOLE_PATHS.map((prefix) => [prefix, { target: options.console, changeOrigin: false }]),
      ),
    },
  });
  listener.on("request", vite.middlewares);
  try {
    await new Promise<void>((resolve, reject) => {
      listener.once("error", reject);
      listener.listen(options.port, "127.0.0.1", () => {
        listener.off("error", reject);
        resolve();
      });
    });
  } catch (error) {
    await vite.close().catch(() => undefined);
    throw new Error(`the pages could not be served at ${origin}`, { cause: error });
  }
  return {
    origin,
    async close() {
      await vite.close();
      // The event stream and the reloading keep their connections open: ended here.
      listener.closeAllConnections();
      await new Promise<void>((resolve) => {
        listener.close(() => resolve());
      });
    },
  };
}
