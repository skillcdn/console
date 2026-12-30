import { setTimeout as sleep } from "node:timers/promises";
import type { HttpBindings } from "@hono/node-server";
import { pino } from "pino";
import { afterEach, describe, expect, it } from "vitest";
import { type OneConnection, oneConnection } from "../testing/one-connection.js";
import { type RunningServer, startServer } from "./server.js";

// What a server that is told to stop does to each connection, by the way its answer leaves: the
// one rule stands in `connections.ts`, and whoever asked is a client that reads when it is told to
// and hangs up when it is told to, so that every moment of an answer can be stood still.

const MEBIBYTE = 1024 * 1024;
/** Much of what a system takes of answers that nobody reads. */
const FILE = new Uint8Array(16 * MEBIBYTE).fill(120);
/** As much as a system takes of an answer that nobody reads. */
const TAKEN_WHOLE = FILE.subarray(0, MEBIBYTE);
/** More of a body than Node keeps of one that nobody reads. */
const BODY = FILE.subarray(0, 300_000);
/** Longer than any of these stops takes, on a machine that has other work. */
const GRACE_MS = 20_000;
/** Longer than a server that stops gives a connection that asked nothing. */
const A_WHILE_MS = 700;

interface Asked {
  readonly path: string;
  readonly env: HttpBindings;
}

const cleared: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const clear of cleared.splice(0).reverse()) {
    await clear();
  }
});

/** A server, what it was asked, and what lets its answers out. */
async function serverOf(
  options: {
    readonly arrivesWithinMs?: number;
    readonly keepAliveMs?: number;
    readonly stillAfterMs?: number;
  } = {},
): Promise<{
  readonly server: RunningServer;
  readonly asked: Asked[];
  /** Lets out what `/late...` waits with. */
  readonly release: () => void;
  /** Lets out the second half of what `.../halves` answers with. */
  readonly finish: () => void;
  readonly connection: () => Promise<OneConnection>;
}> {
  const asked: Asked[] = [];
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const server = await startServer({
    fetch: async (request, env) => {
      const path = new URL(request.url).pathname;
      asked.push({ path, env: env as HttpBindings });
      if (path.startsWith("/late")) {
        await released;
      }
      if (path.endsWith("/file")) {
        return new Response(FILE);
      }
      if (path.endsWith("/piece")) {
        return new Response(TAKEN_WHOLE);
      }
      if (path.endsWith("/stream")) {
        let sent = 0;
        return new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              if (sent === FILE.length) {
                controller.close();
                return;
              }
              controller.enqueue(FILE.subarray(sent, sent + MEBIBYTE));
              sent += MEBIBYTE;
            },
          }),
        );
      }
      if (path.endsWith("/halves")) {
        return new Response(
          new ReadableStream<Uint8Array>({
            async start(controller) {
              controller.enqueue(FILE.subarray(0, 100));
              await finished;
              controller.enqueue(FILE.subarray(0, 100));
              controller.close();
            },
          }),
        );
      }
      return path.endsWith("/refused")
        ? Response.json({ error: "not yours" }, { status: 403 })
        : Response.json({ path });
    },
    host: "127.0.0.1",
    port: 0,
    keepAliveMs: options.keepAliveMs ?? 65_000,
    requestTimeoutMs: 60_000,
    logger: pino({ level: "silent" }),
    arrivesWithinMs: options.arrivesWithinMs,
    stillAfterMs: options.stillAfterMs,
  });
  cleared.push(async () => {
    release();
    finish();
    await server.close(AbortSignal.abort());
  });
  return {
    server,
    asked,
    release,
    finish,
    connection: async () => {
      const at = await oneConnection(server.port);
      cleared.push(() => at.destroy());
      return at;
    },
  };
}

/**
 * Asks for a long answer until one stands on its way, and says how often it asked: a system may
 * take a write whole, however long it is, with nobody who reads it.
 */
async function untilOneStands(at: OneConnection, asked: Asked[], path: string): Promise<number> {
  for (let nth = 0; nth < 12; nth += 1) {
    at.ask("GET", path);
    await expect.poll(() => asked[nth]?.env.outgoing.headersSent).toBe(true);
    await sleep(100);
    if (asked[nth]?.env.outgoing.writableFinished === false) {
      return nth + 1;
    }
  }
  throw new Error("the system takes whatever it is given");
}

