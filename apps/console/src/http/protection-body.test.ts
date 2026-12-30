import { Agent, request } from "node:http";
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { pino } from "pino";
import { expect, it } from "vitest";
import { type OneConnection, oneConnection } from "../testing/one-connection.js";
import { Protection, protecting } from "./protection.js";
import type { AppEnv } from "./request-context.js";
import { type RunningServer, startServer } from "./server.js";

// What the counting of a request leaves of its body (ADR-0366), over a real connection: it stands
// between the server and every route that reads one, and the connection is the client's, or the
// proxy's, for the next request. And until when it counts one: an answer is held in the process
// until somebody took it.

const logger = pino({ level: "silent" });
const each = { pointsPerMinute: 6000, burst: 6000, atOnce: 3, busyMsPerMinute: 60_000 };
const whole = { pointsPerMinute: 9000, burst: 9000, atOnce: 9, busyMsPerMinute: 90_000 };
const MEGABYTE = 1_000_000;
/** More than a system takes of an answer nobody reads. */
const LARGE = 64 * MEGABYTE;
/** As much, in one write; or in many where the system takes one whole however long it is, as Windows does. */
const largeFile = (): ArrayBuffer | ReadableStream<Uint8Array> => {
  if (process.platform !== "win32") {
    return new Uint8Array(LARGE).buffer;
  }
  let left = LARGE;
  return new ReadableStream({
    pull: (stream) => {
      stream.enqueue(new Uint8Array(MEGABYTE));
      left -= MEGABYTE;
      if (left === 0) {
        stream.close();
      }
    },
  });
};

/** An app behind the counting, asked over one connection that is kept, and what its routes made of a body. */
async function guarded(work: (at: Asking) => Promise<void>): Promise<void> {
  const app = new Hono<AppEnv>();
  app.use(
    protecting(
      new Protection({
        protect: { ...whole, member: each },
        clock: { now: () => new Date() },
        logger,
      }),
      undefined,
    ),
  );
  // Whoever presents a token is the member of its name.
  app.use(async (c, next) => {
    const presented = c.req.header("authorization");
    if (presented !== undefined) {
      c.set("member", presented);
    }
    await next();
  });
  const read: (number | "cut off")[] = [];
  app.post("/refused", (c) => c.text("not signed in", 401));
  app.post("/read", async (c) => {
    try {
      read.push((await c.req.arrayBuffer()).byteLength);
    } catch {
      read.push("cut off");
    }
    return c.text("read");
  });
  app.get("/next", (c) => c.text("next"));
  app.get("/file", (c) => c.body(largeFile()));
  app.get("/events", (c) =>
    streamSSE(c, async (stream) => {
      const over = new Promise<void>((resolve) => stream.onAbort(resolve));
      await stream.writeSSE({ data: "one" });
      await over;
    }),
  );
  app.onError((_error, c) => c.text("not served", 500));
  let server: RunningServer | undefined;
  const cleared: (() => void)[] = [];
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  try {
    server = await startServer({
      fetch: app.fetch,
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 20_000,
      logger,
    });
    const { port } = server;
    await work({
      read,
      ask: (method, path, bytes, member) =>
        new Promise((resolve, reject) => {
          const headers = {
            ...(bytes === undefined ? {} : { "content-length": bytes }),
            ...(member === undefined ? {} : { authorization: `Bearer ${member}` }),
          };
          const asked = request(
            { host: "127.0.0.1", port, path, method, agent, headers },
            (answer) => {
              let text = "";
              answer.on("data", (part) => {
                text += part;
              });
              answer.once("end", () => resolve(`${answer.statusCode} ${text}`));
            },
          );
          asked.once("error", reject);
          asked.end(bytes === undefined ? undefined : new Uint8Array(bytes));
        }),
      connection: async () => {
        const at = await oneConnection(port);
        cleared.push(() => at.destroy());
        return at;
      },
      hangUpWithin: (path, bytes) =>
        new Promise((resolve) => {
          const headers = { "content-length": bytes };
          const asked = request({ host: "127.0.0.1", port, path, method: "POST", headers });
          asked.once("error", () => undefined);
          asked.once("close", () => resolve());
          asked.write(new Uint8Array(bytes / 5), () => asked.destroy());
        }),
    });
  } finally {
    agent.destroy();
    for (const clear of cleared) {
      clear();
    }
    await server?.close(AbortSignal.timeout(5000));
  }
}

