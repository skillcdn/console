import { describe, expect, it } from "vitest";
import type { ConsoleClient } from "../client.js";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import type {
  RestPerson,
  RestPlugin,
  RestPluginDetail,
  RestPluginSetting,
  RestProject,
} from "../schemas.js";
import { count, drawnIn, nothing } from "../testing/drawing.js";
import {
  boardMarkOf,
  boardToMake,
  capabilityText,
  PluginSettingsList,
  PluginSettingsView,
  type SettingChanges,
  settingGiven,
  settingShown,
  settingsPatch,
  settingsSince,
} from "./plugin-settings.js";

// The plugins' settings page (docs/specs/plugins/roles-and-settings.md, "The settings pages") as an
// administrator reads it, rendered in Korean: the capabilities by name with what each opens, the
// roles with who holds them, a secret with when it was set, the purge offered once the plugin is
// disabled.

const BOB = "0199c4d8-0000-7000-8000-000000000002";
const CAROL = "0199c4d8-0000-7000-8000-000000000003";
const DAVE = "0199c4d8-0000-7000-8000-000000000004";
const WEB = "0199c4d8-0000-7000-8000-000000000011";

/** A setting as a plugin declares one, with nothing set. */
const field = (
  over: Pick<RestPluginSetting, "key" | "type" | "name"> & Partial<RestPluginSetting>,
): RestPluginSetting => ({
  description: null,
  required: false,
  default: null,
  min: null,
  max: null,
  options: null,
  of: null,
  group: null,
  expiresAt: null,
  source: null,
  hosts: null,
  use: null,
  keyed: null,
  keys: null,
  set: false,
  value: null,
  setAt: null,
  ...over,
});

const DETAIL: RestPluginDetail = {
  key: "leave",
  name: { en: "Leave", ko: "연차" },
  description: { en: "Leave requests and their approval." },
  agentNote: { en: "Requests leave with the command request." },
  version: "1.2.0",
  console: null,
  state: "enabled",
  problems: [],
  roles: ["employee", "approver"],
  declaredRoles: [
    {
      key: "employee",
      name: { en: "Employee", ko: "직원" },
      description: { en: "Requests leave.", ko: "연차를 신청합니다." },
      follows: null,
    },
    {
      key: "approver",
      name: { en: "Approver", ko: "승인자" },
      description: { en: "Approves leave.", ko: "연차를 승인합니다." },
      follows: null,
    },
  ],
  defaultRole: "employee",
  menu: null,
  pages: [],
  widgets: [],
  board: { key: "leave-board", name: "Leave" },
  boardNeeds: "required",
  capabilities: ["board:read", "board:decisions", "outbound:api.example.com"],
  optionalCapabilities: [],
  consent: ["board:read", "board:decisions", "outbound:api.example.com"],
  projects: "all",
  requires: {},
  dataVersion: 1,
  enabledAt: "2026-11-02T01:00:00.000Z",
  operations: [
    { name: "request", kind: "command", about: "Requests leave.", args: {}, roles: ["employee"] },
  ],
  skills: null,
  boardDefaults: {
    key: "leave-board",
    name: { en: "Leave" },
    description: { en: "" },
    color: null,
    glyph: null,
  },
  settingGroups: [],
  settings: [
    field({
      key: "apiToken",
      type: "secret",
      name: { en: "API token" },
      set: true,
      setAt: "2026-11-02T01:00:00.000Z",
    }),
    field({
      key: "botToken",
      type: "secret",
      name: { en: "Bot token" },
      set: true,
      setAt: "2026-11-02T02:00:00.000Z",
      expiresAt: "2026-11-02T14:00:00.000Z",
      source: "api.example.test",
      hosts: ["api.example.test"],
    }),
    field({
      key: "daysPerYear",
      type: "number",
      name: { en: "Days a year", ko: "연간 일수" },
      required: true,
      default: 15,
      min: 0,
      max: 60,
      set: true,
      value: 20,
    }),
    field({
      key: "hrContact",
      type: "person",
      name: { en: "HR contact" },
      set: true,
      value: BOB,
    }),
    field({
      key: "archive",
      type: "project",
      name: { en: "Archive project" },
      set: true,
      value: WEB,
    }),
  ],
  grants: [
    {
      id: "0199c4d8-0000-7000-8000-000000000031",
      role: "approver",
      person: { id: BOB, login: "bob", name: "Bob" },
      project: null,
      everyone: false,
      plugin: null,
      team: null,
      createdAt: "2026-11-02T01:00:00.000Z",
    },
    {
      id: "0199c4d8-0000-7000-8000-000000000032",
      role: "approver",
      person: null,
      project: null,
      everyone: false,
      team: null,
      plugin: "messenger",
      createdAt: "2026-11-02T01:00:00.000Z",
    },
  ],
  events: "/api/v1/plugins/leave/events",
  needsTimeZone: false,
  keeps: [],
  jobs: [],
  asks: [
    {
      plugin: "messenger",
      role: "carrier",
      why: { en: "To carry approvals out." },
      state: "ungranted",
    },
    { plugin: "crm", role: "reader", why: { en: "To read accounts." }, state: "unavailable" },
  ],
};

