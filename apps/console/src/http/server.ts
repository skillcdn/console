import type { Server } from "node:http";
import { type HttpBindings, serve } from "@hono/node-server";
import type { Logger } from "../logger.js";
import { createConnections } from "./connections.js";
import { readyForNext } from "./unread-body.js";

export interface ServerOptions {
  readonly fetch: Parameters<typeof serve>[0]["fetch"];
  readonly host: string;
  /** `0` lets the system pick one, for tests. */
  readonly port: number;
  readonly keepAliveMs: number;
  readonly requestTimeoutMs: number;
  readonly logger: Logger;
  /** How long the rest of a body that nobody read is let go by, for tests. */
  readonly letGoMs?: number | undefined;
  /** How long an answer has to arrive that was sent whole, for tests. */
  readonly arrivesWithinMs?: number | undefined;
  /** How long an answer may stand with nothing of it taken, for tests. */
  readonly stillAfterMs?: number | undefined;
}

export interface RunningServer {
  /** The port actually listened on. */
  readonly port: number;
  /**
   * Stops accepting, lets requests in flight finish and ends each connection once nothing is
   * under way on it. Resolves once every one is gone, or once the grace period is `over` and what
   * is still open has been cut off.
   */
  close(over: AbortSignal): Promise<void>;
  /** How many connections are open. */
  readonly open: number;
}

/** Listens, and resolves once it does; rejects when the port cannot be taken. */
export async function startServer(options: ServerOptions): Promise<RunningServer> {
  const { logger } = options;
  const connections = createConnections(options);
  const server = serve({
    fetch: async (request, env) => {
      // It speaks HTTP/1.1, whatever else the adapter could be made to.
      const { incoming, outgoing } = env as HttpBindings;
      if (!connections.takes(outgoing)) {
        return new Response(null, { status: 503 });
      }
      try {
        return await options.fetch(request, env);
      } finally {
        await readyForNext(incoming, outgoing, options.letGoMs);
        connections.ahead(outgoing);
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
      ServerResponse: connections.Answer,
    },
  }) as Server;
  server.on("connection", connections.keep);
  // Node takes down what it calls idle as its server begins to close, an answer that is still
  // being sent among it.
  server.closeIdleConnections = () => undefined;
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
          connections.cut();
        };
        over.addEventListener("abort", force, { once: true });
        server.close(() => {
          over.removeEventListener("abort", force);
          resolve();
        });
        connections.close();
        if (over.aborted) {
          force();
        }
      }),
    get open() {
      return connections.open;
    },
  };
}
