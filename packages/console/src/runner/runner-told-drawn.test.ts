import { describe, expect } from "vitest";
import { runnerStateOf } from "../cli/runner-files.js";
import type { RestSignal, RestTranscriptEventInput } from "../schemas.js";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import { leftOf } from "./left.js";
import { rangesOf } from "./ranges.js";
import type { DriverHost } from "./registry.js";
import type { RunnerState } from "./runner.js";
import { CLAUDE_CLOUD_REFUSALS, type CloudAnswer, claudeCloud } from "./testing/claude-cloud.js";
import { CLOUD_REFUSALS, type CloudTurn, codexCloud } from "./testing/codex-cloud.js";
import { drawn, namedIn } from "./testing/drawn.js";
import {
  type FakeConsole,
  it,
  type Made,
  type Over,
  ownClock,
  sleep,
  until,
} from "./testing/runner.js";
import { turnReadIn } from "./turn-read.js";
import type { Driver } from "./types.js";

// The two promises of ADR-0384 over runs nobody wrote, for both drivers of a desk away as they
// ship: a signal is said whole once in a conversation, and none is left undone in silence. What
// the product does and what people do is drawn from a seed, so that a run that goes wrong can be
// played again. The record itself is tried by the thousand in `told.test.ts`; here the runner
// and the driver are between it and what the product was sent. The product's words of a limit, of
// a sign-in that ran out and of a failure are invented.

ownClock();

/** The seeds that are played, for each driver: set wider by hand as the runner or a driver changes. */
const FROM = 1;
const TO = 40;

const ENVIRONMENT = "env-desk-1";
const LIMIT = "You've hit your usage limit. Try again later.";
const DENIED = "unexpected status 401 Unauthorized";
const FAILED = "stream disconnected before completion";
const GONE = "gRPC failed: RpcStatus { code: 14, .. }";
const ASKED = "Error: turn/start failed: request outcome may be unknown";
const BEGUN = "A turn of yours had begun with";

/** What a turn at the provider's was sent in one message, when, and how that turn ended and when. */
interface Turn {
  readonly text: string;
  readonly at: number;
  /** When the message was made, where the call that handed it over was held meanwhile. */
  readonly madeAt?: number | undefined;
  ended?: "well" | "died";
  endedAt?: number;
}

/** A product as the runs play it: each call answered as is drawn, while the run is `wild`. */
interface Product {
  readonly config: NonNullable<Over["config"]>;
  /** The driver of a runner that is there while `on` says so. */
  driver(on: () => boolean): Driver;
  /** Has what is under way there go on: a call that is held ends, and a turn that runs. */
  goesOn(): void;
  /** Whether it has a message of a call that has not said so. */
  unheard(): boolean;
  /** Each conversation, as the turns it was sent. */
  conversations(): readonly (readonly Turn[])[];
  /** The most conversations a run may come to, with so many beginnings asked for: one more for each that the product began and named to nobody. */
  most(beginnings: number): number;
  /** The turns whose end was told, with when. */
  readonly told: Map<Turn, number>;
  /** The machine is gone, and with it every call of its. */
  goes(): void;
  /** The settings name another conversation from here on, where the product has one. */
  another(): void;
}
interface Drawing {
  readonly pick: <T>(from: readonly T[]) => T;
  readonly chance: (of: number) => boolean;
  /** Whether calls are answered as is drawn, and not as a product at its best does. */
  readonly wild: () => boolean;
  /** Has the console hold what a session reported, for whichever runner reads its stream next. */
  readonly posts: (report: string) => void;
}

