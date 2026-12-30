import { MAX_PLUGIN_SECRET_LENGTH } from "@skillcdn/console/api";
import {
  MAX_PLUGIN_OUTBOUND_BYTES,
  type PluginFetchInit,
  PluginRefusal,
} from "@skillcdn/console/plugin";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { serveTls, type TlsServer } from "../testing/tls-server.js";
import {
  httpsSend,
  Outbound,
  type OutboundAnswer,
  type OutboundSend,
  type SecretAccess,
} from "./outbound.js";

// A plugin's outbound request with the wire answered from here
// (docs/specs/plugins/outbound-requests-and-secrets.md, "Outbound requests and secrets",
// `ctx.fetch`; ADR-0070): the methods it may use, what a plugin reads of an answer to a request the
// console put a secret into or was to seal one out of, and the hosts a secret is sealed from; and
// the wire itself, against a server of the test's own. What a server sends back of the request
// never hands the plugin a secret.

type Sent = Parameters<OutboundSend>[0];

/** What the plugin was consented to reach; an address too, as a test may write one in the URL. */
const CONSENT = [
  "outbound:api.example.test",
  "outbound:*.elsewhere.test",
  "outbound:10.0.0.7",
  "outbound:93.184.216.34",
];
const encode = (text: string) => new TextEncoder().encode(text);
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

/**
 * The plugin's secret settings as the registry answers them: a value where one is set, the hosts
 * it is pinned to, and for a keyed one (ADR-0111) its bound and the values it keeps by key.
 */
const SETTINGS: Readonly<
  Record<
    string,
    {
      readonly value?: string;
      /** When the value stops being one to use, by the test's clock. */
      readonly expiresAt?: Date;
      readonly hosts?: readonly string[];
      readonly keyed?: { readonly max: number };
      readonly keys?: Readonly<Record<string, string>>;
    }
  >
> = {
  apiToken: { value: "t0k/3n" },
  pair: { value: "client:s3cr3t" },
  // Past its expiry since the very moment the test's clock says.
  lapsed: { value: "l4psed", expiresAt: new Date("2026-11-08T12:00:00.000Z") },
  botToken: { hosts: ["api.example.test"] },
  pinned: { value: "p1n", hosts: ["*.elsewhere.test"] },
  teamToken: { hosts: ["api.example.test"], keyed: { max: 2 }, keys: { T1: "xoxb-t1-s3cret" } },
};

function harness(
  answer: (input: Sent) => OutboundAnswer,
  options: {
    readonly keepsNothingMore?: boolean;
    /** The addresses each host resolves to; a public one when left out. */
    readonly resolve?: (host: string) => Promise<readonly string[]>;
    readonly perMinute?: number;
  } = {},
) {
  const sent: Sent[] = [];
  const sealed: { name: string; key?: string; value: string; host: string }[] = [];
  // The lines the console logs of the requests, as it writes them.
  const logged: Record<string, unknown>[] = [];
  // What the keyed secrets keep, changed by what is sealed, as the registry's table would be.
  const kept = new Map(
    Object.entries(SETTINGS).map(([name, setting]) => [
      name,
      new Map(Object.entries(setting.keys ?? {})),
    ]),
  );
  const outbound = new Outbound({
    clock: { now: () => new Date("2026-11-08T12:00:00.000Z") },
    perMinute: options.perMinute,
    logger: pino(
      { level: "info" },
      { write: (line: string) => logged.push(JSON.parse(line) as Record<string, unknown>) },
    ),
    resolve: options.resolve ?? (async () => ["93.184.216.34"]),
    send: async (input) => {
      sent.push(input);
      return answer(input);
    },
  });
  const secrets: SecretAccess = {
    sealable: async (name) => {
      const setting = SETTINGS[name];
      if (setting === undefined) {
        throw new PluginRefusal("plugin.invalid_args", `${name} is not a secret setting`);
      }
      return {
        hosts: setting.hosts,
        keyed:
          setting.keyed === undefined
            ? undefined
            : { max: setting.keyed.max, keys: new Set(kept.get(name)?.keys()) },
      };
    },
    open: async (name, key) => {
      const setting = SETTINGS[name];
      const value = key === undefined ? setting?.value : kept.get(name)?.get(key);
      return value === undefined
        ? undefined
        : { value, expiresAt: setting?.expiresAt, hosts: setting?.hosts };
    },
    seal: async (name, key, value, _expiresAt, host) => {
      if (options.keepsNothingMore === true) {
        return false;
      }
      if (key !== undefined) {
        kept.get(name)?.set(key, value);
      }
      sealed.push({ name, ...(key === undefined ? {} : { key }), value, host });
      return true;
    },
  };
  const fetch = (url: string, init: PluginFetchInit) =>
    outbound.fetch("leave", CONSENT, url, init, secrets);
  return { fetch, sent, sealed, logged };
}