/** Tells a server to stop; how that went, once it did. */
function stop(server: RunningServer) {
  const over = AbortSignal.timeout(GRACE_MS);
  let closed = false;
  const done = server.close(over).then(() => {
    closed = true;
  });
  return {
    /** Whether the server is closed by now. */
    closed: () => closed,
    /** Resolves once it closed by itself, and fails where its grace had to end it. */
    byItself: async () => {
      await done;
      expect(over.aborted).toBe(false);
    },
  };
}

describe.each([
  ["a file, given in one piece", "/file"],
  ["a stream", "/stream"],
])("%s", (_, path) => {
  it("comes whole where it is on its way as the server is told to stop, however slowly it is read", async () => {
    const { server, asked, connection } = await serverOf();
    const at = await connection();
    at.hold();
    const times = await untilOneStands(at, asked, path);
    const stopped = stop(server);
    await sleep(A_WHILE_MS);
    at.read();
    for (let nth = 0; nth < times; nth += 1) {
      expect((await at.reply()).text).toHaveLength(FILE.length);
    }
    await at.over;
    at.end();
    await stopped.byItself();
  });

  it("comes whole where it was asked for before the server was told, and begins after it", async () => {
    const { server, asked, release, connection } = await serverOf();
    const at = await connection();
    at.hold();
    at.ask("GET", `/late${path}`);
    at.ask("GET", `/late${path}`);
    await expect.poll(() => asked).toHaveLength(2);
    const stopped = stop(server);
    // Past every look a server may take at what is open.
    await sleep(A_WHILE_MS);
    release();
    await sleep(A_WHILE_MS);
    at.read();
    expect((await at.reply()).text).toHaveLength(FILE.length);
    const reply = await at.reply();
    expect(reply.text).toHaveLength(FILE.length);
    // Whoever would ask again on this connection is told that there is no again.
    expect(reply.headers.connection).toBe("close");
    await at.over;
    at.end();
    await stopped.byItself();
  });

  it("comes whole to whoever keeps no connection", async () => {
    const { server, asked, connection } = await serverOf();
    const at = await connection();
    at.hold();
    at.ask("GET", path, { connection: "close" });
    await expect.poll(() => asked[0]?.env.outgoing.headersSent).toBe(true);
    const stopped = stop(server);
    await sleep(A_WHILE_MS);
    at.read();
    expect((await at.reply()).text).toHaveLength(FILE.length);
    await at.over;
    // Taken by the system, which is not the client yet.
    await sleep(A_WHILE_MS);
    expect(stopped.closed()).toBe(false);
    at.end();
    await stopped.byItself();
  });
});

describe("an answer the system took whole", () => {
  it.each([
    ["keeps its connection", {}],
    ["does not", { connection: "close" }],
  ])(
    "is waited for until its client hangs up, where that %s and it was given just before",
    async (_, headers) => {
      const { server, connection } = await serverOf();
      const at = await connection();
      at.ask("GET", "/words", headers);
      expect((await at.reply()).status).toBe(200);
      const stopped = stop(server);
      // The end, and no cut: what is behind it on the way still comes.
      await at.over;
      await sleep(A_WHILE_MS);
      expect(stopped.closed()).toBe(false);
      at.end();
      await stopped.byItself();
    },
  );

  it.each([
    ["the server stops", {}],
    ["nothing stops it", { connection: "close" }],
  ])(
    "is waited for as long as it may take to arrive and no longer, where %s",
    async (_, headers) => {
      const { server, connection } = await serverOf({ arrivesWithinMs: 1_000 });
      const at = await connection();
      at.ask("GET", "/words", headers);
      await at.reply();
      const from = performance.now();
      if (!("connection" in headers)) {
        const stopped = stop(server);
        await stopped.byItself();
      } else {
        await expect.poll(() => server.open, { timeout: GRACE_MS }).toBe(0);
      }
      expect(performance.now() - from).toBeGreaterThan(800);
    },
  );

  it("is waited for past the time a connection is kept for", async () => {
    const { server, connection } = await serverOf({ keepAliveMs: 1 });
    const at = await connection();
    at.ask("GET", "/words");
    await at.reply();
    const stopped = stop(server);
    await sleep(2_000);
    expect(stopped.closed()).toBe(false);
    at.end();
    await stopped.byItself();
  });

  it("is not waited for where it was given long before", async () => {
    const { server, connection } = await serverOf({ arrivesWithinMs: 3_000 });
    const at = await connection();
    at.ask("GET", "/words");
    await at.reply();
    await sleep(3_100);
    const from = performance.now();
    await stop(server).byItself();
    expect(performance.now() - from).toBeLessThan(2_000);
  });
});

