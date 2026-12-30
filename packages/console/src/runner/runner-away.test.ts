import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import { type Cut, cutWords } from "./cut.js";
import { attachedLine, fetchCommand, sleptOf, unsureWords } from "./message.js";
import { rangesOf } from "./ranges.js";
import { WITHHELD } from "./redact.js";
import type { RunnerState } from "./runner.js";
import {
  type FakeConsole,
  it,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  TOKEN,
  until,
  usageLimit,
} from "./testing/runner.js";

// A runner whose product works on a machine it cannot reach (ADR-0381), and a message of which
// nothing says whether the product took it (ADR-0384). A driver says both, and the runner reads
// no kind and no name for either: the product here is the test's own.

ownClock();

const AWAY = { desk: "away" } as const;
const FILE = "0199c4d8-0000-7000-8000-0000000000a1";
const PICTURE = "0199c4d8-0000-7000-8000-0000000000a2";
const SINCE = Date.UTC(2026, 10, 10, 4, 40, 10);
const SEEN = Date.UTC(2026, 10, 10, 5, 2, 30);
/** What stands on the disk of a runner that ended with the agent at a turn. */
const AT_WORK: RunnerState = {
  delivered: 2,
  conversation: "c-1",
  driver: "claude",
  atWork: {
    since: SINCE,
    seen: SEEN,
    session: "0199c4d8-0000-7000-8000-0000000000aa",
    turn: true,
    signals: [1, 2],
  },
};
/** The same of a turn that ran where the runner does not reach. */
const AWAY_AT_WORK = {
  ...AT_WORK,
  atWork: { ...AT_WORK.atWork, away: true },
} as RunnerState;
/** A console that sent two signals before, which were delivered. */
const twoBefore = (console: FakeConsole): void => {
  console.says.delivered = 2;
  console.signal({ text: "First." });
  console.signal({ text: "Second." });
};

