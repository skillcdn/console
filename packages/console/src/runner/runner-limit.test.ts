import { describe, expect } from "vitest";
import { DEFAULT_RUNNER_CONFIG } from "./config.js";
import { createRunner } from "./runner.js";
import {
  fakeConsole,
  fakeDriver,
  heldClock,
  it,
  STARTED,
  sessionOf,
  sleep,
  until,
} from "./testing/runner.js";
import type { DriverEvent, WakeSource } from "./types.js";

// The runner under its product's usage limit, and what the agent's conversation holds since.

describe.concurrent("the runner", () => {
  it("waits when the agent cannot go on: a supervisor's word is tried at once, the rest after a cool-down", async ({
    setup,
  }) => {
    // The clock stands where the test holds it, so that the cool-down is over when the test
    // says and not when a slow run's pauses outlast it.
    const time = heldClock();
    const { console, product } = setup({ now: time.now });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const refused = time.hold();
    session.emit(...STARTED, { type: "cannot_go_on", state: "refused", reason: "model_refused" });
    await until("the state", () => console.beats.at(-1)?.state === "refused");
    expect(console.beats.at(-1)).toMatchObject({ state: "refused", reason: "model_refused" });
    // Nothing is restarted, and what arrives by itself waits: the pauses give a handover its
    // chance to come early, short of the cool-down's 200 milliseconds and then a few short of
    // its end, and none does.
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    await sleep(80);
    expect(session.sent).toHaveLength(1);
    expect(product.sessions).toHaveLength(1);
    time.hold(refused + 170);
    await sleep(60);
    expect(session.sent).toHaveLength(1);
    time.runFrom(refused + 210);
    await until("the cool-down to end", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("#2 · wake · board: #7");

    // Refused again: the wait is twice as long, and a supervisor's word does not wait for it.
    const again = time.hold();
    session.emit({ type: "cannot_go_on", state: "refused", reason: "model_refused" });
    await sleep(20);
    console.signal({ kind: "wake", by: null, source: "board", key: "#8" });
    await sleep(60);
    expect(session.sent).toHaveLength(2);
    console.signal({ text: "Try this instead." });
    // The moment the runner groups a word in passes, and the cool-down does not.
    time.hold(again + 50);
    await until("the supervisor's word", () => session.sent.length === 3);
    expect(session.sent[2]?.text).toContain("#3 · wake · board: #8");
    expect(session.sent[2]?.text).toContain("#4 · tell · Jane · 14:02]\nTry this instead.");
    // A turn that completes ends the waiting.
    session.emit({ type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.reason === "completed");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "completed" });
    expect(console.begun).toHaveLength(1);
  });

  it("tries again what a product that did not start never took, after the cool-down, and says it failed", async ({
    setup,
  }) => {
    let starts = 0;
    const { console, product } = setup({
      driver: {
        onStart: (session) => {
          starts += 1;
          if (starts === 1) {
            session.emit(
              { type: "event", kind: "error", text: "The product could not be started: ENOENT" },
              { type: "cannot_go_on", state: "failed", reason: "start" },
              { type: "ended", how: "crashed" },
            );
          }
        },
      },
    });
    console.signal({ text: "Begin." });
    await until("the failure", () => console.beats.some((beat) => beat.state === "failed"));
    expect(console.beats.find((beat) => beat.state === "failed")).toMatchObject({
      reason: "start",
    });
    await until("the end of the session", () => console.ended.length === 1);
    expect(console.ended).toEqual(["crashed"]);
    // Tried again by itself once the cool-down is over, with what was to be said.
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nBegin.");
    second.emit(...STARTED, { type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.state === "running");
  });

  it("waits out a usage limit: says until when, keeps what arrives, and brings the agent back by itself", async ({
    setup,
  }) => {
    const time = heldClock();
    const { console, product, saved, log } = setup({ now: time.now });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The agent read it and worked, and then a request was refused: the limit resets in a moment,
    // which the clock does not reach until the test moves it there.
    const resets = time.hold() + 250;
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "event", kind: "error", text: "You've hit your 5-hour limit" },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: resets },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    expect(console.beats.at(-1)).toMatchObject({
      state: "failed",
      reason: "usage_limit",
      until: new Date(resets).toISOString(),
    });
    // Kept between the runner's own restarts, so that one started meanwhile brings it back too.
    expect(saved.at(-1)?.limited).toMatchObject({ until: resets });
    // What arrives by itself meanwhile is kept, and nothing is handed over.
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "C1/1",
      text: "Are you there?",
    });
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    // The pause gives a handover before the reset its chance to come: none does.
    await sleep(120);
    expect(session.sent).toHaveLength(1);
    expect(console.says.delivered).toBe(1);
    // At the reset, a little after, the runner hands it all over by itself, under its own header.
    time.runFrom(resets + 100);
    await until("the agent to be brought back", () => session.sent.length === 2);
    const back = session.sent[1]?.text ?? "";
    expect(back).toMatch(/^\[console \w{6} · runner\]\nYour product's usage limit stopped you at /);
    expect(back).toContain(`The limit reset ${new Date(resets).toISOString()}`);
    expect(back).toContain("What reached you meanwhile follows");
    // What it had read before the limit is not handed over again: what came since is, in order.
    expect(back).not.toContain("Begin.");
    expect(back.indexOf("#2 · wake · messenger: C1/1")).toBeGreaterThan(0);
    expect(back.indexOf("#3 · wake · board: #7")).toBeGreaterThan(back.indexOf("#2 · wake"));
    // It stands as stopped until it answers, and as running from then on.
    session.emit({ type: "taken" });
    await sleep(60);
    expect(console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
    session.emit({ type: "event", kind: "assistant", text: "Back." });
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "resumed" });
    expect(console.beats.at(-1)).not.toHaveProperty("until");
    expect(saved.at(-1)?.limited).toBeUndefined();
    expect(console.says.delivered).toBe(3);
    session.emit({ type: "turn_completed" });
    await until("the record", () =>
      console.events().some(([, , text]) => text === "The turn completed."),
    );
    expect(console.events().map(([, kind, text]) => `${kind}: ${text}`)).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/^status: The product's usage limit stopped the agent until /),
        expect.stringMatching(
          /^status: The runner handed the agent word that its usage limit stopped it/,
        ),
      ]),
    );
    expect(
      log.some((line) => line.startsWith("the product's usage limit stopped the agent until")),
    ).toBe(true);
    expect(product.sessions).toHaveLength(1);
  });

  it("hands over again what the agent never read when a usage limit stopped it, and nothing it had answered", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" }, { type: "event", kind: "tool_call", text: "ls" });
    // Handed over in the turn: one the product took and the agent never came to, a sub-agent's
    // line being no answer of its own, and one the product had not taken yet.
    console.signal({ text: "And this." });
    await until("the second", () => session.sent.length === 2);
    session.emit(
      { type: "taken" },
      { type: "event", kind: "assistant", text: "A sub-agent's.", data: { parent: "toolu_01" } },
    );
    console.signal({ text: "And that." });
    await until("the third", () => session.sent.length === 3);
    session.emit({
      type: "cannot_go_on",
      state: "failed",
      reason: "usage_limit",
      until: Date.now() + 120,
    });
    await until("the agent to be brought back", () => session.sent.length === 4);
    const back = session.sent[3]?.text ?? "";
    expect(back).not.toContain("Begin.");
    // What the product took stands in the conversation the agent goes on in: it is named by
    // its number and not said a second time (ADR-0166). What the product never took is said.
    expect(back).not.toContain("And this.");
    expect(back).toContain(
      "What you were handed as the limit was reached and had not answered stands above in this conversation: it is named below by its number, and not said again. What reached you since follows, in the order it came.",
    );
    expect(back).toContain(
      "[console ssssss · above in this conversation, handed to you before and not said again: #2 (console agent signals me reads them)]\n\n[console ssssss #3 · tell · Jane · 14:02]\nAnd that.",
    );
    // A message the product still had on its input is refused too: the same stretch, said once.
    session.emit(
      { type: "taken" },
      { type: "taken" },
      { type: "event", kind: "assistant", text: "Back." },
      { type: "turn_completed" },
    );
    await until("the state", () => console.beats.at(-1)?.state === "running");
    await until("the count", () => console.says.delivered === 3);
    expect(
      console
        .events()
        .filter(([, , text]) => String(text).startsWith("The product's usage limit stopped")),
    ).toHaveLength(1);
  });

  it("brings the agent back with nothing to hand it, after the cool-down where the product names no reset", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const stopped = Date.now();
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      // A moment that is past names no reset: neither does a product that says none.
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: stopped - 5000 },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    expect(console.beats.at(-1)).toMatchObject({ until: null });
    await until("the runner to try again", () => session.sent.length === 2);
    // The cool-down is 200 milliseconds here.
    expect(Date.now() - stopped).toBeGreaterThanOrEqual(170);
    expect(session.sent[1]?.text).toContain(
      "The product did not say when the limit resets, so the runner tries now",
    );
    expect(session.sent[1]?.text).toContain("Nothing reached you meanwhile.");
    expect(session.sent[1]?.text).not.toContain("#");
    // Refused again: twice as long, and the agent is told from when the first refusal stopped it.
    const again = Date.now();
    session.emit(
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit" },
    );
    await until("the runner to try once more", () => session.sent.length === 3);
    expect(Date.now() - again).toBeGreaterThanOrEqual(370);
    expect(session.sent[2]?.text).toContain(
      `stopped you at ${new Date(stopped).toISOString().slice(0, 17)}`,
    );
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.state === "running");
  });

  it("keeps a usage limit of no known end where a turn the runner began none of ends, and ends it where the turn of its own try does", async ({
    setup,
  }) => {
    const { console, product, saved } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const stopped = Date.now();
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit" },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    // A turn the product began by itself ends, which the runner handed nothing for: it says
    // nothing of the allowance, and no answer of the agent's came with it.
    session.emit({ type: "turn_started" }, { type: "turn_completed" });
    await until("the turn's end", () =>
      console.events().some(([, , said]) => said === "The turn completed."),
    );
    await sleep(60);
    expect(console.beats.at(-1)).toMatchObject({
      state: "failed",
      reason: "usage_limit",
      until: null,
    });
    expect(console.beats.some((beat) => beat.reason === "completed")).toBe(false);
    expect(saved.at(-1)?.limited).toBeDefined();
    // The runner tries by itself after the cool-down all the same, 200 milliseconds here.
    await until("the runner to try", () => session.sent.length === 2);
    expect(Date.now() - stopped).toBeGreaterThanOrEqual(170);
    expect(session.sent[1]?.text).toContain(
      "The product did not say when the limit resets, so the runner tries now",
    );
    // The turn that try began completes, though the agent said nothing in it: the product took
    // a request again, and the limit is over.
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "completed" });
    expect(saved.at(-1)?.limited).toBeUndefined();
  });

  it("keeps a usage limit where a turn ends that the product began before it took a supervisor's word tried ahead of the reset", async ({
    setup,
  }) => {
    const { console, product, saved } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The limit resets in an hour: nothing in this test happens because it reset, however
    // slowly the machine runs it.
    const resets = Date.now() + 3_600_000;
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: resets },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    // A supervisor's word is tried at once, with the word that the limit stopped the agent.
    console.signal({ text: "Are you there?" });
    await until("the supervisor's word", () => session.sent.length === 2);
    // A turn the product began by itself ends before the product came to that message: it
    // says nothing of the allowance, as before the try, and the limit stands. Taken for the
    // try's own turn, it had the account shown as at work and everything kept handed to a
    // product that refuses.
    session.emit({ type: "turn_started" }, { type: "turn_completed" });
    await until(
      "the turn's end",
      () => console.events().filter(([, , said]) => said === "The turn completed.").length === 1,
    );
    await sleep(60);
    expect(console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
    expect(console.beats.some((beat) => beat.reason === "completed")).toBe(false);
    expect(saved.at(-1)?.limited).toBeDefined();
    expect(session.sent).toHaveLength(2);
    // The product takes the message, and the turn it began completes: the limit is over.
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "completed" });
    expect(saved.at(-1)?.limited).toBeUndefined();
  });

  it("tries a supervisor's word alone under a usage limit, keeps the rest undelivered, and starts at once for a restart", async ({
    setup,
  }) => {
    const { console, product, saved } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The limit resets in an hour: nothing in this test happens because it reset, however
    // slowly the machine runs it.
    const resets = Date.now() + 3_600_000;
    const limit: DriverEvent = {
      type: "cannot_go_on",
      state: "failed",
      reason: "usage_limit",
      until: resets,
    };
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      limit,
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    // A wake is kept; a supervisor's word after it is tried at once, and alone.
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    await sleep(60);
    console.signal({ text: "Are you there?" });
    await until("the supervisor's word", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("a supervisor's message is tried now all the same");
    expect(session.sent[1]?.text).toContain("what else reached you meanwhile is kept");
    expect(session.sent[1]?.text).toContain("#3 · tell · Jane · 14:02]\nAre you there?");
    expect(session.sent[1]?.text).not.toContain("#2 · wake");
    // Refused, with the same reset: nothing more is tried before it, and the wake that was
    // never handed over is not delivered, so that the console sends it again to a runner
    // started meanwhile, the supervisor's word with it.
    session.emit({ type: "taken" }, limit);
    await sleep(80);
    expect(session.sent).toHaveLength(2);
    expect(console.says.delivered).toBe(1);
    expect(saved.at(-1)).toMatchObject({ delivered: 1, limited: { until: resets } });
    expect(saved.at(-1)?.kept).toBeUndefined();
    // The word that was refused is tried so once: what arrives afterwards is kept beside it,
    // and hands nothing to a product that would refuse again. Another word of a supervisor's
    // is tried, once too, and alone.
    console.signal({ kind: "wake", by: null, source: "messenger", key: "C1/2", text: "Hello?" });
    console.signal({ kind: "wake", by: null, source: "board", key: "#8" });
    await sleep(80);
    expect(session.sent).toHaveLength(2);
    console.signal({ text: "Still there?" });
    await until("the second word", () => session.sent.length === 3);
    expect(session.sent[2]?.text).toContain("Still there?");
    expect(session.sent[2]?.text).not.toContain("Are you there?");
    expect(session.sent[2]?.text).not.toContain("· wake");
    session.emit({ type: "taken" }, limit);
    await sleep(80);
    expect(session.sent).toHaveLength(3);
    // A supervisor's restart starts it now, whatever the limit said, with what was kept, in order.
    console.signal({ kind: "restart", text: "" });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    const text = second.sent[0]?.text ?? "";
    expect(text.indexOf("#2 · wake · board: #7")).toBeGreaterThan(0);
    expect(text.indexOf("#5 · wake · board: #8")).toBeGreaterThan(text.indexOf("#4 · wake"));
    // The supervisor's words the product took under the limit were taken by the session
    // before: nothing says, before this one's first message, that its product went on with
    // that conversation, so they are said whole, in order, and named nowhere (ADR-0166).
    expect(text).not.toContain("above in this conversation");
    expect(text.indexOf("#3 · tell · Jane · 14:02]\nAre you there?")).toBeGreaterThan(
      text.indexOf("#2 · wake"),
    );
    expect(text.indexOf("#6 · tell · Jane · 14:02]\nStill there?")).toBeGreaterThan(
      text.indexOf("#5 · wake"),
    );
    expect(text).not.toContain("usage limit");
    expect(console.beats.at(-1)).toMatchObject({ state: "running" });
    expect(console.beats.at(-1)).not.toHaveProperty("until");
  });

  it("brings the agent back again where the product ended before it answered the word that it is back", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: Date.now() + 100 },
    );
    // Brought back at the reset, and the product ends there and then, having answered nothing
    // and refused nothing: a crash, say.
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("Your product's usage limit stopped you at");
    session.emit({ type: "ended", how: "crashed" });
    // The word is owed still: a new session is handed it after the cool-down, in the
    // conversation the agent was stopped in, with nothing having arrived to bring that about.
    const second = await sessionOf(product, 2);
    await until("the word again", () => second.sent.length === 1);
    // Under the new session's own first lines, the runner's word again.
    expect(second.sent[0]?.text).toMatch(
      /\n\[console \w{6} · runner\]\nYour product's usage limit stopped you at /,
    );
    expect(second.options.resume).toBeDefined();
    expect(console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
    second.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "Back." },
      { type: "turn_completed" },
    );
    await until("the state", () => console.beats.at(-1)?.state === "running");
  });

  it("hands over again, with the word that it is back, what the product ended on before it took it", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: Date.now() + 150 },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    // Two wakes of the board arrive under the limit, and are kept for the reset.
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    console.signal({ kind: "wake", by: null, source: "board", key: "#8" });
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("What reached you meanwhile follows");
    expect(session.sent[1]?.text).toContain("wake · board: #7");
    expect(session.sent[1]?.text).toContain("wake · board: #8");
    // The product ends there and then, having taken none of it.
    session.emit({ type: "ended", how: "crashed" });
    const second = await sessionOf(product, 2);
    await until("the word again", () => second.sent.length === 1);
    // The word again, and with it what it was handed with: the agent is not told that nothing
    // reached it, and the wakes are not written off as never read.
    expect(second.sent[0]?.text).toContain("Your product's usage limit stopped you at");
    expect(second.sent[0]?.text).not.toContain("Nothing reached you meanwhile");
    expect(second.sent[0]?.text).toContain("wake · board: #7");
    expect(second.sent[0]?.text).toContain("wake · board: #8");
    expect(
      console.events().some(([, , text]) => String(text).includes("Whoever sent it says it again")),
    ).toBe(false);
    // Taken at last, they are delivered: the three of them, and nothing twice.
    second.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "Back." },
      { type: "turn_completed" },
    );
    await until("the count", () => console.says.delivered === 3);
    await until("the state", () => console.beats.at(-1)?.state === "running");
    expect(second.sent).toHaveLength(1);
  });

  it("writes down what the product took and the agent never read under a usage limit, and takes it from the stream once more", async ({
    setup,
  }) => {
    // A runner that met the limit: the word it was handed was taken, and so delivered, and never read.
    const first = setup();
    first.console.signal({ text: "Begin." });
    const session = await sessionOf(first.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(
      ...STARTED,
      { type: "taken" },
      {
        type: "cannot_go_on",
        state: "failed",
        reason: "usage_limit",
        until: Date.now() + 60_000,
      },
    );
    await until("the state file", () => first.saved.at(-1)?.limited !== undefined);
    expect(first.saved.at(-1)).toMatchObject({ delivered: 1, kept: [1] });

    // A runner started meanwhile, with that file: it reads the stream from before what was kept.
    const since = Date.now() - 60_000;
    const { console, product, saved } = setup({
      state: {
        delivered: 3,
        conversation: "c-9",
        driver: "claude",
        limited: { since, until: Date.now() + 150 },
        kept: [2],
      },
      before: (at) => {
        at.signal({ text: "One." });
        at.signal({ kind: "wake", by: null, source: "board", key: "#7", text: "Kept unread." });
        at.signal({ text: "Three." });
        at.says.delivered = 3;
      },
    });
    const back = await sessionOf(product);
    await until("the message", () => back.sent.length === 1);
    expect(console.streams).toEqual([1]);
    expect(back.sent[0]?.text).toContain("What reached you meanwhile follows");
    expect(back.sent[0]?.text).toContain("#2 · wake · board: #7 · 14:02]\nKept unread.");
    expect(back.sent[0]?.text).not.toContain("One.");
    expect(back.sent[0]?.text).not.toContain("Three.");
    // Read at last: nothing is kept any more, and nothing is taken twice.
    back.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "Back." },
      { type: "turn_completed" },
    );
    await until("the state file", () => saved.at(-1)?.limited === undefined);
    await until("nothing kept", () => saved.at(-1)?.kept === undefined);
    expect(saved.at(-1)).toMatchObject({ delivered: 3 });
    expect(back.sent).toHaveLength(1);
  });

  it("brings the agent back by the clock, where the timer for it rings late over a sleep", async ({
    onTestFinished,
  }) => {
    const console = fakeConsole();
    const product = fakeDriver();
    // The clock the runner reads is the test's, which leaps as a machine's does over a sleep.
    let ahead = 0;
    const runner = createRunner({
      client: console.client,
      driver: product.driver,
      config: DEFAULT_RUNNER_CONFIG,
      cwd: "/d",
      machine: { name: "m", os: "o", user: "u" },
      version: "0.5.0",
      now: () => Date.now() + ahead,
      random: () => 0.1,
      time: () => "14:02",
      files: { write: async () => undefined, remove: async () => undefined },
      state: { load: async () => undefined, save: async () => undefined },
      log: () => undefined,
      timing: { heartbeatMs: 40, batchMs: 10, groupWindowMs: 10, reconnectMs: 10 },
    });
    const done = runner.run();
    onTestFinished(async () => {
      runner.stop();
      await done;
    });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The limit resets in an hour: no timer rings for it while the test runs.
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      {
        type: "cannot_go_on",
        state: "failed",
        reason: "usage_limit",
        until: Date.now() + 3_600_000,
      },
    );
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    await sleep(100);
    expect(session.sent).toHaveLength(1);
    // The machine slept past the reset: the clock says so at the next heartbeat, and the timer does not.
    ahead = 3_700_000;
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("The limit reset");
  });

  it("tells the agent of its allowance at a mark, once and at once: in the turn under way, or in a turn of its own", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const resetsAt = Date.now() + 3_600_000;
    const usage = (used: number): DriverEvent => ({
      type: "usage",
      windows: [
        { name: "5-hour", used, resetsAt },
        { name: "weekly", used: 0.2, resetsAt: resetsAt + 86_400_000 },
      ],
    });
    session.emit(...STARTED, { type: "taken" }, usage(0.5), usage(0.79));
    await sleep(60);
    expect(session.sent).toHaveLength(1);
    // In a turn: read after the tool call under way, under the runner's header.
    session.emit(usage(0.81));
    await until("the runner's word", () => session.sent.length === 2);
    expect(session.sent[1]).toMatchObject({ priority: "next", images: [] });
    expect(session.sent[1]?.text).toMatch(
      /^\[console \w{6} · runner\]\nYour product's allowance is 81% used in its 5-hour window, which resets /,
    );
    expect(session.sent[1]?.text).not.toContain("weekly");
    // Once for a mark: what the product says of the same window after is not said again.
    session.emit({ type: "taken" }, usage(0.84), usage(0.89));
    await sleep(60);
    expect(session.sent).toHaveLength(2);
    // Past the next mark with no turn under way, as when sub-agents left at work spend the
    // allowance: said at once all the same, in a turn of its own, and not kept for a message
    // that may come after the limit.
    session.emit({ type: "turn_completed" });
    await until("the turn's end", () =>
      console.events().some(([, , text]) => text === "The turn completed."),
    );
    session.emit(usage(0.93));
    await until("the runner's word", () => session.sent.length === 3);
    expect(session.sent[2]?.text).toMatch(
      /^\[console \w{6} · runner\]\nYour product's allowance is 93% used in its 5-hour window/,
    );
    // The next message the agent is handed says nothing of it again.
    console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    await until("the next message", () => session.sent.length === 4);
    expect(session.sent[3]?.text).toMatch(/^\[console \w{6} #2 · wake · board: #7/);
    expect(
      console
        .events()
        .filter(
          ([, kind, text]) => kind === "status" && String(text).includes("the agent is told"),
        ),
    ).toHaveLength(2);
    // The signals alone are the record's: the runner's own words are no signal.
    expect(console.says.delivered).toBe(1);
  });

  it("tells the console with its heartbeat what the product said of its allowance, whatever the share (ADR-0156)", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // Before the product says anything, the runner says that it knows of no window.
    await until("a heartbeat", () => console.beats.length >= 2);
    expect(console.beats.at(-1)?.usage).toEqual([]);
    const resetsAt = Date.now() + 3_600_000;
    session.emit(
      ...STARTED,
      { type: "taken" },
      {
        type: "usage",
        windows: [
          { name: "5-hour", used: 0.12, resetsAt },
          { name: "weekly", used: 0.3, resetsAt: resetsAt + 86_400_000 },
        ],
      },
    );
    await until("the console to be told", () => console.beats.at(-1)?.usage?.length === 2);
    expect(console.beats.at(-1)?.usage).toMatchObject([
      { name: "5-hour", used: 0.12, resetsAt: new Date(resetsAt).toISOString() },
      { name: "weekly", used: 0.3, resetsAt: new Date(resetsAt + 86_400_000).toISOString() },
    ]);
    // Far below a mark: the agent is told nothing, and its turn is not spent on it.
    expect(session.sent).toHaveLength(1);
    // The product says one window anew, and the other stands as it was said.
    session.emit({ type: "usage", windows: [{ name: "5-hour", used: 0.2, resetsAt }] });
    await until("the share to move", () => console.beats.at(-1)?.usage?.[0]?.used === 0.2);
    expect(console.beats.at(-1)?.usage?.map((window) => window.name)).toEqual(["5-hour", "weekly"]);
  });

  it("counts as told only what it could say: a mark met under a usage limit is said when the agent is back", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const week: DriverEvent = {
      type: "usage",
      windows: [{ name: "weekly", used: 0.85, resetsAt: Date.now() + 86_400_000 }],
    };
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      { type: "cannot_go_on", state: "failed", reason: "usage_limit", until: Date.now() + 100 },
      week,
    );
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).not.toContain("allowance is");
    session.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "Back." });
    await until("the state", () => console.beats.at(-1)?.state === "running");
    // The product says it again with its next answer, and the agent is told then.
    session.emit(week);
    await until("the runner's word", () => session.sent.length === 3);
    expect(session.sent[2]?.text).toContain("85% used in its weekly window");
  });

  it("brings the agent back from a usage limit a runner before it met, in the conversation it was stopped in", async ({
    setup,
  }) => {
    const since = Date.now() - 60_000;
    const { console, product } = setup({
      state: {
        delivered: 4,
        conversation: "c-9",
        driver: "claude",
        limited: { since, until: Date.now() + 150 },
      },
      before: (at) => {
        at.says.delivered = 4;
      },
      config: { conversation: "daily" },
    });
    await until("the first heartbeat", () => console.beats.length > 0);
    expect(console.beats[0]).toMatchObject({ state: "failed", reason: "usage_limit" });
    expect(product.sessions).toHaveLength(0);
    const session = await sessionOf(product);
    expect(session.options.resume).toBe("c-9");
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(`stopped you at ${new Date(since).toISOString()}`);
    expect(session.sent[0]?.text).toContain("Nothing reached you meanwhile.");
  });
});

