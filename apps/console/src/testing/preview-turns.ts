import { type RestTranscriptEventInput, TRANSCRIPT_COMPACTED_WORDS } from "@skillcdn/console/api";

// A week of Mira's turns before the session she is in, for the page that shows where an
// account's turns went (ADR-0233, ADR-0236): woken by the board, a person, another agent
// account, the messenger, her schedule and a wake of her own, or going on by herself; some calling no tool; a sub-agent now and then; the
// tokens each turn read and wrote and how many it read from the cache, as a runner says them
// (ADR-0265), a turn after a quiet hour reading its first request from no cache; and the product
// compacting the conversation once in the middle of the week. Invented, and the same every
// time but for the days it falls on.

/** A number from a seed, the same every run: the week looks the same whatever day it is made. */
function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** How many turns each day before today has, the oldest first: a quiet weekend in the middle. */
const TURNS_A_DAY = [9, 13, 11, 3, 4, 12] as const;

type Waker = "board" | "messenger" | "person" | "schedule" | "itself";

/** What began a turn, by a roll: the board most, then the messenger, by herself, a person, the schedule. */
function wakerOf(roll: number): Waker {
  return roll < 0.42
    ? "board"
    : roll < 0.64
      ? "messenger"
      : roll < 0.8
        ? "itself"
        : roll < 0.91
          ? "person"
          : "schedule";
}

/** Of a turn so begun, how likely it calls no tool: a message read and let be, a round with nothing new. */
const IDLE_CHANCE: Readonly<Record<Waker, number>> = {
  board: 0.08,
  messenger: 0.55,
  itself: 0.3,
  person: 0.1,
  schedule: 0.5,
};

const TOOLS = ["Read", "Grep", "Bash", "Edit", "Read", "Bash"] as const;

const FILES = [
  "src/sign-up/form.tsx",
  "src/sign-up/messages.ts",
  "src/mail/confirmation.tsx",
  "src/sign-up/form.test.tsx",
  "docs/sign-up.md",
] as const;

/** A member's word a turn of the week was handed, whose signal is on the account's record. */
export interface WordOfTheWeek {
  readonly signal: number;
  readonly kind: "tell" | "wake";
  readonly text: string;
  /** What whoever sent it is called. */
  readonly by: string;
}

/** What a tool answered, as long as it is: lines of an invented file. */
function answer(file: string, bytes: number): string {
  const lines: string[] = [];
  let size = 0;
  for (let line = 1; size < bytes; line += 1) {
    const text = `${String(line).padStart(4, " ")}  // ${file}: line ${line} of what the form does with a field it checks`;
    lines.push(text);
    size += text.length + 1;
  }
  return lines.join("\n");
}

/** About how many tokens a conversation of so many bytes is, with the product's own instructions and tools. */
const tokensOf = (bytes: number): number => 18_000 + Math.round(bytes / 3.6);

/**
 * The events of a session that ran through the six days before today, its turns between nine
 * and seven of each day on the clock of the machine that makes them, and none later than
 * `until`: the session after it begins there. Of the turns a member's word began, every second
 * is one of `words` while there are any.
 */
