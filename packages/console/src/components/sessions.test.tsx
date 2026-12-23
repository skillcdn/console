import { describe, expect, it } from "vitest";
import type { RestPastSession, RestSession } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { count, drawer, nothing } from "../testing/drawing.js";
import { idOf } from "../testing/fixtures.js";
import { SessionList, type SessionListProps } from "./sessions.js";

const NOWHERE = { address: null, country: null, region: null, city: null };
const SEOUL = { address: "203.0.113.5", country: "KR", region: "Seoul", city: "Seoul" };
/** A place whose name is a visitor's to choose, as every place is. */
const BUSAN = { address: "198.51.100.4", country: "KR", region: "Busan", city: "<b>Busan</b>" };

/** A browser's session of which the console knows no more than the browser. */
const BROWSER = {
  kind: "browser",
  name: null,
  createdAt: "2026-10-01T09:00:00.000Z",
  lastSeenAt: "2026-10-09T12:00:00.000Z",
  browser: "Chrome",
  browserVersion: null,
  platform: null,
  platformVersion: null,
  device: null,
  model: null,
  seenFrom: NOWHERE,
  signedInFrom: NOWHERE,
  signedInWith: null,
} as const;

/** A session still open; the current one where the test says so. */
const living = (over: Partial<RestSession> = {}): RestSession => ({
  ...BROWSER,
  id: idOf(41),
  current: false,
  expiresAt: "2026-11-08T12:00:00.000Z",
  address: null,
  ...over,
});

/** A session that ended. */
const ended = (over: Partial<RestPastSession> = {}): RestPastSession => ({
  ...BROWSER,
  id: idOf(46),
  endedAt: "2026-10-09T12:30:00.000Z",
  endedBy: "sign_out",
  ...over,
});

const drawSessions = drawer(SessionList, { sessions: [] });
const PHONE = '<rect x="5.5" y="3" width="9" height="14" rx="2">';

