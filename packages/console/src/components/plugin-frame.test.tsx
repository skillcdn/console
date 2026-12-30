import { afterEach, describe, expect, it, vi } from "vitest";
import { AVATAR_SETS, type AvatarSet, avatarDataUrl, rollAvatar } from "../avatar.js";
import { ApiError, type ConsoleClient, type PluginClient } from "../client.js";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { type BridgeCall, type BridgeEventKind, MAX_THEME_VALUE_LENGTH } from "../plugin/bridge.js";
import { FEED_KEEP } from "../project-data.js";
import type { Navigation } from "../router.js";
import type { RestEvent, RestMe, RestPlugin } from "../schemas.js";
import { drawn, nothing } from "../testing/drawing.js";
import { neverPlugin } from "../testing/fakes.js";
import { anEvent } from "../testing/fixtures.js";
import {
  BridgeRefusal,
  commandsToTell,
  errorOf,
  messageOf,
  PluginFrame,
  performBridgeCall,
  readTheme,
} from "./plugin-frame.js";

const plugin = { key: "hello", version: "1.0.0", roles: [] } as unknown as RestPlugin;
const me = { person: null, workspace: { name: "Acme" } } as unknown as RestMe;
const client = {
  plugin: () => ({ frameUrl: () => "/api/v1/plugins/hello/frame" }),
} as unknown as ConsoleClient;
const navigation = { go: nothing } as unknown as Navigation;

const frameOf = (shown: { readonly page: string } | { readonly widget: string }) =>
  drawn(
    <PluginFrame
      plugin={plugin}
      me={me}
      language="en"
      client={client}
      navigation={navigation}
      title="Hello"
      {...shown}
    />,
  );

describe("PluginFrame", () => {
  it("keeps a page's frame from scrolling, so that a wheel over it moves the console's page", () => {
    expect(frameOf({ page: "greetings" })).toMatch(/<iframe[^>]* scrolling="no"/);
  });

  it("leaves a widget's frame as its document has it", () => {
    expect(frameOf({ widget: "latest" })).not.toContain("scrolling=");
  });
});

describe("the look a frame is told", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is each token whole, and one longer than the bridge carries is left to the frame's own", () => {
    // The value of a token cut in the middle was a broken one, and stood over the whole one that
    // the stylesheet of the frame has.
    const long = `url("data:image/svg+xml,${"a".repeat(MAX_THEME_VALUE_LENGTH)}")`;
    const tokens: Readonly<Record<string, string>> = {
      "--sc-color-text": " #111 ",
      "--sc-select-chevron": long,
      "--sc-radius-lg": "a".repeat(MAX_THEME_VALUE_LENGTH),
    };
    vi.stubGlobal("document", { documentElement: {} });
    vi.stubGlobal("getComputedStyle", () => ({
      getPropertyValue: (token: string) => tokens[token] ?? "",
    }));
    expect(readTheme()).toEqual({
      "--sc-color-text": "#111",
      "--sc-radius-lg": "a".repeat(MAX_THEME_VALUE_LENGTH),
    });
  });
});