describe.concurrent("a runner whose product works on a machine it cannot reach (ADR-0381)", () => {
  it("writes none of a signal's files on its own machine, and names what writes them where the agent works", async ({
    setup,
  }) => {
    const attachments = [
      { id: FILE, name: "plan.pdf", size: 2048, contentType: "application/pdf" },
      { id: PICTURE, name: "screen.png", size: 3, contentType: "image/png" },
    ];
    const away = setup({ driver: { ...AWAY, images: false } });
    away.console.signal({ text: "Read these.", attachments });
    const session = await sessionOf(away.product);
    await until("the message", () => session.sent.length === 1);
    const text = session.sent[0]?.text ?? "";
    expect(text).toContain(
      "attached file: plan.pdf · application/pdf · 2.0 KB · not on your machine, this writes it to work/inbox/1/: console agent signals me --files 1]",
    );
    expect(text).toContain(
      "attached picture, not shown to you: screen.png · image/png · 3 B · not on your machine, this writes it to work/inbox/1/: console agent signals me --files 1]",
    );
    expect(away.files.written).toEqual([]);
    // The picture alone is read, for the record a person looks at: the file is the agent's to read.
    expect(away.console.fetched).toEqual([`1/${PICTURE}`]);
    expect(session.sent[0]?.images).toEqual([]);

    // The same signal under a product beside its runner: written in the desk, and named there.
    const beside = setup({ driver: { images: false } });
    beside.console.signal({ text: "Read these.", attachments });
    const near = await sessionOf(beside.product);
    await until("the message", () => near.sent.length === 1);
    expect(near.sent[0]?.text).toContain("work/inbox/1/plan.pdf");
    expect(near.sent[0]?.text).not.toContain("--files");
    expect(beside.files.written.map(([path]) => path)).toEqual([
      "inbox/1/plan.pdf",
      "inbox/1/screen.png",
    ]);
  });

  it("hands over no secret, no word of what runs unasked and no browser, and saves no desk", async ({
    setup,
  }) => {
    const config = {
      secrets: { env: { GIT_TOKEN: "git.token" }, files: { ".netrc": "netrc" } },
      permissions: "auto",
      browser: "headless",
    } as const;
    const before = (at: FakeConsole): void => {
      at.secrets.set("git.token", TOKEN);
      at.secrets.set("netrc", "machine git.example password hunter2-not-real");
    };
    const away = setup({ driver: AWAY, config, before });
    const session = await away.begun();
    expect(session.options.env).toEqual({});
    expect(session.options.permissions).toBeUndefined();
    expect(session.options.browser).toBeUndefined();
    expect(away.files.written).toEqual([]);
    // Said once to whoever reads the runner's log, and with no value.
    const said = away.log.filter((line) => line.includes("map secrets"));
    expect(said).toEqual([
      "the account's settings map secrets for the product, which works on a machine this runner cannot reach under the driver claude: none is handed over, and the agent reads a secret with console secret",
    ]);
    // What the product reports is still cut of every value of the store.
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "tool_result", text: `GIT_TOKEN=${TOKEN}`, data: { id: "toolu_01" } },
      { type: "turn_completed" },
    );
    await away.console.turnOver();
    expect(away.console.record()).toContain(`tool_result: GIT_TOKEN=${WITHHELD}`);
    expect(JSON.stringify([...away.console.kept.values()])).not.toContain(TOKEN);
    away.runner.stop();
    await away.done;
    // Nothing the agent wrote is in the desk on this machine: git is asked nothing.
    expect(away.gitted).toEqual([]);

    // Under a product beside its runner the same config hands all of it over, and the desk is saved.
    const beside = setup({ config, before });
    const near = await beside.begun();
    expect(near.options.env).toEqual({ GIT_TOKEN: TOKEN });
    expect(near.options.permissions).toBe("auto");
    expect(near.options.browser).toBe("headless");
    expect(beside.files.written.map(([path]) => path)).toEqual([".netrc"]);
    near.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await beside.console.turnOver();
    beside.runner.stop();
    await beside.done;
    expect(beside.gitted).toContain("push --quiet");
  });

  it("tells the agent nothing that only someone at the runner's machine could act on", async ({
    setup,
  }) => {
    // The command was updated since the agent was last told to keep its product current: one
    // beside its product is woken for that, by the way the product was installed on its machine.
    const state: RunnerState = {
      delivered: 0,
      conversation: undefined,
      product: { started: "2.1.0", said: Date.now() - 24 * 3_600_000, under: "0.4.9" },
    };
    const beside = setup({ state });
    const near = await sessionOf(beside.product);
    await until("the message", () => near.sent.length === 1);
    expect(near.sent[0]?.text).toContain("Keep your product current");
    // What is installed on this machine is the command that speaks to a product elsewhere:
    // nothing wakes that agent for it, and nothing says it with a message.
    const away = setup({ driver: AWAY, state });
    await away.console.quiet();
    await sleep(120);
    expect(away.product.sessions).toHaveLength(0);
    const session = await away.begun();
    expect(session.sent[0]?.text).not.toContain("Keep your product current");
    expect(session.sent[0]?.text).toContain("Begin.");
  });

  it("says of a cut that the runner lost sight of the turn, which may have gone on where the product works", async ({
    setup,
  }) => {
    const away = setup({ driver: AWAY, state: AWAY_AT_WORK, before: twoBefore });
    const session = await sessionOf(away.product);
    await until("the message", () => session.sent.length === 1);
    const text = session.sent[0]?.text ?? "";
    expect(text).toContain("Your runner lost sight of your turn");
    expect(text).toContain(
      "The turn itself runs where your product works: it may have gone on there to its end",
    );
    expect(text).toContain(
      "The machine you work on may be a new one since: count on nothing there but what was pushed to your desk's repository.",
    );
    expect(text).not.toContain("may be what cut it");
    expect(text).not.toContain("Your turn was cut");

    const beside = setup({ state: AT_WORK, before: twoBefore });
    const near = await sessionOf(beside.product);
    await until("the message", () => near.sent.length === 1);
    expect(near.sent[0]?.text).toContain("Your turn was cut");
    expect(near.sent[0]?.text).toContain("may be what cut it");
    expect(near.sent[0]?.text).not.toContain("lost sight");
  });

  it("says the same where the process that spoke to the product ended under a runner that goes on", async ({
    setup,
  }) => {
    const away = setup({ driver: AWAY, coolDownMs: 20 });
    const first = await away.begun("Deploy it.");
    first.emit(...STARTED, { type: "taken" });
    await until("the signal to be counted", () => away.saved.at(-1)?.delivered === 1);
    const exit = { code: 137, signal: null };
    first.emit(
      { type: "cannot_go_on", state: "failed", reason: "crashed", exit },
      { type: "ended", how: "crashed" },
    );
    const second = await sessionOf(away.product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.sent[0]?.text).toMatch(
      /Your runner lost sight of your turn at [^ ]+: the process that spoke to your product ended with code 137\./,
    );
    expect(second.sent[0]?.text).not.toContain("Your turn was cut");
  });

  it("says of a cut where the turn ran, and not where the agent works since", async ({ setup }) => {
    const told = async (state: RunnerState, driver: typeof AWAY | undefined): Promise<string> => {
      const made = setup({ ...(driver === undefined ? {} : { driver }), state, before: twoBefore });
      const session = await sessionOf(made.product);
      await until("the message", () => session.sent.length === 1);
      // The word of a cut is owed for as long as nobody did anything of it: a runner started now
      // says the same, whatever the turn under way since runs on.
      expect(made.saved.at(-1)?.cut?.away).toBe(state.atWork?.away);
      return session.sent[0]?.text ?? "";
    };
    // Nothing of the conversation there goes along to another product.
    const left = { conversation: undefined, driver: "codex" };
    const here = await told({ ...AWAY_AT_WORK, ...left }, undefined);
    expect(here).toContain("Your runner lost sight of your turn");
    expect(here).toContain(
      "The turn itself runs where your product worked then: it may have gone on there to its end",
    );
    expect(here).toContain(
      "You work on another machine since: of what you did on the one before, only what was pushed is here.",
    );
    expect(here).not.toContain("sub-agent");
    expect(here).not.toContain("may be what cut it");
    const there = await told({ ...AT_WORK, ...left }, AWAY);
    expect(there).toContain("Your turn was cut");
    expect(there).toContain(
      "Every sub-agent you had running is gone. A command you had running may still run there, out of your reach.",
    );
    expect(there).toContain("You work on another machine since: ");
    expect(there).not.toContain("where your product work");
    expect(there).not.toContain("look for it before you run it again");
  });
});