const PLUGINS = [
  { key: "messenger", name: { en: "Messenger" }, state: "enabled" },
  { key: "crm", name: { en: "CRM" }, state: "enabled" },
  { key: "leave", name: { en: "Leave" }, state: "enabled" },
  { key: "gate", name: { en: "Gate" }, state: "disabled" },
] as unknown as readonly RestPlugin[];

const PROJECTS = [
  { id: WEB, key: "web", name: "Web" },
  { id: "0199c4d8-0000-7000-8000-000000000012", key: "ops", name: "Ops" },
] as unknown as readonly RestProject[];

const PEOPLE = [
  { id: BOB, login: "bob", name: "Bob", status: "active" },
  { id: CAROL, login: "carol", name: null, status: "active" },
  { id: DAVE, login: "dave", name: "Dave", status: "deactivated" },
] as unknown as readonly RestPerson[];

const client = {
  plugin: () => ({ events: () => Promise.resolve({ items: [], more: false }) }),
} as unknown as ConsoleClient;

function render(detail: RestPluginDetail): string {
  return drawnIn(
    KOREAN,
    <PluginSettingsView
      plugins={PLUGINS}
      detail={detail}
      projects={PROJECTS}
      people={PEOPLE}
      language="ko"
      client={client}
      onChanged={() => Promise.resolve()}
      onPurged={nothing}
    />,
  );
}

describe("an agent account among the plugin's people", () => {
  const MIRA = "0199c4d8-0000-7000-8000-000000000005";
  const mira = { id: MIRA, login: "dana", handle: "mira", kind: "agent", status: "active" };
  const [first] = DETAIL.grants ?? [];
  if (first === undefined) {
    throw new Error("the fixture has no grant");
  }
  const seen = (name: string | null) =>
    drawnIn(
      KOREAN,
      <PluginSettingsView
        plugins={PLUGINS}
        detail={{
          ...DETAIL,
          settings: [
            field({ key: "hr", type: "person", name: { en: "HR" }, set: true, value: MIRA }),
          ],
          grants: [{ ...first, person: { id: MIRA, login: "dana", name, handle: "mira" } }],
        }}
        projects={PROJECTS}
        people={[...PEOPLE, { ...mira, name } as unknown as RestPerson]}
        language="ko"
        client={client}
        onChanged={() => Promise.resolve()}
        onPurged={nothing}
      />,
    );

  it("goes by its name and its handle, never by the login behind it", () => {
    const named = seen("Mira");
    expect(named).toMatch(/sc-picker-chosen[\s\S]*?Mira \(@mira\)/);
    expect(named).toContain('aria-label="회수: Mira"');
    expect(named).not.toContain("dana");
    const nameless = seen(null);
    expect(nameless).toContain('aria-label="회수: @mira"');
    expect(nameless).not.toContain("dana");
  });
});