describe("a call of a plugin's frame", () => {
  const PICTURE = { name: "p1", contentType: "image/png", bytes: new Uint8Array([1, 2, 3]) };

  /** The plugin's client, which writes down what it is asked. */
  const plugged = () => {
    const asked: unknown[] = [];
    const answer =
      (name: string, value: unknown) =>
      (...args: readonly unknown[]) => {
        asked.push([name, ...args]);
        return Promise.resolve(value);
      };
    const client = neverPlugin({
      command: answer("command", "ran"),
      query: answer("query", "answered"),
      records: answer("records", "a page"),
      record: answer("record", "a record"),
      recordVersions: answer("recordVersions", { items: ["v1", "v2"] }),
      readFile: answer("readFile", PICTURE),
      personPicture: answer("personPicture", PICTURE),
      upload: answer("upload", { handle: "h1", name: "a.csv" }),
    } as unknown as Partial<PluginClient>);
    return { client, asked };
  };
  const call = (method: string, params: unknown = {}) =>
    ({ v: 1, t: "call", id: "1", method, params }) as unknown as BridgeCall;

  it.each([
    [
      "command",
      { name: "request", args: { from: "2026-11-01" } },
      ["command", "request", { args: { from: "2026-11-01" }, project: "web" }],
      "ran",
    ],
    [
      "query",
      { name: "balance", args: { year: 2026 } },
      ["query", "balance", { year: 2026 }, { project: "web" }],
      "answered",
    ],
    [
      "records.list",
      {
        collection: "requests",
        where: { state: "open" },
        order: "-from",
        limit: 5,
        after: "c",
        q: "x",
      },
      [
        "records",
        "requests",
        { where: { state: "open" }, order: "-from", limit: 5, after: "c", q: "x" },
      ],
      "a page",
    ],
    [
      "records.get",
      { collection: "requests", id: "r1", version: 2 },
      ["record", "requests", "r1", 2],
      "a record",
    ],
    [
      "records.versions",
      { collection: "requests", id: "r1" },
      ["recordVersions", "requests", "r1"],
      ["v1", "v2"],
    ],
  ])(
    "performs %s at the plugin's own address, and answers what it said",
    async (method, params, sent, value) => {
      const { client, asked } = plugged();
      expect(await performBridgeCall(client, "web", call(method, params))).toEqual({ value });
      expect(asked).toEqual([sent]);
    },
  );

  it("runs what it runs on the page's project, whatever project the frame names", async () => {
    const named = { name: "request", args: {}, project: "another" };
    const { client, asked } = plugged();
    await performBridgeCall(client, "web", call("command", named));
    await performBridgeCall(client, "web", call("query", named));
    await performBridgeCall(client, undefined, call("command", named));
    await performBridgeCall(client, undefined, call("query", named));
    expect(asked).toEqual([
      ["command", "request", { args: {}, project: "web" }],
      ["query", "request", {}, { project: "web" }],
      ["command", "request", { args: {} }],
      ["query", "request", {}, {}],
    ]);
  });

  it("leaves out what is not of the kind it is to be", async () => {
    const { client, asked } = plugged();
    const list = { collection: "requests", where: "all", order: 1, limit: "5", after: {}, q: [] };
    await performBridgeCall(client, "web", call("records.list", list));
    await performBridgeCall(
      client,
      "web",
      call("records.get", { ...list, id: "r1", version: "2" }),
    );
    await performBridgeCall(client, "web", call("command", { name: "request", args: ["x"] }));
    expect(asked).toEqual([
      ["records", "requests", { where: {} }],
      ["record", "requests", "r1", undefined],
      ["command", "request", { args: {}, project: "web" }],
    ]);
  });

  it("hands a file over as its bytes, moved and not copied, and takes one as bytes alone", async () => {
    const { client, asked } = plugged();
    for (const [method, about] of [
      ["files.get", { name: "p1", type: "image/png" }],
      ["people.picture", { type: "image/png", kind: "person" }],
    ] as const) {
      const { value, transfer } = await performBridgeCall(
        client,
        "web",
        call(method, { id: "p1" }),
      );
      const { bytes, ...said } = value as { readonly bytes: ArrayBuffer };
      expect(said).toEqual(about);
      expect([...new Uint8Array(bytes)]).toEqual([1, 2, 3]);
      expect(transfer).toEqual([bytes]);
    }
    const put = { name: "a.csv", type: "text/csv", bytes: new Uint8Array([7]).buffer };
    expect(await performBridgeCall(client, "web", call("files.put", put))).toEqual({
      value: { handle: "h1" },
    });
    expect(asked).toEqual([
      ["readFile", "p1"],
      ["personPicture", "p1"],
      ["upload", { name: "a.csv", bytes: new Uint8Array([7]), contentType: "text/csv" }],
    ]);
  });

  it("draws an agent account's picture itself, from this console's own sets, as the page around the frame does", async () => {
    const avatarParts = rollAvatar("mira");
    const client = neverPlugin({ personPicture: () => Promise.resolve({ avatarParts }) });
    // A set of the deployment's own, under the version the parts name: another face.
    const [shipped] = AVATAR_SETS;
    const own = { ...shipped, grounds: ["#ff0000"] } as AvatarSet;
    for (const sets of [undefined, [own]]) {
      const { value, transfer } = await performBridgeCall(
        client,
        "web",
        call("people.picture", { id: "p1" }),
        sets,
      );
      const { bytes, ...said } = value as { readonly bytes: ArrayBuffer };
      expect(said).toEqual({ type: "image/png", kind: "agent" });
      expect(transfer).toEqual([bytes]);
      // The same picture as the address the console's own pages give an image.
      const address = `data:image/png;base64,${Buffer.from(bytes).toString("base64")}`;
      expect(address === avatarDataUrl(avatarParts, 128, sets)).toBe(true);
    }
    expect(avatarDataUrl(avatarParts, 128, [own])).not.toBe(avatarDataUrl(avatarParts, 128));
  });

  it.each([
    ["command", {}, "name is text"],
    ["command", { name: "" }, "name is text"],
    ["query", { name: { toString: "balance" } }, "name is text"],
    ["records.list", { where: {} }, "collection is text"],
    ["records.get", { id: "r1" }, "collection is text"],
    ["records.get", { collection: "requests" }, "id is text"],
    ["records.versions", { collection: "requests", id: 7 }, "id is text"],
    ["files.get", {}, "id is text"],
    ["people.picture", { id: null }, "id is text"],
    ["files.put", { type: "text/csv", bytes: new ArrayBuffer(1) }, "name is text"],
    ["files.put", { name: "a.csv", bytes: new ArrayBuffer(1) }, "type is text"],
    ["files.put", { name: "a.csv", type: "text/csv", bytes: "aGk=" }, "bytes is an ArrayBuffer"],
    ["command", "request", "name is text"],
  ])("refuses %s with %j, and asks the console nothing", async (method, params, message) => {
    const { client, asked } = plugged();
    await expect(performBridgeCall(client, "web", call(method, params))).rejects.toMatchObject({
      code: "plugin.invalid_args",
      message,
    });
    expect(asked).toEqual([]);
  });

  it.each([
    ["command", { name: ".." }],
    ["query", { name: "." }],
    ["records.list", { collection: ".." }],
    ["records.get", { collection: "..", id: "r1" }],
    ["records.versions", { collection: "requests", id: ".." }],
    ["files.get", { id: ".." }],
    ["people.picture", { id: ".." }],
  ])("refuses %s of %j, a step out of the plugin's own addresses", async (method, params) => {
    const { client, asked } = plugged();
    await expect(performBridgeCall(client, "web", call(method, params))).rejects.toMatchObject({
      code: "plugin.forbidden",
    });
    expect(asked).toEqual([]);
  });

  it.each(["purge", "enable", "setSecret", "toString", ""])(
    "refuses %j, which is no method of the bridge",
    async (method) => {
      const { client, asked } = plugged();
      const named = { name: "request", collection: "requests", id: "r1" };
      await expect(performBridgeCall(client, "web", call(method, named))).rejects.toMatchObject({
        code: "plugin.forbidden",
      });
      expect(asked).toEqual([]);
    },
  );
});

