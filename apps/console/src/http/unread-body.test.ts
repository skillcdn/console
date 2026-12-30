import process from "node:process";
import { setTimeout as sleep } from "node:timers/promises";
import type { HttpBindings } from "@hono/node-server";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  inParts,
  type OneConnection,
  oneConnection,
  type Reply,
} from "../testing/one-connection.js";
import { type RunningServer, type ServerOptions, startServer } from "./server.js";

// A request answered before its body was read, over a real connection: what is left of the body
// stands between that answer and the next request on the connection, which is the client's or that
// of a proxy with other clients behind it. Why the bounds are what they are is said where they stand
// (`unread-body.ts`).

const MEBIBYTE = 1024 * 1024;
const file = (bytes: number) => new Uint8Array(bytes).fill(120);
/** The bytes as deploy/README.md says them. */
const LET_GO_BYTES = 20 * MEBIBYTE;
/** More than both waits of two seconds, ahead of an answer and behind it, on a machine that has other work. */
const LONG_MS = 15_000;

/** What is bounded by its bytes has a minute here: twenty megabytes may take a busy machine more than the two seconds. */
let server: RunningServer;
/** The same with the time a server has. */
let hurried: RunningServer;
/** The bytes each reading of a body ended with. */
const read: number[] = [];
/** The request a route refused last, as the server holds it. */
let asked: HttpBindings | undefined;

beforeAll(async () => {
  const app = new Hono<{ Bindings: HttpBindings }>();
  app.post("/refused-ahead", (c) => c.text("not signed in", 401));
  app.post(
    "/stream",
    () => new Response(new ReadableStream(), { headers: { "content-length": "0" } }),
  );
  app.use("/small/*", bodyLimit({ maxSize: 1000, onError: (c) => c.text("it is too large", 413) }));
  app.use(bodyLimit({ maxSize: 64 * MEBIBYTE }));
  app.post("/small/read", async (c) => c.text(await c.req.text()));
  app.post("/refused", (c) => {
    asked = c.env;
    return c.text("not yours", 403);
  });
  app.post("/refused-late", async (c) => {
    asked = c.env;
    await new Promise((resolve) => c.env.outgoing.once("close", resolve));
    return c.text("not yours", 403);
  });
  app.post("/read", async (c) => {
    read.push((await c.req.arrayBuffer()).byteLength);
    return c.text("read");
  });
  app.get("/next", (c) => c.text("next"));
  const options: ServerOptions = {
    fetch: (request, env) => {
      // What no app caught, once somebody looked at the body.
      if (new URL(request.url).pathname === "/broken" && request.body !== null) {
        throw new Error("broken");
      }
      return app.fetch(request, env as HttpBindings);
    },
    host: "127.0.0.1",
    port: 0,
    keepAliveMs: 65_000,
    requestTimeoutMs: 60_000,
    logger: pino({ level: "silent" }),
  };
  server = await startServer({ ...options, letGoMs: 60_000 });
  hurried = await startServer(options);
});

afterAll(async () => {
  await Promise.all([server, hurried].map((one) => one.close(AbortSignal.timeout(5000))));
});

/** A connection for one test, which it leaves gone. */
async function on(work: (at: OneConnection) => Promise<void>, to = server): Promise<void> {
  const at = await oneConnection(to.port);
  try {
    await work(at);
  } finally {
    at.destroy();
  }
}

/** The next request on the connection, answered there. */
async function next(at: OneConnection): Promise<void> {
  at.ask("GET", "/next");
  expect(await at.reply()).toMatchObject({ status: 200, text: "next" });
}

/** Sends what is left of a request, and answers with what came back while it was sent. */
const answered = async (at: OneConnection, rest: Uint8Array): Promise<Reply> =>
  (await Promise.all([at.reply(), at.send(rest)]))[0];

/** The ways a request says that it has a body, and sends it. */
const WAYS: readonly [
  string,
  (at: OneConnection, path: string, body: Uint8Array) => Promise<Reply>,
][] = [
  [
    "of a length it said",
    (at, path, body) => {
      at.ask("POST", path, { "content-length": body.length });
      return answered(at, body);
    },
  ],
  [
    "in parts of no length said",
    (at, path, body) => {
      at.ask("POST", path, { "transfer-encoding": "chunked" });
      return answered(at, inParts(body));
    },
  ],
  [
    "it first asks to send",
    async (at, path, body) => {
      at.ask("POST", path, { "content-length": body.length, expect: "100-continue" });
      expect((await at.reply()).status).toBe(100);
      return answered(at, body);
    },
  ],
];
const REFUSALS: readonly [string, number][] = [
  ["/refused-ahead", 401],
  ["/refused", 403],
  ["/nothing-here", 404],
  ["/small/read", 413],
  ["/broken", 500],
];

describe.each(WAYS)("a request with a body %s", (_, post) => {
  it.each(REFUSALS)(
    "leaves its connection to the next where %s answers %i unread",
    async (path, status) => {
      await on(async (at) => {
        // What is all here by the answer, a little more than is held on the way in, and as much as a route takes.
        for (const bytes of [2_000, 200_000, 10 * MEBIBYTE]) {
          const reply = await post(at, path, file(bytes));
          expect(reply.status).toBe(status);
          expect(reply.headers.connection).toBe("keep-alive");
          await next(at);
        }
      });
    },
  );

  it("has it read whole by the route that takes it", async () => {
    await on(async (at) => {
      read.length = 0;
      expect(await post(at, "/read", file(10 * MEBIBYTE))).toMatchObject({
        status: 200,
        text: "read",
      });
      expect(read).toEqual([10 * MEBIBYTE]);
      await next(at);
    });
  });
});