/** A server that sends the request back, as one answering TRACE does, or an endpoint made to echo. */
const echo = (input: Sent): OutboundAnswer => ({
  status: 200,
  headers: {
    "content-type": "application/json",
    "x-echo-authorization": input.headers.authorization ?? "",
  },
  bytes: encode(
    JSON.stringify({
      method: input.method,
      url: input.url.href,
      headers: input.headers,
      body: input.body === undefined ? null : text(input.body),
    }),
  ),
});

async function codeOf(attempt: Promise<unknown>): Promise<string | undefined> {
  try {
    await attempt;
    return "sent";
  } catch (error) {
    return (error as { readonly code?: string }).code;
  }
}

describe("where a plugin's request goes", () => {
  const API = "https://api.example.test/";

  it.each([
    ["the console's own machine", ["127.0.0.1"]],
    ["a network of its own", ["10.0.0.7"]],
    ["where a platform hands out its credentials", ["169.254.169.254"]],
    ["a private address of IPv6", ["fd00::1"]],
    ["a public address and a private one", ["93.184.216.34", "192.168.0.10"]],
    ["nothing", []],
  ])("is no host whose name resolves to %s", async (_, addresses) => {
    const { fetch, sent } = harness(echo, { resolve: async () => addresses });
    const attempt = fetch(API, { secret: { name: "apiToken", as: "bearer" } });
    await expect(attempt).rejects.toMatchObject({
      code: "plugin.forbidden",
      message: "api.example.test does not resolve to a public address the console reaches",
    });
    expect(sent).toEqual([]);
  });

  it("is no host the resolver cannot answer for, and no address written in the URL", async () => {
    const { fetch, sent } = harness(echo, {
      resolve: (host) => Promise.reject(new Error(`${host}: ENOTFOUND`)),
    });
    expect(await codeOf(fetch(API, {}))).toBe("plugin.forbidden");
    // A capability names a host by its name: one that names an address opens nothing.
    expect(await codeOf(fetch("https://10.0.0.7/", {}))).toBe("plugin.forbidden");
    expect(await codeOf(fetch("https://93.184.216.34/", {}))).toBe("plugin.forbidden");
    expect(sent).toEqual([]);
  });

  it("is the address that was checked, for the transport to connect to", async () => {
    const asked: string[] = [];
    const { fetch, sent } = harness(echo, {
      resolve: async (host) => {
        asked.push(host);
        return ["93.184.216.34", "2606:2800:220:1::1"];
      },
    });
    await fetch(API, {});
    expect(asked).toEqual(["api.example.test"]);
    expect(sent.map((one) => [one.url.href, one.address])).toEqual([[API, "93.184.216.34"]]);
  });

  it.each(["http:", "ftp:", "file:", "data:"])(
    "is https alone, never %s, with a secret or without one",
    async (protocol) => {
      const { fetch, sent } = harness(echo);
      for (const init of [{}, { secret: { name: "apiToken", as: "bearer" } }] as const) {
        await expect(fetch(`${protocol}//api.example.test/`, init)).rejects.toMatchObject({
          code: "plugin.invalid_args",
          message: "an outbound request is https",
        });
      }
      expect(sent).toEqual([]);
    },
  );

  it("is a host the plugin was consented to, and no other", async () => {
    const { fetch, sent } = harness(echo);
    for (const host of ["other.example.test", "elsewhere.test", "api.example.test.evil.test"]) {
      expect(await codeOf(fetch(`https://${host}/`, {})), host).toBe("plugin.forbidden");
    }
    expect(await codeOf(fetch("api.example.test", {}))).toBe("plugin.invalid_args");
    expect(sent).toEqual([]);
    expect(await codeOf(fetch("https://a.elsewhere.test/", {}))).toBe("sent");
  });

  it("is reached so many times a minute, whatever it asks for there", async () => {
    const { fetch, sent } = harness(echo, { perMinute: 2 });
    expect(await codeOf(fetch(`${API}one`, {}))).toBe("sent");
    expect(await codeOf(fetch("https://a.elsewhere.test/two", { method: "POST" }))).toBe("sent");
    await expect(fetch(`${API}three`, {})).rejects.toMatchObject({
      code: "plugin.rate_limited",
      message: "the plugin makes 2 outbound requests a minute",
    });
    expect(sent).toHaveLength(2);
  });
});

describe("what was read of a service for a plugin", () => {
  it("is told by its bytes, of an answer refused for its length too", async () => {
    const came: unknown[] = [];
    const outbound = new Outbound({
      clock: { now: () => new Date("2026-11-08T12:00:00.000Z") },
      logger: pino({ level: "silent" }),
      resolve: async () => ["93.184.216.34"],
      send: async ({ url, maxBytes }) => {
        if (url.pathname === "/long") {
          throw new PluginRefusal("plugin.too_many", `the answer is over ${maxBytes} bytes`);
        }
        return { status: 200, headers: {}, bytes: encode("x".repeat(64)) };
      },
      came: (key, what) => came.push({ key, ...what }),
    });
    const none: SecretAccess = {
      sealable: () => Promise.reject(new Error("no secret is named here")),
      open: () => Promise.reject(new Error("no secret is named here")),
      seal: () => Promise.reject(new Error("no secret is named here")),
    };
    const fetch = (path: string) =>
      outbound.fetch(
        "tally",
        ["outbound:api.example.test"],
        `https://api.example.test${path}`,
        {},
        none,
      );
    await fetch("/short");
    await expect(fetch("/long")).rejects.toMatchObject({ code: "plugin.too_many" });
    expect(came).toEqual([
      { key: "tally", bytes: 64 },
      { key: "tally", bytes: MAX_PLUGIN_OUTBOUND_BYTES },
    ]);
  });
});