/** Threads the calls begin, a turn to a call. */
function codex({ pick, chance, wild }: Drawing): Product {
  const world = codexCloud({
    environments: [ENVIRONMENT],
    exists: () => true,
    refusesPicture: () => (wild() && chance(0.4) ? CLOUD_REFUSALS.brokenPicture : undefined),
  });
  const over = new Set<unknown>();
  const told = new Map<Turn, number>();
  /** How many calls may have begun a thread that they named to nobody. */
  let mute = 0;
  /** Those whose turn runs all the same. */
  const silent: (typeof world.calls)[number][] = [];
  const conversations = (): readonly (readonly Turn[])[] =>
    [...world.threads.values()].map(({ turns }) => turns).filter(({ length }) => length > 0);
  return {
    config: { driver: "codex-cloud" },
    driver: (on) => {
      const spawn: DriverHost["spawn"] = (command, args, options) => {
        if (!on()) {
          throw new Error("the runner is gone");
        }
        if (args[0] === "exec") {
          world.scripted.length = 0;
          if (wild()) {
            const child = world.spawn(command, args, options);
            const does = pick<CloudTurn>([
              { says: ["done"] },
              { says: ["done"] },
              { holds: true },
              { holds: true },
              { holds: true },
              { fails: LIMIT },
              { fails: DENIED },
              { fails: FAILED },
              { lost: ASKED },
              { mute: ASKED },
              { mute: ASKED, sent: true },
              { refuses: `Error: thread/resume failed: ${GONE}` },
              { refuses: CLOUD_REFUSALS.signedOut },
            ]);
            world.next(does);
            if ("mute" in does) {
              mute += 1;
              if (does.sent === true) {
                silent.push(...world.calls.slice(-1));
              }
            }
            return child;
          }
        }
        return world.spawn(command, args, options);
      };
      return createCodexCloudDriver({
        spawn,
        cwd: "/home/mira/desk",
        cloud: { environment: ENVIRONMENT },
        timing: { holdMs: [5], holdAtMostMs: 600_000 },
        scratch: async () => ({
          path: "/tmp/console-runner-a1",
          write: async (name) => `/tmp/console-runner-a1/${name}`,
          remove: async () => undefined,
        }),
      });
    },
    goesOn: () => {
      for (const call of world.calls) {
        if (call.holds && !over.has(call)) {
          over.add(call);
          if (wild() && chance(0.4)) {
            call.fail(pick([LIMIT, DENIED, FAILED]));
          } else {
            const open = conversations().flatMap((mine) => mine.filter(({ ended }) => !ended));
            call.finish("done");
            for (const turn of open) {
              if (turn.ended === "well") {
                turn.endedAt = Date.now();
                told.set(turn, Date.now());
              }
            }
          }
        }
      }
    },
    unheard: () => silent.some((call) => call.holds && !over.has(call)),
    conversations,
    most: (beginnings) => 1 + beginnings + mute,
    told,
    goes: () => undefined,
    another: () => undefined,
  };
}

/**
 * Sessions made elsewhere, one of which the settings name: a call hands a message over, and a
 * turn there begins with it or takes it with the one before, as the product likes. A session runs
 * one turn at a time and reports each as it ends, with what it read: at once or a while after,
 * whoever is there to read it. One that dies reports nothing.
 */
