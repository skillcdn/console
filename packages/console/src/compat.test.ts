import { describe, expect, it } from "vitest";
import {
  CLIENT_POLICY,
  CONSOLE_AT_LEAST,
  clientRange,
  clientVersionOf,
  commonRange,
  compareVersions,
  consoleRange,
  formatRange,
  formatVersion,
  inRange,
  judgeClient,
  judgeConsole,
  LINES_TOGETHER_FROM,
  parseRange,
  parseVersion,
  userAgentOf,
} from "./compat.js";

const v = (text: string) => {
  const parsed = parseVersion(text);
  if (parsed === undefined) {
    throw new Error(`not a version: ${text}`);
  }
  return parsed;
};

describe("versions", () => {
  it("parses x.y.z and nothing else", () => {
    expect(parseVersion("0.1.18")).toEqual({ major: 0, minor: 1, patch: 18 });
    expect(formatVersion(v("12.345.6789"))).toBe("12.345.6789");
    for (const bad of [
      "",
      "1",
      "1.2",
      "1.2.3.4",
      "01.2.3",
      "1.2.3-beta.1",
      "1.2.3+build",
      "v1.2.3",
      " 1.2.3",
      "1234567890.0.0",
      "1.2.3".padEnd(40, "0"),
      "x.y.z",
    ]) {
      expect(parseVersion(bad), bad).toBeUndefined();
    }
    expect(parseVersion(undefined)).toBeUndefined();
    expect(parseVersion(null)).toBeUndefined();
  });

  it("orders by major, then minor, then patch", () => {
    expect(compareVersions(v("0.1.18"), v("0.1.18"))).toBe(0);
    expect(compareVersions(v("0.1.9"), v("0.1.18"))).toBeLessThan(0);
    expect(compareVersions(v("0.2.0"), v("0.1.18"))).toBeGreaterThan(0);
    expect(compareVersions(v("1.0.0"), v("0.9.9"))).toBeGreaterThan(0);
  });

  it("spells and reads a range as npm does", () => {
    const range = { atLeast: v("0.1.18"), below: v("0.2.0") };
    expect(formatRange(range)).toBe(">=0.1.18 <0.2.0");
    expect(parseRange(">=0.1.18 <0.2.0")).toEqual(range);
    expect(inRange(v("0.1.18"), range)).toBe(true);
    expect(inRange(v("0.1.99"), range)).toBe(true);
    expect(inRange(v("0.1.17"), range)).toBe(false);
    expect(inRange(v("0.2.0"), range)).toBe(false);
    for (const bad of ["", "^0.1.18", ">=0.1.18", ">=0.2.0 <0.1.0", ">=a <b", ">=0.1.18  <0.2.0"]) {
      expect(parseRange(bad), bad).toBeUndefined();
    }
  });
});