describe("a plugin's request over https, to a server of the test's own", () => {
  const HOST = "api.example.test";
  let server: TlsServer;
  beforeAll(async () => {
    server = await serveTls(HOST, (request, response) => {
      response.writeHead(request.url === "/moved" ? 302 : 200, { location: "/elsewhere" });
      if (request.url === "/slow") {
        // A byte now and then: never silent, and never done.
        const drip = setInterval(() => response.write("."), 20);
        response.on("close", () => clearInterval(drip));
      } else {
        response.end("x".repeat(64));
      }
    });
  });
  afterAll(() => server.close());
  const send = (path: string, bounds: { timeoutMs?: number; maxBytes?: number } = {}) =>
    httpsSend(server.ca)({
      url: server.url(path),
      address: "127.0.0.1",
      method: "GET",
      headers: {},
      body: undefined,
      timeoutMs: 10_000,
      maxBytes: 64,
      ...bounds,
    });

  it("is answered whole at the bound, and refused a byte past it", async () => {
    expect(text((await send("/")).bytes)).toBe("x".repeat(64));
    await expect(send("/", { maxBytes: 63 })).rejects.toMatchObject({
      code: "plugin.too_many",
      message: "the answer is over 63 bytes",
    });
  });

  it("follows no redirect", async () => {
    const moved = await send("/moved");
    expect([moved.status, moved.headers.location]).toEqual([302, "/elsewhere"]);
  });

  it("ends when its time is over, though the host sends a byte now and then", async () => {
    await expect(send("/slow", { timeoutMs: 200, maxBytes: 1_000_000 })).rejects.toMatchObject({
      code: "plugin.timeout",
      message: "the host did not answer in time",
    });
  });
});

