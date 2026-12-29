import { describe, expect, it } from "vitest";
import {
  createScrubber,
  MAX_LINE_LENGTH,
  RELAY_DONE,
  RELAY_WORDS,
  SECRET_TOOLS,
} from "./browser-relay.js";
import {
  handed,
  type Json,
  leaked,
  type Page,
  PLAIN,
  stage,
  VALUE,
  writings,
} from "./testing/relay.js";
import { ownClock } from "./testing/runner.js";

ownClock();

describe("the relay before an agent's browser", () => {
  it("passes what it does not know on as it came, both ways, and lists two tools beside the program's own", async () => {
    const made = stage();
    const hello = await made.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} });
    expect(hello).toEqual({ jsonrpc: "2.0", id: "a", result: { heard: "initialize" } });
    // A line of the program's is the line the product reads, to the character.
    expect(made.read[0]).toBe('{"jsonrpc":"2.0","id":"a","result":{"heard":"initialize"}}');
    made.raw('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    const listed = await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const tools = (listed.result as { tools: { name: string }[] }).tools;
    expect(tools.map((tool) => tool.name)).toEqual([
      "fill",
      "type_text",
      "evaluate_script",
      "take_snapshot",
      "everything",
      "fill_secret",
      "keep_secret",
    ]);
    expect(tools.slice(-2)).toEqual(JSON.parse(JSON.stringify(SECRET_TOOLS)));
    // A tool of the program's is the program's to answer, and what it says by itself goes on.
    expect((await made.call("take_snapshot", {})).text).toBe("");
    made.says('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}');
    made.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    made.raw('{"jsonrpc":"2.0","id":"r1","result":{"roots":[]}}');
    expect(await made.end()).toBe(0);
    expect(made.read).toContain('{"jsonrpc":"2.0","method":"notifications/tools/list_changed"}');
    expect(made.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(made.sent).toContain('{"jsonrpc":"2.0","id":"r1","result":{"roots":[]}}');
    expect(made.sent).toContain('{"jsonrpc":"2.0","method":"notifications/initialized"}');
  });

  it("answers the program for the working folders with the desk alone, where the product named none as it began (ADR-0296)", async () => {
    const desk = "file:///home/mira/desk";
    const made = stage({ desk });
    // A product that names no working folders, as Codex begins: what else it says of itself
    // goes on as it came, and the program is told that folders are named.
    const hello = await made.ask({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: { elicitation: {} },
        clientInfo: { name: "a-product", version: "1.0.0" },
      },
    });
    expect(hello).toEqual({ jsonrpc: "2.0", id: 0, result: { heard: "initialize" } });
    expect(made.sent).toHaveLength(1);
    expect(JSON.parse(made.sent[0] ?? "")).toEqual({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: { elicitation: {}, roots: {} },
        clientInfo: { name: "a-product", version: "1.0.0" },
      },
    });
    made.raw('{"jsonrpc":"2.0","method":"notifications/initialized"}');
    // The program asks, as often as it likes: the relay answers with the desk and nothing
    // beside it, and the product, which never said it takes the question, is not asked.
    made.says('{"jsonrpc":"2.0","id":0,"method":"roots/list"}');
    made.says('{"jsonrpc":"2.0","id":"again","method":"roots/list","params":{}}');
    // A question that waits for no answer is none the relay answers: it goes on as it came.
    made.says('{"jsonrpc":"2.0","method":"roots/list"}');
    expect(await made.end()).toBe(0);
    expect(made.sent).toContain(
      `{"jsonrpc":"2.0","id":0,"result":{"roots":[{"uri":"${desk}","name":"desk"}]}}`,
    );
    expect(made.sent).toContain(
      `{"jsonrpc":"2.0","id":"again","result":{"roots":[{"uri":"${desk}","name":"desk"}]}}`,
    );
    expect(made.sent.filter((line) => line.includes('"roots":['))).toHaveLength(2);
    expect(made.read.filter((line) => line.includes("roots/list"))).toEqual([
      '{"jsonrpc":"2.0","method":"roots/list"}',
    ]);
  });

  it("leaves the working folders to a product that names its own, and to the product where the relay has no desk (ADR-0296)", async () => {
    // A product that names its own folders, as Claude Code does: its beginning goes on to the
    // character, the program's question reaches it, and its answer the program.
    const begun =
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"capabilities":{"roots":{"listChanged":true}}}}';
    const own = stage({ desk: "file:///home/mira/desk" });
    const answered = new Promise<void>((resolve) => {
      const seen = setInterval(() => {
        if (own.read.some((line) => line.includes('"heard":"initialize"'))) {
          clearInterval(seen);
          resolve();
        }
      }, 1);
    });
    own.raw(begun);
    await answered;
    expect(own.sent).toEqual([begun]);
    own.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    own.raw('{"jsonrpc":"2.0","id":"r1","result":{"roots":[{"uri":"file:///home/mira/else"}]}}');
    expect(await own.end()).toBe(0);
    expect(own.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(own.sent).toContain(
      '{"jsonrpc":"2.0","id":"r1","result":{"roots":[{"uri":"file:///home/mira/else"}]}}',
    );
    expect(own.sent.some((line) => line.includes("file:///home/mira/desk"))).toBe(false);

    // A relay started with no desk says nothing for the product, which named no folders.
    const bare = stage();
    await bare.ask({ jsonrpc: "2.0", id: 0, method: "initialize", params: { capabilities: {} } });
    expect(bare.sent).toEqual([
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"capabilities":{}}}',
    ]);
    bare.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(await bare.end()).toBe(0);
    expect(bare.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(bare.sent.some((line) => line.includes('"roots":['))).toBe(false);

    // A beginning that does not read as one is passed on as it came, and answered for no folder.
    const odd = stage({ desk: "file:///home/mira/desk" });
    await odd.ask({ jsonrpc: "2.0", id: 0, method: "initialize", params: ["capabilities"] });
    expect(odd.sent).toEqual([
      '{"jsonrpc":"2.0","id":0,"method":"initialize","params":["capabilities"]}',
    ]);
    odd.says('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
    expect(await odd.end()).toBe(0);
    expect(odd.read).toContain('{"jsonrpc":"2.0","id":"r1","method":"roots/list"}');
  });

  it("adds its line to the server's instructions in what the program answers to the product's beginning, after the program's own (ADR-0288)", async () => {
    const line = "Files this browser downloads are saved in /Users/agent/desk/work/downloads.";
    const told = stage({ instructions: line });
    expect(await told.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} })).toEqual({
      jsonrpc: "2.0",
      id: "a",
      result: { heard: "initialize", instructions: line },
    });
    // Another request is passed on as it came.
    expect(await told.ask({ jsonrpc: "2.0", id: 1, method: "ping" })).toEqual({
      jsonrpc: "2.0",
      id: 1,
      result: { heard: "ping" },
    });
    expect(await told.end()).toBe(0);
    // The program's own come first, kept as they are.
    const both = stage({ instructions: line, programInstructions: "Use list_pages first." });
    expect(
      (await both.ask({ jsonrpc: "2.0", id: 7, method: "initialize", params: {} })).result,
    ).toEqual({ heard: "initialize", instructions: `Use list_pages first.\n\n${line}` });
    expect(await both.end()).toBe(0);
    // With no line of its own, the program's answer goes on to the character.
    const plain = stage({ programInstructions: "Use list_pages first." });
    await plain.ask({ jsonrpc: "2.0", id: "a", method: "initialize", params: {} });
    expect(plain.read[0]).toBe(
      '{"jsonrpc":"2.0","id":"a","result":{"heard":"initialize","instructions":"Use list_pages first."}}',
    );
    expect(await plain.end()).toBe(0);
  });

  it("refuses what an agent could send in the place of its arguments, and runs none of it", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    for (const args of [
      undefined,
      null,
      "1_4",
      [],
      {},
      { uid: "1_4" },
      { name: "site.password" },
      { uid: 14, name: "site.password" },
      { uid: "1_4", name: "Site Password" },
      { uid: "1_4", name: "../site.password" },
      { uid: "1_4", name: "a".repeat(200) },
      { uid: '1_4"); alert(1); ("', name: "site.password" },
      { uid: "x".repeat(200), name: "site.password" },
      { uid: "1_4", name: "site.password", code: "yes" },
      { uid: { uid: "1_4" }, name: "site.password" },
      // The field by a uid or by a selector, one of the two, and a frame with a selector alone.
      { uid: "1_4", selector: "#a", name: "site.password" },
      { selector: "", name: "site.password" },
      { selector: "   ", name: "site.password" },
      { selector: "a".repeat(600), name: "site.password" },
      { selector: 5, name: "site.password" },
      { selector: ["#a"], name: "site.password" },
      { frame: "iframe", name: "site.password" },
      { uid: "1_4", frame: "iframe", name: "site.password" },
      { selector: "#a", frame: "", name: "site.password" },
      { selector: "#a", frame: 7, name: "site.password" },
      { selector: "#a", frame: "a".repeat(600), name: "site.password" },
    ]) {
      const refused = await made.call("fill_secret", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toBe(RELAY_WORDS.arguments("fill_secret"));
    }
    for (const args of [
      {},
      { name: "site.token" },
      { name: "site.token", uid: "1_4", selector: "#a" },
      { name: "site.token", selector: "" },
      { name: "site.token", selector: "a".repeat(600) },
      { name: "site.token", selector: 5 },
      { name: "site.token", uid: "no such uid!" },
      { name: "Site Token", selector: "#a" },
    ]) {
      const refused = await made.call("keep_secret", args);
      expect(refused.isError, JSON.stringify(args)).toBe(true);
      expect(refused.text).toBe(RELAY_WORDS.arguments("keep_secret"));
    }
    // Nothing of it reached the program or the store.
    expect(made.sent.filter((line) => line.includes("tools/call"))).toEqual([]);
    expect(made.storeCalls).toEqual([]);
    // A call that asks for no answer does nothing.
    made.raw(
      JSON.stringify({
        jsonrpc: "2.0",
        method: "tools/call",
        params: { name: "fill_secret", arguments: { uid: "1_4", name: "site.password" } },
      }),
    );
    // A field the program does not know, a secret the account does not keep, and a secret
    // another session of the account's said meanwhile belongs to no host.
    const stale = await made.call("fill_secret", { uid: "9_9", name: "site.password" });
    expect(stale.text).toBe(
      RELAY_WORDS.notFound(
        "the field 9_9",
        "This uid is coming from a stale snapshot. Call take_snapshot.",
        false,
      ),
    );
    const unknown = await made.call("fill_secret", { uid: "1_4", name: "no.such" });
    expect(unknown.text).toBe("You keep no secret named no.such.");
    expect(made.elements.get("1_4")?.value).toBe("");
    await made.end();

    // A secret with no host yet, a secret kept before hosts were kept among them, whose first
    // use another session of the account's undoes meanwhile: nothing is typed.
    const unbound = stage({ unboundMeanwhile: true });
    unbound.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    unbound.store.set("site.password", { value: PLAIN, host: null });
    const refused = await unbound.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused).toMatchObject({
      isError: true,
      text: RELAY_WORDS.unboundMeanwhile("site.password"),
    });
    expect(refused.text).toContain("console secret site.password --host none");
    expect(handed(unbound, PLAIN)).toBe(false);
    expect(unbound.elements.get("1_4")?.value).toBe("");
    // keep_secret keeps nothing over such a secret, and of a new one, which it kept before the
    // host was said, says the same.
    unbound.elements.set("4_2", { page: { host: "accounts.example.com" }, words: VALUE });
    expect((await unbound.call("keep_secret", { uid: "4_2", name: "site.password" })).text).toBe(
      RELAY_WORDS.unboundMeanwhile("site.password"),
    );
    expect(unbound.store.get("site.password")?.value).toBe(PLAIN);
    expect((await unbound.call("keep_secret", { uid: "4_2", name: "site.token" })).text).toBe(
      RELAY_WORDS.unboundMeanwhile("site.token"),
    );
    expect(unbound.store.get("site.token")).toEqual({ value: VALUE, host: null });
    await unbound.end();
    expect(leaked(unbound, VALUE)).toEqual([]);
  });

  it("names the page to a program whose tools take one by its id, the agent's as given, and else the one open", async () => {
    // chrome-devtools-mcp from 1.10 on refuses a call of a tool that acts on a page without
    // the page's id, as long as it is not started with --no-page-id-routing.
    const one: Page = { host: "accounts.example.com" };
    const two: Page = { host: "git.example", found: { "#token": PLAIN } };
    const made = stage({
      paged: true,
      top: one,
      pages: [
        { id: 1, page: one, selected: true },
        { id: 2, page: two },
      ],
    });
    // The two tools are listed taking the page as the program's own take it.
    const listed = await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    const mine = (listed.result as { tools: { name: string; inputSchema: Json }[] }).tools.filter(
      (tool) => tool.name.endsWith("_secret"),
    );
    expect(mine.map((tool) => tool.name)).toEqual(["fill_secret", "keep_secret"]);
    for (const tool of mine) {
      expect(tool.inputSchema.properties).toHaveProperty("pageId.type", "number");
      expect(tool.inputSchema.required).toContain("pageId");
    }
    // A field of the page the agent names, the one not selected among them, is typed into there.
    made.elements.set("2_7", { page: two, tab: 2, value: "" });
    made.store.set("git.password", { value: VALUE, host: null });
    const typed = await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId: 2 });
    expect(typed.text).toBe(RELAY_DONE.typed("git.password", "git.example", true, false));
    expect(made.elements.get("2_7")?.value).toBe(VALUE);
    // Every call of the relay's own to the program named that page, and no other.
    const own = made.sent.filter((line) => line.includes('"method":"tools/call"'));
    expect(own.length).toBeGreaterThan(0);
    for (const line of own) {
      expect(JSON.parse(line)).toHaveProperty("params.arguments.pageId", 2);
    }
    // Kept from it by a selector, in that page's own document.
    const kept = await made.call("keep_secret", {
      selector: "#token",
      name: "git.token",
      pageId: 2,
    });
    expect(kept.text).toBe(RELAY_DONE.kept("git.token", PLAIN.length, "git.example", false));
    // Where it names none and several are open, which one is not guessed.
    const unsaid = await made.call("fill_secret", { uid: "2_7", name: "git.password" });
    expect(unsaid).toMatchObject({ isError: true, text: RELAY_WORDS.whichPage("fill_secret") });
    expect(RELAY_WORDS.whichPage("fill_secret")).toContain("list_pages");
    // A page by anything but its number is no page.
    for (const pageId of ["2", -1, 1.5, null]) {
      const refused = await made.call("fill_secret", { uid: "2_7", name: "git.password", pageId });
      expect(refused.text, String(pageId)).toBe(RELAY_WORDS.arguments("fill_secret"));
    }
    await made.end();
    expect(leaked(made, VALUE)).toEqual([]);
    expect(leaked(made, PLAIN)).toEqual([]);

    // With one page open, a call that names none is the one page's.
    const alone = stage({ paged: true });
    alone.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    alone.store.set("site.password", { value: PLAIN, host: null });
    const typedAlone = await alone.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(typedAlone.isError).toBe(false);
    expect(alone.elements.get("1_4")?.value).toBe(PLAIN);
    await alone.end();

    // A program that takes no page's id is given none, whatever the agent said, and lists the
    // two tools as they are.
    const unpaged = stage();
    const plain = await unpaged.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect((plain.result as { tools: unknown[] }).tools.slice(-2)).toEqual(
      JSON.parse(JSON.stringify(SECRET_TOOLS)),
    );
    unpaged.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    unpaged.store.set("site.password", { value: PLAIN, host: null });
    const typedUnpaged = await unpaged.call("fill_secret", {
      uid: "1_4",
      name: "site.password",
      pageId: 3,
    });
    expect(typedUnpaged.isError).toBe(false);
    expect(unpaged.sent.some((line) => line.includes("pageId"))).toBe(false);
    await unpaged.end();
  });

  it("gives up a call the program does not answer, and ends with the program", async () => {
    const made = stage({ silent: true, callMs: 20 });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    const refused = await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    expect(refused.isError).toBe(true);
    expect(refused.text).toBe(RELAY_WORDS.unanswered);
    expect(handed(made, PLAIN)).toBe(false);
    // The program ends by itself: the relay ends with what it ended with, and a call that
    // waited for it is told.
    made.die(3);
    expect(await made.ended).toBe(3);
    expect(leaked(made, PLAIN)).toEqual([]);

    const waits = stage({ silent: true });
    waits.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    const pending = waits.call("fill_secret", { uid: "1_4", name: "site.password" });
    await new Promise((resolve) => setTimeout(resolve, 10));
    waits.die(1);
    expect((await pending).text).toBe(RELAY_WORDS.ended);
    expect(await waits.ended).toBe(1);

    // One that takes no more lines, and has not said yet that it ended.
    const deaf = stage();
    await deaf.ask({ jsonrpc: "2.0", id: "list", method: "tools/list" });
    deaf.before = () => {
      throw new Error("write EPIPE");
    };
    expect(await deaf.call("fill_secret", { uid: "1_4", name: "site.password" })).toMatchObject({
      isError: true,
      text: RELAY_WORDS.ended,
    });
    await deaf.end();
  });

  it("passes on nothing the program answers to a call of its own after the wait for it ended", async () => {
    // The reading of a value is answered after the relay gave up on it: a page busy with a
    // dialog, say. The answer carries the value as the numbers of its bytes.
    const page: Page = { host: "git.example", found: { "#token": PLAIN } };
    const made = stage({ top: page, callMs: 20, late: { after: 2, ms: 60 } });
    const refused = await made.call("keep_secret", { selector: "#token", name: "git.token" });
    expect(refused).toMatchObject({ isError: true, text: RELAY_WORDS.unanswered });
    await new Promise((resolve) => setTimeout(resolve, 150));
    // The program did answer, and the product read none of it.
    expect(made.sent.filter((line) => line.includes("evaluate_script"))).toHaveLength(3);
    const hex = Buffer.from(PLAIN, "utf8").toString("hex");
    expect(made.read.filter((line) => line.includes(hex))).toEqual([]);
    expect(made.read.filter((line) => line.includes("console-relay-"))).toEqual([]);
    expect(made.store.has("git.token")).toBe(false);
    await made.end();
  });

  it("ends with the program once the product closed its side, leaves no wait behind, and ends a program that goes on", async () => {
    const made = stage();
    await made.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(await made.end()).toBe(0);
    // A wait handed to `sleep` goes on after the relay ended, and holds the process it ran in
    // for as long: the ending begins none.
    expect(made.slept).toEqual([]);
    expect(made.killed).toEqual([]);

    // A program that goes on with its input closed is ended, so that no browser is left behind.
    const stays = stage({ stays: true, endMs: 20 });
    await stays.ask({ jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(await stays.end()).toBe(0);
    expect(stays.killed).toEqual(["SIGTERM"]);
    expect(stays.slept).toEqual([]);
  });

  it("passes on nothing of the program's that is no message, and nothing it cannot go through once a value went through", async () => {
    const made = stage();
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // Before any value: what is no message is passed over, and a message goes on as it came.
    made.says("not json at all");
    made.says('"a text"');
    made.says("12");
    made.says(
      `{"jsonrpc":"2.0","method":"notifications/message","params":${"[".repeat(3)}${"]".repeat(3)}}`,
    );
    await made.call("take_snapshot", {});
    expect(made.read.some((line) => line.includes("not json"))).toBe(false);
    expect(made.read.some((line) => line === '"a text"' || line === "12")).toBe(false);
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // After one: a line that says the value outside any message is not passed on, nor is a list
    // of messages, which the protocol has no more, and what waited for an answer in one, or for
    // one too deep to go through, is told that it could not be read.
    made.says(`the field holds ${PLAIN}`);
    made.says(
      JSON.stringify([
        { jsonrpc: "2.0", method: "log", params: { text: PLAIN } },
        { jsonrpc: "2.0", id: "listed-1", result: { text: PLAIN } },
      ]),
    );
    const deep = `${'{"a":'.repeat(400)}"${PLAIN}"${"}".repeat(400)}`;
    made.says(`{"jsonrpc":"2.0","id":"deep-1","result":${deep}}`);
    made.says(`{"jsonrpc":"2.0","method":"notifications/deep","params":${deep}}`);
    const after = await made.call("take_snapshot", {});
    expect(after.text).toBe('uid=1_4 textbox value="[secret site.password]"');
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(made.read.filter((line) => line.startsWith("[") || line.includes('"log"'))).toEqual([]);
    for (const id of ["listed-1", "deep-1"]) {
      expect(made.read).toContain(
        `{"jsonrpc":"2.0","id":"${id}","error":{"code":-32603,"message":"The browser's answer could not be read."}}`,
      );
    }
    expect(made.read.some((line) => line.includes("notifications/deep"))).toBe(false);
  });

  it("passes on no message its marks would make longer than the longest line it reads, and tells what waited for it", async () => {
    const longest = 64 * 1024;
    const made = stage({ lineLength: longest });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // The value is shorter than its mark, which makes the line seven characters longer where it
    // stood: a line within three of the longest is not passed on, and one within seven is.
    const line = (id: string, room: number): string => {
      const head = `{"jsonrpc":"2.0","id":"${id}","result":{"text":"`;
      const tail = `${PLAIN}"}}`;
      return `${head}${"x".repeat(longest - room - head.length - tail.length)}${tail}`;
    };
    made.says(line("long-1", 3));
    made.says(line("long-2", 7));
    await made.call("take_snapshot", {});
    await made.end();
    // A test's bound is short so that its lines are; the relay's own is sixty-four megabytes.
    expect(MAX_LINE_LENGTH).toBe(64 * 1024 * 1024);
    expect(leaked(made, PLAIN)).toEqual([]);
    expect(made.read).toContain(
      '{"jsonrpc":"2.0","id":"long-1","error":{"code":-32603,"message":"The browser\'s answer could not be read."}}',
    );
    const passed = made.read.filter((said) => said.startsWith('{"jsonrpc":"2.0","id":"long-2"'));
    expect(passed.map((said) => [said.length, said.endsWith('[secret site.password]"}}')])).toEqual(
      [[longest, true]],
    );
  });

  it("hands the program no file's path once a value went through, a picture's and a file to upload aside", async () => {
    const made = stage({
      tools: ["fill", "evaluate_script", "take_snapshot", "take_screenshot", "upload_file"],
    });
    made.elements.set("1_4", { page: { host: "accounts.example.com" }, value: "" });
    made.store.set("site.password", { value: PLAIN, host: null });
    // Before any value, a path goes on as it came.
    expect((await made.call("take_snapshot", { filePath: "snap.txt" })).isError).toBe(false);
    await made.call("fill_secret", { uid: "1_4", name: "site.password" });
    // After one, what the program would write to a file, which nothing searches, is not asked
    // of it: a snapshot, a request's body, a path at any depth.
    const before = made.sent.length;
    for (const [tool, args] of [
      ["take_snapshot", { filePath: "snap.txt" }],
      ["get_network_request", { reqid: 3, responseFilePath: "body.json" }],
      ["everything", { save: [{ to: { FILEPATH: "deep.txt" } }] }],
      // Too deep to be looked through: taken for one that names a file.
      ["everything", JSON.parse(`${'{"a":'.repeat(300)}1${"}".repeat(300)}`)],
    ] as const) {
      expect(await made.call(tool, args), tool).toMatchObject({
        isError: true,
        text: RELAY_WORDS.noFile,
      });
    }
    expect(made.sent.length).toBe(before);
    // Without one, the same tool answers here, the value taken out.
    expect((await made.call("take_snapshot", {})).text).toBe(
      'uid=1_4 textbox value="[secret site.password]"',
    );
    // A picture written to a file is the picture an answer carries, of a page that shows no
    // value (ADR-0235): the form was sent, and the field is empty. A file uploaded is read.
    const field = made.elements.get("1_4");
    if (field !== undefined) {
      field.value = "";
    }
    expect((await made.call("take_screenshot", { filePath: "shot.png" })).isError).toBe(false);
    expect((await made.call("upload_file", { uid: "1_4", filePath: "a.png" })).isError).toBe(false);
    expect(made.sent.slice(before).filter((line) => line.includes("FilePath"))).toEqual([]);
    await made.end();
    expect(leaked(made, PLAIN)).toEqual([]);
  });

  it("hands neither side a line that it did not read, however long, and tells what waits for it", async () => {
    const made = stage({ lineLength: 1024 });
    const padding = "x".repeat(1024);
    // The product's, before any value went through and after alike: nothing is passed on that
    // the checks of a call were not made on.
    const asked = { jsonrpc: "2.0", id: 1, method: "tools/call" };
    expect(
      await made.ask({ ...asked, params: { name: "take_screenshot", arguments: { padding } } }),
    ).toEqual({ jsonrpc: "2.0", id: 1, error: { code: -32600, message: RELAY_WORDS.lineTooLong } });
    made.raw(JSON.stringify({ jsonrpc: "2.0", method: "notifications/x", params: { padding } }));
    made.raw(JSON.stringify({ jsonrpc: "2.0", id: "theirs-1", result: { padding } }));
    // The program's: an answer, one that the relay adds its tools to, and a call of its own.
    made.says(JSON.stringify({ jsonrpc: "2.0", id: "ours-1", result: { padding } }));
    made.says(JSON.stringify({ jsonrpc: "2.0", id: "theirs-2", method: "x", params: { padding } }));
    await made.call("take_snapshot", {});
    await made.end();
    expect([...made.sent, ...made.read].filter((line) => line.includes(padding))).toEqual([]);
    const told = made.sent.map((line): unknown => JSON.parse(line));
    for (const id of ["theirs-1", "theirs-2"]) {
      expect(told).toContainEqual({ jsonrpc: "2.0", id, error: expect.anything() });
    }
    expect(made.read).toContain(
      '{"jsonrpc":"2.0","id":"ours-1","error":{"code":-32603,"message":"The browser\'s answer could not be read."}}',
    );
  });

  it("hands the program no line of the product's that is no message, nor a list of calls, each of which is told", async () => {
    const made = stage();
    const call = { jsonrpc: "2.0", method: "tools/call", params: { name: "take_screenshot" } };
    for (const line of [
      "not json",
      "12",
      "[1,2,3]",
      `{"jsonrpc":"2.0","method":"x","params":${"[".repeat(5000)}`,
      JSON.stringify([
        { ...call, id: 11 },
        { jsonrpc: "2.0", method: "x" },
        { ...call, id: 12 },
      ]),
    ]) {
      made.raw(line);
    }
    made.raw(
      JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: "fill_secret" }),
    );
    made.raw(JSON.stringify({ jsonrpc: "2.0", id: 6, method: "tools/call" }));
    made.raw(JSON.stringify({ jsonrpc: "2.0", id: 7, method: 9 }));
    const listed = await made.ask({ jsonrpc: "2.0", id: 8, method: "tools/list", params: [] });
    expect((listed.result as { tools: unknown[] }).tools).toHaveLength(7);
    // A later page of the list is the program's own, and is given no tool.
    const next = await made.ask({
      jsonrpc: "2.0",
      id: 9,
      method: "tools/list",
      params: { cursor: "2" },
    });
    expect((next.result as { tools: unknown[] }).tools).toHaveLength(5);
    await made.end();
    expect(made.sent.map((line) => (JSON.parse(line) as { id: unknown }).id)).toEqual([
      5, 6, 7, 8, 9,
    ]);
    for (const id of [11, 12]) {
      expect(made.read).toContain(
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          error: { code: -32600, message: RELAY_WORDS.oneAtATime },
        }),
      );
    }
  });
});

