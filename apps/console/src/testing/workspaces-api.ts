import { EventEmitter } from "node:events";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { connect } from "node:net";
import { pino } from "pino";
import type { WorkspacesConfig } from "../config/config.js";
import { shutdownSignal } from "../stop.js";
import { runWorkspacesApi, type WorkspacesApiOptions } from "../tenancy/serve.js";

// Test support: the `api` role of a deployment that holds several workspaces (ADR-0361), run in
// the test's process on a port the system picks, and a client that names the host it asks: a
// workspace is found by nothing else. Not compiled.

export interface Answered {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  readonly text: string;
  /** The body as it came: what a picture is compared by. */
  readonly bytes: Buffer;
  /** The body read as JSON. */
  json(): unknown;
}

export interface AskInit {
  readonly method?: string | undefined;
  /** Headers beside `Host`; one named here is sent as it is. */
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly body?: string | Uint8Array | undefined;
}

/** A stream held open: what came so far, and its end. */
export interface OpenStream {
  readonly status: number;
  readonly headers: IncomingHttpHeaders;
  /** What the stream sent until now. */
  text(): string;
  /** Resolves once the server has ended the stream, or the connection is gone. */
  readonly ended: Promise<void>;
  /** Lets go of it from this side. */
  close(): void;
}

export interface Serving {
  readonly port: number;
  /** Every line the process logged, parsed. */
  readonly lines: Record<string, unknown>[];
  /** Asks as a client that names `host`, on a connection of its own. */
  ask(host: string, path: string, init?: AskInit): Promise<Answered>;
  /** Opens a stream and answers once its headers came. */
  open(host: string, path: string, init?: AskInit): Promise<OpenStream>;
  /** Sends bytes as they are, for what no client would send, and answers everything that came back. */
  raw(text: string): Promise<string>;
  /** Ends the process as a signal does, and resolves once it has shut down. */
  stop(): Promise<void>;
}

/**
 * Runs the `api` role over the deployment's configuration until `stop`, on this machine's own
 * address and a port the system picks, whatever the configuration names, unless `port` names
 * one.
 */
export async function serveWorkspaces(
  config: WorkspacesConfig,
  options: Omit<WorkspacesApiOptions, "until" | "onListening"> & {
    readonly port?: number | undefined;
    /** What of the log is kept in `lines`, from which level on; `info` where left out. */
    readonly level?: "debug" | "info" | undefined;
  } = {},
): Promise<Serving> {
  const lines: Record<string, unknown>[] = [];
  const logger = pino(
    { level: options.level ?? "info" },
    { write: (line: string) => void lines.push(JSON.parse(line) as Record<string, unknown>) },
  );
  const signals = new EventEmitter();
  const until = shutdownSignal(signals);
  let ran: Promise<void> | undefined;
  const port = await new Promise<number>((resolve, reject) => {
    ran = runWorkspacesApi(
      { ...config, http: { ...config.http, host: "127.0.0.1", port: options.port ?? 0 } },
      logger,
      { ...options, until, onListening: resolve },
    );
    // One that ends before it listens never will.
    ran.then(() => reject(new Error("the api ended before it listened")), reject);
  });

  const ask = (host: string, path: string, init: AskInit = {}): Promise<Answered> =>
    new Promise((resolve, reject) => {
      const asked = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: init.method ?? "GET",
          headers: { host, ...init.headers },
          // A connection of its own, closed with the answer: nothing idle holds a shutdown up.
          agent: false,
        },
        (response) => {
          const chunks: Buffer[] = [];
          response.on("data", (chunk: Buffer) => chunks.push(chunk));
          response.on("error", reject);
          response.on("end", () => {
            const bytes = Buffer.concat(chunks);
            const text = bytes.toString("utf8");
            resolve({
              status: response.statusCode ?? 0,
              headers: response.headers,
              text,
              bytes,
              json: () => JSON.parse(text) as unknown,
            });
          });
        },
      );
      asked.on("error", reject);
      asked.end(init.body);
    });

  const open = (host: string, path: string, init: AskInit = {}): Promise<OpenStream> =>
    new Promise((resolve, reject) => {
      const asked = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: init.method ?? "GET",
          headers: { host, ...init.headers },
          agent: false,
        },
        (response) => {
          let text = "";
          const ended = new Promise<void>((done) => {
            response.on("end", done);
            response.on("close", done);
            response.on("error", () => done());
          });
          response.on("data", (chunk: Buffer) => {
            text += chunk.toString("utf8");
          });
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            text: () => text,
            ended,
            close: () => asked.destroy(),
          });
        },
      );
      asked.on("error", reject);
      asked.end(init.body);
    });

  const raw = (text: string): Promise<string> =>
    new Promise((resolve, reject) => {
      const socket = connect({ host: "127.0.0.1", port });
      let came = "";
      socket.on("data", (chunk: Buffer) => {
        came += chunk.toString("utf8");
      });
      socket.on("error", reject);
      socket.on("close", () => resolve(came));
      // Not ended from this side: the server answers and closes, as the bytes ask it to.
      socket.write(text);
    });

  return {
    port,
    lines,
    ask,
    open,
    raw,
    async stop() {
      signals.emit("SIGTERM");
      await ran;
    },
  };
}