interface Asking {
  /** The bytes each reading of a body ended with. */
  readonly read: readonly (number | "cut off")[];
  /** Asks for a path, or for an address as a proxy is asked for one, as the member it names. */
  ask(method: string, path: string, bytes?: number, member?: string): Promise<string>;
  hangUpWithin(path: string, bytes: number): Promise<void>;
  /** A connection of its own, read when it is told to. */
  connection(): Promise<OneConnection>;
}

it("reads a body whole, and answers the next request on the connection after one no route read", async () => {
  await guarded(async ({ ask, read }) => {
    expect(await ask("POST", "/read", MEGABYTE)).toBe("200 read");
    expect(read).toEqual([MEGABYTE]);
    expect(await ask("POST", "/refused", MEGABYTE)).toBe("401 not signed in");
    expect(await ask("GET", "/next")).toBe("200 next");
  });
});

it("lets go of what was in flight where the sender hangs up half way", async () => {
  await guarded(async ({ ask, read, hangUpWithin }) => {
    // Three at once is all one address has: a fourth would wait for one that never ended.
    for (let n = 1; n <= 4; n += 1) {
      await hangUpWithin("/read", MEGABYTE);
      await expect.poll(() => read.length, { timeout: 10_000 }).toBe(n);
    }
    expect(read).toEqual(Array(4).fill("cut off"));
    expect(await ask("GET", "/next")).toBe("200 next");
  });
});

it("lets go of what was in flight where no request can be made of the address asked for", async () => {
  await guarded(async ({ ask }) => {
    // Three at once is all an address has, and all a member has; nine all of the workspace.
    const address = "http://somebody:else@console.example/read";
    for (let n = 0; n < 4; n += 1) {
      expect(await ask("POST", address, 2)).toBe("500 not served");
    }
    expect(await ask("GET", "/next")).toBe("200 next");
    for (const member of ["one", "two", "three"]) {
      expect(await ask("GET", "/next", undefined, member)).toBe("200 next");
      for (let n = 0; n < 4; n += 1) {
        expect(await ask("POST", address, 2, member)).toBe("500 not served");
      }
      expect(await ask("GET", "/next", undefined, member)).toBe("200 next");
    }
    expect(await ask("GET", "/next", undefined, "four")).toBe("200 next");
    expect(await ask("GET", "/next", undefined, "four")).toBe("200 next");
  });
});

it("counts an answer until it is read whole or its connection is gone, and lets nobody more in meanwhile", async () => {
  await guarded(async ({ ask, connection }) => {
    const readers = await Promise.all([connection(), connection(), connection()]);
    for (const at of readers) {
      at.hold();
      at.ask("GET", "/file");
    }
    // Three at once is all an address has.
    await expect.poll(() => ask("GET", "/next"), { timeout: 10_000 }).toMatch(/^429 /);
    const [first, second] = readers;
    first?.read();
    expect((await first?.reply())?.text).toHaveLength(LARGE);
    await expect.poll(() => ask("GET", "/next"), { timeout: 10_000 }).toBe("200 next");
    const fourth = await connection();
    fourth.hold();
    fourth.ask("GET", "/file");
    await expect.poll(() => ask("GET", "/next"), { timeout: 10_000 }).toMatch(/^429 /);
    second?.destroy();
    await expect.poll(() => ask("GET", "/next"), { timeout: 10_000 }).toBe("200 next");
  });
});

it("counts a stream of events until it begins, and not while it stays open", async () => {
  await guarded(async ({ ask, connection }) => {
    for (let n = 0; n < 4; n += 1) {
      (await connection()).ask("GET", "/events");
    }
    await expect.poll(() => ask("GET", "/next"), { timeout: 10_000 }).toBe("200 next");
    expect(await ask("GET", "/next")).toBe("200 next");
  });
});
