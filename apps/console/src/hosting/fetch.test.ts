import { describe, expect, it } from "vitest";
import { inProcessFetch, messengerFetch, messengerSocket, noSooner, whenOver } from "./fetch.js";

// How a runner at the console asks (ADR-0380): the console's own API in this process, and a
// messenger at the messenger's own hosts alone.

const streaming = (chunks: readonly string[], onCancel: () => void = () => undefined) => {
  const left = [...chunks];
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const next = left.shift();
      if (next !== undefined) {
        controller.enqueue(new TextEncoder().encode(next));
      }
    },
    cancel: onCancel,
  });
};

describe("a fetch that never leaves the process", () => {
  it("hands the request over whole and answers what was answered", async () => {
    const ask = inProcessFetch(async (request) => {
      expect(request.method).toBe("POST");
      expect(request.headers.get("authorization")).toBe("Bearer secret");
      return Response.json({ said: await request.json() }, { status: 201 });
    });
    const answer = await ask("https://console.test/api/v1/x", {
      method: "POST",
      headers: { authorization: "Bearer secret" },
      body: JSON.stringify("hello"),
    });
    expect(answer.status).toBe(201);
    expect(await answer.json()).toEqual({ said: "hello" });
  });

  it("ends a stream at its source as its reader stops listening", async () => {
    let let_go = 0;
    const ask = inProcessFetch(async () => new Response(streaming(["one"], () => (let_go += 1))));
    const listening = new AbortController();
    const answer = await ask("https://console.test/stream", { signal: listening.signal });
    const reader = answer.body?.getReader();
    expect(new TextDecoder().decode((await reader?.read())?.value)).toBe("one");
    listening.abort();
    await expect(reader?.read()).rejects.toThrow();
    await expect.poll(() => let_go).toBe(1);
    await expect(ask("https://console.test/", { signal: listening.signal })).rejects.toThrow();
  });

  it("asks nothing sooner than the console said, where it refused one too many, and asks that again then", async () => {
    let at = 1000;
    const asked: number[] = [];
    const answers = [
      Response.json(
        { error: { code: "request.limited", message: "Too many." } },
        { status: 429, headers: { "retry-after": "7", "console-version": "0.9.0" } },
      ),
      Response.json("first"),
      Response.json("second"),
    ];
    const { fetch: ask, named } = noSooner(
      inProcessFetch(async () => {
        asked.push(at);
        return answers.shift() ?? Response.error();
      }),
      {
        now: () => at,
        sleep: async (ms) => {
          at += ms;
        },
      },
    );
    expect(named("https://console.test")).toBeUndefined();
    // Two at once: what was refused is asked again, and the other waits as long.
    const answered = await Promise.all(
      ["x", "y"].map(async (name) => (await ask(`https://console.test/api/v1/${name}`)).json()),
    );
    expect(answered.sort()).toEqual(["first", "second"]);
    expect(asked).toEqual([1000, 1000, 8000]);
    // Known after it is over, for what the runner counts by the clock while it waits.
    expect(named("https://console.test")).toBe(8000);
  });

  it("knows when an answer is over: read whole, let go of, failed, or with no body", async () => {
    let over = 0;
    const count = () => {
      over += 1;
    };
    expect(await whenOver(new Response("whole"), count).text()).toBe("whole");
    expect(over).toBe(1);
    await whenOver(new Response(streaming(["one"])), count).body?.cancel();
    expect(over).toBe(2);
    const failing = new ReadableStream({
      pull(controller) {
        controller.error(new Error("gone"));
      },
    });
    await expect(whenOver(new Response(failing), count).text()).rejects.toThrow("gone");
    expect(over).toBe(3);
    expect(whenOver(new Response(null, { status: 204 }), count).status).toBe(204);
    expect(over).toBe(4);
  });
});

describe("what a wake source reaches", () => {
  it("is its messenger over TLS, and nothing a word sends it on to", async () => {
    const asked: [string, RequestInit | undefined][] = [];
    const ask = messengerFetch((async (address: string, init?: RequestInit) => {
      asked.push([address, init]);
      return new Response("{}");
    }) as typeof fetch);
    const init = { method: "POST", headers: {}, signal: new AbortController().signal };
    await ask("https://slack.com/api/auth.test", init);
    await ask("https://discord.com/api/v10/users/@me", init);
    expect(asked.map(([address]) => address)).toHaveLength(2);
    expect(asked.map(([, one]) => one?.redirect)).toEqual(["error", "error"]);
    for (const address of [
      "http://slack.com/api/auth.test",
      "https://slack.com:8443/api/auth.test",
      "https://slack.com.example.test/",
      "https://notslack.com/",
      "https://127.0.0.1/",
      "https://metadata.internal/",
    ]) {
      await expect(ask(address, init), address).rejects.toThrow("its messenger alone");
    }
    expect(asked).toHaveLength(2);
  });

  it("listens at a messenger's own sockets", () => {
    const opened: string[] = [];
    const open = messengerSocket((address) => opened.push(address));
    open("wss://wss-primary.slack.com/link/?ticket=1");
    open("wss://gateway.discord.gg/?v=10");
    for (const address of [
      "ws://wss-primary.slack.com/",
      "wss://slack.com.example.test/",
      "wss://evilslack.com/",
      "wss://gateway.discord.gg:444/",
      "wss://localhost/",
    ]) {
      expect(() => open(address), address).toThrow("its messenger alone");
    }
    expect(opened).toHaveLength(2);
  });
});
