import { createServer, request as httpRequest, type IncomingMessage } from "node:http";
import type { RequestOptions } from "node:https";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  askedForNobody,
  createFramingAsk,
  type FramingAskOptions,
  farOnly,
  isFarAddress,
  MAX_FRAME_ADDRESS_LENGTH,
  mayBeNamed,
  namesPage,
  type Resolve,
  underOneDomain,
} from "./framing.js";

// Which pages may be around a frame that a secret is typed into, beside those of its own host
// and of a domain above it (ADR-0331): what a service's answer has to say, and how it is asked.

const PAGE = "https://store.example.com";

describe("what a frame's service says of who may hold it", () => {
  it.for([
    [`frame-ancestors ${PAGE}`],
    [`default-src 'none'; frame-ancestors 'self' ${PAGE}`],
    // Without a scheme it is the frame's own, which came by https; in capitals, with the port
    // https has anyway, or with the slash that ends an origin, it is the same page.
    ["frame-ancestors store.example.com"],
    ["FRAME-ANCESTORS HTTPS://STORE.EXAMPLE.COM"],
    [`frame-ancestors ${PAGE}:443/`],
    [`frame-ancestors\t${PAGE}\t;`],
    // Beside a word that lets anybody, the page is named all the same.
    [`frame-ancestors * ${PAGE}`],
    // A policy that says nothing of who may hold it says nothing against it either.
    [`frame-ancestors ${PAGE}`, "default-src 'self'"],
    [`script-src 'self', frame-ancestors ${PAGE}`],
    [`frame-ancestors ${PAGE}`, `frame-ancestors https://other.example.com ${PAGE}`],
  ])("takes the page as named by %j", (policies) => {
    expect(namesPage(policies, PAGE)).toBe(true);
  });

  it.for([
    [[]],
    [[""]],
    [["default-src 'self'"]],
    [["frame-ancestors"]],
    [["frame-ancestors 'none'"]],
    [["frame-ancestors 'self'"]],
    // A word for more than one address names nobody.
    [["frame-ancestors *"]],
    [["frame-ancestors https:"]],
    [["frame-ancestors https://*"]],
    [["frame-ancestors *.example.com"]],
    [["frame-ancestors https://*.example.com"]],
    [[`frame-ancestors ${PAGE}:*`]],
    // Another page: its port, its scheme, a name that begins or ends as the page's does.
    [[`frame-ancestors ${PAGE}:8443`]],
    [["frame-ancestors http://store.example.com"]],
    [["frame-ancestors https://store.example.com.evil.example"]],
    [["frame-ancestors https://my-store.example.com"]],
    [["frame-ancestors https://evil.example/store.example.com"]],
    [["frame-ancestors https://evil.example?https://store.example.com"]],
    [["frame-ancestors https://evil.example@store.example.com"]],
    [[`frame-ancestors ${PAGE}/sign-in`]],
    [[`frame-ancestors "${PAGE}"`]],
    // Another directive that names it, and one that a first of its name goes before.
    [[`frame-src ${PAGE}`]],
    [[`frame-ancestors 'self'; frame-ancestors ${PAGE}`]],
    // A name that only looks like the directive's once spaces of another kind are taken off.
    [[`\u00a0frame-ancestors ${PAGE}`]],
    // Several policies, one of which does not name it, in one header or in two.
    [[`frame-ancestors ${PAGE}`, "frame-ancestors 'self'"]],
    [[`frame-ancestors ${PAGE}, frame-ancestors https://other.example.com`]],
  ] as [string[]][])("does not take the page as named by %j", ([policies]) => {
    expect(namesPage(policies, PAGE)).toBe(false);
  });

  it("holds a page to the port it is at, and names no page by http or with no origin", () => {
    const policy = ["frame-ancestors https://store.example.com:8443 http://a.localhost null *"];
    expect(namesPage(policy, "https://store.example.com:8443")).toBe(true);
    for (const origin of [PAGE, "http://a.localhost", "null", "*", "", "https://*"]) {
      expect(namesPage(policy, origin), origin).toBe(false);
    }
  });
});

