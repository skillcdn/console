import { describe, expect, it } from "vitest";
import {
  BRIDGE_EVENT_KINDS,
  isBridgePath,
  isBridgeToFrame,
  isBridgeToPage,
  isBridgeUrl,
  MAX_BRIDGE_PATH_LENGTH,
  MAX_BRIDGE_TITLE_LENGTH,
} from "./bridge.js";

const INIT = {
  v: 1,
  t: "init",
  plugin: { key: "leave", version: "1.2.3" },
  page: "mine",
  project: null,
  person: { id: "p", login: "alice", name: null, language: "ko", admin: false },
  workspace: {
    name: "Acme",
    language: "ko",
    languages: ["ko", "en"],
    timeZone: "Asia/Seoul",
    weekStart: "sunday",
    firstDay: 7,
  },
  roles: ["employee"],
  path: "",
  language: "ko",
  theme: { "--sc-color-text": "#111" },
};

describe("isBridgeToFrame", () => {
  it("accepts what the console's page sends", () => {
    expect(isBridgeToFrame(INIT)).toBe(true);
    expect(
      isBridgeToFrame({
        ...INIT,
        page: undefined,
        widget: "balance",
        project: { key: "web", name: "Web" },
      }),
    ).toBe(true);
    expect(isBridgeToFrame({ v: 1, t: "result", id: "1", ok: true, value: 3 })).toBe(true);
    expect(
      isBridgeToFrame({
        v: 1,
        t: "result",
        id: "1",
        ok: false,
        error: { code: "plugin.forbidden", message: "no" },
      }),
    ).toBe(true);
    expect(isBridgeToFrame({ v: 1, t: "event", kind: "records", data: {} })).toBe(true);
    expect(isBridgeToFrame({ v: 1, t: "theme", theme: { "--sc-color-bg": "#fff" } })).toBe(true);
    expect(isBridgeToFrame({ v: 1, t: "path", path: "/2026-11" })).toBe(true);
    // A widget's size (ADR-0059): at the start, and when the person changes it.
    expect(isBridgeToFrame({ ...INIT, page: undefined, widget: "balance", size: "small" })).toBe(
      true,
    );
    expect(isBridgeToFrame({ v: 1, t: "size", size: "wide" })).toBe(true);
    expect(isBridgeToFrame({ ...INIT, widget: "balance", size: "huge" })).toBe(false);
    expect(isBridgeToFrame({ v: 1, t: "size", size: "huge" })).toBe(false);
  });

  it("takes the workspace whole, the day its week begins on within the week", () => {
    const { workspace } = INIT;
    for (const wrong of [
      undefined,
      { ...workspace, language: undefined },
      { ...workspace, language: 7 },
      { ...workspace, language: "" },
      { ...workspace, name: 7 },
      { ...workspace, languages: "ko" },
      { ...workspace, languages: [7] },
      { ...workspace, firstDay: 0 },
      { ...workspace, firstDay: 8 },
      { ...workspace, firstDay: 1.5 },
      { ...workspace, firstDay: "7" },
      { ...workspace, weekStart: "friday" },
      { ...workspace, timeZone: "" },
      "sunday",
    ]) {
      expect(isBridgeToFrame({ ...INIT, workspace: wrong })).toBe(false);
    }
  });

  it("drops anything else unread", () => {
    expect(isBridgeToFrame(null)).toBe(false);
    expect(isBridgeToFrame("init")).toBe(false);
    expect(isBridgeToFrame({ t: "init" })).toBe(false);
    expect(isBridgeToFrame({ v: 2, t: "init" })).toBe(false);
    expect(isBridgeToFrame({ ...INIT, theme: { color: "red" } })).toBe(false);
    expect(isBridgeToFrame({ ...INIT, theme: { "--sc-x": "a".repeat(201) } })).toBe(false);
    expect(isBridgeToFrame({ ...INIT, roles: "employee" })).toBe(false);
    expect(isBridgeToFrame({ v: 1, t: "result", id: "", ok: true })).toBe(false);
    expect(isBridgeToFrame({ v: 1, t: "result", id: "1", ok: false, error: "no" })).toBe(false);
    expect(isBridgeToFrame({ v: 1, t: "event", kind: "anything", data: {} })).toBe(false);
    expect(isBridgeToFrame({ v: 1, t: "call", id: "1", method: "command", params: {} })).toBe(
      false,
    );
  });
});

/** An id a character longer than a message may name. */
const ID_TOO_LONG = "f".repeat(129);