describe("the common rule", () => {
  it("before 0.9.0 takes the line alone, as a version of then did", () => {
    expect(formatRange(commonRange(v("0.1.18")))).toBe(">=0.1.0 <0.2.0");
    expect(formatRange(commonRange(v("0.0.0")))).toBe(">=0.0.0 <0.1.0");
    expect(formatRange(commonRange(v("0.8.3")))).toBe(">=0.8.0 <0.9.0");
  });

  it("from 0.9.0 takes the line before, its own and the line after, and nothing before 0.9.0", () => {
    expect(LINES_TOGETHER_FROM).toBe("0.9.0");
    // The first line of the rule has no line before it that is taken.
    expect(formatRange(commonRange(v("0.9.0")))).toBe(">=0.9.0 <0.11.0");
    expect(formatRange(commonRange(v("0.9.7")))).toBe(">=0.9.0 <0.11.0");
    expect(formatRange(commonRange(v("0.10.2")))).toBe(">=0.9.0 <0.12.0");
    expect(formatRange(commonRange(v("0.11.0")))).toBe(">=0.10.0 <0.13.0");
    expect(formatRange(commonRange(v("0.24.5")))).toBe(">=0.23.0 <0.26.0");
  });

  it("stays within a major: a line next to another is of the same one", () => {
    expect(formatRange(commonRange(v("1.4.2")))).toBe(">=1.3.0 <1.6.0");
    expect(formatRange(commonRange(v("1.0.0")))).toBe(">=1.0.0 <1.2.0");
    expect(formatRange(commonRange(v("2.0.5")))).toBe(">=2.0.0 <2.2.0");
  });

  it("is one rule for both sides: a console takes a command exactly where the command works with the console", () => {
    const versions = ["0.8.3", "0.9.0", "0.9.4", "0.10.0", "0.10.6", "0.11.1", "0.12.0", "1.0.0"];
    for (const server of versions) {
      for (const command of versions) {
        const taken = inRange(v(command), commonRange(v(server)));
        const works = inRange(v(server), commonRange(v(command)));
        expect(taken, `console ${server}, command ${command}`).toBe(works);
        // A version before the rule goes with no version from the rule on, whichever side it is.
        if ((server === "0.8.3") !== (command === "0.8.3")) {
          expect(taken, `console ${server}, command ${command}`).toBe(false);
        }
      }
    }
  });

  it("is narrowed by the policy's floor only where the floor is within it", () => {
    // The floors on both sides: the 0.4 line was adopted whole (ADR-0034, ADR-0038), the plugins
    // raised them to 0.4.2, where every event gained the plugin that caused it and eight kinds, and
    // the reporting line raised the console's to 0.4.4, where the event person.manager_changed came,
    // the work email to 0.4.5, where person.email_changed came. The 0.5 line was adopted whole
    // too, and with it came the agent accounts, once for their whole plan (ADR-0084): the events
    // person.updated and agent.state_changed, a claim that answers a session, and everything a
    // runner asks of a console, so that both sides begin the line together. The 0.6 line was
    // adopted the same way: a line is where the two go together (ADR-0038), so its first version
    // is the floor of both until a release within it moves one. Who is in raised the console's
    // to 0.6.8, where the event workspace.directory_changed came (ADR-0243), a version that was
    // never released: the 0.7 line was adopted before it, whole as the lines before, and both
    // floors began it at its first version. The 0.8 line was adopted the same way, and a
    // conversation an agent account follows (ADR-0323) raised both to 0.8.1: a command of before
    // lists such a row as a conversation left out, and a console of before keeps none. The event
    // plugin.notified (ADR-0337) raised the console's to 0.8.2, the last a kind of event raises: a
    // command from there on reads a kind as a word. The 0.9 line, the first of the beta, was
    // adopted whole as the lines before, and it is the last adopted so: from it on a line next to
    // another goes with it, and a floor moves at a line's first release or with the mend of a
    // fault (docs/specs/stability.md).
    expect(CLIENT_POLICY).toEqual({ atLeast: "0.9.0" });
    expect(CONSOLE_AT_LEAST).toBe("0.9.0");
    // A floor in the line before is within the rule from 0.9.0 on, and narrows it.
    expect(formatRange(clientRange(v("0.10.1"), { atLeast: "0.9.4" }))).toBe(">=0.9.4 <0.12.0");
    expect(formatRange(clientRange(v("0.10.1")))).toBe(">=0.9.0 <0.12.0");
    expect(formatRange(clientRange(v("0.9.3")))).toBe(">=0.9.0 <0.11.0");
    expect(formatRange(clientRange(v("1.4.2"), { atLeast: "1.4.1" }))).toBe(">=1.4.1 <1.6.0");
    expect(formatRange(clientRange(v("1.4.2"), { atLeast: "1.2.0" }))).toBe(">=1.3.0 <1.6.0");
    expect(formatRange(clientRange(v("1.4.2"), { atLeast: "1.6.0" }))).toBe(">=1.3.0 <1.6.0");
    expect(formatRange(clientRange(v("1.4.2"), { atLeast: "nonsense" }))).toBe(">=1.3.0 <1.6.0");
    expect(formatRange(clientRange(v("0.1.18"), { atLeast: "0.1.20" }))).toBe(">=0.1.20 <0.2.0");
    expect(formatRange(clientRange(v("0.1.18"), { atLeast: "0.0.5" }))).toBe(">=0.1.0 <0.2.0");
  });
});