describe("tokens", () => {
  describe("the browsers a person is signed in on", () => {
    const here = living({ current: true, platform: "Windows", address: "203.0.113.5" });
    const other = living({ id: idOf(42), browser: "Safari" });
    const ways = { onEnd: nothing, onEndOthers: nothing };

    it("lists the browsers a person is signed in on, this one marked, with the way to end the others (board #309)", () => {
      const html = drawSessions({ sessions: [here, other], idleDays: 30, ...ways });
      expect(html).toContain("Chrome on Windows");
      expect(html).toContain("Current session");
      expect(count(html, 'class="sc-divider sc-session sc-session-current"')).toBe(1);
      expect(html).toContain("IP 203.0.113.5");
      expect(html).toContain("Safari");
      expect(html).toContain("30 days");
      // The current one is not ended from here; the other is, and all the others at once.
      expect(count(html, ">Sign out<")).toBe(1);
      expect(html).toContain("Sign out of all other sessions");
      const alone = drawSessions({ sessions: [here], ...ways });
      expect(alone).not.toContain(">Sign out<");
      expect(alone).not.toContain("Sign out of all other sessions");
    });

    it("draws a phone as one, and says that a browser the server could not name is unknown", () => {
      const phone = drawSessions({
        sessions: [living({ platform: "iOS" }), living({ id: idOf(43), browser: null })],
      });
      expect(phone).toContain(PHONE);
      expect(phone).toContain("Unknown browser");
    });

    it("lists a command signed in as the account itself by what it called itself, ended as any other (ADR-0084)", () => {
      const command = living({
        id: idOf(42),
        kind: "command",
        name: "console on <a> mac-mini",
        browser: null,
      });
      const html = drawSessions({ sessions: [here, command], onEnd: nothing });
      expect(html).toContain("The console command: console on &lt;a&gt; mac-mini");
      expect(html).not.toContain("Unknown browser");
      expect(count(html, ">Sign out<")).toBe(1);
    });
  });

  it("says a session's browser version and device, where it was seen and where it signed in from (ADR-0241)", () => {
    const session = living({
      browserVersion: "142",
      platform: "Android",
      device: "tablet",
      address: "203.0.113.5",
      seenFrom: SEOUL,
      signedInFrom: BUSAN,
    });
    const html = drawSessions({ sessions: [session] });
    expect(html).toContain("Chrome 142 on Android");
    // A tablet is held in a hand, drawn as a phone is.
    expect(html).toContain(PHONE);
    expect(html).toContain("<span>Seoul, South Korea</span>");
    expect(html).toContain("<span>IP 203.0.113.5</span>");
    expect(html).toContain(
      "Signed in from &lt;b&gt;Busan&lt;/b&gt;, Busan, South Korea · IP 198.51.100.4",
    );
    expect(html).not.toContain("<b>");
    // Signed in where it was last seen, or before the console kept where, it says nothing more.
    const same = drawSessions({ sessions: [{ ...session, signedInFrom: SEOUL }] });
    expect(same).not.toContain("Signed in from");
    const before = drawSessions({
      sessions: [{ ...session, device: "desktop", signedInFrom: NOWHERE }],
    });
    expect(before).not.toContain("Signed in from");
    expect(before).not.toContain(PHONE);
    const korean = drawSessions({ sessions: [session] }, KOREAN);
    expect(korean).toContain("<span>대한민국 Seoul</span>");
    expect(korean).toContain(
      "로그인한 곳: 대한민국 Busan &lt;b&gt;Busan&lt;/b&gt; · IP 198.51.100.4",
    );
  });

  it("says the system's version and the device's model where the browser stated them, of a living session and of a past one (ADR-0290)", () => {
    const session = living({
      browserVersion: "120",
      platform: "Android",
      platformVersion: "14",
      model: "Acme <b>A1</b>",
    });
    const past = ended({
      browser: "Safari",
      browserVersion: "17",
      platform: "iOS",
      platformVersion: "17.5",
    });
    const html = drawSessions({ sessions: [session], past: [past], historyDays: 90 });
    // What the browser said is text on the page and never markup.
    expect(html).toContain("<span>Chrome 120 on Android 14 · Acme &lt;b&gt;A1&lt;/b&gt;</span>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("<span>Safari 17 on iOS 17.5</span>");
    // A version alone names no system, and a model with nothing else known is still said.
    const bare = drawSessions({
      sessions: [
        { ...session, platform: null, model: null },
        living({ id: idOf(63), browser: null, model: "Acme A1" }),
      ],
    });
    expect(bare).toContain("<span>Chrome 120</span>");
    expect(bare).toContain("<span>Unknown browser · Acme A1</span>");
    expect(drawSessions({ sessions: [{ ...session, model: "Acme A1" }] }, KOREAN)).toContain(
      "<span>Chrome 120 · Android 14 · Acme A1</span>",
    );
  });

  describe("the sessions that ended (ADR-0256)", () => {
    const here = living({
      current: true,
      browserVersion: "142",
      platform: "Windows",
      device: "desktop",
      seenFrom: SEOUL,
      signedInFrom: SEOUL,
      signedInWith: "gh",
    });
    const phone = ended({
      createdAt: "2026-12-02T09:00:00.000Z",
      lastSeenAt: "2026-12-05T10:00:00.000Z",
      endedAt: "2026-12-05T10:30:00.000Z",
      browser: "Safari",
      browserVersion: "18",
      platform: "iOS",
      device: "phone",
      seenFrom: BUSAN,
      signedInFrom: SEOUL,
      signedInWith: "google",
    });
    const past = [
      phone,
      { ...phone, id: idOf(47), endedBy: "ended" as const },
      ended({
        id: idOf(48),
        endedBy: "supervisor",
        kind: "command",
        name: "console on <a> mac-mini",
        browser: null,
        seenFrom: SEOUL,
        signedInFrom: SEOUL,
      }),
      // Begun before the console kept where a session signed in from.
      ended({ id: idOf(49), endedBy: "expired", browser: null, seenFrom: BUSAN }),
    ];
    const HEAD = 'aria-label="Past sign-ins"';
    const shown = (over: Partial<SessionListProps> = {}) =>
      drawSessions({ sessions: [here], idleDays: 30, past, historyDays: 90, ...over });
    const html = shown();
    const section = html.slice(html.indexOf(HEAD));

    it("lists the sessions that ended under the living ones, each with how it ended and through what it signed in (ADR-0256)", () => {
      // A living session says through what it signed in, right after when.
      expect(html).toMatch(/<span>Signed in <time[^>]*>[^<]+<\/time> with GitHub<\/span>/);
      // The past sign-ins have a section of their own, under the living ones, that says how long
      // they are kept.
      expect(html.indexOf('aria-label="Sessions"')).toBeLessThan(html.indexOf(HEAD));
      expect(html).toContain(
        '<p class="sc-settings-hint">The sessions that ended in the last 90 days.</p>',
      );
      expect(count(section, 'class="sc-divider sc-session"')).toBe(4);
    });

    it("says what each was and how it ended, a word each of the four ways", () => {
      expect(section).toContain(
        '<span>Safari 18 on iOS</span><span class="sc-badge sc-badge-neutral">Signed out</span>',
      );
      expect(section).toContain(">Ended from another session</span>");
      expect(section).toContain(
        '<span>The console command: console on &lt;a&gt; mac-mini</span><span class="sc-badge sc-badge-neutral">Ended by a supervisor</span>',
      );
      expect(section).toContain(
        '<span>Unknown browser</span><span class="sc-badge sc-badge-neutral">Expired unused</span>',
      );
    });

    it("says when and where each signed in, where it was last seen where that is elsewhere, and when it ended", () => {
      // A place is text, whatever it holds.
      expect(section).toMatch(
        /<span>Signed in <time[^>]*dateTime="2026-12-02T09:00:00\.000Z"[^>]*>[^<]+<\/time> with Google<\/span><span>Seoul, South Korea<\/span><span>IP 203\.0\.113\.5<\/span><span>Last seen from &lt;b&gt;Busan&lt;\/b&gt;, Busan, South Korea · IP 198\.51\.100\.4<\/span><span>Ended <time[^>]*dateTime="2026-12-05T10:30:00\.000Z"/,
      );
      expect(section).not.toContain("<b>");
      // The command's says no provider, and seen where it signed in says where once.
      expect(count(section, " with ")).toBe(2);
      expect(count(section, "Last seen from")).toBe(2);
      // One begun before the console kept where it signed in says where it was last seen.
      expect(section).toMatch(
        /Expired unused<\/span><\/p><p class="sc-session-meta"><span>Signed in <time[^>]*>[^<]+<\/time><\/span><span>&lt;b&gt;Busan&lt;\/b&gt;, Busan, South Korea<\/span><span>IP 198\.51\.100\.4<\/span><span>Ended /,
      );
    });

    it("offers to end none of them, and none is the current one", () => {
      const ending = shown({ onEnd: nothing, onEndOthers: nothing });
      expect(ending).not.toContain(">Sign out<");
      expect(count(ending, "Current session")).toBe(1);
    });

    it("shows the last ten, and the rest of the fifty kept when asked", () => {
      expect(section).not.toContain(" more of ");
      const many = Array.from({ length: 12 }, (_, n) => ({ ...phone, id: idOf(100 + n) }));
      const ten = shown({ past: many });
      expect(count(ten.slice(ten.indexOf(HEAD)), 'class="sc-divider sc-session"')).toBe(10);
      expect(ten).toContain("Show 2 more of 2");
    });

    it("says that none ended yet, and has no such section where the console keeps none", () => {
      expect(shown({ past: [] })).toContain('<p class="sc-muted">No session has ended yet.</p>');
      // A console that keeps them for one day says a day, not "1 days".
      expect(shown({ past: [], historyDays: 1 })).toContain(
        '<p class="sc-settings-hint">The sessions that ended in the last day.</p>',
      );
      // A console that keeps none, and a page that names no days.
      for (const historyDays of [0, undefined]) {
        expect(shown({ historyDays })).not.toContain("Past sign-ins");
      }
    });

    it("is said in Korean in the words of its own", () => {
      const korean = drawSessions({ sessions: [here], past, historyDays: 90 }, KOREAN);
      expect(korean).toContain("지난 로그인");
      expect(korean).toContain("최근 90일 동안 끝난 세션입니다.");
      expect(korean).toMatch(/<span>로그인 <time[^>]*>[^<]+<\/time> \(GitHub\)<\/span>/);
      for (const word of [
        "로그아웃함",
        "다른 세션에서 종료함",
        "감독자가 종료함",
        "쓰지 않아 만료됨",
      ]) {
        expect(korean).toContain(`<span class="sc-badge sc-badge-neutral">${word}</span>`);
      }
      expect(korean).toContain("마지막으로 활동한 곳: 대한민국 Busan &lt;b&gt;Busan&lt;/b&gt;");
    });
  });
});