describe("what a failure of a call says to the frame", () => {
  it("is the console's refusal in the person's language, and a plugin's own in its own words", () => {
    const forbidden = new ApiError(403, "auth.forbidden", "Not allowed.");
    expect(errorOf(forbidden, KOREAN.messages)).toEqual({
      code: "auth.forbidden",
      message: KOREAN.messages.errors["auth.forbidden"],
    });
    // Of a character that does not show, which and where, as every form of the console says it.
    const hidden = new ApiError(400, "plugin.invalid_args", "reason holds a character", {
      codePoint: "U+200B",
      line: 1,
      at: 11,
      field: "reason",
    });
    for (const pack of [en, KOREAN.messages]) {
      expect(errorOf(hidden, pack)).toEqual({
        code: "plugin.invalid_args",
        message: pack.common.unseenCharacter("U+200B", 1, 11, undefined),
        data: { character: { codePoint: "U+200B", line: 1, at: 11, field: "reason" } },
      });
    }
    const own = new ApiError(400, "leave.no_balance", "No days are left.");
    expect(errorOf(own, KOREAN.messages)).toEqual({
      code: "leave.no_balance",
      message: "No days are left.",
    });
    expect(errorOf(new BridgeRefusal("plugin.invalid_args", "name is text"), en)).toEqual({
      code: "plugin.invalid_args",
      message: "name is text",
    });
  });

  it.each([
    ["an error nobody put in words", new TypeError("reading 'x' of https://console.example")],
    ["one whose code is no text", Object.assign(new Error("at line 7"), { code: 7 })],
    ["a word thrown", "at line 7"],
    ["nothing", undefined],
  ])("is no more than that it failed for %s", (_, failure) => {
    expect(errorOf(failure, en)).toEqual({ code: "plugin.failed", message: "the call failed" });
  });
});

