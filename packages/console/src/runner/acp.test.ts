import { describe, expect, it } from "vitest";
import { acpMode, createAcpDriver } from "./acp.js";
import { parseRunnerConfig } from "./config.js";
import type { DriverHost } from "./registry.js";
import { eventOf, fakeChild } from "./testing/child.js";
import { ownClock } from "./testing/runner.js";
import type { DriverEvent, DriverSession, StartOptions } from "./types.js";

// The `acp` driver against an agent that is not there: a child whose answers the test writes, in
// the shapes the protocol's documentation gives (version 1), with every id invented.

ownClock();

type Json = Record<string, unknown>;

/** An agent the test speaks for: what it was started with, what it was sent, and how it answers. */
function fakeAgent(
  answers: (message: Json, agent: { says(...lines: Json[]): void }) => void,
  started: { command: string; args: readonly string[]; cwd: string } = {
    command: "",
    args: [],
    cwd: "",
  },
) {
  const sent: Json[] = [];
  const fake = fakeChild({
    written: (line) => {
      const message = JSON.parse(line) as Json;
      sent.push(message);
      answers(message, { says });
    },
    // An agent whose input closes ends, as a well-behaved one does.
    closed: () => fake.exits(0),
    signalled: (signal) => fake.exits(null, signal),
  });
  const says = (...lines: Json[]) =>
    fake.says(...lines.map((line) => ({ jsonrpc: "2.0", ...line })));
  return {
    ...fake,
    started,
    sent,
    says,
    /** The requests and notifications sent under a method, in order. */
    of: (method: string) => sent.filter((message) => message.method === method),
  };
}

const INITIALIZED = {
  protocolVersion: 1,
  agentCapabilities: {
    loadSession: true,
    promptCapabilities: { image: true },
  },
  agentInfo: { name: "lathe", title: "Lathe", version: "2.3.1" },
  authMethods: [],
};
const CONFIG = [
  {
    id: "model",
    name: "Model",
    category: "model",
    type: "select",
    currentValue: "lathe-small",
    options: [
      { value: "lathe-small", name: "Small" },
      { value: "lathe-large", name: "Large" },
    ],
  },
  {
    id: "thinking",
    name: "Thinking",
    category: "thought_level",
    type: "select",
    currentValue: "low",
    options: [
      {
        group: "levels",
        name: "Levels",
        options: [
          { value: "low", name: "Low" },
          { value: "high", name: "High" },
        ],
      },
    ],
  },
];
const update = (sessionUpdate: string, more: Json): Json => ({
  method: "session/update",
  params: { sessionId: "sess-1", update: { sessionUpdate, ...more } },
});
const text = (words: string): Json => ({ type: "text", text: words });

/** An agent that opens a session and answers a prompt as the test says. */
function agentThat(
  over: {
    initialized?: Json;
    opened?: Json;
    prompt?: (message: Json, agent: { says(...lines: Json[]): void }) => void;
    /** What it answers a method of its own, in the place of its usual answer: a result or an error. */
    answers?: Readonly<Record<string, Json>>;
    other?: (message: Json, agent: { says(...lines: Json[]): void }) => boolean;
  } = {},
) {
  /** What was chosen in this session, by the choice's id. */
  const chosen = new Map<string, string>();
  return fakeAgent((message, agent) => {
    if (over.other?.(message, agent) === true) {
      return;
    }
    const answer = over.answers?.[String(message.method)];
    if (answer !== undefined) {
      agent.says({ id: message.id, ...answer });
      return;
    }
    switch (message.method) {
      case "initialize":
        agent.says({ id: message.id, result: over.initialized ?? INITIALIZED });
        return;
      case "session/new":
        agent.says({
          id: message.id,
          result: over.opened ?? { sessionId: "sess-1", configOptions: CONFIG },
        });
        return;
      case "session/set_config_option": {
        const params = message.params as { configId: string; value: string };
        chosen.set(params.configId, params.value);
        agent.says({
          id: message.id,
          result: {
            // The whole list as it stands now, as the protocol has an agent answer.
            configOptions: CONFIG.map((option) => ({
              ...option,
              currentValue: chosen.get(option.id) ?? option.currentValue,
            })),
          },
        });
        return;
      }
      case "session/prompt":
        if (over.prompt === undefined) {
          agent.says({ id: message.id, result: { stopReason: "end_turn" } });
        } else {
          over.prompt(message, agent);
        }
        return;
      default:
        return;
    }
  });
}

const OPTIONS: StartOptions = {
  cwd: "/home/mira/desk",
  env: {},
  model: null,
  effort: null,
  resume: undefined,
};

function driverFor(
  agent: ReturnType<typeof fakeAgent>,
  version?: string,
  setMs?: number,
  machine: Partial<DriverHost> = {},
) {
  return createAcpDriver({
    ...machine,
    version,
    ...(setMs === undefined ? {} : { timing: { setMs } }),
    spawn: (command, args, options) => {
      agent.started.command = command;
      agent.started.args = args;
      agent.started.cwd = options.cwd;
      return agent.child;
    },
    cwd: "/home/mira/desk",
    command: "lathe",
    args: ["--acp"],
  });
}

/** What a session says, read until one of a kind comes, or it ends. */
/** How many messages the sessions read so far said were taken. */
const taken = { count: 0 };
async function until(
  session: DriverSession,
  seen: DriverEvent[],
  stop: (event: DriverEvent) => boolean,
): Promise<DriverEvent[]> {
  const reader = session.events[Symbol.asyncIterator]();
  for (;;) {
    const next = await reader.next();
    if (next.done === true) {
      return seen;
    }
    // That a message was taken is told apart from the blocks, which the tests read in order.
    if (next.value.type === "taken") {
      taken.count += 1;
      continue;
    }
    seen.push(next.value);
    if (stop(next.value)) {
      return seen;
    }
  }
}
const isType = (type: DriverEvent["type"]) => (event: DriverEvent) => event.type === type;
const message = (words: string, priority: "now" | "next" = "next") => ({
  text: words,
  images: [],
  priority,
});