describe("what is asked on one connection", () => {
  it("is answered, all of it, where it was sent at once before the server was told to stop", async () => {
    const { server, asked, release, connection } = await serverOf();
    const at = await connection();
    for (const path of ["/late/one", "/late/two", "/late/three"]) {
      at.ask("GET", path);
    }
    await expect.poll(() => asked).toHaveLength(3);
    const stopped = stop(server);
    release();
    const replies = [await at.reply(), await at.reply(), await at.reply()];
    expect(replies.map(({ text }) => JSON.parse(text).path)).toEqual([
      "/late/one",
      "/late/two",
      "/late/three",
    ]);
    expect(replies.map(({ headers }) => headers.connection)).toEqual([
      "keep-alive",
      "keep-alive",
      "close",
    ]);
    at.end();
    await stopped.byItself();
  });

  it("is answered where its head had begun to come", async () => {
    const { server, connection } = await serverOf();
    const at = await connection();
    at.ask("GET", "/first");
    await at.reply();
    await at.send(Buffer.from("GET /second HTTP/1.1\r\nhost: con"));
    await sleep(100);
    const stopped = stop(server);
    await sleep(A_WHILE_MS);
    await at.send(Buffer.from("sole.test\r\n\r\n"));
    const reply = await at.reply();
    expect(reply).toMatchObject({ status: 200, headers: { connection: "close" } });
    at.end();
    await stopped.byItself();
  });

  describe.each([
    ["alone", new Uint8Array()],
    ["with a body behind it", BODY],
  ])("and sent %s", (_, body) => {
    it("is not begun behind an answer that said it was the last, which still comes whole", async () => {
      const { server, asked, release, finish, connection } = await serverOf();
      const at = await connection();
      at.ask("GET", "/late/halves");
      await expect.poll(() => asked).toHaveLength(1);
      const stopped = stop(server);
      release();
      await expect.poll(() => asked[0]?.env.outgoing.headersSent).toBe(true);
      at.ask("POST", "/second", { "content-length": body.length });
      const sent = at.send(body).catch(() => undefined);
      await sleep(A_WHILE_MS);
      finish();
      expect((await at.reply()).text).toHaveLength(200);
      await at.over;
      at.end();
      // The client's own end is heard, whatever it sent before it.
      await stopped.byItself();
      await sent;
      expect(asked.map(({ path }) => path)).toEqual(["/late/halves"]);
    });

    it("is not begun on a connection that was ended, and takes nothing from the answer before it", async () => {
      const { server, asked, connection } = await serverOf();
      const at = await connection();
      at.hold();
      at.ask("GET", "/piece");
      await expect.poll(() => asked[0]?.env.outgoing.writableFinished).toBe(true);
      const stopped = stop(server);
      at.ask("POST", "/second", { "content-length": body.length });
      const sent = at.send(body).catch(() => undefined);
      await sleep(A_WHILE_MS);
      at.read();
      expect((await at.reply()).text).toHaveLength(TAKEN_WHOLE.length);
      await at.over;
      at.end();
      await stopped.byItself();
      await sent;
      expect(asked.map(({ path }) => path)).toEqual(["/piece"]);
    });
  });

  it("holds the stop no longer than an answer may take to arrive, where its body has no end", async () => {
    const { server, connection } = await serverOf({ arrivesWithinMs: 1_000 });
    const at = await connection();
    at.ask("GET", "/first");
    await at.reply();
    const stopped = stop(server);
    at.ask("POST", "/second", { "content-length": Number.MAX_SAFE_INTEGER });
    let goesOn = true;
    const sending = (async () => {
      while (goesOn) {
        await at.send(BODY).catch(() => {
          goesOn = false;
        });
        await sleep(10);
      }
    })();
    await stopped.byItself();
    goesOn = false;
    await sending;
  });
});