describe("what a message on the page's window asks", () => {
  const own = {} as Window;
  const said = { v: 1, t: "navigate", path: "/projects/web" };

  it("is what the frame's own window sent, as the bridge spells it", () => {
    expect(messageOf({ source: own, data: said }, own)).toBe(said);
    expect(messageOf({ source: own, data: { ...said, path: "//elsewhere.example" } }, own)).toBe(
      undefined,
    );
  });

  it("is nothing where another window sent it, or the frame has none", () => {
    expect(messageOf({ source: {} as Window, data: said }, own)).toBeUndefined();
    expect(messageOf({ source: null, data: said }, own)).toBeUndefined();
    // A message with no sender is not the frame's because the frame has no window either.
    expect(messageOf({ source: null, data: said }, null)).toBeUndefined();
    expect(messageOf({ source: null, data: said }, undefined)).toBeUndefined();
  });
});

describe("what a frame is told of the project's feed", () => {
  const command = (id: number, over: Partial<RestEvent> = {}) =>
    anEvent({ id, kind: "plugin.command", plugin: "leave", data: { command: `c${id}` }, ...over });
  const told = (
    events: readonly RestEvent[],
    after: number,
    listens: readonly BridgeEventKind[] = ["command"],
  ) => commandsToTell(events, { plugin: "leave", after, listens: new Set(listens) });

  it("is each of its plugin's commands once, on a project with more events than the page keeps", () => {
    const heard: unknown[] = [];
    let after = 0;
    // The page holds as many events as before, and other ones.
    for (let last = 40; last <= FEED_KEEP + 200; last += 40) {
      const all = Array.from({ length: last }, (_, index) => command(index + 1));
      heard.push(...told(all.slice(-FEED_KEEP), after).map((message) => message.data));
      after = last;
    }
    expect(heard).toEqual(
      Array.from({ length: FEED_KEEP + 200 }, (_, index) => ({ command: `c${index + 1}` })),
    );
  });

  it("is said as each kind the frame listens for, and is nothing where it listens for none of them", () => {
    const kinds = (listens: readonly BridgeEventKind[]) =>
      told([command(1)], 0, listens).map((message) => message.kind);
    expect(kinds(["command"])).toEqual(["command"]);
    expect(kinds(["records", "command"])).toEqual(["command", "records"]);
    expect(kinds(["plugin"])).toEqual([]);
  });

  it("is nothing of another plugin's commands, or of what else happens on the project", () => {
    expect(
      told([command(1, { plugin: "crm" }), command(2, { kind: "task.moved" }), command(3)], 0),
    ).toEqual([{ v: 1, t: "event", kind: "command", data: { command: "c3" } }]);
  });
});
