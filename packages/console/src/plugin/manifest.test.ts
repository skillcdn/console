import { describe, expect, it } from "vitest";
import { MAX_NOTICE_VALUE_LENGTH, MAX_PLUGIN_NOTICES } from "./limits.js";
import {
  capabilitiesAsked,
  legacyWidgetSize,
  localizedText,
  noticeTextWith,
  noticeValueOf,
  noticeValuesIn,
  parsePluginManifest,
  RESERVED_PLUGIN_KEYS,
  widgetSizesOf,
  withinConsent,
} from "./manifest.js";

const LEAVE = {
  key: "leave",
  name: { en: "Leave", ko: "연차" },
  description: { en: "Leave requests, approvals and balances." },
  agentNote: { en: "Records leave requests and raises their approval as decisions." },
  pluginApi: 1,
  server: "dist/server/index.js",
  web: "dist/web",
  skills: "skills",
  capabilities: [
    "people:read",
    "board:decisions",
    "events:console",
    "jobs",
    "outbound:api.example.com",
  ],
  roles: {
    employee: { name: { en: "Employee" }, description: { en: "Requests leave." } },
    approver: { name: { en: "Approver" }, description: { en: "Sees every request." } },
  },
  defaultRole: "employee",
  board: {
    needs: "required",
    defaults: {
      key: "people-ops",
      name: { en: "People" },
      description: { en: "Leave and the people's matters." },
    },
  },
  settings: [
    {
      key: "daysPerYear",
      type: "number",
      name: { en: "Days per year" },
      default: 15,
      min: 0,
      max: 365,
    },
    { key: "approver", type: "person", name: { en: "Approver" }, required: true },
    { key: "token", type: "secret", name: { en: "Token" } },
    {
      key: "kinds",
      type: "list",
      of: "enum",
      name: { en: "Kinds" },
      options: [{ value: "paid", name: { en: "Paid" } }],
    },
  ],
  menu: { group: "people", order: 10 },
  pages: [
    { key: "mine", name: { en: "My leave" }, level: "workspace", roles: ["employee"] },
    {
      key: "requests",
      name: { en: "Requests" },
      level: "workspace",
      roles: ["approver"],
      wide: true,
    },
  ],
  widgets: [
    {
      key: "balance",
      name: { en: "Leave left" },
      place: "home:top",
      size: "third",
      roles: ["employee"],
    },
  ],
  dataVersion: 1,
};

function problemsOf(changes: Record<string, unknown>): readonly string[] {
  const result = parsePluginManifest({ ...LEAVE, ...changes });
  return result.ok ? [] : result.problems;
}