export function weekOfTurns(
  now: Date,
  until: Date,
  words: readonly WordOfTheWeek[],
): readonly RestTranscriptEventInput[] {
  const random = seeded(20261207);
  const events: RestTranscriptEventInput[] = [];
  let n = 0;
  let bytes = 0;
  // When the turn before ended: a cache is kept an hour or so, and a turn later than that reads
  // the conversation anew at its first request.
  let quietSince = 0;
  let said = 0;
  const push = (event: Omit<RestTranscriptEventInput, "n">, said: boolean): void => {
    n += 1;
    events.push({ n, ...event });
    if (said) {
      bytes += new TextEncoder().encode(event.text).byteLength;
    }
  };
  for (const [index, turns] of TURNS_A_DAY.entries()) {
    const day = new Date(now);
    day.setDate(day.getDate() - (TURNS_A_DAY.length - index));
    day.setHours(9, 0, 0, 0);
    // The turns of a day, spread from nine to seven.
    const moments = Array.from(
      { length: turns },
      () => day.getTime() + Math.round(random() * 10 * 3_600_000),
    ).sort((one, other) => one - other);
    for (const [at, start] of moments.entries()) {
      if (start >= until.getTime()) {
        continue;
      }
      if (index === 2 && at === Math.floor(turns / 2)) {
        // The product compacted the conversation before this turn: it begins small again.
        push(
          {
            kind: "status",
            at: new Date(start - 30_000).toISOString(),
            text: TRANSCRIPT_COMPACTED_WORDS,
            data: { line: "compacted", compacted: true, before: tokensOf(bytes) },
          },
          false,
        );
        bytes = 0;
      }
      let clock = start;
      const moment = (seconds: number): string => {
        clock += seconds * 1000;
        return new Date(clock).toISOString();
      };
      const waker = wakerOf(random());
      const idle = random() < IDLE_CHANCE[waker];
      const task = 40 + Math.floor(random() * 30);
      if (waker === "board") {
        push(
          {
            kind: "wake",
            at: moment(0),
            text: `A comment on #${task} in website by @carol. Read it: console task ${task} --project website`,
            data: { kind: "wake", source: "board", key: `website#${task}` },
          },
          true,
        );
      } else if (waker === "messenger") {
        push(
          {
            kind: "wake",
            at: moment(0),
            text: "A message in a conversation you follow: the copy for the sign-up page is in the shared folder.",
            data: { kind: "wake", source: "messenger", key: "slack:C0123ABCD" },
          },
          true,
        );
      } else if (waker === "schedule") {
        push(
          {
            kind: "wake",
            at: moment(0),
            text: "Your day begins: what waits for you is on your plate (console work).",
            data: { kind: "wake", source: "schedule", key: "day-start" },
          },
          true,
        );
      } else if (waker === "person") {
        const word = said % 2 === 0 ? words[said / 2] : undefined;
        said += 1;
        push(
          {
            kind: "person",
            at: moment(0),
            text: word?.text ?? "Can you check the sign-up form on a phone before the review?",
            data: {
              kind: word?.kind ?? "tell",
              source: "person",
              key: null,
              by: word?.by ?? "Alice",
              agent: null,
              ...(word === undefined ? {} : { signal: word.signal }),
            },
          },
          true,
        );
      }
      push(
        {
          kind: "assistant",
          at: moment(4 + Math.floor(random() * 10)),
          text: idle
            ? "Read it. Nothing in it asks anything of me now; I go on with what I was doing."
            : "On it. Reading where the form stands first.",
        },
        true,
      );
      const calls = idle ? 0 : 2 + Math.floor(random() * 7);
      for (let call = 0; call < calls; call += 1) {
        const tool = TOOLS[Math.floor(random() * TOOLS.length)] ?? "Read";
        const file = FILES[Math.floor(random() * FILES.length)] ?? FILES[0];
        const id = `call-${n + 1}`;
        push(
          {
            kind: "tool_call",
            at: moment(2 + Math.floor(random() * 20)),
            text: JSON.stringify({ file_path: file }),
            data: { tool, id },
          },
          true,
        );
        push(
          {
            kind: "tool_result",
            at: moment(1 + Math.floor(random() * 4)),
            text: answer(file, 600 + Math.floor(random() * 5_200)),
            data: { id, error: false },
          },
          true,
        );
      }
      if (!idle && random() < 0.2) {
        // A sub-agent looks through the tests; its calls are its own conversation's.
        const parent = `call-${n + 1}`;
        push(
          {
            kind: "tool_call",
            at: moment(3),
            text: JSON.stringify({ description: "Find the tests that name the field errors" }),
            data: { tool: "Task", id: parent, starts: "searcher" },
          },
          true,
        );
        const looks = 3 + Math.floor(random() * 6);
        for (let look = 0; look < looks; look += 1) {
          const id = `call-${n + 1}`;
          push(
            {
              kind: "tool_call",
              at: moment(2),
              text: JSON.stringify({ pattern: "fieldError" }),
              data: { tool: "Grep", id, parent },
            },
            false,
          );
          push(
            {
              kind: "tool_result",
              at: moment(1),
              text: answer("src/sign-up/form.test.tsx", 400),
              data: { id, error: false, parent },
            },
            false,
          );
        }
        push(
          {
            kind: "tool_result",
            at: moment(2),
            text: "Three tests name the field errors; two of them read the second step.",
            data: { id: parent, error: false },
          },
          true,
        );
      }
      if (!idle) {
        push(
          {
            kind: "assistant",
            at: moment(5 + Math.floor(random() * 30)),
            text: "Done for now: the form says each error beside its field, and the tests read it so. I said so on the task.",
          },
          true,
        );
      }
      // What the turn cost: each request read the conversation as it then stood, one a tool
      // call and one more, from the cache but for what was new, and all of the first anew after
      // a quiet hour; and it wrote a little at each.
      const context = tokensOf(bytes);
      const read = context * (calls + 1) - Math.round(calls * 1_200);
      const anew = start - quietSince > 3_600_000 ? context : 900 + calls * 350;
      push(
        {
          kind: "status",
          at: moment(1),
          text: "The turn completed.",
          data: {
            turn: "completed",
            read,
            cached: Math.max(0, read - anew - calls * 1_400),
            written: 140 + calls * 310 + (idle ? 0 : 520),
            context,
          },
        },
        false,
      );
      quietSince = clock;
    }
  }
  return events;
}
