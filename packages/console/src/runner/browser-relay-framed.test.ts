import { deflateRawSync, inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { HEADLESS_TOOL } from "./browser.js";
import { type FramedAt, RELAY_DONE, RELAY_WORDS, RelayRefusal } from "./browser-relay.js";
import type { AskFraming } from "./framing.js";
import { asksOf, handed, leaked, type Page, PLAIN, type Stage, stage } from "./testing/relay.js";

// A sign-in's fields in a frame that a page beside the frame's host holds (ADR-0331): typed into
// where the frame's own service tells that page from any other as one that may hold it, or where a
// supervisor approved this secret for these two hosts, and nowhere else.

const ID = "id.example.com";
const STORE = "https://store.example.com";
const EVIL = "https://evil.example.com";
const NAMED = [`frame-ancestors 'self' ${STORE}`];

/** The refusal that says how a supervisor is asked for a page around the frame. */
const unapproved = (within: string, host = ID, name = "site.password"): string =>
  RELAY_WORDS.unapproved({ host, within }, asksOf(name, { host, within }));
/** What the store is asked where a page takes an approval, and none stands. */
const TURNED_AWAY = ["look site.password", "approved site.password", "asks site.password"];

type Said = readonly string[] | undefined;
type Answers = (nth: number, around: string, address: string) => Said | Promise<Said>;
/** The page that is not there which the service is asked as from the second time, in the place of `label`'s. */
const nobody = (label: string) =>
  expect.stringMatching(
    new RegExp(`^https://(?!${label}\\.)[a-z]{${label.length}}\\.example\\.com$`),
  );
const back = (origin: string) => [`frame-ancestors 'self' ${origin}`];
/** A service that names its pages to one of them that asks, and to nobody else. */
const tells =
  (...pages: readonly string[]): Answers =>
  (_nth, around) =>
    back(pages.includes(around) ? pages.join(" ") : "");

/** A service that answers for its frame, and what it was asked. */
function service(answers: Answers): {
  readonly asked: (readonly [string, string])[];
  readonly framing: AskFraming;
} {
  const asked: (readonly [string, string])[] = [];
  return {
    asked,
    framing: async (address, around) => {
      asked.push([address, around]);
      return answers(asked.length, around, address);
    },
  };
}

/** A sign-in of `id.example.com` in a frame that `above` holds, with a secret kept for it. */
function framed(
  given: {
    readonly framing?: AskFraming | undefined;
    readonly page?: Partial<Page>;
    readonly host?: string | null;
    /** What a supervisor approved: each for `site.password` where it names no other. */
    readonly approved?: readonly (FramedAt & { readonly name?: string })[];
  } = {},
): { readonly made: Stage; readonly frame: Page } {
  const frame: Page = { host: ID, above: [STORE], path: "/widget?app=store", ...given.page };
  const made = stage({
    top: { host: "store.example.com" },
    ...(given.framing === undefined ? {} : { framing: given.framing }),
    approved: (given.approved ?? []).map((one) => ({ name: "site.password", ...one })),
  });
  made.elements.set("2_1", { page: frame, value: "", password: true });
  made.store.set("site.password", {
    value: PLAIN,
    host: given.host === undefined ? ID : given.host,
  });
  return { made, frame };
}
const fill = (made: Stage, name = "site.password") =>
  made.call("fill_secret", { uid: "2_1", name });

describe("a field in a frame within a page beside its host", () => {
  it("is typed into where the frame's own service names that page, and the answer says within which page", async () => {
    const { asked, framing } = service(tells(STORE));
    const { made } = framed({ framing });
    const typed = await fill(made);
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.password", ID, false, false, false, false, [
        "store.example.com",
      ]),
    });
    expect(typed.text).toContain("at id.example.com, in its frame within store.example.com.");
    expect(made.elements.get("2_1")?.value).toBe(PLAIN);
    // The service is asked for the frame's own address, as from the page around it, and before
    // the value is read: what the store says of the secret and of its approvals is. Then once
    // more, as from a page that is not there.
    expect(asked).toEqual([
      ["https://id.example.com/widget?app=store", STORE],
      ["https://id.example.com/widget?app=store", nobody("store")],
    ]);
    expect(made.storeCalls).toEqual([
      "look site.password",
      "approved site.password",
      "read site.password",
    ]);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);

    // A secret used for the first time belongs to the frame's host from then on.
    const first = framed({ framing, host: null });
    expect((await fill(first.made)).text).toBe(
      RELAY_DONE.typed("site.password", ID, true, false, false, false, ["store.example.com"]),
    );
    expect(first.made.store.get("site.password")?.host).toBe(ID);
    await first.made.end();
  });

  it("asks no service where the rule lets the pages be anyway, and none where its word would not do", async () => {
    const { asked, framing } = service(() => ["frame-ancestors *"]);
    // Pages of its own host and of a domain above it, as before.
    const own = framed({ framing, page: { above: [`https://${ID}`, "https://example.com"] } });
    expect((await fill(own.made)).isError).toBe(false);
    await own.made.end();
    // A page that stands under another domain, or is at an address in numbers; and one of those
    // further out, around a page that would do. A supervisor may be asked for it.
    for (const above of [
      ["https://shop.example"],
      ["https://store.example.com.evil.example"],
      ["https://10.0.0.5"],
      [STORE, "https://evil.example"],
      ["https://evil.example", STORE],
    ]) {
      const { made } = framed({ framing, page: { above } });
      const stranger = above.find((origin) => origin !== STORE) ?? "";
      expect(await fill(made), above.join(" ")).toMatchObject({
        isError: true,
        text: unapproved(new URL(stranger).host),
      });
      // Nothing was opened of the store.
      expect(made.storeCalls).toEqual(TURNED_AWAY);
      expect(handed(made, PLAIN)).toBe(false);
      await made.end();
    }
    // Two holders under one country's registry are two, whatever the service would say.
    const country = framed({
      framing,
      page: { host: "login.bank.co.uk", above: ["https://evil.co.uk"] },
      host: "login.bank.co.uk",
    });
    expect((await fill(country.made)).text).toBe(unapproved("evil.co.uk", "login.bank.co.uk"));
    await country.made.end();
    expect(asked).toEqual([]);
  });

  it("lets no page be that came by plain http or has no address to name, whoever approved what", async () => {
    const { asked, framing } = service(() => ["frame-ancestors *"]);
    for (const above of [
      ["http://store.example.com"],
      ["null"],
      ["about:blank"],
      [STORE, "http://store.example.com"],
      ["null", STORE],
    ]) {
      const { made } = framed({
        framing,
        page: { above },
        approved: [
          { host: ID, within: "store.example.com" },
          { host: ID, within: "null" },
        ],
      });
      const unsealed = above.find((origin) => origin !== STORE) ?? "";
      expect(await fill(made), above.join(" ")).toMatchObject({
        isError: true,
        text: RELAY_WORDS.framed(ID, unsealed),
      });
      // No approval would do, so none is offered, and the store is asked nothing.
      expect(made.storeCalls).toEqual([]);
      expect(handed(made, PLAIN)).toBe(false);
      await made.end();
    }
    expect(asked).toEqual([]);
  });

  it("is typed into where a supervisor approved this secret for these two hosts, and no service is asked", async () => {
    const { asked, framing } = service(() => undefined);
    for (const within of ["store.example.com", "shop.example", "shop.example:8443"]) {
      const { made } = framed({
        framing,
        page: { above: [`https://${within}`] },
        approved: [{ host: ID, within }],
      });
      expect(await fill(made), within).toMatchObject({
        isError: false,
        text: RELAY_DONE.typed("site.password", ID, false, false, false, false, [within]),
      });
      expect(made.elements.get("2_1")?.value).toBe(PLAIN);
      await made.end();
      expect(leaked(made, PLAIN)).toEqual([]);
    }
    expect(asked).toEqual([]);
    // One approved before the secret was ever used binds it as any first use does.
    const first = framed({ host: null, approved: [{ host: ID, within: "store.example.com" }] });
    expect((await fill(first.made)).isError).toBe(false);
    expect(first.made.store.get("site.password")?.host).toBe(ID);
    await first.made.end();
  });

  it("holds an approval to what it says: the secret, the frame's host and the page's, each whole", async () => {
    const near: readonly (readonly [string, FramedAt & { readonly name?: string }])[] = [
      ["another secret", { name: "other.password", host: ID, within: "store.example.com" }],
      ["another frame", { host: "login.example.com", within: "store.example.com" }],
      ["another page", { host: ID, within: "shop.example.com" }],
      ["the domain above the page", { host: ID, within: "example.com" }],
      ["a host under the page's", { host: ID, within: "eu.store.example.com" }],
      ["another port of the page's", { host: ID, within: "store.example.com:8443" }],
      ["another port of the frame's", { host: `${ID}:8443`, within: "store.example.com" }],
      ["the two the other way round", { host: "store.example.com", within: ID }],
    ];
    for (const [why, one] of near) {
      const { made } = framed({ approved: [one] });
      expect(await fill(made), why).toMatchObject({
        isError: true,
        text: unapproved("store.example.com"),
      });
      expect(made.storeCalls, why).toEqual(TURNED_AWAY);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
  });

  it("holds every page around the frame to an approval of its own, or to the service's word", async () => {
    const above = [STORE, "https://portal.example.com", "https://shop.example"];
    const pair = (within: string): FramedAt => ({ host: ID, within });
    // One approved of three: the next asked for is the one no word of the service's lets be,
    // since the other may need nobody; with that one approved, and no service to ask, the other.
    const one = framed({ page: { above }, approved: [pair("store.example.com")] });
    expect((await fill(one.made)).text).toBe(unapproved("shop.example"));
    await one.made.end();
    const last = framed({
      page: { above },
      approved: [pair("store.example.com"), pair("shop.example")],
    });
    expect((await fill(last.made)).text).toBe(unapproved("portal.example.com"));
    await last.made.end();
    // The service names the page beside it; the one of another domain stays to be approved, and
    // while it does the service, whose word would not be enough, is not asked.
    const named = service(tells(STORE, "https://portal.example.com"));
    const two = framed({
      framing: named.framing,
      page: { above },
      approved: [pair("store.example.com")],
    });
    expect((await fill(two.made)).text).toBe(unapproved("shop.example"));
    expect(named.asked).toEqual([]);
    await two.made.end();
    // Both together let all three be.
    const both = framed({
      framing: named.framing,
      page: { above },
      approved: [pair("store.example.com"), pair("shop.example")],
    });
    const typed = await fill(both.made);
    expect(typed.isError).toBe(false);
    expect(typed.text).toContain(
      "within store.example.com and portal.example.com and shop.example.",
    );
    expect(named.asked).toHaveLength(2);
    await both.made.end();
  });

  it("hands on no host a shell would read as more than a name", async () => {
    // A browser goes to such a host, and a manager that is an agent account runs the line.
    for (const host of [
      "a$(id).example.com",
      "a;id;.example.com",
      "a&id.example.com",
      "`id`.example.com",
    ]) {
      const { made } = framed({ page: { above: [`https://${host}`] } });
      const { isError, text } = await fill(made);
      expect({ isError, text }).toEqual({
        isError: true,
        text: RELAY_WORDS.framed(ID, `https://${host}`),
      });
      expect(made.storeCalls).toEqual([]);
      await made.end();
    }
  });

  it("types nothing where the console does not say what is approved, whatever the service says", async () => {
    const lost = "The console did not answer.";
    const { asked, framing } = service(() => NAMED);
    const made = stage({
      top: { host: "store.example.com" },
      framing,
      approved: new RelayRefusal(lost),
    });
    made.elements.set("2_1", { page: { host: ID, above: [STORE], path: "/widget" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: ID });
    expect(await fill(made)).toMatchObject({ isError: true, text: lost });
    expect(asked).toEqual([]);
    expect(made.elements.get("2_1")?.value).toBe("");
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("says of a field the page keeps for its next step that the page around may not be there, first", async () => {
    // What is wrong for good comes before what the next step mends.
    for (const [approved, text] of [
      [[], unapproved("store.example.com")],
      [[{ host: ID, within: "store.example.com" }], RELAY_WORDS.notFocused],
    ] as const) {
      const { made, frame } = framed({ approved });
      made.elements.set("2_1", { page: frame, value: "", password: true, hidden: "flat" });
      expect(await fill(made)).toMatchObject({ isError: true, text });
      expect(handed(made, PLAIN)).toBe(false);
      await made.end();
    }
  });

  it("reads what is approved each time: one taken back is typed into no more, one given is at once", async () => {
    const approved: (FramedAt & { readonly name: string })[] = [];
    const frame: Page = { host: ID, above: [STORE], path: "/widget" };
    const made = stage({ top: { host: "store.example.com" }, approved });
    made.elements.set("2_1", { page: frame, value: "", password: true });
    made.store.set("site.password", { value: PLAIN, host: ID });
    expect((await fill(made)).text).toBe(unapproved("store.example.com"));
    approved.push({ name: "site.password", host: ID, within: "store.example.com" });
    expect((await fill(made)).isError).toBe(false);
    approved.length = 0;
    expect((await fill(made)).text).toBe(unapproved("store.example.com"));
    await made.end();
  });

  it("hands on how a supervisor is asked, with what the account does until then", () => {
    const words = unapproved("store.example.com");
    // True where the service was asked and where it was not, since its word would not have done.
    expect(words).toContain(
      "id.example.com is not known to let this page hold it, and no supervisor of yours approved it.",
    );
    const { link, command } = asksOf("site.password", { host: ID, within: "store.example.com" });
    expect(words).toContain(link);
    expect(words).toContain(command);
    expect(words).toContain("You are woken once it is approved");
    // The way without anybody comes first.
    expect(words.indexOf("as a page of its own")).toBeLessThan(words.indexOf(link));
  });

  it("is typed into nowhere else: a service that names nobody, somebody else, everybody, or does not answer", async () => {
    const says: readonly (readonly [string, () => Said | Promise<Said>])[] = [
      ["no answer", () => undefined],
      ["nothing", () => []],
      ["no page", () => ["frame-ancestors 'none'"]],
      ["everybody", () => ["frame-ancestors *"]],
      ["every page of the domain", () => ["frame-ancestors https://*.example.com"]],
      ["another page of the domain", () => ["frame-ancestors https://help.example.com"]],
      ["the page in one policy of two", () => [...NAMED, "frame-ancestors 'self'"]],
      [
        "an error",
        () => {
          throw new Error("the connection was lost");
        },
      ],
    ];
    for (const [why, answers] of says) {
      const { asked, framing } = service(answers);
      const { made } = framed({ framing });
      expect(await fill(made), why).toMatchObject({
        isError: true,
        text: unapproved("store.example.com"),
      });
      expect(asked, why).toHaveLength(1);
      expect(made.storeCalls, why).toEqual(TURNED_AWAY);
      expect(made.elements.get("2_1")?.value, why).toBe("");
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
    // With nobody to ask, a supervisor is.
    const alone = framed();
    expect((await fill(alone.made)).text).toBe(unapproved("store.example.com"));
    expect(alone.made.storeCalls).toEqual(TURNED_AWAY);
    await alone.made.end();
  });

  it("takes no word of a service that does not answer plainly the second time, or lets everybody in then", async () => {
    const says: readonly (readonly [string, Said])[] = [
      // A 403 or a 404, a redirect, too many requests or a failure among them.
      ["no plain answer", undefined],
      ["everybody", ["frame-ancestors *"]],
      ["everybody by https", ["frame-ancestors 'self' https:"]],
      ["every page of the domain", ["frame-ancestors https://*.example.com"]],
      ["the page, by another port", ["frame-ancestors 'self' https://store.example.com:8443"]],
    ];
    for (const [why, second] of says) {
      const { asked, framing } = service((nth) => (nth === 1 ? NAMED : second));
      const { made } = framed({ framing });
      expect(await fill(made), why).toMatchObject({
        isError: true,
        text: unapproved("store.example.com"),
      });
      expect(asked, why).toHaveLength(2);
      expect(made.storeCalls, why).toEqual(TURNED_AWAY);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
    // Another page of its list, or no word on who may hold the frame, says by it that it knows
    // the first, whatever else its policy lets the page in the frame reach.
    for (const second of [back("https://other.example.com"), [], [`connect-src ${STORE}`]]) {
      const { framing } = service((nth) => (nth === 1 ? NAMED : second));
      const { made } = framed({ framing });
      expect((await fill(made)).isError).toBe(false);
      await made.end();
    }
  });

  /** What a stranger's page told the service of itself, by the address of the frame. */
  const told = (address: string, name = "parent") => new URL(address).searchParams.get(name) ?? "";
  const base64 = (text: string) => Buffer.from(text).toString("base64");
  const unbased = (text: string) => Buffer.from(text, "base64").toString();
  const inFours = (between: string) => (base64(EVIL).match(/.{1,4}/g) ?? []).join(between);
  const json = String.raw`{"parent":"https://evil\u002eexample.com"}`;
  const parentIn = (text: string): string => JSON.parse(text).parent;
  /** The names a service's customers may have. */
  const mayBe = (origin: string) =>
    /^https:\/\/[a-z]{3,20}\.example\.com$/.test(origin) ? origin : "";
  /** Names the page it was told of, and only where that very page asks. */
  const toItself =
    (read: (address: string) => string): Answers =>
    (_nth, around, address) =>
      back(read(address) === around ? around : "");
  /** The end of the name of the frame's own host, so that the address holds it by itself. */
  const END = "https://d.example.com";
  /** A name in letters of another script, as a browser writes it. */
  const SCRIPT = "https://xn--bcher-kva.example.com";
  it.for<readonly [string, string, Answers, number, string?]>([
    ["has one list for everybody", "/login", () => back(`https://other.example.com ${EVIL}`), 2],
    ["writes back whoever asks", "/login", (_n, around) => back(around), 2],
    [
      "writes back whoever asks beside its own page",
      "/login",
      (_n, around) => back(`${STORE} ${around}`),
      2,
    ],
    [
      "writes back what the address says",
      `/login?parent=${EVIL}`,
      (_n, _a, address) => back(told(address)),
      2,
    ],
    [
      "writes back what the address says, spelled twice",
      `/login?parent=${encodeURIComponent("https://%65vil.example.com")}`,
      (_n, _a, address) => back(decodeURIComponent(told(address))),
      0,
    ],
    // The page's own load of the frame came first: what it said was kept, or an answer to it was.
    ["kept it through a redirect, by an id in the query", "/login?flow=7f3a", () => back(EVIL), 2],
    ["kept it through a redirect, by an id in the path", "/login/7f3a", () => back(EVIL), 2],
    [
      "stands behind a cache that kept its answer",
      "/login",
      (_n, around, address) => back(address.endsWith("/login") ? EVIL : around),
      2,
    ],
    [
      "makes the page of a first label",
      "/login?tenant=evil",
      (_n, _a, address) => back(`https://${told(address, "tenant")}.example.com`),
      2,
    ],
    [
      "makes the page of a label and a zone",
      "/login?tenant=evil&zone=example.com",
      (_n, _a, address) => back(`https://${told(address, "tenant")}.${told(address, "zone")}`),
      2,
    ],
    ...([" ", ".", "+"] as const).map((between): readonly [string, string, Answers, number] => [
      `reads base64 with "${between}" after every four signs`,
      `/login?s=${between === " " ? encodeURIComponent(inFours(between)) : inFours(between)}`,
      (_n, _a, address) => back(unbased(told(address, "s"))),
      2,
    ]),
    [
      "reads base64 of JSON with a sign by its number",
      `/login?s=${encodeURIComponent(base64(json))}`,
      (_n, _a, address) => back(parentIn(unbased(told(address, "s")))),
      2,
    ],
    [
      "reads the same in a token of three parts",
      `/login?s=${["{}", json, "sig"].map((part) => Buffer.from(part).toString("base64url")).join(".")}`,
      (_n, _a, address) => back(parentIn(unbased(told(address, "s").split(".")[1] ?? ""))),
      2,
    ],
    [
      "reads base64 of UTF-16",
      `/login?s=${encodeURIComponent(Buffer.from(EVIL, "utf16le").toString("base64"))}`,
      (_n, _a, address) => back(Buffer.from(told(address, "s"), "base64").toString("utf16le")),
      2,
    ],
    [
      "reads the names of signs as HTML does",
      `/login?parent=${encodeURIComponent("https://evil&period;example.com")}`,
      (_n, _a, address) => back(told(address).replaceAll("&period;", ".")),
      2,
    ],
    [
      "reads a compressed value",
      `/login?s=${encodeURIComponent(deflateRawSync(EVIL).toString("base64"))}`,
      (_n, _a, address) =>
        back(inflateRawSync(Buffer.from(told(address, "s"), "base64")).toString()),
      2,
    ],
    [
      "writes back whoever asks by a name of a shape",
      "/login",
      (_n, around) => back(mayBe(around)),
      2,
    ],
    [
      "writes back what the address says where it is a name of a shape",
      `/login?parent=${EVIL}`,
      (_n, _a, address) => back(mayBe(told(address))),
      2,
    ],
    // A changed address gets a page that says so and names nobody: that is no word on who asks.
    [
      "writes back what the address says under a signature of its own",
      `/login?parent=${EVIL}&sig=7f3a`,
      (_n, _a, address) => back(told(address) === EVIL ? EVIL : ""),
      3,
    ],
    [
      "kept it, and takes no other address of its own to go on to",
      `/login?flow=7f3a&continue=https://${ID}/home`,
      (_n, _a, address) => back(told(address, "continue") === `https://${ID}/home` ? END : ""),
      3,
      END,
    ],
    [
      "writes back whoever asks by a name the standard allows, which keeps two hyphens there for xn--",
      "/login",
      (_n, around) => back(/^https:\/\/(?!xn)..--/.test(around) ? "" : around),
      0,
      SCRIPT,
    ],
    // Named to the very page alone, the first answer is as one of a service that knows it is, and
    // so is the second, but where the address tells of the page that is not there: nothing is
    // asked where it could not be made to.
    [
      "names the page it was told of to that page",
      `/login?parent=${encodeURIComponent(EVIL)}`,
      toItself((address) => told(address)),
      2,
    ],
    [
      "names the page it was told of in base64 to that page",
      `/login?s=${encodeURIComponent(base64(EVIL))}`,
      toItself((address) => unbased(told(address, "s"))),
      0,
    ],
    [
      "names the page it was told of in full width to that page",
      `/login?parent=${encodeURIComponent("https://evil\uff0eexample.com")}`,
      toItself((address) => new URL(told(address)).origin),
      0,
    ],
    [
      "names the page it was told of in JSON to that page",
      `/login?s=${encodeURIComponent(json)}`,
      toItself((address) => parentIn(told(address, "s"))),
      0,
    ],
  ])(
    "takes no word of a service that %s",
    async ([_why, path, answers, questions, stranger = EVIL]) => {
      // It does name the page that asks.
      expect(await answers(1, stranger, `https://${ID}${path}`)).toEqual([
        expect.stringContaining(stranger),
      ]);
      const { asked, framing } = service(answers);
      const { made } = framed({ framing, page: { above: [stranger], path } });
      const { host } = new URL(stranger);
      expect(await fill(made)).toMatchObject({ isError: true, text: unapproved(host) });
      expect(asked).toHaveLength(questions);
      expect(made.storeCalls).toEqual(TURNED_AWAY);
      expect(handed(made, PLAIN)).toBe(false);
      await made.end();
    },
  );

  it("asks of a page the address tells of as for the other there too, and of the address as it is", async () => {
    const { asked, framing } = service(tells(STORE));
    const login = (parent: string) => `/login?parent=${parent}&k=1`;
    const { made } = framed({ framing, page: { path: `${login(STORE)}#top` } });
    expect((await fill(made)).isError).toBe(false);
    const around = asked[1]?.[1] ?? "";
    expect(around).toEqual(nobody("store"));
    // Each as from the same page that is not there.
    expect(asked).toEqual([
      [`https://id.example.com${login(STORE)}#top`, STORE],
      [`https://id.example.com${login(around)}`, around],
      [`https://id.example.com${login(STORE)}`, around],
    ]);
    await made.end();
  });

  it("asks once more for each page around the frame, one of which the service writes back", async () => {
    const above = [STORE, "https://evil.example.com"];
    const { asked, framing } = service((_nth, around, address) =>
      back(`${around === STORE ? STORE : ""} ${told(address)}`),
    );
    const page = { above, path: `/login?parent=${EVIL}` };
    const { made } = framed({ framing, page });
    expect((await fill(made)).text).toBe(unapproved("evil.example.com"));
    expect(asked.map(([, around]) => around)).toEqual([STORE, nobody("store"), nobody("evil")]);
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("holds every page around the frame to it: each beside the host is named, or none is let be", async () => {
    const above = [STORE, "https://portal.example.com", "https://example.com"];
    const one = service(() => NAMED);
    const short = framed({ framing: one.framing, page: { above } });
    expect((await fill(short.made)).text).toBe(unapproved("portal.example.com"));
    await short.made.end();
    const both = service(tells(STORE, "https://portal.example.com"));
    const full = framed({ framing: both.framing, page: { above } });
    const typed = await fill(full.made);
    expect(typed.isError).toBe(false);
    expect(typed.text).toContain("within store.example.com and portal.example.com.");
    // One question for them all, as from the page right around the frame, as the browser asked
    // it; then one as for nobody in the place of each.
    expect(both.asked.map(([, around]) => around)).toEqual([
      STORE,
      nobody("store"),
      nobody("portal"),
    ]);
    await full.made.end();
    // A page that stands around itself is asked for once.
    const same = service(tells(STORE));
    const twice = framed({ framing: same.framing, page: { above: [STORE, STORE, STORE] } });
    expect((await fill(twice.made)).isError).toBe(false);
    expect(same.asked.map(([, around]) => around)).toEqual([STORE, nobody("store")]);
    await twice.made.end();
  });

  it("asks as from the page right around the frame, though that one needs no word", async () => {
    // A page of the frame's own host is nearest, and the one beside it around that.
    const above = [`https://${ID}`, STORE];
    const { asked, framing } = service((_nth, around) => (around === `https://${ID}` ? NAMED : []));
    const { made } = framed({ framing, page: { above } });
    expect((await fill(made)).isError).toBe(false);
    expect(asked.map(([, around]) => around)).toEqual([`https://${ID}`, nobody("store")]);
    await made.end();
  });

  it("asks no service about a secret that belongs elsewhere, or that the account does not keep", async () => {
    const { asked, framing } = service(() => NAMED);
    const { made } = framed({ framing, host: "id.example.org" });
    expect((await fill(made)).text).toBe(
      RELAY_WORDS.elsewhere("site.password", "id.example.org", ID),
    );
    expect((await fill(made, "missing")).text).toBe(RELAY_WORDS.noSecret("missing"));
    expect(asked).toEqual([]);
    expect(made.storeCalls).toEqual(["look site.password", "look missing"]);
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("asks the page once more after the service answered: what changed meanwhile is typed into no more", async () => {
    const changes: readonly (readonly [string, (made: Stage, frame: Page) => void, string])[] = [
      [
        "another page is around it",
        (_made, frame) => {
          frame.above = [STORE, "https://evil.example"];
        },
        RELAY_WORDS.framed(ID, "https://evil.example"),
      ],
      [
        "the frame went on to another host",
        (_made, frame) => {
          Object.assign(frame, { host: "evil.example" });
        },
        RELAY_WORDS.notAnswered(ID),
      ],
      [
        "the frame came again by plain http",
        (_made, frame) => {
          Object.assign(frame, { protocol: "http:" });
        },
        RELAY_WORDS.plain(ID),
      ],
      [
        "the field is hidden",
        (made) => {
          const field = made.elements.get("2_1");
          if (field !== undefined) {
            field.hidden = "flat";
          }
        },
        RELAY_WORDS.notFocused,
      ],
      [
        "the field is gone",
        (made) => {
          made.elements.delete("2_1");
        },
        RELAY_WORDS.notAnswered(ID),
      ],
    ];
    for (const [why, change, words] of changes) {
      let ready: () => void = () => undefined;
      const { framing } = service((nth) => {
        if (nth === 1) {
          return NAMED;
        }
        ready();
        return [];
      });
      const { made, frame } = framed({ framing });
      ready = () => change(made, frame);
      expect(await fill(made), why).toMatchObject({ isError: true, text: words });
      expect(made.storeCalls, why).toEqual(["look site.password", "approved site.password"]);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
  });

  it("asks the service each time, keeping no answer of its", async () => {
    const { asked, framing } = service((nth) => (nth === 1 ? NAMED : []));
    const { made } = framed({ framing });
    expect((await fill(made)).isError).toBe(false);
    expect((await fill(made)).text).toBe(unapproved("store.example.com"));
    expect(asked).toHaveLength(3);
    await made.end();
  });

  it("asks about no address the frame's page made up, or that is too long to hand on", async () => {
    const { asked, framing } = service(() => NAMED);
    const long = framed({ framing, page: { path: `/${"a".repeat(9_000)}` } });
    expect((await fill(long.made)).text).toBe(unapproved("store.example.com"));
    await long.made.end();
    // The numbers of `https://internal.example.com/`, put in the place of the address by a page
    // that rewrites what its scripts answer.
    const elsewhere = Buffer.from("https://internal.example.com/").toString("hex");
    const forged = framed({
      framing,
      page: { forge: (answered) => answered.replace(/:-1:[0-9a-f]+:/, `:-1:${elsewhere}:`) },
    });
    expect((await fill(forged.made)).text).toBe(unapproved("store.example.com"));
    await forged.made.end();
    expect(asked).toEqual([]);
  });

  it("says how a frame that a snapshot does not open is opened, wherever a field in one may be meant", () => {
    for (const words of [
      RELAY_WORDS.frameOther(ID),
      RELAY_WORDS.notFound("the field 1_2", "", false),
      RELAY_WORDS.notTyped(""),
    ]) {
      // First the version whose snapshot opens it as it is, then what opens it for an older one.
      const newer = words.indexOf(`${HEADLESS_TOOL.opensFrames} or later`);
      expect(newer).toBeGreaterThan(-1);
      expect(words.indexOf(HEADLESS_TOOL.install)).toBeGreaterThan(newer);
      expect(words.indexOf("role attribute by evaluate_script")).toBeGreaterThan(
        words.indexOf(HEADLESS_TOOL.install),
      );
    }
  });
});