describe.concurrent("the runner, of what its agent's conversation holds (ADR-0166)", () => {
  /** A wake source that only says when the runner takes the agent's conversation to have begun. */
  const watching = () => {
    const seen: { began: (() => number) | undefined } = { began: undefined };
    const source: WakeSource = {
      name: "chat",
      async run(host, signal) {
        seen.began = () => host.began?.() ?? -1;
        await host.wait(60_000, signal);
      },
    };
    return { seen, source };
  };
  const limit = (until = Date.now() + 120): DriverEvent => ({
    type: "cannot_go_on",
    state: "failed",
    reason: "usage_limit",
    until,
  });
  const NAMED = "above in this conversation, handed to you before and not said again";

  it("says whole, in a session begun after, what the product took as its limit was reached: nothing says before a session's first message that it went on with the conversation", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const first = await sessionOf(product);
    await until("the message", () => first.sent.length === 1);
    // Taken, the limit, and then the product's process ends: the next session is another.
    first.emit(...STARTED, { type: "taken" }, limit(), { type: "ended", how: "exited" });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    const back = second.sent[0]?.text ?? "";
    expect(second.options.resume).toBe("c-1");
    expect(back).toContain("Your product's usage limit stopped you at ");
    expect(back).not.toContain(NAMED);
    expect(back).toContain("#1 · tell · Jane · 14:02]\nBegin.");
  });

  it("says whole what a driver that does not vouch for its product's conversation said was taken", async ({
    setup,
  }) => {
    const { console, product } = setup({ driver: { holdsTaken: false } });
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" }, limit());
    await until("the agent to be brought back", () => session.sent.length === 2);
    const back = session.sent[1]?.text ?? "";
    expect(back).not.toContain(NAMED);
    expect(back).toContain("#1 · tell · Jane · 14:02]\nBegin.");
    expect(back).toContain("What reached you meanwhile follows");
  });

  it("says whole what the product took before it put the conversation in fewer words", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // Taken, then the conversation is put in fewer words, then the limit: the words of the
    // message stand in a summary at best.
    session.emit(...STARTED, { type: "taken" }, { type: "compacted" }, limit());
    await until("the agent to be brought back", () => session.sent.length === 2);
    const back = session.sent[1]?.text ?? "";
    expect(back).not.toContain(NAMED);
    expect(back).toContain("#1 · tell · Jane · 14:02]\nBegin.");
  });

  it("forgets what it named at a reset: the new conversation is said it whole", async ({
    setup,
  }) => {
    const { console, product } = setup();
    console.signal({ text: "Begin." });
    const first = await sessionOf(product);
    await until("the message", () => first.sent.length === 1);
    first.emit(...STARTED, { type: "taken" }, limit(Date.now() + 60_000));
    await until("the state", () => console.beats.at(-1)?.reason === "usage_limit");
    console.signal({ kind: "reset", text: "Start over." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    const anew = second.sent[0]?.text ?? "";
    expect(second.options.resume).toBeUndefined();
    expect(anew).not.toContain(NAMED);
    expect(anew).toContain("#1 · tell · Jane · 14:02]\nBegin.");
  });

  it("names it while the turn that follows the limit is under way, and no more once a turn completed", async ({
    setup,
  }) => {
    // Named where the agent answers a supervisor's word tried ahead of the reset: the session
    // is the one whose product took the signal.
    const answering = setup();
    answering.console.signal({ text: "Begin." });
    const first = await sessionOf(answering.product);
    await until("the message", () => first.sent.length === 1);
    first.emit(...STARTED, { type: "taken" }, limit(Date.now() + 60_000));
    await until("the state", () => answering.console.beats.at(-1)?.reason === "usage_limit");
    answering.console.signal({ text: "Are you there?" });
    await until("the supervisor's word", () => first.sent.length === 2);
    expect(first.sent[1]?.text).toContain("#2 · tell · Jane · 14:02]\nAre you there?");
    first.emit({ type: "taken" }, { type: "event", kind: "assistant", text: "Yes." });
    await until("what was kept", () => first.sent.length === 3);
    expect(first.sent[2]?.text).toContain(`${NAMED}: #1 `);
    expect(first.sent[2]?.text).not.toContain("Begin.");
    // A turn that completed before it was handed over again: the agent was done with all it
    // had, and what is handed over after is said whole, whatever the conversation holds.
    const done = setup();
    done.console.signal({ text: "Begin." });
    const second = await sessionOf(done.product);
    await until("the message", () => second.sent.length === 1);
    second.emit(...STARTED, { type: "taken" }, limit(Date.now() + 60_000));
    await until("the state", () => done.console.beats.at(-1)?.reason === "usage_limit");
    done.console.signal({ text: "Are you there?" });
    await until("the supervisor's word", () => second.sent.length === 2);
    second.emit({ type: "taken" }, { type: "turn_completed" });
    await until("what was kept", () => second.sent.length === 3);
    expect(second.sent[2]?.text).not.toContain(NAMED);
    expect(second.sent[2]?.text).toContain("#1 · tell · Jane · 14:02]\nBegin.");
  });

  it("hands no picture again with a signal it only names", async ({ setup }) => {
    const PICTURE = {
      id: "0199c4d8-0000-7000-8000-0000000000a1",
      name: "screen.png",
      size: 3,
      contentType: "image/png",
    };
    const { console, product, files } = setup();
    console.signal({ text: "Look at this.", attachments: [PICTURE] });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.images).toHaveLength(1);
    session.emit(...STARTED, { type: "taken" }, limit());
    await until("the agent to be brought back", () => session.sent.length === 2);
    const back = session.sent[1];
    expect(back?.text).toContain(`${NAMED}: #1 `);
    expect(back?.text).not.toContain("Look at this.");
    // The picture stands in the conversation with the message: it is neither read from the
    // console nor written in the desk nor handed to the product a second time.
    expect(back?.images).toEqual([]);
    expect(console.fetched).toEqual([`1/${PICTURE.id}`]);
    expect(files.written).toHaveLength(1);
  });

  it("begins a conversation where the driver says its product went on with none, with what was handed over in it", async ({
    setup,
  }) => {
    const { seen, source } = watching();
    const { console, product, saved } = setup({
      sources: [source],
      state: { delivered: 0, conversation: "c-0", driver: "claude", began: 1_762_800_000_000 },
    });
    await until("the source to listen", () => seen.began !== undefined);
    // A wake from the messenger, raised ten minutes ago, is handed over in the first message.
    const raised = Date.now() - 600_000;
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:17",
      text: "Said a while ago.",
      at: new Date(raised).toISOString(),
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // Asked to go on with the conversation kept, which began long ago.
    expect(session.options.resume).toBe("c-0");
    expect(seen.began?.()).toBe(1_762_800_000_000);
    // The product could not: it says the conversation it began in its place.
    session.emit(
      { type: "running", model: "opus", effort: "high", version: "2.1.0" },
      { type: "event", kind: "status", text: "The product could not go on: a new one begins." },
      { type: "conversation", id: "c-new", anew: true },
    );
    await until("the conversation", () => saved.at(-1)?.conversation === "c-new");
    // It began with this session, and holds the wake it was handed in it: the moment is a
    // little before that wake was raised, so that its message is not carried once more.
    expect(seen.began?.()).toBe(raised - 60_000);
    expect(saved.at(-1)).toMatchObject({ conversation: "c-new", began: raised - 60_000 });
    // A conversation gone on with, said without that word, moves nothing.
    session.emit({ type: "conversation", id: "c-new" });
    await sleep(40);
    expect(seen.began?.()).toBe(raised - 60_000);
  });

  it("begins a conversation with every session of a product that goes on with none", async ({
    setup,
  }) => {
    const { seen, source } = watching();
    const { console, product } = setup({ sources: [source], driver: { resume: false } });
    await until("the source to listen", () => seen.began !== undefined);
    console.signal({ text: "Begin." });
    const first = await sessionOf(product);
    await until("the message", () => first.sent.length === 1);
    const one = seen.began?.() ?? 0;
    expect(one).toBeGreaterThan(0);
    first.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("the turn", () =>
      console.events().some(([, , text]) => text === "The turn completed."),
    );
    console.signal({ kind: "restart", text: "" });
    await until("the session to end", () => console.ended.length === 1);
    await sleep(5);
    const between = Date.now();
    console.signal({ text: "Go on." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    // Nothing was gone on with, whatever the product named: the conversation is this session's.
    expect(second.options.resume).toBeUndefined();
    expect(seen.began?.()).toBeGreaterThanOrEqual(between);
    expect(seen.began?.()).toBeGreaterThan(one);
  });

  it("begins a conversation with a new day, and with a new week, where runner.json says so", async ({
    setup,
  }) => {
    for (const [conversation, key] of [
      ["daily", "day"],
      ["weekly", "week"],
    ] as const) {
      const { seen, source } = watching();
      const { console, product, runner, done } = setup({
        sources: [source],
        config: { conversation },
      });
      await until("the source to listen", () => seen.began !== undefined);
      console.signal({ text: "Begin." });
      const first = await sessionOf(product);
      await until("the message", () => first.sent.length === 1);
      const one = seen.began?.() ?? 0;
      first.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
      await until("the turn", () =>
        console.events().some(([, , text]) => text === "The turn completed."),
      );
      await sleep(5);
      const between = Date.now();
      console.signal({ kind: "wake", by: null, source: "schedule", key, text: "The briefing." });
      const second = await sessionOf(product, 2);
      await until("the message", () => second.sent.length === 1);
      expect(second.options.resume, conversation).toBeUndefined();
      expect(seen.began?.(), conversation).toBeGreaterThanOrEqual(between);
      expect(seen.began?.(), conversation).toBeGreaterThan(one);
      runner.stop();
      await done;
    }
  });

  it("counts what was handed over and not yet taken as held by a conversation put in fewer words, and hears of it as a session ends", async ({
    setup,
  }) => {
    const { seen, source } = watching();
    const { console, product, runner, done, saved } = setup({ sources: [source] });
    await until("the source to listen", () => seen.began !== undefined);
    console.signal({ text: "Begin." });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" });
    await until("the count", () => console.says.delivered === 1);
    // A wake from the messenger, raised ten minutes ago, is handed over in the turn, and the
    // product has not come to it when it puts the conversation in fewer words: it reads the
    // wake after, whole, so the conversation is taken to hold it.
    const raised = Date.now() - 600_000;
    console.signal({
      kind: "wake",
      by: null,
      source: "messenger",
      key: "chat:ops:17",
      text: "Said a while ago.",
      at: new Date(raised).toISOString(),
    });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "compacted" });
    await until("the moment to move", () => seen.began?.() === raised - 60_000);
    expect(saved.at(-1)).toMatchObject({ began: raised - 60_000 });
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the turn", () =>
      console.events().some(([, , text]) => text === "The turn completed."),
    );
    // Said as the runner ends, behind what ended the session: heard all the same.
    await sleep(5);
    const before = Date.now();
    runner.stop();
    session.emit({ type: "compacted" });
    await done;
    expect(saved.at(-1)?.began).toBeGreaterThanOrEqual(before);
  });
});
