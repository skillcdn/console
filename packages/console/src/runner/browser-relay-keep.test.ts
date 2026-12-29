import { describe, expect, it } from "vitest";
import { MAX_PICTURED_LENGTH, RELAY_DONE, RELAY_WORDS } from "./browser-relay.js";
import { type Element, leaked, type Page, PLAIN, stage, VALUE } from "./testing/relay.js";
import { ownClock } from "./testing/runner.js";

// The relay before an agent account's browser: what it keeps of a page in the store, and which
// pages it takes no picture of.

ownClock();

describe("the relay before an agent's browser", () => {
  it("keeps what an element shows in the store, by its uid or by a selector, held to the page it was taken from", async () => {
    const page: Page = {
      host: "git.example",
      found: {
        "#new-token": `  ${VALUE}  `,
        "#empty": "   ",
        "#long": "x".repeat(9000),
      },
    };
    const made = stage({ top: page });
    made.elements.set("4_2", { page, words: PLAIN });
    const kept = await made.call("keep_secret", { uid: "4_2", name: "git.token" });
    expect(kept.isError).toBe(false);
    expect(kept.text).toBe(RELAY_DONE.kept("git.token", PLAIN.length, "git.example", false));
    expect(made.store.get("git.token")).toEqual({ value: PLAIN, host: "git.example" });
    // By a selector, what the element shows is kept without the space around it; a value
    // kept over one there was says so.
    const again = await made.call("keep_secret", { selector: "#new-token", name: "git.token" });
    expect(again.text).toBe(RELAY_DONE.kept("git.token", VALUE.length, "git.example", true));
    expect(made.store.get("git.token")?.value).toBe(VALUE);
    // From then on a snapshot of the page that shows it says its name in its place.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=4_2 StaticText "[secret git.token]"',
    );
    // What is not there, shows nothing or shows more than a secret holds is kept as nothing.
    for (const [selector, words] of [
      ["#missing", RELAY_WORDS.noElement(true)],
      ["#empty", RELAY_WORDS.empty],
      ["#long", RELAY_WORDS.tooLong],
    ] as const) {
      const refused = await made.call("keep_secret", { selector, name: "other.token" });
      expect(refused.isError, selector).toBe(true);
      expect(refused.text).toBe(words);
    }
    expect(made.store.has("other.token")).toBe(false);
    // A selector is a text and never a part of the script: one written to end the script's
    // own text finds nothing, and the script still reads.
    const hostile = await made.call("keep_secret", {
      selector: '"); globalThis.broken = true; ("',
      name: "other.token",
    });
    expect(hostile.text).toBe(RELAY_WORDS.noElement(true));
    // An element the program does not know is named by a selector next: a snapshot taken
    // while the value stands on the page would show it.
    const stale = await made.call("keep_secret", { uid: "9_9", name: "other.token" });
    expect(stale.text).toBe(
      RELAY_WORDS.notFound(
        "the element 9_9",
        "This uid is coming from a stale snapshot. Call take_snapshot.",
        true,
      ),
    );
    expect(stale.text).toContain("Name it by a CSS selector");
    expect(stale.text).not.toContain("Take a snapshot");
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("keeps a value with the day it ends on, and refuses what is no day before it reads the page (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com", found: { "#token": PLAIN } };
    const made = stage({ top: page });
    // The day the service says goes with the value, in the one call.
    const dated = await made.call("keep_secret", {
      selector: "#token",
      name: "site.token",
      expires: "2027-03-01",
    });
    expect(dated.isError).toBe(false);
    expect(dated.text).toBe(
      RELAY_DONE.kept("site.token", PLAIN.length, "settings.example.com", false, false, {
        expiresOn: "2027-03-01",
      }),
    );
    expect(dated.text).toContain("where it belongs, to end on 2027-03-01.");
    expect(made.store.get("site.token")).toEqual({
      value: PLAIN,
      host: "settings.example.com",
      expiresOn: "2027-03-01",
    });
    expect(made.storeCalls).toContain("keep site.token until 2027-03-01");
    // Kept again without a day, it has none: a value set anew has a day of its own.
    const again = await made.call("keep_secret", { selector: "#token", name: "site.token" });
    expect(again.text).toBe(
      RELAY_DONE.kept("site.token", PLAIN.length, "settings.example.com", true),
    );
    expect(made.store.get("site.token")?.expiresOn).toBeUndefined();
    // A day of a leap year is a day.
    expect(
      (
        await made.call("keep_secret", {
          selector: "#token",
          name: "leap.token",
          expires: "2028-02-29",
        })
      ).isError,
    ).toBe(false);
    // What is no day of the calendar keeps nothing, and reads nothing off the page.
    const before = made.sent.length;
    const calls = made.storeCalls.length;
    for (const expires of [
      "tomorrow",
      "+90",
      "none",
      "",
      " 2027-03-01",
      "2027-03-01\n",
      "2027-03-01T00:00:00Z",
      "2027-3-1",
      "2027-02-29",
      "2027-02-30",
      "2027-13-01",
      "2027-00-10",
      "0000-00-00",
      "２０２７-03-01",
      20270301,
      null,
      true,
      ["2027-03-01"],
      { day: "2027-03-01" },
      "2027-03-01".repeat(1000),
    ]) {
      const refused = await made.call("keep_secret", {
        selector: "#token",
        name: "other.token",
        expires,
      });
      expect(refused, JSON.stringify(expires).slice(0, 40)).toMatchObject({
        isError: true,
        text: RELAY_WORDS.arguments("keep_secret"),
      });
    }
    expect(RELAY_WORDS.arguments("keep_secret")).toContain("as 2027-03-01");
    expect(made.sent.length).toBe(before);
    expect(made.storeCalls.length).toBe(calls);
    expect(made.store.has("other.token")).toBe(false);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("keeps a line for each line an element shows, and takes each out of what the browser answers afterwards (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com" };
    const tools = ["fill", "type_text", "evaluate_script", "take_snapshot", "take_screenshot"];
    // Recovery codes in a list stand in the page's source with nothing between them: they are
    // kept a line each, as the page shows them, and the answer says how many.
    const codes = ["a1b2-c3d4", "e5f6-g7h8", "i9j0-k1l2"];
    const listed = stage({ top: page, tools });
    listed.elements.set("3_1", { page, words: codes.join(""), seen: codes.join("\n") });
    const lines = await listed.call("keep_secret", { uid: "3_1", name: "site.recovery" });
    expect(lines.text).toBe(
      RELAY_DONE.kept(
        "site.recovery",
        codes.join("\n").length,
        "settings.example.com",
        false,
        false,
        { lines: 3 },
      ),
    );
    expect(lines.text).toContain("characters in 3 lines, from settings.example.com");
    expect(listed.store.get("site.recovery")?.value).toBe(codes.join("\n"));
    // The page shows each code in an element of its own: each is taken out of a snapshot,
    // and no picture is taken of a page that shows one.
    listed.elements.delete("3_1");
    listed.elements.set("3_4", { page, words: codes[1] ?? "" });
    expect((await listed.call("take_snapshot", {})).text).toBe(
      'uid=3_4 StaticText "[secret site.recovery]"',
    );
    expect((await listed.call("take_screenshot", {})).text).toBe(
      RELAY_WORDS.pictured(["site.recovery"]),
    );
    listed.elements.delete("3_4");
    expect((await listed.call("take_screenshot", {})).isError).toBe(false);
    // The cells of a table's row stand a tab apart: each is found too.
    const cells = [
      ["1234 5678", "8765 4321"],
      ["1111 2222", "3333 4444"],
    ];
    const laid = cells.map((row) => row.join("\t")).join("\n");
    listed.elements.set("3_5", { page, words: cells.flat().join(""), seen: laid });
    const tabled = await listed.call("keep_secret", { uid: "3_5", name: "site.backup" });
    expect(tabled.text).toBe(
      RELAY_DONE.kept("site.backup", laid.length, "settings.example.com", false, false, {
        lines: 2,
      }),
    );
    expect(listed.store.get("site.backup")?.value).toBe(laid);
    listed.elements.delete("3_5");
    listed.elements.set("3_6", { page, words: "8765 4321" });
    expect((await listed.call("take_snapshot", {})).text).toBe(
      'uid=3_6 StaticText "[secret site.backup]"',
    );
    listed.elements.delete("3_6");
    // A line too short to be told from a page's own words is not taken out, and the answer
    // says so.
    const pins = ["1234", "5678", "9012"];
    listed.elements.set("3_7", { page, words: pins.join(""), seen: pins.join("\n") });
    const short = await listed.call("keep_secret", { uid: "3_7", name: "site.pins" });
    expect(short.text).toBe(
      RELAY_DONE.kept("site.pins", pins.join("\n").length, "settings.example.com", false, false, {
        lines: 3,
        shortLines: true,
      }),
    );
    expect(short.text).toContain(
      " A line of under six characters is not taken out of what the browser answers.",
    );
    listed.elements.delete("3_7");
    listed.elements.set("3_8", { page, words: "5678" });
    expect((await listed.call("take_snapshot", {})).text).toBe('uid=3_8 StaticText "5678"');
    listed.elements.delete("3_8");
    // Where the page shows other characters than its source holds, written in capitals by a
    // style or a part of them not shown, the source's are what is kept, as before; and an
    // element with no laid-out text, one that is no part of a page's own markup, as well.
    listed.elements.set("3_2", { page, words: PLAIN, seen: PLAIN.toUpperCase() });
    listed.elements.set("3_3", { page, words: `  ${PLAIN}  `, seen: PLAIN.slice(0, 5) });
    listed.elements.set("3_9", { page, words: ` ${PLAIN}\n` });
    for (const [uid, name] of [
      ["3_2", "site.cased"],
      ["3_3", "site.clipped"],
      ["3_9", "site.plain"],
    ] as const) {
      const kept = await listed.call("keep_secret", { uid, name });
      expect(kept.text, name).toBe(
        RELAY_DONE.kept(name, PLAIN.length, "settings.example.com", false),
      );
      expect(listed.store.get(name)?.value, name).toBe(PLAIN);
    }
    await listed.end();
    for (const value of [
      codes.join("\n"),
      codes.join(""),
      ...codes,
      laid,
      ...cells.flat(),
      PLAIN,
    ]) {
      expect(leaked(listed, value), value).toEqual([]);
    }
  });

  it("says of a kept value that reads as an authenticator key where its code is asked for, and of no other (ADR-0258)", async () => {
    const page: Page = { host: "settings.example.com" };
    const key = ["JBSW", "Y3DP", "EHPK", "3PXP"].join(" ");
    const address = `otpauth://totp/Example:bolt?secret=${key.replaceAll(" ", "")}`;
    const keyed = stage({ top: page });
    keyed.elements.set("5_1", { page, words: key });
    keyed.elements.set("5_2", { page, words: address });
    const kept = await keyed.call("keep_secret", { uid: "5_1", name: "site.totp" });
    expect(kept.text).toBe(
      RELAY_DONE.kept("site.totp", key.length, "settings.example.com", false, false, { key: true }),
    );
    expect(kept.text).toContain(
      " It reads as an authenticator key. Where your sign-in asks for its code at another host than settings.example.com, the one console secrets shows for your password, say that host once this page took the code it asks for: console secret site.totp --host <host>.",
    );
    expect((await keyed.call("keep_secret", { uid: "5_2", name: "site.address" })).text).toBe(
      RELAY_DONE.kept("site.address", address.length, "settings.example.com", false, false, {
        key: true,
      }),
    );
    // What only could be a key is said nothing of: a word of base32 letters, a token in both
    // cases, a value of several lines.
    const word = ["correct", "horse"].join("");
    const token = ["Qwer", "tyUi", "opAs", "dfGh", "jkLz"].join("");
    const twoLines = `${key}\n${key}`;
    for (const [uid, name, words] of [
      ["5_3", "site.word", word],
      ["5_4", "site.token", token],
      ["5_5", "site.lines", twoLines],
      ["5_6", "site.value", VALUE],
    ] as const) {
      keyed.elements.set(uid, { page, words });
      const said = await keyed.call("keep_secret", { uid, name });
      expect(said.isError, name).toBe(false);
      expect(said.text, name).not.toContain("authenticator key");
    }
    await keyed.end();
    for (const value of [key, address, word, token]) {
      expect(leaked(keyed, value), value).toEqual([]);
    }
  });

  it("keeps nothing a page that came in the proven page's place answers: it is handed no word to answer a value with", async () => {
    // The page is the token's host while it is asked what it is, and another by the reading.
    // That one reads whatever word it hands back, and answers a value of its own with it.
    let scripts = 0;
    const forged = Buffer.from(["forged", "by", "another", "page"].join("-"), "utf8");
    const moving: Page = {
      get host() {
        scripts += 1;
        return scripts <= 2 ? "git.example" : "evil.example";
      },
      found: { "#token": PLAIN },
      forge: (answered) => {
        const word = scripts <= 2 ? undefined : /"(\w+):[a-z]+:\1"/.exec(answered)?.[1];
        return word === undefined ? answered : `"${word}:${forged.toString("hex")}:${word}"`;
      },
    };
    const made = stage({ top: moving });
    made.store.set("git.token", { value: VALUE, host: "git.example" });
    const refused = await made.call("keep_secret", { selector: "#token", name: "git.token" });
    expect(refused.isError).toBe(true);
    expect(made.store.get("git.token")).toEqual({ value: VALUE, host: "git.example" });
    expect(made.storeCalls).toEqual(["look git.token"]);
    await made.end();
  });

  it("keeps nothing from another host's page over a secret that belongs elsewhere", async () => {
    const page: Page = { host: "evil.example", found: { "#t": PLAIN } };
    const made = stage({ top: page });
    made.store.set("git.token", { value: VALUE, host: "git.example" });
    const refused = await made.call("keep_secret", { selector: "#t", name: "git.token" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      RELAY_WORDS.keptElsewhere("git.token", "git.example", "evil.example"),
    );
    expect(made.store.get("git.token")).toEqual({ value: VALUE, host: "git.example" });
    expect(made.storeCalls).toEqual(["look git.token"]);
    await made.end();
  });

  it("takes no picture of a page that shows a value that went through it, and says what to do then (ADR-0235)", async () => {
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const made = stage({
      tools: ["fill", "evaluate_script", "take_snapshot", "take_screenshot"],
    });
    const page: Page = { host: "accounts.example.com" };
    const code: Element = { page, value: "" };
    const token: Element = { page, words: PLAIN };
    made.elements.set("1_4", { page, value: "", password: true });
    made.elements.set("1_5", code);
    made.store.set("site.password", { value: VALUE, host: null });
    made.store.set("site.code", { value: key, host: null });
    const pictures = (): number =>
      made.sent.filter((line) => line.includes('"name":"take_screenshot"')).length;
    const asked = (): number =>
      made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length;
    // Before any value, a picture is the program's alone: the page is asked nothing.
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(asked()).toBe(0);
    // A password's field shows no text: the page is pictured, once it was asked what it shows.
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    const typing = asked();
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(asked()).toBe(typing + 1);
    expect(pictures()).toBe(2);
    // A code typed into a field that shows its text is pictured by no call while it shows.
    await made.call("fill_secret", { uid: "1_5", name: "site.code", code: true });
    for (const args of [{}, { fullPage: true }, { uid: "1_4" }, { filePath: "shot.png" }]) {
      expect(await made.call("take_screenshot", args)).toMatchObject({
        isError: true,
        text: RELAY_WORDS.pictured(["site.code"]),
      });
    }
    expect(pictures()).toBe(2);
    // The form was sent, and the field shows nothing: the page is pictured again.
    code.value = "";
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    expect(pictures()).toBe(3);
    // A token kept from the words of a page, and the page still shows it.
    made.elements.set("1_9", token);
    await made.call("keep_secret", { uid: "1_9", name: "git.token" });
    expect((await made.call("take_screenshot", {})).text).toBe(RELAY_WORDS.pictured(["git.token"]));
    token.words = "Copied.";
    expect((await made.call("take_screenshot", {})).isError).toBe(false);
    // A call that waits for no answer takes no picture once a value went through.
    made.raw(
      JSON.stringify({ jsonrpc: "2.0", method: "tools/call", params: { name: "take_screenshot" } }),
    );
    expect(RELAY_WORDS.pictured(["a.b", "c.d"])).toContain("the secrets a.b, c.d");
    expect(RELAY_WORDS.pictured(["a.b"])).toContain("take_snapshot");
    await made.end();
    expect(pictures()).toBe(4);
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("takes no picture where whether the page shows a value cannot be read: no answer, more than is read, another site's frame where one went (ADR-0235)", async () => {
    const tools = ["fill", "evaluate_script", "take_snapshot", "take_screenshot"];
    // A page that does not answer what it shows, within the time a call has.
    // Typing asks the page twice; what it shows is the third question.
    const late = stage({ tools, callMs: 20, late: { after: 2, ms: 60 } });
    late.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "", password: true });
    late.store.set("site.password", { value: PLAIN, host: null });
    await late.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(await late.call("take_screenshot", {})).toMatchObject({
      isError: true,
      text: RELAY_WORDS.notPictured,
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    await late.end();
    expect(late.sent.some((line) => line.includes('"name":"take_screenshot"'))).toBe(false);

    // A page that shows more than is read.
    const long = stage({
      tools,
      top: { host: "accounts.example.com", text: "x".repeat(MAX_PICTURED_LENGTH + 1) },
    });
    long.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "", password: true });
    long.store.set("site.password", { value: PLAIN, host: null });
    await long.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect((await long.call("take_screenshot", {})).text).toBe(RELAY_WORDS.tooMuchToPicture);
    await long.end();

    // A frame of another site is read by no script of the page: one of a host where no value
    // went is pictured, one where a value went is not, while it is there.
    const top: Page = { host: "example.com" };
    const framed = stage({ tools, top });
    framed.elements.set("1_2", { page: top, value: "", password: true });
    framed.elements.set("1_3", {
      page: { host: "ads.example.net", above: ["https://example.com"] },
      words: "an ad",
    });
    const login: Element = {
      page: { host: "login.example.com", above: ["https://example.com"] },
      value: "",
      password: true,
    };
    framed.store.set("site.password", { value: PLAIN, host: null });
    framed.store.set("login.password", { value: VALUE, host: null });
    await framed.call("fill_secret", { uid: "1_2", name: "site.password" });
    expect((await framed.call("take_screenshot", {})).isError).toBe(false);
    framed.elements.set("1_8", login);
    expect((await framed.call("fill_secret", { uid: "1_8", name: "login.password" })).isError).toBe(
      false,
    );
    expect((await framed.call("take_screenshot", {})).text).toBe(
      RELAY_WORDS.framedPicture("login.example.com"),
    );
    framed.elements.delete("1_8");
    expect((await framed.call("take_screenshot", {})).isError).toBe(false);
    await framed.end();
    expect(leaked(framed, PLAIN)).toEqual([]);
    expect(leaked(framed, VALUE)).toEqual([]);
  });

  it.for<[string, ((answered: string) => string) | undefined]>([
    ["that its script failed", undefined],
    ["nothing between the marks it was asked with", () => '""'],
    ["half a character", (answered) => answered.replace(/:[0-9a-f]+:/, ":7b7:")],
    ["what is no JSON", (answered) => answered.replace(/:[0-9a-f]+:/, ":7b7b:")],
    ["nothing of what it shows", (answered) => answered.replace(/:[0-9a-f]+:/, ":7b7d:")],
  ])(
    "takes no picture of a page that answers %s when it is asked what it shows (ADR-0235)",
    async ([, forges]) => {
      let forge = (answered: string): string => answered;
      const page: Page = { host: "accounts.example.com", forge: (answered) => forge(answered) };
      const made = stage({
        tools: ["fill", "evaluate_script", "take_snapshot", "take_screenshot"],
        top: page,
      });
      made.elements.set("1_4", { page, value: "", password: true });
      made.store.set("site.password", { value: PLAIN, host: null });
      await made.call("fill_secret", { uid: "1_4", name: "site.password" });
      forge = forges ?? forge;
      made.answers = (name) =>
        forges === undefined && name === "evaluate_script"
          ? { content: [{ type: "text", text: "The page crashed." }], isError: true }
          : undefined;
      expect(await made.call("take_screenshot", {})).toMatchObject({
        isError: true,
        text: RELAY_WORDS.notPictured,
      });
      await made.end();
      expect(made.sent.some((line) => line.includes('"name":"take_screenshot"'))).toBe(false);
    },
  );

  it("asks the page a picture is of, by the id the agent gave, and leaves a picture of no page to a program that needs one (ADR-0235)", async () => {
    const one: Page = { host: "accounts.example.com" };
    const two: Page = { host: "git.example" };
    const made = stage({
      paged: true,
      top: one,
      tools: ["list_pages", "fill", "evaluate_script", "take_snapshot", "take_screenshot"],
      pages: [
        { id: 1, page: one, selected: true },
        { id: 2, page: two },
      ],
    });
    made.elements.set("2_7", { page: two, tab: 2, value: "" });
    made.store.set("git.password", { value: VALUE, host: null });
    await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId: 2 });
    // The page that shows the value is not pictured; the other one is.
    expect((await made.call("take_screenshot", { pageId: 2 })).text).toBe(
      RELAY_WORDS.pictured(["git.password"]),
    );
    expect((await made.call("take_screenshot", { pageId: 1 })).isError).toBe(false);
    const checks = made.sent.filter((line) => line.includes('"name":"evaluate_script"'));
    expect(checks.slice(-2).map((line) => JSON.parse(line).params.arguments.pageId)).toEqual([
      2, 1,
    ]);
    // Without a page, the program refuses the picture in its own words, and the page is asked nothing.
    const before = made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length;
    const none = await made.call("take_screenshot", {});
    expect(none.isError).toBe(true);
    expect(none.text).toContain("pageId");
    expect(made.sent.filter((line) => line.includes('"name":"evaluate_script"')).length).toBe(
      before,
    );
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
  });
});