describe("judging a command", () => {
  it("before 0.9.0 takes the console's line, and refuses another minor (ADR-0038)", () => {
    const server = v("0.1.18");
    expect(judgeClient(v("0.1.18"), server).verdict).toBe("current");
    expect(judgeClient(v("0.1.19"), server).verdict).toBe("ahead");
    expect(judgeClient(v("0.1.17"), server).verdict).toBe("behind");
    expect(judgeClient(v("0.1.0"), server).verdict).toBe("behind");
    expect(judgeClient(v("0.2.0"), server).verdict).toBe("too_new");
    expect(judgeClient(v("0.0.9"), server).verdict).toBe("outdated");
    expect(judgeClient(v("1.0.0"), server).verdict).toBe("too_new");
    expect(formatRange(judgeClient(v("0.1.17"), server).range)).toBe(">=0.1.0 <0.2.0");
    // The floor of the console's policy, where it is within the line.
    expect(judgeClient(v("0.3.1"), v("0.3.4"), { atLeast: "0.3.2" }).verdict).toBe("outdated");
    expect(judgeClient(v("0.3.2"), v("0.3.4"), { atLeast: "0.3.2" }).verdict).toBe("behind");
    // A console of before the rule, judged as it judged: a command of another line is refused.
    expect(judgeClient(v("0.7.4"), v("0.8.3")).verdict).toBe("outdated");
    expect(judgeClient(v("0.8.2"), v("0.8.3")).verdict).toBe("behind");
    expect(judgeClient(v("0.9.0"), v("0.8.3")).verdict).toBe("too_new");
    expect(formatRange(judgeClient(v("0.8.2"), v("0.8.3")).range)).toBe(">=0.8.0 <0.9.0");
  });

  it("from 0.9.0 answers a command of a line next to the console's, and none of before 0.9.0", () => {
    // The console's own policy, at the first line of the rule: every command of 0.8 is refused.
    expect(judgeClient(v("0.8.3"), v("0.9.0")).verdict).toBe("outdated");
    expect(judgeClient(v("0.8.99"), v("0.9.5")).verdict).toBe("outdated");
    expect(judgeClient(v("0.9.0"), v("0.9.0")).verdict).toBe("current");
    expect(judgeClient(v("0.9.0"), v("0.9.5")).verdict).toBe("behind");
    // A command of the line after is answered, and so is one of the line before.
    expect(judgeClient(v("0.10.3"), v("0.9.5")).verdict).toBe("ahead");
    expect(judgeClient(v("0.9.0"), v("0.10.0")).verdict).toBe("behind");
    expect(judgeClient(v("0.9.9"), v("0.10.2")).verdict).toBe("behind");
    expect(judgeClient(v("0.11.4"), v("0.10.2")).verdict).toBe("ahead");
    // Two lines apart, either way, is refused.
    expect(judgeClient(v("0.11.0"), v("0.9.5")).verdict).toBe("too_new");
    expect(judgeClient(v("0.9.9"), v("0.11.0")).verdict).toBe("outdated");
    expect(judgeClient(v("1.0.0"), v("0.9.5")).verdict).toBe("too_new");
    expect(formatRange(judgeClient(v("0.9.0"), v("0.10.0")).range)).toBe(">=0.9.0 <0.12.0");
    // A line's first release that takes something away raises the floor into the line before.
    const raised = { atLeast: "0.9.4" };
    expect(judgeClient(v("0.9.3"), v("0.10.0"), raised).verdict).toBe("outdated");
    expect(judgeClient(v("0.9.4"), v("0.10.0"), raised).verdict).toBe("behind");
  });

  it("from 1.0 answers a minor within one and refuses the rest, a command of another major among it", () => {
    const server = v("1.4.2");
    expect(judgeClient(v("1.4.2"), server).verdict).toBe("current");
    expect(judgeClient(v("1.4.0"), server).verdict).toBe("behind");
    expect(judgeClient(v("1.3.9"), server).verdict).toBe("behind");
    expect(judgeClient(v("1.5.0"), server).verdict).toBe("ahead");
    expect(judgeClient(v("1.2.99"), server).verdict).toBe("outdated");
    expect(judgeClient(v("1.6.0"), server).verdict).toBe("too_new");
    expect(judgeClient(v("2.0.0"), server).verdict).toBe("too_new");
    expect(judgeClient(v("0.9.0"), v("1.0.0")).verdict).toBe("outdated");
  });

  it("refuses what the policy refuses, and takes its floor", () => {
    const policy = { atLeast: "1.4.1", refused: ["1.4.1", "1.5.3", "garbage"] };
    expect(judgeClient(v("1.4.0"), v("1.4.2"), policy).verdict).toBe("outdated");
    expect(judgeClient(v("1.4.1"), v("1.4.2"), policy).verdict).toBe("outdated");
    expect(judgeClient(v("1.5.3"), v("1.4.2"), policy).verdict).toBe("too_new");
    expect(judgeClient(v("1.5.2"), v("1.4.2"), policy).verdict).toBe("ahead");
  });
});

