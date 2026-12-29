import { Agent, request } from "node:http";
import { connect } from "node:net";
import { pino } from "pino";
import { describe, expect, it } from "vitest";
import { startServer } from "./server.js";

const logger = pino({ level: "silent" });

describe("startServer", () => {
  it("listens on a port the system picks, answers, and closes with its idle connections", async () => {
    const server = await startServer({
      fetch: () => new Response("hello"),
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 10_000,
      logger,
    });
    expect(server.port).toBeGreaterThan(0);
    const response = await fetch(`http://127.0.0.1:${server.port}/`);
    expect(await response.text()).toBe("hello");

    // A keep-alive connection left idle by a client would hold `close` until the keep-alive
    // timeout; closing idle connections lets the server go at once.
    const agent = new Agent({ keepAlive: true });
    await new Promise<void>((resolve, reject) => {
      request({ host: "127.0.0.1", port: server.port, path: "/", agent }, (reply) => {
        reply.resume();
        reply.once("end", resolve);
      })
        .once("error", reject)
        .end();
    });
    const started = Date.now();
    await server.close(AbortSignal.timeout(5_000));
    expect(Date.now() - started).toBeLessThan(4_000);
    agent.destroy();
    await expect(fetch(`http://127.0.0.1:${server.port}/`)).rejects.toThrow();
  });

  it("closes a connection once the answer that was under way on it is out, a stream's too", async () => {
    let finish: () => void = () => undefined;
    const finished = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const reached = new Set<string>();
    const server = await startServer({
      fetch: async (asked: Request) => {
        const { pathname } = new URL(asked.url);
        reached.add(pathname);
        if (pathname === "/stream") {
          return new Response(
            new ReadableStream<Uint8Array>({
              async start(controller) {
                controller.enqueue(new TextEncoder().encode("first "));
                await finished;
                controller.enqueue(new TextEncoder().encode("last"));
                controller.close();
              },
            }),
          );
        }
        await finished;
        return new Response("late");
      },
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 10_000,
      logger,
    });
    const agent = new Agent({ keepAlive: true });
    const answers = ["/late", "/stream"].map(
      (path) =>
        new Promise<string>((resolve, reject) => {
          request({ host: "127.0.0.1", port: server.port, path, agent }, (reply) => {
            let text = "";
            reply.setEncoding("utf8");
            reply.on("data", (part: string) => {
              text += part;
            });
            reply.once("end", () => resolve(text));
          })
            .once("error", reject)
            .end();
        }),
    );
    await expect.poll(() => reached.size).toBe(2);
    const over = AbortSignal.timeout(15_000);
    const closed = server.close(over);
    finish();
    expect(await Promise.all(answers)).toEqual(["late", "first last"]);
    await closed;
    expect(over.aborted).toBe(false);
    agent.destroy();
  });

  it("closes a connection that was opened ahead of use and never asked anything", async () => {
    const server = await startServer({
      fetch: () => new Response("hello"),
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 60_000,
      logger,
    });
    const silent = connect(server.port, "127.0.0.1");
    silent.on("error", () => undefined);
    const gone = new Promise<void>((resolve) => {
      silent.once("close", () => resolve());
    });
    await new Promise<void>((resolve) => {
      silent.once("connect", resolve);
    });
    // Connections are taken in their order: the silent one was, once a later one is answered.
    await (await fetch(`http://127.0.0.1:${server.port}/`)).text();
    const over = AbortSignal.timeout(15_000);
    await server.close(over);
    expect(over.aborted).toBe(false);
    await gone;
  });

  it("cuts off what is still open once the grace period is over", async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const server = await startServer({
      fetch: async () => {
        await held;
        return new Response("late");
      },
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 10_000,
      logger,
    });
    const pending = fetch(`http://127.0.0.1:${server.port}/`).catch((error: unknown) => error);
    // Give the request time to reach the handler before shutting down.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const started = Date.now();
    await server.close(AbortSignal.timeout(300));
    expect(Date.now() - started).toBeLessThan(4_000);
    release();
    await pending;
  });

  it("cuts off at once what is open where the grace period is over already", async () => {
    let asked: () => void = () => undefined;
    const reached = new Promise<void>((resolve) => {
      asked = resolve;
    });
    const server = await startServer({
      fetch: () => {
        asked();
        return new Promise<Response>(() => {});
      },
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 65_000,
      requestTimeoutMs: 10_000,
      logger,
    });
    const pending = fetch(`http://127.0.0.1:${server.port}/`).catch((error: unknown) => error);
    await reached;
    await server.close(AbortSignal.abort());
    expect(await pending).toBeInstanceOf(Error);
  });

  it("rejects when the port is taken", async () => {
    const first = await startServer({
      fetch: () => new Response(""),
      host: "127.0.0.1",
      port: 0,
      keepAliveMs: 1000,
      requestTimeoutMs: 1000,
      logger,
    });
    await expect(
      startServer({
        fetch: () => new Response(""),
        host: "127.0.0.1",
        port: first.port,
        keepAliveMs: 1000,
        requestTimeoutMs: 1000,
        logger,
      }),
    ).rejects.toThrow();
    await first.close(AbortSignal.timeout(1000));
  });
});
