import { describe, expect, it } from "vitest";
import { describeEvent } from "./feed-words.js";
import { KOREAN } from "./i18n/index.js";
import type { RestEvent } from "./schemas.js";
import { ALICE, agentAccount, anEvent } from "./testing/fixtures.js";
import { AGENT_STATE_REASONS, EVENT_KINDS, type EventKind } from "./vocabulary.js";

type Data = RestEvent["data"];
const says = (event: Partial<RestEvent>) => describeEvent(anEvent(event));
const saysInKorean = (event: Partial<RestEvent>) => describeEvent(anEvent(event), KOREAN.messages);

const ship: Data = { number: 7, title: "Ship" };
const app: Data = { key: "web", name: "The web app" };
const old: Data = { key: "old", name: "Old work" };
const plan: Data = { path: "plan", title: "The plan" };
const bob: Data = { login: "bob" };
const which: Data = { question: "Which one?" };
const reviewer: Data = { role: "reviewer" };

/** Every kind of event with what is told of it and its sentence, and the Korean one where its words are chosen by more than the kind. */
const SENTENCES: [EventKind, Data, string, string?][] = [
  ["person.joined", {}, "joined the board"],
  ["person.role_changed", { ...bob, role: "admin" }, "made bob an administrator"],
  ["person.role_changed", { ...bob, role: "member" }, "made bob a member"],
  ["person.listed", bob, "added bob"],
  ["person.unlisted", bob, "took bob off the list"],
  ["person.deactivated", bob, "deactivated bob"],
  ["person.reactivated", bob, "reactivated bob"],
  // An erasure that waits says who and the day (ADR-0406).
  [
    "person.erasure_asked",
    { ...bob, until: "2031-07-03T12:00:00.000Z" },
    "scheduled the erasure of bob for Jul 3, 2031",
    "bob을 2031년 7월 3일에 삭제하기로 했습니다",
  ],
  ["person.erasure_asked", bob, "scheduled the erasure of bob", "bob을 삭제하기로 했습니다"],
  ["person.erasure_called_off", bob, "canceled the erasure of bob", "bob 삭제를 취소했습니다"],
  // Of the erased, the feed holds their id alone (ADR-0352).
  [
    "person.erased",
    { personId: "0199c4d8-0000-7000-8000-000000000009" },
    "erased a member",
    "구성원 한 명을 삭제했습니다",
  ],
  ["person.manager_changed", { ...bob, manager: "alice" }, "set bob's manager to alice"],
  ["person.manager_changed", { ...bob, manager: null }, "cleared bob's manager"],
  ["person.email_changed", { ...bob, set: true }, "changed bob's work email"],
  ["person.email_changed", { ...bob, set: false }, "cleared bob's work email"],
  // A member's title is not a task's: the Korean pack words the two apart.
  [
    "person.updated",
    { ...bob, fields: ["title"] },
    "changed the title of bob",
    "bob의 직함을 바꿨습니다",
  ],
  // An account at a messenger said to be the member's, or theirs no longer (ADR-0164).
  [
    "person.updated",
    { ...bob, messenger: "chat", account: "U1", set: true },
    "said that the account U1 at chat is bob's",
    "chat 계정 U1을 bob의 계정으로 연결했습니다",
  ],
  [
    "person.updated",
    { ...bob, messenger: "chat", account: "U1", set: false },
    "said that the account U1 at chat is bob's no longer",
  ],
  [
    "agent.state_changed",
    { login: "acme-mira", handle: "mira", state: "running" },
    "found @mira running",
  ],
  [
    "agent.sign_in_ending",
    { login: "acme-mira", handle: "mira", detail: "product" },
    "says the sign-in of @mira to its product ends soon",
  ],
  [
    "agent.move_changed",
    { login: "acme-mira", handle: "mira", detail: "asked", name: "cloud" },
    "asked @mira to move to its product's cloud",
  ],
  ["team.created", { team: "Design" }, "made the team Design"],
  ["team.renamed", { name: "Design", team: "Brand" }, "renamed the team Design to Brand"],
  ["team.removed", { team: "Design" }, "deleted the team Design"],
  ["team.member_added", { ...bob, team: "Design" }, "put bob in the team Design"],
  ["team.member_removed", { ...bob, team: "Design" }, "took bob out of the team Design"],
  [
    "workspace.updated",
    { fields: ["timeZone", "language"] },
    "changed the time zone, the default language of the workspace",
  ],
  [
    "workspace.directory_changed",
    { directory: "connected" },
    "connected the Google Workspace directory",
  ],
  [
    "workspace.directory_changed",
    { directory: "unconnected" },
    "disconnected the Google Workspace directory",
  ],
  [
    "workspace.directory_changed",
    { directory: "read", host: "gh" },
    "read the organization at GitHub again",
  ],
  [
    "workspace.directory_changed",
    { directory: "failing" },
    "has not read the Google Workspace directory for hours",
  ],
  [
    "workspace.directory_changed",
    { directory: "failing", detail: "revoked", host: "gh" },
    "lost the grant to read the organization at GitHub, which is to be connected again",
  ],
  [
    "workspace.bound_near",
    { bound: "people" },
    "found that the workspace holds nearly as many people as it may",
  ],
  [
    "workspace.bound_near",
    { bound: "storedBytes" },
    "found that the workspace holds nearly as many bytes of files as it may",
  ],
  // A bound a later console names is said by its name, whatever the name.
  [
    "workspace.bound_near",
    { bound: "seats" },
    "found that the workspace holds nearly as many seats as it may",
  ],
  [
    "workspace.bound_near",
    { bound: "constructor" },
    "found that the workspace holds nearly as many constructor as it may",
  ],
  ["workspace.notes_waiting", {}, "found notes waiting for whoever keeps the skills"],
  // What the console told somebody is said whole, as every other place says it (ADR-0404).
  [
    "workspace.notified",
    {
      standing: {
        key: "account",
        item: "one",
        state: "stands",
        what: "unheard",
        tone: "warning",
        place: "machine",
        since: "2026-11-24T02:58:00.000Z",
      },
      login: "acme-mira",
      handle: "mira",
    },
    "@mira is not heard from. See whether its machine is on and its runner runs there. Since 2026-11-24T02:58Z.",
    "@mira가 응답하지 않습니다. 머신이 켜져 있고 러너가 실행 중인지 확인하세요. 2026-11-24T02:58Z부터.",
  ],
  // One of a console newer than the page, which has no words for it.
  [
    "workspace.notified",
    { standing: { key: "weather", item: "", state: "stands", what: "rain", tone: "info" } },
    "did something this page has no words for yet: workspace.notified",
  ],
  ["category.created", { name: "Design" }, "made the category Design"],
  [
    "category.updated",
    { name: "Design", fields: ["color"] },
    "changed the colour of the category Design",
  ],
  ["category.removed", { name: "Design" }, "removed the category Design"],
  ["project.created", app, "made the project The web app"],
  [
    "project.updated",
    { ...app, fields: ["name", "skillsAddress"] },
    "changed the name, the skills address of the project The web app",
  ],
  // A project archived and restored (ADR-0193) is told as that, and as a field changed only
  // where the event does not say which.
  [
    "project.updated",
    { ...old, fields: ["archived"], archived: true },
    "archived the project Old work",
    "프로젝트 Old work를 보관했습니다",
  ],
  [
    "project.updated",
    { ...old, fields: ["archived"], archived: false },
    "restored the project Old work",
    "프로젝트 Old work를 복원했습니다",
  ],
  [
    "project.updated",
    { ...old, fields: ["archived"] },
    "changed whether it is archived of the project Old work",
  ],
  [
    "project.member_added",
    { ...app, ...bob, role: "owner" },
    "added bob to The web app as an owner",
  ],
  [
    "project.member_changed",
    { ...app, ...bob, role: "member" },
    "made bob a member of The web app",
  ],
  ["project.member_removed", { ...app, ...bob }, "removed bob from The web app"],
  ["goal.created", { title: "Ship v1" }, "set the goal Ship v1"],
  [
    "goal.updated",
    { title: "Ship v1", fields: ["dueOn"] },
    "changed the due date of the goal Ship v1",
  ],
  ["task.created", ship, "wrote #7 Ship"],
  [
    "task.updated",
    { number: 7, fields: ["title", "workers"] },
    "changed the title, the workers of #7",
  ],
  [
    "task.moved",
    { ...ship, from: "ready", to: "in_progress" },
    "moved #7 Ship from Ready to In progress",
    "#7 Ship을 준비됨에서 진행 중으로 옮겼습니다",
  ],
  ["task.commented", { ...ship, excerpt: "Which screen?" }, "commented on #7 Ship: Which screen?"],
  ["task.archived", ship, "put #7 Ship away"],
  ["task.restored", ship, "brought #7 Ship back"],
  ["decision.raised", which, "asked: Which one?"],
  ["decision.answered", { ...which, option: "The second" }, 'answered "Which one?": The second'],
  // One an agent account was given elsewhere and wrote down says whose it was (ADR-0374).
  [
    "decision.answered",
    { ...which, option: "The second", personId: "p", login: "bob" },
    'wrote down bob\'s answer to "Which one?": The second',
    '"Which one?"에 대한 bob의 답을 적었습니다: The second',
  ],
  // A decision passed on (ADR-0096) names the question and everyone it is for now.
  [
    "decision.addressed",
    { ...which, deciders: ["bob", "carol"] },
    'passed the decision "Which one?" to bob, carol',
  ],
  [
    "decision.updated",
    { ...which, fields: ["outcome"] },
    'wrote what followed of the decision "Which one?"',
  ],
  // What an agent did; the agent itself is the line's own.
  ["run.started", { ...ship, agent: "Claude Code" }, "started on #7 Ship"],
  ["run.reported", { ...ship, excerpt: "Found it" }, "reported on #7 Ship: Found it"],
  ["run.handed_in", { ...ship, label: "the fix" }, "handed in the fix on #7 Ship"],
  ["run.taken_over", { ...ship, agent: "Codex" }, "took over #7 Ship from Codex"],
  ["run.ended", { ...ship, status: "finished" }, "finished #7 Ship"],
  ["run.ended", { ...ship, status: "failed" }, "failed on #7 Ship"],
  ["run.ended", { ...ship, status: "abandoned" }, "gave up on #7 Ship"],
  [
    "run.ended",
    { ...ship, status: "abandoned", reason: "unheard", agent: "Codex" },
    "ended the run of Codex on #7 Ship, not heard from for too long",
  ],
  ["document.written", { ...plan, version: 2 }, "wrote the page The plan, version 2"],
  // A page whose title is not told is named by its path.
  ["document.archived", { path: "plan" }, "archived the page plan"],
  ["document.restored", plan, "restored the page The plan"],
  [
    "document.file_attached",
    { ...plan, label: "the report" },
    "attached the report to the page The plan",
  ],
  ["plugin.enabled", {}, "enabled the plugin leave"],
  ["plugin.disabled", {}, "disabled the plugin leave"],
  [
    "plugin.configured",
    { capabilities: ["tasks:read"] },
    "changed the capabilities of the plugin leave",
  ],
  [
    "plugin.configured",
    { fields: ["secret"], under: "eu", source: "administrator" },
    "changed secret (eu) of the plugin leave",
  ],
  [
    "plugin.configured",
    { fields: ["secret"], source: "issuer.example" },
    "stored secret of the plugin leave, received from issuer.example",
  ],
  [
    "plugin.granted",
    { ...reviewer, everyone: true },
    "gave everyone the role reviewer in the plugin leave",
  ],
  [
    "plugin.granted",
    { ...reviewer, grantee: "payroll" },
    "gave the plugin payroll the role reviewer in the plugin leave",
  ],
  [
    "plugin.granted",
    { ...reviewer, ...app },
    "gave the members of The web app the role reviewer in the plugin leave",
    "The web app의 구성원에게 플러그인 leave의 reviewer 역할을 부여했습니다",
  ],
  [
    "plugin.revoked",
    { ...reviewer, team: "Design" },
    "took the role reviewer from the team Design in the plugin leave",
  ],
  [
    "plugin.revoked",
    { ...reviewer, ...bob },
    "took the role reviewer from bob in the plugin leave",
  ],
  ["plugin.upgraded", { version: 3 }, "brought the plugin leave to 3"],
  [
    "plugin.command",
    { command: "approve", outcome: "refused" },
    "ran approve of the plugin leave: refused",
  ],
  [
    "plugin.notified",
    { notice: { key: "link", name: { en: "Link your account", ko: "계정 연결하기" } }, members: 2 },
    "told members of a notice of the plugin leave: Link your account",
    "플러그인 leave의 알림을 구성원에게 알렸습니다: 계정 연결하기",
  ],
  ["plugin.failed", { problem: "no manifest" }, "the plugin leave failed: no manifest"],
  [
    "plugin.failed",
    {
      problem: "for programs",
      reasons: [
        { why: "console", range: "^0.8.0", version: "0.9.0" },
        { why: "load", said: "Error: no" },
      ],
    },
    "the plugin leave failed: This version is for consoles ^0.8.0, and this one is 0.9.0. It needs a new version made for this console. It could not start. If this goes on, tell whoever makes the plugin. The plugin said: Error: no",
    "플러그인 leave가 실패했습니다: 콘솔 ^0.8.0에 맞춘 버전인데, 이 콘솔은 0.9.0입니다. 이 콘솔의 버전에 맞는 새 버전이 필요합니다. 시작하지 못했습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요. 플러그인이 남긴 말: Error: no",
  ],
  [
    "plugin.failed",
    { problem: "for programs", ended: { why: "memory", memoryMb: 512 } },
    "the plugin leave was ended: it held more than the 512 MB of memory it may. If this goes on, tell whoever makes the plugin",
    "플러그인 leave가 종료되었습니다: 쓸 수 있는 메모리 512MB를 넘겼습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요",
  ],
  [
    "plugin.failed",
    {
      problem: "for programs",
      ended: { why: "time", seconds: 300 },
      during: { kind: "job", name: "match" },
    },
    "the plugin leave was ended in its job match: a call ran past its 5 minutes. If this goes on, tell whoever makes the plugin",
    "플러그인 leave가 예약 실행 match 중에 종료되었습니다: 실행 제한 시간 5분을 넘겼습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요",
  ],
  [
    "plugin.failed",
    {
      problem: "for programs",
      ended: { why: "itself" },
      during: { kind: "hook", name: "console:task.moved" },
    },
    "the plugin leave was ended, and an event (console:task.moved) was skipped: it crashed or stopped by itself. If this goes on, tell whoever makes the plugin",
    "플러그인 leave가 종료되었습니다. 처리하던 이벤트(console:task.moved)는 건너뛰었습니다: 오류가 났거나 스스로 멈췄습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요",
  ],
  // For a reason of a console newer than the page, the console's own words.
  [
    "plugin.failed",
    { problem: "the plugin was ended: it slept", ended: { why: "sleep" } },
    "the plugin leave failed: the plugin was ended: it slept",
  ],
  ["plugin.recovered", {}, "the plugin leave works again", "플러그인 leave가 다시 작동합니다"],
  ["plugin.purged", {}, "purged the plugin leave: everything it kept is gone"],
];