describe("whether two hosts stand under one domain", () => {
  it.for([
    ["appstore.example.com", "id.example.com"],
    ["example.com", "id.example.com"],
    ["www.example.com", "example.com"],
    ["a.shop.example.com:8443", "id.example.com"],
    ["app.service.io", "auth.service.io"],
    // Under a country's own shape the name before it is the holder's.
    ["www.bank.co.uk", "login.bank.co.uk"],
    ["shop.tool.or.kr", "id.tool.or.kr"],
  ] as const)("%s and %s do", ([one, other]) => {
    expect(underOneDomain(one, other)).toBe(true);
    expect(underOneDomain(other, one)).toBe(true);
    expect(mayBeNamed(`https://${one}`, other)).toBe(true);
  });

  it.for([
    ["id.example.com", "id.example.org"],
    ["example.com.evil.example", "id.example.com"],
    ["my-example.com", "example.com"],
    ["com", "example.com"],
    ["localhost", "localhost"],
    // Two holders under one country's registry, whatever the service names.
    ["evil.co.uk", "login.bank.co.uk"],
    ["evil.co.kr", "bank.co.kr"],
    ["evil.com.au", "bank.com.au"],
    // A name that ends in a dot is another name to a browser, and shares its last label with all.
    ["evil.com.", "example.com."],
    ["a.example.com.", "id.example.com"],
    // Addresses in numbers have no domain.
    ["10.0.0.5", "10.0.0.5"],
    ["1.0.0.5", "10.0.0.5"],
    ["[2001:db8::1]", "[2001:db8::1]"],
  ] as const)("%s and %s do not", ([one, other]) => {
    expect(underOneDomain(one, other)).toBe(false);
    expect(underOneDomain(other, one)).toBe(false);
  });

  it("is asked of no page that came by plain http, this machine's among them, or has no origin", () => {
    for (const origin of [
      "http://store.example.com",
      "http://a.app.localhost",
      "null",
      "",
      "https://store.example.com/path",
      "https://user@store.example.com",
      "https://STORE.example.com",
      "file://store.example.com",
    ]) {
      expect(mayBeNamed(origin, "id.example.com"), origin).toBe(false);
      expect(mayBeNamed(origin, "b.app.localhost"), origin).toBe(false);
    }
  });
});

