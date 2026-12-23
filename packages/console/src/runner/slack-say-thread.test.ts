import { describe, expect, it } from "vitest";
import { slack } from "./slack.js";
import { fakeHost } from "./testing/slack.js";

// The `slack` wake source: a thread is opened by no name there (ADR-0326).

describe("the slack wake source, asked to open a thread by a name", () => {
  const say = (more: { readonly thread?: string; readonly private?: boolean }) => {
    const at = fakeHost({ member: "xoxp-not-a-real-token", read: () => ({ ok: true }) });
    const asked: string[] = [];
    const said = slack.say?.(
      {
        ...at.host,
        fetch: (url, init) => {
          asked.push(url);
          return at.host.fetch(url, init);
        },
        secret: (name) => {
          asked.push(name);
          return at.host.secret(name);
        },
      },
      "G0TEAM:1762800600.000100",
      { words: "On it.", now: 1_762_801_000_000, signal: new AbortController().signal, ...more },
    );
    return { said, asked };
  };

  it("sends nothing, and says that a reply is the thread there", async () => {
    for (const more of [{ thread: "The write-up" }, { thread: "" }, { private: true }]) {
      const { said, asked } = say(more);
      expect(await said).toEqual({
        sent: false,
        why: "no_threads",
        says: "at Slack a reply is the thread: send to the message, as slack:<conversation>:<its moment>, without --thread.",
      });
      // Before the token is read, and before Slack is asked anything.
      expect(asked).toEqual([]);
    }
  });

  it("sends as it always did where no thread is asked for", async () => {
    const { said, asked } = say({});
    expect(await said).not.toMatchObject({ why: "no_threads" });
    expect(asked.length).toBeGreaterThan(0);
  });
});
