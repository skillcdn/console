import { describe, expect, it } from "vitest";
import { RELAY_DONE, RELAY_WORDS } from "./browser-relay.js";
import type { AskFraming } from "./framing.js";
import { handed, leaked, type Page, PLAIN, type Stage, stage } from "./testing/relay.js";

// A sign-in's fields in a frame that a page beside the frame's host holds (ADR-0331): typed into
// where the frame's own service names that page as one that may hold it, and nowhere else.

const ID = "id.example.com";
const STORE = "https://store.example.com";
const NAMED = [`frame-ancestors 'self' ${STORE}`];

type Said = readonly string[] | undefined;
/** The page that is not there which the service is asked as from, the second time. */
const NOBODY = expect.stringMatching(/^https:\/\/w\d+x\.example\.com$/);
const back = (origin: string) => [`frame-ancestors 'self' ${origin}`];

/** A service that answers for its frame, and what it was asked. */
function service(answers: (nth: number, around: string, address: string) => Said | Promise<Said>): {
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
  } = {},
): { readonly made: Stage; readonly frame: Page } {
  const frame: Page = { host: ID, above: [STORE], path: "/widget?app=store", ...given.page };
  const made = stage({
    top: { host: "store.example.com" },
    ...(given.framing === undefined ? {} : { framing: given.framing }),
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
    const { asked, framing } = service(() => NAMED);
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
    // the value is read: the names of the secrets are, which say whose it is. Then once more, as
    // from a page that is not there.
    expect(asked).toEqual([
      ["https://id.example.com/widget?app=store", STORE],
      ["https://id.example.com/widget?app=store", NOBODY],
    ]);
    expect(made.storeCalls).toEqual(["look site.password", "read site.password"]);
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
    // A page that stands under another domain, came by plain http, has no origin or is at an
    // address in numbers; and one of those further out, around a page that would do.
    for (const above of [
      ["https://shop.example"],
      ["https://store.example.com.evil.example"],
      ["http://store.example.com"],
      ["null"],
      ["https://10.0.0.5"],
      [STORE, "https://evil.example"],
      ["https://evil.example", STORE],
    ]) {
      const { made } = framed({ framing, page: { above } });
      const stranger = above.find((origin) => origin !== STORE) ?? "";
      expect(await fill(made), above.join(" ")).toMatchObject({
        isError: true,
        text: RELAY_WORDS.framed(ID, stranger),
      });
      // Nothing was read of the store either.
      expect(made.storeCalls).toEqual([]);
      expect(handed(made, PLAIN)).toBe(false);
      await made.end();
    }
    // Two holders under one country's registry are two, whatever the service would say.
    const country = framed({
      framing,
      page: { host: "login.bank.co.uk", above: ["https://evil.co.uk"] },
      host: "login.bank.co.uk",
    });
    expect((await fill(country.made)).text).toBe(
      RELAY_WORDS.framed("login.bank.co.uk", "https://evil.co.uk"),
    );
    await country.made.end();
    expect(asked).toEqual([]);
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
        text: RELAY_WORDS.framed(ID, STORE),
      });
      expect(asked, why).toHaveLength(1);
      expect(made.storeCalls, why).toEqual(["look site.password"]);
      expect(made.elements.get("2_1")?.value, why).toBe("");
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
    // With nobody to ask, the rule stands as it was.
    const alone = framed();
    expect((await fill(alone.made)).text).toBe(RELAY_WORDS.framed(ID, STORE));
    expect(alone.made.storeCalls).toEqual([]);
    await alone.made.end();
  });

  it("takes no word of a service that writes back whoever asks, or that does not answer the second time", async () => {
    const says: readonly (readonly [string, (nth: number, around: string) => Said])[] = [
      ["whoever asks", (_nth, around) => [`frame-ancestors 'self' ${around}`]],
      ["whoever asks, beside the page", (_nth, around) => [`frame-ancestors ${STORE} ${around}`]],
      // A 403 or a 404, a redirect, too many requests or a failure among them.
      ["no plain answer the second time", (nth) => (nth === 1 ? NAMED : undefined)],
      // Named by another directive, or in a way no browser reads as a page: written back.
      [
        "whoever asks, elsewhere in its policy",
        (_nth, around) => [`frame-ancestors ${STORE}; report-uri /csp?of=${around}`],
      ],
    ];
    for (const [why, answers] of says) {
      const { asked, framing } = service(answers);
      const { made } = framed({ framing });
      expect(await fill(made), why).toMatchObject({
        isError: true,
        text: RELAY_WORDS.framed(ID, STORE),
      });
      expect(asked, why).toHaveLength(2);
      expect(made.storeCalls, why).toEqual(["look site.password"]);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
    // A plain answer that names nobody says by it that it knows the other.
    const strict = service((nth) => (nth === 1 ? NAMED : []));
    const { made } = framed({ framing: strict.framing });
    expect((await fill(made)).isError).toBe(false);
    await made.end();
  });

  it("takes no word of a service that writes back what the address or a deeper name says", async () => {
    const evil = "https://evil.sites.example.com";
    const customers: Parameters<typeof service>[0] = (_nth, around) =>
      new URL(around).host.endsWith(".sites.example.com") ? back(around) : back("");
    const parent: Parameters<typeof service>[0] = (_nth, _around, address) =>
      back(new URL(address).searchParams.get("parent") ?? "");
    const twice: Parameters<typeof service>[0] = (_nth, _around, address) =>
      back(decodeURIComponent(new URL(address).searchParams.get("parent") ?? ""));
    const spelled = "https://%65vil.sites.example.com";
    const says: readonly (readonly [string, string, Parameters<typeof service>[0], number])[] = [
      ["whoever asks from under a name of its customers", "/login", customers, 2],
      ["the address, plain", `/login?parent=${evil}`, parent, 2],
      ["the address, spelled", `/login?parent=${encodeURIComponent(evil)}`, parent, 2],
      ["the address, a letter spelled", `/login?parent=${spelled}`, parent, 2],
      ["the address, spelled twice", `/login?parent=${encodeURIComponent(spelled)}`, twice, 2],
      [
        "the address, in base64",
        `/login?parent=${Buffer.from(evil).toString("base64url")}`,
        (_nth, _around, address) =>
          back(
            Buffer.from(new URL(address).searchParams.get("parent") ?? "", "base64url").toString(),
          ),
        // Nothing is asked where the answer would say nothing.
        0,
      ],
    ];
    for (const [why, path, answers, questions] of says) {
      const { asked, framing } = service(answers);
      const { made } = framed({ framing, page: { above: [evil], path } });
      expect(await fill(made), why).toMatchObject({
        isError: true,
        text: RELAY_WORDS.framed(ID, "https://evil.sites.example.com"),
      });
      expect(asked, why).toHaveLength(questions);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
    // The same address at a service that has the page on a list of its own.
    const list = service(() => back(`https://other.example.com ${STORE}`));
    const { made } = framed({ framing: list.framing, page: { path: `/login?parent=${STORE}` } });
    expect((await fill(made)).isError).toBe(false);
    expect(list.asked).toEqual([
      [`https://id.example.com/login?parent=${STORE}`, STORE],
      [
        expect.stringMatching(
          /^https:\/\/id\.example\.com\/login\?parent=https:\/\/w\d+x\.example\.com$/,
        ),
        NOBODY,
      ],
    ]);
    await made.end();
  });

  it("asks once more for each page around the frame, one of which the service writes back", async () => {
    const above = [STORE, "https://evil.example.com"];
    const { asked, framing } = service((_nth, _around, address) => [
      `frame-ancestors ${STORE} ${new URL(address).searchParams.get("parent")}`,
    ]);
    const page = { above, path: "/login?parent=https://evil.example.com" };
    const { made } = framed({ framing, page });
    expect((await fill(made)).text).toBe(RELAY_WORDS.framed(ID, "https://evil.example.com"));
    expect(asked.map(([, around]) => around)).toEqual([STORE, NOBODY, NOBODY]);
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("holds every page around the frame to it: each beside the host is named, or none is let be", async () => {
    const above = [STORE, "https://portal.example.com", "https://example.com"];
    const one = service(() => NAMED);
    const short = framed({ framing: one.framing, page: { above } });
    expect((await fill(short.made)).text).toBe(
      RELAY_WORDS.framed(ID, "https://portal.example.com"),
    );
    await short.made.end();
    const both = service(() => [`frame-ancestors ${STORE} https://portal.example.com`]);
    const full = framed({ framing: both.framing, page: { above } });
    const typed = await fill(full.made);
    expect(typed.isError).toBe(false);
    expect(typed.text).toContain("within store.example.com and portal.example.com.");
    // One question for them all, as from the page right around the frame, as the browser asked
    // it; then one as for nobody in the place of each.
    expect(both.asked.map(([, around]) => around)).toEqual([STORE, NOBODY, NOBODY]);
    await full.made.end();
    // A page that stands around itself is asked for once.
    const same = service(() => NAMED);
    const twice = framed({ framing: same.framing, page: { above: [STORE, STORE, STORE] } });
    expect((await fill(twice.made)).isError).toBe(false);
    expect(same.asked.map(([, around]) => around)).toEqual([STORE, NOBODY]);
    await twice.made.end();
  });

  it("asks as from the page right around the frame, though that one needs no word", async () => {
    // A page of the frame's own host is nearest, and the one beside it around that.
    const above = [`https://${ID}`, STORE];
    const { asked, framing } = service(() => NAMED);
    const { made } = framed({ framing, page: { above } });
    expect((await fill(made)).isError).toBe(false);
    expect(asked.map(([, around]) => around)).toEqual([`https://${ID}`, NOBODY]);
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
        if (nth === 2) {
          ready();
        }
        return NAMED;
      });
      const { made, frame } = framed({ framing });
      ready = () => change(made, frame);
      expect(await fill(made), why).toMatchObject({ isError: true, text: words });
      expect(made.storeCalls, why).toEqual(["look site.password"]);
      expect(handed(made, PLAIN), why).toBe(false);
      await made.end();
    }
  });

  it("asks the service each time, keeping no answer of its", async () => {
    const { asked, framing } = service((nth) => (nth < 3 ? NAMED : []));
    const { made } = framed({ framing });
    expect((await fill(made)).isError).toBe(false);
    expect((await fill(made)).text).toBe(RELAY_WORDS.framed(ID, STORE));
    expect(asked).toHaveLength(3);
    await made.end();
  });

  it("asks about no address the frame's page made up, or that is too long to hand on", async () => {
    const { asked, framing } = service(() => NAMED);
    const long = framed({ framing, page: { path: `/${"a".repeat(9_000)}` } });
    expect((await fill(long.made)).text).toBe(RELAY_WORDS.framed(ID, STORE));
    await long.made.end();
    // The numbers of `https://internal.example.com/`, put in the place of the address by a page
    // that rewrites what its scripts answer.
    const elsewhere = Buffer.from("https://internal.example.com/").toString("hex");
    const forged = framed({
      framing,
      page: { forge: (answered) => answered.replace(/:-1:[0-9a-f]+:/, `:-1:${elsewhere}:`) },
    });
    expect((await fill(forged.made)).text).toBe(RELAY_WORDS.framed(ID, STORE));
    await forged.made.end();
    expect(asked).toEqual([]);
  });

  it("says how a frame that a snapshot does not open is opened, wherever a field in one may be meant", () => {
    for (const words of [
      RELAY_WORDS.frameOther(ID),
      RELAY_WORDS.notFound("the field 1_2", "", false),
      RELAY_WORDS.notTyped(""),
    ]) {
      expect(words).toContain("role attribute");
      expect(words).toContain("evaluate_script");
    }
  });
});
