import type { Server } from "node:http";
import type { Socket } from "node:net";
import { type HttpBindings, serve } from "@hono/node-server";
import type { Logger } from "../logger.js";
import { readyForNext } from "./unread-body.js";

/** How often a server that closes looks for connections with nothing under way on them. */
const LOOK_AGAIN_MS = 250;

export interface ServerOptions {
  readonly fetch: Parameters<typeof serve>[0]["fetch"];
  readonly host: string;
  /** `0` lets the system pick one, for tests. */
  readonly port: number;
  readonly keepAliveMs: number;
  readonly requestTimeoutMs: number;
  readonly logger: Logger;
}

export interface RunningServer {
  /** The port actually listened on. */
  readonly port: number;
  /**
   * Stops accepting, lets requests in flight finish and closes each connection once nothing is
   * under way on it. Resolves once every one is gone, or once the grace period is `over` and what
   * is still open has been cut off.
   */
  close(over: AbortSignal): Promise<void>;
}

/** Listens, and resolves once it does; rejects when the port cannot be taken. */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { logger } = options;
  const server = serve({
    fetch: async (request, env) => {
      try {
        return await options.fetch(request, env);
      } finally {
        // It speaks HTTP/1.1, whatever else the adapter could be made to.
        const { incoming, outgoing } = env as HttpBindings;
        await readyForNext(incoming, outgoing);
      }
    },
    hostname: options.host,
    port: options.port,
    serverOptions: {
      // A proxy in front reuses idle connections. If this side closes them first, the proxy
      // now and then sends a request into a connection that is already gone.
      keepAliveTimeout: options.keepAliveMs,
      requestTimeout: options.requestTimeoutMs,
      headersTimeout: Math.min(options.requestTimeoutMs, 60_000),
    },
  }) as Server;
  const sockets = new Set<Socket>();
  server.on("connection", (socket) => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
  });
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
  const address = server.address();
  const port = typeof address === "object" && address !== null ? address.port : options.port;

  return {
    port,
    close: (over) =>
      new Promise<void>((resolve) => {
        // Whatever is still open when the grace period ends is cut off.
        const force = (): void => {
          logger.warn("grace period over; closing open connections");
          server.closeAllConnections();
        };
        over.addEventListener("abort", force, { once: true });
        // A connection whose answer is under way now is idle once that is out, and is kept for a
        // next request then: nothing but another look closes it before the grace is over. One
        // that was opened ahead of use and has sent nothing by then is closed here as well: to
        // the server it is busy, with a request to come.
        const again = setInterval(() => {
          server.closeIdleConnections();
          for (const socket of sockets) {
            if (socket.bytesRead === 0) {
              socket.destroy();
            }
          }
        }, LOOK_AGAIN_MS);
        server.close(() => {
          clearInterval(again);
          over.removeEventListener("abort", force);
          resolve();
        });
        server.closeIdleConnections();
        if (over.aborted) {
          force();
        }
      }),
  };
}