describe("the acp driver", () => {
  it("is the package's driver for whichever product speaks the protocol, started with the command the desk names", () => {
    const driver = driverFor(agentThat());
    expect(driver.name).toBe("acp");
    // A message waits for the turn or stops it; the rest is the agent's to offer.
    // It says a message taken as it hands it over, and vouches for no conversation that holds it.
    expect(driver.can).toEqual({ steer: false, images: true, resume: true, set: true });
    expect(driver.permissions).toEqual({
      modes: ["allow", "deny"],
      unattended: "allow",
      least: "deny",
    });
    expect([acpMode(undefined), acpMode("allow"), acpMode("deny"), acpMode("yolo")]).toEqual([
      "allow",
      "allow",
      "deny",
      "deny",
    ]);
    // The desk names the command and its words; a file that names too much is refused whole.
    expect(
      parseRunnerConfig('{"driver":"acp","product":{"command":"lathe","args":["--acp"]}}'),
    ).toMatchObject({
      ok: true,
      config: { driver: "acp", product: { command: "lathe", args: ["--acp"] } },
    });
    expect(parseRunnerConfig('{"product":{"command":"lathe"}}')).toMatchObject({
      ok: true,
      config: { product: { command: "lathe", args: [] } },
    });
    expect(parseRunnerConfig('{"product":{"command":""}}').ok).toBe(false);
    expect(parseRunnerConfig('{"product":{"args":["x"]}}').ok).toBe(false);
  });

  it("opens a session as the protocol's client, with no file and no terminal of its own, and says what runs", async () => {
    const agent = agentThat();
    const session = driverFor(agent).start(OPTIONS);
    const seen = await until(session, [], isType("running"));
    expect(agent.started).toEqual({ command: "lathe", args: ["--acp"], cwd: "/home/mira/desk" });
    expect(agent.sent[0]).toEqual({
      jsonrpc: "2.0",
      id: 0,
      method: "initialize",
      params: {
        protocolVersion: 1,
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          session: { notices: {}, compaction: {} },
        },
        // The protocol has a client say a version: none that this one was told is said as none.
        clientInfo: {
          name: "skillcdn-console-runner",
          title: "SkillCDN Console runner",
          version: "0.0.0",
        },
      },
    });
    expect(agent.sent[1]).toMatchObject({
      method: "session/new",
      params: { cwd: "/home/mira/desk", mcpServers: [] },
    });
    expect(seen).toEqual([
      { type: "conversation", id: "sess-1" },
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    await session.stop();
    expect(agent.ended()).toBe(true);
    expect(await until(session, [], isType("ended"))).toEqual([{ type: "ended", how: "exited" }]);
    // The command's own version, where the runner was told it.
    const told = agentThat();
    const versioned = driverFor(told, "0.5.0").start(OPTIONS);
    await until(versioned, [], isType("running"));
    expect(told.sent[0]).toMatchObject({ params: { clientInfo: { version: "0.5.0" } } });
    await versioned.stop();
  });

  it("waits a few seconds and no longer for an agent to take a choice in a running session, and says it was not taken", async () => {
    // An agent that answers nothing to the choice while it works.
    const agent = agentThat({
      other: (message) => message.method === "session/set_config_option",
    });
    const session = driverFor(agent, undefined, 30).start(OPTIONS);
    await until(session, [], isType("running"));
    const asked = Date.now();
    expect(await session.set({ model: "lathe-large" })).toBe(false);
    expect(Date.now() - asked).toBeLessThan(2000);
    expect(agent.of("session/set_config_option")).toHaveLength(1);
    await session.stop();
  });

  it("starts with the model and the effort chosen for it, where the agent offers them, and takes another in a running session", async () => {
    const agent = agentThat();
    const session = driverFor(agent).start({ ...OPTIONS, model: "lathe-large", effort: "high" });
    const seen = await until(session, [], isType("running"));
    expect(agent.of("session/set_config_option").map((one) => one.params)).toEqual([
      { sessionId: "sess-1", configId: "model", value: "lathe-large" },
      { sessionId: "sess-1", configId: "thinking", value: "high" },
    ]);
    expect(seen.at(-1)).toEqual({
      type: "running",
      model: "lathe-large",
      effort: "high",
      version: "2.3.1",
    });
    // In a running session: what it offers is taken, what it does not is said not to be.
    expect(await session.set({ model: "lathe-small" })).toBe(true);
    // What the session runs with from then on is said, as it was when it began.
    expect(await until(session, [], isType("running"))).toEqual([
      { type: "running", model: "lathe-small", effort: "high", version: "2.3.1" },
    ]);
    expect(await session.set({ effort: "high" })).toBe(true);
    expect(await session.set({ model: "another" })).toBe(false);
    expect(agent.of("session/set_config_option")).toHaveLength(3);
    // A choice the agent changes by itself is said too.
    agent.says(
      update("config_option_update", {
        configOptions: CONFIG.map((option) =>
          option.id === "thinking" ? { ...option, currentValue: "low" } : option,
        ),
      }),
    );
    expect(await until(session, [], isType("running"))).toEqual([
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    await session.stop();
    // And nothing where nothing changed: a level it had, a model it does not offer.
    expect(await until(session, [], isType("ended"))).toEqual([{ type: "ended", how: "exited" }]);
  });

  it("says what runs once the session is open, with the agent's version, where the agent says its choices as one is set", async () => {
    // As the adapter that puts Codex behind the protocol does when its mode is set (2.16.1).
    const agent = agentThat({
      other: (sent, one) => {
        if (sent.method === "session/set_config_option") {
          one.says(update("config_option_update", { configOptions: CONFIG }));
        }
        return false;
      },
    });
    const session = driverFor(agent).start({ ...OPTIONS, model: "lathe-large" });
    expect(await until(session, [], isType("running"))).toEqual([
      { type: "conversation", id: "sess-1" },
      { type: "running", model: "lathe-large", effort: "low", version: "2.3.1" },
    ]);
    await session.stop();
  });

  it("reads a turn as whole blocks: what the agent says and thinks in pieces, a tool call and what came back, a plan", async () => {
    const png = Buffer.from("a picture").toString("base64");
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says(
          update("user_message_chunk", { content: text("said back") }),
          update("agent_thought_chunk", { content: text("Let me ") }),
          update("agent_thought_chunk", { content: text("look.") }),
          update("agent_message_chunk", { content: text("I will ") }),
          update("agent_message_chunk", { content: text("list the desk.") }),
          update("plan", {
            entries: [
              { content: "List the desk", priority: "high", status: "in_progress" },
              { content: "Report", priority: "low", status: "pending" },
            ],
          }),
          update("tool_call", {
            toolCallId: "call-1",
            title: "List files",
            kind: "execute",
            status: "pending",
            rawInput: { command: "ls -la" },
          }),
          update("tool_call_update", { toolCallId: "call-1", status: "in_progress" }),
          update("tool_call_update", {
            toolCallId: "call-1",
            status: "completed",
            content: [
              { type: "content", content: text("README.md\nwork") },
              { type: "content", content: { type: "image", mimeType: "image/png", data: png } },
              { type: "diff", path: "/home/mira/desk/notes.md", oldText: null, newText: "x" },
            ],
          }),
          // Said again by an agent that repeats itself: the end of a call is said once.
          update("tool_call_update", { toolCallId: "call-1", status: "completed" }),
          update("usage_update", { used: 10, size: 100 }),
          update("agent_message_chunk", { content: text("Done.") }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("[#1] What is in the desk?"));
    const seen = await until(session, [], isType("turn_completed"));
    expect(agent.of("session/prompt").map((one) => one.params)).toEqual([
      { sessionId: "sess-1", prompt: [{ type: "text", text: "[#1] What is in the desk?" }] },
    ]);
    expect(seen.slice(2)).toEqual([
      eventOf("thinking", "Let me look."),
      eventOf("assistant", "I will list the desk."),
      eventOf("status", "The agent's plan:\n- [in_progress] List the desk\n- [pending] Report", {
        line: "plan",
      }),
      eventOf("tool_call", "List files\nls -la", { tool: "execute", id: "call-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "README.md\nwork\nWrote /home/mira/desk/notes.md",
        data: { id: "call-1", error: false },
        pictures: [
          { name: "tool-1-1.png", contentType: "image/png", bytes: Buffer.from("a picture") },
        ],
      },
      eventOf("assistant", "Done."),
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("answers what the agent asks leave for, since nobody is at a terminal: allowed once, or refused where the desk says so", async () => {
    const asking = (ids: { allow: string; reject: string } | undefined) =>
      agentThat({
        prompt: (asked, one) => {
          one.says(
            update("tool_call", { toolCallId: "call-1", title: "Remove a folder", kind: "delete" }),
            {
              id: "ask-1",
              method: "session/request_permission",
              params: {
                sessionId: "sess-1",
                toolCall: { toolCallId: "call-1", title: "Remove a folder" },
                options:
                  ids === undefined
                    ? []
                    : [
                        { optionId: "always", name: "Always", kind: "allow_always" },
                        { optionId: ids.allow, name: "Allow", kind: "allow_once" },
                        { optionId: ids.reject, name: "Reject", kind: "reject_once" },
                      ],
              },
            },
            // The agent goes on only once it was answered.
          );
          setTimeout(() => one.says({ id: asked.id, result: { stopReason: "end_turn" } }), 20);
        },
      });
    const answered = async (agent: ReturnType<typeof agentThat>, permissions?: string) => {
      const session = driverFor(agent).start({ ...OPTIONS, permissions });
      await session.send(message("Tidy up."));
      const seen = await until(session, [], isType("turn_completed"));
      await session.stop();
      return {
        answer: agent.sent.find((one) => one.id === "ask-1"),
        said: seen.filter((event) => event.type === "event" && event.kind === "permission"),
      };
    };
    const allowed = await answered(asking({ allow: "once", reject: "no" }));
    expect(allowed.answer).toEqual({
      jsonrpc: "2.0",
      id: "ask-1",
      result: { outcome: { outcome: "selected", optionId: "once" } },
    });
    expect(allowed.said).toEqual([
      eventOf("permission", "Allowed, with nobody at the terminal to ask.\nRemove a folder", {
        line: "leave_allowed",
        tool: "delete",
        answer: "allowed",
        id: "call-1",
      }),
    ]);
    const denied = await answered(asking({ allow: "once", reject: "no" }), "deny");
    expect(denied.answer?.result).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
    expect(denied.said[0]).toMatchObject({
      text: "Denied, with nobody at the terminal to ask.\nRemove a folder",
      data: { line: "leave_denied", answer: "denied" },
    });
    // A mode that is none of the driver's is the least of them.
    expect(
      (await answered(asking({ allow: "once", reject: "no" }), "yolo")).answer?.result,
    ).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
    // An agent that offers no way to answer is told that it was not.
    const none = await answered(asking(undefined));
    expect(none.answer?.result).toEqual({ outcome: { outcome: "cancelled" } });
    expect(none.said[0]).toMatchObject({ data: { answer: "cancelled" } });
  });

  it("runs the agent in a mode of its own where the desk names one, or where the driver knows the agent's mode for a run nobody attends, and refuses what it still asks", async () => {
    const MODE = {
      id: "mode",
      name: "Mode",
      category: "mode",
      type: "select",
      currentValue: "read-only",
      options: [
        { value: "read-only", name: "Read-only" },
        { value: "agent", name: "Auto review" },
        { value: "full", name: "Full access" },
      ],
    };
    /** An agent with modes of its own, which asks leave once in its turn. */
    const moded = (over: { title?: string; opened?: Json; refuses?: string } = {}) => {
      let prompt: unknown;
      return agentThat({
        initialized: {
          ...INITIALIZED,
          agentInfo: { name: "an-agent", title: over.title ?? "Lathe", version: "1.0.0" },
        },
        opened: over.opened ?? { sessionId: "sess-1", configOptions: [MODE] },
        prompt: (asked, one) => {
          prompt = asked.id;
          one.says({
            id: "leave-1",
            method: "session/request_permission",
            params: {
              sessionId: "sess-1",
              toolCall: { toolCallId: "call-1", title: "Remove the desk" },
              options: [
                { optionId: "yes", name: "Allow", kind: "allow_once" },
                { optionId: "no", name: "Decline", kind: "reject_once" },
              ],
            },
          });
        },
        other: (sent, one) => {
          if (over.refuses !== undefined && sent.method === "session/set_config_option") {
            one.says({ id: sent.id, error: { code: -32000, message: over.refuses } });
            return true;
          }
          if (sent.method === "session/set_mode") {
            one.says({ id: sent.id, result: {} });
            return true;
          }
          if (sent.id === "leave-1") {
            one.says({ id: prompt, result: { stopReason: "end_turn" } });
            return true;
          }
          return false;
        },
      });
    };
    const answerOf = async (agent: ReturnType<typeof fakeAgent>, permissions?: string) => {
      const session = driverFor(agent).start({ ...OPTIONS, permissions });
      await session.send(message("Tidy up."));
      const seen = await until(session, [], isType("turn_completed"));
      await session.stop();
      return {
        seen,
        answered: agent.sent.find((one) => one.id === "leave-1")?.result,
        set: agent.of("session/set_config_option").map((one) => one.params),
      };
    };

    // The desk names one of the agent's modes: the agent is put in it, and what it still asks
    // is refused, since the mode is what it may do with nobody there.
    const named = await answerOf(moded(), "agent");
    expect(named.set).toEqual([{ sessionId: "sess-1", configId: "mode", value: "agent" }]);
    expect(named.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });

    // An agent the driver does not know, and no mode named: its own mode, and allowed once.
    const unknown = await answerOf(moded());
    expect(unknown.set).toEqual([]);
    expect(unknown.answered).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });

    // The driver's own two words leave the agent's mode as it is.
    const refused = await answerOf(moded(), "deny");
    expect(refused.set).toEqual([]);
    expect(refused.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });

    // An agent the driver was run against is put in the mode it has for a run nobody attends.
    const known = await answerOf(moded({ title: "Codex" }));
    expect(known.set).toEqual([{ sessionId: "sess-1", configId: "mode", value: "agent" }]);
    expect(known.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
    // Where the desk says to allow, that is what the desk says.
    const allowed = await answerOf(moded({ title: "Codex" }), "allow");
    expect(allowed.set).toEqual([]);
    expect(allowed.answered).toEqual({ outcome: { outcome: "selected", optionId: "yes" } });

    // An agent that refuses its own mode runs in the one it has, and is allowed nothing it asks.
    const unwilling = await answerOf(moded({ refuses: "not today" }), "agent");
    expect(unwilling.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
    expect(unwilling.seen[0]).toEqual(
      eventOf(
        "status",
        "The agent did not take the mode agent: it runs in its own, and what it asks leave for is refused.\nnot today",
        { line: "own_mode", asked: "agent" },
      ),
    );
    // One that is in the mode already is not asked to change it.
    const already = await answerOf(moded(), "read-only");
    expect(already.set).toEqual([]);
    expect(already.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });

    // A mode the agent does not offer is a mistake in the desk's file: said with what it
    // offers, and never read as leave to do more.
    const mistaken = await answerOf(moded(), "yolo");
    expect(mistaken.set).toEqual([]);
    expect(mistaken.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
    expect(mistaken.seen[0]).toEqual(
      eventOf(
        "status",
        "runner.json names the mode yolo, which this agent does not offer (it offers read-only, agent, full): it runs in its own, and what it asks leave for is refused.",
        { line: "own_mode", asked: "yolo", offered: false, offers: "read-only, agent, full" },
      ),
    );

    // An agent that says its modes as the session's own is set by the method for them.
    const older = moded({
      opened: {
        sessionId: "sess-1",
        modes: {
          currentModeId: "ask",
          availableModes: [
            { id: "ask", name: "Ask" },
            { id: "auto", name: "Auto" },
          ],
        },
      },
    });
    const byMode = await answerOf(older, "auto");
    expect(older.of("session/set_mode").map((one) => one.params)).toEqual([
      { sessionId: "sess-1", modeId: "auto" },
    ]);
    expect(byMode.answered).toEqual({ outcome: { outcome: "selected", optionId: "no" } });
  });

  it("says a call once what it was called with is known, where the agent opens it before its input is whole", async () => {
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says(
          // Opened with nothing in its input, and named by its kind: the command comes after.
          update("tool_call", {
            toolCallId: "call-1",
            name: "Bash",
            title: "Terminal",
            kind: "execute",
            status: "pending",
            rawInput: {},
          }),
          update("tool_call_update", {
            toolCallId: "call-1",
            title: "echo hi",
            rawInput: { command: "echo hi" },
          }),
          update("tool_call_update", {
            toolCallId: "call-1",
            status: "completed",
            content: [{ type: "content", content: text("hi") }],
          }),
          // One that is called with nothing is said at the next thing said of it.
          update("tool_call", {
            toolCallId: "call-2",
            name: "Clock",
            title: "Clock",
            rawInput: {},
          }),
          update("tool_call_update", { toolCallId: "call-2", status: "in_progress" }),
          update("agent_message_chunk", { content: text("It is noon.") }),
          update("tool_call_update", {
            toolCallId: "call-2",
            status: "completed",
            content: [{ type: "content", content: text("12:00") }],
          }),
          // One that is never said more of is said before what comes next, in its place.
          update("tool_call", {
            toolCallId: "call-3",
            name: "Sleep",
            title: "Sleep",
            rawInput: {},
          }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Say hi."));
    const seen = await until(session, [], isType("turn_completed"));
    expect(seen.slice(2)).toEqual([
      eventOf("tool_call", "echo hi", { tool: "Bash", id: "call-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "hi",
        data: { id: "call-1", error: false },
        pictures: [],
      },
      eventOf("tool_call", "Clock", { tool: "Clock", id: "call-2" }),
      eventOf("assistant", "It is noon."),
      {
        type: "event",
        kind: "tool_result",
        text: "12:00",
        data: { id: "call-2", error: false },
        pictures: [],
      },
      eventOf("tool_call", "Sleep", { tool: "Sleep", id: "call-3" }),
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("says a call with all it was called with, where the agent sends that a field at a time and makes calls together", async () => {
    // As the adapter that puts Claude Code behind the protocol sent them (0.118.1).
    const agent = agentThat({
      prompt: (asked, one) => {
        const opened = (toolCallId: string, name: string, title: string) =>
          update("tool_call", { toolCallId, name, title, status: "pending", rawInput: {} });
        const given = (toolCallId: string, rawInput: Json, title?: string) =>
          update("tool_call_update", {
            toolCallId,
            rawInput,
            ...(title === undefined ? {} : { title }),
          });
        const done = (toolCallId: string, words: string) =>
          update("tool_call_update", {
            toolCallId,
            status: "completed",
            content: [{ type: "content", content: text(words) }],
          });
        one.says(
          opened("write-1", "Write", "Preparing file…"),
          given("write-1", { file_path: "note.txt" }, "Write note.txt"),
          given("write-1", { file_path: "note.txt", content: "plum" }),
          opened("run-1", "Bash", "Terminal"),
          // Leave for the first is asked while the second is still being written.
          {
            id: "leave-1",
            method: "session/request_permission",
            params: {
              sessionId: "sess-1",
              toolCall: { toolCallId: "write-1", title: "Write note.txt", status: "pending" },
              options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }],
            },
          },
          given("run-1", { command: "echo done" }, "echo done"),
          done("write-1", "Written."),
          done("run-1", "done"),
          opened("page-1", "evaluate_script", "evaluate_script"),
          given("page-1", { pageId: 2 }),
          given("page-1", { pageId: 2, function: "() => document.title" }),
          done("page-1", "Lathe notes"),
          // One that runs on is said while it runs, once no more of its input comes.
          opened("wait-1", "wait_for", "wait_for"),
          given("wait-1", { pageId: 2 }),
          given("wait-1", { pageId: 2, text: "Ready" }),
        );
        setTimeout(() => {
          one.says(done("wait-1", "Ready"), {
            id: asked.id,
            result: { stopReason: "end_turn" },
          });
        }, 200);
      },
    });
    const session = driverFor(agent, undefined, undefined, { timing: { inputMs: 20 } }).start(
      OPTIONS,
    );
    await session.send(message("Look at the page."));
    const seen = await until(
      session,
      [],
      (event) =>
        event.type === "event" && event.kind === "tool_call" && event.data?.id === "wait-1",
    );
    const called = (event: DriverEvent) =>
      event.type === "event" ? [[event.kind, event.data?.id, event.text]] : [];
    expect(seen.flatMap(called)).toEqual([
      ["tool_call", "write-1", "Write note.txt"],
      ["permission", "write-1", "Allowed, with nobody at the terminal to ask.\nWrite note.txt"],
      ["tool_result", "write-1", "Written."],
      ["tool_call", "run-1", "echo done"],
      ["tool_result", "run-1", "done"],
      ["tool_call", "page-1", 'evaluate_script\n{"pageId":2,"function":"() => document.title"}'],
      ["tool_result", "page-1", "Lathe notes"],
      ["tool_call", "wait-1", 'wait_for\n{"pageId":2,"text":"Ready"}'],
    ]);
    // It was said while it ran: its end comes after, and says it no second time.
    expect((await until(session, [], isType("turn_completed"))).flatMap(called)).toEqual([
      ["tool_result", "wait-1", "Ready"],
    ]);
    await session.stop();
  });

  it("says a call opened under an id whose call is done as another call", async () => {
    // An agent that numbers its calls anew at every turn: the second is on the record as the first is.
    const agent = agentThat({
      prompt: (asked, one) => {
        const times = agent.of("session/prompt").length;
        one.says(
          update("tool_call", {
            toolCallId: "call-1",
            name: "Bash",
            title: `echo ${times}`,
            kind: "execute",
            rawInput: { command: `echo ${times}` },
          }),
          // Said again while it is open, it is the same call still.
          update("tool_call", {
            toolCallId: "call-1",
            name: "Bash",
            title: `echo ${times}`,
            kind: "execute",
            rawInput: { command: `echo ${times}` },
          }),
          update("tool_call_update", {
            toolCallId: "call-1",
            status: "completed",
            content: [{ type: "content", content: text(String(times)) }],
          }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Say one."));
    const first = await until(session, [], isType("turn_completed"));
    await session.send(message("Say two."));
    const second = await until(session, [], isType("turn_completed"));
    expect(first.slice(2)).toEqual([
      eventOf("tool_call", "echo 1", { tool: "Bash", id: "call-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "1",
        data: { id: "call-1", error: false },
        pictures: [],
      },
      { type: "turn_completed", messages: 1 },
    ]);
    expect(second).toEqual([
      eventOf("tool_call", "echo 2", { tool: "Bash", id: "call-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "2",
        data: { id: "call-1", error: false },
        pictures: [],
      },
      { type: "turn_completed", messages: 2 },
    ]);
    await session.stop();
  });

  it("offers the agent no file and no terminal, and says so where it asks for one", async () => {
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says({ id: 7, method: "fs/read_text_file", params: { path: "/etc/hosts" } });
        setTimeout(() => one.says({ id: asked.id, result: { stopReason: "end_turn" } }), 20);
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Read it."));
    await until(session, [], isType("turn_completed"));
    expect(agent.sent.find((one) => one.id === 7)).toEqual({
      jsonrpc: "2.0",
      id: 7,
      error: { code: -32601, message: "fs/read_text_file is not offered" },
    });
    await session.stop();
  });

  it("keeps a message that arrives in a turn for the turn after, and stops the turn for one that is to be read now", async () => {
    const prompts: Json[] = [];
    const agent = agentThat({
      prompt: (asked, one) => {
        prompts.push(asked);
        if (prompts.length > 1) {
          one.says({ id: asked.id, result: { stopReason: "end_turn" } });
        }
      },
      other: (sent, one) => {
        if (sent.method === "session/cancel") {
          one.says({ id: prompts[0]?.id, result: { stopReason: "cancelled" } });
          return true;
        }
        return false;
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    taken.count = 0;
    await session.send(message("First."));
    await until(session, [], isType("running"));
    // In the turn: one that waits, then one to be read now, which stops the turn.
    await session.send(message("Second."));
    expect(agent.of("session/cancel")).toEqual([]);
    await session.send(message("Third, now.", "now"));
    expect(agent.of("session/cancel").map((one) => one.params)).toEqual([{ sessionId: "sess-1" }]);
    // What waits is said taken when the agent is prompted with it, and not when it was sent.
    expect(taken.count).toBeLessThanOrEqual(1);
    const seen = await until(session, [], isType("turn_completed"));
    expect(taken.count).toBe(3);
    expect(seen).toEqual([
      eventOf("status", "The turn was stopped for a message.", {
        line: "turn_stopped_for_message",
      }),
      { type: "turn_completed", messages: 3 },
    ]);
    // What arrived together is one turn, each a block of its own; the agent is done after it.
    expect(prompts.map((one) => (one.params as { prompt: unknown }).prompt)).toEqual([
      [{ type: "text", text: "First." }],
      [
        { type: "text", text: "Second." },
        { type: "text", text: "Third, now." },
      ],
    ]);
    await session.stop();
  });

  it("stops the turn under way when it is interrupted, and nothing else", async () => {
    let turn: Json | undefined;
    const agent = agentThat({
      prompt: (asked) => {
        turn = asked;
      },
      other: (sent, one) => {
        if (sent.method === "session/cancel") {
          one.says(update("agent_message_chunk", { content: text("Stopping.") }), {
            id: turn?.id,
            result: { stopReason: "cancelled" },
          });
          return true;
        }
        return false;
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    // Nothing to stop: nothing is sent.
    await until(session, [], isType("running"));
    await session.interrupt();
    expect(agent.of("session/cancel")).toEqual([]);
    await session.send(message("A long task."));
    await session.interrupt();
    await session.interrupt();
    expect(agent.of("session/cancel")).toHaveLength(1);
    expect(await until(session, [], isType("turn_completed"))).toEqual([
      eventOf("assistant", "Stopping."),
      eventOf("status", "The turn was stopped.", { line: "turn_stopped" }),
      { type: "turn_completed", messages: 1 },
    ]);
    // The session is there for the next message.
    await session.send(message("Go on."));
    expect(agent.of("session/prompt")).toHaveLength(2);
    await session.stop();
  });

  it("says that the agent cannot go on where the model refused, and takes nothing more", async () => {
    const agent = agentThat({
      prompt: (asked, one) => one.says({ id: asked.id, result: { stopReason: "refusal" } }),
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Something it will not do."));
    const seen = await until(session, [], isType("cannot_go_on"));
    expect(seen.slice(2)).toEqual([
      eventOf("error", "The model refused to answer.", { line: "model_refused" }),
      { type: "cannot_go_on", state: "refused", reason: "model_refused" },
    ]);
    await expect(session.send(message("Again."))).rejects.toThrow("takes no more input");
    await session.stop();
  });

  it("says where a turn ended at a bound of the model's or the agent's, and that a turn the agent refused ended", async () => {
    const reasons = ["max_tokens", "max_turn_requests"];
    const agent = agentThat({
      prompt: (asked, one) => {
        const reason = reasons.shift();
        one.says(
          reason === undefined
            ? { id: asked.id, error: { code: -32603, message: "the tool server is away" } }
            : { id: asked.id, result: { stopReason: reason } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    const turn = async (words: string) => {
      await session.send(message(words));
      return (await until(session, [], isType("turn_completed"))).filter(
        (event) => event.type === "event",
      );
    };
    expect(await turn("One.")).toEqual([
      eventOf("status", "The turn ended at the most the model writes in one.", {
        line: "turn_at_length",
      }),
    ]);
    expect(await turn("Two.")).toEqual([
      eventOf("status", "The turn ended at the most requests the agent makes in one.", {
        line: "turn_at_requests",
      }),
    ]);
    expect(await turn("Three.")).toEqual([
      eventOf("error", "The agent refused the turn.\nthe tool server is away", {
        line: "turn_refused",
      }),
    ]);
    await session.stop();
  });

  it("says a usage limit as that, by the words of the agent's error, and takes the next message all the same", async () => {
    // No agent was seen at its limit: the words are invented, in the shape of an error on the request.
    const answers = [
      { error: { code: -32603, message: "You've hit your usage limit. Try again later." } },
      { result: { stopReason: "end_turn" } },
    ];
    const agent = agentThat({
      prompt: (asked, one) => one.says({ id: asked.id, ...answers.shift() }),
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Go."));
    const seen = await until(session, [], isType("cannot_go_on"));
    expect(seen.slice(-2)).toEqual([
      eventOf(
        "error",
        "The agent refused the turn.\nYou've hit your usage limit. Try again later.",
        { line: "turn_refused" },
      ),
      { type: "cannot_go_on", state: "failed", reason: "usage_limit" },
    ]);
    // The session stays open: the runner tries again by itself, and the turn then completes.
    await session.send(message("Again."));
    expect((await until(session, [], isType("turn_completed"))).at(-1)).toEqual({
      type: "turn_completed",
      messages: 2,
    });
    await session.stop();
  });

  it("names the browser's relay to a session, begun or gone on with, as a server the agent starts itself (ADR-0307)", async () => {
    // The command the runner is, as its host says it was started, and the machine it is on.
    const machine = {
      self: { command: "/opt/node/bin/node", args: ["/opt/console/cli.js"] },
      platform: "linux",
      home: "/home/mira",
    } as const;
    const relay = (...more: string[]): Json => ({
      name: "chrome-devtools",
      command: "/opt/node/bin/node",
      args: ["/opt/console/cli.js", "runner", "browser", ...more],
      env: [],
    });
    const agent = agentThat();
    const session = driverFor(agent, undefined, undefined, machine).start({
      ...OPTIONS,
      env: { GIT_TOKEN: "not-a-real-token" },
      browser: "headless",
    });
    await until(session, [], isType("running"));
    // In the protocol's own shape, every key it requires said, and no word on a command line.
    expect(agent.started).toEqual({ command: "lathe", args: ["--acp"], cwd: "/home/mira/desk" });
    expect(agent.of("session/new").map((one) => one.params)).toEqual([
      { cwd: "/home/mira/desk", mcpServers: [relay()] },
    ]);
    // No value the session was started with is said to the agent.
    expect(JSON.stringify(agent.sent)).not.toContain("not-a-real-token");
    await session.stop();

    // With its window where the desk names one, and to a conversation gone on with as well.
    const resumes = agentThat({
      initialized: {
        ...INITIALIZED,
        agentCapabilities: { sessionCapabilities: { resume: {} }, loadSession: true },
      },
      answers: { "session/resume": { result: {} } },
    });
    const resumed = driverFor(resumes, undefined, undefined, machine).start({
      ...OPTIONS,
      resume: "sess-9",
      browser: "window",
    });
    await until(resumed, [], isType("running"));
    expect(resumes.of("session/resume").map((one) => one.params)).toEqual([
      { sessionId: "sess-9", cwd: "/home/mira/desk", mcpServers: [relay("--window")] },
    ]);
    await resumed.stop();
    const loads = agentThat({
      answers: { "session/load": { result: { configOptions: CONFIG } } },
    });
    const loaded = driverFor(loads, undefined, undefined, machine).start({
      ...OPTIONS,
      resume: "sess-9",
      browser: "headless",
    });
    await until(loaded, [], isType("running"));
    expect(loads.of("session/load").map((one) => one.params)).toEqual([
      { sessionId: "sess-9", cwd: "/home/mira/desk", mcpServers: [relay()] },
    ]);
    await loaded.stop();

    // Where the command's sign-in is kept elsewhere than in the account's home, the relay is
    // told the place, a path and nothing else: an agent may start it with none of the runner's
    // variables. A place left empty is none. The same of the runner's own console and account,
    // where another login may be the default of the machine.
    const handed = { CONSOLE_DEFAULT_URL: "https://b.example", CONSOLE_DEFAULT_ACCOUNT: "mira" };
    for (const [configHome, env] of [
      ["/srv/mira/config", { XDG_CONFIG_HOME: "/srv/mira/config", ...handed }],
      ["", handed],
    ] as const) {
      const placed = agentThat();
      const host = { ...machine, configHome, handed };
      const elsewhere = driverFor(placed, undefined, undefined, host).start({
        ...OPTIONS,
        browser: "headless",
      });
      await until(elsewhere, [], isType("running"));
      expect(placed.of("session/new").map((one) => one.params)).toEqual([
        {
          cwd: "/home/mira/desk",
          mcpServers: [
            { ...relay(), env: Object.entries(env).map(([name, value]) => ({ name, value })) },
          ],
        },
      ]);
      await elsewhere.stop();
    }

    // A desk that names the product's own browser, or none, or a word that is no browser, is
    // named no server; and a runner that does not know how its command was started names the
    // program itself, with its environment in the protocol's pairs.
    for (const browser of ["chrome", "none", "headless --isolated", undefined]) {
      const without = agentThat();
      const none = driverFor(without, undefined, undefined, machine).start({ ...OPTIONS, browser });
      await until(none, [], isType("running"));
      expect(without.of("session/new").map((one) => one.params)).toEqual([
        { cwd: "/home/mira/desk", mcpServers: [] },
      ]);
      await none.stop();
    }
    const plain = agentThat();
    const bare = driverFor(plain, undefined, undefined, {
      platform: "linux",
      configHome: "/srv/mira/config",
      handed,
    }).start({
      ...OPTIONS,
      browser: "headless",
    });
    await until(bare, [], isType("running"));
    expect(plain.of("session/new").map((one) => one.params)).toEqual([
      {
        cwd: "/home/mira/desk",
        mcpServers: [
          {
            name: "chrome-devtools",
            command: "chrome-devtools-mcp",
            args: [
              "--headless",
              "--no-usage-statistics",
              "--no-performance-crux",
              "--redact-network-headers",
            ],
            env: [{ name: "CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS", value: "1" }],
          },
        ],
      },
    ]);
    await bare.stop();

    // What an agent offers to choose from is asked with no server: nobody works in that session.
    const asked = agentThat();
    await driverFor(asked, undefined, undefined, machine).probe();
    expect(asked.of("session/new").map((one) => one.params)).toEqual([
      { cwd: "/home/mira/desk", mcpServers: [] },
    ]);
  });

  it("opens a session without the browser's server where the agent refuses one with it, and says so", async () => {
    const machine = { self: { command: "/opt/node/bin/node", args: ["/opt/console/cli.js"] } };
    const refuses = agentThat({
      other: (sent, one) => {
        const servers = (sent.params as { mcpServers?: unknown[] } | undefined)?.mcpServers ?? [];
        if (sent.method === "session/new" && servers.length > 0) {
          one.says({ id: sent.id, error: { code: -32602, message: "mcpServers: not taken" } });
          return true;
        }
        return false;
      },
    });
    const session = driverFor(refuses, undefined, undefined, machine).start({
      ...OPTIONS,
      browser: "headless",
    });
    expect(await until(session, [], isType("running"))).toEqual([
      eventOf(
        "status",
        'The agent refused a session with the browser\'s server: one is opened without it, so this session has no browser. Where the agent takes no such server, name "browser": "none" in runner.json.\nmcpServers: not taken',
        { line: "no_browser", refused: true },
      ),
      { type: "conversation", id: "sess-1" },
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    expect(
      refuses
        .of("session/new")
        .map((one) => (one.params as { mcpServers: unknown[] }).mcpServers.length),
    ).toEqual([1, 0]);
    await session.stop();

    // An agent that is not signed in is said as that, and asked no second time.
    const signedOut = agentThat({
      answers: { "session/new": { error: { code: -32000, message: "Authentication required" } } },
    });
    const out = driverFor(signedOut, undefined, undefined, machine).start({
      ...OPTIONS,
      browser: "headless",
    });
    expect((await until(out, [], isType("cannot_go_on"))).at(-1)).toEqual({
      type: "cannot_go_on",
      state: "failed",
      reason: "sign_in",
    });
    expect(signedOut.of("session/new")).toHaveLength(1);
    await out.stop();
  });

  it("goes on with a conversation where the agent can: resumed, or loaded with what it replays left unread", async () => {
    const resumes = agentThat({
      initialized: {
        ...INITIALIZED,
        agentCapabilities: { sessionCapabilities: { resume: {} }, loadSession: true },
      },
      // It went on, and says nothing of how: neither modes nor choices.
      answers: { "session/resume": { result: null } },
    });
    const resumed = driverFor(resumes).start({ ...OPTIONS, resume: "sess-9" });
    expect(await until(resumed, [], isType("running"))).toEqual([
      { type: "conversation", id: "sess-9" },
      { type: "running", model: null, effort: null, version: "2.3.1" },
    ]);
    expect(resumes.of("session/resume").map((one) => one.params)).toEqual([
      { sessionId: "sess-9", cwd: "/home/mira/desk", mcpServers: [] },
    ]);
    expect(resumes.of("session/new")).toEqual([]);
    await resumed.stop();

    const loads = agentThat({
      other: (sent, one) => {
        if (sent.method === "session/load") {
          one.says(
            update("user_message_chunk", { content: text("An old question.") }),
            update("agent_message_chunk", { content: text("An old answer.") }),
            { id: sent.id, result: { configOptions: CONFIG } },
          );
          return true;
        }
        return false;
      },
    });
    const loaded = driverFor(loads).start({ ...OPTIONS, resume: "sess-9" });
    // Nothing of what was replayed is this session's.
    expect(await until(loaded, [], isType("running"))).toEqual([
      { type: "conversation", id: "sess-9" },
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    await loaded.stop();

    // An agent that goes on with none begins a new one, and the transcript says so.
    const forgets = agentThat({ initialized: { ...INITIALIZED, agentCapabilities: {} } });
    const fresh = driverFor(forgets).start({ ...OPTIONS, resume: "sess-9" });
    expect(await until(fresh, [], isType("running"))).toEqual([
      eventOf(
        "status",
        "This agent goes on with no conversation from one session to the next: a new one begins.",
        { line: "conversation_anew", keeps: false },
      ),
      // Said as one begun anew: the runner counts nothing from before it as held (ADR-0166).
      { type: "conversation", id: "sess-1", anew: true },
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    await fresh.stop();
  });

  it("takes a call's result from what was said of it last, and from what its command printed where the agent sends that beside the protocol", async () => {
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says(
          // A change to files, said when the call began: its end says the status alone, and an
          // update leaves what it does not name as it was.
          update("tool_call", {
            toolCallId: "edit-1",
            title: "Edit notes.md",
            kind: "edit",
            status: "in_progress",
            content: [
              {
                type: "diff",
                path: "notes.md",
                oldText: "a",
                newText: "b",
                _meta: { kind: "update" },
              },
              {
                type: "diff",
                path: "notes.md",
                oldText: "c",
                newText: "d",
                _meta: { kind: "update" },
              },
              {
                type: "diff",
                path: "old.md",
                oldText: "gone",
                newText: "",
                _meta: { kind: "delete" },
              },
              {
                type: "diff",
                path: "new.md",
                oldText: "",
                newText: "fresh",
                _meta: { kind: "add" },
              },
            ],
          }),
          update("tool_call_update", { toolCallId: "edit-1", status: "completed" }),
          // A command whose output arrives in pieces beside the protocol, and whose end holds
          // nothing but how it exited.
          update("tool_call", {
            toolCallId: "run-1",
            title: "pnpm test",
            kind: "execute",
            status: "in_progress",
            rawInput: { command: "pnpm test", cwd: "/home/mira/desk" },
            content: [{ type: "terminal", terminalId: "term-1" }],
          }),
          update("tool_call_update", {
            toolCallId: "run-1",
            _meta: { terminal_output_delta: { terminal_id: "term-1", data: "12 passed\n" } },
          }),
          update("tool_call_update", {
            toolCallId: "run-1",
            _meta: { terminal_output_delta: { terminal_id: "term-1", data: "1 failed\n" } },
          }),
          update("tool_call_update", {
            toolCallId: "run-1",
            status: "failed",
            rawOutput: { exit_code: 1 },
            _meta: { terminal_exit: { terminal_id: "term-1", exit_code: 1 } },
          }),
          // One that says what it printed whole, and one that says nothing but its output as data.
          update("tool_call", { toolCallId: "run-2", title: "ls", kind: "execute" }),
          update("tool_call_update", {
            toolCallId: "run-2",
            _meta: { terminal_output: { terminal_id: "term-2", data: "README.md\n" } },
          }),
          update("tool_call_update", { toolCallId: "run-2", status: "completed" }),
          update("tool_call", { toolCallId: "read-1", title: "Read notes.md", kind: "read" }),
          update("tool_call_update", { toolCallId: "read-1", rawOutput: { lines: 3 } }),
          update("tool_call_update", { toolCallId: "read-1", status: "completed" }),
          // What a tool of a server answered, handed on as it came and not as the call's
          // content: its words and its picture, and why one did not answer.
          update("tool_call", { toolCallId: "page-1", title: "take_screenshot", kind: "other" }),
          update("tool_call_update", {
            toolCallId: "page-1",
            status: "completed",
            rawOutput: {
              result: {
                content: [
                  text("Took a screenshot."),
                  { type: "image", mimeType: "image/png", data: "AQID" },
                ],
                structuredContent: null,
              },
              error: null,
            },
          }),
          update("tool_call", { toolCallId: "page-2", title: "take_snapshot", kind: "other" }),
          update("tool_call_update", {
            toolCallId: "page-2",
            status: "failed",
            rawOutput: { result: null, error: { message: "the page is gone" } },
          }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Run the tests."));
    const seen = await until(session, [], isType("turn_completed"));
    expect(seen.slice(2)).toEqual([
      eventOf("tool_call", "Edit notes.md", { tool: "edit", id: "edit-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "Changed notes.md\nRemoved old.md\nWrote new.md",
        data: { id: "edit-1", error: false },
        pictures: [],
      },
      eventOf("tool_call", "pnpm test", { tool: "execute", id: "run-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "12 passed\n1 failed\n",
        data: { id: "run-1", error: true },
        pictures: [],
      },
      eventOf("tool_call", "ls", { tool: "execute", id: "run-2" }),
      {
        type: "event",
        kind: "tool_result",
        text: "README.md\n",
        data: { id: "run-2", error: false },
        pictures: [],
      },
      eventOf("tool_call", "Read notes.md", { tool: "read", id: "read-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: '{"lines":3}',
        data: { id: "read-1", error: false },
        pictures: [],
      },
      eventOf("tool_call", "take_screenshot", { tool: "other", id: "page-1" }),
      {
        type: "event",
        kind: "tool_result",
        text: "Took a screenshot.",
        data: { id: "page-1", error: false },
        pictures: [
          { name: "tool-5-1.png", contentType: "image/png", bytes: Buffer.from([1, 2, 3]) },
        ],
      },
      eventOf("tool_call", "take_snapshot", { tool: "other", id: "page-2" }),
      {
        type: "event",
        kind: "tool_result",
        text: "the page is gone",
        data: { id: "page-2", error: true },
        pictures: [],
      },
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("cuts what it shows a part of with what it was handed to cut with: a call's input, what its command printed, a notice", async () => {
    // What the runner hands a session takes the account's secrets out before it cuts.
    const asked: { length: number; most: number; more: boolean }[] = [];
    const long = "y".repeat(300_000);
    const agent = agentThat({
      prompt: (message, one) => {
        one.says(
          update("tool_call", {
            toolCallId: "write-1",
            title: "Write",
            kind: "edit",
            rawInput: { text: "x".repeat(9000), more: [1, 2], and: "more", than: "three" },
          }),
          // What the command printed, a piece at a time, more than is kept of it.
          update("tool_call_update", {
            toolCallId: "write-1",
            _meta: { terminal_output_delta: { terminal_id: "t", data: long } },
          }),
          update("tool_call_update", {
            toolCallId: "write-1",
            _meta: { terminal_output_delta: { terminal_id: "t", data: long } },
          }),
          update("tool_call_update", { toolCallId: "write-1", status: "completed" }),
          // And one that printed a little: whole, and said so.
          update("tool_call", { toolCallId: "ls-1", title: "ls", kind: "execute" }),
          update("tool_call_update", {
            toolCallId: "ls-1",
            _meta: { terminal_output: { terminal_id: "u", data: "README.md" } },
          }),
          update("tool_call_update", { toolCallId: "ls-1", status: "completed" }),
          { id: message.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start({
      ...OPTIONS,
      cut: (words, most, more) => {
        asked.push({ length: words.length, most, more: more === true });
        return words.length > most ? `[cut to ${most}]` : words;
      },
    });
    await session.send(message("Write it."));
    const events = await until(session, [], isType("turn_completed"));
    const blocks = events.flatMap((event) => (event.type === "event" ? [event] : []));
    expect(blocks.find((event) => event.kind === "tool_call")?.text).toContain("[cut to 4000]");
    expect(
      blocks.filter((event) => event.kind === "tool_result").map((event) => event.text),
    ).toEqual(["[cut to 200000]", "README.md"]);
    // The input was handed over whole. What was printed was kept a little beyond what is shown
    // and no further, and said to be the beginning of more; the short one is whole.
    expect(asked).toEqual([
      { length: expect.any(Number), most: 4000, more: false },
      { length: 200_000 + 64 * 1024, most: 200_000, more: true },
      { length: 9, most: 200_000, more: false },
    ]);
    expect(asked[0]?.length).toBeGreaterThan(9000);
    await session.stop();
  });

  it("begins a new conversation where the agent cannot go on with the one it had, and says why; an agent that is signed out is said as that", async () => {
    const resuming = {
      ...INITIALIZED,
      agentCapabilities: { sessionCapabilities: { resume: {} } },
    };
    // Why is in what the error carries beside its message, as an agent may put it there.
    const lost = agentThat({
      initialized: resuming,
      answers: {
        "session/resume": {
          error: {
            code: -32603,
            message: "Internal error",
            data: { message: "no rollout found for sess-9" },
          },
        },
      },
    });
    const session = driverFor(lost).start({ ...OPTIONS, resume: "sess-9" });
    expect(await until(session, [], isType("running"))).toEqual([
      eventOf(
        "status",
        "The agent could not go on with the conversation it had: a new one begins.\nInternal error: no rollout found for sess-9",
        { line: "conversation_anew" },
      ),
      { type: "conversation", id: "sess-1", anew: true },
      { type: "running", model: "lathe-small", effort: "low", version: "2.3.1" },
    ]);
    await session.stop();

    const out = agentThat({
      initialized: resuming,
      answers: {
        "session/resume": {
          error: {
            code: -32603,
            message: "Internal error",
            data: "You have been logged out. Please try again.",
          },
        },
      },
    });
    expect(
      await until(driverFor(out).start({ ...OPTIONS, resume: "sess-9" }), [], isType("ended")),
    ).toEqual([
      eventOf(
        "error",
        "The product is not signed in.\nInternal error: You have been logged out. Please try again.",
        { line: "not_signed_in" },
      ),
      { type: "cannot_go_on", state: "failed", reason: "sign_in" },
      { type: "ended", how: "exited" },
    ]);
    expect(out.of("session/new")).toEqual([]);
  });

  it("takes what the agent tells beside its work as a notice, and a block as its words without the empty lines around them", async () => {
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says(
          update("notice", {
            severity: "warning",
            title: "This session is resuming with another model.",
            description: "Consider switching back.",
          }),
          update("notice", { severity: "error", title: "The index could not be read." }),
          update("notice", { severity: "info", title: "  " }),
          update("agent_thought_chunk", { content: text("\n\n**Reading the file**") }),
          update("agent_message_chunk", { content: text("Done.\n") }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Go on."));
    const seen = await until(session, [], isType("turn_completed"));
    // The client says that it takes notices, or the agent says them as its own words.
    expect(agent.sent[0]).toMatchObject({
      params: { clientCapabilities: { session: { notices: {} } } },
    });
    expect(seen.slice(2)).toEqual([
      eventOf("status", "This session is resuming with another model.\nConsider switching back."),
      eventOf("error", "The index could not be read."),
      eventOf("thinking", "**Reading the file**"),
      eventOf("assistant", "Done."),
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("tells the runner once that the agent put the conversation in fewer words, and says one that did not go through", async () => {
    const compaction = (compactionId: string, status: string, more: Json = {}) =>
      update("compaction_update", { compactionId, status, ...more });
    const agent = agentThat({
      prompt: (asked, one) => {
        one.says(
          compaction("fewer-1", "in_progress"),
          compaction("fewer-1", "completed"),
          // What it says of one that is over, its summary say, is of the same one.
          update("compaction_summary_chunk", {
            compactionId: "fewer-1",
            content: text("They keep the word quince."),
          }),
          compaction("fewer-1", "completed", { summary: [text("They keep the word quince.")] }),
          compaction("fewer-2", "in_progress"),
          compaction("fewer-2", "failed", { error: "Not enough messages to compact." }),
          { id: asked.id, result: { stopReason: "end_turn" } },
        );
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("/compact"));
    const seen = await until(session, [], isType("turn_completed"));
    expect(seen.slice(2)).toEqual([
      eventOf("status", "The product compacted the conversation.", {
        line: "compacted",
        compacted: true,
      }),
      { type: "compacted" },
      eventOf(
        "status",
        "The agent could not compact the conversation.\nNot enough messages to compact.",
        { line: "not_compacted" },
      ),
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("says that the agent ended its turn where it was refused leave, which nobody stopped", async () => {
    let prompt: unknown;
    const agent = agentThat({
      prompt: (asked, one) => {
        prompt = asked.id;
        one.says(
          update("tool_call", { toolCallId: "call-1", title: "Write notes.md", kind: "edit" }),
          {
            id: "leave-1",
            method: "session/request_permission",
            params: {
              sessionId: "sess-1",
              toolCall: { toolCallId: "call-1", title: "Write notes.md" },
              options: [
                { optionId: "yes", name: "Allow", kind: "allow_once" },
                { optionId: "no", name: "Decline", kind: "reject_once" },
              ],
            },
          },
        );
      },
      other: (sent, one) => {
        // The agent hears that it was refused, fails the call and ends the turn as cancelled.
        if (sent.id === "leave-1") {
          one.says(update("tool_call_update", { toolCallId: "call-1", status: "failed" }), {
            id: prompt,
            result: { stopReason: "cancelled" },
          });
          return true;
        }
        return false;
      },
    });
    const session = driverFor(agent).start({ ...OPTIONS, permissions: "deny" });
    await session.send(message("Write the notes."));
    const seen = await until(session, [], isType("turn_completed"));
    expect(seen.slice(2)).toEqual([
      eventOf("tool_call", "Write notes.md", { tool: "edit", id: "call-1" }),
      eventOf("permission", "Denied, with nobody at the terminal to ask.\nWrite notes.md", {
        line: "leave_denied",
        tool: "edit",
        answer: "denied",
        id: "call-1",
      }),
      {
        type: "event",
        kind: "tool_result",
        text: "",
        data: { id: "call-1", error: true },
        pictures: [],
      },
      eventOf("status", "The agent ended the turn where it was refused leave.", {
        line: "turn_without_leave",
      }),
      { type: "turn_completed", messages: 1 },
    ]);
    await session.stop();
  });

  it("hands a picture over where the agent takes one, and says so where it takes none", async () => {
    const picture = {
      name: "screen.png",
      contentType: "image/png",
      bytes: new Uint8Array([1, 2, 3]),
    };
    const takes = agentThat();
    const first = driverFor(takes).start(OPTIONS);
    await first.send({ text: "Look.", images: [picture], priority: "next" });
    await until(first, [], isType("turn_completed"));
    expect(takes.of("session/prompt").map((one) => one.params)).toEqual([
      {
        sessionId: "sess-1",
        prompt: [
          { type: "text", text: "Look." },
          { type: "image", mimeType: "image/png", data: "AQID" },
        ],
      },
    ]);
    await first.stop();

    const blind = agentThat({ initialized: { ...INITIALIZED, agentCapabilities: {} } });
    const second = driverFor(blind).start(OPTIONS);
    await second.send({ text: "Look.", images: [picture, picture], priority: "next" });
    await until(second, [], isType("turn_completed"));
    expect(blind.of("session/prompt").map((one) => one.params)).toEqual([
      {
        sessionId: "sess-1",
        prompt: [
          {
            type: "text",
            text: "Look.\n\n(2 pictures came with this and were not shown to you: this agent takes none as a picture.)",
          },
        ],
      },
    ]);
    // Once the agent has said what it takes, the session says so, and the runner hands a
    // picture over as a file alone, saying so to the agent and on the record.
    expect(second.images?.()).toBe(false);
    await second.stop();
    expect(first.images?.()).toBe(true);
    // A picture the runner wrote in the desk is named by where it is.
    const third = driverFor(
      agentThat({ initialized: { ...INITIALIZED, agentCapabilities: {} } }),
    ).start(OPTIONS);
    const before = third.images?.();
    await third.send({
      text: "Look.",
      images: [{ ...picture, path: "work/inbox/3/screen.png" }],
      priority: "next",
    });
    await until(third, [], isType("turn_completed"));
    // Before the agent answered, nothing was known of what it takes.
    expect(before).toBeUndefined();
    await third.stop();
  });

  it("says that the product is not signed in, by the protocol's own word for it, and ends it", async () => {
    const agent = agentThat({
      answers: { "session/new": { error: { code: -32000, message: "Authentication required" } } },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Hello."));
    expect(await until(session, [], isType("ended"))).toEqual([
      eventOf("error", "The product is not signed in.\nAuthentication required", {
        line: "not_signed_in",
      }),
      { type: "cannot_go_on", state: "failed", reason: "sign_in" },
      { type: "ended", how: "exited" },
    ]);
    expect(agent.ended()).toBe(true);
    await expect(session.send(message("Again."))).rejects.toThrow("takes no more input");
  });

  it("says a product that speaks another version of the protocol, and one that opened no session", async () => {
    const newer = agentThat({ initialized: { ...INITIALIZED, protocolVersion: 2 } });
    expect(await until(driverFor(newer).start(OPTIONS), [], isType("ended"))).toEqual([
      eventOf(
        "error",
        "The product did not open a session: it speaks version 2 of the Agent Client Protocol, and this runner version 1.",
        { line: "no_session", why: "protocol", theirs: "2", ours: "1" },
      ),
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "exited" },
    ]);
    const refused = agentThat({
      answers: { "session/new": { error: { code: -32602, message: "no such folder" } } },
    });
    expect(
      (await until(driverFor(refused).start(OPTIONS), [], isType("ended"))).slice(0, 2),
    ).toEqual([
      eventOf("error", "The product did not open a session.\nno such folder", {
        line: "no_session",
      }),
      { type: "cannot_go_on", state: "failed", reason: "start" },
    ]);
  });

  it.each([null, "sess-1", { configOptions: CONFIG }])(
    "says a session the agent opened without saying which: %j",
    async (result) => {
      const odd = agentThat({ answers: { "session/new": { result } } });
      expect(await until(driverFor(odd).start(OPTIONS), [], isType("ended"))).toEqual([
        eventOf("error", "The product did not open a session: it answered without saying which.", {
          line: "no_session",
          why: "unnamed",
        }),
        { type: "cannot_go_on", state: "failed", reason: "start" },
        { type: "ended", how: "exited" },
      ]);
    },
  );

  it("says the words an agent was in the middle of before how its process fell over", async () => {
    const falls = agentThat({
      prompt: (_asked, one) => {
        one.says(update("agent_message_chunk", { content: text("Working on it") }));
        setTimeout(() => {
          falls.writes("panic: out of memory");
          falls.exits(1);
        }, 10);
      },
    });
    const session = driverFor(falls).start(OPTIONS);
    await session.send(message("A task."));
    const seen = await until(session, [], isType("ended"));
    expect(seen.slice(2)).toEqual([
      eventOf("assistant", "Working on it"),
      eventOf("error", "The product's process ended with code 1.\npanic: out of memory", {
        line: "process_ended",
        exit: "code 1",
      }),
      {
        type: "cannot_go_on",
        state: "failed",
        reason: "crashed",
        exit: { code: 1, signal: null },
      },
      { type: "ended", how: "crashed" },
    ]);
  });

  it("says of a product that ends before its session is open that it did not start", async () => {
    const falls = agentThat({
      other: (sent) => {
        if (sent.method === "session/new") {
          falls.writes("no such model");
          falls.exits(1);
          return true;
        }
        return false;
      },
    });
    const session = driverFor(falls).start(OPTIONS);
    await session.send(message("A task."));
    expect(await until(session, [], isType("ended"))).toEqual([
      eventOf("error", "The product's process ended with code 1.\nno such model", {
        line: "process_ended",
        exit: "code 1",
      }),
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    ]);
  });

  it("has the calls of a turn on the record where the turn before left one open under the same id", async () => {
    const called = (words: string) =>
      update("tool_call", {
        toolCallId: "1",
        title: words,
        kind: "execute",
        status: "in_progress",
      });
    const done = update("tool_call_update", { toolCallId: "1", status: "completed" });
    let turns = 0;
    let turn: Json | undefined;
    const agent = agentThat({
      prompt: (asked, one) => {
        turns += 1;
        turn = asked;
        if (turns === 1) {
          one.says(called("pnpm check"));
        } else {
          one.says(called("git push"), done, { id: asked.id, result: { stopReason: "end_turn" } });
        }
      },
      other: (sent, one) => {
        if (sent.method === "session/cancel") {
          one.says({ id: turn?.id, result: { stopReason: "cancelled" } });
          return true;
        }
        return false;
      },
    });
    const session = driverFor(agent).start(OPTIONS);
    await session.send(message("Check it."));
    await until(session, [], (event) => event.type === "event" && event.kind === "tool_call");
    await session.interrupt();
    await until(session, [], isType("turn_completed"));
    await session.send(message("Push it."));
    const seen = await until(session, [], isType("turn_completed"));
    expect(seen.map((event) => (event.type === "event" ? [event.kind, event.text] : []))).toEqual([
      ["tool_call", "git push"],
      ["tool_result", ""],
      [],
    ]);
    await session.stop();
  });

  it("asks the product what it is and offers without a session to run, and leaves it", async () => {
    const agent = agentThat();
    const driver = driverFor(agent);
    expect(driver.product).toEqual({
      name: "An agent over the Agent Client Protocol",
      tried: [],
    });
    expect(await driver.probe()).toEqual({
      answered: true,
      version: "2.3.1",
      models: ["lathe-small", "lathe-large"],
      efforts: ["low", "high"],
    });
    // What it said it is called is what the runner calls it from then on, and what it was run
    // against is by that name: an agent it was never run against is one, whatever its version.
    expect(driver.product).toEqual({ name: "Lathe", tried: [] });
    const known = driverFor(
      agentThat({
        initialized: {
          ...INITIALIZED,
          agentInfo: { name: "codex-acp", title: "Codex", version: "2.6.0" },
        },
      }),
    );
    expect((await known.probe()).version).toBe("2.6.0");
    expect(known.product).toEqual({ name: "Codex", tried: ["2.6.0", "2.16.1"] });
    expect(agent.ended()).toBe(true);
    expect(agent.of("session/close")).toEqual([]);
    // An agent that closes a session is asked to close the one that was opened to ask.
    const tidy = agentThat({
      initialized: {
        ...INITIALIZED,
        agentCapabilities: { sessionCapabilities: { close: {} } },
      },
      answers: { "session/close": { result: {} } },
    });
    await driverFor(tidy).probe();
    expect(tidy.of("session/close").map((one) => one.params)).toEqual([{ sessionId: "sess-1" }]);
  });

  it("takes what an agent offers to choose from as data: what reads as a value, of a length, and a hundred of them", async () => {
    const odd = [null, 7, "low", { value: 7 }, { value: "" }, { value: "x".repeat(201) }];
    const many = Array.from({ length: 120 }, (_, at) => ({ value: `v-${at}` }));
    const agent = agentThat({
      opened: {
        sessionId: "sess-1",
        configOptions: [
          null,
          {
            id: "model",
            category: "model",
            type: "select",
            options: [...odd, { options: [...odd, ...many] }],
          },
          { id: "thinking", category: "thought_level", type: "select", options: "all" },
        ],
      },
    });
    expect(await driverFor(agent).probe()).toEqual({
      answered: true,
      version: "2.3.1",
      models: many.slice(0, 100).map((one) => one.value),
      efforts: [],
    });
    const moded = agentThat({
      opened: {
        sessionId: "sess-1",
        modes: {
          currentModeId: 7,
          availableModes: [...odd, ...many].map((one) =>
            typeof one === "object" && one !== null ? { id: one.value } : one,
          ),
        },
      },
    });
    const seen = await until(
      driverFor(moded).start({ ...OPTIONS, permissions: "yolo" }),
      [],
      isType("event"),
    );
    expect(seen.at(-1)).toMatchObject({
      text: expect.stringContaining(
        `(it offers ${many
          .slice(0, 100)
          .map((one) => one.value)
          .join(", ")})`,
      ),
    });
  });

  it("answers an agent that asks while it is asked what it is that nothing is offered, and takes its version where it opens no session", async () => {
    const agent = agentThat({
      other: (sent, one) => {
        if (sent.method === "session/new") {
          one.says({ id: "ask-1", method: "fs/read_text_file", params: { path: "/etc/passwd" } });
          one.says({ id: sent.id, error: { code: -32000, message: "sign in first" } });
          return true;
        }
        return false;
      },
    });
    expect(await driverFor(agent).probe()).toEqual({
      answered: true,
      version: "2.3.1",
      models: [],
      efforts: [],
    });
    expect(agent.sent.find((one) => one.id === "ask-1")).toMatchObject({
      error: { code: -32601, message: "fs/read_text_file is not offered" },
    });
    const refusing = agentThat({
      other: (sent, one) => {
        one.says({ id: sent.id, error: { code: -32600, message: "no" } });
        return true;
      },
    });
    expect(await driverFor(refusing).probe()).toEqual({
      version: undefined,
      models: [],
      efforts: [],
    });
    // One that names no version answered all the same: it is on the machine, and starts there.
    const nameless = agentThat({ initialized: { protocolVersion: 1 } });
    expect(await driverFor(nameless).probe()).toMatchObject({ answered: true, version: undefined });
  });

  it("says that the desk names no command, where it names the driver alone", async () => {
    const driver = createAcpDriver({
      spawn: () => {
        throw new Error("nothing is started");
      },
      cwd: "/home/mira/desk",
    });
    expect(await driver.probe()).toEqual({ version: undefined, models: [], efforts: [] });
    // A running runner takes no change to it as it stands (ADR-0385).
    expect(driver.lacks).toContain("the command of its product");
    expect(driverFor(agentThat()).lacks).toBeUndefined();
    expect(await until(driver.start(OPTIONS), [], isType("ended"))).toEqual([
      eventOf(
        "error",
        "The product could not be started: the account's driver is acp, and runner.json names no command for it. Say which program speaks the protocol there, as product.command.",
        { line: "not_started", unnamed: true },
      ),
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    ]);
  });
});
