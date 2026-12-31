import { describe, expect, it } from "vitest";
import type { PinnedAnswer, PinnedRequest } from "./pinned-https.js";
import { publicFetch } from "./public-fetch.js";

// What is asked at an address an account named (ADR-0394): https, a public address, the one it
// resolved to, and no other.

const answering = (
  over: Partial<PinnedAnswer> = {},
  addresses: readonly string[] = ["1.1.1.1"],
) => {
  const sent: PinnedRequest[] = [];
  let closed = false;
  const fetch = publicFetch({
    resolve: async () => addresses,
    send: async (request) => {
      sent.push(request);
      return {
        status: 200,
        headers: { "content-type": "application/json" },
        body: (async function* () {
          yield new TextEncoder().encode('{"a":');
          yield new TextEncoder().encode("1}");
        })(),
        close: () => {
          closed = true;
        },
        ...over,
      };
    },
  });
  return { fetch, sent, closed: () => closed };
};

describe("a fetch for an address an account named", () => {
  it("asks the address the host resolved to, with what it was given, and hands the answer on", async () => {
    const { fetch, sent } = answering();
    const answer = await fetch("https://other.example/api/v1/writers", {
      method: "POST",
      headers: { authorization: "Bearer x" },
      body: '{"b":2}',
    });
    expect(await answer.json()).toEqual({ a: 1 });
    expect(sent).toMatchObject([
      { address: "1.1.1.1", method: "POST", headers: { authorization: "Bearer x" } },
    ]);
    expect(new TextDecoder().decode(sent[0]?.body)).toBe('{"b":2}');
  });

  it("asks nothing that is not public, in whole, nor over another way than https", async () => {
    for (const addresses of [["10.0.0.8"], ["169.254.169.254"], ["1.1.1.1", "127.0.0.1"], []]) {
      const { fetch, sent } = answering({}, addresses);
      await expect(fetch("https://other.example/api/v1/me")).rejects.toThrow("no public address");
      expect(sent).toEqual([]);
    }
    const { fetch, sent } = answering();
    await expect(fetch("http://other.example/api/v1/me")).rejects.toThrow("none that is asked");
    await expect(fetch("https://a:b@other.example/api/v1/me")).rejects.toThrow(
      "none that is asked",
    );
    expect(sent).toEqual([]);
  });

  it("follows no redirect, and lets go of what is read no further", async () => {
    const moved = answering({ status: 302, headers: { location: "https://169.254.169.254/" } });
    expect((await moved.fetch("https://other.example/api/v1/me")).status).toBe(302);
    expect(moved.sent).toHaveLength(1);
    const { fetch, closed } = answering();
    await (await fetch("https://other.example/api/v1/me")).body?.cancel();
    expect(closed()).toBe(true);
    expect((await answering({ status: 204 }).fetch("https://other.example/x")).body).toBeNull();
  });

  it("waits no longer for a resolver than it was let", async () => {
    const fetch = publicFetch({ resolve: () => new Promise(() => undefined) });
    const over = new AbortController();
    const asked = fetch("https://other.example/api/v1/me", { signal: over.signal });
    over.abort(new Error("late"));
    await expect(asked).rejects.toThrow("late");
  });
});
