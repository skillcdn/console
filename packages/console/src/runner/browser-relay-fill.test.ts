import { describe, expect, it } from "vitest";
import { MIN_HIDDEN_LENGTH, RELAY_DONE, RELAY_WORDS } from "./browser-relay.js";
import { oneTimeCode, oneTimeKeyOf } from "./one-time-code.js";
import {
  asksOf,
  type Element,
  handed,
  type Json,
  LONG,
  leaked,
  type Page,
  PLAIN,
  type Stage,
  stage,
  VALUE,
} from "./testing/relay.js";

// The relay before an agent account's browser: what it types into a page, and where it types nothing.

describe("the relay before an agent's browser", () => {
  it("types a secret into a field, holds it to the page's host from then on, and has no answer say it", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: VALUE, host: null });
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(typed.isError).toBe(false);
    expect(typed.text).toBe(RELAY_DONE.typed("site.password", "accounts.example.com", true, false));
    expect(typed.text).toContain("belongs to accounts.example.com from now on");
    // It reached the field, by the program's own tool for typing, and belongs there now.
    expect(made.elements.get("1_4")?.value).toBe(VALUE);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    expect(made.storeCalls).toEqual([
      "read site.password",
      "bind site.password accounts.example.com",
    ]);
    // Whatever the program answers afterwards, in whichever way a value is written, has it
    // taken out: a snapshot's field, a request's body, an address, a key of an object.
    const shot = await made.call("take_snapshot", {});
    expect(shot.text).toBe('uid=1_4 textbox value="[secret site.password]"');
    const all = await made.call("everything", {});
    expect(all.text.split("\n").filter((line) => line.length > 0)).toEqual(
      Array.from({ length: 7 }, () => "body: [secret site.password]"),
    );
    expect(JSON.stringify(all.whole)).toContain('"key [secret site.password]":true');
    // A picture's bytes are left as they are.
    expect(JSON.stringify(all.whole)).toContain('"data":"QUJDREVGR0g="');
    // The second time it is typed with nothing said of where it belongs, and no host said again.
    const again = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(again.text).toBe(
      RELAY_DONE.typed("site.password", "accounts.example.com", false, false),
    );
    expect(made.storeCalls.filter((call) => call.startsWith("bind"))).toHaveLength(1);
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
  });

  it.for([
    [
      "in its answer",
      {
        content: [{ type: "text", text: `\nCould not type "${PLAIN}".\nMore of it.` }],
        isError: true,
      },
    ],
    [
      "as an error of the protocol's",
      { error: { code: -1, message: `Could not type "${PLAIN}".` } },
    ],
  ] as const)(
    "says why the program typed nothing where it said so %s, in its first line, with the value taken out of it",
    async ([, answered]) => {
      const made = stage();
      made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
      made.store.set("site.password", { value: PLAIN, host: null });
      made.answers = (name) => (name === "fill" ? answered : undefined);
      expect(await made.call("fill_secret", { uid: "1_4", name: "site.password" })).toMatchObject({
        isError: true,
        text: RELAY_WORDS.notTyped('Could not type "[secret site.password]".'),
      });
      await made.end();
      expect(leaked(made, PLAIN)).toEqual([]);
    },
  );

  it("types a value of a hundred characters or more by keys too: its beginning by the program's fill, the rest by its keys once the field proved to hold the focus (ADR-0254)", async () => {
    const calls = (made: Stage): { name: string; arguments: Json }[] =>
      made.sent
        .map((line) => JSON.parse(line) as { method?: string; params: never })
        .filter((message) => message.method === "tools/call")
        .map((message) => message.params);
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "what was there" });
    made.store.set("site.token", { value: LONG, host: null });
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(typed.isError).toBe(false);
    expect(typed.text).toBe(RELAY_DONE.typed("site.token", "accounts.example.com", true, false));
    // The field holds the whole value, and every character of it came by a key: the program's
    // fill, which sets a hundred characters by a script, was never handed as many.
    expect(made.elements.get("1_4")).toMatchObject({ value: LONG, how: "keys" });
    expect(made.astray).toEqual([]);
    const own = calls(made);
    const filled = own.filter((call) => call.name === "fill");
    const keyed = own.filter((call) => call.name === "type_text");
    expect(filled).toHaveLength(1);
    expect(keyed).toHaveLength(1);
    const head = String(filled[0]?.arguments.value);
    const rest = String(keyed[0]?.arguments.text);
    expect(head.length).toBeLessThan(100);
    expect(head + rest).toBe(LONG);
    // Between the two, the field's page is asked whether it is still the host and the field
    // still holds the focus, which the keys follow; and after them, whether the field holds
    // as many characters as the value has, which is all the script reads of it.
    const names = own.map((call) => call.name);
    expect(names.slice(names.indexOf("fill"))).toEqual([
      "fill",
      "evaluate_script",
      "type_text",
      "evaluate_script",
    ]);
    expect(String(own[names.indexOf("fill") + 1]?.arguments.function)).toContain("activeElement");
    const after = String(own[names.indexOf("fill") + 3]?.arguments.function);
    expect(after).toContain(`el.value.length : -1`);
    expect(after).toContain(`held === ${LONG.length}`);
    expect(after.replaceAll("el.value.length", "").replaceAll("typeof el.value", "")).not.toContain(
      "el.value",
    );
    // The program says back what its keys typed, and neither the value nor a part of it is in
    // anything the product reads, the next snapshot among it.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=1_4 textbox value="[secret site.token]"',
    );
    made.elements.set("1_5", { page: { host: "accounts.example.com" }, value: head });
    made.elements.set("1_6", { page: { host: "accounts.example.com" }, value: rest });
    expect((await made.call("take_snapshot", {})).text.split("\n").slice(1)).toEqual([
      'uid=1_5 textbox value="[secret site.token]"',
      'uid=1_6 textbox value="[secret site.token]"',
    ]);
    await made.end();
    for (const part of [LONG, head, rest]) {
      expect(leaked(made, part)).toEqual([]);
    }

    // A value of ninety-nine characters is the program's fill alone, and one of a hundred is not.
    for (const [length, keys] of [
      [99, 0],
      [100, 1],
    ] as const) {
      const edge = stage();
      edge.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
      edge.store.set("site.token", { value: LONG.slice(0, length), host: null });
      expect((await edge.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
        false,
      );
      expect(edge.elements.get("1_4")).toMatchObject({ value: LONG.slice(0, length), how: "keys" });
      expect(calls(edge).filter((call) => call.name === "type_text")).toHaveLength(keys);
      await edge.end();
    }

    // No part ends in the middle of a character that takes two units.
    const paired = `${"a".repeat(49)}\u{1F511}${"b".repeat(70)}`;
    const pair = stage();
    pair.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    pair.store.set("site.token", { value: paired, host: null });
    await pair.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(pair.elements.get("1_4")?.value).toBe(paired);
    for (const call of calls(pair).filter((one) => ["fill", "type_text"].includes(one.name))) {
      expect(String(call.arguments.value ?? call.arguments.text).isWellFormed()).toBe(true);
    }
    await pair.end();

    // A program that names pages is told the page for its keys as for everything else.
    const two: Page = { host: "git.example" };
    const paged = stage({
      paged: true,
      pages: [
        { id: 1, page: { host: "accounts.example.com" }, selected: true },
        { id: 2, page: two },
      ],
    });
    paged.elements.set("2_7", { page: two, tab: 2, value: "" });
    paged.store.set("git.token", { value: LONG, host: null });
    const there = await paged.call("fill_secret", { uid: "2_7", name: "git.token", pageId: 2 });
    expect(there.isError).toBe(false);
    expect(paged.elements.get("2_7")).toMatchObject({ value: LONG, how: "keys" });
    for (const call of calls(paged)) {
      expect(call.arguments, call.name).toHaveProperty("pageId", 2);
    }
    await paged.end();

    // The program is given longer to answer the more its keys type, as it gives itself.
    const slow = stage({ callMs: 20, keysLateMs: 80 });
    slow.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    slow.store.set("site.token", { value: LONG, host: null });
    expect((await slow.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
      false,
    );
    expect(slow.elements.get("1_4")?.value).toBe(LONG);
    await slow.end();
  });

  it("types the rest of a long value nowhere once the field lost the focus, empties the field where the keys stopped, and says which (ADR-0254)", async () => {
    const programWasSent = (made: Stage, what: string): boolean =>
      made.sent.some((line) => line.includes(what));
    // A page that takes the focus off the field once it was typed into: the keys would go
    // wherever the focus went, so none is typed, and what the field took is taken out again.
    const moved = stage();
    moved.elements.set("1_4", {
      page: { host: "accounts.example.com" },
      value: "",
      blurs: true,
    });
    moved.store.set("site.token", { value: LONG, host: null });
    const refused = await moved.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(true) });
    expect(RELAY_WORDS.partTyped(true)).toContain("fill again");
    expect(moved.elements.get("1_4")?.value).toBe("");
    expect(moved.astray).toEqual([]);
    expect(programWasSent(moved, '"name":"type_text"')).toBe(false);
    expect(programWasSent(moved, LONG.slice(60))).toBe(false);
    await moved.end();
    expect(leaked(moved, LONG)).toEqual([]);

    // Keys that stop in the middle: the program's words say what it was typing, and are not
    // said on; the field is emptied of the part it took.
    const stopped = stage({ keysStopAfter: 10 });
    stopped.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    stopped.store.set("site.token", { value: LONG, host: null });
    const half = await stopped.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(half).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(true) });
    expect(stopped.elements.get("1_4")?.value).toBe("");
    await stopped.end();
    for (const part of [LONG, LONG.slice(0, 50), LONG.slice(50), LONG.slice(50, 60)]) {
      expect(leaked(stopped, part)).toEqual([]);
    }

    // A program that does not answer for its keys is waited for once, not a second time for
    // the emptying, and the answer says that a part may stand in the field.
    const silent = stage({ callMs: 20, keysLateMs: Number.POSITIVE_INFINITY });
    silent.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    silent.store.set("site.token", { value: LONG.slice(0, 100), host: null });
    const waited = await silent.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(waited).toMatchObject({ isError: true, text: RELAY_WORDS.partTyped(false) });
    expect(RELAY_WORDS.partTyped(false)).toContain("may stand in the field");
    expect(silent.sent.filter((line) => line.includes('"name":"fill"'))).toHaveLength(1);
    await silent.end();
    expect(leaked(silent, LONG.slice(0, 100))).toEqual([]);

    // A program with no keys of its own is asked for nothing: the field is left as it was.
    const keyless = stage({ tools: ["fill", "evaluate_script", "take_snapshot"] });
    keyless.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "as it was" });
    keyless.store.set("site.token", { value: LONG, host: null });
    const none = await keyless.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(none).toMatchObject({ isError: true, text: RELAY_WORDS.noTools("type_text") });
    expect(keyless.elements.get("1_4")?.value).toBe("as it was");
    expect(programWasSent(keyless, LONG.slice(0, 20))).toBe(false);
    await keyless.end();

    // A value of several lines is no text for keys, to which the end of a line is the key that
    // sends a form: it goes whole by the program's fill, which sets it by a script.
    const lines = `${LONG.slice(0, 70)}\n${LONG.slice(70)}`;
    const several = stage();
    several.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    several.store.set("site.key", { value: lines, host: null });
    expect((await several.call("fill_secret", { uid: "1_4", name: "site.key" })).isError).toBe(
      false,
    );
    expect(several.elements.get("1_4")).toMatchObject({ value: lines, how: "script" });
    expect(programWasSent(several, '"name":"type_text"')).toBe(false);
    await several.end();
    expect(leaked(several, lines)).toEqual([]);
  });

  it("asks the field again once the rest was typed, and where the keys went elsewhere empties it, takes what went there out of what the product reads, and says so (ADR-0254)", async () => {
    const host = { host: "accounts.example.com" };
    // A page that moves the focus to another field while the rest is typed: the program's keys
    // answer that they typed, and the last of them went where the focus went.
    const moved = stage();
    moved.elements.set("1_4", { page: host, value: "", leaves: { after: 20, to: "1_9" } });
    moved.elements.set("1_9", { page: host, value: "" });
    moved.store.set("site.token", { value: LONG, host: null });
    const refused = await moved.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.partElsewhere(true) });
    expect(RELAY_WORDS.partElsewhere(true)).toContain("reload the page before you look at it");
    // The field is emptied of what it took. What the other field took is the page's to hold,
    // and the relay knows it by how much the field held: it is in nothing the product reads.
    const strayed = LONG.slice(70);
    expect(moved.elements.get("1_4")?.value).toBe("");
    expect(moved.elements.get("1_9")?.value).toBe(strayed);
    expect((await moved.call("take_snapshot", {})).text.split("\n")).toEqual([
      'uid=1_4 textbox value=""',
      'uid=1_9 textbox value="[secret site.token]"',
    ]);
    await moved.call("everything", {});
    // The question after the keys hands back how much the field holds, and never what.
    const asked = moved.sent
      .map((line) => JSON.parse(line) as { method?: string; params: { name: string } })
      .filter((message) => message.method === "tools/call")
      .map((message) => message.params.name);
    expect(asked.slice(asked.indexOf("fill"), asked.indexOf("take_snapshot"))).toEqual([
      "fill",
      "evaluate_script",
      "type_text",
      "evaluate_script",
      "fill",
    ]);
    await moved.end();
    for (const part of [LONG, LONG.slice(0, 50), LONG.slice(50), strayed]) {
      expect(leaked(moved, part)).toEqual([]);
    }

    // A field that gives the focus up once it holds the whole value holds the whole value:
    // what proves it is how much the field holds, not where the focus is afterwards.
    const done = stage();
    done.elements.set("1_4", { page: host, value: "", leaves: { after: 100, to: "1_9" } });
    done.elements.set("1_9", { page: host, value: "" });
    done.store.set("site.token", { value: LONG, host: null });
    const typed = await done.call("fill_secret", { uid: "1_4", name: "site.token" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.token", "accounts.example.com", true, false),
    });
    expect(done.elements.get("1_4")?.value).toBe(LONG);
    expect(done.elements.get("1_9")?.value).toBe("");
    await done.end();

    // An element a page made editable has no value a script reads: it is asked, as before the
    // keys, whether it still holds the focus. One that held it took the whole; one that lost
    // it is emptied, and the answer says that a part may stand elsewhere.
    const editable = stage();
    editable.elements.set("1_4", { page: host, value: "", editable: true });
    editable.store.set("site.token", { value: LONG, host: null });
    expect((await editable.call("fill_secret", { uid: "1_4", name: "site.token" })).isError).toBe(
      false,
    );
    expect(editable.elements.get("1_4")?.value).toBe(LONG);
    await editable.end();
    const left = stage();
    left.elements.set("1_4", {
      page: host,
      value: "",
      editable: true,
      leaves: { after: 20, to: "1_9" },
    });
    left.elements.set("1_9", { page: host, words: "" });
    left.store.set("site.token", { value: LONG, host: null });
    expect(await left.call("fill_secret", { uid: "1_4", name: "site.token" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(true),
    });
    expect(left.elements.get("1_4")?.value).toBe("");
    expect(left.astray).toEqual([strayed]);
    await left.end();
    expect(leaked(left, LONG)).toEqual([]);

    // A page that went on while the rest was typed answers nothing for the field: the field
    // is not there to empty either, and the answer says that a part may stand on the page.
    const gone = stage();
    gone.elements.set("1_4", {
      page: host,
      value: "",
      leaves: { after: 20, to: "1_9", gone: true },
    });
    gone.store.set("site.token", { value: LONG, host: null });
    expect(await gone.call("fill_secret", { uid: "1_4", name: "site.token" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(false),
    });
    expect(gone.elements.has("1_4")).toBe(false);
    expect(RELAY_WORDS.partElsewhere(false)).toContain("leave the page or reload it");
    await gone.end();
    expect(leaked(gone, LONG)).toEqual([]);
  });

  it("types at no other host than the secret's own, and sends the value to no page there", async () => {
    const made = stage({ top: { host: "accounts.example.com.evil.example" } });
    made.elements.set("1_4", { page: { host: "accounts.example.com.evil.example" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(
      RELAY_WORDS.elsewhere(
        "site.password",
        "accounts.example.com",
        "accounts.example.com.evil.example",
      ),
    );
    // The sentence says where it belongs, that the move is the service's own to say at the host
    // it belongs to, and the one line that says another host.
    expect(refused.text).toContain(
      "open accounts.example.com by its address in a page of its own, and only where it sends you on to accounts.example.com.evil.example",
    );
    expect(refused.text).toContain(
      "console secret site.password --host accounts.example.com.evil.example",
    );
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(handed(made, PLAIN)).toBe(false);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types nothing, and keeps nothing over a secret, where another session used it first at another host the moment before", async () => {
    const made = stage({ racedTo: "elsewhere.example" });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.elements.set("4_2", { page: { host: "accounts.example.com" }, words: VALUE });
    made.store.set("site.password", { value: PLAIN, host: null });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused).toMatchObject({
      isError: true,
      text: RELAY_WORDS.elsewhere("site.password", "elsewhere.example", "accounts.example.com"),
    });
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(handed(made, PLAIN)).toBe(false);
    // A secret kept with no host yet is said to be this page's before its value is put.
    const before = ["kept", "before", "value"].join("-");
    made.store.set("site.token", { value: before, host: null });
    const notKept = await made.call("keep_secret", { uid: "4_2", name: "site.token" });
    expect(notKept.text).toBe(
      RELAY_WORDS.keptElsewhere("site.token", "elsewhere.example", "accounts.example.com"),
    );
    expect(made.store.get("site.token")?.value).toBe(before);
    // A new one is there before it can be said to be anybody's: what was kept is said.
    const fresh = await made.call("keep_secret", { uid: "4_2", name: "new.token" });
    expect(fresh).toMatchObject({
      isError: true,
      text: RELAY_WORDS.keptMeanwhile("new.token", "elsewhere.example", "accounts.example.com"),
    });
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(leaked(made, VALUE)).toEqual([]);
  });

  it("is not told a host by a page made to be taken for another: such a page has no word to answer with", async () => {
    // The page rewrites whatever its scripts hand back, as one that put its own function in
    // the place of the browser's would: it says the host the secret belongs to.
    const forged: Page = {
      host: "evil.example",
      forge: (answered) => answered.replaceAll("evil.example", "accounts.example.com"),
    };
    const made = stage({ top: forged });
    made.elements.set("1_4", { page: forged, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(RELAY_WORDS.notAnswered("accounts.example.com"));
    // Nothing was read from the store for it, and nothing typed.
    expect(made.storeCalls).toEqual([]);
    expect(handed(made, PLAIN)).toBe(false);
    // The word a page proves itself with is new for every question, and was never in what
    // that page handed back.
    const proofs = made.sent
      .map(
        (line) =>
          /!== \\"accounts\.example\.com\\"\) \{ return \\"\\"; \}.*const around = \\"(w\d{6}x):\\" \+ Array\.from/.exec(
            line,
          )?.[1],
      )
      .filter((proof) => proof !== undefined);
    expect(proofs).toHaveLength(1);
    // A first use is held to the same question: a page that says another host than its own
    // is given no secret to keep for that host either.
    made.store.set("fresh.password", { value: PLAIN, host: null });
    expect((await made.call("fill_secret", { uid: "1_4", name: "fresh.password" })).isError).toBe(
      true,
    );
    expect(made.store.get("fresh.password")?.host).toBeNull();
    expect(handed(made, PLAIN)).toBe(false);
    await made.end();
  });

  it("types into a frame only within pages of its own host, or of a domain its host is under, by https", async () => {
    const made = stage({ top: { host: "shop.example" } });
    made.store.set("pay.password", { value: PLAIN, host: "pay.example" });
    made.store.set("fresh.password", { value: VALUE, host: null });
    // A page of another site around the frame could take the keys while they are typed:
    // neither the frame's own secret nor one used for the first time goes in, and no host is
    // said for it. A supervisor is asked for the pair by its link (ADR-0331).
    const at = { host: "pay.example", within: "shop.example" };
    made.elements.set("2_1", {
      page: { host: "pay.example", above: ["https://shop.example"] },
      value: "",
      password: true,
    });
    for (const name of ["pay.password", "fresh.password"]) {
      expect(await made.call("fill_secret", { uid: "2_1", name }), name).toMatchObject({
        isError: true,
        text: RELAY_WORDS.unapproved(at, asksOf(name, at)),
      });
    }
    expect(made.elements.get("2_1")?.value).toBe("");
    expect(made.store.get("fresh.password")?.host).toBeNull();
    // Neither value was read, and neither secret was given a host.
    expect(made.storeCalls).toEqual(
      ["pay.password", "fresh.password"].flatMap((name) => [
        `look ${name}`,
        `approved ${name}`,
        `asks ${name}`,
      ]),
    );
    expect(handed(made, PLAIN)).toBe(false);
    expect(handed(made, VALUE)).toBe(false);
    // The refusal says what to do: the frame's own address, and a person where it works only
    // so. By plain http nobody can approve it.
    for (const words of [
      RELAY_WORDS.unapproved(at, asksOf("pay.password", at)),
      RELAY_WORDS.framed("pay.example", "http://shop.example"),
    ]) {
      expect(words).toContain("Open the frame's own address, the src of its iframe");
      expect(words).toContain("your manager");
    }
    // Opened as a page of its own, the frame is typed into.
    made.elements.set("3_1", { page: { host: "pay.example" }, value: "" });
    expect((await made.call("fill_secret", { uid: "3_1", name: "pay.password" })).isError).toBe(
      false,
    );
    expect(made.elements.get("3_1")?.value).toBe(PLAIN);

    // Within pages of its own host, or of a domain its host is under, whose holder holds the
    // frame's host's name already, by https or on this machine, it is typed into.
    const allowed: readonly (readonly [string, readonly string[]])[] = [
      ["pay.example", ["https://pay.example"]],
      ["login.pay.example", ["https://pay.example"]],
      ["login.pay.example", ["https://login.pay.example", "https://pay.example"]],
      ["login.pay.example:8443", ["https://pay.example:8443"]],
      ["localhost:8080", ["http://localhost:8080"]],
    ];
    for (const [index, [frame, above]] of allowed.entries()) {
      const uid = `5_${index}`;
      made.elements.set(uid, { page: { host: frame, above }, value: "" });
      made.store.set(`allowed.${index}`, { value: PLAIN, host: frame });
      const typed = await made.call("fill_secret", { uid, name: `allowed.${index}` });
      expect(typed.isError, `${frame} within ${above.join(" ")}`).toBe(false);
      expect(made.elements.get(uid)?.value).toBe(PLAIN);
    }
    // Anything else is refused, naming the nearest page that may not be around it.
    const refused: readonly (readonly [string, readonly string[], string])[] = [
      // beside it, which may be of the same site, or two parties' under one public suffix
      ["login.pay.example", ["https://www.pay.example"], "https://www.pay.example"],
      [
        "victim.pages.example",
        ["https://attacker.pages.example"],
        "https://attacker.pages.example",
      ],
      // under it, which may be given to anybody
      ["pay.example", ["https://shop.pay.example"], "https://shop.pay.example"],
      // a name that ends as its domain does, not at a dot
      ["login.pay.example", ["https://ay.example"], "https://ay.example"],
      // another site nearer, or at the top
      [
        "login.pay.example",
        ["https://evil.example", "https://pay.example"],
        "https://evil.example",
      ],
      [
        "login.pay.example",
        ["https://pay.example", "https://evil.example"],
        "https://evil.example",
      ],
      // another port, or an address in numbers, which has no domain above it
      ["login.pay.example:8443", ["https://pay.example"], "https://pay.example"],
      ["localhost:8080", ["http://localhost:3000"], "http://localhost:3000"],
      ["10.0.0.5", ["https://0.0.5"], "https://0.0.5"],
      // by plain http, or with no origin to name
      ["pay.example", ["http://pay.example"], "http://pay.example"],
      ["pay.example", ["null"], "null"],
    ];
    for (const [index, [frame, above, named]] of refused.entries()) {
      const uid = `6_${index}`;
      const name = `refused.${index}`;
      made.elements.set(uid, { page: { host: frame, above }, value: "" });
      made.store.set(name, { value: VALUE, host: frame });
      // By plain http, or with no name, there is no page a supervisor could approve.
      const nobodys = ["http://pay.example", "null"].includes(named);
      const pair = { host: frame, within: named.replace(/^https?:\/\//, "") };
      expect(
        await made.call("fill_secret", { uid, name }),
        `${frame} within ${above.join(" ")}`,
      ).toMatchObject({
        isError: true,
        text: nobodys
          ? RELAY_WORDS.framed(frame, named)
          : RELAY_WORDS.unapproved(pair, asksOf(name, pair)),
      });
      expect(made.elements.get(uid)?.value).toBe("");
    }
    expect(handed(made, VALUE)).toBe(false);
    // A browser that keeps no such list proves nothing.
    made.elements.set("7_1", { page: { host: "pay.example", above: null }, value: "" });
    expect(await made.call("fill_secret", { uid: "7_1", name: "pay.password" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.notAnswered("pay.example"),
    });
    expect(made.elements.get("7_1")?.value).toBe("");

    // Reading a value types nothing, and a page around a frame cannot read into it: what a
    // frame shows is kept, and belongs to the frame's host.
    made.elements.set("8_1", {
      page: { host: "pay.example", above: ["https://shop.example"] },
      words: VALUE,
    });
    expect((await made.call("keep_secret", { uid: "8_1", name: "pay.token" })).text).toBe(
      RELAY_DONE.kept("pay.token", VALUE.length, "pay.example", false),
    );
    expect(made.store.get("pay.token")).toEqual({ value: VALUE, host: "pay.example" });
    // A secret used for the first time on the page of an identity service the sign-in moved
    // to belongs to that service, wherever the sign-in began.
    made.elements.set("9_1", { page: { host: "login.identity.example:8443" }, value: "" });
    made.store.set("identity.password", { value: VALUE, host: null });
    const first = await made.call("fill_secret", { uid: "9_1", name: "identity.password" });
    expect(first.isError).toBe(false);
    expect(made.store.get("identity.password")?.host).toBe("login.identity.example:8443");
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  /** The tools of the program a call of the relay's own was for, in their order. */
  const programCalls = (made: Stage): { name: string; arguments: Json }[] =>
    made.sent
      .map((line) => JSON.parse(line) as { method?: string; params: never })
      .filter((message) => message.method === "tools/call")
      .map((message) => message.params);
  /** A sign-in whose fields are in a frame of the page's own host that a snapshot does not open. */
  const widgetIn = (
    made: Stage,
    top: Page,
    field: Partial<Element> = {},
  ): { readonly widget: Page } => {
    const widget: Page = { host: top.host, fields: { "#password": ["w_1"] } };
    top.frames = { "iframe#widget": [widget] };
    made.elements.set("w_1", { page: widget, value: "", password: true, unlisted: true, ...field });
    return { widget };
  };
  const inWidget = { frame: "iframe#widget", selector: "#password" } as const;

  it("types a secret into a field a snapshot gives no uid, in a frame of the page's own host, named by selectors and typed by keys alone (ADR-0306)", async () => {
    const top: Page = { host: "accounts.example.com" };
    const made = stage({ top });
    widgetIn(made, top, { value: "what was there" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // The snapshot gives the field no uid, and the program finds none to fill.
    expect((await made.call("take_snapshot", {})).text).toBe("");
    const typed = await made.call("fill_secret", { ...inWidget, name: "site.password" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.password", "accounts.example.com", true, false),
    });
    // The field holds the value, every character of it by a key, and the secret belongs to
    // the page's host, which the page proved of itself before its frame was read.
    expect(made.elements.get("w_1")).toMatchObject({ value: PLAIN, how: "keys" });
    expect(made.astray).toEqual([]);
    expect(made.store.get("site.password")?.host).toBe("accounts.example.com");
    expect(made.storeCalls).toEqual([
      "read site.password",
      "bind site.password accounts.example.com",
    ]);
    // The page is asked what it is and whether it is; the field is found, and the pages
    // around it read, before the store is; a script gives it the focus and empties it; the
    // keys type; and the field is asked how much it holds. The program's fill, which takes a
    // uid alone, is never called, and the value is in the keys and in nothing else.
    const own = programCalls(made).filter((call) => call.name !== "take_snapshot");
    expect(own.map((call) => call.name)).toEqual([
      "evaluate_script",
      "evaluate_script",
      "evaluate_script",
      "evaluate_script",
      "type_text",
      "evaluate_script",
    ]);
    expect(own[4]?.arguments).toEqual({ text: PLAIN });
    expect(made.sent.filter((line) => line.includes(PLAIN))).toHaveLength(1);
    for (const call of own.filter((one) => one.name === "evaluate_script")) {
      // Each is run in the page's own document, handed no element.
      expect(call.arguments).not.toHaveProperty("args");
    }
    const scripts = own.map((call) => String(call.arguments.function ?? ""));
    expect(scripts[2]).toContain("ancestorOrigins");
    expect(scripts[3]).toContain("el.focus()");
    expect(scripts[3]).toContain("document.activeElement !== frame");
    // Every script that reads into the frame first holds the page to its host and to https,
    // and the frame to the page's.
    for (const source of [scripts[2], scripts[3], scripts[5]]) {
      expect(source).toContain(
        'if (location.host !== "accounts.example.com" || (location.protocol !== "https:" && location.protocol !== "https:")) { return ""; }',
      );
      expect(source).toContain(
        "within.location.host !== location.host || within.location.protocol !== location.protocol",
      );
    }
    // What is read of the field after the keys is how much it holds, never what.
    expect(
      String(scripts[5]).replaceAll("el.value.length", "").replaceAll("typeof el.value", ""),
    ).not.toContain("el.value");
    // What the page shows of it afterwards reaches the product with the value taken out.
    const all = await made.call("everything", {});
    expect(all.text).toContain("body: [secret site.password]");
    // The second time it is typed with no host said again.
    const again = await made.call("fill_secret", { ...inWidget, name: "site.password" });
    expect(again.text).toBe(
      RELAY_DONE.typed("site.password", "accounts.example.com", false, false),
    );
    expect(made.elements.get("w_1")?.value).toBe(PLAIN);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);

    // A field of the page's own document that a snapshot gives no uid is named by its
    // selector alone, and a text area is a field too.
    const flat: Page = { host: "accounts.example.com", fields: { "textarea.token": ["t_1"] } };
    const plain = stage({ top: flat });
    plain.elements.set("t_1", { page: flat, value: "", unlisted: true, tag: "TEXTAREA" });
    plain.store.set("site.token", { value: VALUE, host: "accounts.example.com" });
    expect(
      await plain.call("fill_secret", { selector: "textarea.token", name: "site.token" }),
    ).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.token", "accounts.example.com", false, false),
    });
    expect(plain.elements.get("t_1")).toMatchObject({ value: VALUE, how: "keys" });
    await plain.end();
    expect(leaked(plain, VALUE)).toEqual([]);

    // On this machine a page by http is typed into, and its frame as the page.
    const local: Page = { host: "localhost:8080", protocol: "http:" };
    const here = stage({ top: local });
    const { widget } = widgetIn(here, local);
    Object.assign(widget, { protocol: "http:" });
    here.store.set("dev.password", { value: PLAIN, host: null });
    expect((await here.call("fill_secret", { ...inWidget, name: "dev.password" })).isError).toBe(
      false,
    );
    expect(here.elements.get("w_1")?.value).toBe(PLAIN);
    await here.end();

    // A program that names pages is told the page in every call, the keys among them.
    const two: Page = { host: "git.example" };
    const paged = stage({
      paged: true,
      pages: [
        { id: 1, page: { host: "accounts.example.com" }, selected: true },
        { id: 2, page: two },
      ],
    });
    const framed: Page = { host: "git.example", fields: { "#password": ["g_1"] } };
    two.frames = { "iframe#widget": [framed] };
    paged.elements.set("g_1", { page: framed, tab: 2, value: "", unlisted: true });
    paged.store.set("git.password", { value: PLAIN, host: null });
    expect(await paged.call("fill_secret", { ...inWidget, name: "git.password" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.whichPage("fill_secret"),
    });
    const there = await paged.call("fill_secret", {
      ...inWidget,
      name: "git.password",
      pageId: 2,
    });
    expect(there.isError).toBe(false);
    expect(paged.elements.get("g_1")?.value).toBe(PLAIN);
    for (const call of programCalls(paged).filter((one) => one.name !== "list_pages")) {
      expect(call.arguments, call.name).toHaveProperty("pageId", 2);
    }
    await paged.end();

    // A one-time code a page takes in boxes of a digit each is typed into the first box, as
    // with a uid: the keys go where the page moves the focus, and a value this short is not
    // asked how much of it the field holds.
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const read = oneTimeKeyOf(key);
    if (read === undefined) {
      throw new Error("the key did not read");
    }
    const boxes: Page = { host: "accounts.example.com" };
    const coded = stage({ top: boxes });
    widgetIn(coded, boxes, { password: false, leaves: { after: 1, to: "w_2" } });
    coded.elements.set("w_2", { page: boxes, value: "", unlisted: true });
    coded.store.set("site.otp", { value: key, host: "accounts.example.com" });
    coded.clock = 1_700_000_000_000 - (1_700_000_000_000 % 30_000) + 5_000;
    const code = await coded.call("fill_secret", { ...inWidget, name: "site.otp", code: true });
    expect(code).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.otp", "accounts.example.com", false, true),
    });
    const digits = oneTimeCode(read, coded.clock).code;
    expect(coded.elements.get("w_1")?.value).toBe(digits.slice(0, 1));
    expect(coded.elements.get("w_2")?.value).toBe(digits.slice(1));
    await coded.end();
    expect(leaked(coded, key)).toEqual([]);
    expect(leaked(coded, digits)).toEqual([]);
  });

  it("holds a field named by selectors to the rule of one with a uid, and reads into no frame but the proven page's own (ADR-0306)", async () => {
    /** A stage whose page has the sign-in's frame, the secret kept for `belongs`, and what the tool answers. */
    const tried = async (
      top: Page,
      belongs: string | null,
      shape: (top: Page, widget: Page) => void = () => undefined,
      args: Json = inWidget,
    ): Promise<{ made: Stage; text: string; isError: boolean }> => {
      const made = stage({ top });
      const { widget } = widgetIn(made, top);
      shape(top, widget);
      made.store.set("site.password", { value: PLAIN, host: belongs });
      const answered = await made.call("fill_secret", { ...args, name: "site.password" });
      await made.end();
      return { made, text: answered.text, isError: answered.isError };
    };
    /** Nothing was read from the store, said to the console or typed, and the field is as it was. */
    const untouched = (made: Stage, why: string): void => {
      expect(made.storeCalls, why).toEqual([]);
      expect(handed(made, PLAIN), why).toBe(false);
      expect(made.elements.get("w_1")?.value, why).toBe("");
      expect(made.astray, why).toEqual([]);
      expect(leaked(made, PLAIN), why).toEqual([]);
    };
    const host = "accounts.example.com";
    const refusals: readonly (readonly [
      string,
      Page,
      string | null,
      string,
      ((top: Page, widget: Page) => void)?,
      Json?,
    ])[] = [
      // By plain http off this machine what is typed crosses the network as it is.
      ["an http page", { host, protocol: "http:" }, host, RELAY_WORDS.plain(host)],
      // A page with no host, a file or an empty one.
      ["a page with no host", { host: "" }, null, RELAY_WORDS.noHost],
      // A frame of another site: the page's scripts do not read into it.
      [
        "a frame of another site",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (top) => {
          top.frames = { "iframe#widget": [null] };
        },
      ],
      // The same around the secret's own service: a shop's page reads nothing of the frame of
      // the service that takes its payments, and is told no host but its own.
      [
        "the service's frame within another site's page",
        { host: "shop.example" },
        host,
        RELAY_WORDS.frameOther("shop.example"),
        (top) => {
          top.frames = { "iframe#widget": [null] };
        },
      ],
      // A frame nested in a frame of another site is in no document the page reads: the
      // selector finds it nowhere, and the frame around it is another site's.
      [
        "a frame nested in a frame of another site, named itself",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        (top) => {
          top.frames = { "iframe#ad": [null] };
        },
      ],
      [
        "a frame nested in a frame of another site, named by the frame around it",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (top) => {
          top.frames = { "iframe#ad": [null] };
        },
        { frame: "iframe#ad", selector: "#password" },
      ],
      // A frame that says another host than the page's, or how it came otherwise, as one a
      // page writes itself, which has no address, does: no secret belongs there.
      [
        "a frame with no address of its own",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (_top, widget) => {
          Object.assign(widget, { host: "" });
        },
      ],
      [
        "a frame that came by plain http",
        { host },
        host,
        RELAY_WORDS.frameOther(host),
        (_top, widget) => {
          Object.assign(widget, { protocol: "http:" });
        },
      ],
      // The pages around the field's frame, as the browser lists them to the frame, are held
      // to the rule of a frame a uid names: a stranger among them, or no list, refuses.
      [
        "a page of another site in the frame's list of the pages around it",
        { host },
        host,
        RELAY_WORDS.framed(host, "https://evil.example"),
        (_top, widget) => {
          Object.assign(widget, { above: ["https://evil.example", `https://${host}`] });
        },
      ],
      [
        "a frame with no list of the pages around it",
        { host },
        host,
        RELAY_WORDS.notAnswered(host),
        (_top, widget) => {
          Object.assign(widget, { above: null });
        },
      ],
      // What the selectors find.
      [
        "a frame's selector that finds nothing",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        undefined,
        { frame: "iframe#none", selector: "#password" },
      ],
      [
        "a frame's selector that finds two",
        { host },
        host,
        RELAY_WORDS.frameNotOne(true),
        (top, widget) => {
          top.frames = { iframe: [widget, { host }] };
        },
        { frame: "iframe", selector: "#password" },
      ],
      [
        "a frame's selector that finds what is no frame",
        { host },
        host,
        RELAY_WORDS.frameNotOne(false),
        (top) => {
          top.frames = { "div#widget": ["div"] };
        },
        { frame: "div#widget", selector: "#password" },
      ],
      [
        "a selector that finds nothing in the frame",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, true),
        undefined,
        { frame: "iframe#widget", selector: "#none" },
      ],
      [
        "a selector that finds two fields",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(true, true),
        (_top, widget) => {
          widget.fields = { input: ["w_1", "w_1"] };
        },
        { frame: "iframe#widget", selector: "input" },
      ],
      [
        "a selector that finds nothing in the page's own document, where the field is in the frame",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, false),
        undefined,
        { selector: "#password" },
      ],
      [
        "what is no selector",
        { host },
        host,
        RELAY_WORDS.fieldNotOne(false, true),
        undefined,
        { frame: "iframe#widget", selector: "#password!!" },
      ],
    ];
    for (const [why, top, belongs, words, shape, args] of refusals) {
      const { made, text, isError } = await tried(top, belongs, shape, args);
      expect(text, why).toBe(words);
      expect(isError, why).toBe(true);
      untouched(made, why);
      // A secret used for the first time is held to no host by a call that refused.
      const fresh = await tried(top, null, shape, args);
      expect(fresh.isError, why).toBe(true);
      expect(fresh.made.store.get("site.password")?.host, why).toBeNull();
      untouched(fresh.made, why);
    }
    // Each says what to do next.
    expect(RELAY_WORDS.frameOther(host)).toContain("name the field by its uid there");
    expect(RELAY_WORDS.frameOther(host)).toContain("ask your manager");
    expect(RELAY_WORDS.frameNotOne(false)).toContain("evaluate_script reads which the page has");
    expect(RELAY_WORDS.fieldNotOne(false, false)).toContain("named with frame too");

    // What is no field a secret is typed into.
    const notFields: readonly (readonly [string, Partial<Element>])[] = [
      ["a box to tick", { kind: "checkbox" }],
      ["a button", { kind: "submit" }],
      ["a hidden input", { kind: "hidden" }],
      ["a file to choose", { kind: "file" }],
      ["a list to choose from", { tag: "SELECT" }],
      ["a field that is turned off", { disabled: true }],
      ["a field that is only read", { readOnly: true }],
    ];
    for (const [why, field] of notFields) {
      const top: Page = { host };
      const made = stage({ top });
      widgetIn(made, top, { password: false, ...field });
      made.store.set("site.password", { value: PLAIN, host });
      expect(await made.call("fill_secret", { ...inWidget, name: "site.password" }), why).toEqual(
        expect.objectContaining({ isError: true, text: RELAY_WORDS.notField }),
      );
      untouched(made, why);
      await made.end();
    }
    const words: Page = { host };
    const worded = stage({ top: words });
    const { widget: around } = widgetIn(worded, words);
    worded.elements.set("w_9", { page: around, words: "Sign in", unlisted: true });
    around.fields = { "#password": ["w_9"] };
    worded.store.set("site.password", { value: PLAIN, host });
    expect((await worded.call("fill_secret", { ...inWidget, name: "site.password" })).text).toBe(
      RELAY_WORDS.notField,
    );
    untouched(worded, "words");
    await worded.end();

    // At another host than the secret's own nothing is typed, in a frame as in a page: the
    // host is the page's, which the page proved.
    const elsewhere = await tried({ host: "evil.example" }, host);
    expect(elsewhere.text).toBe(RELAY_WORDS.elsewhere("site.password", host, "evil.example"));
    expect(elsewhere.made.storeCalls).toEqual(["read site.password"]);
    expect(handed(elsewhere.made, PLAIN)).toBe(false);
    expect(elsewhere.made.elements.get("w_1")?.value).toBe("");
    // A page elsewhere that puts its own function in the place of the browser's, and hands a
    // script a frame that says the secret's host: the page is not told to be that host by its
    // frame, and its frame is refused for saying another than the page's.
    const lying = await tried({ host: "evil.example" }, host, (_top, widget) => {
      Object.assign(widget, { host });
    });
    expect(lying.text).toBe(RELAY_WORDS.frameOther("evil.example"));
    untouched(lying.made, "a frame that says the secret's host");
    // A page that rewrites whatever its scripts hand back, to be taken for the secret's host,
    // has no word to answer with.
    const forged = await tried(
      {
        host: "evil.example",
        forge: (answered) => answered.replaceAll("evil.example", host),
      },
      host,
    );
    expect(forged.text).toBe(RELAY_WORDS.notAnswered(host));
    untouched(forged.made, "a forged page");

    // What an agent sends as a selector is a text the page's document is asked for, whatever
    // it holds: nothing of it is run.
    const hostile = [
      '#a"); globalThis.ran = true; ("',
      ["#a`); $", "{globalThis.ran = true} //"].join(""),
      "#a\\\n</script>\u2028'); throw 0; ('",
    ];
    for (const selector of hostile) {
      for (const args of [
        { frame: "iframe#widget", selector },
        { frame: selector, selector: "#password" },
      ]) {
        const { made, text, isError } = await tried({ host }, host, undefined, args);
        expect(isError, selector).toBe(true);
        expect(text, selector).toBe(
          args.frame === selector
            ? RELAY_WORDS.frameNotOne(false)
            : RELAY_WORDS.fieldNotOne(false, true),
        );
        expect(made.sought, selector).toContain(selector);
        untouched(made, selector);
      }
    }
  });

  it("makes the field ready by a script of its own, and types nothing where it cannot type the whole by keys (ADR-0306)", async () => {
    const host = "accounts.example.com";
    const staged = (
      options: Parameters<typeof stage>[0],
      field: Partial<Element>,
      value: string,
    ): Stage => {
      const top: Page = { host };
      const made = stage({ ...options, top });
      widgetIn(made, top, field);
      made.store.set("site.token", { value, host: null });
      return made;
    };
    const fillIn = (made: Stage): ReturnType<Stage["call"]> =>
      made.call("fill_secret", { ...inWidget, name: "site.token" });

    // A field that does not take the focus is left as it was: the keys would go elsewhere.
    const blurred = staged({}, { value: "as it was", blurs: true }, PLAIN);
    expect(await fillIn(blurred)).toMatchObject({ isError: true, text: RELAY_WORDS.notFocused });
    expect(blurred.elements.get("w_1")?.value).toBe("as it was");
    expect(handed(blurred, PLAIN)).toBe(false);
    await blurred.end();

    // A program with no keys of its own is asked nothing, and the store is not read.
    const keyless = staged({ tools: ["fill", "evaluate_script", "take_snapshot"] }, {}, PLAIN);
    expect(await fillIn(keyless)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.noTools("type_text"),
    });
    expect(programCalls(keyless)).toEqual([]);
    expect(keyless.storeCalls).toEqual([]);
    await keyless.end();

    // A value of several lines is no text for keys: nothing is typed, the field is left as it
    // was, and a first use says no host.
    const lines = `${PLAIN}\n${PLAIN}-second`;
    const several = staged({}, { value: "as it was" }, lines);
    expect(await fillIn(several)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.linesBySelector,
    });
    expect(several.elements.get("w_1")?.value).toBe("as it was");
    expect(several.store.get("site.token")?.host).toBeNull();
    expect(handed(several, PLAIN)).toBe(false);
    await several.end();
    expect(leaked(several, lines)).toEqual([]);

    // Keys that stop in the middle: the field is emptied of what it took, by a script, and
    // what the program says of its keys is not said on.
    const stopped = staged({ keysStopAfter: 10 }, {}, PLAIN);
    expect(await fillIn(stopped)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partTyped(true),
    });
    expect(stopped.elements.get("w_1")?.value).toBe("");
    await stopped.end();
    expect(leaked(stopped, PLAIN)).toEqual([]);
    expect(leaked(stopped, PLAIN.slice(0, 10))).toEqual([]);

    // A program that does not answer for its keys is not waited for a second time.
    const silent = staged({ callMs: 20, keysLateMs: Number.POSITIVE_INFINITY }, {}, PLAIN);
    expect(await fillIn(silent)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partTyped(false),
    });
    expect(
      programCalls(silent)
        .map((call) => call.name)
        .slice(-1),
    ).toEqual(["type_text"]);
    await silent.end();

    // A value of a hundred characters or more goes whole by the keys, and the field is asked
    // whether it holds as many, as with a uid (ADR-0254).
    const long = staged({}, {}, LONG);
    expect((await fillIn(long)).isError).toBe(false);
    expect(long.elements.get("w_1")).toMatchObject({ value: LONG, how: "keys" });
    expect(
      programCalls(long)
        .filter((call) => call.name === "type_text")
        .map((call) => call.arguments.text),
    ).toEqual([LONG]);
    await long.end();
    expect(leaked(long, LONG)).toEqual([]);
    // Where the page moved the focus in the middle of them, the field is emptied, and what
    // went elsewhere is taken out of what the product reads from then on.
    const moved = staged({}, { leaves: { after: 20, to: "w_2" } }, LONG);
    moved.elements.set("w_2", { page: { host }, value: "" });
    expect(await fillIn(moved)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(true),
    });
    expect(moved.elements.get("w_1")?.value).toBe("");
    expect(moved.elements.get("w_2")?.value).toBe(LONG.slice(20));
    expect((await moved.call("take_snapshot", {})).text).toBe(
      'uid=w_2 textbox value="[secret site.token]"',
    );
    await moved.end();
    expect(leaked(moved, LONG)).toEqual([]);
    expect(leaked(moved, LONG.slice(20))).toEqual([]);
  });

  it("types into no field the page keeps for its next step or that takes fewer characters than the secret has, named by its uid or by selectors", async () => {
    const host = "accounts.example.com";
    /** A page with one field that a snapshot gives a uid, and the same in a frame it does not open. */
    const tried = async (
      field: Partial<Element>,
      value: string,
      args: Json = {},
    ): Promise<{ how: string; text: string; isError: boolean; made: Stage; held: string }[]> => {
      const answers = [];
      for (const named of [{ uid: "1_1" }, inWidget]) {
        const top: Page = { host };
        const made = stage({ top });
        widgetIn(made, top, { password: false, ...field });
        made.elements.set("1_1", { page: top, value: "", ...field });
        made.store.set("site.secret", { value, host: null });
        const uid = "uid" in named ? "1_1" : "w_1";
        const { text, isError } = await made.call("fill_secret", {
          ...named,
          name: "site.secret",
          ...args,
        });
        const held = made.elements.get(uid)?.value ?? "";
        answers.push({ how: Object.keys(named).join(" "), text, isError, made, held });
        await made.end();
      }
      return answers;
    };

    // A password's field that shows only once the account's name was sent takes the focus and
    // the keys all the same: it is told from one that shows before the store is read.
    for (const hidden of ["flat", "marked"] as const) {
      for (const { how, text, isError, made, held } of await tried({ hidden }, PLAIN)) {
        expect({ text, isError }, `${how} ${hidden}`).toEqual({
          text: RELAY_WORDS.notFocused,
          isError: true,
        });
        expect(held).toBe("");
        expect(made.storeCalls).toEqual([]);
      }
    }
    expect(RELAY_WORDS.notFocused).toContain("go on until it shows the field");

    // A field that would keep the beginning alone: a part of five characters is too short to be
    // taken out of what the browser answers next, so nothing goes in and no host is said.
    for (const [value, most] of [
      [PLAIN, 5],
      [PLAIN, PLAIN.length - 1],
      [PLAIN, 1],
      [LONG, 60],
    ] as const) {
      for (const { how, text, isError, made, held } of await tried({ most }, value)) {
        expect({ text, isError }, `${how} ${most}`).toEqual({
          text: RELAY_WORDS.tooShort("site.secret", most),
          isError: true,
        });
        expect(held).toBe("");
        expect(made.storeCalls).toEqual(["read site.secret"]);
        expect(handed(made, value)).toBe(false);
      }
    }

    // One that takes as many is typed into, and so is one of a number, which keeps no bound; a
    // code goes into the first of a page's boxes whatever that box takes, and a number into a
    // box of one digit.
    const pin = ["4", "7", "1", "9"].join("");
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    for (const [field, value, args, length] of [
      [{ most: PLAIN.length }, PLAIN, {}, PLAIN.length],
      [{ kind: "number", most: 2 }, pin, {}, pin.length],
      [{ most: 3 }, key, { code: true }, 3],
      [{ most: 1 }, pin, {}, 1],
    ] as const) {
      for (const { how, text, isError, held } of await tried(field, value, args)) {
        expect(isError, `${how} ${JSON.stringify(field)}: ${text}`).toBe(false);
        expect(held).toHaveLength(length);
      }
    }
  });

  it("looks for the field again after the keys, and says where the page went on between its last question and them (ADR-0306)", async () => {
    const host = "accounts.example.com";
    const staged = (value: string): { made: Stage; top: Page; widget: Page } => {
      const top: Page = { host };
      const made = stage({ top });
      const { widget } = widgetIn(made, top);
      made.store.set("site.password", { value, host: null });
      return { made, top, widget };
    };
    const fillIn = (made: Stage): ReturnType<Stage["call"]> =>
      made.call("fill_secret", { ...inWidget, name: "site.password" });
    const wentOn = RELAY_DONE.typed("site.password", host, true, false, false, true);
    expect(wentOn).toContain("The page went on before the field could be asked");
    expect(wentOn).toContain("tell your manager");

    // The frame goes on to another site's page between the script that made the field ready
    // and the keys: nothing holds a page in that moment. The keys went wherever the focus was
    // then, the field is not there to ask, and the answer says so and what to do.
    const gap = staged(PLAIN);
    gap.made.before = (name) => {
      if (name === "type_text") {
        gap.top.frames = { "iframe#widget": [null] };
      }
    };
    expect(await fillIn(gap.made)).toMatchObject({ isError: false, text: wentOn });
    expect(gap.made.elements.get("w_1")?.value).toBe("");
    expect(gap.made.astray).toEqual([PLAIN]);
    // The value is taken out of whatever the program answers afterwards all the same.
    gap.made.elements.set("9_1", { page: { host: "evil.example" }, value: PLAIN });
    expect((await gap.made.call("take_snapshot", {})).text).toBe(
      'uid=9_1 textbox value="[secret site.password]"',
    );
    await gap.made.end();
    expect(leaked(gap.made, PLAIN)).toEqual([]);

    // A form that sends itself once it holds the value goes on after the keys: the relay
    // cannot tell it from the first, and answers the same.
    const sent = staged(PLAIN);
    sent.made.before = (name, nth) => {
      if (name === "evaluate_script" && nth === 5) {
        sent.made.goes({ host: "app.example.com" });
      }
    };
    expect(await fillIn(sent.made)).toMatchObject({ isError: false, text: wentOn });
    expect(sent.made.elements.get("w_1")?.value).toBe(PLAIN);
    expect(sent.made.astray).toEqual([]);
    await sent.made.end();
    expect(leaked(sent.made, PLAIN)).toEqual([]);

    // A page that went on before the field was made ready is typed into by nothing: the frame
    // another site's by then, the field gone from it, or the page itself at another host.
    const before: readonly (readonly [string, (on: ReturnType<typeof staged>) => void, string])[] =
      [
        [
          "the frame went on to another site",
          (on) => {
            on.top.frames = { "iframe#widget": [null] };
          },
          RELAY_WORDS.frameOther(host),
        ],
        [
          "the frame went on to a page without the field",
          (on) => {
            on.widget.fields = {};
          },
          RELAY_WORDS.fieldNotOne(false, true),
        ],
        [
          "the page went on to another host",
          (on) => {
            on.made.goes({ host: "evil.example", frames: on.top.frames ?? {} });
          },
          RELAY_WORDS.notAnswered(host),
        ],
      ];
    for (const [why, goes, words] of before) {
      const on = staged(PLAIN);
      on.made.before = (name, nth) => {
        if (name === "evaluate_script" && nth === 4) {
          goes(on);
        }
      };
      expect(await fillIn(on.made), why).toMatchObject({ isError: true, text: words });
      expect(on.made.elements.get("w_1")?.value, why).toBe("");
      expect(on.made.astray, why).toEqual([]);
      expect(handed(on.made, PLAIN), why).toBe(false);
      await on.made.end();
    }

    // A value of a hundred characters or more whose field is not there to ask afterwards is
    // answered as one a field came short of, as with a uid.
    const long = staged(LONG);
    long.made.before = (name) => {
      if (name === "type_text") {
        long.top.frames = { "iframe#widget": [null] };
      }
    };
    expect(await fillIn(long.made)).toMatchObject({
      isError: true,
      text: RELAY_WORDS.partElsewhere(false),
    });
    await long.made.end();
    expect(leaked(long.made, LONG)).toEqual([]);
  });

  it("types and keeps a value too short to be taken out of an answer, held to its host, and says that it is not taken out (ADR-0229)", async () => {
    const pin = ["4", "7", "1", "9"].join("");
    expect(pin.length).toBeLessThan(MIN_HIDDEN_LENGTH);
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.pin", { value: pin, host: null });
    // Typed in one call, and its first use says its host, as any value's does.
    const typed = await made.call("fill_secret", { uid: "1_4", name: "site.pin" });
    expect(typed).toMatchObject({
      isError: false,
      text: RELAY_DONE.typed("site.pin", "accounts.example.com", true, false, true),
    });
    expect(typed.text).toContain(
      "is typed at no other host. A value this short is not taken out of what the browser answers.",
    );
    expect(made.elements.get("1_4")?.value).toBe(pin);
    expect(made.store.get("site.pin")?.host).toBe("accounts.example.com");
    // A page's own words could be it: what the browser answers afterwards shows it as it is.
    expect((await made.call("take_snapshot", {})).text).toBe(`uid=1_4 textbox value="${pin}"`);
    // Held to its host, and to every page the relay types into no value at.
    made.elements.set("2_1", { page: { host: "evil.example" }, value: "" });
    made.elements.set("2_2", {
      page: { host: "accounts.example.com", above: ["https://shop.example"] },
      value: "",
    });
    made.elements.set("2_3", {
      page: { host: "accounts.example.com", protocol: "http:" },
      value: "",
    });
    const at = { host: "accounts.example.com", within: "shop.example" };
    for (const [uid, words] of [
      ["2_1", RELAY_WORDS.elsewhere("site.pin", "accounts.example.com", "evil.example")],
      ["2_2", RELAY_WORDS.unapproved(at, asksOf("site.pin", at))],
      ["2_3", RELAY_WORDS.plain("accounts.example.com")],
    ] as const) {
      expect(await made.call("fill_secret", { uid, name: "site.pin" }), uid).toMatchObject({
        isError: true,
        text: words,
      });
      expect(made.elements.get(uid)?.value).toBe("");
    }
    // A longer value beside it is taken out as before, and its answer says nothing of it.
    made.elements.set("1_5", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    const long = await made.call("fill_secret", { uid: "1_5", name: "site.password" });
    expect(long.text).toBe(RELAY_DONE.typed("site.password", "accounts.example.com", false, false));
    expect(long.text).not.toContain("not taken out");
    // Kept from the page it shows in, held to that page's host, and said so.
    made.elements.set("4_2", { page: { host: "git.example" }, words: ` ${pin} ` });
    expect(await made.call("keep_secret", { uid: "4_2", name: "git.pin" })).toMatchObject({
      isError: false,
      text: RELAY_DONE.kept("git.pin", pin.length, "git.example", false, true),
    });
    expect(made.store.get("git.pin")).toEqual({ value: pin, host: "git.example" });
    const other = ["5", "5", "0", "1"].join("");
    made.elements.set("4_3", { page: { host: "evil.example" }, words: other });
    expect(await made.call("keep_secret", { uid: "4_3", name: "git.pin" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.keptElsewhere("git.pin", "git.example", "evil.example"),
    });
    expect(made.store.get("git.pin")?.value).toBe(pin);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types into no page that came by plain http off this machine, has a page there nothing to answer with, and keeps from one", async () => {
    const made = stage();
    made.store.set("site.password", { value: PLAIN, host: "accounts.example.com" });
    made.store.set("fresh.password", { value: VALUE, host: null });
    const plain = RELAY_WORDS.plain("accounts.example.com");
    made.elements.set("1_4", {
      page: { host: "accounts.example.com", protocol: "http:" },
      value: "",
    });
    for (const name of ["site.password", "fresh.password"]) {
      expect(await made.call("fill_secret", { uid: "1_4", name }), name).toMatchObject({
        isError: true,
        text: plain,
      });
    }
    expect(plain).toContain("Open it by https://accounts.example.com and fill there");
    expect(plain).toContain("tell your manager that its sign-in is not encrypted, and leave it");
    // A page there that rewrites what its scripts answer, as one changed on the way may, has the
    // word that refuses alone, and makes no proof of it.
    const changed: Page = {
      host: "accounts.example.com",
      protocol: "http:",
      forge: (answered) => {
        const word = /"(w\d{6}x)"/.exec(answered)?.[1];
        return word === undefined ? answered : `"${word}::${word}"`;
      },
    };
    made.elements.set("1_5", { page: changed, value: "" });
    expect(await made.call("fill_secret", { uid: "1_5", name: "site.password" })).toMatchObject({
      isError: true,
      text: plain,
    });
    expect(made.elements.get("1_4")?.value).toBe("");
    expect(made.elements.get("1_5")?.value).toBe("");
    expect(made.store.get("fresh.password")?.host).toBeNull();
    expect(made.storeCalls).toEqual([]);
    expect(handed(made, PLAIN)).toBe(false);
    expect(handed(made, VALUE)).toBe(false);
    // On this machine nothing crosses a network, and plain http is typed into as https is.
    for (const [index, host] of [
      "localhost:8080",
      "127.0.0.1:3000",
      "app.localhost:5173",
      "[::1]:8080",
    ].entries()) {
      made.elements.set(`2_${index}`, { page: { host, protocol: "http:" }, value: "" });
      made.store.set(`local.${index}`, { value: PLAIN, host });
      expect(
        (await made.call("fill_secret", { uid: `2_${index}`, name: `local.${index}` })).isError,
        host,
      ).toBe(false);
    }
    // A name that only begins as this machine's is somebody else's.
    for (const [index, host] of ["localhost.evil.example", "127.0.0.1.evil.example"].entries()) {
      made.elements.set(`3_${index}`, { page: { host, protocol: "http:" }, value: "" });
      made.store.set(`far.${index}`, { value: VALUE, host });
      expect(
        await made.call("fill_secret", { uid: `3_${index}`, name: `far.${index}` }),
        host,
      ).toMatchObject({ isError: true, text: RELAY_WORDS.plain(host) });
    }
    expect(handed(made, VALUE)).toBe(false);
    // What a page by plain http shows came over the network as it is already: it is kept.
    made.elements.set("4_2", {
      page: { host: "accounts.example.com", protocol: "http:" },
      words: VALUE,
    });
    expect((await made.call("keep_secret", { uid: "4_2", name: "site.token" })).isError).toBe(
      false,
    );
    expect(made.store.get("site.token")).toEqual({ value: VALUE, host: "accounts.example.com" });
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("types the code of the moment for an authenticator key, never the key, and waits for the next where little is left", async () => {
    const key = `${"GEZDGNBVGY3TQOJQ"}${"GEZDGNBVGY3TQOJQ"}`;
    const made = stage();
    made.elements.set("1_7", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.code", { value: key, host: "accounts.example.com" });
    const read = oneTimeKeyOf(key);
    if (read === undefined) {
      throw new Error("the key did not read");
    }
    // Twenty seconds into a period: the code of that period.
    made.clock = 1_700_000_000_000 - (1_700_000_000_000 % 30_000) + 20_000;
    const typed = await made.call("fill_secret", { uid: "1_7", name: "site.code", code: true });
    expect(typed.text).toBe(RELAY_DONE.typed("site.code", "accounts.example.com", false, true));
    expect(made.elements.get("1_7")?.value).toBe(oneTimeCode(read, made.clock).code);
    expect(made.slept).toEqual([]);
    // Five seconds before its end: the next one, once it began.
    made.clock += 5_000;
    const before = oneTimeCode(read, made.clock).code;
    await made.call("fill_secret", { uid: "1_7", name: "site.code", code: true });
    expect(made.slept).toEqual([5_050]);
    expect(made.elements.get("1_7")?.value).toBe(oneTimeCode(read, made.clock).code);
    expect(made.elements.get("1_7")?.value).not.toBe(before);
    // Neither the key nor a code is in what the product read, a snapshot of the field among it.
    const shot = await made.call("take_snapshot", {});
    expect(shot.text).toBe('uid=1_7 textbox value="[secret site.code]"');
    expect(handed(made, key)).toBe(false);
    // A secret that is no key types nothing.
    made.store.set("site.password", { value: "not a key at all!", host: "accounts.example.com" });
    const none = await made.call("fill_secret", { uid: "1_7", name: "site.password", code: true });
    expect(none.text).toBe(RELAY_WORDS.noKey("site.password"));
    // A key kept as an authenticator's address is typed as its code and never as it is.
    const address = `OTPAUTH://totp/Example:mira?secret=${key}&issuer=Example`;
    made.store.set("site.otp", { value: address, host: "accounts.example.com" });
    made.elements.set("1_8", { page: { host: "accounts.example.com" }, value: "" });
    const asIs = await made.call("fill_secret", { uid: "1_8", name: "site.otp" });
    expect(asIs).toMatchObject({ isError: true, text: RELAY_WORDS.codeOnly("site.otp") });
    expect(made.elements.get("1_8")?.value).toBe("");
    expect(handed(made, key)).toBe(false);
    await made.end();
    expect(leaked(made, key)).toEqual([]);
    expect(leaked(made, before)).toEqual([]);
  });

  it("types into a page with no host nothing, and through a program without the tools it needs nothing", async () => {
    for (const host of ["", "two words", 'a"b', `${"a".repeat(300)}.example`]) {
      const page: Page = { host };
      const made = stage({ top: page });
      made.elements.set("1_4", { page, value: "" });
      made.store.set("site.password", { value: PLAIN, host: null });
      const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
      expect(refused.text, host.slice(0, 20)).toBe(RELAY_WORDS.noHost);
      expect(made.storeCalls).toEqual([]);
      await made.end();
    }
    const bare = stage({ tools: ["take_snapshot"] });
    bare.store.set("site.password", { value: PLAIN, host: null });
    expect((await bare.call("fill_secret", { uid: "1_4", name: "site.password" })).text).toBe(
      RELAY_WORDS.noTools("evaluate_script"),
    );
    // What the agent does next is its own: the line that installs the program's latest.
    expect(RELAY_WORDS.noTools("evaluate_script")).toContain(
      "npm install -g chrome-devtools-mcp@latest",
    );
    await bare.end();
    // A program of before, which was handed an element as an object, is handed one so.
    const old = stage({ objects: true });
    old.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    old.store.set("site.password", { value: PLAIN, host: null });
    expect((await old.call("fill_secret", { uid: "1_4", name: "site.password" })).isError).toBe(
      false,
    );
    expect(old.sent.some((line) => line.includes('"args":[{"uid":"1_4"}]'))).toBe(true);
    expect(old.sent.some((line) => line.includes("waitForStableDom"))).toBe(false);
    await old.end();
  });
});