describe("a request as the server is told to stop", () => {
  it("is refused before its body was read, and its sender hears why", async () => {
    const { server, asked, release, connection } = await serverOf();
    const at = await connection();
    at.ask("POST", "/late/refused", { "content-length": 2 * MEBIBYTE });
    await expect.poll(() => asked).toHaveLength(1);
    // Nobody reads it: it stands on its way until the request is refused.
    const sent = at.send(FILE.subarray(0, 2 * MEBIBYTE));
    const stopped = stop(server);
    await sleep(100);
    release();
    const [reply] = await Promise.all([at.reply(), sent]);
    expect(reply).toMatchObject({ status: 403, text: '{"error":"not yours"}' });
    await at.over;
    at.end();
    await stopped.byItself();
  });

  it("is refused while the rest of its body does not come, and its sender hears why", async () => {
    const { server, asked, release, connection } = await serverOf();
    const at = await connection();
    at.ask("POST", "/late/refused", { "content-length": 2 * MEBIBYTE });
    await expect.poll(() => asked).toHaveLength(1);
    const stopped = stop(server);
    release();
    expect(await at.reply()).toMatchObject({ status: 403, headers: { connection: "close" } });
    await stopped.byItself();
  });

  it("is answered as any other where it asks for another protocol, which none here speaks", async () => {
    const { server, asked, release, connection } = await serverOf();
    const at = await connection();
    at.ask("GET", "/late/words", { connection: "Upgrade", upgrade: "websocket" });
    await expect.poll(() => asked).toHaveLength(1);
    const stopped = stop(server);
    release();
    expect(await at.reply()).toMatchObject({ status: 200, text: '{"path":"/late/words"}' });
    at.end();
    await stopped.byItself();
  });

  it.each([
    ["expects what no server gives", { expect: "a wonder" }, 417],
    ["asks for no address", { "\u0000": "" }, 400],
  ])("holds nothing up where it %s, which Node answers by itself", async (_, headers, status) => {
    const { server, asked, connection } = await serverOf();
    const at = await connection();
    at.ask("GET", "/words", headers);
    expect((await at.reply()).status).toBe(status);
    const stopped = stop(server);
    at.end();
    await stopped.byItself();
    expect(asked).toEqual([]);
  });
});

describe("an answer on its way", () => {
  it.each(["/file", "/stream"])(
    "is given up where its client takes nothing of it for a time: %s",
    async (path) => {
      const { asked, connection } = await serverOf({ stillAfterMs: 1200 });
      const at = await connection();
      at.hold();
      const last = await untilOneStands(at, asked, path);
      const env = asked[last - 1]?.env;
      await expect.poll(() => env?.outgoing.closed, { timeout: 10_000 }).toBe(true);
      expect(env?.incoming.socket.destroyed).toBe(true);
    },
  );

  it.each(["/file", "/stream"])(
    "comes whole to a client that reads slowly, in more time than that: %s",
    async (path) => {
      const { connection } = await serverOf({ stillAfterMs: 1200 });
      const at = await connection();
      at.sip(10);
      const from = performance.now();
      at.ask("GET", path);
      at.ask("GET", path);
      expect((await at.reply()).text).toHaveLength(FILE.length);
      expect((await at.reply()).text).toHaveLength(FILE.length);
      expect(performance.now() - from).toBeGreaterThan(2400);
    },
  );

  it("is waited for where it is the server that has no more of it yet", async () => {
    const { finish, connection } = await serverOf({ stillAfterMs: 600 });
    const at = await connection();
    at.ask("GET", "/halves");
    await sleep(1500);
    finish();
    expect((await at.reply()).text).toHaveLength(200);
    // And so is the next question on it.
    await sleep(1500);
    at.ask("GET", "/words");
    expect((await at.reply()).status).toBe(200);
  });
});

it("a server keeps nothing of a connection that is gone", async () => {
  const { server, connection } = await serverOf();
  const stays = await connection();
  stays.ask("GET", "/words");
  await stays.reply();
  for (let n = 0; n < 100; n += 1) {
    const at = await connection();
    at.ask("GET", "/words");
    await at.reply();
    at.destroy();
  }
  await expect.poll(() => server.open).toBe(1);
});