describe("the question asked as for a page that is not there", () => {
  const nobody = (said: string, origin = PAGE, frame = "https://id.example.com") =>
    askedForNobody(new URL(`${frame}${said}`), origin, "W1x");

  it("is of a page beside the one around the frame: its first label another, all after it the same", () => {
    for (const [origin, around] of [
      [PAGE, "https://w1x.example.com"],
      ["https://evil.sites.example.com", "https://w1x.sites.example.com"],
      [`${PAGE}:8443`, "https://w1x.example.com:8443"],
      // A domain itself has no page beside it but another domain: a page under it, then.
      ["https://example.com:8443", "https://w1x.example.com:8443"],
      ["https://bank.co.uk:8443", "https://w1x.bank.co.uk:8443"],
    ] as const) {
      expect(nobody("/login", origin), origin).toEqual({
        address: "https://id.example.com/login",
        around,
      });
    }
  });

  it("has that page's host wherever the other's stood in the address, however it was written", () => {
    const every = (text: string, times: number): string => {
      let said = text;
      for (let time = 0; time < times; time += 1) {
        said = [...said]
          .map((one) => `%${one.charCodeAt(0).toString(16).padStart(2, "0")}`)
          .join("");
      }
      return said;
    };
    for (const said of [
      "store.example.com",
      "STORE.Example.com",
      "store%2Eexample%2ecom",
      "s%74ore.example.com",
      "%53tore.example.com",
      "store%252Eexample%25252Ecom",
      every("store.example.com", 1),
    ]) {
      expect(nobody(`/a/${said}/b?back=https%3A%2F%2F${said}%2F&k=1#${said}`), said).toEqual({
        address:
          "https://id.example.com/a/w1x.example.com/b?back=https%3A%2F%2Fw1x.example.com%2F&k=1",
        around: "https://w1x.example.com",
      });
    }
    // Each sign of a spelling spelled anew is no text to take a name out of.
    expect(nobody(`/login?back=${every("store.example.com", 2)}`)).toBeUndefined();
    // The frame's own host is never written over, though it ends as the page's does.
    expect(nobody("/login?at=store.example.com", PAGE, "https://my-store.example.com")).toEqual({
      address: "https://my-store.example.com/login?at=w1x.example.com",
      around: "https://w1x.example.com",
    });
  });

  it("is none where the address holds the page's host in a way it is not taken out of", () => {
    const hidden = (text: string, how: BufferEncoding) => Buffer.from(text).toString(how);
    const told = "https://store.example.com/x?y";
    for (const said of [
      hidden(told, "base64"),
      hidden(told, "base64").replaceAll("+", "%2B").replaceAll("=", "%3D"),
      hidden(told, "base64url"),
      hidden("STORE.example.com", "base64url"),
      // Wherever it begins in what is written together, and among other parts of one value.
      `ab${hidden(told, "base64url")}`,
      `v1.${hidden(JSON.stringify({ origin: told }), "base64url")}.c2ln`,
      hidden(encodeURIComponent(told).replaceAll(".", "%2E"), "base64url"),
      hidden(hidden(told, "base64"), "base64url"),
      hidden(told, "hex"),
      `a${hidden(told, "hex").toUpperCase()}`,
      // What a service's own reading of an address makes the page's host of.
      encodeURIComponent("https://\uff53tore.example.com"),
      encodeURIComponent("https://sto\u00adre.example.com"),
      "sto%09re.example.com",
      "%5Cu0073tore.example.com",
      "%5Cx73tore.example.com",
      "store%u002eexample.com",
      "store%2526%252346%253Bexample.com",
    ]) {
      expect(nobody(`/login?state=${said}`), said).toBeUndefined();
      expect(nobody(`/login/${said}/go`), said).toBeUndefined();
    }
    // An id and a state that hold nothing of it are asked with as they are.
    const opaque = `/login?app=${"9f2c".repeat(16)}&state=${hidden("https://help.example.com", "base64url")}&q=a+b%20c`;
    expect(nobody(opaque)?.address).toBe(`https://id.example.com${opaque}`);
  });

  it("is made of the longest address in no time worth a word, however often it is spelled anew", () => {
    const from = performance.now();
    for (let each = 0; each < 50; each += 1) {
      expect(nobody(`/login?state=%${"25".repeat(4_000)}61`)?.address).toContain(
        "/login?state=%25",
      );
    }
    expect(performance.now() - from).toBeLessThan(1_000);
  });
});