describe.concurrent("a message of which nothing says whether the product took it (ADR-0384)", () => {
  it("is on the record as that, counted delivered, sent no second time, and named with the next message", async ({
    setup,
  }) => {
    const at = setup({ coolDownMs: 20 });
    const session = await at.begun("Deploy it.");
    session.emit(...STARTED, { type: "outcome_unknown", what: "the call ended (os error 10054)" });
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 1);
    await until("the line", () => at.console.lines("outcome_unknown").length === 1);
    expect(at.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
    expect(at.console.record().at(-1)).toBe(
      "error: Whether the product took what it was sent is not known: #1. The call that handed it over ended before the product said so. The runner does not send it again, and tells the agent so with its next message. Whoever sent it says it again where it still matters.\nthe call ended (os error 10054)",
    );
    // The message stands on the record as what the agent may have read.
    expect(at.console.record().some((line) => line.includes("Deploy it."))).toBe(true);
    expect(at.saved.at(-1)?.unsure).toEqual([[1, 1]]);
    expect(at.console.beats.at(-1)?.state).toBe("running");
    // Nothing of the runner's own hands it over again: not a cool-down, not a heartbeat.
    await at.console.quiet();
    await sleep(60);
    expect(session.sent).toHaveLength(1);
    expect(at.product.sessions).toHaveLength(1);

    // The next message opens with one line that names it, and the command that reads it.
    at.console.signal({ text: "And the docs." });
    await until("the second message", () => session.sent.length === 2);
    const text = session.sent[1]?.text ?? "";
    expect(text).toMatch(
      /^\[console [a-z0-9]{6} · runner\]\nWhether you took #1 is not known: the call that handed it to your product ended before the product said that a turn began with it\. Your runner does not send it again, since you may have acted on it already\. Where this conversation does not hold it above, read it now: console agent signals me --json --before 2 --limit 1\n/,
    );
    expect(text).toContain("And the docs.");
    expect(text).not.toContain("Deploy it.");
    // Owed until the product took the message that said it.
    expect(at.saved.at(-1)?.unsure).toEqual([[1, 1]]);
    session.emit({ type: "taken" });
    await until("the word to be told", () => at.saved.at(-1)?.unsure === undefined);
    session.emit({ type: "turn_completed" });
    await at.console.turnOver();
    at.console.signal({ text: "A third." });
    await until("the third message", () => session.sent.length === 3);
    expect(session.sent[2]?.text).not.toContain("is not known");
    expect(at.saved.at(-1)?.delivered).toBe(2);
  });

  it("is not tried again where the product then does not start, though what came after it is", async ({
    setup,
  }) => {
    const at = setup({ coolDownMs: 20 });
    const session = await at.begun("Deploy it.");
    session.emit(...STARTED, { type: "outcome_unknown", what: "" });
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 1);
    at.console.signal({ text: "And the docs." });
    await until("the second message", () => session.sent.length === 2);
    // The product did not start with the second: that one took nothing, for certain.
    session.emit(
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    );
    const second = await sessionOf(at.product, 2);
    await until("the message, again", () => second.sent.length === 1);
    const text = second.sent[0]?.text ?? "";
    expect(text).toContain("And the docs.");
    expect(text).not.toContain("Deploy it.");
    // The line that names the first is owed still: the product took no message that said it.
    expect(text).toContain("Whether you took #1 is not known");
    expect(at.saved.at(-1)?.delivered).toBe(1);
  });

  it("is no more among what was sent nor what the agent is at work with, where a message handed over after it still is", async ({
    setup,
  }) => {
    const at = setup({ coolDownMs: 20 });
    const session = await at.begun("Deploy it.");
    session.emit(...STARTED);
    at.console.signal({ text: "And the docs." });
    await until("the second message", () => session.sent.length === 2);
    await until("both to be noted", () => `${at.saved.at(-1)?.atWork?.signals}` === "1,2");
    // Of the first, the oldest the product was handed, nothing tells; the second is in its hands still.
    session.emit({ type: "outcome_unknown", what: "" });
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 1);
    // What a runner started after this one reads the agent was at work with.
    expect(at.saved.at(-1)?.atWork?.signals).toEqual([[2, 2]]);
    // The product then did not start: what was sent is tried again, and the first is none of it.
    session.emit(
      { type: "cannot_go_on", state: "failed", reason: "start" },
      { type: "ended", how: "crashed" },
    );
    const second = await sessionOf(at.product, 2);
    await until("the message, again", () => second.sent.length === 1);
    const text = second.sent[0]?.text ?? "";
    expect(text).toContain("And the docs.");
    expect(text).not.toContain("Deploy it.");
    expect(text).toContain("Whether you took #1 is not known");
  });

  it("is followed by a cool-down for what the runner hands over by itself, which a supervisor's word does not wait for", async ({
    setup,
  }) => {
    // A cool-down no test outlasts: what waits for it is not handed over here.
    const at = setup({ coolDownMs: 600_000 });
    const session = await at.begun("Deploy it.");
    session.emit(...STARTED, { type: "outcome_unknown", what: "" });
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 1);
    at.console.signal({ kind: "wake", by: null, source: "board", key: "#7" });
    await at.console.quiet();
    await sleep(60);
    expect(session.sent).toHaveLength(1);
    expect(at.product.sessions).toHaveLength(1);
    at.console.signal({ text: "And the docs." });
    await until("the supervisor's word", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("#2 · wake · board: #7");
    expect(session.sent[1]?.text).toContain("And the docs.");
  });

  it("is kept by number across a runner's end, and named by the runner that starts after", async ({
    setup,
  }) => {
    const first = setup({ coolDownMs: 20 });
    const session = await first.begun("Deploy it.");
    session.emit(...STARTED, { type: "outcome_unknown", what: "" });
    await until("the signal to be counted", () => first.saved.at(-1)?.delivered === 1);
    first.runner.stop();
    await first.done;
    // As the command reads the file back.
    const kept = runnerStateOf(JSON.stringify(first.saved.at(-1)));
    expect(kept?.unsure).toEqual([[1, 1]]);
    // Said as the session ended, it is no signal the session ended before the agent took.
    expect(first.console.lines("never_taken")).toEqual([]);
    expect(first.console.lines("sent_again")).toEqual([]);

    const second = setup({
      state: kept,
      before: (at) => {
        at.says.delivered = 1;
        at.signal({ text: "Deploy it." });
        at.signal({ text: "And the docs." });
      },
    });
    const next = await sessionOf(second.product);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("Whether you took #1 is not known");
    expect(next.sent[0]?.text).toContain("And the docs.");
    expect(next.sent[0]?.text).not.toContain("Deploy it.");
  });

  it("is said so where the session ends with it, and never as a signal the agent did not take", async ({
    setup,
  }) => {
    const at = setup({ coolDownMs: 20 });
    const session = await at.begun("Deploy it.");
    session.emit(
      ...STARTED,
      { type: "outcome_unknown", what: "" },
      { type: "ended", how: "exited" },
    );
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 1);
    await until("the end of the session", () => at.console.ended.length === 1);
    await until("the line", () => at.console.lines("outcome_unknown").length === 1);
    expect(at.console.lines("outcome_unknown")).toEqual([{ numbers: "#1" }]);
    expect(at.console.lines("never_taken")).toEqual([]);
    expect(at.console.lines("sent_again")).toEqual([]);
    await at.console.quiet();
    expect(at.product.sessions).toHaveLength(1);
  });

  it("says on the record and to the agent how many it names no more, where more ranges stand than it keeps", async ({
    setup,
  }) => {
    // Fifty ranges from before, a signal apart: #1, #3, and so on to #99, of a hundred delivered.
    const at = setup({
      coolDownMs: 20,
      state: {
        delivered: 100,
        conversation: undefined,
        unsure: Array.from({ length: 50 }, (_, index) => [index * 2 + 1, index * 2 + 1] as const),
      },
      before: (console) => {
        console.says.delivered = 100;
        for (let number = 1; number <= 100; number += 1) {
          console.signal({ text: `Signal ${number}.` });
        }
      },
    });
    at.console.signal({ text: "One more." });
    const session = await sessionOf(at.product);
    await until("the message", () => session.sent.length === 1);
    // The newest forty are named, and the ten before them counted.
    expect(session.sent[0]?.text).toContain("Whether you took #21, #23, ");
    expect(session.sent[0]?.text).toContain("#99 and 10 signals before #21 is not known");
    session.emit(...STARTED, { type: "outcome_unknown", what: "" });
    await until("the signal to be counted", () => at.saved.at(-1)?.delivered === 101);
    // A range more than the runner keeps: the oldest goes, and the record says how many with it.
    await until("the line", () => at.console.lines("outcome_unknown").length === 1);
    expect(at.console.lines("outcome_unknown")).toEqual([{ numbers: "#101", older: 1 }]);
    expect(at.console.record().at(-1)).toContain(
      "1 older signal in doubt is named to the agent no more, and counted for it",
    );
    expect(at.saved.at(-1)?.unsure).toHaveLength(50);
    expect(at.saved.at(-1)?.unsure?.[0]).toEqual([3, 3]);
    expect(at.saved.at(-1)?.unsure?.at(-1)).toEqual([101, 101]);
    expect(at.saved.at(-1)?.unsureMore).toBe(1);
    // A runner started now would count it to the agent too: what the state holds of it is read.
    const after = setup({
      state: runnerStateOf(JSON.stringify(at.saved.at(-1))),
      before: (console) => {
        console.says.delivered = 101;
        for (let number = 1; number <= 101; number += 1) {
          console.signal({ text: `Signal ${number}.` });
        }
      },
    });
    after.console.signal({ text: "Anything new?" });
    const next = await sessionOf(after.product);
    await until("the message of the runner after", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("#101 and 11 signals before #23 is not known");
    expect(at.log.join("\n")).toContain("1 older signal in doubt is named to the agent no more");
    // The next message counts it with those it does not name.
    at.console.signal({ text: "And the docs." });
    await until("the second message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("#101 and 11 signals before #23 is not known");
    expect(session.sent[1]?.text).toContain("as far back as still matters: console agent signals");
    // Told once the product took the message, the count with the ranges.
    session.emit({ type: "taken" });
    await until("the word to be told", () => at.saved.at(-1)?.unsure === undefined);
    expect(at.saved.at(-1)?.unsureMore).toBeUndefined();
    session.emit({ type: "turn_completed" });
    await at.console.turnOver();
  });

  it("owes the agent again the word that it is back from a usage limit, where that word was what the message carried", async ({
    setup,
  }) => {
    const at = setup({ coolDownMs: 20 });
    const session = await at.begun();
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "event", kind: "assistant", text: "On it." },
      usageLimit(Date.now() + 100),
    );
    await until("the agent to be brought back", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("Your product's usage limit stopped you at");
    // The call that carried the word ended before the product said that a turn began with it.
    session.emit({ type: "outcome_unknown", what: "" });
    await until("the line", () => at.console.lines("outcome_unknown").length === 1);
    expect(at.console.lines("outcome_unknown")).toEqual([{}]);
    expect(at.saved.at(-1)?.unsure).toBeUndefined();
    // Owed still: said again after a cool-down, with nothing having arrived to bring it about.
    await until("the word again", () => session.sent.length === 3);
    expect(session.sent[2]?.text).toContain("Your product's usage limit stopped you at");
    expect(at.console.beats.at(-1)).toMatchObject({ state: "failed", reason: "usage_limit" });
  });

  it("owes the agent again the word that it was cut, where that word was what the message carried", async ({
    setup,
  }) => {
    const at = setup({ driver: AWAY, state: AWAY_AT_WORK, before: twoBefore, coolDownMs: 20 });
    const session = await sessionOf(at.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("Your runner lost sight of your turn");
    session.emit(...STARTED, { type: "outcome_unknown", what: "" });
    // A message of the runner's own words alone: a line of its own, and nothing counted anew.
    await until("the line", () => at.console.lines("outcome_unknown").length === 1);
    expect(at.console.lines("outcome_unknown")).toEqual([{}]);
    expect(at.saved.at(-1)?.unsure).toBeUndefined();
    // The runner brings the agent back by itself, after a cool-down, with the word again.
    await until("the word again", () => session.sent.length === 2);
    expect(session.sent[1]?.text).toContain("Your runner lost sight of your turn");
  });
});