describe("the methods a plugin's request may use", () => {
  it("takes GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS, and refuses TRACE and any other before anything is sent", async () => {
    const { fetch, sent } = harness(echo);
    for (const method of ["get", "HEAD", "post", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
      expect(await codeOf(fetch("https://api.example.test/", { method })), method).toBe("sent");
    }
    expect(sent.map((one) => one.method)).toEqual([
      "GET",
      "HEAD",
      "POST",
      "PUT",
      "PATCH",
      "DELETE",
      "OPTIONS",
    ]);
    sent.length = 0;
    for (const method of ["TRACE", "trace", "TRACK", "CONNECT", "PROPFIND", "GET ", "", 7, null]) {
      expect(
        await codeOf(
          fetch("https://api.example.test/", {
            method: method as string,
            secret: { name: "apiToken", as: "bearer" },
          }),
        ),
        String(method),
      ).toBe("plugin.invalid_args");
    }
    expect(sent).toEqual([]);
    expect(await codeOf(fetch("https://api.example.test/", {}))).toBe("sent");
    expect(sent[0]?.method).toBe("GET");
  });
});

describe("the body of a plugin's request (ADR-0284)", () => {
  it("goes as its bytes up to the bound of an answer, and is refused past it or as anything else before anything is sent", async () => {
    const { fetch, sent } = harness(() => ({ status: 204, headers: {}, bytes: new Uint8Array(0) }));
    const whole = new Uint8Array(MAX_PLUGIN_OUTBOUND_BYTES).fill(7);
    expect(await codeOf(fetch("https://api.example.test/", { method: "PUT", body: whole }))).toBe(
      "sent",
    );
    expect(sent[0]?.body).toBe(whole);
    expect(
      await codeOf(fetch("https://api.example.test/", { method: "POST", body: "écrit" })),
    ).toBe("sent");
    expect(Array.from(sent[1]?.body ?? [])).toEqual(Array.from(encode("écrit")));
    sent.length = 0;
    const over = new Uint8Array(MAX_PLUGIN_OUTBOUND_BYTES + 1);
    expect(await codeOf(fetch("https://api.example.test/", { method: "PUT", body: over }))).toBe(
      "plugin.too_many",
    );
    // A string is counted by the bytes it goes as: two of UTF-8 for this letter.
    const letters = "é".repeat(MAX_PLUGIN_OUTBOUND_BYTES / 2 + 1);
    expect(await codeOf(fetch("https://api.example.test/", { method: "PUT", body: letters }))).toBe(
      "plugin.too_many",
    );
    // What the type promises is all a body may be: the thread's message may hold anything.
    for (const odd of [[1, 2, 3], { 0: 1 }, new ArrayBuffer(4), new DataView(new ArrayBuffer(4))]) {
      expect(
        await codeOf(
          fetch("https://api.example.test/", { method: "PUT", body: odd as unknown as string }),
        ),
      ).toBe("plugin.invalid_args");
    }
    expect(sent).toEqual([]);
  });
});

describe("what a plugin reads of an answer", () => {
  it("never a secret the console put in, sent back in the answer's headers or its body", async () => {
    const { fetch, sent } = harness(echo);
    const answer = await fetch("https://api.example.test/echo", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hello: "there" }),
      secrets: [
        { name: "apiToken", as: "bearer" },
        { name: "pair", as: "body:credentials" },
      ],
    });
    expect(sent[0]?.headers.authorization).toBe("Bearer t0k/3n");
    const read = `${JSON.stringify(answer.headers)} ${text(answer.bytes)}`;
    for (const secret of ["t0k/3n", "t0k%2F3n", "s3cr3t"]) {
      expect(read).not.toContain(secret);
    }
    expect(answer.headers["x-echo-authorization"]).toBe("Bearer [withheld]");
    const echoed = JSON.parse(text(answer.bytes)) as {
      headers: Record<string, string>;
      body: string;
    };
    expect(echoed.headers.authorization).toBe("Bearer [withheld]");
    expect(JSON.parse(echoed.body)).toEqual({ hello: "there", credentials: "[withheld]" });
    expect(answer.sealed).toBeUndefined();
  });

  it("never basic authentication's pair, in the base64 the header carried it in", async () => {
    const { fetch } = harness(echo);
    const answer = await fetch("https://api.example.test/echo", {
      secret: { name: "pair", as: "basic" },
    });
    expect(answer.headers["x-echo-authorization"]).toBe("Basic [withheld]");
    expect(text(answer.bytes)).not.toContain(Buffer.from("client:s3cr3t").toString("base64"));
    expect(JSON.parse(text(answer.bytes)).headers.authorization).toBe("Basic [withheld]");
  });

  it("never a secret placed under a scheme of the plugin's own, as the header carried it or encoded again (ADR-0328)", async () => {
    // A server that sends the request back, and the `authorization` header once more in base64.
    const { fetch, sent } = harness((input) => {
      const back = echo(input);
      return {
        ...back,
        headers: {
          ...back.headers,
          "x-echo-encoded": Buffer.from(input.headers.authorization ?? "").toString("base64"),
        },
      };
    });
    const answer = await fetch("https://api.example.test/echo", {
      headers: { authorization: "Bot the-plugin-s-own", accept: "application/json" },
      secret: { name: "apiToken", as: "authorization:Bot" },
    });
    // The console's header takes the place of the plugin's own, and the rest goes as it was.
    expect(sent[0]?.headers).toEqual({ authorization: "Bot t0k/3n", accept: "application/json" });
    const read = `${JSON.stringify(answer.headers)} ${text(answer.bytes)}`;
    for (const secret of ["t0k/3n", "t0k%2F3n", "t0k\\/3n"]) {
      expect(read).not.toContain(secret);
    }
    expect(answer.headers["x-echo-authorization"]).toBe("Bot [withheld]");
    expect(JSON.parse(text(answer.bytes)).headers.authorization).toBe("Bot [withheld]");
    // The value is too short to be looked for in base64 (ADR-0079); a token as a service hands one
    // out is not, and is found behind its scheme.
    const long = harness((input) => ({
      status: 200,
      headers: {
        "x-echo-encoded": Buffer.from(input.headers.authorization ?? "").toString("base64"),
      },
      bytes: encode(Buffer.from(input.headers.authorization ?? "").toString("base64url")),
    }));
    const encoded = await long.fetch("https://api.example.test/echo", {
      secret: { name: "teamToken", key: "T1", as: "authorization:Bot" },
    });
    expect(long.sent[0]?.headers.authorization).toBe("Bot xoxb-t1-s3cret");
    for (const [left, encoding] of [
      [encoded.headers["x-echo-encoded"] ?? "", "base64"],
      [text(encoded.bytes), "base64url"],
    ] as const) {
      expect(left).toContain("[withheld]");
      expect(
        Buffer.from(left.replaceAll("[withheld]", ""), encoding).toString("latin1"),
      ).not.toContain("xoxb-t1-s3cret");
    }
  });

  it("no request under a scheme that is not shaped as one, refused before anything is sent", async () => {
    const { fetch, sent } = harness(echo);
    for (const as of [
      "authorization:",
      "authorization:Bot x",
      "authorization:Bot\r\nx-other: 1",
      "authorization:Basic",
      `authorization:S${"x".repeat(32)}`,
    ] as const) {
      await expect(
        fetch("https://api.example.test/echo", { secret: { name: "apiToken", as } }),
        JSON.stringify(as),
      ).rejects.toMatchObject({ code: "plugin.invalid_args" });
    }
    // A secret pinned to other hosts goes to none of this one, under this placement as under any.
    expect(
      await codeOf(
        fetch("https://api.example.test/echo", {
          secret: { name: "pinned", as: "authorization:Bot" },
        }),
      ),
    ).toBe("plugin.forbidden");
    expect(sent).toEqual([]);
  });

  it("a redirect as it came, never followed, without the query secret its location carries", async () => {
    const { fetch, sent } = harness((input) => ({
      status: 302,
      headers: { location: input.url.href, "content-type": "text/html" },
      bytes: encode(`<a href="${input.url.href}">Moved</a>`),
    }));
    const answer = await fetch("https://api.example.test/authorize?x=1", {
      secret: { name: "apiToken", as: "query:key" },
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.href).toBe("https://api.example.test/authorize?x=1&key=t0k%2F3n");
    expect(answer.status).toBe(302);
    expect(answer.headers.location).toBe("https://api.example.test/authorize?x=1&key=[withheld]");
    expect(text(answer.bytes)).toBe(
      '<a href="https://api.example.test/authorize?x=1&key=[withheld]">Moved</a>',
    );
  });

  it("no body of an answer to a seal that is no JSON, and what became of the seal, sealing nothing", async () => {
    // A token endpoint that answers a form unless the request asks for JSON.
    const { fetch, sealed } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/x-www-form-urlencoded; charset=utf-8" },
      bytes: encode("access_token=gho_s3cret&scope=repo&token_type=bearer"),
    }));
    const answer = await fetch("https://api.example.test/login/oauth/access_token", {
      method: "POST",
      seal: { botToken: "$.access_token" },
    });
    expect(answer.status).toBe(200);
    expect(answer.bytes.byteLength).toBe(0);
    expect(answer.sealed).toEqual({ botToken: "not_json" });
    expect(sealed).toEqual([]);
  });

  it("the answer without what was sealed or withheld, wherever else it held it", async () => {
    const { fetch, sealed } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/json", "x-token": "xoxb-1" },
      bytes: encode(
        JSON.stringify({
          access_token: "xoxb-1",
          authed_user: { access_token: "xoxb-1" },
          credentials: { signing_secret: "s1gn" },
        }),
      ),
    }));
    const answer = await fetch("https://api.example.test/oauth/token", {
      method: "POST",
      seal: { botToken: "$.access_token", apiToken: "$.credentials" },
    });
    expect(answer.sealed).toEqual({ botToken: "sealed", apiToken: "not_a_string" });
    expect(sealed).toEqual([{ name: "botToken", value: "xoxb-1", host: "api.example.test" }]);
    expect(JSON.parse(text(answer.bytes))).toEqual({
      access_token: "[sealed]",
      authed_user: { access_token: "[withheld]" },
      credentials: "[withheld]",
    });
    expect(answer.headers["x-token"]).toBe("[withheld]");
  });

  it("no seal of an echo of a secret the request carried, as another setting", async () => {
    const { fetch, sealed } = harness(echo);
    const answer = await fetch("https://api.example.test/echo", {
      secret: { name: "apiToken", as: "bearer" },
      seal: { botToken: "$.headers.authorization" },
    });
    expect(answer.sealed).toEqual({ botToken: "echoed" });
    expect(sealed).toEqual([]);
    expect(JSON.parse(text(answer.bytes)).headers.authorization).toBe("[withheld]");
  });
});