describe("a plugin's settings page", () => {
  it("reads an enabled plugin at a glance: what it holds, who holds its roles, and the purge kept for later", () => {
    const html = render(DETAIL);
    // The head: the name in the person's language, the key and the version, the way to disable.
    expect(html).toContain('<h1 class="sc-page-title">연차</h1>');
    expect(html).toContain("<code>leave</code> 1.2.0");
    expect(html).toContain(">비활성화</button>");
    // The rows: the board project, every project, the capabilities by name with what each opens.
    expect(html).toContain('Leave <span class="sc-muted">leave-board</span>');
    expect(html).toContain("모든 프로젝트");
    expect(html).toContain("보드 읽기");
    expect(html).toContain("api.example.com으로 요청");
    expect(html).toContain("api.example.com에 https 요청을 보냅니다.");
    expect(html).toContain("<code>request</code>");
    expect(html).not.toContain("능력");
    // The settings: the number as it stands; the secret with when it was set and never its value.
    expect(html).toContain("연간 일수");
    expect(html).toContain('value="20"');
    expect(html).toContain("설정됨");
    expect(html).toContain('type="password"');
    // A secret sealed from an answer says from where, until when, and where alone it goes.
    expect(html).toMatch(/api\.example\.test에서 받아 저장됨 · [^<]*만료/);
    expect(html).toContain("api.example.test에만 보냅니다.");
    // A person and a project are searched for (ADR-0037) and stand in the field's place, held as ids.
    expect(html).toMatch(/sc-picker-chosen[\s\S]*?Bob \(bob\)/);
    expect(html).toMatch(/sc-picker-chosen[\s\S]*?Web \(web\)/);
    expect(html).not.toContain(`<option value="${BOB}"`);
    // The roles: the default one is every member's; a grant is a chip with the way to revoke it.
    expect(html).toContain("직원");
    expect(html).toContain("모든 멤버");
    expect(html).toContain(">기본</span>");
    expect(html).toContain('aria-label="회수: Bob"');
    // A plugin holds a role as itself (ADR-0072): a chip of its own; the enabled plugins are
    // offered a role they do not hold, never the plugin itself or one that is off.
    expect(html).toContain('aria-label="회수: 플러그인 messenger"');
    // Whom to grant is searched for, one field per role (ADR-0037).
    expect(count(html, 'placeholder="부여할 대상…"')).toBe(2);
    // What it asks of other plugins: granted now where the plugin is enabled, waited for where not.
    expect(html).toContain("다른 플러그인에 요청한 역할");
    expect(html).toContain("지금 부여");
    expect(html).toContain("crm이 비활성 상태입니다.");
    // The purge waits for the plugin to be disabled.
    expect(html).toContain("삭제하려면 먼저 비활성화하세요.");
    expect(html).not.toContain('placeholder="leave 입력"');
    // Nothing explains itself in a paragraph.
    expect(html).not.toContain("악의적");
  });

  describe("the form of its settings", () => {
    const html = render({
      ...DETAIL,
      settings: [
        field({ key: "notice", type: "text", name: { en: "Notice" } }),
        field({
          key: "workdays",
          type: "list",
          of: "enum",
          name: { en: "Workdays", ko: "근무일" },
          options: [
            { value: "mon", name: { en: "Mon", ko: "월" } },
            { value: "tue", name: { en: "Tue", ko: "화" } },
            { value: "sat", name: { en: "Sat", ko: "토" } },
          ],
          value: ["mon", "tue"],
          set: true,
          group: "calendar",
        }),
        field({
          key: "approvers",
          type: "list",
          of: "person",
          name: { en: "Approvers" },
          value: [BOB],
          set: true,
          group: "policy",
        }),
        field({
          key: "holidays",
          type: "list",
          of: "day",
          name: { en: "Holidays" },
          group: "calendar",
        }),
        field({
          key: "requestBy",
          type: "time",
          name: { en: "Request by" },
          value: "18:00",
          set: true,
          group: "policy",
        }),
      ],
      settingGroups: [
        {
          key: "policy",
          name: { en: "Policy", ko: "규정" },
          description: { en: "How leave is approved." },
        },
        { key: "calendar", name: { en: "Calendar", ko: "달력" }, description: null },
      ],
    });

    it("draws a control per kind of setting, and divides the form into the groups declared", () => {
      // The groups, in order, after the ungrouped setting; each with its name in the person's language.
      const notice = html.indexOf("Notice");
      const policy = html.indexOf('<h3 class="sc-settings-group-title sc-subtitle">규정</h3>');
      const calendar = html.indexOf('<h3 class="sc-settings-group-title sc-subtitle">달력</h3>');
      expect(notice).toBeGreaterThan(-1);
      expect(policy).toBeGreaterThan(notice);
      expect(calendar).toBeGreaterThan(policy);
      expect(html).toContain("How leave is approved.");
    });

    it("draws a list of choices as pills, the chosen ticked", () => {
      expect(count(html, 'class="sc-toggle-chip"')).toBe(3);
      expect(count(html, 'type="checkbox" checked=""')).toBe(2);
      expect(html).toContain("월");
      expect(html).not.toContain("mon, tue");
    });

    it("draws a list of people as chips, the rest searched for (ADR-0037)", () => {
      // A list of people: the chosen as a chip, the rest searched for (ADR-0037) from a field at
      // the end of the row, a chip itself.
      expect(html).toContain('class="sc-chip-label">Bob (bob)');
      expect(html).toMatch(/class="sc-picker sc-picker-add"><input[^>]*placeholder="추가…"/);
      expect(html).not.toContain(`<option value="${CAROL}">carol</option>`);
    });

    it("draws a day as a date and a time as a time, with whose time it is", () => {
      expect(html).toContain('type="date"');
      expect(html).toContain('type="time"');
      expect(html).toContain('value="18:00"');
      expect(html).toContain("워크스페이스 시간대 기준입니다.");
    });
  });

  describe("what its settings form saves", () => {
    const days = field({ key: "days", type: "number", name: { en: "Days" }, default: 15 });
    const notice = field({ key: "notice", type: "text", name: { en: "Notice" } });
    const holidays = field({ key: "holidays", type: "list", of: "day", name: { en: "Holidays" } });
    const workdays = field({
      key: "workdays",
      type: "list",
      of: "enum",
      name: { en: "Workdays" },
      options: ["mon", "tue", "sat"].map((value) => ({ value, name: { en: value } })),
      default: ["mon", "tue"],
    });
    const form = [days, notice, holidays, workdays];
    /** The settings with some of them saved under another value, as somebody else's save leaves them. */
    const saved = (values: Record<string, unknown>) =>
      form.map((one) => (one.key in values ? { ...one, value: values[one.key], set: true } : one));

    it("is what was changed on it, and no value that is the plugin's own", () => {
      expect(settingsPatch(form, {})).toEqual({});
      expect(settingShown(days, {})).toBe(15);
      const changes = settingGiven(settingGiven({}, days, 20), notice, "Ask first.");
      expect(settingsPatch(form, changes)).toEqual({ days: 20, notice: "Ask first." });
      // Put back as it was, it is no change.
      expect(settingsPatch(form, settingGiven(changes, days, 15))).toEqual({
        notice: "Ask first.",
      });
      // So it follows what somebody else saves after.
      const later = settingGiven(changes, days, 15);
      expect(settingShown({ ...days, value: 20, set: true }, later)).toBe(20);
      // Emptied, one that was saved is cleared, and shows empty while it is typed anew.
      const [held] = saved({ days: 20 });
      if (held === undefined) {
        throw new Error("the setting is one of the form");
      }
      const cleared = settingGiven({}, held, null);
      expect(settingShown(held, cleared)).toBeNull();
      expect(settingsPatch([held], cleared)).toEqual({ days: null });
    });

    it("undoes nothing somebody else saved while the form was open, a list's items among it", () => {
      let changes: SettingChanges = settingGiven({}, notice, "Ask first.");
      changes = settingGiven(changes, holidays, ["2027-01-01"]);
      changes = settingGiven(changes, workdays, ["mon"]);
      const stands = saved({ days: 20, holidays: ["2026-12-25"], workdays: ["mon", "tue", "sat"] });
      const shown = stands.map((one) => settingShown(one, changes));
      // What was left alone shows as it stands now, and a list holds what both did to it.
      expect(shown).toEqual([20, "Ask first.", ["2026-12-25", "2027-01-01"], ["mon", "sat"]]);
      expect(settingsPatch(stands, changes)).toEqual({
        notice: "Ask first.",
        holidays: ["2026-12-25", "2027-01-01"],
        workdays: ["mon", "sat"],
      });
      // The chosen of a list of choices are saved in the order they are offered in, whoever chose which.
      const none = { ...workdays, default: null };
      const chosen = settingGiven({}, none, ["mon"]);
      expect(settingShown({ ...none, value: ["sat"], set: true }, chosen)).toEqual(["mon", "sat"]);
      // A list changed again is changed from what it shows.
      const [, , days2] = stands;
      if (days2 === undefined) {
        throw new Error("the setting is one of the form");
      }
      const less = settingGiven(changes, days2, ["2027-01-01"]);
      expect(settingShown(days2, less)).toEqual(["2027-01-01"]);
      // The same made by somebody else meanwhile leaves nothing to save.
      expect(
        settingsPatch(saved({ notice: "Ask first." }), settingGiven({}, notice, "Ask first.")),
      ).toEqual({});
    });

    it("is nothing more once it was saved, but what was typed since", () => {
      const sent = settingGiven(settingGiven({}, days, 20), notice, "Ask");
      const since = settingGiven(sent, notice, "Ask first.");
      expect(settingsSince(sent, sent)).toEqual({});
      expect(settingsPatch(saved({ days: 20, notice: "Ask" }), settingsSince(since, sent))).toEqual(
        {
          notice: "Ask first.",
        },
      );
    });
  });

  it("offers a disabled plugin the form that enables it: what it requires on and locked, the optional off until chosen, and the purge", () => {
    const html = render({
      ...DETAIL,
      state: "disabled",
      enabledAt: null,
      capabilities: ["board:read", "people:read"],
      optionalCapabilities: ["jobs", "files"],
      consent: ["board:read", "files"],
      board: null,
    });
    expect(html).not.toContain(">비활성화</button>");
    // What it requires is on and not the administrator's; of the optional, what was consented
    // to before is on; and the button does not wait for a tick.
    expect(html).toContain(">필수<");
    expect(html).toContain(">선택<");
    // Two more ticks: the roles the plugin asks of other plugins (ADR-0072), off until ticked,
    // the one whose plugin is not enabled locked off.
    expect(count(html, 'type="checkbox"')).toBe(6);
    expect(html).toContain("다른 플러그인에 요청한 역할");
    expect(html).toContain("crm이 비활성 상태입니다.");
    expect(count(html, 'disabled="" checked=""')).toBe(2);
    expect(count(html, 'type="checkbox" checked=""')).toBe(1);
    expect(html).toContain(
      '<button type="submit" class="sc-button sc-button-primary">활성화</button>',
    );
    // A required board: a new project from the defaults, or an existing one; never none.
    expect(count(html, 'name="board"')).toBe(2);
    expect(html).toContain('value="leave-board"');
    // The purge, once the key is typed.
    expect(html).toContain('placeholder="leave 입력"');
    expect(html).not.toContain("삭제하려면 먼저 비활성화하세요.");
  });

  it("begins the project to make with the mark the plugin names, to keep or to change (ADR-0155)", () => {
    const disabled = { ...DETAIL, state: "disabled" as const, board: null };
    const defaults = {
      key: "leave-board",
      name: { en: "Leave" },
      description: { en: "" },
      glyph: null,
      color: null,
    };
    // A plugin that names none: the mark is what a project's is without one, the first letter
    // of its name on a colour from its key, and nothing of a mark is sent.
    const plain = render(disabled);
    expect(plain).toContain('value="leave-board"');
    expect(plain).toContain('<span class="sc-mark sc-mark-lg sc-category-');
    expect(plain).toContain(">아이콘</label>");
    expect(plain).toContain('<option value="" selected="">키에서 정해진 색</option>');
    expect(boardMarkOf(defaults)).toEqual({ glyph: null, color: "" });
    expect(
      boardToMake({ key: "leave-board", name: "Leave", description: "", glyph: null, color: "" }),
    ).toEqual({ key: "leave-board", name: "Leave", description: "" });
    // One that names its mark: the icon of the pack on the colour, both chosen in the fields.
    const named = { ...defaults, glyph: "leave", color: "green" as const };
    const marked = render({ ...disabled, boardDefaults: named });
    expect(marked).toContain('<span class="sc-mark sc-mark-lg sc-category-green"');
    expect(marked).toContain('<option value="green" selected="">');
    expect(marked).not.toContain('<option value="" selected="">키에서 정해진 색</option>');
    expect(boardMarkOf(named)).toEqual({ glyph: "leave", color: "green" });
    expect(
      boardToMake({ key: "leave-board", name: "Leave", description: "", ...boardMarkOf(named) }),
    ).toEqual({
      key: "leave-board",
      name: "Leave",
      description: "",
      glyph: "leave",
      color: "green",
    });
    // An icon this console's pack does not have, a plugin written for a later one say: none,
    // and the colour stands.
    expect(boardMarkOf({ ...defaults, glyph: "turnstile", color: "orange" })).toEqual({
      glyph: null,
      color: "orange",
    });
    expect(boardMarkOf(null)).toEqual({ glyph: null, color: "" });
    // Nothing of it where the project is chosen and not made: a plugin with a project already.
    const chosen = render({ ...disabled, board: DETAIL.board, boardDefaults: named });
    expect(chosen).not.toContain(">아이콘</label>");
  });

  it("shows a secret kept per key as its keys, each with how its value stands, and a key and a value to set one (ADR-0111)", () => {
    const keyed = (keys: NonNullable<RestPluginDetail["settings"][number]["keys"]>) =>
      render({
        ...DETAIL,
        settings: [
          {
            key: "teamToken",
            type: "secret",
            name: { en: "Bot token", ko: "봇 토큰" },
            description: null,
            required: false,
            default: null,
            min: null,
            max: null,
            options: null,
            of: null,
            group: null,
            set: keys.length > 0,
            value: null,
            setAt: null,
            expiresAt: null,
            source: null,
            hosts: ["slack.com"],
            use: null,
            keyed: { max: 50 },
            keys,
          },
        ],
      });
    const html = keyed([
      { key: "T0001", setAt: "2026-11-15T01:00:00.000Z", expiresAt: null, source: "slack.com" },
      { key: "T0002", setAt: "2026-11-15T02:00:00.000Z", expiresAt: null, source: "administrator" },
    ]);
    expect(html).toContain("키 50개 중 2개에 값이 있습니다.");
    expect(html).toContain('<code class="sc-project-key">T0001</code>');
    expect(html).toMatch(
      /T0001<\/code><p class="sc-settings-hint">[^<]*slack\.com에서 받아 저장됨/,
    );
    expect(html).toMatch(/T0002<\/code><p class="sc-settings-hint">[^<]*설정됨/);
    expect(html).toContain('aria-label="T0001의 값 지우기"');
    expect(html).toContain('placeholder="키"');
    expect(html).toContain("slack.com에만 보냅니다.");
    // One field for a value, never one holding it, and no row of a secret that keeps one value.
    expect(count(html, 'type="password"')).toBe(1);
    expect(html).not.toContain("설정 안 됨");
    expect(keyed([])).toContain("아직 값이 있는 키가 없습니다.");
  });

  it("says that a role which follows the reporting line is held by whoever someone reports to (ADR-0068)", () => {
    const html = render({
      ...DETAIL,
      declaredRoles: [
        ...DETAIL.declaredRoles,
        {
          key: "manager",
          name: { en: "Manager", ko: "매니저" },
          description: { en: "Approves their people's leave.", ko: "팀원의 연차를 승인합니다." },
          follows: "reports",
        },
      ],
    });
    expect(html).toContain('<span class="sc-badge sc-badge-accent">보고 라인</span>');
    expect(html).toContain("누군가의 매니저인 사람");
  });

  it("says what the plugin keeps for a while only, and for how long", () => {
    const html = render({ ...DETAIL, keeps: [{ collection: "deliveries", days: 90 }] });
    expect(html).toContain("deliveries: 90일이 지나면 삭제");
    expect(render(DETAIL)).not.toContain("보관 기간");
  });

  it("tells an administrator when the plugin reads a time of day and the workspace has no time zone", () => {
    const html = render({ ...DETAIL, needsTimeZone: true });
    expect(html).toContain(
      "워크스페이스에 시간대가 없어서, 시간대를 정하기 전까지 이 플러그인의 시각은 UTC 기준으로 실행됩니다.",
    );
    expect(html).toContain('href="/settings?workspace"');
    expect(render(DETAIL)).not.toContain("UTC 기준으로 실행됩니다");
  });

  it("marks what a new version requires, and keeps what an enabled plugin can go without a choice", () => {
    const waiting = render({
      ...DETAIL,
      state: "needs_consent",
      capabilities: ["board:read", "people:read"],
      consent: ["board:read"],
    });
    expect(count(waiting, ">새 권한<")).toBe(1);
    // It may still run by the version before, so it is disabled before it is purged, as an enabled one is.
    expect(waiting).toContain(">비활성화</button>");
    expect(waiting).toContain("삭제하려면 먼저 비활성화하세요.");
    expect(waiting).not.toContain('placeholder="leave 입력"');
    const enabled = render({
      ...DETAIL,
      capabilities: ["board:read"],
      optionalCapabilities: ["jobs", "files"],
      consent: ["board:read", "files"],
    });
    expect(count(enabled, 'type="checkbox"')).toBe(2);
    expect(count(enabled, 'type="checkbox" checked=""')).toBe(1);
  });

  it("says why a plugin cannot run, and that a plugin without roles is every member's", () => {
    const html = render({
      ...DETAIL,
      state: "failed",
      problems: ["the server did not start"],
      declaredRoles: [],
      defaultRole: null,
      grants: [],
    });
    expect(html).toContain("실행할 수 없는 이유");
    expect(html).toContain("the server did not start");
    expect(html).toContain("역할이 없어 모든 멤버가 쓸 수 있습니다.");
    expect(html).not.toContain(">활성화</button>");
    // One that was enabled is disabled all the same, so that it can be purged.
    expect(html).toContain(">비활성화</button>");
  });

  it("shows each job with how its last run went and when it runs next, and the one that keeps failing as a problem of a plugin that runs (ADR-0128)", () => {
    const problem = "the job match has failed since 2026-11-10T02:18:00Z";
    const html = render({
      ...DETAIL,
      problems: [problem],
      jobs: [
        {
          name: "match",
          every: "P1D",
          at: "02:18",
          lastRunAt: "2026-11-14T02:18:00.000Z",
          lastOutcome: "failed",
          nextAt: "2026-11-15T02:18:00.000Z",
          failedSince: "2026-11-10T02:18:00.000Z",
        },
        {
          name: "rotate",
          every: "PT1H",
          at: null,
          lastRunAt: "2026-11-14T13:00:00.000Z",
          lastOutcome: "ok",
          nextAt: "2026-11-14T14:00:00.000Z",
          failedSince: null,
        },
        {
          name: "sweep",
          every: "PT5M",
          at: null,
          lastRunAt: null,
          lastOutcome: null,
          nextAt: null,
          failedSince: null,
        },
      ],
    });
    // The plugin runs: what is wrong with it is a problem, not why it cannot run.
    expect(html).toContain(">문제<");
    expect(html).not.toContain("실행할 수 없는 이유");
    expect(html).toContain(problem);
    // A row of the overview, a line per job, the failing one marked.
    expect(html).toContain("<dt>예약 실행</dt>");
    expect(html).toMatch(/<code>match<\/code><span class="sc-badge[^"]*">실패 중<\/span>/);
    expect(html).toMatch(/> [^<]* 실패 · [^<]*부터 계속 실패 · 다음 실행 [^<]*<\/span>/);
    expect(html).toMatch(/<code>rotate<\/code><\/span><span[^>]*> [^<]* 실행됨 · 다음 실행 [^<]*</);
    expect(html).toMatch(/<code>sweep<\/code><\/span><span[^>]*> 아직 실행되지 않음</);
    expect(count(html, "실패 중")).toBe(1);
    // A plugin that declares none has no row of them.
    expect(render(DETAIL)).not.toContain("<dt>예약 실행</dt>");
  });

  it("marks in the list a plugin that runs with a problem, and leaves a failed one to its state", () => {
    const row = (plugin: Partial<RestPlugin>) =>
      drawnIn(
        KOREAN,
        <PluginSettingsList
          plugins={[{ ...DETAIL, ...plugin } as RestPlugin]}
          language="ko"
          href={(one) => `/settings/plugins/${one.key}`}
        />,
      );
    const badges = (html: string) => count(html, '<span class="sc-badge');
    const failing = row({ problems: ["the job match has failed since 2026-11-10T02:18:00Z"] });
    expect(badges(failing)).toBe(2);
    expect(failing).toContain(">문제<");
    expect(badges(row({ problems: [] }))).toBe(1);
    expect(badges(row({ state: "failed", problems: ["the server did not start"] }))).toBe(1);
    // To wait for consent is nothing wrong with it: how it stands says it, and no red mark.
    const waits = row({
      state: "needs_consent",
      problems: ["this version asks for more than was consented to (people:read)"],
      reasons: [{ why: "consent", capabilities: ["people:read"] }],
    });
    expect(badges(waits)).toBe(1);
    expect(waits).not.toContain(">문제<");
    expect(waits).toContain(">동의 필요<");
  });

  it("offers of a plugin whose package the console does not carry to turn it off, and nothing it could not do", () => {
    const gone = {
      ...DETAIL,
      state: "failed" as const,
      problems: ["its package is not in this image"],
      reasons: [{ why: "not_installed" }],
    };
    const page = render(gone);
    expect(page).toContain("플러그인 패키지가 이 콘솔에 없습니다.");
    expect(page).toContain(">비활성화<");
    expect(page).not.toContain(`/api/v1/plugins/${DETAIL.key}/export`);
    expect(page).not.toContain('aria-label="역할"');
    const unread = { ...gone, reasons: [{ why: "package" }] };
    expect(render(unread)).toContain(`/api/v1/plugins/${DETAIL.key}/export`);
    expect(render(unread)).toContain('aria-label="역할"');
    // A manifest that is not read says nothing of roles: not that there are none.
    expect(render({ ...unread, declaredRoles: [], grants: [] })).not.toContain('aria-label="역할"');
  });

  it("says in the list and on its page why a plugin does not run, in the reader's words, and what it said as it said it", () => {
    const failed = {
      ...DETAIL,
      state: "failed" as const,
      problems: ["for programs", "for programs too"],
      reasons: [
        { why: "console", range: ">=0.8 <0.9", version: "0.9.0" },
        { why: "load", said: "Error: <b>no such file</b>" },
      ],
    };
    const list = drawnIn(
      KOREAN,
      <PluginSettingsList
        plugins={[failed as RestPlugin]}
        language="ko"
        href={(one) => `/settings/plugins/${one.key}`}
      />,
    );
    for (const html of [list, render(failed)]) {
      expect(html).toContain(
        "콘솔 &gt;=0.8 &lt;0.9에 맞춘 버전인데, 이 콘솔은 0.9.0입니다. 이 콘솔의 버전에 맞는 새 버전이 필요합니다.",
      );
      expect(html).toContain("플러그인이 남긴 말: Error: &lt;b&gt;no such file&lt;/b&gt;");
      expect(html).not.toContain("for programs");
    }
    const waiting = render({
      ...DETAIL,
      state: "needs_consent",
      problems: ["for programs"],
      reasons: [{ why: "consent", capabilities: ["people:read"] }],
    });
    expect(waiting).toContain("실행할 수 없는 이유");
    expect(waiting).toContain("새 버전에 권한이 더 필요합니다.");
  });
});

describe("capabilityText", () => {
  it("names a capability of the catalogue, one with its parameter, and one it does not know by its key", () => {
    expect(capabilityText(en, "board:tasks")).toEqual({
      name: "Tasks",
      opens: "Creates tasks in its projects; changes, closes and comments on its own.",
    });
    expect(capabilityText(en, "outbound:api.example.com").name).toBe("Requests to api.example.com");
    expect(capabilityText(en, "plugins:crm").name).toBe("Plugin crm");
    expect(capabilityText(en, "weird:thing")).toEqual({ name: "weird:thing", opens: "" });
  });
});