describe("isBridgeToPage", () => {
  it("accepts what a frame may ask", () => {
    expect(isBridgeToPage({ v: 1, t: "ready" })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "unavailable" })).toBe(true);
    expect(
      isBridgeToPage({
        v: 1,
        t: "call",
        id: "1",
        method: "command",
        params: { name: "request", args: {} },
      }),
    ).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "navigate", path: "/projects/web" })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "resize", height: 320 })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "title", text: "Leave" })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "download", id: "f1" })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "subscribe", kinds: ["records", "plugin"] })).toBe(true);
  });

  it("refuses a method outside the bridge, a URL, and nonsense", () => {
    expect(isBridgeToPage({ v: 1, t: "call", id: "1", method: "fetch", params: {} })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "call", id: "1", method: "command", params: "x" })).toBe(
      false,
    );
    expect(isBridgeToPage({ v: 1, t: "navigate", path: "https://elsewhere.example/" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "navigate", path: "//elsewhere.example/" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "navigate", path: "relative" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "resize", height: -1 })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "resize", height: Number.NaN })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "title", text: "a\nb" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "subscribe", kinds: ["everything"] })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "init" })).toBe(false);
    expect(isBridgeToPage([])).toBe(false);
  });

  it.each([
    ["a call with no id", { t: "call", method: "query", params: {} }],
    ["a call whose id is no text", { t: "call", id: 1, method: "query", params: {} }],
    ["a call whose id is two lines", { t: "call", id: "1\n2", method: "query", params: {} }],
    ["a call whose id is too long", { t: "call", id: ID_TOO_LONG, method: "query", params: {} }],
    ["a call with no words of its own", { t: "call", id: "1", method: "query" }],
    ["a call of a method every object has", { t: "call", id: "1", method: "toString", params: {} }],
    ["a title too long", { t: "title", text: "a".repeat(MAX_BRIDGE_TITLE_LENGTH + 1) }],
    ["a title that is no text", { t: "title", text: { toString: "Leave" } }],
    ["a height that is no number", { t: "resize", height: "320" }],
    ["a height without an end", { t: "resize", height: Number.POSITIVE_INFINITY }],
    ["a download of nothing", { t: "download", id: "" }],
    ["a download by two lines", { t: "download", id: "f1\r\nf2" }],
    ["a download by a step out of the plugin's files", { t: "download", id: ".." }],
    ["a download by an id too long", { t: "download", id: ID_TOO_LONG }],
    ["a download by an address", { t: "download", url: "https://elsewhere.example/x" }],
    ["kinds that are no list", { t: "subscribe", kinds: "records" }],
    ["a kind that is no text", { t: "subscribe", kinds: [{ kind: "records" }] }],
    [
      "more kinds than there are",
      { t: "subscribe", kinds: [...BRIDGE_EVENT_KINDS, ...BRIDGE_EVENT_KINDS] },
    ],
  ])("drops %s", (_, message) => {
    expect(isBridgeToPage({ v: 1, ...message })).toBe(false);
  });

  it("takes an id and a title as long as they may be", () => {
    expect(isBridgeToPage({ v: 1, t: "download", id: ID_TOO_LONG.slice(1) })).toBe(true);
    expect(isBridgeToPage({ v: 1, t: "title", text: "a".repeat(MAX_BRIDGE_TITLE_LENGTH) })).toBe(
      true,
    );
    expect(isBridgeToPage({ v: 1, t: "subscribe", kinds: BRIDGE_EVENT_KINDS })).toBe(true);
  });

  it("drops a link a frame asks the page to open, as any message it does not know (ADR-0078)", () => {
    // A frame opens its links itself; the page opens none for it, a web or a mail address included.
    expect(isBridgeToPage({ v: 1, t: "open", url: "https://forms.example/leave" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "open", url: "mailto:hr@example.com" })).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "anything" })).toBe(false);
  });
});

describe("isBridgeUrl", () => {
  it("takes a web or a mail address, absolute and one line, and nothing that runs or is relative", () => {
    expect(isBridgeUrl("https://forms.example/leave?id=1#top")).toBe(true);
    expect(isBridgeUrl("http://intranet.example/")).toBe(true);
    expect(isBridgeUrl("mailto:hr@example.com?subject=Leave")).toBe(true);
    expect(isBridgeUrl("javascript:alert(1)")).toBe(false);
    expect(isBridgeUrl("data:text/html,hi")).toBe(false);
    expect(isBridgeUrl("blob:https://console.example/x")).toBe(false);
    expect(isBridgeUrl("file:///etc/passwd")).toBe(false);
    expect(isBridgeUrl("/projects/web")).toBe(false);
    expect(isBridgeUrl("forms.example/leave")).toBe(false);
    expect(isBridgeUrl("https://a b.example/")).toBe(false);
    expect(isBridgeUrl(`https://forms.example/${"a".repeat(2048)}`)).toBe(false);
    expect(isBridgeUrl("")).toBe(false);
    expect(isBridgeUrl(42)).toBe(false);
  });
});

describe("isBridgePath", () => {
  // Each of these a browser reads as an address of another site: it takes a backslash for a
  // slash, and leaves out a tab and the end of a line wherever they stand.
  it.each([
    "//elsewhere.example",
    "/\\elsewhere.example",
    "\\\\elsewhere.example",
    "/\t/elsewhere.example",
    "/\n/elsewhere.example",
    "/\r\\elsewhere.example",
  ])("takes no path that leads to another site: %j", (path) => {
    expect(new URL(path, "https://console.example").origin).toBe("https://elsewhere.example");
    expect(isBridgePath(path)).toBe(false);
    expect(isBridgeToPage({ v: 1, t: "navigate", path })).toBe(false);
  });

  it("takes a path of the console's and nothing else", () => {
    expect(isBridgePath("/")).toBe(true);
    expect(isBridgePath("/plugins/leave/mine/2026")).toBe(true);
    expect(isBridgePath("/a b")).toBe(false);
    expect(isBridgePath("javascript:alert(1)")).toBe(false);
    expect(isBridgePath(`/${"a".repeat(MAX_BRIDGE_PATH_LENGTH - 1)}`)).toBe(true);
    expect(isBridgePath(`/${"a".repeat(MAX_BRIDGE_PATH_LENGTH)}`)).toBe(false);
  });
});
