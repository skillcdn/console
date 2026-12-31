import { describe, expect, it } from "vitest";
import { en } from "./i18n/en.js";
import { DEFAULT_LANGUAGES, KOREAN } from "./i18n/index.js";
import { noticeInLanguages } from "./notice-languages.js";
import {
  type NoticeSaidOf,
  noticeOfAccount,
  noticeOfEvent,
  noticePage,
  noticeWords,
} from "./own-notices.js";
import type { RestEvent } from "./schemas.js";
import { anEvent } from "./testing/fixtures.js";
import { ERASED_LOGIN, NOTICE_KEYS } from "./vocabulary.js";

// What the console itself says is broken, about to end or new (ADR-0404), put into words: the
// same for the front page, the bell, the command and whoever carries it out of the console.

const SINCE = "2026-11-24T02:58:00.000Z";
const UNTIL = "2026-11-26T02:58:00.000Z";
const day = (instant: string) => instant.slice(0, 10);
const said = (key: string, what: string, more: Partial<NoticeSaidOf> = {}): NoticeSaidOf => ({
  key,
  item: "one",
  state: "stands",
  what,
  tone: "warning",
  ...more,
});
/** Each notice the packs have words for, by its key: the ways it stands, in the English pack. */
const KINDS = NOTICE_KEYS.flatMap((key) =>
  Object.keys(en.notices[key])
    .filter((what) => !["action", "which"].includes(what))
    .map((what) => [key, what] as const),
);

