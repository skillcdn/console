import { describe, expect, it } from "vitest";
import { en } from "./i18n/en.js";
import { DEFAULT_LANGUAGES, KOREAN } from "./i18n/index.js";
import { noticeInLanguages } from "./notice-languages.js";
import { type NoticeSaidOf, noticeOfEvent, noticePage, noticeWords } from "./own-notices.js";
import { anEvent } from "./testing/fixtures.js";
import { NOTICE_KEYS } from "./vocabulary.js";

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
    // Several who came in are one sentence.
    const came = said("joined", "joined", { state: "news", member: "Bo", count: 3 });
    expect(words(came)).toBe("Bo and 2 more came in.");
    expect(words({ ...came, count: 1 }, KOREAN.messages)).toBe("Bo가 들어왔습니다.");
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