function claude({ pick, chance, wild, posts }: Drawing): Product {
  const world = claudeCloud();
  /** A session, what it was sent, and the turns of that which are not over, the oldest first. */
  const opens = () => ({ of: world.session(), sent: [] as Turn[], open: [] as Turn[][] });
  let named = opens();
  const sessions = [named];
  const told = new Map<Turn, number>();
  const calls: { readonly call: (typeof world.calls)[number]; readonly at: number }[] = [];
  let reports = 0;
  /** The calls that are under way, and whether the session has their message already: gone with their runner. */
  let held: { readonly call: (typeof world.calls)[number]; readonly sent: boolean }[] = [];
  const conversations = (): Turn[][] =>
    sessions.map(({ of, sent, open }) => {
      for (let index = sent.length; index < of.messages.length; index += 1) {
        const text = of.messages[index] ?? "";
        const madeAt = calls.findLast(({ call }) => call.input === text)?.at;
        const turn: Turn = { text, at: of.at[index] ?? 0, madeAt };
        sent.push(turn);
        const joined = chance(0.4) ? open.pop() : undefined;
        open.push([...(joined ?? []), turn]);
      }
      return sent;
    });
  /** The turn that runs in a session is over: its report comes at once, late, or never. */
  const ends = (session: typeof named): void => {
    const turn = session.open.shift();
    if (turn === undefined) {
      return;
    }
    const isDead = wild() && chance(0.15);
    for (const one of turn) {
      one.ended = isDead ? "died" : "well";
      one.endedAt = Date.now();
    }
    if (isDead) {
      return;
    }
    const read = turn.flatMap(({ text }) => turnReadIn(text) ?? []);
    reports += 1;
    const report = JSON.stringify({
      session: session.of.id,
      key: `0199c4d8-0000-7000-8000-${String(reports).padStart(12, "0")}`,
      over: true,
      read: {
        said: rangesOf(
          [],
          read.flatMap(({ said }) => said),
        ),
        named: rangesOf(
          [],
          read.flatMap(({ named }) => named),
        ),
      },
      events: [{ kind: "assistant", text: "Done." }],
    });
    const comes = (): void => {
      if (session === named) {
        for (const one of turn) {
          told.set(one, Date.now());
        }
      }
      posts(report);
    };
    if (wild() && chance(0.4)) {
      void sleep(pick([5, 20, 60, 150])).then(comes);
    } else {
      comes();
    }
  };
  return {
    config: { driver: "claude-cloud" },
    driver: (on) => {
      const spawn: DriverHost["spawn"] = (command, args, options) => {
        if (!on()) {
          throw new Error("the runner is gone");
        }
        const does = args.includes("--cloud")
          ? pick<CloudAnswer | undefined>([
              undefined,
              undefined,
              undefined,
              { refuses: LIMIT },
              { refuses: CLAUDE_CLOUD_REFUSALS.signedOut },
              { lost: "Error: gone" },
              { lost: "Error: gone", sent: true },
              { holds: true },
              { holds: true, sent: true },
            ])
          : undefined;
        const child = world.spawn(command, args, options);
        const call = world.calls.at(-1);
        if (call !== undefined) {
          calls.push({ call, at: Date.now() });
        }
        if (does !== undefined && wild()) {
          world.next(does);
          if ("holds" in does && call !== undefined) {
            held.push({ call, sent: does.sent === true });
          }
        }
        return child;
      };
      return createClaudeCloudDriver({
        spawn,
        cwd: "/home/mira/desk",
        cloud: { session: named.of.id },
        timing: { reportMs: [250, 250], callMs: 400 },
      });
    },
    goesOn: () => {
      for (const { call, sent } of held.splice(0)) {
        if (call.child.killed.length > 0) {
          continue;
        }
        if (wild() && chance(0.4)) {
          // One the session has is refused no more, and its call is lost at worst.
          const lost: CloudAnswer = { lost: "Error: gone" };
          call.answer(sent ? lost : pick([{ refuses: LIMIT }, lost]));
        } else {
          call.finish();
        }
      }
      conversations();
      sessions.forEach(ends);
    },
    unheard: () => held.some(({ call, sent }) => sent && call.child.killed.length === 0),
    conversations: () => conversations().filter(({ length }) => length > 0),
    most: () => sessions.length,
    told,
    goes: () => {
      held = [];
    },
    another: () => {
      named = opens();
      sessions.push(named);
    },
  };
}

const PRODUCTS = { "codex-cloud": codex, "claude-cloud": claude };

