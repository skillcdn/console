import { describe, expect } from "vitest";
import { createAcpDriver } from "./acp.js";
import type { DriverHost } from "./registry.js";
import { fakeChild } from "./testing/child.js";
import { it, type Made, type Over, ownClock, until } from "./testing/runner.js";

// The runner over the `acp` driver as it ships, with an agent the test speaks for: what becomes
// of a message where a session is stopped before its agent was prompted with it. The protocol
// has no word for a message taken, so the driver says it as it prompts, and says it of none it
// prompts no more.

ownClock();

type Json = Record<string, unknown>;

const RESULTS: Readonly<Record<string, Json>> = {
  initialize: { protocolVersion: 1, agentCapabilities: {}, authMethods: [] },
  "session/new": { sessionId: "sess-1" },
  "session/prompt": { stopReason: "end_turn" },
};

/**
 * An agent whose first session is slow at one thing, opening or its turn: it is asked to end
 * meanwhile, answers that all the same once its input is closed, and ends a moment later, as a
 * process has some seconds to. Its other sessions answer at once.
 */
function agentSlowAt(method: "session/new" | "session/prompt") {
  /** What each session was prompted with, the ones that took nothing among them. */
  const sessions: { readonly prompts: string[]; slow: boolean }[] = [];
  let asked = false;
  const spawn: DriverHost["spawn"] = () => {
    const mine = { prompts: [] as string[], slow: false };
    // The first process is asked what the agent offers, and is no session.
    const first = asked && sessions.length === 0;
    if (asked) {
      sessions.push(mine);
    }
    asked = true;
    let late: Json | undefined;
    let closed = false;
    const answers = (line: Json): void =>
      agent.says({ jsonrpc: "2.0", id: line.id, result: RESULTS[String(line.method)] ?? {} });
    const agent = fakeChild({
      written: (text) => {
        if (closed) {
          // Written to an input nobody reads any more.
          return;
        }
        const line = JSON.parse(text) as Json;
        if (line.method === "session/prompt") {
          mine.prompts.push(text);
        }
        if (first && line.method === method) {
          late = line;
          mine.slow = true;
        } else if (line.id !== undefined) {
          answers(line);
        }
      },
      closed: () => {
        closed = true;
        if (late !== undefined) {
          answers(late);
        }
        setTimeout(() => agent.exits(0), 30);
      },
    });
    return agent.child;
  };
  const driver = createAcpDriver({ spawn, cwd: "/home/mira/desk", command: "lathe" });
  return { driver, sessions };
}

/** The first session of the console the tests speak for. */
const FIRST = "0199c4d8-0000-7000-8000-000000000001";

type Setup = (over: Over) => Made;

/** A runner whose first session is asked to end while its agent is slow: at opening, or at a turn with a second message waiting for its end. */
async function slowAt(setup: Setup, method: Parameters<typeof agentSlowAt>[0]) {
  const agent = agentSlowAt(method);
  const made = setup({ ships: agent.driver });
  made.console.signal({ text: "Build it." });
  await until("the agent to be slow", () => agent.sessions[0]?.slow === true);
  if (method === "session/prompt") {
    await until("the first message to be taken", () => made.saved.at(-1)?.delivered === 1);
    made.console.signal({ text: "And test it." });
    await until("the second message", () => `${made.saved.at(-1)?.atWork?.signals}` === "1,2");
  }
  /** What the first session's record holds of a message, by its number. */
  const recorded = (signal: number) =>
    (made.console.kept.get(FIRST) ?? []).filter((event) => event.data?.signal === signal);
  return { agent, made, recorded };
}
const sentAgain = (signal: number): string =>
  `status: The session ended before the product took what it was sent: #${signal}. It is sent again.`;

describe.concurrent("a message that waited as its session was stopped, of an agent over the protocol", () => {
  it("is the next session's where a restart ended the one that was opening", async ({ setup }) => {
    const { agent, made } = await slowAt(setup, "session/new");
    made.console.signal({ kind: "restart", text: "" });
    await until("the next session's prompt", () => agent.sessions[1]?.prompts.length === 1);
    expect(agent.sessions[1]?.prompts[0]).toContain("Build it.");
    expect(agent.sessions[0]?.prompts).toEqual([]);
    await until("the record", () => made.console.ended.length === 1);
    expect(made.console.record()).toContain(sentAgain(1));
  });

  it("is on the record as never read where a restart ended the one it waited in for a turn's end", async ({
    setup,
  }) => {
    const { agent, made, recorded } = await slowAt(setup, "session/prompt");
    made.console.signal({ kind: "restart", text: "" });
    await until("the end of the session", () => made.console.ended.length === 1);
    expect(agent.sessions[0]?.prompts).toHaveLength(1);
    expect(recorded(2)).toEqual([
      expect.objectContaining({
        text: "And test it.",
        data: expect.objectContaining({ unread: true }),
      }),
    ]);
    // The first was the turn's, and is read.
    expect(recorded(1)[0]?.data).not.toHaveProperty("unread");
  });

  it.for([
    ["was opening", "session/new", 0],
    ["had a turn under way", "session/prompt", 1],
  ] as const)(
    "is the console's to send again where the runner itself ended as its session %s",
    async ([, method, delivered], { setup }) => {
      const { agent, made } = await slowAt(setup, method);
      made.runner.stop();
      await made.done;
      expect(agent.sessions.map(({ prompts }) => prompts.length)).toEqual([delivered]);
      expect(made.saved.at(-1)?.delivered).toBe(delivered);
      expect(made.console.record()).toContain(sentAgain(delivered + 1));
    },
  );
});