describe("the hosts a secret is sealed from", () => {
  it("those its setting pins it to alone, refused before the request goes out", async () => {
    const { fetch, sent, sealed } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/json" },
      bytes: encode(JSON.stringify({ token: "from-elsewhere" })),
    }));
    expect(await codeOf(fetch("https://api.example.test/", { seal: { pinned: "$.token" } }))).toBe(
      "plugin.forbidden",
    );
    expect(sent).toEqual([]);
    const answer = await fetch("https://hooks.elsewhere.test/", { seal: { pinned: "$.token" } });
    expect(answer.sealed).toEqual({ pinned: "sealed" });
    // A setting that names no hosts is sealed from any the plugin reaches; a name that is no
    // secret setting is refused before anything is sent.
    expect(
      (await fetch("https://api.example.test/", { seal: { apiToken: "$.token" } })).sealed,
    ).toEqual({ apiToken: "sealed" });
    expect(sealed).toEqual([
      { name: "pinned", value: "from-elsewhere", host: "hooks.elsewhere.test" },
      { name: "apiToken", value: "from-elsewhere", host: "api.example.test" },
    ]);
    expect(await codeOf(fetch("https://api.example.test/", { seal: { nothing: "$.token" } }))).toBe(
      "plugin.invalid_args",
    );
    expect(sent).toHaveLength(2);
  });
});

describe("a secret with no value to use", () => {
  it.each([
    ["one never set", { name: "botToken", as: "bearer" }],
    ["one past its expiry", { name: "lapsed", as: "bearer" }],
    ["a keyed one with nothing under the key", { name: "teamToken", key: "T9", as: "bearer" }],
  ] as const)(
    "is refused by a code of its own, which names it, and nothing is sent: %s",
    async (_, secret) => {
      const { fetch, sent } = harness(echo);
      // Beside one that has a value, so that the refusal says which of the two is missing.
      await expect(
        fetch("https://api.example.test/", {
          secrets: [{ name: "apiToken", as: "header:x-api-key" }, secret],
        }),
      ).rejects.toMatchObject({
        code: "plugin.secret_unset",
        status: 409,
        data: { secret: secret.name },
      });
      expect(sent).toEqual([]);
    },
  );
});