describe("parsePluginManifest", () => {
  it("reads the example of the specification and fills what is left out", () => {
    const result = parsePluginManifest(LEAVE);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest.requires).toEqual({});
      expect(result.manifest.capabilities).toContain("outbound:api.example.com");
    }
  });

  it("fills the defaults of the smallest manifest", () => {
    const result = parsePluginManifest({
      key: "hi",
      name: { en: "Hi" },
      description: { en: "Says hi." },
      pluginApi: 1,
      server: "dist/server/index.js",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.manifest).toMatchObject({
        capabilities: [],
        roles: {},
        board: { needs: "none" },
        settings: [],
        pages: [],
        widgets: [],
        dataVersion: 1,
      });
    }
  });

  it("takes the consoles the plugin runs on as a semver range, and nothing else", () => {
    const result = parsePluginManifest({ ...LEAVE, console: ">=0.4.3 <0.6" });
    expect(result.ok && result.manifest.console).toBe(">=0.4.3 <0.6");
    expect(problemsOf({})).toEqual([]);
    expect(problemsOf({ console: ">=0.4.3 && <0.6" })[0]).toMatch(/^console: /);
    expect(problemsOf({ console: 7 })[0]).toMatch(/^console: /);
  });

  it("takes a role that follows the reporting line, and no other line (ADR-0068)", () => {
    const roles = (role: Record<string, unknown>) =>
      parsePluginManifest({
        ...LEAVE,
        roles: {
          ...LEAVE.roles,
          manager: { name: { en: "Manager" }, description: { en: "Approves." }, ...role },
        },
      });
    const followed = roles({ follows: "reports" });
    expect(followed.ok).toBe(true);
    expect(followed.ok && followed.manifest.roles.manager?.follows).toBe("reports");
    expect(roles({ follows: "owners" }).ok).toBe(false);
  });

  it("refuses a key that is malformed or reserved", () => {
    expect(problemsOf({ key: "Leave" })[0]).toMatch(/^key: /);
    expect(problemsOf({ key: "a" })[0]).toMatch(/^key: /);
    for (const reserved of ["plugins", "settings", "api", "frame"]) {
      expect(RESERVED_PLUGIN_KEYS).toContain(reserved);
      expect(problemsOf({ key: reserved })).toEqual(["key: is a word the console reserves"]);
    }
  });

  it("needs an English name within the bound", () => {
    expect(problemsOf({ name: { ko: "연차" } })).toEqual(["name: needs an English text under en"]);
    expect(problemsOf({ name: { en: "x".repeat(41) } })[0]).toMatch(/^name\.en: /);
    expect(problemsOf({ name: { en: `a${String.fromCodePoint(0x200b)}b` } })[0]).toBe(
      "name.en: holds a character that does not show, U+200B, at character 2",
    );
  });

  it("takes a time of day, a list of an enum with a default, and groups the settings into those declared", () => {
    const grouped = {
      settings: [
        {
          key: "requestBy",
          type: "time",
          name: { en: "Request by" },
          default: "18:00",
          group: "policy",
        },
        {
          key: "workdays",
          type: "list",
          of: "enum",
          name: { en: "Workdays" },
          options: [
            { value: "mon", name: { en: "Mon" } },
            { value: "tue", name: { en: "Tue" } },
          ],
          default: ["mon", "tue"],
        },
      ],
      settingGroups: [{ key: "policy", name: { en: "Policy" } }],
    };
    expect(problemsOf(grouped)).toEqual([]);
    expect(
      problemsOf({ ...grouped, settings: [{ ...grouped.settings[0], default: "25:00" }] }),
    ).toEqual(["settings.0: the default is not a time"]);
    expect(problemsOf({ ...grouped, settingGroups: [] })).toEqual([
      "settings.requestBy names the group policy, which settingGroups does not declare",
    ]);
    expect(
      problemsOf({
        ...grouped,
        settingGroups: [
          { key: "policy", name: { en: "Policy" } },
          { key: "policy", name: { en: "Again" } },
        ],
      }),
    ).toEqual(["settingGroups: policy is declared twice"]);
  });

  it("holds the parts to each other", () => {
    expect(problemsOf({ defaultRole: "owner" })).toEqual([
      "defaultRole owner is not a declared role",
    ]);
    expect(problemsOf({ capabilities: ["people:read", "people:read"] })).toEqual([
      "capabilities: people:read is declared twice",
    ]);
    expect(problemsOf({ capabilities: ["network"] })).toEqual([
      "capabilities: network is not one the console knows",
    ]);
    expect(problemsOf({ capabilities: ["outbound:localhost"] })).toEqual([
      "capabilities: outbound:localhost is not one the console knows",
    ]);
    expect(
      problemsOf({
        pages: [{ key: "mine", name: { en: "Mine" }, level: "workspace", roles: ["boss"] }],
      }),
    ).toEqual(["pages.mine names the role boss, which is not declared"]);
    expect(problemsOf({ web: undefined })).toEqual([
      "pages and widgets need web, the directory of the bundle",
    ]);
    expect(problemsOf({ migrations: "migrations" })).toEqual([
      "migrations need the capability storage:sql",
    ]);
    expect(problemsOf({ menu: undefined })).toEqual(["pages need menu, the tab they are under"]);
    expect(problemsOf({ menu: { group: "custom" } })[0]).toMatch(
      /^menu: a group the console does not know needs a name/,
    );
    expect(problemsOf({ board: { needs: "none", defaults: LEAVE.board.defaults } })[0]).toMatch(
      /^board: /,
    );
  });

  it("takes the mark of the project a plugin asks for: an icon by how a name is spelled, a colour of the vocabulary (ADR-0155)", () => {
    const marked = (mark: Record<string, unknown>): readonly string[] =>
      problemsOf({ board: { needs: "required", defaults: { ...LEAVE.board.defaults, ...mark } } });
    expect(marked({ glyph: "leave", color: "green" })).toEqual([]);
    expect(marked({ glyph: "arrow-right" })).toEqual([]);
    expect(marked({ color: "teal" })).toEqual([]);
    // The pack is the console's and grows: a name it may not have yet is a name all the same,
    // read as none by the console that lacks it.
    expect(marked({ glyph: "turnstile-2" })).toEqual([]);
    const parsed = parsePluginManifest({
      ...LEAVE,
      board: {
        needs: "required",
        defaults: { ...LEAVE.board.defaults, glyph: "leave", color: "green" },
      },
    });
    expect(parsed.ok && parsed.manifest.board.defaults).toMatchObject({
      glyph: "leave",
      color: "green",
    });
    // A colour is held as an icon is: a name the console may not know yet is a name.
    expect(marked({ color: "crimson" })).toEqual([]);
    // What is no name, what an agent could write on purpose, and a colour of its own.
    for (const glyph of [
      "",
      "Leave",
      "9lives",
      "a b",
      "../leave",
      "<svg>",
      "a".repeat(41),
      7,
      null,
    ]) {
      expect(marked({ glyph })[0], String(glyph)).toMatch(/^board\.defaults\.glyph: /);
    }
    for (const color of ["", "Red", "#00ff00", "var(--sc-color-accent)", "a".repeat(21), 3, null]) {
      expect(marked({ color })[0], String(color)).toMatch(/^board\.defaults\.color: /);
    }
    // Nothing else of a mark: a symbol or an image is the administrator's to give the project.
    expect(marked({ symbol: "L" })[0]).toMatch(/^board\.defaults: /);
  });

  it("takes what a plugin can go without beside what it requires, each once, and never its schema", () => {
    const of = (capabilities: readonly string[], optionalCapabilities: readonly string[]) =>
      parsePluginManifest({
        key: "hi",
        name: { en: "Hi" },
        description: { en: "Says hi." },
        pluginApi: 1,
        server: "dist/server/index.js",
        capabilities,
        optionalCapabilities,
      });
    const read = of(["jobs"], ["files", "outbound:api.example.com"]);
    expect(read.ok).toBe(true);
    expect(read.ok && read.manifest.optionalCapabilities).toEqual([
      "files",
      "outbound:api.example.com",
    ]);
    expect(read.ok && capabilitiesAsked(read.manifest)).toEqual([
      "jobs",
      "files",
      "outbound:api.example.com",
    ]);
    expect(of(["jobs"], []).ok).toBe(true);
    expect(of(["jobs"], ["nonsense"])).toMatchObject({ ok: false });
    expect(of(["jobs"], ["jobs"])).toMatchObject({ ok: false });
    expect(of([], ["storage:sql"])).toMatchObject({ ok: false });
    expect(
      of(
        Array.from({ length: 30 }, (_, at) => `plugins:a${at}`),
        Array.from({ length: 30 }, (_, at) => `plugins:b${at}`),
      ),
    ).toMatchObject({ ok: false });
  });

  it("gives a widget the sizes it comes in, and reads the one size of before as one of them", () => {
    const widget = (changes: Record<string, unknown>) =>
      problemsOf({ widgets: [{ key: "wid", name: { en: "W" }, place: "home:top", ...changes }] });
    expect(widget({ sizes: ["small", "medium"], defaultSize: "medium" })).toEqual([]);
    expect(widget({ size: "half" })).toEqual([]);
    expect(widget({})[0]).toMatch(/needs sizes/);
    expect(widget({ sizes: ["small", "small"] })[0]).toMatch(/names a size twice/);
    expect(widget({ sizes: ["small"], defaultSize: "wide" })[0]).toMatch(
      /defaultSize is not one of sizes/,
    );
    expect(widget({ sizes: ["huge"] })[0]).toMatch(/^widgets\.0\.sizes/);
    // A phone's grid is four cells across, and a widget has a size it can show there.
    expect(widget({ sizes: ["wide"] })[0]).toMatch(/four cells across/);
    expect(widget({ sizes: ["wide", "full"] })[0]).toMatch(/four cells across/);
    expect(widget({ sizes: ["medium", "wide"], defaultSize: "wide" })).toEqual([]);
    expect(widget({ sizes: ["large", "full"] })).toEqual([]);
    expect(widgetSizesOf({ size: "third" })).toEqual({ sizes: ["small"], defaultSize: "small" });
    expect(widgetSizesOf({ size: "full" })).toEqual({
      sizes: ["medium", "wide"],
      defaultSize: "wide",
    });
    expect(widgetSizesOf({ sizes: ["large", "full"] })).toEqual({
      sizes: ["large", "full"],
      defaultSize: "large",
    });
    expect(legacyWidgetSize("large")).toBe("half");
    expect(legacyWidgetSize("full")).toBe("full");
  });

  it("declares what the plugin has to say to a member, with where it is seen to (ADR-0337)", () => {
    const notice = { key: "link", name: { en: "Link" }, description: { en: "To be known." } };
    const said = (over: Record<string, unknown>) =>
      problemsOf({ notices: [{ ...notice, ...over }] });
    // One that names no way is only read, and says least: for everyone, to do, and told.
    expect(parsePluginManifest({ ...LEAVE, notices: [notice] })).toMatchObject({
      manifest: { notices: [{ to: "everyone", tone: "todo", tell: true }] },
    });
    expect(said({ page: "mine", command: "link", roles: ["employee"] })).toEqual([]);
    expect(said({ command: "link", glyph: "link" })).toEqual([]);
    expect(said({ glyph: "<svg>" })[0]).toMatch(/an icon's name/);
    // A picture is a file the plugin ships with its pages, read by its path in them.
    expect(said({ image: "pictures/link.svg" })).toEqual([]);
    for (const image of ["link.html", "../link.svg", "/link.svg", "https://example.com/link.svg"]) {
      expect(said({ image })[0], image).toMatch(/^notices\.0\.image: /);
    }
    expect(said({ page: "nothing" })[0]).toMatch(/no page of the workspace's/);
    expect(said({ page: "mine", roles: ["nobody"] })[0]).toMatch(/nobody/);
    expect(said({ action: { en: "Link" } })[0]).toMatch(/names no page/);
    expect(said({ to: "administrators", tone: "warning" })).toEqual([]);
    expect(said({ to: "administrators", roles: ["employee"] })[0]).toMatch(/names roles/);
    expect(said({ to: "somebody" })[0]).toMatch(/^notices\.0\.to: /);
    const many = Array.from({ length: MAX_PLUGIN_NOTICES + 1 }, (_, at) => ({
      ...notice,
      key: `notice-${at}`,
    }));
    expect(problemsOf({ notices: many.slice(1) })).toEqual([]);
    expect(problemsOf({ notices: many })[0]).toMatch(/^notices/);
    expect(problemsOf({ notices: [notice, notice] })[0]).toMatch(/link/);
  });

  it("shows a value on one line, whole characters of it and no more than a line takes", () => {
    expect(noticeValueOf("  The plan\r\n\tof\u2028 June\u200b ")).toBe("The plan of June");
    expect(noticeValueOf(" \n\u202e ")).toBe("…");
    const most = "x".repeat(MAX_NOTICE_VALUE_LENGTH);
    expect(noticeValueOf(most)).toBe(most);
    expect(noticeValueOf(`${most}y`)).toBe(`${most.slice(1)}…`);
    // Never half of a character that takes two, nor of one that is none.
    const faces = noticeValueOf("\u{1f600}".repeat(MAX_NOTICE_VALUE_LENGTH));
    expect(faces.isWellFormed()).toBe(true);
    expect(faces.length).toBeLessThanOrEqual(MAX_NOTICE_VALUE_LENGTH);
    expect(noticeValueOf("a\ud83d").isWellFormed()).toBe(true);
  });

  it("lets a value stand in a notice's description, and in no other of its words", () => {
    const notice = { key: "wait", name: { en: "Waiting" }, description: { en: "{count} wait." } };
    expect(problemsOf({ notices: [notice] })).toEqual([]);
    expect(problemsOf({ notices: [{ ...notice, name: { en: "{count} wait" } }] })[0]).toMatch(
      /notices\.wait has the value \{count\} outside its description/,
    );
    // What a plugin may give is what all the languages have room for, each value once.
    const five = "{a} {b} {c} {d} {e}";
    const said = (en: string, ko: string) =>
      problemsOf({ notices: [{ ...notice, description: { en, ko } }] });
    expect(said(five, five)).toEqual([]);
    expect(said(five, "{f}")[0]).toMatch(
      /notices\.wait has room for 6 values .* and 5 are the most/,
    );
    expect(noticeValuesIn("{count} of {count} at {place}, {Not} {}")).toEqual(["count", "place"]);
    expect(noticeTextWith("{count} at {place}", { count: 3 })).toBe("3 at {place}");
    // A value is text: what it holds is read as nothing of the sentence's.
    expect(noticeTextWith("{a} {b}", { a: "{b}", b: "$&" })).toBe("{b} $&");
  });

  it("keeps a page, a widget and a notice for while an optional capability is on", () => {
    const RADIO = "outbound:webrtc";
    const page = { key: "radio", name: { en: "Radio" }, level: "workspace", capability: RADIO };
    expect(problemsOf({ pages: [page], widgets: [], optionalCapabilities: [RADIO] })).toEqual([]);
    // One the plugin always holds says nothing, and one it does not ask would never be on.
    expect(problemsOf({ pages: [page], widgets: [] })[0]).toMatch(
      /pages\.radio names the capability outbound:webrtc/,
    );
    expect(withinConsent({}, [])).toBe(true);
    expect(withinConsent({ capability: RADIO }, [])).toBe(false);
    expect(withinConsent({ capability: RADIO }, [RADIO])).toBe(true);
  });

  it("refuses a page keyed as a route, and keys declared twice", () => {
    expect(
      problemsOf({ pages: [{ key: "frame", name: { en: "Frame" }, level: "workspace" }] })[0],
    ).toMatch(/^pages\.0\.key: /);
    expect(
      problemsOf({
        widgets: [
          { key: "aa", name: { en: "A" }, place: "home:top", size: "third" },
          { key: "aa", name: { en: "A" }, place: "home:bottom", size: "full" },
        ],
      }),
    ).toEqual(["widgets: aa is declared twice"]);
  });

  it("holds each setting to its type", () => {
    const setting = (changes: Record<string, unknown>) =>
      problemsOf({ settings: [{ key: "s", type: "text", name: { en: "S" }, ...changes }] })[0];
    expect(setting({ default: 3 })).toMatch(/the default is not a text/);
    expect(setting({ type: "boolean", min: 1 })).toMatch(/takes no min or max/);
    expect(setting({ type: "enum" })).toMatch(/an enum needs options/);
    expect(setting({ type: "list" })).toMatch(/a list needs of/);
    expect(setting({ type: "list", of: "list" })).toMatch(/^settings\.0\.of: /);
    expect(setting({ type: "person", default: "x" })).toMatch(/takes no default/);
    expect(setting({ type: "secret", default: "x" })).toMatch(/takes no default/);
    expect(setting({ hosts: ["api.example.com"] })).toMatch(
      /only a secret takes hosts, use or keyed/,
    );
    expect(setting({ keyed: { max: 5 } })).toMatch(/only a secret takes hosts, use or keyed/);
    expect(setting({ type: "secret", hosts: ["not a host"] })).toMatch(/is not a host/);
    expect(setting({ type: "secret", hosts: ["webrtc"] })).toMatch(/is not a host/);
    expect(setting({ type: "secret", use: "sign" })).toMatch(/^settings\.0\.use/);
    expect(setting({ type: "secret", hosts: ["*.example.com"], use: "verify" })).toBeUndefined();
    expect(setting({ type: "day", default: "2026-13-01" })).toMatch(/the default is not a day/);
    expect(setting({ type: "list", of: "number", default: [1, "2"] })).toMatch(
      /not a list of number/,
    );
    expect(setting({ type: "list", of: "number", default: [1, 2] })).toBeUndefined();
  });

  it("takes a secret that keeps a value per key, bounded, never required and never verifying (ADR-0111)", () => {
    const setting = (changes: Record<string, unknown>) =>
      problemsOf({ settings: [{ key: "s", type: "secret", name: { en: "S" }, ...changes }] })[0];
    expect(setting({ keyed: { max: 50 }, hosts: ["slack.com"] })).toBeUndefined();
    expect(setting({ keyed: { max: 1000 } })).toBeUndefined();
    expect(setting({ keyed: { max: 1001 } })).toMatch(/^settings\.0\.keyed\.max/);
    expect(setting({ keyed: { max: 0 } })).toMatch(/^settings\.0\.keyed\.max/);
    expect(setting({ keyed: { max: 2.5 } })).toMatch(/^settings\.0\.keyed\.max/);
    expect(setting({ keyed: {} })).toMatch(/^settings\.0\.keyed\.max/);
    expect(setting({ keyed: { max: 5, pattern: "x" } })).toMatch(/^settings\.0\.keyed/);
    expect(setting({ keyed: { max: 5 }, use: "verify" })).toMatch(/a keyed secret takes no use/);
    expect(setting({ keyed: { max: 5 }, required: true })).toMatch(
      /a keyed secret is not required/,
    );
  });

  it("holds what a plugin asks of other plugins to its shape, and never of itself (ADR-0072)", () => {
    expect(
      problemsOf({ grants: { messenger: { roles: ["carrier"], why: { en: "To carry." } } } }),
    ).toEqual([]);
    expect(
      problemsOf({ grants: { messenger: { roles: [], why: { en: "To carry." } } } })[0],
    ).toMatch(/^grants\.messenger\.roles/);
    expect(
      problemsOf({ grants: { [LEAVE.key]: { roles: ["approver"], why: { en: "Itself." } } } }),
    ).toEqual(["grants: a plugin asks nothing of itself"]);
  });

  it("refuses a plugin's capability on itself, required or optional, and takes one on another (ADR-0072)", () => {
    const itself = `capabilities: plugins:${LEAVE.key} is the plugin itself; a plugin calls no api of its own`;
    expect(problemsOf({ capabilities: [`plugins:${LEAVE.key}`] })).toEqual([itself]);
    expect(problemsOf({ optionalCapabilities: [`plugins:${LEAVE.key}`, "people:act"] })).toEqual([
      itself,
    ]);
    expect(problemsOf({ capabilities: ["plugins:hr", "people:act"] })).toEqual([]);
  });

  it("refuses what is not a manifest at all, and unknown fields", () => {
    expect(parsePluginManifest(null).ok).toBe(false);
    expect(parsePluginManifest("leave").ok).toBe(false);
    expect(problemsOf({ color: "red" })[0]).toMatch(/color/);
  });

  it("refuses a path that climbs out of the package", () => {
    expect(problemsOf({ server: "../other/index.js" })[0]).toMatch(/^server: /);
    expect(problemsOf({ server: "/etc/passwd" })[0]).toMatch(/^server: /);
    // A step back anywhere in it leads out as well as one at its head does, for every path.
    // A backslash is a separator on one system and a letter on another: a path has none.
    for (const path of [
      "dist/../../../proc/self",
      "web/..",
      "web/./x",
      "./web",
      "a/../b",
      "..\\other",
      "dist\\..\\..\\other",
      "C:\\other",
    ]) {
      for (const field of ["server", "web", "skills", "migrations"]) {
        expect(problemsOf({ [field]: path })[0], `${field}: ${path}`).toMatch(
          new RegExp(`^${field}: `),
        );
      }
      expect(problemsOf({ store: { icon: path } })[0], `store.icon: ${path}`).toMatch(/icon/);
    }
    expect(problemsOf({ web: "dist/web" })).toEqual([]);
  });
});

describe("localizedText", () => {
  it("answers the person's language, then English, then anything", () => {
    expect(localizedText({ en: "Leave", ko: "연차" }, "ko")).toBe("연차");
    expect(localizedText({ en: "Leave", ko: "연차" }, "ko-KR")).toBe("연차");
    expect(localizedText({ en: "Leave", ko: "연차" }, "fr")).toBe("Leave");
    expect(localizedText({ de: "Urlaub" }, "fr")).toBe("Urlaub");
    expect(localizedText({}, "en")).toBe("");
  });
});
