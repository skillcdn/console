import { describe, expect, it } from "vitest";
import { MAX_OPTION_LABEL_LENGTH, MAX_QUESTION_LENGTH } from "../limits.js";
import { aRunBrief, idOf } from "../testing/fixtures.js";
import { type CliIo, EXIT } from "./cli.js";
import type { Credentials } from "./credentials.js";
import {
  ANSWERED,
  BOB,
  COMMENT,
  DECISION,
  ME,
  PERSON,
  RUN,
  TASK,
  WHEN,
  WHEN_SAID,
} from "./testing/board.js";
import {
  fakeConsole,
  fileOf,
  IN,
  MISSING,
  memoryFiles,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  OTHER,
  one,
  pageOf,
  peopleOf,
  refusalOf,
  UNBOUND,
} from "./testing/cli.js";

// Decisions: asked, waited for, answered and followed up.

describe("the console command", () => {
  it("says a question longer than one may be, and where the rest goes, before the console is asked", async () => {
    const { calls, cli, refuses } = fakeConsole({});
    const long = "x".repeat(MAX_QUESTION_LENGTH + 1);
    const asked = await cli(`ask "${long}" --option Done --option "Not now"`, {
      exit: EXIT.usage,
    });
    expect(asked.err()).toContain(
      `The question is ${MAX_QUESTION_LENGTH + 1} characters, and one is at most ${MAX_QUESTION_LENGTH}`,
    );
    expect(asked.err()).toContain("--body");
    // And an option's label, by its own bound.
    await refuses(
      ["ask", "Which?", "--option", "y".repeat(MAX_OPTION_LABEL_LENGTH + 1), "--option", "b"],
      `at most ${MAX_OPTION_LABEL_LENGTH}`,
    );
    expect(calls).toEqual([]);
  });

  it("does not wait at the terminal as an agent account, which the answer wakes, unless it is asked to", async () => {
    // The decision as the console answers it to an account that raised it: raised by the account.
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const raised = { ...DECISION, raisedBy: mira };
    const { calls, cli } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: raised },
    });
    const h = await cli("ask Which? --option a --option b", {
      exit: EXIT.waiting,
    });
    // Raised, and nothing asked of the console after: nobody waits sixty seconds where nobody sits.
    expect(calls.map((call) => call.key)).toEqual([OPEN_RUNS, `POST ${IN}/decisions`]);
    expect(h.out()).toContain(`Asked alice, on your run on #7: decision ${DECISION.id}\n`);
    expect(h.out()).toContain(
      `The answer wakes you: go on with other work meanwhile, and with #7 when it comes. The run stays open while the decision waits.`,
    );
    expect(h.out()).not.toContain("Keep waiting with");
    expect(h.out()).not.toContain("--wait 100");
    // With --json the decision alone, as raised.
    const asJson = await cli("ask Which? --option a --option b --json", {
      exit: EXIT.waiting,
    });
    expect(JSON.parse(asJson.out()).id).toBe(DECISION.id);
    // Asked to wait, it waits as anyone does, and says how to wait on.
    const waited = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [
        { body: raised },
        { body: { ...ANSWERED, raisedBy: mira } },
      ],
    });
    const patient = await waited.cli("ask Which? --option a --option b --wait 100");
    expect(patient.out()).toContain("Answered: 2) Change it, by bob");
    expect(waited.calls.some((call) => call.key.includes("?wait="))).toBe(true);
    // A person's agent waits as before: somebody attends it.
    const person = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [{ body: DECISION }, { body: ANSWERED }],
    });
    await person.cli("ask Which? --option a --option b");
    expect(person.calls.some((call) => call.key.includes("?wait="))).toBe(true);
  });

  it("says the account's words, not an attended agent's, when an agent account's wait runs out", async () => {
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const raised = { ...DECISION, raisedBy: mira };
    const table = {
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      // However many seconds of the wait are left when the console is asked, it has no answer.
      ...Object.fromEntries(
        [1, 2, 3, 4, 5].map((seconds) => [
          `GET ${IN}/decisions/${DECISION.id}?wait=${seconds}`,
          { body: raised },
        ]),
      ),
    };
    const words = `The answer wakes you: go on with other work meanwhile, and with #7 when it comes. The run stays open while the decision waits.`;
    // A wait of five seconds, on a clock that passes them: the console is asked once and has no answer.
    let clock = 0;
    const waited = fakeConsole(table);
    const h = await waited.cli("ask Which? --option a --option b --wait 5", {
      now: () => {
        clock += 1000;
        return clock;
      },
      exit: EXIT.waiting,
    });
    expect(waited.calls.some((call) => call.key.includes("?wait="))).toBe(true);
    expect(h.out()).toContain(words);
    expect(h.out()).not.toContain("Keep waiting with");
    expect(h.out()).not.toContain("--wait 100");
    // Asked not to wait at all, it says the same.
    const none = await fakeConsole(table).cli("ask Which? --option a --option b --wait 0", {
      exit: EXIT.waiting,
    });
    expect(none.out()).toContain(words);
    expect(none.out()).not.toContain("Keep waiting with");
    // A person's agent whose wait runs out is told how to wait on, as before.
    const person = await fakeConsole({
      ...table,
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
    }).cli("ask Which? --option a --option b --wait 0", {
      exit: EXIT.waiting,
    });
    expect(person.out()).toContain(`console decision ${DECISION.id} --wait 100`);
    expect(person.out()).not.toContain("The answer wakes you");
  });

  it("ends a wait on a decision in the account's words where the command is signed in as the account that raised it", async () => {
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const raised = { ...DECISION, raisedBy: mira };
    const waits = {
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: raised },
      [`GET ${IN}/decisions/${DECISION.id}?wait=5`]: { body: raised },
    };
    const passing = () => {
      let clock = 0;
      return () => {
        clock += 5000;
        return clock;
      };
    };
    // The login kept says what the command is: the account itself (`login --self`).
    const itself: Credentials = {
      default: ORIGIN,
      logins: [
        {
          url: ORIGIN,
          account: "acme-mira",
          token: "cns_a_session",
          agent: undefined,
          since: undefined,
          self: true,
        },
      ],
    };
    const account = await fakeConsole(waits).cli(`decision ${DECISION.id} --wait 5`, {
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
      exit: EXIT.waiting,
    });
    expect(account.out()).toBe(
      `Decision ${DECISION.id} still waits for a person. The answer wakes you: go on with other work meanwhile, and with #7 when it comes. The run stays open while the decision waits.\n`,
    );
    // A decision raised about a task with no run (ADR-0255) names no run that waits.
    const about = await fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: { ...raised, run: null } },
      [`GET ${IN}/decisions/${DECISION.id}?wait=5`]: { body: { ...raised, run: null } },
    }).cli(`decision ${DECISION.id} --wait 5`, {
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
      exit: EXIT.waiting,
    });
    expect(about.out()).toBe(
      `Decision ${DECISION.id} still waits for a person. The answer wakes you: go on with other work meanwhile.\n`,
    );
    // A person's agent that waits for the same decision is told how to wait on: the decision
    // says an account raised it, and not who asks.
    const agent = await fakeConsole(waits).cli(`decision ${DECISION.id} --wait 5`, {
      store: memoryStore(one(ORIGIN, "cns_t_secret")).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
      exit: EXIT.waiting,
    });
    expect(agent.out()).toContain(`Keep waiting with: console decision ${DECISION.id} --wait 100`);
    expect(agent.out()).not.toContain("The answer wakes you");
    // Asked at a console and in a project it named, it waits on there and nowhere else.
    const named = await fakeConsole(waits).cli(
      `decision ${DECISION.id} --wait 5 --project web --url ${ORIGIN}`,
      {
        store: memoryStore({ ...one(ORIGIN, "cns_t_secret"), default: OTHER }).store,
        now: passing(),
        exit: EXIT.waiting,
      },
    );
    expect(named.out()).toContain(
      `Keep waiting with: console decision ${DECISION.id} --wait 100 --project web --url ${ORIGIN}, as often`,
    );
    // An account that waits for a decision another raised is not woken by its answer, and is
    // not told it will be.
    const other = await fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=5`]: { body: DECISION },
    }).cli(`decision ${DECISION.id} --wait 5`, {
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
      exit: EXIT.waiting,
    });
    expect(other.out()).toContain("Keep waiting with");
  });

  it("asks about a task without a run, as whoever judges it does: --task (ADR-0255)", async () => {
    const up = { ...TASK, state: "in_review" };
    const bob = {
      ...PERSON,
      id: "0199c4d8-0000-7000-8000-000000000002",
      login: "bob",
      name: "Bob",
    };
    const about = { ...DECISION, run: null, decider: bob, deciders: [bob] };
    const table = {
      [`GET ${IN}/tasks/7`]: { body: up },
      [OPEN_RUNS]: pageOf({ ...RUN, taskId: idOf(17), taskNumber: 17 }),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(),
      "GET /api/v1/people?login=bob": peopleOf(bob),
      [`POST ${IN}/decisions`]: { status: 201, body: about },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, run: null, decider: bob, deciders: [bob] },
      },
    };
    const ask = ["ask", "Which?", "--option", "a", "--option", "b", "--to", "bob", "--task", "7"];
    const { calls, cli } = fakeConsole(table);
    const h = await cli(ask);
    // No run of the asker is open on it: the decision is about the task alone.
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/tasks/7`,
      OPEN_RUNS,
      "GET /api/v1/me",
      `GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`,
      "GET /api/v1/people?login=bob",
      `POST ${IN}/decisions`,
      `GET ${IN}/decisions/${DECISION.id}?wait=50`,
    ]);
    expect(calls.find((call) => call.key === `POST ${IN}/decisions`)?.body).toEqual({
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
      taskId: TASK.id,
      deciderIds: [bob.id],
    });
    expect(h.out().split("\n").slice(0, 4)).toEqual([
      `Asked bob, about #7: decision ${DECISION.id}`,
      `page: ${ORIGIN}/projects/web/decisions/${DECISION.id}`,
      `Answered: 2) Change it, by bob at ${WHEN_SAID}`,
      "Note: Carefully.",
    ]);
    // An agent account is told what the answer wakes it for: the verdict, where the task is up
    // for review, which it stays while the decision waits.
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const asked = fakeConsole({
      ...table,
      [`POST ${IN}/decisions`]: { status: 201, body: { ...about, raisedBy: mira } },
    });
    const account = await asked.cli(ask, { exit: EXIT.waiting });
    expect(asked.calls.some((call) => call.key.includes("?wait="))).toBe(false);
    expect(account.out()).toContain(
      "The answer wakes you: go on with other work meanwhile, and with the verdict on #7 when it comes. The task stays in review while the decision waits.\n",
    );
    expect(account.out()).not.toContain("--run");
    // Another member judges it: the answer wakes the account for the task, and no verdict of its.
    const others = fakeConsole({
      ...table,
      [`GET ${IN}/tasks/7`]: { body: { ...up, reviewer: bob } },
      [`POST ${IN}/decisions`]: { status: 201, body: { ...about, raisedBy: mira } },
    });
    const beside = await others.cli(ask, { exit: EXIT.waiting });
    expect(beside.out()).toContain(
      "The answer wakes you: go on with other work meanwhile, and with #7 when it comes.\n",
    );
    expect(beside.out()).not.toContain("verdict");
    // About a task in another state, the same without a word of a verdict.
    const ready = fakeConsole({
      ...table,
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/decisions`]: { status: 201, body: { ...about, raisedBy: mira } },
    });
    const early = await ready.cli(ask, { exit: EXIT.waiting });
    expect(early.out()).toContain(
      "The answer wakes you: go on with other work meanwhile, and with #7 when it comes.\n",
    );
    expect(early.out()).not.toContain("verdict");
    // A person's agent whose wait runs out is told how to wait on, and of no run that waits.
    const still = fakeConsole({
      ...table,
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: about },
    });
    const attended = await still.cli([...ask, "--wait", "0"], { exit: EXIT.waiting });
    expect(attended.out()).toContain(
      `Decision ${DECISION.id} still waits for a person. Keep waiting with: console decision ${DECISION.id} --wait 100, as often as needed.`,
    );
    expect(attended.out()).not.toContain("the run waits");
    // A run is named by its task or by its id, and one of them is said: nothing is sent.
    const both = fakeConsole(table);
    await both.refuses([...ask, "--run", RUN.id], "Say one of --task and --run");
    expect(both.calls).toEqual([]);
  });

  it("says, where a question is asked with no open run, how one is asked about a task", async () => {
    const none = fakeConsole({
      [OPEN_RUNS]: pageOf(),
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: pageOf(),
    });
    const h = await none.cli("ask Which? --option a --option b", {
      exit: EXIT.failed,
    });
    expect(h.err()).toBe(
      "run.none: no run of yours is open in this project. Take a task first: console take <number>; or ask about a task you hold no run on, one that is up for your verdict say: --task <number|id>\n",
    );
    // Another command on a run is told nothing of it.
    const report = await none.cli("report x", { exit: EXIT.failed });
    expect(report.err()).not.toContain("--task");
  });

  it("asks, waits for the answer, and says when the decision still waits", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [{ body: DECISION }, { body: ANSWERED }],
    });
    const h = await cli('ask "Keep the old behaviour?" --option "Keep it" --option "Change it"');
    expect(calls[1]?.body).toEqual({
      question: "Keep the old behaviour?",
      options: [{ label: "Keep it" }, { label: "Change it" }],
      runId: RUN.id,
    });
    expect(h.out()).toContain(`Asked alice, on your run on #7: decision ${DECISION.id}\n`);
    // Its options are what whoever asked has just written, and are not said back.
    expect(h.out()).not.toContain("  2) Change it");
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(h.out()).toContain("Note: Carefully.");

    const unanswered = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
    });
    const u = await unanswered.cli("ask Which? --option a --option b --wait 0", {
      exit: EXIT.waiting,
    });
    expect(u.out()).toContain(`console decision ${DECISION.id} --wait 100`);
    expect(unanswered.calls.map((call) => call.key)).toEqual([OPEN_RUNS, `POST ${IN}/decisions`]);

    // On --json the decision is printed as soon as it is raised, so a wait cut short loses no id.
    const asJson = await unanswered.cli("ask Which? --option a --option b --wait 0 --json", {
      exit: EXIT.waiting,
    });
    expect(JSON.parse(asJson.out()).id).toBe(DECISION.id);

    await refuses("ask Alone? --option a", "Give 2 to 10 options, one --option each");

    // Addressed to another person of the project (ADR-0042): the login is looked up, the id sent.
    const addressed = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`POST ${IN}/decisions`]: {
        status: 201,
        body: { ...DECISION, decider: BOB, deciders: [BOB] },
      },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, decider: BOB, deciders: [BOB] },
      },
    });
    const a = await addressed.cli("ask Which? --option a --option b --to bob");
    expect(addressed.calls.find((call) => call.key === `POST ${IN}/decisions`)?.body).toEqual({
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
      deciderIds: [BOB.id],
    });
    expect(a.out()).toContain(`Asked ${BOB.login}, on your run on #${TASK.number}: decision `);
    // Several people (ADR-0057): --to given again, the ids sent together, the first of them as before.
    const CAROL = {
      ...BOB,
      id: "0199c4d8-0000-7000-8000-000000000003",
      login: "carol",
      name: "Carol",
    };
    const several = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "GET /api/v1/people?login=carol": peopleOf(CAROL),
      [`POST ${IN}/decisions`]: {
        status: 201,
        body: { ...DECISION, decider: BOB, deciders: [BOB, CAROL] },
      },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, decider: BOB, deciders: [BOB, CAROL] },
      },
    });
    const both = await several.cli("ask Which? --option a --option b --to bob --to carol --to bob");
    expect(several.calls.find((call) => call.key === `POST ${IN}/decisions`)?.body).toEqual({
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
      deciderIds: [BOB.id, CAROL.id],
    });
    expect(both.out()).toContain("Asked bob, carol, on your run on #7: decision ");
    await addressed.refuses(
      "ask Which? --option a --option b --to none",
      "Say whom the decision is for: --to",
    );
  });

  it("puts files on a decision with --attach, the decision and its files as one form (ADR-0055)", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = {
      id: "0199c4d8-0000-7000-8000-000000000031",
      file: { name: "a.png", size: 4, contentType: "image/png", sha256: "x" },
    };
    const { calls, cli, refuses } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: { ...DECISION, files: [file] } },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: { ...DECISION, files: [file] } },
    });
    const io: Partial<CliIo> = {
      readBytes: async (path) => {
        if (!path.startsWith("shots/")) {
          throw new Error("no such file");
        }
        return bytes;
      },
    };
    const h = await cli('ask "Which look?" --option a --option b --attach shots/a.png --wait 0', {
      ...io,
      exit: EXIT.waiting,
    });
    const form = calls[1]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    expect(JSON.parse((form as FormData).get("decision") as string)).toEqual({
      question: "Which look?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
    });
    const parts = (form as FormData).getAll("file");
    expect(parts.map((part) => (part as File).name)).toEqual(["a.png"]);
    expect(parts.map((part) => (part as File).type)).toEqual(["image/png"]);
    expect(h.out()).toContain(
      `Asked alice, with 1 file, on your run on #7: decision ${DECISION.id}\n`,
    );
    // The decision read back names each file with the command that reads it.
    const read = await cli(`decision ${DECISION.id}`, io);
    expect(read.out()).toContain(`file: a.png (4 bytes, image/png): console file ${file.id}`);
    await refuses(
      "ask Which? --option a --option b --attach elsewhere/x.png",
      "No file could be read at elsewhere/x.png",
      { exit: EXIT.failed, ...io },
    );
  });

  it("lists one's own decisions across the projects with --mine, the waiting first (ADR-0042)", async () => {
    const web = {
      key: "web",
      name: "The web app",
      color: null,
      symbol: null,
      glyph: null,
      icon: null,
    };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/decisions?limit=50&offset=0": pageOf({
        project: web,
        decision: { ...DECISION, decider: BOB, deciders: [BOB] },
      }),
      "GET /api/v1/decisions?open=true&limit=50&offset=0": pageOf(),
      "GET /api/v1/decisions?raised=true&limit=50&offset=0": pageOf(),
    });
    const h = await cli("decisions --mine");
    expect(h.out()).toContain(`web  ${DECISION.id}  waiting  ${DECISION.question}`);
    // Whom it is for, and when it was asked: since when it waits.
    expect(h.out()).toContain(`for ${BOB.login}, at ${WHEN_SAID})`);
    const open = await cli("decisions --mine --open");
    expect(open.out()).toContain("No decisions of yours.");
    const raised = await cli("decisions --raised");
    expect(raised.out()).toContain("No decisions you asked of others.");
    expect(
      calls.some((call) => call.key === "GET /api/v1/decisions?raised=true&limit=50&offset=0"),
    ).toBe(true);
    // Needs no project: nothing of the project's was asked for.
    expect(calls.every((call) => !call.key.includes("/projects/"))).toBe(true);
    // The command asks for the one list or for what waits alone, never for the answered alone,
    // which a console answers apart from 0.7.4 on (ADR-0291): its listing reads as it did.
    expect(calls.every((call) => !call.key.includes("open=false"))).toBe(true);
  });

  it("writes a person's answer on a decision in their name, an option or an answer of their own (ADR-0042)", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: { status: 200, body: ANSWERED },
    });
    const h = await cli(`answer ${DECISION.id} --option 2 --note "Said in chat on the 26th."`);
    expect(calls[0]?.body).toEqual({
      option: "2",
      note: "Said in chat on the 26th.",
      revision: 0,
    });
    // Where the decision stands now: its head and its answer, never the note or the options,
    // which the caller has just typed or read (ADR-0218).
    expect(h.out()).toContain(`decision ${DECISION.id}: Keep the old behaviour?`);
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(h.out()).not.toContain("Carefully.");
    expect(h.out()).not.toContain("options:");
    await cli(`answer ${DECISION.id} --own "Neither: wait a week"`);
    expect(calls[1]?.body).toEqual({ own: "Neither: wait a week", revision: 0 });
    // One of the two, not both and not neither.
    await refuses(`answer ${DECISION.id}`, "Say the option chosen");
    await refuses(`answer ${DECISION.id} --option 1 --own x`, "Say the option chosen");
  });

  it("says that a question was changed since it was asked, and answers the one that was read (ADR-0055)", async () => {
    const changed = { ...DECISION, body: "Ten seats, for ten years.", revision: 2 };
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: changed },
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: [
        {
          status: 409,
          body: {
            error: {
              code: "decision.changed_meanwhile",
              message: "It changed.",
              decision: changed,
            },
          },
        },
        { body: ANSWERED },
      ],
    });
    // Whoever read it before is told how to read it again, and not the count: an answer that
    // named it now would be to a text nobody read.
    const late = await cli(`answer ${DECISION.id} --option 2`, { exit: EXIT.failed });
    expect(calls.at(-1)?.body).toEqual({ option: "2", revision: 0 });
    expect(late.err()).toContain("console decision <id>");
    expect(late.err()).not.toContain("--revision");
    expect(late.err()).not.toContain("Ten seats");
    // The reading says what the answer then says back.
    const read = await cli(`decision ${DECISION.id}`);
    expect(read.out()).toContain(
      `waits for ${PERSON.login}. Changed since it was asked: answer it with --revision 2.`,
    );
    await cli(`answer ${DECISION.id} --option 2 --revision 2`);
    expect(calls.at(-1)?.body).toEqual({ option: "2", revision: 2 });
    await refuses(`answer ${DECISION.id} --option 2 --revision two`, "Not a version number: two");
  });

  it("says nothing of a change where the question is as it was asked", async () => {
    const { cli } = fakeConsole({ [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION } });
    expect((await cli(`decision ${DECISION.id}`)).out()).not.toContain("hanged");
  });

  it("asks what costs money with --cost, of whoever the console says answers it (ADR-0374)", async () => {
    const raised = {
      ...DECISION,
      decider: BOB,
      deciders: [BOB],
      cost: { for: "40 dollars a month", mayAnswer: false },
    };
    const { calls, cli, refuses } = fakeConsole({
      [OPEN_RUNS]: pageOf(RUN),
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: raised },
    });
    const asking = ["ask", "A seat?", "--option", "a", "--option", "b", "--wait", "0"];
    const h = await cli([...asking, "--cost", "40 dollars a month"], { exit: EXIT.waiting });
    // Nobody is named: who answers is the console's to say, and the command prints whom it asked.
    expect(calls.at(-1)?.body).toEqual({
      question: "A seat?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
      cost: "40 dollars a month",
    });
    expect(h.out()).toContain("Asked bob, on your run on #7: decision ");
    expect(h.err()).toBe("");
    const read = await cli(`decision ${DECISION.id}`);
    expect(read.out()).toContain("\ncost: 40 dollars a month\n");
    expect(read.out()).toContain("waits for bob. Not yours to answer.");
    await refuses([...asking, "--cost", "a".repeat(MAX_OPTION_LABEL_LENGTH + 1)], "--cost is ");
  });

  it("writes down whose answer an account was given elsewhere, and says who may where another tries (ADR-0374)", async () => {
    const waiting = { ...DECISION, decider: BOB, deciders: [BOB], cost: { for: "40 dollars" } };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: [
        { body: ANSWERED },
        {
          status: 403,
          body: {
            error: {
              code: "decision.for_supervisors",
              message: "It is for a cost.",
              decision: waiting,
            },
          },
        },
      ],
    });
    // With whose word it was, where Bob left this one question to a colleague (ADR-0418).
    const note = "As carol says, who said yes.";
    await cli(["answer", DECISION.id, "--option", "1", "--by", "bob", "--note", note]);
    expect(calls.at(-1)?.body).toEqual({ option: "1", by: BOB.id, note, revision: 0 });
    const refused = await cli(`answer ${DECISION.id} --option 1`, { exit: EXIT.failed });
    expect(refused.err()).toContain("decision.for_supervisors");
    expect(refused.err()).toContain("It waits for bob.");
    expect(refused.err()).toContain("--by <member>");
    await refuses(`answer ${DECISION.id} --option 1 --by none`, "Say whose answer it is");
  });

  it("waits for a decision for as long as it is told, a request at a time", async () => {
    let clock = 0;
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=40`]: { body: DECISION },
    });
    // Every look at the clock is forty seconds later than the last.
    await cli(`decision ${DECISION.id} --wait 120`, {
      now: () => (clock += 40_000),
      exit: EXIT.waiting,
    });
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/decisions/${DECISION.id}`,
      `GET ${IN}/decisions/${DECISION.id}?wait=50`,
      `GET ${IN}/decisions/${DECISION.id}?wait=40`,
    ]);
    const shown = await cli(`decision ${DECISION.id}`);
    expect(shown.out()).toContain(`waits for ${PERSON.login}.`);
  });

  it("reaches a decision outside the project it works in, wherever it is (ADR-0068), and answers it there", async () => {
    const elsewhere = { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null };
    const reached = { project: elsewhere, decision: DECISION, mayAnswer: true };
    const answered = {
      ...DECISION,
      answer: { option: "1", note: null, by: PERSON, at: "2026-11-08T09:00:00.000Z", agent: null },
    };
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: refusalOf(
        404,
        "decision.not_found",
        "The decision was not found.",
      ),
      [`GET /api/v1/decisions/${DECISION.id}`]: { body: reached },
      [`GET /api/v1/decisions/${DECISION.id}?wait=50`]: {
        body: { ...reached, decision: answered },
      },
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: refusalOf(
        404,
        "decision.not_found",
        "The decision was not found.",
      ),
      [`POST /api/v1/decisions/${DECISION.id}/answer`]: { body: answered },
    });
    // Not in this project: the console is asked for the decision wherever it is.
    const read = await cli(`decision ${DECISION.id}`);
    expect(read.out()).toContain(DECISION.question);
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/decisions/${DECISION.id}`,
      `GET /api/v1/decisions/${DECISION.id}`,
    ]);
    // Waiting goes the same way, and an answer is written where the decision is.
    const waited = await cli(`decision ${DECISION.id} --wait 60`);
    expect(waited.out()).toContain("Answered: 1)");
    await cli(`answer ${DECISION.id} --option 1`);
    expect(calls.at(-1)?.key).toBe(`POST /api/v1/decisions/${DECISION.id}/answer`);
    // With no project bound at all, the decision is reached wherever it is, straight away.
    const before = calls.length;
    await cli(`decision ${DECISION.id}`, { env: UNBOUND });
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      `GET /api/v1/decisions/${DECISION.id}`,
    ]);
    // A decision that is nobody's: not found.
    const none = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: refusalOf(
        404,
        "decision.not_found",
        "The decision was not found.",
      ),
      [`GET /api/v1/decisions/${DECISION.id}`]: MISSING,
    });
    await none.refuses(`decision ${DECISION.id}`, "decision.not_found", { exit: EXIT.failed });
  });

  it("names the files of a decision reached outside the project by the decision, and reads them at its address (ADR-0068)", async () => {
    const elsewhere = { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null };
    const attached = {
      id: "0199c4d8-0000-7000-8000-000000000032",
      file: { name: "plan.pdf", size: 3, contentType: "application/pdf", sha256: "x" },
    };
    const decision = { ...DECISION, files: [attached] };
    const bytes = new Uint8Array([37, 80, 68]);
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: refusalOf(
        404,
        "decision.not_found",
        "The decision was not found.",
      ),
      [`GET /api/v1/decisions/${DECISION.id}`]: {
        body: { project: elsewhere, decision, mayAnswer: true },
      },
      [`GET /api/v1/decisions/${DECISION.id}/files/${attached.id}`]: fileOf(
        bytes,
        "application/pdf",
        `attachment; filename="plan.pdf"`,
      ),
      [`GET /api/v1/decisions/${DECISION.id}/files/${TASK.id}`]: refusalOf(
        404,
        "file.not_found",
        "The file was not found.",
      ),
    });
    const { written, writeBytes } = memoryFiles();
    // Reached at its own address, it names each file with the command that reads it there.
    const read = await cli(`decision ${DECISION.id}`);
    expect(read.out()).toContain(
      `file: plan.pdf (3 bytes, application/pdf): console file ${attached.id} --decision ${DECISION.id}`,
    );
    // Which reads it by the decision, and nothing of the project.
    calls.length = 0;
    const saved = await cli(`file ${attached.id} --decision ${DECISION.id}`, { writeBytes });
    expect(calls.map((call) => call.key)).toEqual([
      `GET /api/v1/decisions/${DECISION.id}/files/${attached.id}`,
    ]);
    expect(written).toEqual([{ path: "plan.pdf", name: "plan.pdf", bytes, keep: true }]);
    expect(saved.out()).toBe("Saved plan.pdf (3 bytes, application/pdf) at /work/app/plan.pdf\n");
    // A file that is not the decision's is not found, as one out of reach is.
    await refuses(`file ${TASK.id} --decision ${DECISION.id}`, "file.not_found", {
      exit: EXIT.failed,
    });
  });

  it("reads a file of a task by its name, the newest of that name, as a comment prints it", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]);
    const file = (nth: number, name: string) => ({
      id: idOf(nth),
      file: { name, size: 4, contentType: "image/png", sha256: "ab".repeat(32) },
    });
    const image = fileOf(bytes, "image/png", 'attachment; filename="look.png"');
    const ONE = { kind: "file", url: null, label: null };
    const LATER = "2026-10-09T11:00:00.000Z";
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/tasks/${TASK.id}/follow`]: { body: { on: true, usual: true, all: false } },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: {
        body: {
          items: [
            { ...COMMENT, files: [file(81, "look.png")] },
            {
              ...COMMENT,
              id: idOf(61),
              files: [file(82, "look.png"), file(83, "a & b.png"), file(88, "draft.md")],
            },
          ],
        },
      },
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf({
        ...aRunBrief({ id: idOf(20), person: PERSON }),
        artifacts: [
          { ...file(84, "notes.md"), ...ONE, createdAt: WHEN },
          { ...file(85, "notes.md"), ...ONE, createdAt: LATER },
          // As a Mac writes it: each syllable in its parts.
          { ...file(86, "회의록.md".normalize("NFD")), ...ONE, createdAt: LATER },
          { ...file(87, "draft.md"), ...ONE, createdAt: LATER },
        ],
      }),
      ...Object.fromEntries([82, 85, 86, 87].map((nth) => [`GET ${IN}/files/${idOf(nth)}`, image])),
    });
    // The name is printed where it means that file: not for an older one of the same name, nor
    // where a shell would read it as more than one word, which is another member's to write.
    const task = (await cli("task 7 --comments all")).out();
    expect(task).toContain(`file look.png (4 bytes): console file ${idOf(81)}\n`);
    expect(task).toContain("file look.png (4 bytes): console file 7 look.png\n");
    expect(task).toContain(`file a & b.png (4 bytes): console file ${idOf(83)}\n`);
    // Nor where a run handed in a newer one of that name, whether or not the runs are printed.
    const byId = `file draft.md (4 bytes): console file ${idOf(88)}\n`;
    expect(task).toContain(byId);
    expect((await cli("task 7")).out()).toContain(byId);
    const { written, writeBytes } = memoryFiles();
    const asked = async (line: string | readonly string[]) => {
      calls.length = 0;
      const said = await cli(line, { writeBytes });
      return { read: calls.at(-1)?.key, err: said.err() };
    };
    // The newest of the name, wherever it was put, with the others named: a thing is handed in
    // again under the name it had, and an older one judged in its place is the wrong one.
    const draft = await asked("file 7 draft.md");
    expect(draft.read).toBe(`GET ${IN}/files/${idOf(87)}`);
    expect(draft.err).toBe(
      `2 files on #7 are called draft.md. This is the newest, handed in by alice, 2026-10-09 11:00Z; before it:\n  console file ${idOf(88)}  in a comment of bob, ${WHEN_SAID}\n`,
    );
    const look = await asked("file 7 look.png");
    expect(look.read).toBe(`GET ${IN}/files/${idOf(82)}`);
    expect(look.err).toContain(`  console file ${idOf(81)}  in a comment of bob, `);
    // Of what was handed in twice the newest too.
    const notes = await asked("file 7 notes.md --out it.md");
    expect(notes.read).toBe(`GET ${IN}/files/${idOf(85)}`);
    expect(notes.err).toContain(`  console file ${idOf(84)}  handed in by alice, `);
    // Typed as people type it, a name kept in parts is that name; and one of a kind says nothing.
    const korean = await asked(["file", "7", "회의록.md".normalize("NFC")]);
    expect(korean).toEqual({ read: `GET ${IN}/files/${idOf(86)}`, err: "" });
    expect(written.map((one) => one.path)).toContain("it.md");
    await refuses(
      "file 7 other.png",
      "file.not_found: no file called other.png is on #7. It has: ",
      { exit: EXIT.failed },
    );
    await refuses("file 7 look.png more", "Say which file: console file <id>");
    await refuses(`file 7 look.png --decision ${DECISION.id}`, "Say which file");
  });

  it("names the five latest of the older files of a name, and counts the rest", async () => {
    const one = (nth: number) => ({
      ...COMMENT,
      id: idOf(40 + nth),
      createdAt: `2026-10-09T0${nth}:00:00.000Z`,
      files: [
        {
          id: idOf(90 + nth),
          file: { name: "look.png", size: 4, contentType: "image/png", sha256: "ab".repeat(32) },
        },
      ],
    });
    const { cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: {
        body: { items: [1, 2, 3, 4, 5, 6, 7, 8].map(one) },
      },
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
      [`GET ${IN}/files/${idOf(98)}`]: fileOf(
        new Uint8Array([1, 2, 3, 4]),
        "image/png",
        'attachment; filename="look.png"',
      ),
    });
    const { writeBytes } = memoryFiles();
    const lines = (await cli("file 7 look.png", { writeBytes })).err().trimEnd().split("\n");
    expect(lines.slice(1).map((line) => line.trim().split("  ")[0])).toEqual([
      ...[97, 96, 95, 94, 93].map((nth) => `console file ${idOf(nth)}`),
      "and 2 older",
    ]);
  });

  it("writes what followed a decision, and reads the record", async () => {
    const grown = { ...ANSWERED, outcome: "We changed it; see [the change](changes/parser)." };
    const { calls, cli } = fakeConsole({
      [`PATCH ${IN}/decisions/${DECISION.id}`]: { body: grown },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: grown },
    });
    let h = await cli(
      `decision ${DECISION.id} --outcome "We changed it; see [the change](changes/parser)."`,
    );
    expect(calls[0]?.body).toEqual({ outcome: "We changed it; see [the change](changes/parser)." });
    // That it is written, and where the decision stands: never the words just typed (ADR-0218).
    expect(h.out()).toBe(
      [
        `decision ${DECISION.id}: Keep the old behaviour?`,
        `asked by Claude Code for ${PERSON.login}, about task #${TASK.number}, at ${WHEN_SAID}`,
        `page: https://console.test/projects/web/decisions/${DECISION.id}`,
        `Answered: 2) Change it, by bob at ${WHEN_SAID}`,
        "what followed: written",
        "",
      ].join("\n"),
    );
    // The record read whole has it.
    h = await cli(`decision ${DECISION.id}`);
    expect(h.out()).toContain(
      "what followed:\n    We changed it; see [the change](changes/parser).",
    );
  });

  it("addresses a waiting decision anew with --to, each person once, and refuses to do two things at once", async () => {
    const passed = { ...DECISION, decider: BOB, deciders: [BOB, PERSON] };
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`PUT ${IN}/decisions/${DECISION.id}/deciders`]: { body: passed },
    });
    const h = await cli(`decision ${DECISION.id} --to bob --to me --to bob`);
    const sent = calls.find((call) => call.key.startsWith("PUT "));
    expect(sent?.body).toEqual({ deciderIds: [BOB.id, PERSON.id] });
    expect(h.out()).toContain(`for ${BOB.login}, ${PERSON.login}`);

    await refuses(`decision ${DECISION.id} --to bob --outcome Done.`, "one thing at a time");
    await refuses(`decision ${DECISION.id} --to none`, "Say whom the decision is for: --to");
  });

  it("writes what followed, and whom a decision is for, in the decision's own project where the directory names none", async () => {
    // A desk names no project, and the wake that brings an answer names the decision alone:
    // the write finds the decision's project as the read does (ADR-0068).
    const HR = "/api/v1/projects/hr";
    const grown = { ...ANSWERED, outcome: "Done as answered." };
    const passed = { ...DECISION, decider: BOB, deciders: [BOB] };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      [`GET /api/v1/decisions/${DECISION.id}`]: {
        body: {
          project: { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null },
          decision: ANSWERED,
          mayAnswer: true,
        },
      },
      [`PATCH ${HR}/decisions/${DECISION.id}`]: { body: grown },
      [`PUT ${HR}/decisions/${DECISION.id}/deciders`]: { body: passed },
      [`PATCH ${IN}/decisions/${DECISION.id}`]: { body: grown },
    });
    const pair = UNBOUND;
    const written = await cli(`decision ${DECISION.id} --outcome "Done as answered."`, {
      env: pair,
    });
    expect(written.out()).toContain("what followed: written");
    expect(written.out()).not.toContain("Done as answered.");
    expect(calls.map((call) => call.key)).toEqual([
      `GET /api/v1/decisions/${DECISION.id}`,
      `PATCH ${HR}/decisions/${DECISION.id}`,
    ]);
    expect(calls.at(-1)?.body).toEqual({ outcome: "Done as answered." });
    const addressed = await cli(`decision ${DECISION.id} --to bob`, { env: pair });
    expect(addressed.out()).toContain("for bob");
    expect(calls.at(-1)?.key).toBe(`PUT ${HR}/decisions/${DECISION.id}/deciders`);
    expect(calls.at(-1)?.body).toEqual({ deciderIds: [BOB.id] });
    // With a project named, nothing changes: the write goes there, and nothing is looked up.
    const before = calls.length;
    await cli(`decision ${DECISION.id} --outcome "Done as answered."`);
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      `PATCH ${IN}/decisions/${DECISION.id}`,
    ]);
    // A decision out of reach is said as that, never as a project to name.
    const nowhere = await fakeConsole({ [`GET /api/v1/decisions/${DECISION.id}`]: MISSING }).cli(
      `decision ${DECISION.id} --outcome Done.`,
      { env: pair, exit: EXIT.failed },
    );
    expect(nowhere.err()).toContain("decision.not_found");
    expect(nowhere.err()).not.toContain("Say which project");
  });

  it("reads an answer of the person's own as one more option, marked as theirs", async () => {
    const own = {
      ...DECISION,
      options: [...DECISION.options, { id: "3", label: "Keep it, but warn", own: true }],
      answer: { option: "3", note: null, by: { ...PERSON, login: "bob" }, at: WHEN, agent: null },
    };
    const { cli } = fakeConsole({ [`GET ${IN}/decisions/${DECISION.id}`]: { body: own } });
    const h = await cli(`decision ${DECISION.id}`);
    expect(h.out()).toContain("  3) Keep it, but warn  (the person's own answer, not one given)");
    expect(h.out()).toContain("Answered: 3) Keep it, but warn, their own answer, by bob");
  });
});