describe("a notice of the console's own in words", () => {
  it.each(KINDS)("has a name and whole sentences in every language: %s, %s", (key, what) => {
    const state = what === "over" ? "over" : key === "joined" ? "news" : "stands";
    const bare = said(key, what, { state });
    const full = said(key, what, {
      state,
      account: key === "joined" ? undefined : "mira",
      member: "Bo",
      name: key === "directory" ? "google" : key === "bound" ? "people" : "slack",
      place: "console",
      since: SINCE,
      until: UNTIL,
      window: "5h",
      problems: ["It did not load."],
      count: 3,
    });
    for (const { messages, tag } of DEFAULT_LANGUAGES) {
      for (const one of [bare, full, { ...full, place: "machine" }]) {
        const words = noticeWords(one, messages, day);
        expect(words?.name, tag).toMatch(/\S/);
        expect(words?.action, tag).toMatch(/\S/);
        expect(words?.says, tag).not.toMatch(/undefined|null|NaN|\[object|\d{2}:\d{2}/);
        // A messenger says its name over the sentence, and the sentence ends as one.
        expect(words?.name, tag).not.toMatch(/[.!]$/);
        expect(words?.says, tag).toMatch(/[.]$/);
      }
      expect(noticePage(full), key).toMatch(/^\//);
    }
    expect(noticeWords(full, KOREAN.messages, day)?.says).toMatch(/[가-힣]/);
  });

  it("says whose it is, what it is about in the reader's words, and since when while it stands", () => {
    const words = (one: NoticeSaidOf, pack = en) => noticeWords(one, pack, day)?.says;
    const slack = said("wake_source", "token_refused", {
      account: "mira",
      name: "slack",
      since: SINCE,
    });
    expect(words(slack)).toBe(
      "@mira does not listen at Slack, which refuses its token. Put a new one in its secrets. Since 2026-11-24.",
    );
    expect(words({ ...slack, state: "over" })).toBe("@mira listens at Slack again.");
    // Of its other consoles the one that refuses it, where it is known which.
    const elsewhere = said("console_sign_in", "signed_out", { account: "mira" });
    expect(words(elsewhere)).toBe(
      "Another console does not take @mira's sign-in. What waits there does not reach the account. Its settings say which.",
    );
    expect(words({ ...elsewhere, name: "a.example" })).toBe(
      "Another console (a.example) does not take @mira's sign-in. What waits there does not reach the account. Sign it in there again.",
    );
    // An address is read aloud in more ways than one: no particle hangs on it.
    expect(words({ ...elsewhere, name: "a.example" }, KOREAN.messages)).toBe(
      "다른 콘솔(a.example)이 @mira의 로그인을 받지 않습니다. 그 콘솔의 일은 계정에 전달되지 않습니다. 그 콘솔에 다시 로그인하세요.",
    );
    const google = said("directory", "revoked", { name: "google" });
    expect(words(google, KOREAN.messages)).toBe(
      "콘솔이 Google Workspace 디렉터리를 읽을 권한을 잃어, 누가 나갔는지 알 수 없습니다. 다시 연결하세요.",
    );
    // A plugin's name is its maker's, in the reader's language where it has one.
    const club = said("plugin", "missing", { name: { en: "The club", ko: "동호회" } });
    expect(words(club)).toContain("The club is on");
    expect(words(club, KOREAN.messages)).toContain("동호회가");
    // Several who came in are one sentence, under a title that says so.
    const came = said("joined", "joined", { state: "news", member: "Bo", count: 3 });
    expect(noticeWords(came, en, day)).toMatchObject({
      name: "New members came in",
      says: "Bo and 2 more came in.",
    });
    expect(noticeWords({ ...came, count: 1 }, en, day)).toMatchObject({
      name: "A new member came in",
      says: "Bo came in.",
    });
    expect(words(came, KOREAN.messages)).toBe("Bo 외 2명이 들어왔습니다.");
    expect(words({ ...came, count: 1 }, KOREAN.messages)).toBe("Bo가 들어왔습니다.");
    expect(words({ ...came, member: ERASED_LOGIN, count: 1 })).toBe("a removed member came in.");
    expect(words(said("bound", "near", { name: "people" }))).toBe(
      "The workspace is past 80% of its limit on people.",
    );
  });

  it("ends a reason somebody else wrote as a sentence, with another after it", () => {
    const words = (problem: string, pack = en) =>
      noticeWords(
        said("plugin", "failed", { name: "Club", problems: [problem], since: SINCE }),
        pack,
        day,
      )?.says;
    expect(words("no table greetings")).toBe(
      "Club does not work. no table greetings. Since 2026-11-24.",
    );
    expect(words("no table greetings", KOREAN.messages)).toContain(" no table greetings. ");
    for (const whole of [
      "It is off.",
      "Is it on?",
      "It said “no.”",
      "It stopped…",
      "(It is off.)",
    ]) {
      expect(words(whole), whole).toContain(` ${whole} Since`);
    }
  });

  it("says that a thing is wrong where a later console has another reason, and nothing of a thing it does not know", () => {
    expect(noticeWords(said("account", "asleep", { account: "mira" }), en, day)?.says).toBe(
      "@mira does not run.",
    );
    // What stands is not said to be over, whatever the reason is called.
    expect(noticeWords(said("account", "constructor", { account: "mira" }), en, day)?.name).toBe(
      en.notices.account.other.name,
    );
    for (const key of ["weather", "constructor", "list", "since"]) {
      expect(noticeWords(said(key, "other"), en, day), key).toBeUndefined();
      expect(noticeInLanguages(said(key, "other"), day), key).toBeUndefined();
      expect(noticePage(said(key, "other")), key).toBeUndefined();
    }
    // Known, with a reason this version has no sentence for.
    expect(noticeWords(said("bound", "far"), en, day)).toBeUndefined();
  });

  it("leads to where it is mended, and nowhere where it is of an account nobody names", () => {
    const page = (key: string, more: Partial<NoticeSaidOf> = {}) =>
      noticePage(said(key, "other", { account: "mira", ...more }));
    expect(page("account")).toBe("/agents/mira");
    expect(page("account", { what: "waits" })).toBe("/agents/mira/settings");
    expect(page("wake_source")).toBe("/agents/mira/settings");
    expect(page("sign_in")).toBe("/agents/mira/settings");
    expect(page("environment")).toBe("/agents/mira/settings");
    expect(page("account", { account: null })).toBeUndefined();
    expect(page("sign_in", { account: undefined })).toBeUndefined();
    expect(page("bound")).toBe("/settings");
    expect(page("hosting")).toBe("/agents");
    expect(page("token")).toBe("/agents?view=connected");
    expect(page("plugin", { item: "club" })).toMatch(/\/club$/);
    // One whose package is gone has its page still, where it is turned off.
    expect(page("plugin", { item: "club", what: "missing" })).toContain("club");
  });

  it("is read off the event that told of it, and off no other", () => {
    const standing = said("joined", "joined", { state: "news", count: 1 });
    const event = anEvent({ kind: "workspace.notified", data: { standing } });
    expect(noticeOfEvent(event)).toMatchObject({ key: "joined", account: null });
    expect(noticeOfEvent({ ...event, data: { standing, login: "acme-mira" } })?.account).toBe(
      "acme-mira",
    );
    expect(
      noticeOfEvent({ ...event, data: { standing, login: "acme-mira", handle: "mira" } })?.account,
    ).toBe("mira");
    expect(noticeOfEvent({ ...event, data: {} })).toBeUndefined();
    expect(noticeOfEvent({ ...event, kind: "person.joined" })).toBeUndefined();
  });
});

describe("what an event of an agent account tells, as a notice", () => {
  const MIRA = "0197c1de-0000-7000-8000-000000000001";
  const event = (
    kind: RestEvent["kind"],
    data: RestEvent["data"],
    actor: { readonly name: string | null; readonly login: string } | null = null,
  ) => ({ kind, actor, data: { personId: MIRA, login: "acme-mira", handle: "mira", ...data } });
  type State = RestEvent["data"]["state"];
  const stands = (state: State, detail = "", was: State | null = "stopped") =>
    noticeOfAccount(event("agent.state_changed", { state, was, detail }));
  const alice = { name: "Alice Example", login: "alice" };
  const itself = { name: "Mira", login: "acme-mira" };
  const move = (detail: string, name: string, actor: Parameters<typeof event>[2] = null) =>
    noticeOfAccount(event("agent.move_changed", { detail, name }, actor));

  it.each([
    [
      "a stop",
      stands("stopped", "stop"),
      ["stands", "warning", "/agents/mira"],
      ["An agent account was stopped", "@mira stopped: a supervisor stopped it."],
      ["에이전트 계정이 정지되었습니다", "@mira가 정지했습니다: 감독자가 멈췄습니다."],
    ],
    [
      "that it runs again",
      stands("running", "resumed"),
      ["over", "info", "/agents/mira"],
      ["An agent account runs again", "@mira runs again."],
      ["에이전트 계정이 다시 실행됩니다", "@mira가 다시 실행됩니다."],
    ],
    [
      "work that was cut",
      stands("running", "was_cut"),
      ["news", "info", "/agents/mira"],
      [
        "An agent account's work was cut",
        "@mira is running: its work was cut, and its runner goes on with it by itself.",
      ],
      [
        "에이전트 계정이 하던 일이 끊겼습니다",
        "@mira가 실행 중입니다: 하던 일이 끊겼고, 러너가 스스로 이어 줍니다.",
      ],
    ],
    [
      "a hand it needs",
      move("help", "cloud", itself),
      ["news", "todo", "/agents/mira/cloud"],
      [
        "An agent account needs a hand to move",
        "@mira needs a hand before it moves to its product's cloud.",
      ],
      [
        "에이전트 계정을 옮기려면 도움이 필요합니다",
        "@mira가 클라우드로 옮기려면 도움이 필요합니다.",
      ],
    ],
    [
      "what is missing where it goes",
      move("place", "machine", itself),
      ["news", "todo", "/agents/mira/cloud"],
      [
        "Something is missing where an agent account moves to",
        "@mira is ready to move to a machine, and something it needs there is missing.",
      ],
      [
        "에이전트 계정이 옮겨 갈 곳에 없는 것이 있습니다",
        "@mira가 머신으로 옮길 준비를 마쳤고, 옮겨 갈 곳에 아직 없는 것이 있습니다.",
      ],
    ],
    [
      "that the console moved it",
      move("moved", "cloud"),
      ["news", "info", "/agents/mira/cloud"],
      ["An agent account moved", "The console moved @mira to its product's cloud."],
      ["에이전트 계정을 옮겼습니다", "콘솔이 @mira 계정을 클라우드로 옮겼습니다."],
    ],
    [
      "that somebody moved it",
      move("moved", "machine", alice),
      ["news", "info", "/agents/mira/cloud"],
      ["An agent account moved", "Alice Example moved @mira to a machine."],
      ["에이전트 계정을 옮겼습니다", "Alice Example가 @mira 계정을 머신으로 옮겼습니다."],
    ],
    [
      "that a move was called off",
      move("called_off", "cloud", alice),
      ["news", "info", "/agents/mira/cloud"],
      [
        "An agent account's move was called off",
        "Alice Example called off the move of @mira to its product's cloud.",
      ],
      [
        "에이전트 계정을 옮기지 않습니다",
        "Alice Example가 @mira 계정을 클라우드로 옮기려던 것을 그만두었습니다.",
      ],
    ],
  ] as const)(
    "says %s in the words of the feed, and where it is seen to",
    (_, one, is, inEnglish, inKorean) => {
      expect(one).toMatchObject({ key: "account", item: MIRA });
      expect(one && [one.state, one.tone, noticePage(one)]).toEqual(is);
      const words = one === undefined ? undefined : noticeInLanguages(one, day);
      expect([words?.name.en, words?.description.en]).toEqual(inEnglish);
      expect([words?.name.ko, words?.description.ko]).toEqual(inKorean);
      expect(words?.action).toEqual({ en: "Open the account", ko: "계정 열기" });
    },
  );

  it("is nothing of what a notice of the console's own tells, of a first start, of an asking, or of an account that is erased", () => {
    for (const state of ["refused", "failed", "unheard"] as const) {
      expect(stands(state), state).toBeUndefined();
    }
    expect(stands("running", "started", null)).toBeUndefined();
    expect(move("asked", "cloud", alice)).toBeUndefined();
    expect(move("whatever a later console says", "cloud")).toBeUndefined();
    expect(noticeOfAccount(event("person.updated", { state: "stopped" }))).toBeUndefined();
    const stopped = event("agent.state_changed", { state: "stopped" });
    const { personId: _, ...nameless } = stopped.data;
    expect(noticeOfAccount({ ...stopped, data: nameless })).toBeUndefined();
    expect(
      noticeOfAccount({
        ...stopped,
        data: { personId: MIRA, login: ERASED_LOGIN, state: "stopped" },
      }),
    ).toBeUndefined();
  });

  it("names whoever moved it as the feed does once they are erased, and keeps what the account asks for on its page", () => {
    const gone = move("moved", "cloud", { name: null, login: ERASED_LOGIN });
    expect(gone && noticeWords(gone, en, day)?.says).toBe(
      "a removed member moved @mira to its product's cloud.",
    );
    // An account with no handle yet is called by its login.
    const bare = noticeOfAccount({
      kind: "agent.state_changed",
      actor: null,
      data: { personId: MIRA, login: "acme-mira", state: "stopped" },
    });
    expect(bare && noticeWords(bare, en, day)?.says).toBe(
      "@acme-mira stopped: a supervisor stopped it.",
    );
  });
});

describe("a notice for whoever carries it", () => {
  it("is said in every language the package has, each with its moments as that language writes them", () => {
    const words = noticeInLanguages(
      said("sign_in", "ending", { account: "mira", place: "console", until: UNTIL }),
      (instant, language) => `${language}/${day(instant)}`,
    );
    const tags = DEFAULT_LANGUAGES.map((one) => one.tag);
    for (const texts of [words?.name, words?.description, words?.action]) {
      expect(Object.keys(texts ?? {})).toEqual(tags);
    }
    for (const tag of tags) {
      expect(words?.description[tag]).toContain(`${tag}/2026-11-26`);
    }
  });
});