/** The signals a turn was handed, whole or by their numbers, with the wakes that one of the same key stands for, which says how many it is: those before it, and news since that wakes nobody. */
const heldIn = (
  { text, at, madeAt = at }: Turn,
  signals: readonly Partial<RestSignal>[],
): Set<number> => {
  const held = namedIn(text);
  for (const [, said, times] of text.matchAll(/#(\d+) · wake · [^\]\n]* · (\d+) times\b/g)) {
    const same = signals.flatMap((one, index) =>
      one.key === signals[Number(said) - 1]?.key ? [{ ...one, number: index + 1 }] : [],
    );
    const since = same.filter(({ number }) => number > Number(said));
    const woke = since.findIndex(({ waits }) => waits !== true);
    const news = since
      .slice(0, woke === -1 ? undefined : woke)
      .filter((one) => Date.parse(one.at ?? "") <= madeAt);
    const before = same.filter(({ number }) => number < Number(said));
    for (const { number } of [
      ...news,
      ...before.slice(
        Math.min(before.length, Math.max(0, before.length + 1 + news.length - Number(times))),
      ),
    ]) {
      held.add(number);
    }
  }
  return held;
};
/** The same, with those a message past its bounds only counted, which the agent reads with the command it names. */
const readIn = (turn: Turn, signals: readonly Partial<RestSignal>[]): Set<number> => {
  const { text, at } = turn;
  const held = heldIn(turn, signals);
  if (/ more signals?, not shown here/.test(text)) {
    for (const [index, signal] of signals.entries()) {
      if (Date.parse(signal.at ?? "") <= at) {
        held.add(index + 1);
      }
    }
  }
  return held;
};
/** What a text says stands above it in its conversation. */
const aboveIn = (text: string): Set<number> =>
  new Set(
    [
      ...text.matchAll(/not said again: ([^(]*)\(console/g),
      ...text.matchAll(/(?:done|turn) with ([^.]*?), above in this conversation/g),
    ].flatMap(([, named = ""]) => [...namedIn(named)]),
  );
/** What a text says a turn began with and was not done with. */
const undoneIn = (text: string): Set<number> =>
  new Set([
    ...aboveIn(text),
    ...[...text.matchAll(/had begun with ([^.]*?) already/g)].flatMap(([, named = ""]) => [
      ...namedIn(named),
    ]),
  ]);

/** What a text says is in doubt. */
const doubtedIn = (text: string): Set<number> =>
  new Set(
    [...text.matchAll(/Whether you took ([\s\S]*?) is not known/g)].flatMap(([, named = ""]) => [
      ...namedIn(named),
    ]),
  );
/** The word that the agent was cut. */
const CUT = "lost sight of your turn";

/** The state as a runner started after reads it from the file. */
const stateOf = (made: Made): RunnerState | undefined =>
  runnerStateOf(JSON.stringify(made.saved.at(-1)));
/** The same where the account moved meanwhile (ADR-0392): what goes along comes from what was left, and the rest from the place. */
const movedTo = (state: RunnerState | undefined): RunnerState | undefined => {
  const left = leftOf(state);
  return left === null || state === undefined
    ? state
    : {
        limited: state.limited,
        ...(runnerStateOf(JSON.stringify(left)) ?? { delivered: 0, conversation: undefined }),
      };
};

async function played(name: keyof typeof PRODUCTS, seed: number, setup: (over: Over) => Made) {
  // What people do, what the product does and how slow the machine is, each in an order of its own.
  const random = drawn(seed);
  const does = drawn(seed + 1000);
  const slow = drawn(seed + 2000);
  let wild = true;
  /** What was reported and no runner was there to read: the console keeps it for the next. */
  const mail: string[] = [];
  let isThere = false;
  const product = PRODUCTS[name]({
    pick: (from) => from[Math.floor(does() * from.length)] as (typeof from)[number],
    chance: (of) => does() < of,
    wild: () => wild,
    posts: (report) => {
      if (isThere) {
        now().console.report(report);
      } else {
        mail.push(report);
      }
    },
  });
  const signals: Partial<RestSignal>[] = [];
  /** What each runner had put on the record while it was there. */
  const records: RestTranscriptEventInput[][] = [];
  /** When somebody ended the session, or stopped its turn: what becomes of the turn is theirs to say. */
  const stops: number[] = [];
  /** When a turn's end was on a record, and when that nothing told of one. */
  const completed: number[] = [];
  const unheard: number[] = [];
  /** When a runner was gone with its machine: what it had heard a moment before may be written nowhere. */
  const lost: number[] = [];
  /** When each runner was started: one started after a turn may have found it cut. */
  const starts: number[] = [];
  let beginnings = 0;
  let now = (): Made => {
    throw new Error("no runner yet");
  };
  /** The state as it was last written, by the runner of now or by one before it. */
  let last = (): RunnerState | undefined => undefined;
  /** Has the runner of now reach the product no more, as one that is gone does, and do nothing further. */
  let gone = (): void => undefined;

  const run = (state?: RunnerState): void => {
    const mine = { on: true };
    starts.push(Date.now());
    const made = setup({
      ships: product.driver(() => mine.on),
      config: { ...product.config, conversation: "daily" },
      coolDownMs: 15,
      maxCoolDownMs: 40,
      saveMs: () => (slow() < 0.3 ? Math.ceil(slow() * 9) : 0),
      state,
      before: (at: FakeConsole) => {
        at.says.delivered = state?.delivered ?? 0;
        for (const signal of signals) {
          at.signal(signal);
        }
        for (const report of mail.splice(0)) {
          at.report(report);
        }
        const taken = at.client.sendTranscript;
        Object.assign(at.client, {
          sendTranscript: async (...given: Parameters<typeof taken>) => {
            const answer = await taken(...given);
            for (const { text, data } of given[1].events) {
              if (text === "The turn completed.") {
                completed.push(Date.now());
              }
              if (data?.line === "turn_unheard") {
                unheard.push(Date.now());
              }
            }
            return answer;
          },
        });
      },
    });
    now = () => made;
    isThere = true;
    last = () => (seed % 2 === 0 ? stateOf(made) : movedTo(stateOf(made))) ?? state;
    gone = () => {
      isThere = false;
      mine.on = false;
      records.push([...made.console.kept.values()].flat());
      made.runner.stop();
    };
  };
  const send = (over: Partial<RestSignal>): void => {
    const signal = { ...over, at: new Date().toISOString() };
    signals.push(signal);
    now().console.signal(signal);
  };
  const says = (): string => `said-${signals.length + 1}.`;
  const turns = (): Turn[] => product.conversations().flat();
  /** Whether the runner has written down all the provider took of it, as it has a moment after. */
  const written = (): boolean => {
    const state = last();
    const known = [
      ...(state?.told?.unanswered ?? []),
      ...(state?.told?.done ?? []),
      ...(state?.told?.before ?? []),
      ...(state?.unsure ?? []),
    ];
    return signals.every(
      ({ text }, index) =>
        text === undefined ||
        text === "" ||
        !turns().some((one) => one.text.includes(text)) ||
        index + 1 <= (state?.delivered ?? 0) ||
        known.some(([from, to]) => from <= index + 1 && index + 1 <= to),
    );
  };
  const letsGo = (): void => {
    stops.push(Date.now());
  };

  run();
  for (let step = 0; step < 14; step += 1) {
    const what = random();
    if (what < 0.36) {
      send({ kind: "tell", text: says() });
    } else if (what < 0.38) {
      // More than a file names one by one, where two of them are cut.
      for (let more = 0; more < 32; more += 1) {
        send({ kind: "tell", text: says() });
      }
    } else if (what < 0.48) {
      send({
        kind: "wake",
        by: null,
        source: "board",
        key: `task-${Math.floor(random() * 4)}`,
        text: says(),
        ...(random() < 0.4 ? { waits: true } : {}),
      });
    } else if (what < 0.54) {
      const id = `0199c4d8-0000-7000-8000-${String(signals.length).padStart(12, "0")}`;
      send({
        kind: "tell",
        text: says(),
        attachments: [{ id, name: "a.png", size: 3, contentType: "image/png" }],
      });
    } else if (what < 0.59) {
      send({ kind: "wake", by: null, source: "schedule", key: "day", text: says() });
      beginnings += 1;
    } else if (what < 0.64) {
      letsGo();
      send({ kind: "interrupt", text: random() < 0.5 ? "" : says() });
    } else if (what < 0.69) {
      letsGo();
      send({ kind: "restart", text: random() < 0.5 ? "" : says() });
    } else if (what < 0.73) {
      letsGo();
      send({ kind: "stop", text: "" });
      await sleep(random() * 40);
      send({ kind: "restart", text: "" });
    } else if (what < 0.78) {
      letsGo();
      beginnings += 1;
      send({ kind: "reset", text: random() < 0.5 ? "" : says() });
    } else if (what < 0.9) {
      product.goesOn();
    } else {
      // The runner ends, by a word or with its machine, and another is started.
      if (random() < 0.5) {
        isThere = false;
        now().runner.stop();
        await now().done;
      } else {
        // Not between a turn that began and the word of it: that one is said again (ADR-0384).
        do {
          product.goesOn();
          await sleep(30);
        } while (product.unheard() || turns().some(({ at }) => Date.now() - at < 30));
        await until("what was taken to be written down", written);
        lost.push(Date.now());
      }
      const state = last();
      gone();
      product.goes();
      if (random() < 0.3) {
        product.another();
      }
      run(state);
    }
    await sleep(random() * 60);
  }
  // From here on the product answers, and nobody ends anything.
  wild = false;
  const quiet = (): boolean => {
    product.goesOn();
    const state = last();
    return (
      state?.delivered === signals.length &&
      state.kept === undefined &&
      state.told === undefined &&
      state.turns === undefined &&
      state.atWork === undefined &&
      state.cut === undefined &&
      state.limited === undefined &&
      state.unsure === undefined
    );
  };
  // A word more where the last left a signal in doubt: what is in doubt is named with the next.
  for (let words = 0; words < 5 && !quiet(); words += 1) {
    send({ kind: "tell", text: says() });
    await until("the run to end", quiet, 3000).catch(() => undefined);
  }
  const left = quiet() ? "" : JSON.stringify(last());
  gone();
  return { product, signals, records, stops, unheard, beginnings, completed, lost, starts, left };
}

/** What a run did that the runner promises not to. */
function wrongs(run: Awaited<ReturnType<typeof played>>): readonly string[] {
  const { signals } = run;
  const wrong: string[] = run.left === "" ? [] : [`never at rest, with ${run.left}`];
  const conversations = run.product.conversations();
  const turns = conversations.flat().toSorted((one, other) => one.at - other.at);
  // What the record says was not handed over, a supervisor having ended the session among it,
  // and that nothing tells of.
  const lines = run.records.flat().map(({ data = {} }) => ({
    line: data.unread === true ? "never_taken" : String(data.line),
    numbers:
      data.unread === true
        ? [Number(data.signal)]
        : [...namedIn(`${data.numbers ?? ""} ${data.let_go ?? ""}`)],
  }));
  const saidOf = (...names: readonly string[]): Set<number> =>
    new Set(lines.filter(({ line }) => names.includes(line)).flatMap(({ numbers }) => numbers));
  const letGo = saidOf("never_taken", "let_go_after_reset");
  const doubted = saidOf("outcome_unknown");
  const isOpenAt = ({ at: began, ended, endedAt = Number.POSITIVE_INFINITY }: Turn, at: number) =>
    began <= at && (ended !== "well" || endedAt > at);
  // One that began as the stop was on its way is stopped with the rest.
  const leftBy = new Set(
    turns
      .filter((turn) => run.stops.some((at) => isOpenAt(turn, at) || isOpenAt(turn, at + 50)))
      .flatMap((turn) => [...readIn(turn, signals)]),
  );
  // And one whose end nothing tells is waited for no longer after a while, which the record says.
  const unheard = new Set(
    turns
      .filter((turn) => run.unheard.some((at) => isOpenAt(turn, at)))
      .flatMap((turn) => [...readIn(turn, signals)]),
  );
  for (const [index, { text = "" }] of signals.entries()) {
    const number = index + 1;
    if (text === "") {
      continue;
    }
    const whole = conversations.map((mine) => mine.filter((turn) => turn.text.includes(text)));
    if (whole.some(({ length }) => length > 1)) {
      wrong.push(`#${number} whole twice in one conversation`);
    }
    const [first, ...again] = whole.flat().toSorted((one, other) => one.at - other.at);
    if (again.some((turn) => !turn.text.includes(BEGUN))) {
      wrong.push(`#${number} whole again, and not a word of it`);
    }
    if (first !== undefined && letGo.has(number)) {
      wrong.push(`#${number} said to be never taken, and a turn had begun with it`);
    }
    if (
      !letGo.has(number) &&
      !doubted.has(number) &&
      !leftBy.has(number) &&
      !unheard.has(number) &&
      !turns.some((turn) => turn.ended === "well" && readIn(turn, signals).has(number))
    ) {
      wrong.push(`#${number} left undone in silence`);
    }
  }
  for (const mine of conversations) {
    for (const [index, { text }] of mine.entries()) {
      const before = mine.slice(0, index);
      for (const number of aboveIn(text)) {
        if (!before.some((turn) => heldIn(turn, signals).has(number))) {
          wrong.push(`#${number} named as above, and nothing above holds it`);
        }
      }
    }
  }
  // The turns whose end the runner heard, and had the time to write down: those of the
  // conversation it was in then, since a call of a session before ends with nobody there to hear it.
  const heard = new Map<Turn, number>();
  for (const at of run.completed) {
    if (run.lost.some((gone) => gone >= at - 100 && gone < at + 100)) {
      continue;
    }
    const last = turns.findLast((turn) => turn.at <= at);
    const mine = conversations.find((turns) => turns.some((turn) => turn === last)) ?? [];
    for (const [turn, said] of run.product.told) {
      if (said <= at && at - said < 100 && !heard.has(turn) && mine.includes(turn)) {
        heard.set(turn, at);
      }
    }
  }
  for (const { text, at } of turns) {
    for (const number of undoneIn(text)) {
      const turn = turns.findLast((one) => one.at < at && heldIn(one, signals).has(number));
      const over = turn === undefined ? undefined : heard.get(turn);
      if (over !== undefined && at - over > 100) {
        wrong.push(`#${number} said not to be done, and its turn was over and heard to be`);
      }
    }
  }
  // What a turn that ended well was told, it is told no more: what is in doubt, and a cut. Not
  // where the call that handed it over was lost itself, which the record says of its signals
  // alone: nothing says whose turn it was that ended.
  const isTaken = (turn: Turn): boolean => {
    const said = signals.flatMap(({ text = "" }, index) =>
      text !== "" && turn.text.includes(text) ? [index + 1] : [],
    );
    return said.length > 0 && !said.some((number) => doubted.has(number));
  };
  for (const [index, { text, at }] of turns.entries()) {
    const done = turns.slice(0, index).filter((turn) => {
      const over = heard.get(turn);
      return over !== undefined && at - over > 100 && isTaken(turn);
    });
    for (const number of doubtedIn(text)) {
      if (done.some((turn) => doubtedIn(turn.text).has(number))) {
        wrong.push(`#${number} in doubt again, and a turn told of it was over and heard to be`);
      }
    }
    if (
      text.includes(CUT) &&
      done.some(
        (turn) => turn.text.includes(CUT) && !run.starts.some((one) => one > turn.at && one < at),
      )
    ) {
      wrong.push("told of a cut again, and a turn told of it was over and heard to be");
    }
  }
  if (conversations.length > run.product.most(run.beginnings)) {
    wrong.push(`${conversations.length} conversations for ${run.beginnings} beginnings`);
  }
  return wrong;
}

// Ten runs at a time, each on the one clock of the file: what a seed draws comes at the same
// moments every time, so that a run that goes wrong goes wrong again.
describe("what the agent was told, in runs drawn from a seed", () => {
  for (const name of Object.keys(PRODUCTS) as (keyof typeof PRODUCTS)[]) {
    for (let first = FROM; first <= TO; first += 10) {
      it(`loses nothing under ${name}, and says nothing whole twice in one conversation: seeds ${first} to ${first + 9}`, async ({
        setup,
      }) => {
        const wrong = await Promise.all(
          Array.from({ length: 10 }, async (_, at) =>
            wrongs(await played(name, first + at, setup)).map(
              (what) => `seed ${first + at}: ${what}`,
            ),
          ),
        );
        expect(wrong.flat()).toEqual([]);
      });
    }
  }
});