describe("what an event of the feed says", () => {
  it.each(SENTENCES)("says of %s %j: %s", (kind, data, english, korean) => {
    const event = { kind, data, plugin: kind.startsWith("plugin.") ? "leave" : null };
    expect(says(event)).toBe(english);
    // In the other language too, in its own words whatever is told.
    expect(saysInKorean(event)).toMatch(/[가-힣]/);
    expect(saysInKorean(event)).not.toMatch(/undefined|\[object/);
    if (korean !== undefined) {
      expect(saysInKorean(event)).toBe(korean);
    }
  });

  it("has a sentence above for every kind of event", () => {
    expect([...new Set(SENTENCES.map(([kind]) => kind))].sort()).toEqual([...EVENT_KINDS].sort());
  });

  it("says a member who was erased in the reader's words, wherever an old event named them (ADR-0352)", () => {
    const gone: Data = { login: "removed member" };
    expect(says({ kind: "person.deactivated", data: gone })).toBe("deactivated a removed member");
    expect(saysInKorean({ kind: "person.deactivated", data: gone })).toBe(
      "삭제된 구성원을 비활성화했습니다",
    );
    expect(
      says({ kind: "person.manager_changed", data: { ...bob, manager: "removed member" } }),
    ).toBe("set bob's manager to a removed member");
    expect(
      says({
        kind: "decision.addressed",
        data: { ...which, deciders: ["removed member", "alice"] },
      }),
    ).toContain("a removed member, alice");
    for (const kind of EVENT_KINDS) {
      expect(saysInKorean({ kind, data: gone })).not.toContain("removed member");
    }
  });

  it("says through which plugin an event of the board came, and of a plugin's own no such word (ADR-0052)", () => {
    const caused = { kind: "task.created", data: ship, plugin: "leave" } as const;
    expect(says(caused)).toBe("wrote #7 Ship through the plugin leave");
    expect(saysInKorean(caused)).toBe("#7 Ship을 썼습니다 플러그인 leave를 통해");
    expect(says({ kind: "plugin.enabled", plugin: "leave" })).toBe("enabled the plugin leave");
  });

  it("says that the console reads the directory at a sign-in alone where it did that itself (ADR-0242)", () => {
    const own = { kind: "workspace.directory_changed", actor: null } as const;
    expect(says({ ...own, data: { directory: "unconnected" } })).toBe(
      "checks the Google Workspace accounts only when they sign in: its directory is not connected",
    );
  });
});

describe("what an event says of an agent account (ADR-0084, ADR-0085)", () => {
  const mira = agentAccount();
  const account = { login: mira.login, handle: "mira" };
  const waits = "cannot go on, and waits";
  const limit = "its product's usage limit is reached";

  // The account says how it stands itself, through its runner; the console says it of an account
  // it has not heard from, and names it.
  it.each<[string, Data, RestEvent["actor"], string, string?]>([
    ["that it runs", { state: "running", was: "refused" }, mira, "is running", "실행 중입니다"],
    ["that it stopped", { state: "stopped" }, mira, "stopped", "정지했습니다"],
    ["that it cannot go on", { state: "failed" }, mira, waits, "계속하지 못해 기다리고 있습니다"],
    [
      "that it was cut once too often, though it did start",
      { state: "failed", detail: "cut_again" },
      mira,
      `${waits}: its work was cut each time it was brought back`,
      "계속하지 못해 기다리고 있습니다: 이어 줄 때마다 하던 일이 끊겼습니다",
    ],
    [
      "that it is not heard from",
      { state: "unheard", was: "running" },
      null,
      "has not heard from @mira",
    ],
    [
      "why, as its runner told it",
      { state: "refused", was: "running", detail: "the model would not answer" },
      mira,
      "was refused by its model, and waits: the model would not answer",
    ],
    // Why, in the reader's words and not in the list's: a notification of it is read by a person.
    [
      "why, in the words of the reader",
      { state: "failed", detail: "usage_limit" },
      mira,
      `${waits}: ${limit}`,
      "계속하지 못해 기다리고 있습니다: 제품의 사용량 한도에 닿았습니다",
    ],
    [
      "a conversation begun anew",
      { state: "running", detail: "reset" },
      mira,
      "is running: it began a new conversation",
      "실행 중입니다: 새 대화를 시작했습니다",
    ],
    // With the window the limit stands in, where the console said which (ADR-0232): a few hours,
    // or the week, by the names the usage shows them under.
    [
      "the window of a few hours",
      { state: "failed", detail: "usage_limit", window: "5-hour" },
      mira,
      `${waits}: ${limit} (5 hours)`,
    ],
    [
      "the window of a week",
      { state: "failed", detail: "usage_limit", window: "weekly" },
      mira,
      `${waits}: ${limit} (Week)`,
      "계속하지 못해 기다리고 있습니다: 제품의 사용량 한도에 닿았습니다 (주간)",
    ],
    // A name the pack has no word for is said as it came, and another reason names no window.
    [
      "a window of no name",
      { state: "failed", detail: "usage_limit", window: "primary" },
      mira,
      `${waits}: ${limit} (primary)`,
    ],
    [
      "no window of another reason",
      { state: "failed", detail: "crashed", window: "5-hour" },
      mira,
      `${waits}: its product crashed`,
    ],
    // What the sentence says already is not said twice.
    [
      "a refusal once",
      { state: "refused", detail: "model_refused" },
      mira,
      "was refused by its model, and waits",
    ],
    [
      "a silence once",
      { state: "unheard", detail: "no_heartbeat" },
      null,
      "has not heard from @mira",
    ],
    // A reason of a later console, or a name every object has, is said as it came.
    [
      "a reason it does not know",
      { state: "failed", detail: "toString" },
      mira,
      `${waits}: toString`,
    ],
  ])("says %s", (_, data, actor, english, korean) => {
    const event = { kind: "agent.state_changed", actor, data: { ...account, ...data } } as const;
    expect(says(event)).toBe(english);
    if (korean !== undefined) {
      expect(saysInKorean(event)).toBe(korean);
    }
  });

  it.each(AGENT_STATE_REASONS)("has words for the reason %s", (detail) => {
    const event = {
      kind: "agent.state_changed",
      actor: mira,
      data: { ...account, state: "running", detail },
    } as const;
    expect(saysInKorean(event)).not.toContain(detail);
  });

  it("says that the end of its sign-in to its product is close, with the day of it (ADR-0261)", () => {
    const ending = (
      actor: RestEvent["actor"],
      over: Data = { until: "2026-12-27T09:28:00.000Z" },
    ) =>
      ({
        kind: "agent.sign_in_ending",
        actor,
        data: { ...account, detail: "product", ...over },
      }) as const;
    expect(says(ending(mira))).toBe("says its sign-in to its product ends on 2026-12-27");
    expect(says(ending(null))).toBe("says the sign-in of @mira to its product ends on 2026-12-27");
    expect(says(ending(mira, {}))).toBe("says its sign-in to its product ends soon");
    expect(saysInKorean(ending(mira))).toBe("제품 로그인이 2026-12-27에 끝난다고 알렸습니다");
  });

  it("says what became of a move somebody asked an account for (ADR-0392)", () => {
    const its = { ...account, personId: mira.id };
    const move = (actor: RestEvent["actor"], detail: string, name = "cloud") =>
      ({ kind: "agent.move_changed", actor, data: { ...its, detail, name } }) as const;
    expect(says(move(mira, "help"))).toBe("needs a hand before it moves to its product's cloud");
    expect(says(move(mira, "place", "machine"))).toBe(
      "is ready to move to a machine, and something it needs there is missing",
    );
    expect(says(move(null, "moved"))).toBe("moved @mira to its product's cloud");
    expect(says(move(ALICE, "called_off"))).toBe(
      "called off the move of @mira to its product's cloud",
    );
    expect(saysInKorean(move(null, "moved"))).toBe("@mira 계정을 클라우드로 옮겼습니다");
    expect(saysInKorean(move(ALICE, "asked", "machine"))).toBe(
      "@mira 계정을 머신으로 옮기도록 요청했습니다",
    );
  });
});