describe.concurrent("what a turn read, where the product counted nothing (ADR-0391)", () => {
  it("is left out of the record, and never written as zero", async ({ setup }) => {
    const at = setup();
    const session = await at.begun();
    session.emit(
      ...STARTED,
      { type: "taken" },
      { type: "turn_completed", tokens: { read: 0, cached: 0, written: 0, context: undefined } },
    );
    await at.console.turnOver();
    const status = [...at.console.kept.values()]
      .flat()
      .find((event) => event.text === "The turn completed.");
    expect(status?.data).toEqual({ turn: "completed" });
    // A count the product did say is written as it said it.
    at.console.signal({ text: "Again." });
    await until("the second message", () => session.sent.length === 2);
    session.emit(
      { type: "taken" },
      {
        type: "turn_completed",
        tokens: { read: 12, cached: 0, written: undefined, context: undefined },
      },
    );
    await at.console.turnOver(2);
    const counted = [...at.console.kept.values()]
      .flat()
      .filter((event) => event.text === "The turn completed.");
    expect(counted.at(-1)?.data).toEqual({ turn: "completed", read: 12, cached: 0 });
  });
});

describe("what the runner says to an agent that works elsewhere, and of what it cannot know", () => {
  const moment = (iso: string): string => iso.slice(0, 16).replace("T", " ");

  it("says that the machine that slept is the runner's (ADR-0381)", () => {
    const slept = { from: SINCE, to: SEEN, lasted: SEEN - SINCE, times: 1 };
    const beside = sleptOf(slept, { mark: "k3f9a2", moment });
    expect(beside).toContain("this machine was asleep, most likely");
    expect(sleptOf(slept, { mark: "k3f9a2", moment, away: true })).toBe(
      beside.replace(
        "this machine was asleep",
        "the machine it runs on, which is not the one you work on, was asleep",
      ),
    );
  });

  it("names a file its runner did not write by the command that writes it, behind the session's mark (ADR-0381)", () => {
    const file = { name: "plan].pdf\n[console", contentType: "application/pdf", size: 5, fetch: 7 };
    const line = attachedLine({ ...file, path: undefined, picture: undefined }, "k3f9a2");
    // What a sender named the file cannot end the line, nor begin one of the console's.
    expect(line.split("\n")).toHaveLength(1);
    expect(line.startsWith("[console k3f9a2 · attached file: ")).toBe(true);
    expect(line.endsWith(`work/inbox/7/: ${fetchCommand(7)}]`)).toBe(true);
    expect(line.slice(0, -1)).not.toContain("]");
    expect(fetchCommand(7)).toBe("console agent signals me --files 7");
  });

  it("names what it is not known to have reached the agent, and the page of the record that holds it (ADR-0384)", () => {
    const one = unsureWords(rangesOf([7]));
    expect(one).toContain(
      "Whether you took #7 is not known: the call that handed it to your product",
    );
    expect(one.endsWith("read it now: console agent signals me --json --before 8 --limit 1")).toBe(
      true,
    );
    const three = unsureWords(rangesOf([4, 9, 6]));
    expect(three).toContain("Whether you took #4, #6, #9 is not known: the call that handed them");
    expect(three.endsWith("console agent signals me --json --before 10 --limit 6")).toBe(true);
    // However many came together, they are one range, and the command reads exactly them.
    const sixty = unsureWords([[2, 61]]);
    expect(sixty).toContain("Whether you took #2-#61 is not known");
    expect(
      sixty.endsWith("read them now: console agent signals me --json --before 62 --limit 60"),
    ).toBe(true);
    // Wider than a page of the record: read a page at a time, down to the oldest of them.
    const wide = unsureWords([[1, 450]]);
    expect(wide).toContain("Whether you took #1-#450 is not known");
    expect(
      wide.endsWith(
        "read them now, a page at a time, each page after the first with --before set to the lowest number the page before printed, down to #1: console agent signals me --json --before 451 --limit 200",
      ),
    ).toBe(true);
    // More ranges than a line names: the newest are named, and those before them counted, with
    // what the runner keeps no more.
    const apart = Array.from({ length: 50 }, (_, index) => 1 + index * 10);
    const many = unsureWords(rangesOf(apart));
    expect(many).toContain("Whether you took #101, #111, ");
    expect(many).toContain("#491 and 10 signals before #101 is not known");
    expect(
      many.endsWith(
        "as far back as still matters: console agent signals me --json --before 492 --limit 200",
      ),
    ).toBe(true);
    expect(many.split("\n")).toHaveLength(1);
    expect(many.length).toBeLessThan(900);
    expect(unsureWords(rangesOf(apart), 3)).toContain(
      "#491 and 13 signals before #101 is not known",
    );
    expect(unsureWords([[7, 7]], 1)).toContain(
      "Whether you took #7 and 1 signal before #7 is not known: the call that handed them",
    );
  });

  it("says of a cut what the runner lost and not what the agent did (ADR-0381)", () => {
    const cut: Cut = { since: SINCE, at: SEEN, by: "machine", turn: true, times: 2, signals: [3] };
    const options = { moment, follow: 1, named: [], again: true, resumed: true };
    const beside = cutWords({ ...cut, call: "systemctl restart" }, options);
    const away = cutWords(
      { ...cut, call: "systemctl restart", away: true },
      { ...options, away: true },
    );
    expect(beside).toContain("Your turn was cut");
    expect(beside).toContain("> systemctl restart");
    expect(away).toContain("Your runner lost sight of your turn");
    // Nothing the agent ran where it works ended a process on another machine.
    expect(away).not.toContain("systemctl restart");
    expect(away).toContain("It is the 2nd cut in a row");
    expect(away).toContain(
      "Where this conversation holds one of them above already, it reached you before the cut, and is not asked of you twice.",
    );
    expect(
      cutWords(
        { ...cut, by: "product", detail: "with code 1", away: true },
        { ...options, away: true },
      ),
    ).toContain("the process that spoke to your product ended with code 1");
    // A runner begins again for its file and for the account's settings, and the words hold for
    // both (ADR-0385).
    expect(cutWords({ ...cut, by: "changed" }, options)).toContain(
      "the runner ended for a change of its runner.json or of the account's settings",
    );
  });
});
