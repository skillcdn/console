import { describe, expect } from "vitest";
import type { RunnerState } from "./runner.js";
import {
  type FakeConsole,
  type fakeDriver,
  heldClock,
  it,
  type Made,
  type Over,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  until,
  WHEN,
} from "./testing/runner.js";
import type { DriverEvent } from "./types.js";

// The runner and its product: the version, keeping it current, and its sign-in.

ownClock();

describe.concurrent("the runner, of a version of its product the driver was not tried with (ADR-0182)", () => {
  /** What the record of the first session says of the product's version, or of what the driver does not read. */
  const said = (console: FakeConsole): string[] =>
    console
      .events()
      .map(([, , text]) => String(text))
      .filter((text) => text.includes("not tried with") || text.includes("does not read"));
  const NEWER: DriverEvent = { type: "running", model: "opus", effort: "high", version: "2.1.9" };
  const UNTRIED =
    "Claude Code 2.1.9 is a version the driver was not tried with (the newest it was tried with is 2.1.0)";
  const WHY = `The product's version may be why: ${UNTRIED}. A newer console command may know it.`;

  it("says that the version may be why where the product failed, once, on the record and in its lines", async ({
    setup,
  }) => {
    const { console, log, begun } = setup({ driver: { version: "2.1.9" } });
    const session = await begun();
    // No standing word of it: a version that works on is said nowhere but as the version it is.
    expect(console.beats.at(-1)?.product).toMatchObject({ version: "2.1.9", tried: false });
    session.emit(
      NEWER,
      { type: "event", kind: "error", text: "The product's process ended with code 1." },
      { type: "cannot_go_on", state: "failed", reason: "crashed" },
      { type: "ended", how: "crashed" },
    );
    await until("the end of the session", () => console.ended.length === 1);
    expect(said(console)).toEqual([WHY]);
    expect(log.filter((line) => line.includes("not tried with"))).toEqual([
      `the product's version may be why the agent could not go on: ${UNTRIED}`,
    ]);
  });

  it("says it of a session that ended as none should with no word of the product's, and of a product that did not start", async ({
    setup,
  }) => {
    const ended = setup({ driver: { version: "2.1.9" } });
    const session = await ended.begun();
    session.emit(NEWER, { type: "ended", how: "crashed" });
    await until("the end of the session", () => ended.console.ended.length === 1);
    expect(said(ended.console)).toEqual([WHY]);
    let starts = 0;
    const unstarted = setup({
      driver: {
        version: "2.1.9",
        onStart: (one) => {
          starts += 1;
          if (starts === 1) {
            one.emit(
              { type: "cannot_go_on", state: "failed", reason: "start" },
              { type: "ended", how: "crashed" },
            );
          }
        },
      },
    });
    unstarted.console.signal({ text: "Begin." });
    await until("the end of the session", () => unstarted.console.ended.length === 1);
    expect(said(unstarted.console)).toEqual([WHY]);
  });

  // A version the driver was tried with: a crash is a crash. A sign-in that ran out, a model that
  // refused and a usage limit say why themselves, and so does a process that ends badly after one.
  it.for<[string, Over, DriverEvent[]]>([
    [
      "the driver was tried with it",
      {},
      [...STARTED, { type: "cannot_go_on", state: "failed", reason: "crashed" }],
    ],
    ...(["sign_in", "model_refused", "usage_limit"] as const).map(
      (reason): [string, Over, DriverEvent[]] => [
        `the product itself said why, ${reason}`,
        { driver: { version: "2.1.9" } },
        [
          NEWER,
          {
            type: "cannot_go_on",
            state: reason === "model_refused" ? "refused" : "failed",
            reason,
          },
        ],
      ],
    ),
  ])("says nothing of the version where %s", async ([, over, events], { setup }) => {
    const { console, begun } = setup(over);
    const session = await begun();
    session.emit(...events, { type: "ended", how: "crashed" });
    await until("the end of the session", () => console.ended.length === 1);
    expect(said(console)).toEqual([]);
  });

  it("notes what the driver has no reading for: in its lines a session, on the record once a kind, and with the failure after it", async ({
    setup,
  }) => {
    const what = 'a line of the kind "tool_stream"';
    const { console, log, saved, begun } = setup({ driver: { version: "2.1.9" } });
    const session = await begun();
    const kind = "tool_stream";
    session.emit(NEWER, { type: "unknown", what, kind }, { type: "unknown", what, kind });
    // One the product has no plain name for.
    const nameless = "a line that is no message of its stream";
    session.emit({ type: "unknown", what: nameless });
    await until("the kind to be kept", () => saved.some((state) => state.unknown !== undefined));
    session.emit(
      { type: "cannot_go_on", state: "failed", reason: "crashed" },
      { type: "ended", how: "crashed" },
    );
    await until("the end of the session", () => console.ended.length === 1);
    expect(saved.at(-1)?.unknown).toEqual([what, nameless]);
    expect(said(console)).toEqual([
      ...[what, nameless].map(
        (one) =>
          `The product wrote ${one}, which the driver does not read: something it says may be missed. ${UNTRIED}. A newer console command may know it.`,
      ),
      `The product's version may be why: ${UNTRIED}. In this session it wrote what the driver does not read: ${what}; ${nameless}. A newer console command may know it.`,
    ]);
    // A page says the version, the newest one tried and the kind in its reader's language.
    const versions = { version: "2.1.9", newest: "2.1.0" };
    expect(console.lines("unknown_output")).toEqual([
      { unknown: what, type: kind, ...versions },
      { unknown: nameless, ...versions },
    ]);
    expect(console.lines("version_untried")).toEqual([
      { untried: true, ...versions, unread: 2, types: kind },
    ]);
    expect(log.filter((line) => line.includes("does not read"))).toEqual(
      [what, nameless].map(
        (one) => `the product wrote ${one}, which the driver does not read; ${UNTRIED}`,
      ),
    );
  });

  it("says a kind on no record twice, and on none under a version the driver was tried with", async ({
    setup,
  }) => {
    const what = 'a line of the kind "tool_stream"';
    // Said on a record under a runner before this one: its lines say it, the record does not.
    const again = setup({
      driver: { version: "2.1.9" },
      state: { delivered: 0, conversation: undefined, unknown: [what] },
    });
    const session = await again.begun();
    session.emit(NEWER, { type: "unknown", what }, { type: "turn_completed" });
    await again.console.turnOver();
    expect(said(again.console)).toEqual([]);
    expect(again.log.filter((line) => line.includes("does not read"))).toHaveLength(1);
    // A version the driver was tried with: what it passes over there is nothing to say on.
    const tried = setup();
    const other = await tried.begun();
    other.emit(...STARTED, { type: "unknown", what }, { type: "turn_completed" });
    await tried.console.turnOver();
    expect(said(tried.console)).toEqual([]);
    expect(tried.log.filter((line) => line.includes("does not read"))).toEqual([
      `the product wrote ${what}, which the driver does not read`,
    ]);
    expect(tried.saved.every((state) => state.unknown === undefined)).toBe(true);
  });
});