describe("judging a console (ADR-0038)", () => {
  it("works with the command's line from the command's floor on, and refuses an older console itself", () => {
    const command = v("0.3.5");
    expect(judgeConsole(v("0.3.5"), command, "0.3.2").verdict).toBe("current");
    expect(judgeConsole(v("0.3.2"), command, "0.3.2").verdict).toBe("behind");
    expect(judgeConsole(v("0.3.9"), command, "0.3.2").verdict).toBe("ahead");
    expect(judgeConsole(v("0.3.1"), command, "0.3.2").verdict).toBe("outdated");
    expect(judgeConsole(v("0.2.9"), command, "0.3.2").verdict).toBe("outdated");
    expect(judgeConsole(v("0.4.0"), command, "0.3.2").verdict).toBe("too_new");
    expect(formatRange(consoleRange(command, "0.3.2"))).toBe(">=0.3.2 <0.4.0");
    // A floor outside the line is no floor; from 1.0 the line is a minor either way.
    expect(formatRange(consoleRange(command, "0.2.0"))).toBe(">=0.3.0 <0.4.0");
    expect(judgeConsole(v("1.3.0"), v("1.4.2"), "1.0.0").verdict).toBe("behind");
    expect(judgeConsole(v("1.6.0"), v("1.4.2"), "1.0.0").verdict).toBe("too_new");
    expect(judgeConsole(v("1.2.0"), v("1.4.2"), "1.0.0").verdict).toBe("outdated");
  });

  it("from 0.9.0 works with a console of a line next to the command's, and none of before 0.9.0", () => {
    // The command's own floor, at the first line of the rule: a console of 0.8 is refused by it.
    expect(judgeConsole(v("0.8.3"), v("0.9.0")).verdict).toBe("outdated");
    expect(judgeConsole(v("0.9.0"), v("0.9.2")).verdict).toBe("behind");
    // A console that moved to the next line, and one that moved back from it.
    expect(judgeConsole(v("0.10.0"), v("0.9.2")).verdict).toBe("ahead");
    expect(judgeConsole(v("0.9.6"), v("0.10.1")).verdict).toBe("behind");
    expect(judgeConsole(v("0.11.0"), v("0.9.2")).verdict).toBe("too_new");
    expect(judgeConsole(v("0.9.6"), v("0.11.0")).verdict).toBe("outdated");
    expect(formatRange(consoleRange(v("0.10.1")))).toBe(">=0.9.0 <0.12.0");
    // A command whose line took something away works with the line before from the release
    // that had what it asks for.
    expect(judgeConsole(v("0.9.3"), v("0.10.1"), "0.9.4").verdict).toBe("outdated");
    expect(judgeConsole(v("0.9.4"), v("0.10.1"), "0.9.4").verdict).toBe("behind");
  });
});

describe("the user-agent", () => {
  it("names the command and where it runs, and reads it back", () => {
    expect(userAgentOf("0.1.18")).toBe("skillcdn-console/0.1.18");
    expect(userAgentOf("0.1.18", "cli; node 24.11.0; win32")).toBe(
      "skillcdn-console/0.1.18 (cli; node 24.11.0; win32)",
    );
    expect(clientVersionOf(userAgentOf("0.1.18", "cli; node 24.11.0; win32"))).toEqual(v("0.1.18"));
    expect(clientVersionOf("Mozilla/5.0 skillcdn-console/0.1.18 other/1")).toEqual(v("0.1.18"));
  });

  it("keeps a comment to what a comment may hold", () => {
    expect(userAgentOf("0.1.18", "a (b) \\ c\u0000\n")).toBe("skillcdn-console/0.1.18 (a b  c)");
    expect(userAgentOf("0.1.18", "   ")).toBe("skillcdn-console/0.1.18");
  });

  it("reads nothing from any other client, or from a token that is not a version", () => {
    for (const other of [
      undefined,
      null,
      "",
      "node",
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
      "skillcdn-console/latest",
      "skillcdn-console/0.1",
      "skillcdn-console/0.1.18.1",
      "skillcdn-console/0.1.18-beta",
      "notskillcdn-console/0.1.18",
      "skillcdn-console/1234567890.0.0",
      `${"x".repeat(600)} skillcdn-console/0.1.18`,
    ]) {
      expect(clientVersionOf(other), String(other)).toBeUndefined();
    }
  });
});
