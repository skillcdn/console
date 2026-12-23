import { describe, expect, it } from "vitest";
import { MAX_OPTION_LABEL_LENGTH, MAX_QUESTION_LENGTH } from "../limits.js";
import { type CliIo, EXIT, runCli } from "./cli.js";
import type { Credentials } from "./credentials.js";
import { ANSWERED, BOB, DECISION, ME, PERSON, RUN, TASK, WHEN } from "./testing/board.js";
import {
  fakeConsole,
  harness,
  IN,
  MISSING,
  memoryStore,
  OPEN_RUNS,
  ORIGIN,
  one,
  SIGNED_IN,
} from "./testing/cli.js";

// Decisions: asked, waited for, answered and followed up.

describe("the console command", () => {
  it("says a question longer than one may be, and where the rest goes, before the console is asked", async () => {
    const { fetch, calls } = fakeConsole({});
    const long = "x".repeat(MAX_QUESTION_LENGTH + 1);
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["ask", long, "--option", "Done", "--option", "Not now"], asked.io)).toBe(
      EXIT.usage,
    );
    expect(asked.err()).toContain(
      `The question is ${MAX_QUESTION_LENGTH + 1} characters, and one is at most ${MAX_QUESTION_LENGTH}`,
    );
    expect(asked.err()).toContain("--body");
    // And an option's label, by its own bound.
    const label = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["ask", "Which?", "--option", "y".repeat(MAX_OPTION_LABEL_LENGTH + 1), "--option", "b"],
        label.io,
      ),
    ).toBe(EXIT.usage);
    expect(label.err()).toContain(`at most ${MAX_OPTION_LABEL_LENGTH}`);
    expect(calls).toEqual([]);
  });

  it("does not wait at the terminal as an agent account, which the answer wakes, unless it is asked to", async () => {
    // The decision as the console answers it to an account that raised it: raised by the account.
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const raised = { ...DECISION, raisedBy: mira };
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: raised },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["ask", "Which?", "--option", "a", "--option", "b"], h.io)).toBe(
      EXIT.waiting,
    );
    // Raised, and nothing asked of the console after: nobody waits sixty seconds where nobody sits.
    expect(calls.map((call) => call.key)).toEqual([OPEN_RUNS, `POST ${IN}/decisions`]);
    expect(h.out()).toContain(`Decision ${DECISION.id} raised on run ${RUN.id}`);
    expect(h.out()).toContain(`decision id: ${DECISION.id}`);
    expect(h.out()).toContain(
      `The answer wakes you: go on with other work meanwhile, and with this run when it comes (--run ${RUN.id}). The run stays open while the decision waits.`,
    );
    expect(h.out()).not.toContain("Keep waiting with");
    expect(h.out()).not.toContain("--wait 100");
    // With --json the decision alone, as raised.
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--json"], asJson.io),
    ).toBe(EXIT.waiting);
    expect(JSON.parse(asJson.out()).id).toBe(DECISION.id);
    // Asked to wait, it waits as anyone does, and says how to wait on.
    const waited = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [
        { body: raised },
        { body: { ...ANSWERED, raisedBy: mira } },
      ],
    });
    const patient = harness({ fetch: waited.fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["ask", "Which?", "--option", "a", "--option", "b", "--wait", "100"],
        patient.io,
      ),
    ).toBe(EXIT.ok);
    expect(patient.out()).toContain("Answered: 2) Change it, by bob");
    expect(waited.calls.some((call) => call.key.includes("?wait="))).toBe(true);
    // A person's agent waits as before: somebody attends it.
    const person = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [{ body: DECISION }, { body: ANSWERED }],
    });
    const attended = harness({ fetch: person.fetch, env: SIGNED_IN });
    expect(await runCli(["ask", "Which?", "--option", "a", "--option", "b"], attended.io)).toBe(
      EXIT.ok,
    );
    expect(person.calls.some((call) => call.key.includes("?wait="))).toBe(true);
  });

  it("says the account's words, not an attended agent's, when an agent account's wait runs out", async () => {
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const raised = { ...DECISION, raisedBy: mira };
    const table = {
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: raised },
      // However many seconds of the wait are left when the console is asked, it has no answer.
      ...Object.fromEntries(
        [1, 2, 3, 4, 5].map((seconds) => [
          `GET ${IN}/decisions/${DECISION.id}?wait=${seconds}`,
          { body: raised },
        ]),
      ),
    };
    const words = `The answer wakes you: go on with other work meanwhile, and with this run when it comes (--run ${RUN.id}). The run stays open while the decision waits.`;
    // A wait of five seconds, on a clock that passes them: the console is asked once and has no answer.
    let clock = 0;
    const waited = fakeConsole(table);
    const h = harness({
      fetch: waited.fetch,
      env: SIGNED_IN,
      now: () => {
        clock += 1000;
        return clock;
      },
    });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--wait", "5"], h.io),
    ).toBe(EXIT.waiting);
    expect(waited.calls.some((call) => call.key.includes("?wait="))).toBe(true);
    expect(h.out()).toContain(words);
    expect(h.out()).not.toContain("Keep waiting with");
    expect(h.out()).not.toContain("--wait 100");
    // Asked not to wait at all, it says the same.
    const none = harness({ fetch: fakeConsole(table).fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0"], none.io),
    ).toBe(EXIT.waiting);
    expect(none.out()).toContain(words);
    expect(none.out()).not.toContain("Keep waiting with");
    // A person's agent whose wait runs out is told how to wait on, as before.
    const person = harness({
      fetch: fakeConsole({ ...table, [`POST ${IN}/decisions`]: { status: 201, body: DECISION } })
        .fetch,
      env: SIGNED_IN,
    });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0"], person.io),
    ).toBe(EXIT.waiting);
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
    const account = harness({
      fetch: fakeConsole(waits).fetch,
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
    });
    expect(await runCli(["decision", DECISION.id, "--wait", "5"], account.io)).toBe(EXIT.waiting);
    expect(account.out()).toBe(
      `Decision ${DECISION.id} still waits for a person. The answer wakes you: go on with other work meanwhile, and with its run when it comes (--run ${RUN.id}). The run stays open while the decision waits.\n`,
    );
    // A decision raised about a task with no run (ADR-0255) names no run that waits.
    const about = harness({
      fetch: fakeConsole({
        [`GET ${IN}/decisions/${DECISION.id}`]: { body: { ...raised, run: null } },
        [`GET ${IN}/decisions/${DECISION.id}?wait=5`]: { body: { ...raised, run: null } },
      }).fetch,
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
    });
    expect(await runCli(["decision", DECISION.id, "--wait", "5"], about.io)).toBe(EXIT.waiting);
    expect(about.out()).toBe(
      `Decision ${DECISION.id} still waits for a person. The answer wakes you: go on with other work meanwhile.\n`,
    );
    // A person's agent that waits for the same decision is told how to wait on: the decision
    // says an account raised it, and not who asks.
    const agent = harness({
      fetch: fakeConsole(waits).fetch,
      store: memoryStore(one(ORIGIN, "cns_t_secret")).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
    });
    expect(await runCli(["decision", DECISION.id, "--wait", "5"], agent.io)).toBe(EXIT.waiting);
    expect(agent.out()).toContain(`Keep waiting with: console decision ${DECISION.id} --wait 100`);
    expect(agent.out()).not.toContain("The answer wakes you");
    // An account that waits for a decision another raised is not woken by its answer, and is
    // not told it will be.
    const other = harness({
      fetch: fakeConsole({
        [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
        [`GET ${IN}/decisions/${DECISION.id}?wait=5`]: { body: DECISION },
      }).fetch,
      store: memoryStore(itself).store,
      env: { CONSOLE_PROJECT: "web" },
      now: passing(),
    });
    expect(await runCli(["decision", DECISION.id, "--wait", "5"], other.io)).toBe(EXIT.waiting);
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
      "GET /api/v1/people?login=bob": { body: { items: [bob], listed: [], organization: null } },
      [`POST ${IN}/decisions`]: { status: 201, body: about },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, run: null, decider: bob, deciders: [bob] },
      },
    };
    const ask = ["ask", "Which?", "--option", "a", "--option", "b", "--to", "bob", "--task", "7"];
    const { fetch, calls } = fakeConsole(table);
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(ask, h.io)).toBe(EXIT.ok);
    // No run is looked for: the task is read for its id, and the decision is about it alone.
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/tasks/7`,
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
    expect(h.out().split("\n").slice(0, 5)).toEqual([
      `Decision ${DECISION.id} raised about task #7; it waits for bob, and no run waits with it.`,
      `decision id: ${DECISION.id}`,
      `page: ${ORIGIN}/projects/web/decisions/${DECISION.id}`,
      "  1) Keep it",
      "  2) Change it",
    ]);
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    // An agent account is told what the answer wakes it for: the verdict, where the task is up
    // for review, which it stays while the decision waits.
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const asked = fakeConsole({
      ...table,
      [`POST ${IN}/decisions`]: { status: 201, body: { ...about, raisedBy: mira } },
    });
    const account = harness({ fetch: asked.fetch, env: SIGNED_IN });
    expect(await runCli(ask, account.io)).toBe(EXIT.waiting);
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
    const beside = harness({ fetch: others.fetch, env: SIGNED_IN });
    expect(await runCli(ask, beside.io)).toBe(EXIT.waiting);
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
    const early = harness({ fetch: ready.fetch, env: SIGNED_IN });
    expect(await runCli(ask, early.io)).toBe(EXIT.waiting);
    expect(early.out()).toContain(
      "The answer wakes you: go on with other work meanwhile, and with #7 when it comes.\n",
    );
    expect(early.out()).not.toContain("verdict");
    // A person's agent whose wait runs out is told how to wait on, and of no run that waits.
    const still = fakeConsole({
      ...table,
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: about },
    });
    const attended = harness({ fetch: still.fetch, env: SIGNED_IN });
    expect(await runCli([...ask, "--wait", "0"], attended.io)).toBe(EXIT.waiting);
    expect(attended.out()).toContain(
      `Decision ${DECISION.id} still waits for a person. Keep waiting with: console decision ${DECISION.id} --wait 100, as often as needed.`,
    );
    expect(attended.out()).not.toContain("the run waits");
    // A run and a task are two ways to ask, and one is said: nothing is sent.
    const both = fakeConsole(table);
    const twice = harness({ fetch: both.fetch, env: SIGNED_IN });
    expect(await runCli([...ask, "--run", RUN.id], twice.io)).toBe(EXIT.usage);
    expect(twice.err()).toContain("--run asks from a run of yours, which then waits");
    expect(both.calls).toEqual([]);
  });

  it("says, where a question is asked with no open run, how one is asked about a task", async () => {
    const none = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [] } },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/runs?open=true&person=${PERSON.id}&brief=true`]: {
        body: { more: false, items: [] },
      },
    });
    const h = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["ask", "Which?", "--option", "a", "--option", "b"], h.io)).toBe(
      EXIT.failed,
    );
    expect(h.err()).toBe(
      "run.none: no run of yours is open in this project. Take a task first: console take <number>; or name a run: --run <id>; or ask about a task you hold no run on, one that is up for your verdict say: --task <number|id>\n",
    );
    // Another command on a run is told nothing of it.
    const report = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["report", "x"], report.io)).toBe(EXIT.failed);
    expect(report.err()).not.toContain("--task");
  });

  it("asks, waits for the answer, and says when the decision still waits", async () => {
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: [{ body: DECISION }, { body: ANSWERED }],
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["ask", "Keep the old behaviour?", "--option", "Keep it", "--option", "Change it"],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls[1]?.body).toEqual({
      question: "Keep the old behaviour?",
      options: [{ label: "Keep it" }, { label: "Change it" }],
      runId: RUN.id,
    });
    expect(h.out()).toContain(`Decision ${DECISION.id} raised on run ${RUN.id}`);
    expect(h.out()).toContain("  2) Change it");
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(h.out()).toContain("Note: Carefully.");

    const unanswered = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: DECISION },
    });
    const u = harness({ fetch: unanswered.fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0"], u.io),
    ).toBe(EXIT.waiting);
    expect(u.out()).toContain(`console decision ${DECISION.id} --wait 100`);
    expect(unanswered.calls.map((call) => call.key)).toEqual([OPEN_RUNS, `POST ${IN}/decisions`]);

    // On --json the decision is printed as soon as it is raised, so a wait cut short loses no id.
    const asJson = harness({ fetch: unanswered.fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["ask", "Which?", "--option", "a", "--option", "b", "--wait", "0", "--json"],
        asJson.io,
      ),
    ).toBe(EXIT.waiting);
    expect(JSON.parse(asJson.out()).id).toBe(DECISION.id);

    const few = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["ask", "Alone?", "--option", "a"], few.io)).toBe(EXIT.usage);

    // Addressed to another person of the project (ADR-0042): the login is looked up, the id sent.
    const addressed = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`POST ${IN}/decisions`]: {
        status: 201,
        body: { ...DECISION, decider: BOB, deciders: [BOB] },
      },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, decider: BOB, deciders: [BOB] },
      },
    });
    const a = harness({ fetch: addressed.fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--to", "bob"], a.io),
    ).toBe(EXIT.ok);
    expect(addressed.calls.find((call) => call.key === `POST ${IN}/decisions`)?.body).toEqual({
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
      deciderIds: [BOB.id],
    });
    expect(a.out()).toContain(`the run waits for ${BOB.login}.`);
    // Several people (ADR-0057): --to given again, the ids sent together, the first of them as before.
    const CAROL = {
      ...BOB,
      id: "0199c4d8-0000-7000-8000-000000000003",
      login: "carol",
      name: "Carol",
    };
    const several = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=carol": {
        body: { items: [CAROL], listed: [], organization: null },
      },
      [`POST ${IN}/decisions`]: {
        status: 201,
        body: { ...DECISION, decider: BOB, deciders: [BOB, CAROL] },
      },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: {
        body: { ...ANSWERED, decider: BOB, deciders: [BOB, CAROL] },
      },
    });
    const both = harness({ fetch: several.fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "ask",
          "Which?",
          "--option",
          "a",
          "--option",
          "b",
          "--to",
          "bob",
          "--to",
          "carol",
          "--to",
          "bob",
        ],
        both.io,
      ),
    ).toBe(EXIT.ok);
    expect(several.calls.find((call) => call.key === `POST ${IN}/decisions`)?.body).toEqual({
      question: "Which?",
      options: [{ label: "a" }, { label: "b" }],
      runId: RUN.id,
      deciderIds: [BOB.id, CAROL.id],
    });
    expect(both.out()).toContain("the run waits for bob, carol.");
    const nobody = harness({ fetch: addressed.fetch, env: SIGNED_IN });
    expect(
      await runCli(["ask", "Which?", "--option", "a", "--option", "b", "--to", "none"], nobody.io),
    ).toBe(EXIT.usage);
  });

  it("puts files on a decision with --attach, the decision and its files as one form (ADR-0055)", async () => {
    const bytes = new Uint8Array([137, 80, 78, 71]);
    const file = {
      id: "0199c4d8-0000-7000-8000-000000000031",
      file: { name: "a.png", size: 4, contentType: "image/png", sha256: "x" },
    };
    const { fetch, calls } = fakeConsole({
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`POST ${IN}/decisions`]: { status: 201, body: { ...DECISION, files: [file] } },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: { ...DECISION, files: [file] } },
    });
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        readBytes: async (path) => {
          if (!path.startsWith("shots/")) {
            throw new Error("no such file");
          }
          return bytes;
        },
      });
    const h = io();
    expect(
      await runCli(
        [
          "ask",
          "Which look?",
          "--option",
          "a",
          "--option",
          "b",
          "--attach",
          "shots/a.png",
          "--wait",
          "0",
        ],
        h.io,
      ),
    ).toBe(EXIT.waiting);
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
    expect(h.out()).toContain(`Decision ${DECISION.id} raised on run ${RUN.id}, with 1 file;`);
    // The decision read back names each file with the command that reads it.
    const read = io();
    expect(await runCli(["decision", DECISION.id], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain(`file: a.png (4 bytes, image/png): console file ${file.id}`);
    const missing = io();
    expect(
      await runCli(
        ["ask", "Which?", "--option", "a", "--option", "b", "--attach", "elsewhere/x.png"],
        missing.io,
      ),
    ).toBe(EXIT.failed);
    expect(missing.err()).toContain("No file could be read at elsewhere/x.png");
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
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/decisions?limit=50&offset=0": {
        body: {
          items: [{ project: web, decision: { ...DECISION, decider: BOB, deciders: [BOB] } }],
          more: false,
        },
      },
      "GET /api/v1/decisions?open=true&limit=50&offset=0": { body: { items: [], more: false } },
      "GET /api/v1/decisions?raised=true&limit=50&offset=0": { body: { items: [], more: false } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decisions", "--mine"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(`web  ${DECISION.id}  waiting  ${DECISION.question}`);
    // Whom it is for, and when it was asked: since when it waits.
    expect(h.out()).toContain(`for ${BOB.login}, at ${WHEN})`);
    const open = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decisions", "--mine", "--open"], open.io)).toBe(EXIT.ok);
    expect(open.out()).toContain("No decisions of yours.");
    const raised = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decisions", "--raised"], raised.io)).toBe(EXIT.ok);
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
    const { fetch, calls } = fakeConsole({
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: { status: 200, body: ANSWERED },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["answer", DECISION.id, "--option", "2", "--note", "Said in chat on the 26th."],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls[0]?.body).toEqual({ option: "2", note: "Said in chat on the 26th." });
    // Where the decision stands now: its head and its answer, never the note or the options,
    // which the caller has just typed or read (ADR-0218).
    expect(h.out()).toContain(`decision ${DECISION.id}: Keep the old behaviour?`);
    expect(h.out()).toContain("Answered: 2) Change it, by bob");
    expect(h.out()).not.toContain("Carefully.");
    expect(h.out()).not.toContain("options:");
    const own = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["answer", DECISION.id, "--own", "Neither: wait a week"], own.io)).toBe(
      EXIT.ok,
    );
    expect(calls[1]?.body).toEqual({ own: "Neither: wait a week" });
    // One of the two, not both and not neither.
    const neither = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["answer", DECISION.id], neither.io)).toBe(EXIT.usage);
    const both = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["answer", DECISION.id, "--option", "1", "--own", "x"], both.io)).toBe(
      EXIT.usage,
    );
  });

  it("waits for a decision for as long as it is told, a request at a time", async () => {
    let clock = 0;
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=50`]: { body: DECISION },
      [`GET ${IN}/decisions/${DECISION.id}?wait=40`]: { body: DECISION },
    });
    // Every look at the clock is forty seconds later than the last.
    const h = harness({ fetch, env: SIGNED_IN, now: () => (clock += 40_000) });
    expect(await runCli(["decision", DECISION.id, "--wait", "120"], h.io)).toBe(EXIT.waiting);
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/decisions/${DECISION.id}`,
      `GET ${IN}/decisions/${DECISION.id}?wait=50`,
      `GET ${IN}/decisions/${DECISION.id}?wait=40`,
    ]);
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain(`waits for ${PERSON.login}.`);
  });

  it("reaches a decision outside the project it works in, wherever it is (ADR-0068), and answers it there", async () => {
    const elsewhere = { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null };
    const reached = { project: elsewhere, decision: DECISION, mayAnswer: true };
    const answered = {
      ...DECISION,
      answer: { option: "1", note: null, by: PERSON, at: "2026-11-08T09:00:00.000Z", agent: null },
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: {
        status: 404,
        body: { error: { code: "decision.not_found", message: "The decision was not found." } },
      },
      [`GET /api/v1/decisions/${DECISION.id}`]: { body: reached },
      [`GET /api/v1/decisions/${DECISION.id}?wait=50`]: {
        body: { ...reached, decision: answered },
      },
      [`POST ${IN}/decisions/${DECISION.id}/answer`]: {
        status: 404,
        body: { error: { code: "decision.not_found", message: "The decision was not found." } },
      },
      [`POST /api/v1/decisions/${DECISION.id}/answer`]: { body: answered },
    });
    // Not in this project: the console is asked for the decision wherever it is.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain(DECISION.question);
    expect(calls.map((call) => call.key)).toEqual([
      `GET ${IN}/decisions/${DECISION.id}`,
      `GET /api/v1/decisions/${DECISION.id}`,
    ]);
    // Waiting goes the same way, and an answer is written where the decision is.
    const waited = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id, "--wait", "60"], waited.io)).toBe(EXIT.ok);
    expect(waited.out()).toContain("Answered: 1)");
    const written = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["answer", DECISION.id, "--option", "1"], written.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`POST /api/v1/decisions/${DECISION.id}/answer`);
    // With no project bound at all, the decision is reached wherever it is, straight away.
    const unbound = harness({ fetch, env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" } });
    const before = calls.length;
    expect(await runCli(["decision", DECISION.id], unbound.io)).toBe(EXIT.ok);
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      `GET /api/v1/decisions/${DECISION.id}`,
    ]);
    // A decision that is nobody's: not found.
    const none = fakeConsole({
      [`GET ${IN}/decisions/${DECISION.id}`]: {
        status: 404,
        body: { error: { code: "decision.not_found", message: "The decision was not found." } },
      },
      [`GET /api/v1/decisions/${DECISION.id}`]: MISSING,
    });
    const gone = harness({ fetch: none.fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id], gone.io)).toBe(EXIT.failed);
    expect(gone.err()).toContain("decision.not_found");
  });

  it("names the files of a decision reached outside the project by the decision, and reads them at its address (ADR-0068)", async () => {
    const elsewhere = { key: "hr", name: "HR", color: null, symbol: null, glyph: null, icon: null };
    const attached = {
      id: "0199c4d8-0000-7000-8000-000000000032",
      file: { name: "plan.pdf", size: 3, contentType: "application/pdf", sha256: "x" },
    };
    const decision = { ...DECISION, files: [attached] };
    const bytes = new Uint8Array([37, 80, 68]);
    const asked: string[] = [];
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      });
    const fetch: CliIo["fetch"] = async (url) => {
      asked.push(url.replace(ORIGIN, ""));
      if (url === `${ORIGIN}${IN}/decisions/${DECISION.id}`) {
        return json(404, {
          error: { code: "decision.not_found", message: "The decision was not found." },
        });
      }
      if (url === `${ORIGIN}/api/v1/decisions/${DECISION.id}`) {
        return json(200, { project: elsewhere, decision, mayAnswer: true });
      }
      if (url === `${ORIGIN}/api/v1/decisions/${DECISION.id}/files/${attached.id}`) {
        return new Response(bytes, {
          status: 200,
          headers: {
            "content-type": "application/pdf",
            "content-disposition": `attachment; filename="plan.pdf"`,
          },
        });
      }
      return json(404, { error: { code: "file.not_found", message: "The file was not found." } });
    };
    const written: { path: string; name: string; size: number }[] = [];
    const io = () =>
      harness({
        fetch,
        env: SIGNED_IN,
        writeBytes: async (path, data, name) => {
          written.push({ path, name, size: data.byteLength });
          return `/work/app/${path === "." ? name : path}`;
        },
      });
    // Reached at its own address, it names each file with the command that reads it there.
    const read = io();
    expect(await runCli(["decision", DECISION.id], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain(
      `file: plan.pdf (3 bytes, application/pdf): console file ${attached.id} --decision ${DECISION.id}`,
    );
    // Which reads it by the decision, and nothing of the project.
    const saved = io();
    asked.length = 0;
    expect(await runCli(["file", attached.id, "--decision", DECISION.id], saved.io)).toBe(EXIT.ok);
    expect(asked).toEqual([`/api/v1/decisions/${DECISION.id}/files/${attached.id}`]);
    expect(written).toEqual([{ path: "plan.pdf", name: "plan.pdf", size: 3 }]);
    expect(saved.out()).toBe("Saved plan.pdf (3 bytes, application/pdf) at /work/app/plan.pdf\n");
    // A file that is not the decision's is not found, as one out of reach is.
    const other = io();
    expect(
      await runCli(
        ["file", "0199c4d8-0000-7000-8000-000000000099", "--decision", DECISION.id],
        other.io,
      ),
    ).toBe(EXIT.failed);
    expect(other.err()).toContain("file.not_found");
  });

  it("writes what followed a decision, and reads the record", async () => {
    const grown = { ...ANSWERED, outcome: "We changed it; see [the change](changes/parser)." };
    const { fetch, calls } = fakeConsole({
      [`PATCH ${IN}/decisions/${DECISION.id}`]: { body: grown },
      [`GET ${IN}/decisions/${DECISION.id}`]: { body: grown },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["decision", DECISION.id, "--outcome", "We changed it; see [the change](changes/parser)."],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls[0]?.body).toEqual({ outcome: "We changed it; see [the change](changes/parser)." });
    // That it is written, and where the decision stands: never the words just typed (ADR-0218).
    expect(h.out()).toBe(
      [
        `decision ${DECISION.id}: Keep the old behaviour?`,
        `asked by Claude Code for ${PERSON.login}, about task #${TASK.number}, at ${WHEN}`,
        `page: https://console.test/projects/web/decisions/${DECISION.id}`,
        `Answered: 2) Change it, by bob at ${WHEN}`,
        "what followed: written",
        "",
      ].join("\n"),
    );
    // The record read whole has it.
    expect(await runCli(["decision", DECISION.id], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "what followed:\n    We changed it; see [the change](changes/parser).",
    );
  });

  it("addresses a waiting decision anew with --to, each person once, and refuses to do two things at once", async () => {
    const passed = { ...DECISION, decider: BOB, deciders: [BOB, PERSON] };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`PUT ${IN}/decisions/${DECISION.id}/deciders`]: { body: passed },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["decision", DECISION.id, "--to", "bob", "--to", "me", "--to", "bob"], h.io),
    ).toBe(EXIT.ok);
    const sent = calls.find((call) => call.key.startsWith("PUT "));
    expect(sent?.body).toEqual({ deciderIds: [BOB.id, PERSON.id] });
    expect(h.out()).toContain(`for ${BOB.login}, ${PERSON.login}`);

    const both = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["decision", DECISION.id, "--to", "bob", "--outcome", "Done."], both.io),
    ).toBe(EXIT.usage);
    expect(both.err()).toContain("one thing at a time");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id, "--to", "none"], none.io)).toBe(EXIT.usage);
  });

  it("writes what followed, and whom a decision is for, in the decision's own project where the directory names none", async () => {
    // A desk names no project, and the wake that brings an answer names the decision alone:
    // the write finds the decision's project as the read does (ADR-0068).
    const HR = "/api/v1/projects/hr";
    const grown = { ...ANSWERED, outcome: "Done as answered." };
    const passed = { ...DECISION, decider: BOB, deciders: [BOB] };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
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
    const pair = { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" };
    const written = harness({ fetch, env: pair });
    expect(
      await runCli(["decision", DECISION.id, "--outcome", "Done as answered."], written.io),
    ).toBe(EXIT.ok);
    expect(written.out()).toContain("what followed: written");
    expect(written.out()).not.toContain("Done as answered.");
    expect(calls.map((call) => call.key)).toEqual([
      `GET /api/v1/decisions/${DECISION.id}`,
      `PATCH ${HR}/decisions/${DECISION.id}`,
    ]);
    expect(calls.at(-1)?.body).toEqual({ outcome: "Done as answered." });
    const addressed = harness({ fetch, env: pair });
    expect(await runCli(["decision", DECISION.id, "--to", "bob"], addressed.io)).toBe(EXIT.ok);
    expect(addressed.out()).toContain("for bob");
    expect(calls.at(-1)?.key).toBe(`PUT ${HR}/decisions/${DECISION.id}/deciders`);
    expect(calls.at(-1)?.body).toEqual({ deciderIds: [BOB.id] });
    // With a project named, nothing changes: the write goes there, and nothing is looked up.
    const before = calls.length;
    const named = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["decision", DECISION.id, "--outcome", "Done as answered."], named.io),
    ).toBe(EXIT.ok);
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      `PATCH ${IN}/decisions/${DECISION.id}`,
    ]);
    // A decision out of reach is said as that, never as a project to name.
    const nowhere = harness({
      fetch: fakeConsole({ [`GET /api/v1/decisions/${DECISION.id}`]: MISSING }).fetch,
      env: pair,
    });
    expect(await runCli(["decision", DECISION.id, "--outcome", "Done."], nowhere.io)).toBe(
      EXIT.failed,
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
    const { fetch } = fakeConsole({ [`GET ${IN}/decisions/${DECISION.id}`]: { body: own } });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["decision", DECISION.id], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("  3) Keep it, but warn  (the person's own answer, not one given)");
    expect(h.out()).toContain("Answered: 3) Keep it, but warn, their own answer, by bob");
  });
});