describe("a secret kept per key (ADR-0111)", () => {
  /** Slack's answer to an installation: the bot's token, and the workspace it was installed in. */
  const installed = (team: unknown) => (): OutboundAnswer => ({
    status: 200,
    headers: { "content-type": "application/json" },
    bytes: encode(
      JSON.stringify({ ok: true, access_token: "xoxb-new-s3cret", team: { id: team } }),
    ),
  });

  it("sealed under the key the same answer names, or under the key the plugin names", async () => {
    const { fetch, sealed } = harness(installed("T2"));
    const answer = await fetch("https://api.example.test/oauth.v2.access", {
      method: "POST",
      seal: { teamToken: { path: "$.access_token", key: "$.team.id", expiresIn: 3600 } },
    });
    expect(answer.sealed).toEqual({ teamToken: "sealed" });
    // The key is no secret, and stays in the answer for the plugin to read.
    expect(JSON.parse(text(answer.bytes))).toEqual({
      ok: true,
      access_token: "[sealed]",
      team: { id: "T2" },
    });
    const literal = await fetch("https://api.example.test/oauth.v2.access", {
      method: "POST",
      seal: { teamToken: { path: "$.access_token", key: "T1" } },
    });
    expect(literal.sealed).toEqual({ teamToken: "sealed" });
    expect(sealed).toEqual([
      { name: "teamToken", key: "T2", value: "xoxb-new-s3cret", host: "api.example.test" },
      { name: "teamToken", key: "T1", value: "xoxb-new-s3cret", host: "api.example.test" },
    ]);
  });

  it("refused before the request goes out, sealed without a key or with one where the secret keeps one value", async () => {
    const { fetch, sent } = harness(installed("T2"));
    for (const seal of [
      { teamToken: "$.access_token" },
      { teamToken: { path: "$.access_token" } },
      { botToken: { path: "$.access_token", key: "T2" } },
      { teamToken: { path: "$.access_token", key: "T 2" } },
      { teamToken: { path: "$.access_token", key: 2 } },
      { teamToken: { path: "$.access_token", key: "x".repeat(65) } },
    ]) {
      expect(
        await codeOf(fetch("https://api.example.test/", { seal } as unknown as PluginFetchInit)),
      ).toBe("plugin.invalid_args");
    }
    expect(
      await codeOf(
        fetch("https://api.example.test/", {
          secret: { name: "teamToken", key: "T 1", as: "bearer" },
        }),
      ),
    ).toBe("plugin.invalid_args");
    expect(sent).toEqual([]);
  });

  it("never sealed, and withheld, where the answer holds no key as a key is spelled", async () => {
    for (const team of [undefined, 42, "T 2", "", "x".repeat(65)]) {
      const { fetch, sealed } = harness(installed(team));
      const answer = await fetch("https://api.example.test/oauth.v2.access", {
        method: "POST",
        seal: { teamToken: { path: "$.access_token", key: "$.team.id" } },
      });
      expect(answer.sealed).toEqual({ teamToken: "no_key" });
      expect(JSON.parse(text(answer.bytes)).access_token).toBe("[withheld]");
      expect(text(answer.bytes)).not.toContain("xoxb-new-s3cret");
      expect(sealed).toEqual([]);
    }
  });

  it("never sealed, and withheld, under a key past the secret's bound; a key it keeps is sealed again", async () => {
    const { fetch, sealed } = harness(installed("T2"));
    const seal = (key: string) =>
      fetch("https://api.example.test/oauth.v2.access", {
        method: "POST",
        seal: { teamToken: { path: "$.access_token", key } },
      });
    expect((await seal("T2")).sealed).toEqual({ teamToken: "sealed" });
    const past = await seal("T3");
    expect(past.sealed).toEqual({ teamToken: "too_many" });
    expect(JSON.parse(text(past.bytes)).access_token).toBe("[withheld]");
    expect((await seal("T1")).sealed).toEqual({ teamToken: "sealed" });
    expect(sealed.map((one) => one.key)).toEqual(["T2", "T1"]);
  });

  it("past its bound where another request took the last place meanwhile, and the value is never handed over", async () => {
    const { fetch } = harness(installed("T2"), { keepsNothingMore: true });
    const answer = await fetch("https://api.example.test/oauth.v2.access", {
      method: "POST",
      seal: { teamToken: { path: "$.access_token", key: "$.team.id" } },
    });
    expect(answer.sealed).toEqual({ teamToken: "too_many" });
    expect(text(answer.bytes)).not.toContain("xoxb-new-s3cret");
  });

  it("put into a request by its key, and an echo of it sealed under no other key", async () => {
    const { fetch, sent, sealed } = harness(echo);
    const echoed = await fetch("https://api.example.test/echo", {
      secret: { name: "teamToken", key: "T1", as: "bearer" },
      seal: { teamToken: { path: "$.headers.authorization", key: "T2" } },
    });
    expect(sent[0]?.headers.authorization).toBe("Bearer xoxb-t1-s3cret");
    expect(echoed.sealed).toEqual({ teamToken: "echoed" });
    expect(text(echoed.bytes)).not.toContain("xoxb-t1-s3cret");
    // Under the same key it is the same secret again, as a refresh token that comes back is.
    const again = await fetch("https://api.example.test/echo", {
      secret: { name: "teamToken", key: "T1", as: "bearer" },
      seal: { teamToken: { path: "$.headers.authorization", key: "T1" } },
    });
    expect(again.sealed).toEqual({ teamToken: "sealed" });
    expect(sealed).toEqual([
      { name: "teamToken", key: "T1", value: "Bearer xoxb-t1-s3cret", host: "api.example.test" },
    ]);
  });
});