describe("what takes a value out of an answer", () => {
  it("takes it out in every way it is written, the longest first, and leaves the rest", () => {
    const scrub = createScrubber();
    expect(scrub.holds()).toBe(false);
    expect(scrub.text(`nothing yet: ${VALUE}`)).toBe(`nothing yet: ${VALUE}`);
    scrub.add(VALUE, "a.name");
    scrub.add(VALUE, "a.name");
    expect(scrub.holds()).toBe(true);
    for (const written of writings(VALUE)) {
      expect(scrub.text(`before ${written} after`), written).toBe("before [secret a.name] after");
    }
    expect(scrub.text(`${VALUE}${VALUE}`)).toBe("[secret a.name][secret a.name]");
    expect(scrub.text("nothing of it")).toBe("nothing of it");
    expect(
      scrub.message({
        a: [VALUE, 1, null, true, { [VALUE]: VALUE }],
        image: { type: "image", data: VALUE },
        blob: { mimeType: "application/octet-stream", blob: VALUE, name: VALUE },
      }),
    ).toEqual({
      a: ["[secret a.name]", 1, null, true, { "[secret a.name]": "[secret a.name]" }],
      // Bytes are no text, and are left as they are.
      image: { type: "image", data: VALUE },
      blob: { mimeType: "application/octet-stream", blob: VALUE, name: "[secret a.name]" },
    });
    // A key that names the prototype is a key like any other, and stays one.
    const odd: unknown = JSON.parse(`{"__proto__":${JSON.stringify(VALUE)}}`);
    expect(JSON.stringify(scrub.message(odd))).toBe('{"__proto__":"[secret a.name]"}');
    // A value inside another is taken out whole.
    const longer = createScrubber();
    longer.add("abcdef", "short");
    longer.add("abcdefghij", "long");
    expect(longer.text("abcdefghij abcdef")).toBe("[secret long] [secret short]");
    expect(() => scrub.message(JSON.parse(`${"[".repeat(600)}${"]".repeat(600)}`))).toThrow(
      RangeError,
    );
  });

  it("looks for a value in an answer as it came, never in a mark another value left, and counts what the marks add", () => {
    // A value that is one of a mark's words is not looked for in the marks of the values before
    // it: each mark stands as it was written.
    const scrub = createScrubber();
    scrub.add("abcdefghij", "one");
    scrub.add("secret", "two");
    expect(scrub.text("abcdefghij and a secret")).toBe("[secret one] and a [secret two]");
    expect(scrub.message({ said: "secret abcdefghij" })).toEqual({
      said: "[secret two] [secret one]",
    });
    // What the marks add to a message is counted as the places are found: a message they would
    // make longer by more than the room it is given is not gone through.
    const short = createScrubber();
    short.add("abcdef", "n");
    const said = { text: "abcdef ".repeat(100), more: ["abcdef"] };
    expect(() => short.message(said, 403)).toThrow(RangeError);
    expect(short.message(said, 404)).toEqual({
      text: "[secret n] ".repeat(100),
      more: ["[secret n]"],
    });
    // A value longer than its mark makes room for one shorter.
    short.add("abcdefghijklmnopqrstuvwxyz", "long");
    expect(() =>
      short.message({ a: "abcdefghijklmnopqrstuvwxyz", b: "abcdef abcdef" }, 0),
    ).not.toThrow();
  });

  it("looks for a value by the forms the runner takes out of a transcript: inside a longer run of base64, a line at a time, and without the space around it", () => {
    const scrub = createScrubber();
    scrub.add(PLAIN, "in.base64");
    // Carried with a name before it, as a header carries a sign-in: its first byte falls at
    // each of the three places of a run of base64.
    for (const before of ["", "u", "us", "user:"]) {
      const carried = Buffer.from(`${before}${PLAIN}:after`, "utf8").toString("base64");
      const shown = scrub.text(`Authorization: Basic ${carried}`);
      expect(shown, before).toContain("[secret in.base64]");
      // What is left of the run reads back to nothing of the value's middle.
      const left = shown.replace("Authorization: Basic ", "").replace("[secret in.base64]", "");
      expect(Buffer.from(left, "base64").toString("utf8")).not.toContain(PLAIN.slice(3, -3));
    }
    // A key of several lines is found a line at a time, as a page shows it, its first and its
    // last line left, which say nothing of it.
    const lines = ["first", "second", "third"].map((word) => `${word}-line-of-a-key-0123456789`);
    const edge = "-".repeat(5);
    const key = [`${edge}BEGIN A KEY${edge}`, ...lines, `${edge}END A KEY${edge}`].join(
      String.fromCodePoint(10),
    );
    scrub.add(`  ${key}${String.fromCodePoint(10)}`, "a.key");
    const page = scrub.text(`<pre>${edge}BEGIN A KEY${edge} ${lines.join(" ")}</pre> ${key}`);
    for (const line of lines) {
      expect(page).not.toContain(line);
    }
    expect(page).toContain(`${edge}BEGIN A KEY${edge} [secret a.key]`);
    // A value kept with a space after it is found as a field shows it, without.
    scrub.add(`${VALUE}  `, "spaced");
    expect(scrub.text(`value="${VALUE}"`)).not.toContain(VALUE);
  });
});