describe.concurrent("the runner, of keeping its product current (ADR-0206)", () => {
  const DAY = 24 * 3_600_000;
  /**
   * The word as an agent reads it: of a product seen so, woken for it alone or told with
   * something else, and asked to tell whom it reports to where it cannot update it, unless it
   * was asked so of this version before.
   */
  const words = (seen: string, alone: boolean, reported = false): string =>
    `Keep your product current: ${seen}${alone ? ", and you were woken for this alone" : ""}. Look whether a newer version of it is out, by the way it was installed on this machine, and update it ${alone ? "where one is" : "once what you are at allows"}. The runner sees the new version once ${alone ? "this turn" : "a turn"} is over, ends this session and begins the next one with it, in the same conversation. ${reported ? "Where it is the newest already, or where you cannot update it, there is nothing to do: whom you report to was to hear that you cannot when you were told of this version before." : "Where it is the newest already there is nothing to do, and where you cannot update it, say so to whom you report to."} Your runner says this after every update of the console command and once a week.`;
  const STARTED_AS = "this runner last saw Claude Code start as 2.1.0";
  const says = (text: string | undefined): boolean =>
    text?.includes("Keep your product current") === true;
  /** A state as a runner wrote it: the product started as 2.1.0, and the agent was told a day ago, under this version where nothing else is said. */
  const told = (over: { said?: number; under?: string; reported?: string } = {}): RunnerState => ({
    delivered: 0,
    conversation: undefined,
    product: {
      started: "2.1.0",
      said: over.said ?? Date.now() - DAY,
      under: over.under ?? "0.5.0",
      ...(over.reported === undefined ? {} : { reported: over.reported }),
    },
  });

  it("wakes an agent at rest after an update of the command, once: it names the product and the version it last started as, and the record says why a turn began", async ({
    setup,
  }) => {
    const { console, product, saved, log } = setup({ state: told({ under: "0.4.9" }) });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const first = session.sent[0]?.text ?? "";
    expect(first).toMatch(/\[console [a-z0-9]{6} · runner\]\nKeep your product current: /);
    expect(first.endsWith(words(STARTED_AS, true))).toBe(true);
    expect(log).toContain(
      "the agent was woken to keep its product current: Claude Code last started as 2.1.0",
    );
    // Told once the product took it.
    expect(saved.some((state) => state.product?.under === "0.5.0")).toBe(false);
    session.emit(...STARTED, { type: "taken" });
    await until("it to be kept", () => saved.at(-1)?.product?.under === "0.5.0");
    expect(saved.at(-1)?.product?.said).toBeGreaterThan(Date.now() - 60_000);
    expect(saved.at(-1)?.delivered).toBe(0);
    session.emit({ type: "turn_completed" });
    await console.turnOver();
    expect(console.record()).toContain(
      "status: The runner woke the agent to keep its product current: Claude Code last started as 2.1.0.",
    );
    // The product on the machine is the version the session runs: it goes on, and nothing is said twice.
    await sleep(150);
    expect(session.sent).toHaveLength(1);
    expect(product.sessions).toHaveLength(1);
    console.signal({ text: "Begin." });
    await until("the second message", () => session.sent.length === 2);
    expect(says(session.sent[1]?.text)).toBe(false);
  });

  it("keeps the words owed where the product did not start with the message that woke the agent for them, and says them with the next message, unwoken meanwhile", async ({
    setup,
  }) => {
    const { console, product, saved } = setup({
      state: told({ under: "0.4.9" }),
      consoleVersion: () => "0.5.2",
      updateCommand: () => "npm install -g @skillcdn/console@0.5.2",
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(says(session.sent[0]?.text)).toBe(true);
    expect(session.sent[0]?.text).toContain("A newer command exists");
    // Its sign-in ran out: the product took nothing.
    session.emit({ type: "cannot_go_on", state: "failed", reason: "sign_in" });
    await until("the state", () => console.beats.at(-1)?.reason === "sign_in");
    await sleep(150);
    expect(session.sent).toHaveLength(1);
    expect(saved.some((state) => state.newer === "0.5.2")).toBe(false);
    expect(saved.some((state) => state.product?.under === "0.5.0")).toBe(false);
    // A supervisor signs it in and writes: that message carries both.
    console.signal({ text: "Signed in again." });
    await until("the second message", () => session.sent.length === 2);
    const second = session.sent[1]?.text ?? "";
    expect(second).toContain(words(STARTED_AS, false));
    expect(second).toContain("A newer command exists: the console runs 0.5.2");
    expect(second.indexOf("A newer command exists")).toBeLessThan(
      second.indexOf("Signed in again."),
    );
    session.emit(...STARTED, { type: "taken" });
    await until("both to be kept", () => {
      const last = saved.at(-1);
      return last?.newer === "0.5.2" && last.product?.under === "0.5.0";
    });
  });

  it("wakes it again a week after it was told, and not before", async ({ setup }) => {
    const early = setup({ state: told({ said: Date.now() - 6 * DAY }) });
    await sleep(150);
    expect(early.product.sessions).toHaveLength(0);
    const due = setup({ state: told({ said: Date.now() - 8 * DAY }) });
    const session = await sessionOf(due.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(words(STARTED_AS, true));
  });

  it("asks the agent to tell whom it reports to where it cannot update its product once for a version, and again once the product started as another", async ({
    setup,
  }) => {
    // Told of 2.1.0 a week ago and asked to tell whom it reports to: it is not asked again.
    const again = setup({ state: told({ said: Date.now() - 8 * DAY, reported: "2.1.0" }) });
    const session = await sessionOf(again.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(words(STARTED_AS, true, true));
    session.emit(...STARTED, { type: "taken" });
    await until("it to be told", () => (again.saved.at(-1)?.product?.said ?? 0) > Date.now() - DAY);
    expect(again.saved.at(-1)?.product?.reported).toBe("2.1.0");
    // Asked of 2.0.9, and the product started as 2.1.0 since: it is asked of this one, once
    // the product took the word.
    const changed = setup({ state: told({ said: Date.now() - 8 * DAY, reported: "2.0.9" }) });
    const next = await sessionOf(changed.product);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain(words(STARTED_AS, true));
    expect(changed.saved.some((state) => state.product?.reported === "2.1.0")).toBe(false);
    next.emit(...STARTED, { type: "taken" });
    await until("it to be kept", () => changed.saved.at(-1)?.product?.reported === "2.1.0");
  });

  it("holds a moment it was told at that is ahead of the clock to now, so that a clock set back silences no week", async ({
    setup,
  }) => {
    // Written while the clock ran a month ahead: the week is counted from the start.
    // It is measured and not looked at in between, which a machine at work can be late for; a
    // timer may fire a millisecond early.
    const from = performance.now();
    const { product } = setup({
      state: told({ said: Date.now() + 30 * DAY }),
      productEveryMs: 300,
    });
    const session = await sessionOf(product);
    expect(performance.now() - from).toBeGreaterThan(290);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(words(STARTED_AS, true));
  });

  it("tells an account set up before a runner kept any of it at once, by what the product says it is, and one set up now in a week", async ({
    setup,
  }) => {
    const before = setup({ state: { delivered: 0, conversation: undefined, product: undefined } });
    const session = await sessionOf(before.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain(
      words("Claude Code said it is 2.1.0 when this runner started", true),
    );
    const fresh = setup();
    await sleep(150);
    expect(fresh.product.sessions).toHaveLength(0);
    const first = await fresh.begun();
    expect(says(first.sent[0]?.text)).toBe(false);
    // The version its product starts as is noted from its first session on.
    first.emit(...STARTED, { type: "taken" });
    await until("the version to be noted", () => fresh.saved.at(-1)?.product?.started === "2.1.0");
    expect(fresh.saved.at(-1)?.product?.under).toBe("0.5.0");
  });

  it("tells an agent at work with the next message it hands over, ahead of it, and says nothing into its turn", async ({
    setup,
  }) => {
    const time = heldClock();
    const { console, begun } = setup({ now: time.now });
    const session = await begun();
    expect(says(session.sent[0]?.text)).toBe(false);
    session.emit(...STARTED, { type: "taken" });
    await until("the count", () => console.says.delivered === 1);
    // A week goes by while the agent works.
    time.pass(7 * DAY);
    await console.quiet();
    expect(session.sent).toHaveLength(1);
    console.signal({ text: "And then this." });
    await until("the second message", () => session.sent.length === 2);
    const second = session.sent[1]?.text ?? "";
    expect(second).toContain(words(STARTED_AS, false));
    expect(second.indexOf("Keep your product current")).toBeLessThan(
      second.indexOf("And then this."),
    );
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await sleep(100);
    expect(session.sent).toHaveLength(2);
  });

  it("says what the update asks of the account in the same message, where both are owed, and wakes the agent for them", async ({
    setup,
  }) => {
    const text =
      "# @skillcdn/console\n\n## 0.5.0\n\n### Patch Changes\n\n- 0675ddb: A change.\n\n  Agent accounts: put `status` in your `runner.json`.\n";
    const { product } = setup({
      state: { ...told({ under: "0.4.9" }), version: "0.4.9" },
      changelog: async () => ({ text, path: "/pkg/CHANGELOG.md" }),
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const first = session.sent[0]?.text ?? "";
    expect(first).toContain("The command this runner runs from was updated, from 0.4.9 to 0.5.0.");
    expect(first).toContain("> put `status` in your `runner.json`.");
    // With something else to do in the message, the word waits for what the agent is at.
    expect(first).toContain(words(STARTED_AS, false));
    expect(first.indexOf("The command this runner runs from")).toBeLessThan(
      first.indexOf("Keep your product current"),
    );
  });

  it("ends the session once the turn is over where the product on the machine is another version, and the next one starts with it, in the same conversation", async ({
    setup,
  }) => {
    let installed = "2.1.0";
    const { console, product, saved, log } = setup({
      state: told({ under: "0.4.9" }),
      driver: { version: () => installed },
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    // The agent updates its product in the turn, and the turn ends.
    session.emit(...STARTED, { type: "taken" });
    await until("the session to be under way", () => saved.at(-1)?.conversation === "c-1");
    installed = "2.1.4";
    session.emit({ type: "turn_completed" });
    await until("the session to end", () => console.ended.length === 1);
    expect(console.ended).toEqual(["restarted"]);
    expect(console.record()).toContain(
      "status: The product was updated, from Claude Code 2.1.0 to 2.1.4: this session ends once nothing goes on in it, and the next one starts with the new version, in the same conversation.",
    );
    expect(log.some((line) => line.startsWith("the product on the machine is 2.1.4 now"))).toBe(
      true,
    );
    // The next message begins a session of the new product, which goes on with the conversation.
    console.signal({ text: "Begin." });
    const next = await sessionOf(product, 2);
    expect(next.options.resume).toBe("c-1");
    await until("the message", () => next.sent.length === 1);
    expect(says(next.sent[0]?.text)).toBe(false);
    next.emit(
      { type: "running", model: "opus", effort: "high", version: "2.1.4" },
      { type: "taken" },
    );
    await until("the version to be noted", () => saved.at(-1)?.product?.started === "2.1.4");
  });

  it("names the change where the product does not start after its version changed, and nothing where it is the version that last started or where it did start", async ({
    setup,
  }) => {
    const failed = (at: Made): boolean =>
      at.console
        .events()
        .some(([, , text]) => String(text).startsWith("The product did not start"));
    const changed = setup({ state: told(), driver: { version: "2.1.4" } });
    const session = await changed.begun();
    session.emit({ type: "cannot_go_on", state: "failed", reason: "start" });
    await until("the record", () => failed(changed));
    expect(changed.console.events().map(([, , text]) => text)).toContain(
      "The product did not start, and its version changed since it last did: Claude Code last started as 2.1.0 and is 2.1.4 now. Going back to 2.1.0 is a way to have the agent at work again.",
    );
    expect(changed.log).toContain(
      "the product did not start, and its version changed since it last did: from 2.1.0 to 2.1.4",
    );
    // The version that last started, which did not start now: its version is not why.
    const same = setup({ state: told() });
    const other = await same.begun();
    other.emit({ type: "cannot_go_on", state: "failed", reason: "start" });
    await until("the state", () => same.console.beats.at(-1)?.state === "failed");
    await sleep(60);
    expect(failed(same)).toBe(false);
    // A product that started under the new version and failed later is the version that ran.
    const ran = setup({ state: told(), driver: { version: "2.1.4" } });
    const third = await ran.begun();
    third.emit(
      { type: "running", model: "opus", effort: "high", version: "2.1.4" },
      { type: "taken" },
      { type: "cannot_go_on", state: "failed", reason: "crashed" },
    );
    await until("the state", () => ran.console.beats.at(-1)?.state === "failed");
    await sleep(60);
    expect(failed(ran)).toBe(false);
    expect(ran.saved.at(-1)?.product?.started).toBe("2.1.4");
  });

  it("ends no session, and names no change, where the product on the machine does not say what it is", async ({
    setup,
  }) => {
    let silent = false;
    const version = () => {
      if (silent) {
        throw new Error("EAGAIN: hunter2");
      }
      return "2.1.0";
    };
    const updated = setup({ state: told({ under: "0.4.9" }), driver: { version } });
    const session = await sessionOf(updated.product);
    await until("the message", () => session.sent.length === 1);
    session.emit(...STARTED, { type: "taken" });
    await until("the session to be under way", () => updated.saved.at(-1)?.conversation === "c-1");
    silent = true;
    session.emit({ type: "turn_completed" });
    await updated.console.turnOver();
    await updated.console.quiet();
    expect(updated.console.ended).toEqual([]);

    silent = false;
    const failed = setup({ state: told(), driver: { version } });
    const other = await failed.begun();
    silent = true;
    other.emit({ type: "cannot_go_on", state: "failed", reason: "start" });
    await until("the state", () => failed.console.beats.at(-1)?.state === "failed");
    await failed.console.quiet();
    expect(failed.console.record().join("\n")).not.toContain("The product did not start");
    // Nor is it a failure of the runner's: what comes after the look is done.
    expect([...updated.log, ...failed.log].join("\n")).not.toMatch(/hunter2|could not do/);
  });
});

describe.concurrent("the runner, of the end of its product's sign-in (ADR-0261)", () => {
  const DAY = 24 * 3_600_000;
  const says = (text: string | undefined): boolean =>
    text?.includes("Your product's sign-in ends") === true;
  /** Every message every session of the product was handed, in order. */
  const sentOf = (product: ReturnType<typeof fakeDriver>): string[] =>
    product.sessions.flatMap((session) => session.sent.map((message) => message.text));
  const NOTHING_KEPT: RunnerState = { delivered: 0, conversation: undefined };

  it("wakes an agent at rest ahead of the end its product reports, at the lead it lies within, says the end to the console, and keeps the lead once the product took the word", async ({
    setup,
  }) => {
    const end = new Date(Date.now() + 2.5 * DAY).toISOString();
    const asked: Readonly<Record<string, string>>[] = [];
    const { console, product, saved, log } = setup({
      driver: {
        signIn: {
          longest: "`product login --long` makes one that lasts a year",
          ends: async (env) => {
            asked.push(env);
            return { endsAt: end };
          },
        },
      },
    });
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    const first = session.sent[0]?.text ?? "";
    expect(first).toMatch(/\[console [a-z0-9]{6} · runner\]\nYour product's sign-in ends: /);
    expect(first).toContain(
      `Claude Code is signed in until ${end}, in 2 days, by the product's own word, and you were woken for this alone. Renew it before then, with the longest-lived sign-in the product offers: \`product login --long\` makes one that lasts a year. Do what of it you can yourself, and ask whom you report to only for the step a person must take.`,
    );
    expect(first).toContain(
      "Your runner says this 7, 3 and 1 days ahead; whom you report to is told when 3 days are left.",
    );
    // Asked with what a session is handed of the store, which is nothing here.
    expect(asked[0]).toEqual({});
    expect(log).toContain(`the product's sign-in ends ${end}, as the product says`);
    expect(log).toContain(`the agent was woken that its product's sign-in ends ${end}`);
    await until("the heartbeat", () => console.beats.at(-1)?.signIn?.endsAt === end);
    expect(console.beats.at(-1)?.signIn).toEqual({ endsAt: end, by: "product" });
    // Kept once the product took it: a message never taken leaves the word owed.
    expect(saved.some((state) => state.signIn?.said !== undefined)).toBe(false);
    session.emit(...STARTED, { type: "taken" });
    await until("it to be kept", () => saved.at(-1)?.signIn?.said === 3);
    expect(saved.at(-1)?.signIn?.end).toBe(end);
    session.emit({ type: "turn_completed" });
    await console.turnOver();
    const woke = [...console.kept.values()].flat().find((event) => event.data?.woken !== undefined);
    expect(woke?.text).toBe(
      `The runner woke the agent to renew its product's sign-in, which ends ${end}.`,
    );
    expect(woke?.data).toEqual({ line: "woken", woken: "sign_in", until: end });
    // The same lead is not said twice, at rest or with the next message.
    await sleep(150);
    expect(session.sent).toHaveLength(1);
    console.signal({ text: "Begin." });
    await until("the second message", () => session.sent.length === 2);
    expect(says(session.sent[1]?.text)).toBe(false);
  });

  it("waits with nothing for the product's answer: its heartbeats, the signals and its end go on, a question that was never asked is asked again, and one of a store that changed since once more", async ({
    setup,
  }) => {
    type Said = { readonly endsAt: string } | "unasked" | undefined;
    const asked: {
      readonly env: Readonly<Record<string, string>>;
      readonly letGo: AbortSignal | undefined;
      readonly answers: (said: Said) => void;
    }[] = [];
    const { console, begun, runner, done } = setup({
      config: { secrets: { env: { GIT_TOKEN: "git.token" }, files: {} } },
      before: (at) => at.secrets.set("git.token", "an-invented-value"),
      state: NOTHING_KEPT,
      driver: {
        signIn: {
          ends: (env, letGo) =>
            new Promise<Said>((resolve) => {
              letGo?.addEventListener("abort", () => resolve("unasked"), { once: true });
              asked.push({ env, letGo, answers: resolve });
            }),
        },
      },
    });
    await until("its heartbeats", () => console.beats.length >= 3);
    const session = await begun();
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await console.turnOver();
    expect(console.beats.at(-1)?.signIn).toBeNull();
    expect(asked.map(({ env }) => env)).toEqual([{ GIT_TOKEN: "an-invented-value" }]);
    asked[0]?.answers("unasked");
    await until("the second question", () => asked.length === 2);
    // The store changes while the second waits: what that one hears is of before.
    console.secrets.set("git.token", "another-invented-value");
    console.secretSaid.set("git.token", { setAt: "2026-11-11T09:00:00.000Z", expiresOn: null });
    const before = console.beats.length;
    await until("the store to be read", () => console.beats.length >= before + 3);
    expect(asked).toHaveLength(2);
    asked[1]?.answers({ endsAt: new Date(Date.now() + 20 * DAY).toISOString() });
    await until("the third question", () => asked.length === 3);
    expect(asked[2]?.env).toEqual({ GIT_TOKEN: "another-invented-value" });
    expect(console.beats.at(-1)?.signIn).toBeNull();
    const end = new Date(Date.now() + 30 * DAY).toISOString();
    asked[2]?.answers({ endsAt: end });
    await until("the heartbeat", () => console.beats.at(-1)?.signIn?.endsAt === end);
    // Answered, it is asked again in hours.
    await sleep(150);
    expect(asked).toHaveLength(3);
    console.secretSaid.set("git.token", { setAt: "2026-11-11T10:00:00.000Z", expiresOn: null });
    await until("the fourth question", () => asked.length === 4);
    runner.stop();
    await done;
    expect(asked.map(({ letGo }) => letGo?.aborted)).toEqual([false, false, false, true]);
  });

  it("says nothing beyond the first lead, each lead once as it comes, and nothing of an end that moves on or was renewed, which begins anew", async ({
    setup,
  }) => {
    // The machine's clock, moved on by days as the test goes.
    let shift = 0;
    const clock = (): number => Date.now() + shift;
    let end = new Date(clock() + 10 * DAY).toISOString();
    const { product, saved } = setup({
      now: clock,
      signInLookMs: 20,
      productEveryMs: 365 * DAY,
      state: NOTHING_KEPT,
      driver: { signIn: { ends: async () => ({ endsAt: end }) } },
    });
    // Ten days ahead: beyond the first lead.
    await until("the end to be kept", () => saved.at(-1)?.signIn?.end === end);
    await sleep(150);
    expect(product.sessions).toHaveLength(0);
    // Two and a half days ahead: the lead of three days, and not the one of seven it went by.
    shift += 7.5 * DAY;
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("in 2 days, by the product's own word");
    session.emit(...STARTED, { type: "taken" });
    await until("it to be kept", () => saved.at(-1)?.signIn?.said === 3);
    session.emit({ type: "turn_completed" });
    // An end that moves on by hours, as one a product renews as it is used does, is the same period.
    end = new Date(Date.parse(end) + 6 * 3_600_000).toISOString();
    await until("the end to move", () => saved.at(-1)?.signIn?.end === end);
    expect(saved.at(-1)?.signIn?.said).toBe(3);
    // A sign-in that was renewed is not announced: the lead its new end lies within counts as said.
    end = new Date(clock() + 5 * DAY).toISOString();
    await until("the new period", () => saved.at(-1)?.signIn?.end === end);
    expect(saved.at(-1)?.signIn?.said).toBe(7);
    await sleep(150);
    expect(sentOf(product).filter(says)).toHaveLength(1);
    // Its own leads are said as they come.
    shift += 2.5 * DAY;
    await until("the second word", () => sentOf(product).filter(says).length === 2);
    expect(sentOf(product).filter(says)[1]).toContain("in 2 days");
  });

  it("tells an agent at work with its next message, ahead of what woke it, and hands nothing over for it meanwhile", async ({
    setup,
  }) => {
    let end = new Date(Date.now() + 30 * DAY).toISOString();
    const { console, begun } = setup({
      signInLookMs: 20,
      state: NOTHING_KEPT,
      driver: { signIn: { ends: async () => ({ endsAt: end }) } },
    });
    const session = await begun();
    session.emit(...STARTED, { type: "taken" });
    // The end comes within a lead while a turn goes on.
    end = new Date(Date.now() + 0.5 * DAY).toISOString();
    await until("the heartbeat", () => console.beats.at(-1)?.signIn?.endsAt === end);
    await sleep(100);
    expect(session.sent).toHaveLength(1);
    console.signal({ text: "And this." });
    await until("the second message", () => session.sent.length === 2);
    const second = session.sent[1]?.text ?? "";
    expect(second).toContain("in 11 hours, by the product's own word. Renew it before then");
    expect(second.indexOf("Your product's sign-in ends")).toBeLessThan(second.indexOf("And this."));
  });

  it("takes the end from the day of the secret runner.json hands the product as its sign-in, without asking the product; says once that a secret carries no day, waking nobody; and begins the next session with a secret that was set again", async ({
    setup,
  }) => {
    const asked: number[] = [];
    const { console, product, saved, log, begun } = setup({
      config: { secrets: { env: { PRODUCT_TOKEN: "product.token" }, files: {} } },
      before: (at) => at.secrets.set("product.token", "an-invented-value-of-a-test"),
      state: NOTHING_KEPT,
      driver: {
        signIn: {
          variable: "PRODUCT_TOKEN",
          secret: "product.token",
          ends: async () => {
            asked.push(1);
            return { endsAt: new Date(Date.now() + DAY).toISOString() };
          },
        },
      },
    });
    await sleep(150);
    expect(product.sessions).toHaveLength(0);
    const session = await begun();
    expect(session.sent[0]?.text).toContain(
      "Your product signs in with your secret product.token, which carries no day, so your runner cannot tell you before it ends. Set it again with the day it ends: console secret product.token | console secret product.token --set --expires <day>, which prints nothing.",
    );
    expect(log).toContain("the agent was told that its secret product.token carries no day");
    expect(console.beats.at(-1)?.signIn).toBeNull();
    session.emit(...STARTED, { type: "taken" });
    await until("it to be kept", () => saved.at(-1)?.signIn?.day === WHEN);
    session.emit({ type: "turn_completed" });
    console.signal({ text: "Again." });
    await until("the second message", () => session.sent.length === 2);
    expect(session.sent[1]?.text).not.toContain("carries no day");
    session.emit({ type: "taken" }, { type: "turn_completed" });
    // Set again with its day: the end is the start of that day, by the secret's word.
    const day = new Date(Date.now() + 2 * DAY).toISOString().slice(0, 10);
    console.secretSaid.set("product.token", { setAt: "2026-11-11T09:00:00.000Z", expiresOn: day });
    await until("the heartbeat", () => console.beats.at(-1)?.signIn?.by === "secret");
    expect(console.beats.at(-1)?.signIn).toEqual({ endsAt: `${day}T00:00:00.000Z`, by: "secret" });
    expect(asked).toEqual([]);
    // The session that began with the value of before ends once nothing goes on in it, and the
    // next one, begun by what comes next, is told at the lead.
    await until("the session to end", () => console.ended.includes("restarted"));
    console.signal({ text: "Go on." });
    const next = await sessionOf(product, 2);
    await until("the word", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("by the day your secret product.token carries");
    expect(next.sent[0]?.text).toContain(
      "Set the secret again with what you made and the day it ends (console secret product.token --set --expires <day>)",
    );
    expect(log).toContain(
      "the secret the product signs in with was set again: the session ends once nothing goes on in it, and the next one starts with it",
    );
  });

  it("does not ask a product that renews its sign-in by itself, and tells the console of no end where the product says none", async ({
    setup,
  }) => {
    const asked: number[] = [];
    const renews = setup({
      state: NOTHING_KEPT,
      driver: {
        signIn: {
          renews: true,
          ends: async () => {
            asked.push(1);
            return { endsAt: new Date(Date.now() + DAY).toISOString() };
          },
        },
      },
    });
    await until("its heartbeats", () => renews.console.beats.length >= 3);
    expect(asked).toEqual([]);
    expect(renews.console.beats.at(-1)?.signIn).toBeNull();
    expect(renews.product.sessions).toHaveLength(0);
    // One that says none, and one that writes none as a moment from before any clock began.
    for (const said of [undefined, { endsAt: "0001-01-01T00:00:00.000Z" }]) {
      const silent = setup({
        state: NOTHING_KEPT,
        driver: { signIn: { ends: async () => said } },
      });
      await until("its heartbeats", () => silent.console.beats.length >= 3);
      expect(silent.console.beats.at(-1)?.signIn).toBeNull();
      expect(silent.product.sessions).toHaveLength(0);
    }
  });

  it("asks a product that works elsewhere of its sign-in's end with no secret, and says no word of the end to its agent (ADR-0381)", async ({
    setup,
  }) => {
    const end = new Date(Date.now() + 2.5 * DAY).toISOString();
    const VALUE = "an-invented-value-of-a-test";
    const world = (desk?: "away") => {
      const asked: Readonly<Record<string, string>>[] = [];
      const made = setup({
        config: { secrets: { env: { GIT_TOKEN: "git.token" }, files: {} } },
        before: (at) => at.secrets.set("git.token", VALUE),
        signInLookMs: 20,
        state: NOTHING_KEPT,
        driver: {
          ...(desk === undefined ? {} : { desk }),
          signIn: {
            ends: async (env) => {
              asked.push(env);
              return { endsAt: end };
            },
          },
        },
      });
      return { ...made, asked };
    };
    // Beside its product: asked with what a session is handed of the store, and woken at the lead.
    const beside = world();
    const near = await sessionOf(beside.product);
    await until("the message", () => near.sent.length === 1);
    expect(says(near.sent[0]?.text)).toBe(true);
    await until("the question with the secret", () =>
      beside.asked.some((env) => env.GIT_TOKEN === VALUE),
    );
    // Elsewhere: asked with nothing, the end said to the console for people, and the agent,
    // which can renew nothing on this machine, neither woken for it nor told with a message.
    const away = world("away");
    await until("the heartbeat", () => away.console.beats.at(-1)?.signIn?.endsAt === end);
    await until("a few questions", () => away.asked.length >= 3);
    expect(away.asked.every((env) => Object.keys(env).length === 0)).toBe(true);
    await sleep(120);
    expect(away.product.sessions).toHaveLength(0);
    const session = await away.begun();
    expect(says(session.sent[0]?.text)).toBe(false);
    expect(session.sent[0]?.text).toContain("Begin.");
  });

  it("says nothing of a sign-in secret that carries no day to an agent whose product works elsewhere (ADR-0381)", async ({
    setup,
  }) => {
    const world = (desk?: "away") =>
      setup({
        config: { secrets: { env: { PRODUCT_TOKEN: "product.token" }, files: {} } },
        before: (at) => at.secrets.set("product.token", "an-invented-value-of-a-test"),
        state: NOTHING_KEPT,
        driver: {
          ...(desk === undefined ? {} : { desk }),
          signIn: { variable: "PRODUCT_TOKEN", secret: "product.token" },
        },
      });
    const near = await world().begun();
    expect(near.sent[0]?.text).toContain("which carries no day");
    const session = await world("away").begun();
    expect(session.sent[0]?.text).not.toContain("carries no day");
    expect(session.sent[0]?.text).toContain("Begin.");
  });

  it("goes on from what a runner before it kept: a lead that was said is not said again, and the one after it is", async ({
    setup,
  }) => {
    const end = new Date(Date.now() + 2.5 * DAY).toISOString();
    const driver = { signIn: { ends: async () => ({ endsAt: end }) } };
    const said = setup({ state: { ...NOTHING_KEPT, signIn: { end, said: 3 } }, driver });
    await until("its heartbeats", () => said.console.beats.length >= 3);
    expect(said.product.sessions).toHaveLength(0);
    const owed = setup({ state: { ...NOTHING_KEPT, signIn: { end, said: 7 } }, driver });
    const session = await sessionOf(owed.product);
    await until("the message", () => session.sent.length === 1);
    expect(says(session.sent[0]?.text)).toBe(true);
  });
});