describe("what a plugin names of an answer to withhold (ADR-0264)", () => {
  const TOKEN = "v3r1fy/t0k3n-9";
  /** A service that hands out, beside what was asked for, a credential the plugin has no use for. */
  const made = (): OutboundAnswer => ({
    status: 200,
    headers: { "content-type": "application/json", "x-verification": TOKEN },
    bytes: encode(
      JSON.stringify({
        ok: true,
        access_token: "xoxb-1",
        app: { id: "A1" },
        credentials: { verification_token: TOKEN, client_id: "c1" },
        echo: `token=${encodeURIComponent(TOKEN)}`,
        packed: Buffer.from(TOKEN, "utf8").toString("base64"),
      }),
    ),
  });

  it("is never read by the plugin, where it stood or wherever else the answer held it, and is kept nowhere", async () => {
    const { fetch, sealed } = harness(made);
    const answer = await fetch("https://api.example.test/apps.create", {
      method: "POST",
      withhold: ["$.credentials.verification_token", "$.app", "$.credentials.signing_secret"],
    });
    expect(answer.withheld).toEqual({
      "$.credentials.verification_token": "withheld",
      "$.app": "not_a_string",
      "$.credentials.signing_secret": "absent",
    });
    expect(JSON.parse(text(answer.bytes))).toEqual({
      ok: true,
      access_token: "xoxb-1",
      app: "[withheld]",
      credentials: { verification_token: "[withheld]", client_id: "c1" },
      echo: "token=[withheld]",
      packed: "[withheld]",
    });
    expect(answer.headers["x-verification"]).toBe("[withheld]");
    expect(text(answer.bytes)).not.toContain("v3r1fy");
    // Nothing was sealed, and a request that seals nothing says nothing of seals.
    expect(sealed).toEqual([]);
    expect(answer.sealed).toBeUndefined();
    // A request that names nothing to withhold reads the answer whole, and no word of it.
    const whole = await fetch("https://api.example.test/apps.create", { method: "POST" });
    expect(text(whole.bytes)).toContain(TOKEN);
    expect(whole.withheld).toBeUndefined();
  });

  it("no body of an answer that is no JSON, whatever it held", async () => {
    const { fetch } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      bytes: encode(`verification_token=${TOKEN}&ok=1`),
    }));
    const answer = await fetch("https://api.example.test/apps.create", {
      method: "POST",
      withhold: ["$.verification_token"],
    });
    expect(answer.status).toBe(200);
    expect(answer.bytes.byteLength).toBe(0);
    expect(answer.withheld).toEqual({ "$.verification_token": "not_json" });
  });

  it("is refused before the request goes out where a path is sealed too, spelled otherwise, or one of more than five", async () => {
    const { fetch, sent } = harness(made);
    const refused: readonly unknown[] = [
      { seal: { botToken: "$.access_token" }, withhold: ["$.access_token"] },
      {
        seal: { botToken: { path: "$.access_token", expiresIn: 60 } },
        withhold: ["$.ok", "$.access_token"],
      },
      { withhold: ["credentials.verification_token"] },
      { withhold: ["$.credentials..verification_token"] },
      { withhold: "$.credentials.verification_token" },
      { withhold: ["$.a", "$.b", "$.c", "$.d", "$.e", "$.f"] },
    ];
    for (const init of refused) {
      expect(
        await codeOf(fetch("https://api.example.test/apps.create", init as PluginFetchInit)),
      ).toBe("plugin.invalid_args");
    }
    expect(sent).toEqual([]);
  });

  it("after what the same request seals was read: a seal's key is read by the console, then withheld", async () => {
    const { fetch, sealed } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/json" },
      bytes: encode(
        JSON.stringify({
          access_token: "xoxb-t9-s3cret",
          team: { id: "T9" },
          credentials: { verification_token: TOKEN },
        }),
      ),
    }));
    const answer = await fetch("https://api.example.test/oauth.access", {
      method: "POST",
      seal: { teamToken: { path: "$.access_token", key: "$.team.id" } },
      withhold: ["$.team.id", "$.credentials.verification_token"],
    });
    expect(answer.sealed).toEqual({ teamToken: "sealed" });
    expect(sealed).toEqual([
      { name: "teamToken", key: "T9", value: "xoxb-t9-s3cret", host: "api.example.test" },
    ]);
    expect(answer.withheld).toEqual({
      "$.team.id": "withheld",
      "$.credentials.verification_token": "withheld",
    });
    expect(JSON.parse(text(answer.bytes))).toEqual({
      access_token: "[sealed]",
      team: { id: "[withheld]" },
      credentials: { verification_token: "[withheld]" },
    });
  });
});

