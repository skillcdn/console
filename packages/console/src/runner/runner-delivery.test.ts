import { describe, expect } from "vitest";
import {
  type FakeConsole,
  it,
  MIRA,
  ownClock,
  STARTED,
  sessionOf,
  sleep,
  until,
} from "./testing/runner.js";

// The runner and what it hands over: what counts as delivered, what is said again, and when an
// account's own reset is taken.

ownClock();

describe.concurrent("the runner", () => {
  it("writes a message handed over in a turn on the record when the product takes it, and not before", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun("A long task.");
    // The product waited for a message: the first is on the record at once.
    session.emit(...STARTED, { type: "taken" });
    await until("the transcript", () => console.events().length === 2);
    // One handed over in the turn is the product's to take when it comes to it.
    console.signal({ text: "And say which failed." });
    await until("the second message", () => session.sent.length === 2);
    session.emit({ type: "event", kind: "tool_result", text: "ok", data: { id: "toolu_01" } });
    await until("the transcript", () => console.events().length === 3);
    await sleep(40);
    expect(console.events().map((event) => event[1])).toEqual(["person", "status", "tool_result"]);
    // Taken: on the record here, after what the agent did before it read it.
    session.emit({ type: "taken" });
    await until("the transcript", () => console.events().length === 4);
    expect(console.events()[3]).toEqual([4, "person", "And say which failed."]);
    expect(console.kept.values().next().value?.[3]?.data).toMatchObject({ signal: 2 });
    // A product that never says so has taken what it was sent by the time the turn is done.
    console.signal({ text: "Then stop." });
    await until("the third message", () => session.sent.length === 3);
    await sleep(40);
    expect(console.events()).toHaveLength(4);
    session.emit({ type: "turn_completed" });
    await until("the transcript", () => console.events().length === 6);
    expect(console.events().slice(4)).toEqual([
      [5, "person", "Then stop."],
      [6, "status", "The turn completed."],
    ]);
  });

  it("says on the record that a message was never read where the session ends before the product takes it", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun("A long task.");
    session.emit(...STARTED, { type: "taken" });
    console.signal({ text: "And say which failed." });
    await until("the second message", () => session.sent.length === 2);
    console.signal({ kind: "stop", text: "Enough." });
    await until("the session to end", () => console.ended.length === 1);
    await until("the transcript", () => console.events().length === 5);
    expect(console.events()).toEqual([
      [1, "person", "A long task."],
      [2, "status", "The product started."],
      [3, "person", "And say which failed."],
      [4, "person", "Enough."],
      [5, "status", "The session ended: stopped."],
    ]);
    const kept = console.kept.values().next().value ?? [];
    expect(kept[2]?.data).toMatchObject({ signal: 2, unread: true });
    expect(kept[0]?.data).not.toHaveProperty("unread");
  });

  it("stops the turn for an interrupt without words, so that what the agent was sent is read now, and sends no message of its own", async ({
    setup,
  }) => {
    const { console, begun } = setup();
    const session = await begun("A long task.");
    session.emit(...STARTED, { type: "taken" });
    console.signal({ text: "Read this first." });
    await until("the second message", () => session.sent.length === 2);
    console.signal({ kind: "interrupt" });
    await until("the turn to be stopped", () => session.state.interrupted === 1);
    await sleep(40);
    // Nothing is sent twice, and nothing with no words: the product goes on with what waited.
    expect(session.sent).toHaveLength(2);
    await until("the transcript", () => console.events().length === 3);
    expect(console.events()[2]).toEqual([3, "person", ""]);
    expect(console.kept.values().next().value?.[2]?.data).toMatchObject({
      signal: 3,
      kind: "interrupt",
      by: "jane",
    });
    session.emit({ type: "taken" }, { type: "turn_completed" });
    await until("the transcript", () => console.events().length === 5);
    expect(console.events().slice(3)).toEqual([
      [4, "person", "Read this first."],
      [5, "status", "The turn completed."],
    ]);
    // With no turn under way there is nothing to stop, and nothing to say of it.
    console.signal({ kind: "interrupt" });
    await until("the signal to be accounted for", () =>
      console.beats.some((beat) => beat.delivered === 4),
    );
    expect(session.state.interrupted).toBe(1);
    expect(session.sent).toHaveLength(2);
    expect(console.events()).toHaveLength(5);
  });

  it("takes the account's own reset when the turn it was sent in is over, and begins the new conversation with its words (ADR-0154)", async ({
    setup,
  }) => {
    const { console, product, saved, begun } = setup({ account: MIRA.id });
    const first = await begun();
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    // In the middle of the turn it is sent in: nothing ends. It is counted as delivered and
    // kept by the runner, as what the agent never read is: held back, it would hold back the
    // count of everything taken after it.
    console.signal({ kind: "reset", by: MIRA, text: "The release is out. Next: its notes." });
    await until("it to be kept", () => saved.at(-1)?.kept?.length === 1);
    await console.quiet();
    expect(console.ended).toEqual([]);
    expect(product.sessions).toHaveLength(1);
    expect(first.state.stopped).toBe(false);
    expect(saved.at(-1)).toMatchObject({ delivered: 2, kept: [[2, 2]] });
    // What a supervisor says meanwhile is put into the turn, taken and delivered as any is.
    console.signal({ text: "Tag it before you go." });
    await until("the tell", () => first.sent.length === 2);
    first.emit({ type: "taken" });
    await until("the count", () => saved.at(-1)?.delivered === 3);
    expect(console.ended).toEqual([]);
    // The turn ends: the session does, as reset, and the next begins at once, with nothing of
    // the conversation before.
    first.emit({ type: "turn_completed" });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["reset"]);
    expect(second.options.resume).toBeUndefined();
    expect(console.begun[1]).toMatchObject({ resumed: false });
    const text = second.sent[0]?.text ?? "";
    expect(text).toMatch(/^\[console [a-z0-9]{6} · session\]/);
    expect(text).toContain("You began this conversation yourself (console agent reset me)");
    expect(text).toContain("Why is in your own words, under the header #2 below.");
    expect(text).toContain("Read first what was kept of your work: the board (console work)");
    expect(text).not.toContain("You were reset");
    expect(text).toContain("#2 · reset · yourself · 14:02]\nThe release is out. Next: its notes.");
    // What the agent took in the turn before is not said again in the new conversation.
    expect(text).not.toContain("Tag it before you go.");
    // On the new session's record as what the agent was sent, by the account, as a
    // supervisor's reset is; and how the agent stands says that it was reset.
    await until("the record", () => console.events(2).length >= 1);
    expect(console.events(2)[0]).toEqual([1, "person", "The release is out. Next: its notes."]);
    expect(console.kept.get("0199c4d8-0000-7000-8000-000000000002")?.[0]?.data).toEqual({
      signal: 2,
      kind: "reset",
      source: "person",
      key: null,
      by: "mira",
      agent: null,
    });
    await until("the state", () => console.beats.at(-1)?.reason === "reset");
    expect(console.beats.at(-1)).toMatchObject({ state: "running", reason: "reset" });
    // Kept by the runner until the new conversation took it, and by nobody after.
    expect(saved.at(-1)).toMatchObject({ delivered: 3, kept: [[2, 2]] });
    second.emit({ type: "conversation", id: "c-2" }, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-2");
    await until("nothing kept", () => saved.at(-1)?.kept === undefined);
    expect(saved.at(-1)).toMatchObject({ conversation: "c-2", delivered: 3 });
  });

  it("takes the account's own reset a runner before it held, and hands over nothing the agent took after it", async ({
    setup,
  }) => {
    // A runner that held the account's own reset #2 for its turn to end, and took a tell #3
    // meanwhile, ended there: an update of the command, or the machine. What it wrote down is
    // what the next one starts from.
    const { console, product, saved } = setup({
      account: MIRA.id,
      state: { delivered: 3, conversation: "c-1", kept: [2] },
    });
    console.signal({ text: "Begin." });
    console.signal({ kind: "reset", by: MIRA, text: "The release is out. Next: its notes." });
    console.signal({ text: "Tag it before you go." });
    // Taken as what it is, at once, since no turn is under way: a new conversation, with its
    // words, and never the words alone handed to the conversation it was to end.
    const session = await sessionOf(product);
    await until("the message", () => session.sent.length === 1);
    expect(session.options.resume).toBeUndefined();
    const text = session.sent[0]?.text ?? "";
    expect(text).toContain("You began this conversation yourself (console agent reset me)");
    expect(text).toContain("#2 · reset · yourself · 14:02]\nThe release is out. Next: its notes.");
    // The tell the agent took and acted on is not sent into a conversation that knows nothing
    // of having done so.
    expect(text).not.toContain("Tag it before you go.");
    expect(text).not.toContain("Begin.");
    session.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("nothing kept", () => saved.at(-1)?.kept === undefined);
    expect(saved.at(-1)?.delivered).toBe(3);
    expect(session.sent).toHaveLength(1);
  });

  it("holds the account's own reset while the agent cannot go on, and takes it once a turn completed again", async ({
    setup,
  }) => {
    const { console, product, saved, begun } = setup({ account: MIRA.id });
    const first = await begun();
    first.emit(...STARTED, { type: "taken" });
    console.signal({ kind: "reset", by: MIRA, text: "Done with this." });
    await until("it to be kept", () => saved.at(-1)?.kept?.length === 1);
    // The turn ends on a refusal: an agent that could not go on waits, and nothing begins a
    // new conversation for it by itself, its own reset neither.
    first.emit({ type: "cannot_go_on", state: "refused", reason: "model_refused" });
    await until("the state", () => console.beats.at(-1)?.state === "refused");
    await sleep(120);
    expect(console.ended).toEqual([]);
    expect(product.sessions).toHaveLength(1);
    // A supervisor's word is tried at once, and the turn it starts completes: the reset is taken then.
    console.signal({ text: "Go on." });
    await until("the tell", () => first.sent.length === 2);
    first.emit({ type: "taken" }, { type: "turn_completed" });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["reset"]);
    expect(second.sent[0]?.text).toContain("You began this conversation yourself");
  });

  it("lets the account's own reset go with a stop where the agent could not go on, so that a restart begins no new conversation", async ({
    setup,
  }) => {
    const { console, product, saved, log, begun } = setup({ account: MIRA.id });
    const first = await begun();
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    console.signal({ kind: "reset", by: MIRA, text: "Done with this." });
    await until("the reset kept", () => `${saved.at(-1)?.kept}` === "2,2");
    // The turn ends on a refusal, and the reset waits for a turn that completes.
    first.emit({ type: "cannot_go_on", state: "refused", reason: "model_refused" });
    await until("the state", () => console.beats.at(-1)?.state === "refused");
    // A supervisor stops the agent: the reset is let go there and then, and said to be.
    console.signal({ kind: "stop" });
    await until("the stop", () => console.ended.length === 1);
    await until("nothing kept", () => saved.at(-1)?.kept === undefined);
    expect(log.some((line) => line.includes("#2 let go"))).toBe(true);
    expect(
      console.events().some(([, , text]) => String(text).includes("own reset #2 was let go")),
    ).toBe(true);
    // Whoever starts the agent again says with which conversation: a restart, with the same.
    console.signal({ kind: "restart", text: "Go on." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.options.resume).toBe("c-1");
    expect(second.sent[0]?.text).not.toContain("You began this conversation yourself");
    expect(second.sent[0]?.text).not.toContain("Done with this.");
    second.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await sleep(120);
    expect(console.ended).toEqual(["stopped"]);
    expect(product.sessions).toHaveLength(2);
  });

  it("takes the account's own reset at once where no turn is under way, and a supervisor's at once whatever is", async ({
    setup,
  }) => {
    const { console, product, saved, begun } = setup({ account: MIRA.id });
    const first = await begun();
    first.emit(...STARTED, { type: "turn_completed" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    // Whoever is at the machine asks on the account's command while the agent rests.
    console.signal({ kind: "reset", by: MIRA, text: "The sign-in was mended. Begin anew." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["reset"]);
    expect(second.options.resume).toBeUndefined();
    expect(second.sent[0]?.text).toContain("You began this conversation yourself");
    // A supervisor's is not waited with: in the middle of a turn the session ends all the same.
    second.emit({ type: "conversation", id: "c-2" }, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-2");
    console.signal({ kind: "reset", text: "Start over from the board." });
    const third = await sessionOf(product, 3);
    await until("the message", () => third.sent.length === 1);
    expect(console.ended).toEqual(["reset", "reset"]);
    expect(third.sent[0]?.text).toContain("You were reset by Jane: this is a new conversation");
    expect(third.sent[0]?.text).toContain("Why is in their words, under the header #3 below.");
    expect(third.sent[0]?.text).not.toContain("You began this conversation yourself");
  });

  it("lets the account's own reset go where a supervisor stopped the agent before its turn was over, and says so of one a second stood for", async ({
    setup,
  }) => {
    const { console, product, saved, log, runner, done, begun } = setup({ account: MIRA.id });
    const first = await begun();
    first.emit(...STARTED, { type: "taken" });
    await until("the conversation", () => saved.at(-1)?.conversation === "c-1");
    // Two of its own, one after the other: the second stands for the first, which is let go,
    // and waits itself.
    console.signal({ kind: "reset", by: MIRA, text: "A first thought." });
    console.signal({ kind: "reset", by: MIRA, text: "A second thought." });
    await until("the second to be kept", () => `${saved.at(-1)?.kept}` === "3,3");
    expect(console.ended).toEqual([]);
    expect(saved.at(-1)).toMatchObject({ delivered: 3, kept: [[3, 3]] });
    // The record says what became of the first: delivered, and never read.
    await until("the line", () =>
      console.events().some(([, , text]) => String(text).includes("own reset #2 was let go")),
    );
    expect(console.lines("own_reset_replaced")).toEqual([{ let_go: "#2", stands: "#3" }]);
    // A stop stands over it: the session ends as stopped, and the account's own is let go.
    console.signal({ kind: "stop" });
    await until("the stop", () => console.ended.length === 1);
    await until("the count", () => saved.at(-1)?.delivered === 4);
    expect(saved.at(-1)?.kept).toBeUndefined();
    expect(console.ended).toEqual(["stopped"]);
    expect(log.some((line) => line.includes("#3 let go"))).toBe(true);
    expect(console.beats.at(-1)).toMatchObject({ state: "stopped", reason: "stop" });
    // Whoever starts the agent again says with which conversation: a restart, with the same.
    console.signal({ kind: "restart", text: "Go on." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.options.resume).toBe("c-1");
    expect(second.sent[0]?.text).not.toContain("You began this conversation yourself");
    expect(second.sent[0]?.text).not.toContain("A second thought.");
    // One that waits when the runner itself ends is written down as kept: the runner started
    // after reads it from the stream once more, and takes it then.
    second.emit({ type: "taken" });
    await until("the count", () => saved.at(-1)?.delivered === 5);
    console.signal({ kind: "reset", by: MIRA, text: "A third." });
    await until("it to be kept", () => `${saved.at(-1)?.kept}` === "6,6");
    runner.stop();
    await done;
    expect(saved.at(-1)).toMatchObject({ conversation: "c-1", delivered: 6, kept: [[6, 6]] });
    expect(console.ended).toEqual(["stopped", "exited"]);
  });

  it("counts a signal as delivered when the product took it: a product that did not start, and a runner ended then, lose none", async ({
    setup,
  }) => {
    // The product does not start, and the runner's process ends before it is tried again.
    const first = setup({
      coolDownMs: 60_000,
      driver: {
        onStart: (session) => {
          session.emit(
            { type: "cannot_go_on", state: "failed", reason: "start" },
            { type: "ended", how: "crashed" },
          );
        },
      },
    });
    first.console.signal({ text: "Hold the release." });
    await until("the failure", () => first.console.beats.some((beat) => beat.state === "failed"));
    await until("the end of the session", () => first.console.ended.length === 1);
    first.runner.stop();
    await first.done;
    // Neither the runner's own file nor the console's record says the signal was delivered.
    expect(first.saved.every((state) => state.delivered === 0)).toBe(true);
    expect(first.console.beats.every((beat) => beat.delivered === 0)).toBe(true);
    expect(first.console.says.delivered).toBe(0);

    // The runner started after is sent it again from the console's record, and hands it over once.
    const again = (at: FakeConsole, delivered: number) => {
      at.says.delivered = delivered;
      at.signal({ text: "Hold the release." });
    };
    const second = setup({
      state: first.saved.at(-1) ?? { delivered: 0, conversation: undefined },
      before: (at) => again(at, first.console.says.delivered),
    });
    const session = await sessionOf(second.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nHold the release.");
    // Handed over is not delivered yet: the product has not said it took it.
    expect(second.saved.every((state) => state.delivered === 0)).toBe(true);
    session.emit(...STARTED, { type: "taken" });
    await until("the signal to be counted", () => second.saved.at(-1)?.delivered === 1);
    session.emit({ type: "turn_completed" });
    await until("the heartbeat", () => second.console.beats.some((beat) => beat.delivered === 1));
    // Counted with its message taken: that the turn is over is heard apart from it.
    await until("the end of the turn", () => second.saved.at(-1)?.atWork === undefined);
    second.runner.stop();
    await second.done;
    expect(session.sent).toHaveLength(1);

    // And the one after that is sent nothing: delivered once, and only once.
    const third = setup({
      state: second.saved.at(-1),
      before: (at) => again(at, second.console.says.delivered),
    });
    await until("the stream to be asked for", () => third.console.streams.length === 1);
    expect(third.console.streams).toEqual([1]);
    await sleep(80);
    expect(third.product.sessions).toHaveLength(0);
  });

  it("keeps a message the product's process would not take, and hands it over in the next session", async ({
    setup,
  }) => {
    const { console, product, saved, log } = setup({
      driver: {
        onStart: (session) => {
          if (product.sessions.length === 1) {
            session.session.send = async () => {
              throw new Error("EPIPE: hunter2");
            };
          }
        },
      },
    });
    const refused = (): number =>
      log.filter((line) => line === "a message could not be handed to the product (Error)").length;
    console.signal({ text: "Begin." });
    const first = await sessionOf(product);
    await until("it to be said", () => refused() === 1);
    // Both are kept before the product ends: the runner tries again a moment after that, with
    // what it has by then.
    console.signal({ text: "And this." });
    await until("both to be kept", () => refused() === 2);
    first.emit({ type: "ended", how: "crashed" });
    await until("the end of the session", () => console.ended.length === 1);
    expect(saved.every((state) => state.delivered === 0)).toBe(true);
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    const text = second.sent[0]?.text ?? "";
    expect(text).toContain("#1 · tell · Jane · 14:02]\nBegin.");
    expect(text).toContain("#2 · tell · Jane · 14:02]\nAnd this.");
  });

  it("ends a session whose product cannot be read any more as one that crashed", async ({
    setup,
  }) => {
    const { console, log, begun } = setup({
      driver: {
        onStart: (session) => {
          const read = session.session.events;
          session.session.events = (async function* () {
            for await (const event of read) {
              if (event.type === "taken") {
                throw new Error("ERR_STREAM_PREMATURE_CLOSE: hunter2");
              }
              yield event;
            }
          })();
        },
      },
    });
    const session = await begun();
    session.emit(...STARTED, { type: "taken" });
    await until("the end of the session", () => console.ended.length === 1);
    expect(console.ended).toEqual(["crashed"]);
    expect(log).toContain("the product's output could not be read (Error)");
    expect(log.join("\n")).not.toContain("hunter2");
  });

  it("counts nothing its product had not taken when the runner itself ends: the runner started after is sent it again", async ({
    setup,
  }) => {
    // A signal is handed over, and the product is still starting: it has said nothing.
    const first = setup();
    await first.begun("Hold the release.");
    // The runner is ended: its service stopped, the process that keeps it gone.
    first.runner.stop();
    expect(await first.done).toBe("stopped");
    expect(first.console.ended).toEqual(["exited"]);
    // Neither the runner's own file nor the console's record says the signal was delivered.
    expect(first.saved.every((state) => state.delivered === 0)).toBe(true);
    expect(first.console.beats.every((beat) => beat.delivered === 0)).toBe(true);
    expect(first.console.says.delivered).toBe(0);
    // The first message of a session is written when it is handed over: the record says that
    // the product never took it, and that it is sent again.
    expect(first.console.events()).toEqual([
      [1, "person", "Hold the release."],
      [2, "status", expect.stringContaining("the runner was ended from outside.")],
      [
        3,
        "status",
        "The session ended before the product took what it was sent: #1. It is sent again.",
      ],
      [4, "status", "The session ended: exited."],
    ]);
    expect(first.log).toContain(
      "#1 not taken when session 0199c4d8-0000-7000-8000-000000000001 ended: sent again",
    );

    // The runner started after is sent it again from the console's record, and hands it over.
    const again = (at: FakeConsole, delivered: number, texts: string[]) => {
      at.says.delivered = delivered;
      for (const text of texts) {
        at.signal({ text });
      }
    };
    const second = setup({
      state: first.saved.at(-1) ?? { delivered: 0, conversation: undefined },
      before: (at) => again(at, first.console.says.delivered, ["Hold the release."]),
    });
    await until("the stream to be asked for", () => second.console.streams.length === 1);
    expect(second.console.streams).toEqual([0]);
    const session = await sessionOf(second.product);
    await until("the message", () => session.sent.length === 1);
    expect(session.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nHold the release.");
    // The product takes it, and a second message is handed over in the turn, which it has
    // not come to when the runner ends again.
    session.emit(...STARTED, { type: "taken" });
    await until("the first to be counted", () => second.saved.at(-1)?.delivered === 1);
    // Said to the console with a heartbeat, which a runner that ends does not wait for.
    await until("the count to be said", () => second.console.says.delivered === 1);
    second.console.signal({ text: "And say which failed." });
    await until("the second message", () => session.sent.length === 2);
    second.runner.stop();
    await second.done;
    // What the product took is delivered, and what it had not is neither delivered nor on the
    // record as read, or as never read: the record says that it is sent again.
    expect(second.saved.at(-1)).toMatchObject({ delivered: 1, conversation: "c-1" });
    expect(second.console.says.delivered).toBe(1);
    const cut = /cut at work,? at .*: the runner was ended from outside\.$/;
    expect(second.console.events()).toEqual([
      [1, "status", expect.stringMatching(cut)],
      [2, "person", "Hold the release."],
      [3, "status", "The product started."],
      [4, "status", expect.stringMatching(cut)],
      [
        5,
        "status",
        "The session ended before the product took what it was sent: #2. It is sent again.",
      ],
      [6, "status", "The session ended: exited."],
    ]);

    // The runner after that hands over the second alone: nothing twice to a product that took it.
    // It reads the first from the stream again all the same, whose turn was cut: its words are
    // here where the product turns out to have begun another conversation.
    const third = setup({
      state: second.saved.at(-1),
      before: (at) =>
        again(at, second.console.says.delivered, ["Hold the release.", "And say which failed."]),
    });
    await until("the stream to be asked for", () => third.console.streams.length === 1);
    expect(third.console.streams).toEqual([0]);
    const last = await sessionOf(third.product);
    await until("the message", () => last.sent.length === 1);
    expect(last.sent[0]?.text).toContain("#2 · tell · Jane · 14:02]\nAnd say which failed.");
    expect(last.sent[0]?.text).not.toContain("Hold the release.");
    expect(last.options.resume).toBe("c-1");
  });

  it("hears what the product said as its session was ended: a message it took then is taken, and is not sent again", async ({
    setup,
  }) => {
    const { console, runner, done, saved, begun } = setup();
    const session = await begun("Hold the release.");
    // The product comes up as the runner is ended, and says what it runs with, the
    // conversation and that it took the message: its words stand behind the runner's end.
    runner.stop();
    session.emit(...STARTED, { type: "taken" });
    await done;
    expect(saved.at(-1)).toEqual({
      delivered: 1,
      conversation: "c-1",
      driver: "claude",
      began: expect.any(Number),
      // The version the product started as, and since when the agent is owed no word of it (ADR-0206).
      product: { started: "2.1.0", said: expect.any(Number), under: "0.5.0" },
      // The runner ended with the agent at work (ADR-0321).
      atWork: expect.objectContaining({ ended: "stopped", signals: [[1, 1]] }),
    });
    expect(console.events().map(([, , text]) => text)).toEqual([
      "Hold the release.",
      "The product started.",
      expect.stringContaining("the runner was ended from outside."),
      "The session ended: exited.",
    ]);
  });

  it("hands what a product that had taken nothing was sent to the session that follows, where a supervisor ends the session", async ({
    setup,
  }) => {
    const { console, product, saved, log, begun } = setup();
    await begun("Hold the release.");
    // The product is still starting, and a supervisor restarts the agent.
    console.signal({ kind: "restart", text: "Go on." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(console.ended).toEqual(["restarted"]);
    // Nothing was delivered: what the first product was handed is handed to the second, before
    // the restart's own words.
    expect(saved.every((state) => state.delivered === 0)).toBe(true);
    const text = second.sent[0]?.text ?? "";
    expect(text).toContain("#1 · tell · Jane · 14:02]\nHold the release.");
    expect(text).toContain("#2 · restart · Jane · 14:02]\nGo on.");
    expect(text.indexOf("Hold the release.")).toBeLessThan(text.indexOf("Go on."));
    // The record of the session that ended does not say the product read it.
    expect(console.events(1)).toEqual([
      [1, "person", "Hold the release."],
      [
        2,
        "status",
        "The session ended before the product took what it was sent: #1. It is sent again.",
      ],
      [3, "status", "The session ended: restarted."],
    ]);
    expect(log).toContain(
      "#1 not taken when session 0199c4d8-0000-7000-8000-000000000001 ended: sent again",
    );
    // Taken in the session that follows, it is delivered, once.
    second.emit(...STARTED, { type: "taken" }, { type: "turn_completed" });
    await until("both to be counted", () => saved.at(-1)?.delivered === 2);
    expect(second.sent).toHaveLength(1);

    // A stop is no other: what the product had not started with waits for the restart.
    const stopped = setup();
    await stopped.begun("Look at the build.");
    stopped.console.signal({ kind: "stop", text: "Wait." });
    await until("the stop", () => stopped.console.ended.length === 1);
    await sleep(60);
    expect(stopped.product.sessions).toHaveLength(1);
    expect(stopped.saved.every((state) => state.delivered === 0)).toBe(true);
    expect(stopped.console.events(1)).toEqual([
      [1, "person", "Look at the build."],
      [
        2,
        "status",
        "The session ended before the product took what it was sent: #1. It is sent again.",
      ],
      [3, "person", "Wait."],
      [4, "status", "The session ended: stopped."],
    ]);
    stopped.console.signal({ kind: "restart" });
    const next = await sessionOf(stopped.product, 2);
    await until("the message", () => next.sent.length === 1);
    expect(next.sent[0]?.text).toContain("#1 · tell · Jane · 14:02]\nLook at the build.");
  });

  it("counts what the record says was never read, and what the runner acted on, behind what the product still owes a word of", async ({
    setup,
  }) => {
    const { console, saved, begun } = setup();
    const session = await begun("First.");
    session.emit(...STARTED);
    // A second message in the turn, and a choice the runner takes itself: neither is counted
    // while the first is not said taken, since signals are counted in order.
    console.signal({ text: "Second." });
    await until("the second message", () => session.sent.length === 2);
    console.signal({ kind: "set", set: { model: "sonnet", effort: null } });
    await until("the choice", () => session.state.set.length === 1);
    expect(saved.every((state) => state.delivered === 0)).toBe(true);
    // The product says it took the first: counted, and no further.
    session.emit({ type: "taken" });
    await until("the first to be counted", () => saved.at(-1)?.delivered === 1);
    await sleep(40);
    expect(saved.at(-1)?.delivered).toBe(1);
    // The session ends before the second is taken: the record says it was never read, which
    // counts it, and the choice behind it with it.
    console.signal({ kind: "stop", text: "Enough." });
    await until("the stop", () => console.ended.length === 1);
    await until("the rest to be counted", () => saved.at(-1)?.delivered === 4);
    expect(
      console.kept
        .values()
        .next()
        .value?.map((event) => [event.text, event.data?.unread]),
    ).toEqual(expect.arrayContaining([["Second.", true]]));
  });

  it("gives what a product never took one more try after a reset, and lets it go where the product does not start with it again", async ({
    setup,
  }) => {
    let starts = 0;
    const { console, product, log } = setup({
      // Long enough that the reset comes before the product is tried again by itself.
      coolDownMs: 1_000,
      driver: {
        onStart: (session) => {
          starts += 1;
          // The product does not start with what it is sent: before the reset, and after it.
          if (starts <= 2) {
            session.emit(
              { type: "cannot_go_on", state: "failed", reason: "start" },
              { type: "ended", how: "crashed" },
            );
          }
        },
      },
    });
    console.signal({ text: "Look at this picture." });
    await until("the failure", () => console.beats.some((beat) => beat.state === "failed"));
    await until("the end of the first session", () => console.ended.length === 1);
    // A reset: what was sent is tried once more, in a new conversation, with the reset's own words.
    console.signal({ kind: "reset", text: "Begin again." });
    const second = await sessionOf(product, 2);
    await until("the message", () => second.sent.length === 1);
    expect(second.sent[0]?.text).toContain("Look at this picture.");
    expect(second.sent[0]?.text).toContain("Begin again.");
    await until("the end of the second session", () => console.ended.length === 2);
    expect(log).toContain(
      "#1 let go: the product did not start with what it was sent, after a reset too",
    );
    // On the record of that session: what was handed over, and a line that says it was let go.
    const record = console.events(2);
    expect(record.map(([, kind, text]) => `${kind}: ${text}`)).toEqual(
      expect.arrayContaining([
        "person: Look at this picture.",
        "status: What the agent was sent before the reset was let go, since the product did not start with it again: #1. Whoever sent it says it again where it still matters.",
      ]),
    );
    // The reset's own words are tried again, without what was let go, and nothing stands in their way.
    const third = await sessionOf(product, 3);
    await until("the message", () => third.sent.length === 1);
    expect(third.sent[0]?.text).toContain("Begin again.");
    expect(third.sent[0]?.text).not.toContain("Look at this picture.");
    third.emit(...STARTED, { type: "turn_completed" });
    await until("the state", () => console.beats.at(-1)?.state === "running");
  });
});