describe("the asking of a frame's service", () => {
  /** What the played service was asked, and what it answers next. */
  const asked: IncomingMessage[] = [];
  let answers: (path: string) => {
    readonly status?: number;
    readonly headers?: Record<string, string | string[]>;
    readonly late?: boolean;
    readonly drips?: boolean;
  } = () => ({});
  const server = createServer((request, response) => {
    asked.push(request);
    const { status = 200, headers = {}, late, drips } = answers(request.url ?? "");
    if (late) {
      return;
    }
    if (drips) {
      // A head that never ends, a byte now and then: each on its own is soon enough.
      request.socket.write("HTTP/1.1 200 OK\r\nX-Slow: ");
      const timer = setInterval(() => request.socket.write("a"), 5);
      request.socket.on("close", () => clearInterval(timer));
      request.socket.on("error", () => clearInterval(timer));
      return;
    }
    response.writeHead(status, headers);
    // A body that goes on for as long as it is read.
    response.write("<html>");
  });
  let port = 0;
  beforeAll(async () => {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  const sent: RequestOptions[] = [];
  /** The service played on this machine, by plain http: what would go to it goes there. */
  const played = (options: FramingAskOptions = {}) =>
    createFramingAsk({
      send: (given, answered) => {
        sent.push(given);
        const { hostname: _name, port: _port, lookup: _lookup, ...rest } = given;
        return httpRequest({ ...rest, host: "127.0.0.1", port }, answered);
      },
      ...options,
    });
  const FRAME = "https://id.example.com/widget/sign-in?app=store&k=a%20b#there";
  const names = { "Content-Security-Policy": `default-src 'self'; frame-ancestors ${PAGE}` };

  it("asks for the frame's own address as from within the page, with no cookie, and hands back the policies alone", async () => {
    answers = () => ({
      headers: {
        "Content-Security-Policy": ["frame-ancestors 'self'", `frame-ancestors ${PAGE}`],
        "Content-Security-Policy-Report-Only": "frame-ancestors https://reported.example",
        "X-Frame-Options": `ALLOW-FROM ${PAGE}`,
        "Set-Cookie": "seen=1",
      },
    });
    expect(await played()(FRAME, PAGE)).toEqual([
      "frame-ancestors 'self'",
      `frame-ancestors ${PAGE}`,
    ]);
    // A second question carries nothing the first was answered with.
    await played()(FRAME, PAGE);
    expect(asked).toHaveLength(2);
    for (const request of asked) {
      expect(request.method).toBe("GET");
      expect(request.url).toBe("/widget/sign-in?app=store&k=a%20b");
      expect(request.headers.referer).toBe(`${PAGE}/`);
      expect(Object.keys(request.headers).sort()).toEqual([
        "accept",
        "connection",
        "host",
        "referer",
      ]);
    }
    // It goes to the frame's host at the port of its address, by no agent and no proxy of the
    // process, and to whoever proves that host by its certificate alone.
    expect(sent.at(-1)).toMatchObject({
      hostname: "id.example.com",
      port: 443,
      agent: false,
      rejectUnauthorized: true,
    });
    await played()("https://id.example.com:8443/", PAGE);
    expect(sent.at(-1)).toMatchObject({ hostname: "id.example.com", port: 8443 });
  });

  it("says nothing of a policy that only reports, of any answer but a plain one, and follows no redirect", async () => {
    const before = asked.length;
    answers = () => ({
      headers: { "Content-Security-Policy-Report-Only": names["Content-Security-Policy"] },
    });
    expect(await played()(FRAME, PAGE)).toEqual([]);
    // Only a plain 200 is a word at all: none of the others is taken for a no to the page either.
    for (const status of [201, 206, 301, 302, 307, 401, 403, 404, 429, 500, 503]) {
      answers = () => ({ status, headers: { ...names, Location: "/elsewhere" } });
      expect(await played()(FRAME, PAGE), String(status)).toBeUndefined();
    }
    expect(asked.slice(before).map((request) => request.url)).toEqual(
      Array.from({ length: 12 }, () => "/widget/sign-in?app=store&k=a%20b"),
    );
  });

  it("takes no answer that something before the service had kept: it was given to whoever asked first", async () => {
    // The page around the frame is who asked first: its own load of the frame put it there.
    for (const age of ["0", "42", ""]) {
      answers = () => ({ headers: { ...names, Age: age } });
      expect(await played()(FRAME, PAGE), age).toBeUndefined();
    }
  });

  it("waits no longer than its time for an answer, for a head that drips among it, and reads no head past its bound", async () => {
    const soon = played({ withinMs: 60 });
    for (const how of [{ late: true }, { drips: true }]) {
      answers = () => how;
      const from = Date.now();
      expect(await soon(FRAME, PAGE)).toBeUndefined();
      expect(Date.now() - from).toBeLessThan(5_000);
    }
    answers = () => ({ headers: { ...names, "X-Long": "a".repeat(70 * 1024) } });
    expect(await played()(FRAME, PAGE)).toBeUndefined();
    // A long policy within the bound is read whole.
    const long = `frame-ancestors ${"https://x.example ".repeat(2_000)}${PAGE}`;
    answers = () => ({ headers: { "Content-Security-Policy": long } });
    expect(await played()(FRAME, PAGE)).toEqual([long]);
  });

  it("asks nobody for what is no address by https, or one too long, and says nothing where the connection fails", async () => {
    const before = sent.length;
    for (const address of [
      "http://id.example.com/",
      "about:blank",
      "blob:https://id.example.com/1",
      "/sign-in",
      "",
      `https://id.example.com/${"a".repeat(MAX_FRAME_ADDRESS_LENGTH)}`,
      // An address in numbers, in the ways a browser reads one: no name is looked for there.
      "https://10.0.0.5/",
      "https://93.184.216.34/",
      "https://2130706433/",
      "https://0x7f.1/",
      "https://[::1]/",
    ]) {
      expect(await played()(address, PAGE), address.slice(0, 40)).toBeUndefined();
    }
    expect(sent).toHaveLength(before);
    const failing = createFramingAsk({
      send: (given, answered) =>
        httpRequest({ ...given, hostname: "id.example.com", port: 1 }, answered),
      resolve: (_host, _options, callback) =>
        callback(Object.assign(new Error("no such name"), { code: "ENOTFOUND" }), []),
    });
    expect(await failing(FRAME, PAGE)).toBeUndefined();
  });

  it("connects to no address of this machine or its network, and to the very one it looked at", async () => {
    const before = asked.length;
    answers = () => ({ headers: names });
    // A name that leads here is asked nothing: the played service is there to answer.
    for (const address of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) {
      const near = createFramingAsk({
        send: httpRequest,
        resolve: (_host, _options, callback) =>
          callback(null, [{ address, family: address.includes(":") ? 6 : 4 }]),
      });
      expect(await near(`https://id.example.com:${port}/`, PAGE), address).toBeUndefined();
    }
    expect(asked).toHaveLength(before);

    // The name is looked for once: what a second look would find is never asked for.
    const looks: string[] = [];
    const changing: Resolve = (host, _options, callback) => {
      looks.push(host);
      callback(null, [{ address: looks.length === 1 ? "93.184.216.34" : "127.0.0.1", family: 4 }]);
    };
    const lookup = farOnly(changing);
    const found = await new Promise((resolve) =>
      lookup("id.example.com", { all: true }, (error, addresses) => resolve([error, addresses])),
    );
    expect(found).toEqual([null, [{ address: "93.184.216.34", family: 4 }]]);
    expect(looks).toEqual(["id.example.com"]);
    // Asked for one address, it hands that one; and one near address among several refuses all.
    const one = (addresses: readonly string[]) =>
      new Promise((resolve) =>
        farOnly((_host, _options, callback) =>
          callback(
            null,
            addresses.map((address) => ({ address, family: 4 })),
          ),
        )("id.example.com", {}, (error, address, family) =>
          resolve(error === null ? [address, family] : "refused"),
        ),
      );
    expect(await one(["93.184.216.34"])).toEqual(["93.184.216.34", 4]);
    expect(await one(["93.184.216.34", "10.0.0.5"])).toBe("refused");
    expect(await one([])).toBe("refused");
  });

  it("tells an address of the internet from one of a machine's own network", () => {
    for (const address of ["93.184.216.34", "17.32.194.6", "2606:4700::1111", "2a00:1450::200e"]) {
      expect(isFarAddress(address), address).toBe(true);
    }
    for (const address of [
      "0.0.0.0",
      "10.1.2.3",
      "100.64.0.1",
      "127.0.0.53",
      "169.254.169.254",
      "172.31.255.1",
      "192.168.0.1",
      "224.0.0.251",
      "255.255.255.255",
      "::",
      "::1",
      "::ffff:93.184.216.34",
      "64:ff9b::a00:5",
      "2002:a00:5::1",
      "2001:0:4136:e378::1",
      "fd00::1",
      "fe80::1",
      "ff02::1",
      "id.example.com",
      "",
    ]) {
      expect(isFarAddress(address), address).toBe(false);
    }
  });
});