describe("an answer that its marks would make longer than an answer may be (ADR-0267)", () => {
  const WORDS = `the answer is over ${MAX_PLUGIN_OUTBOUND_BYTES} bytes with what was taken out of it marked`;
  const refusalOf = async (attempt: Promise<unknown>): Promise<unknown> => {
    try {
      await attempt;
      return undefined;
    } catch (error) {
      return error;
    }
  };

  it("is refused as too much where a secret the request carried fills it, and logged by its bound, never by the value", async () => {
    // The secret's six characters from end to end of the longest answer: a mark of ten for each.
    const body = encode("t0k/3n".repeat(Math.floor(MAX_PLUGIN_OUTBOUND_BYTES / 6)));
    const { fetch, logged } = harness(() => ({
      status: 200,
      headers: { "content-type": "text/plain" },
      bytes: body,
    }));
    const refusal = await refusalOf(
      fetch("https://api.example.test/echo", { secret: { name: "apiToken", as: "bearer" } }),
    );
    expect(refusal).toBeInstanceOf(PluginRefusal);
    expect(refusal).toMatchObject({ code: "plugin.too_many", message: WORDS });
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      level: 40,
      plugin: "leave",
      host: "api.example.test",
      status: 200,
      bytes: body.byteLength,
      atMost: MAX_PLUGIN_OUTBOUND_BYTES,
    });
    expect(JSON.stringify(logged)).not.toContain("t0k");
  });

  it("is refused where a value of one character is sealed or withheld, and what was sealed stays sealed", async () => {
    // A tenth of the longest answer and a little, of one character: its marks alone pass the bound.
    const pad = "x".repeat(Math.ceil(MAX_PLUGIN_OUTBOUND_BYTES / 9));
    const { fetch, sealed, logged } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/json" },
      bytes: encode(JSON.stringify({ access_token: "x", flag: "x", pad })),
    }));
    expect(
      await refusalOf(
        fetch("https://api.example.test/oauth/token", { method: "POST", withhold: ["$.flag"] }),
      ),
    ).toMatchObject({ code: "plugin.too_many", message: WORDS });
    expect(
      await refusalOf(
        fetch("https://api.example.test/oauth/token", {
          method: "POST",
          seal: { botToken: "$.access_token" },
        }),
      ),
    ).toMatchObject({ code: "plugin.too_many", message: WORDS });
    expect(sealed).toEqual([{ name: "botToken", value: "x", host: "api.example.test" }]);
    expect(logged.map((line) => line.atMost)).toEqual([
      MAX_PLUGIN_OUTBOUND_BYTES,
      MAX_PLUGIN_OUTBOUND_BYTES,
    ]);
    expect(logged[1]).toMatchObject({ sealed: { botToken: "sealed" } });
  });
});

describe("a value longer than a secret may be, named to seal or to withhold (ADR-0269)", () => {
  it("is replaced where it stood and looked for nowhere else: none of its forms is made", async () => {
    // Five mebibytes that every encoding spells otherwise, a string a little over the bound that
    // the answer holds twice, and a value within the bound, looked for as before.
    const long = "ab/+".repeat((5 * 1024 * 1024) / 4);
    const over = "c/d+".repeat(MAX_PLUGIN_SECRET_LENGTH / 4 + 1);
    const within = "v3r1fy/t0k3n-9";
    const { fetch, sealed } = harness(() => ({
      status: 200,
      headers: { "content-type": "application/json", "x-verification": within },
      bytes: encode(
        JSON.stringify({
          access_token: long,
          blob: over,
          again: over,
          token: within,
          echo: within,
        }),
      ),
    }));
    const spelled = vi.spyOn(globalThis, "encodeURIComponent");
    try {
      const answer = await fetch("https://api.example.test/oauth/token", {
        method: "POST",
        seal: { botToken: "$.access_token" },
        withhold: ["$.blob", "$.token"],
      });
      expect(answer.sealed).toEqual({ botToken: "too_long" });
      expect(answer.withheld).toEqual({ "$.blob": "too_long", "$.token": "withheld" });
      expect(sealed).toEqual([]);
      // What was named is gone from where it stood, the long values no further than that.
      expect(JSON.parse(text(answer.bytes))).toEqual({
        access_token: "[withheld]",
        blob: "[withheld]",
        again: over,
        token: "[withheld]",
        echo: "[withheld]",
      });
      expect(answer.headers["x-verification"]).toBe("[withheld]");
      // The forms of the value within the bound were spelled, and of no longer one.
      const lengths = spelled.mock.calls.map(([value]) => String(value).length);
      expect(lengths).toContain(within.length);
      expect(Math.max(...lengths)).toBeLessThanOrEqual(MAX_PLUGIN_SECRET_LENGTH);
    } finally {
      spelled.mockRestore();
    }
  });
});
