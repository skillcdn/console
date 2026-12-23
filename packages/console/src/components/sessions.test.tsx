import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { idOf } from "../testing/fixtures.js";
import { SessionList } from "./sessions.js";

const NOWHERE = { address: null, country: null, region: null, city: null };

/** What a console knows nothing of, of a browser's session: what a test says of one stands beside it. */
const UNKNOWN_BROWSER = {
  kind: "browser",
  name: null,
  browserVersion: null,
  device: null,
  platformVersion: null,
  model: null,
  seenFrom: NOWHERE,
  signedInFrom: NOWHERE,
  signedInWith: null,
} as const;

describe("tokens", () => {
  it("lists the browsers a person is signed in on, this one marked, with the way to end the others (board #309)", () => {
    const session = {
      id: idOf(41),
      current: true,
      createdAt: "2026-10-01T09:00:00.000Z",
      lastSeenAt: "2026-10-09T12:00:00.000Z",
      expiresAt: "2026-11-08T12:00:00.000Z",
      ...UNKNOWN_BROWSER,
      browser: "Chrome",
      platform: "Windows",
      address: "203.0.113.5",
    };
    const other = {
      ...session,
      id: idOf(42),
      current: false,
      browser: "Safari",
      platform: null,
      address: null,
    };
    const html = drawn(
      <SessionList
        sessions={[session, other]}
        idleDays={30}
        onEnd={nothing}
        onEndOthers={nothing}
      />,
    );
    expect(html).toContain("Chrome on Windows");
    expect(html).toContain("Current session");
    expect(html.match(/class="sc-divider sc-session sc-session-current"/g)).toHaveLength(1);
    expect(html).toContain("IP 203.0.113.5");
    expect(html).toContain("Safari");
    expect(html).toContain("30 days");
    // The current one is not ended from here; the other is, and all the others at once.
    expect(html.match(/>Sign out</g)).toHaveLength(1);
    expect(html).toContain("Sign out of all other sessions");
    const alone = drawn(<SessionList sessions={[session]} onEnd={nothing} onEndOthers={nothing} />);
    expect(alone.match(/>Sign out</g)).toBeNull();
    expect(alone).not.toContain("Sign out of all other sessions");
    // A phone is drawn as one, and a browser the server could not name is said to be unknown.
    const phone = drawn(
      <SessionList
        sessions={[
          { ...other, browser: "Safari", platform: "iOS" },
          { ...other, id: idOf(43), browser: null },
        ]}
      />,
    );
    expect(phone).toContain('<rect x="5.5" y="3" width="9" height="14" rx="2">');
    expect(phone).toContain("Unknown browser");
    // A command signed in as the account itself (ADR-0084) is one of its sessions, by what it
    // called itself, and ended as any other.
    const command = drawn(
      <SessionList
        sessions={[
          session,
          {
            ...other,
            browser: null,
            platform: null,
            kind: "command" as const,
            name: "console on <a> mac-mini",
          },
        ]}
        onEnd={nothing}
      />,
    );
    expect(command).toContain("The console command: console on &lt;a&gt; mac-mini");
    expect(command).not.toContain("Unknown browser");
    expect(command.match(/>Sign out</g)).toHaveLength(1);
  });

  it("says a session's browser version and device, where it was seen and where it signed in from (ADR-0241)", () => {
    const seoul = { address: "203.0.113.5", country: "KR", region: "Seoul", city: "Seoul" };
    const session = {
      id: idOf(44),
      current: false,
      createdAt: "2026-10-01T09:00:00.000Z",
      lastSeenAt: "2026-10-09T12:00:00.000Z",
      expiresAt: "2026-11-08T12:00:00.000Z",
      ...UNKNOWN_BROWSER,
      browser: "Chrome",
      browserVersion: "142",
      platform: "Android",
      device: "tablet" as const,
      address: "203.0.113.5",
      seenFrom: seoul,
      signedInFrom: {
        address: "198.51.100.4",
        country: "KR",
        region: "Busan",
        city: "<b>Busan</b>",
      },
    };
    const html = drawn(<SessionList sessions={[session]} />);
    expect(html).toContain("Chrome 142 on Android");
    // A tablet is held in a hand, drawn as a phone is.
    expect(html).toContain('<rect x="5.5" y="3" width="9" height="14" rx="2">');
    expect(html).toContain("<span>Seoul, South Korea</span>");
    expect(html).toContain("<span>IP 203.0.113.5</span>");
    expect(html).toContain(
      "Signed in from &lt;b&gt;Busan&lt;/b&gt;, Busan, South Korea · IP 198.51.100.4",
    );
    expect(html).not.toContain("<b>");
    // Signed in where it was last seen, or before the console kept where, it says nothing more.
    const same = drawn(<SessionList sessions={[{ ...session, signedInFrom: seoul }]} />);
    expect(same).not.toContain("Signed in from");
    const before = drawn(
      <SessionList
        sessions={[
          {
            ...session,
            device: "desktop" as const,
            signedInFrom: NOWHERE,
          },
        ]}
      />,
    );
    expect(before).not.toContain("Signed in from");
    expect(before).not.toContain('<rect x="5.5" y="3" width="9" height="14" rx="2">');
    const korean = drawnIn(KOREAN, <SessionList sessions={[session]} />);
    expect(korean).toContain("<span>대한민국 Seoul</span>");
    expect(korean).toContain(
      "로그인한 곳: 대한민국 Busan &lt;b&gt;Busan&lt;/b&gt; · IP 198.51.100.4",
    );
  });

  it("says the system's version and the device's model where the browser stated them, of a living session and of a past one (ADR-0290)", () => {
    const session = {
      id: idOf(61),
      current: false,
      createdAt: "2026-10-01T09:00:00.000Z",
      lastSeenAt: "2026-10-09T12:00:00.000Z",
      expiresAt: "2026-11-08T12:00:00.000Z",
      ...UNKNOWN_BROWSER,
      browser: "Chrome",
      browserVersion: "120",
      platform: "Android",
      platformVersion: "14",
      device: "phone" as const,
      model: "Acme <b>A1</b>",
      address: null,
    };
    const ended = {
      id: idOf(62),
      kind: "browser" as const,
      name: null,
      createdAt: "2026-09-01T09:00:00.000Z",
      lastSeenAt: "2026-09-02T09:00:00.000Z",
      endedAt: "2026-09-02T10:00:00.000Z",
      endedBy: "sign_out" as const,
      signedInWith: null,
      browser: "Safari",
      browserVersion: "17",
      platform: "iOS",
      platformVersion: "17.5",
      device: "phone" as const,
      model: null,
      signedInFrom: NOWHERE,
      seenFrom: NOWHERE,
    };
    const html = drawn(<SessionList sessions={[session]} past={[ended]} historyDays={90} />);
    // What the browser said is text on the page and never markup.
    expect(html).toContain("<span>Chrome 120 on Android 14 · Acme &lt;b&gt;A1&lt;/b&gt;</span>");
    expect(html).not.toContain("<b>");
    expect(html).toContain("<span>Safari 17 on iOS 17.5</span>");
    // A version alone names no system, and a model with nothing else known is still said.
    const bare = drawn(
      <SessionList
        sessions={[
          { ...session, platform: null, model: null },
          {
            ...session,
            id: idOf(63),
            browser: null,
            platform: null,
            platformVersion: null,
            model: "Acme A1",
          },
        ]}
      />,
    );
    expect(bare).toContain("<span>Chrome 120</span>");
    expect(bare).toContain("<span>Unknown browser · Acme A1</span>");
    const korean = drawnIn(KOREAN, <SessionList sessions={[{ ...session, model: "Acme A1" }]} />);
    expect(korean).toContain("<span>Chrome 120 · Android 14 · Acme A1</span>");
  });

  it("lists the sessions that ended under the living ones, each with how it ended and through what it signed in (ADR-0256)", () => {
    const seoul = { address: "203.0.113.5", country: "KR", region: "Seoul", city: "Seoul" };
    const living = {
      ...UNKNOWN_BROWSER,
      id: idOf(45),
      current: true,
      createdAt: "2026-12-01T09:00:00.000Z",
      lastSeenAt: "2026-12-14T02:00:00.000Z",
      expiresAt: "2027-01-13T02:00:00.000Z",
      browser: "Chrome",
      browserVersion: "142",
      platform: "Windows",
      device: "desktop" as const,
      address: "203.0.113.5",
      seenFrom: seoul,
      signedInFrom: seoul,
      signedInWith: "gh" as const,
    };
    const ended = {
      ...UNKNOWN_BROWSER,
      id: idOf(46),
      createdAt: "2026-12-02T09:00:00.000Z",
      lastSeenAt: "2026-12-05T10:00:00.000Z",
      endedAt: "2026-12-05T10:30:00.000Z",
      endedBy: "sign_out" as const,
      browser: "Safari",
      browserVersion: "18",
      platform: "iOS",
      device: "phone" as const,
      seenFrom: { address: "198.51.100.4", country: "KR", region: "Busan", city: "<b>Busan</b>" },
      signedInFrom: seoul,
      signedInWith: "google" as const,
    };
    const past = [
      ended,
      { ...ended, id: idOf(47), endedBy: "ended" as const },
      {
        ...ended,
        id: idOf(48),
        endedBy: "supervisor" as const,
        kind: "command" as const,
        name: "console on <a> mac-mini",
        browser: null,
        browserVersion: null,
        platform: null,
        device: null,
        seenFrom: seoul,
        signedInWith: null,
      },
      {
        ...ended,
        id: idOf(49),
        endedBy: "expired" as const,
        browser: null,
        browserVersion: null,
        platform: null,
        device: null,
        // Begun before the console kept where a session signed in from.
        signedInFrom: NOWHERE,
        signedInWith: null,
      },
    ];
    const html = drawn(
      <SessionList sessions={[living]} idleDays={30} past={past} historyDays={90} />,
    );
    // A living session says through what it signed in, right after when.
    expect(html).toMatch(/<span>Signed in <time[^>]*>[^<]+<\/time> with GitHub<\/span>/);
    // The past sign-ins have a section of their own, under the living ones, that says how long
    // they are kept.
    expect(html.indexOf('aria-label="Sessions"')).toBeLessThan(
      html.indexOf('aria-label="Past sign-ins"'),
    );
    expect(html).toContain(
      '<p class="sc-settings-hint">The sessions that ended in the last 90 days.</p>',
    );
    const section = html.slice(html.indexOf('aria-label="Past sign-ins"'));
    expect(section.match(/class="sc-divider sc-session"/g)).toHaveLength(4);
    // What it was and how it ended, a word each of the four ways.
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
    // When it signed in and through what, from where, where it was last seen where that is
    // elsewhere, and when it ended: a place is text, whatever it holds.
    expect(section).toMatch(
      /<span>Signed in <time[^>]*dateTime="2026-12-02T09:00:00\.000Z"[^>]*>[^<]+<\/time> with Google<\/span><span>Seoul, South Korea<\/span><span>IP 203\.0\.113\.5<\/span><span>Last seen from &lt;b&gt;Busan&lt;\/b&gt;, Busan, South Korea · IP 198\.51\.100\.4<\/span><span>Ended <time[^>]*dateTime="2026-12-05T10:30:00\.000Z"/,
    );
    expect(section).not.toContain("<b>");
    // The command's says no provider, and seen where it signed in says where once.
    expect(section.split(" with ")).toHaveLength(3);
    expect(section.split("Last seen from")).toHaveLength(3);
    // One begun before the console kept where it signed in says where it was last seen.
    expect(section).toMatch(
      /Expired unused<\/span><\/p><p class="sc-session-meta"><span>Signed in <time[^>]*>[^<]+<\/time><\/span><span>&lt;b&gt;Busan&lt;\/b&gt;, Busan, South Korea<\/span><span>IP 198\.51\.100\.4<\/span><span>Ended /,
    );
    // Nothing is ended from a past sign-in, and none is the current one.
    const ending = drawn(
      <SessionList
        sessions={[living]}
        past={past}
        historyDays={90}
        onEnd={nothing}
        onEndOthers={nothing}
      />,
    );
    expect(ending).not.toContain(">Sign out<");
    expect(ending.match(/Current session/g)).toHaveLength(1);
    // The last ten are shown, and the rest of the fifty kept when asked (ADR-0256).
    expect(section).not.toContain(" more of ");
    const many = Array.from({ length: 12 }, (_, n) => ({
      ...ended,
      id: `0199c4d8-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`,
    }));
    const tens = drawn(<SessionList sessions={[living]} past={many} historyDays={90} />);
    const ten = tens.slice(tens.indexOf('aria-label="Past sign-ins"'));
    expect(ten.match(/class="sc-divider sc-session"/g)).toHaveLength(10);
    expect(ten).toContain("Show 2 more of 2");
    // None ended yet: the section says so. A console that keeps none, and a page that names no
    // days, has no such section.
    const none = drawn(<SessionList sessions={[living]} past={[]} historyDays={90} />);
    expect(none).toContain('<p class="sc-muted">No session has ended yet.</p>');
    // A console that keeps them for one day says a day, not "1 days".
    expect(drawn(<SessionList sessions={[living]} past={[]} historyDays={1} />)).toContain(
      '<p class="sc-settings-hint">The sessions that ended in the last day.</p>',
    );
    for (const kept of [0, undefined]) {
      expect(
        drawn(<SessionList sessions={[living]} past={past} historyDays={kept} />),
      ).not.toContain("Past sign-ins");
    }
    const korean = drawnIn(
      KOREAN,
      <SessionList sessions={[living]} past={past} historyDays={90} />,
    );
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