describe("two requests sent at once", () => {
  it("are both answered, in their order, where the first is refused with its body on the way", async () => {
    await on(async (at) => {
      at.ask("POST", "/refused", { "content-length": MEBIBYTE });
      const second = Buffer.from("GET /next HTTP/1.1\r\nhost: console.test\r\n\r\n");
      expect((await answered(at, Buffer.concat([file(MEBIBYTE), second]))).status).toBe(403);
      expect(await at.reply()).toMatchObject({ status: 200, text: "next" });
    });
  });
});

describe("what is let go by of a body", () => {
  it("leaves nothing behind on the connection", async () => {
    await on(async (at) => {
      const listening: number[] = [];
      const timers: number[] = [];
      for (let n = 0; n < 12; n += 1) {
        at.ask("POST", "/refused", { "content-length": MEBIBYTE });
        await answered(at, file(MEBIBYTE));
        await next(at);
        listening.push(asked?.incoming.socket.listenerCount("close") ?? 0);
        timers.push(process.getActiveResourcesInfo().filter((one) => one === "Timeout").length);
      }
      expect(listening).toEqual(Array(12).fill(listening[0]));
      // Others of the process come and go; one for each of these requests would be a dozen.
      expect((timers.at(-1) ?? 0) - (timers[0] ?? 0)).toBeLessThan(6);
    });
  });

  it("is none of one that says it brings more: it is answered, and closed on, while another is waited for", async () => {
    await on(async (slow) => {
      slow.ask("POST", "/refused", { "content-length": LET_GO_BYTES });
      await on(async (at) => {
        at.ask("POST", "/small/read", { "content-length": LET_GO_BYTES + 1 });
        const told = async (which: string, one: OneConnection) => {
          const reply = await one.reply();
          return { which, status: reply.status, connection: reply.headers.connection };
        };
        const waitedFor = told("the one waited for", slow);
        const first = told("the one that brings more", at);
        expect(await Promise.race([waitedFor, first])).toEqual({
          which: "the one that brings more",
          status: 413,
          connection: "close",
        });
        const closed = at.over.then(() => "closed on");
        expect(await Promise.race([waitedFor, closed])).toBe("closed on");
        expect(await waitedFor).toMatchObject({ status: 403, connection: "close" });
      }, hurried);
    }, hurried);
  });

  it.each([
    [
      "of a length it said",
      LET_GO_BYTES + 1,
      (bytes: number) => ({ "content-length": bytes }),
      (body: Uint8Array) => body,
    ],
    [
      "in parts of no length said",
      LET_GO_BYTES + 2 * MEBIBYTE,
      () => ({ "transfer-encoding": "chunked" }),
      (body: Uint8Array) => inParts(body),
    ],
  ])(
    "ends at its bytes where they come %s, and whoever sends them all is told why",
    async (_, bytes, headers, sent) => {
      await on(async (at) => {
        at.ask("POST", "/small/read", headers(bytes));
        // Both: that it went out whole says that nobody cut the connection behind the answer.
        const reply = await answered(at, sent(file(bytes)));
        expect(reply).toMatchObject({ status: 413, text: "it is too large" });
        expect(reply.headers.connection).toBe("close");
        await at.over;
      });
    },
  );

  it("ends at its bytes behind an answer that closes, however long they take", async () => {
    await on(async (at) => {
      const half = file(15 * MEBIBYTE);
      at.ask("POST", "/small/read", { "content-length": 2 * half.length });
      expect((await answered(at, half)).headers.connection).toBe("close");
      await sleep(1000);
      await expect(at.send(half)).rejects.toThrow();
    });
  });

  it("goes no further while an answer that closes is still being given", async () => {
    await on(async (at) => {
      at.ask("POST", "/stream", { "transfer-encoding": "chunked" });
      const more = at.send(inParts(file(LET_GO_BYTES + 40 * MEBIBYTE)));
      expect((await at.reply()).headers.connection).toBe("close");
      expect(await Promise.race([more.then(() => "read"), sleep(1000, "left")])).toBe("left");
      more.catch(() => undefined);
    });
  });

  it("ends in its time where the rest does not come", async () => {
    await on(async (at) => {
      at.ask("POST", "/refused", { "content-length": MEBIBYTE });
      await at.send(file(200_000));
      const from = Date.now();
      expect((await at.reply()).headers.connection).toBe("close");
      await at.over;
      expect(Date.now() - from).toBeLessThan(LONG_MS);
    }, hurried);
  });

  it("ends in its time where whoever was answered goes on sending", async () => {
    await on(async (at) => {
      at.ask("POST", "/refused-ahead", { "transfer-encoding": "chunked" });
      const from = Date.now();
      // A part every time, and never the last.
      const drip = setInterval(() => {
        at.send(inParts(file(10)).subarray(0, -5)).catch(() => undefined);
      }, 50);
      try {
        expect((await at.reply()).headers.connection).toBe("close");
        await at.gone;
        expect(Date.now() - from).toBeLessThan(LONG_MS);
      } finally {
        clearInterval(drip);
      }
    }, hurried);
  });

  it.each(["/refused", "/refused-late"])(
    "is nothing where the sender of %s has hung up",
    async (path) => {
      await on(async (at) => {
        asked = undefined;
        at.ask("POST", path, { "content-length": MEBIBYTE });
        // Few enough that the server goes on reading, and so hears of the end.
        await at.send(file(1_000));
        await expect.poll(() => asked).toBeDefined();
      });
      // Had the rest been waited for, the answer would say that the connection closes.
      await expect.poll(() => asked?.outgoing.headersSent).toBe(true);
      expect(asked?.outgoing.hasHeader("connection")).toBe(false);
    },
  );
});
