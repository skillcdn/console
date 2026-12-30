// Work that was cut (ADR-0321, docs/specs/runner/a-sessions-life.md): an agent was at work when
// its machine, its runner or its product went away. What is kept of it on disk, how often it is
// gone on with, and the words of it: to the agent, and on a session's record. The runner does
// the rest.

import { lineToRun } from "../cli/to-run.js";
import { type Listed, signalsNamed } from "./ranges.js";

/**
 * What the agent is at work with, in the runner's state file from before a turn is begun until
 * nothing is at work any more. A power cut writes nothing, so that it stands there when a runner
 * starts is all the proof there is that the agent was cut.
 */
export interface AtWork {
  /** Since when the agent is at work without a pause. */
  readonly since: number;
  /** When the runner last wrote that it is: with the heartbeats and at each tool call, so that a cut is dated within one. */
  readonly seen: number;
  /** The session it is at work in. */
  readonly session: string;
  /** Whether a turn is under way; where none is, sub-agents are at work in the background. */
  readonly turn: boolean;
  /** Whether it is where the product works, on a machine the runner cannot reach (ADR-0381): it may go on there whatever ends here. */
  readonly away?: true | undefined;
  /** The numbers of the signals the turn was begun with, or was handed since: written as ranges. */
  readonly signals: Listed;
  /** Those the product put in fewer words since: the conversation holds a summary of them at best, and they are handed over again. */
  readonly summed?: Listed | undefined;
  /** The last tool call of the agent's own in the turn, on one line, bounded and its secrets out. */
  readonly call?: string | undefined;
  /** How the runner ended that ended with the agent at work: left out by one that had no time to say. */
  readonly ended?: "stopped" | "updated" | "changed" | undefined;
}

/**
 * What cut it, as far as it is known: the runner ended, by a word from outside, for an update or
 * for its `runner.json`; the product's process ended, `detail` saying how; the `machine` started
 * again, where nothing else is known; or it was `lost`, with nothing that says why. `booted` is
 * when the machine started again since, whatever cut it.
 */
export const CUT_BY = ["machine", "stopped", "updated", "changed", "lost", "product"] as const;
export type CutBy = (typeof CUT_BY)[number];

/** Work that was cut and that the agent is not done with since. */
export interface Cut {
  /** Since when the agent had been at work, and when it was cut, or when the runner last knew it to be at work. */
  readonly since: number;
  readonly at: number;
  readonly by: CutBy;
  readonly booted?: number | undefined;
  readonly detail?: string | undefined;
  /** As `AtWork` has them; the signals of the cuts before it in a row among them. */
  readonly turn: boolean;
  readonly away?: true | undefined;
  readonly signals: Listed;
  readonly summed?: Listed | undefined;
  readonly call?: string | undefined;
  /** How many times in a row the agent was cut: counted anew once nothing is at work any more. */
  readonly times: number;
  /** Before when the runner does not bring the agent back by itself: from the second in a row on. */
  readonly until?: number | undefined;
  /** The session that was cut, until its record says so. */
  readonly session?: string | undefined;
}

/** The mark and the cut without their signals, which the record of what the agent was told says (`told.ts`). */
export type WorkFacts = Omit<AtWork, "signals" | "summed">;
export type CutFacts = Omit<Cut, "signals" | "summed">;

/** A cut as it is found: the mark that stood when it came, and what cut the agent, when. */
export interface FoundCut extends Pick<Cut, "at" | "by" | "booted" | "detail"> {
  readonly mark: WorkFacts;
}

/**
 * How many times in a row the runner goes on with cut work by itself: at once, and after the
 * first and the second cool-down. What brings the machine or the product down each time would
 * bring it down for ever.
 */
export const MAX_GOES_ON = 3;

type Moment = (iso: string) => string;

function ordinal(count: number): string {
  const ends =
    count % 100 >= 11 && count % 100 <= 13 ? undefined : ["st", "nd", "rd"][(count % 10) - 1];
  return `${count}${ends ?? "th"}`;
}

/**
 * What cut it, as a clause: what ended the product or the runner, and that the machine started
 * again where it did since. `away` says that the agent's product works on another machine
 * (ADR-0381): the machine named is then the runner's, and what ended is the process that spoke
 * to the product.
 */
function causeOf(cut: Pick<Cut, "by" | "booted" | "detail">, moment: Moment, away = false): string {
  const again = `the ${away ? "runner's machine" : "machine"} started again${cut.booted === undefined ? "" : ` at ${moment(new Date(cut.booted).toISOString())}`}`;
  if (cut.by === "machine") {
    return again;
  }
  const why = {
    stopped: "the runner was ended from outside",
    updated: "the runner ended for an update of its command",
    changed: "the runner ended for a change of its runner.json or of the account's settings",
    product: `${away ? "the process that spoke to your product" : "the product's process"} ended ${cut.detail ?? "by itself"}`,
    lost: "the runner ended, and nothing says why",
  }[cut.by];
  return cut.booted === undefined ? why : `${why}, and ${again}`;
}

/**
 * What is gone with it: everything where the machine started again. Where the runner or the
 * product ended alone its sub-agents are, which are at work inside it, and of a command nothing
 * is known: a shell whose product is gone goes on under the system's first process, and a
 * service that ends its runner ends what the runner started on one system and not on another.
 * An agent told that a build is gone would run it a second time beside the first. The runner
 * ends none of them either: what was left may be a server that is meant to stay. An agent that
 * works on another machine since (`moved`) finds none of it.
 */
const goneOf = (cut: Pick<Cut, "by" | "booted">, moved: boolean): string =>
  cut.by === "machine" || cut.booted !== undefined
    ? "Every command and every sub-agent you had running is gone."
    : `Every sub-agent you had running is gone. A command you had running may still run${moved ? " there, out of your reach." : ", or may have ended: look for it before you run it again."}`;

/** When it was cut: to the moment where the runner saw it, and about when where it was gone by then. */
const whenOf = (cut: Pick<Cut, "by" | "at">, moment: Moment): string =>
  `${cut.by === "machine" || cut.by === "lost" ? "about" : "at"} ${moment(new Date(cut.at).toISOString())}`;

/**
 * What the agent is told where the runner goes on with work that was cut, ahead of what reached
 * it meanwhile and without a header: when it was cut and why, what is gone, what to look at
 * before it goes on, and what it had been handed. The last tool call is named as something to
 * read, behind `>`: a turn that ends its own runner or its own machine is cut by what it ran.
 */
export function cutWords(
  cut: CutFacts,
  options: {
    readonly moment: Moment;
    /** How many signals follow in the message. */
    readonly follow: number;
    /** The numbers of those the turn had been handed that are named and do not follow. */
    readonly named: readonly number[];
    /** Whether what the turn had been handed is among what follows. */
    readonly again: boolean;
    /** Whether the conversation goes on: one that does not holds nothing of what the agent was at. */
    readonly resumed: boolean;
    /**
     * Whether the agent works on a machine the runner cannot reach from here on (ADR-0381), which
     * may be a new one at any turn. Where the turn ran is the cut's own to say (`cut.away`), since
     * an account moves (ADR-0392): what was cut of one there is the runner's sight of it and not
     * the turn, which may have gone on to its end, and nothing the agent ran is what cut it.
     */
    readonly away?: boolean | undefined;
  },
): string {
  const { moment, named } = options;
  const away = options.away === true;
  const ranAway = cut.away === true;
  const moved = ranAway !== away;
  const since = `You had been at work since ${moment(new Date(cut.since).toISOString())}.`;
  const lines = [
    ranAway
      ? `Your runner lost sight of your turn ${whenOf(cut, moment)}: ${causeOf(cut, moment, true)}. ${since} The turn itself runs where your product ${moved ? "worked then" : "works"}: it may have gone on there to its end, and what you said or did after that moment is not on your record. The runner brings you back.`
      : `${cut.turn ? "Your turn was cut" : "Your turn was over, and the sub-agents at work in your background were cut"} ${whenOf(cut, moment)}: ${causeOf(cut, moment)}. ${since} ${goneOf(cut, moved)} The runner brings you back.`,
  ];
  if (cut.times > 1) {
    lines.push(
      `It is the ${ordinal(cut.times)} cut in a row${cut.times > MAX_GOES_ON ? ", after which the runner waits for a message" : ""}: where what you do may be why, do it another way.`,
    );
  }
  if (moved) {
    lines.push(
      "You work on another machine since: of what you did on the one before, only what was pushed is here.",
    );
  } else if (away) {
    lines.push(
      "The machine you work on may be a new one since: count on nothing there but what was pushed to your desk's repository.",
    );
  }
  if (!ranAway) {
    lines.push(
      `The last ${cut.call === undefined ? "command run" : "thing you ran"} may be what cut it: look whether it has done its work before you run it again.`,
    );
    if (cut.call !== undefined) {
      lines.push(`> ${cut.call}`);
    }
  }
  lines.push(
    "Look first at what may be half done, a commit, a push, a file, a message you sent, and then go on with what you were doing. Where it was done, nothing is asked of you.",
  );
  if (!options.resumed) {
    lines.push(
      `This conversation holds nothing of the one before: what you were doing is in your desk, from its AGENTS.md on, and on the board (${lineToRun("console work")}).`,
    );
  }
  if (named.length > 0) {
    lines.push(
      `What the turn had been handed stands above in this conversation and is not said again: ${signalsNamed(named)} (${lineToRun("console agent signals me --json")} reads them).`,
    );
  }
  lines.push(
    options.follow === 0
      ? "Nothing reached you meanwhile."
      : options.again
        ? `${named.length > 0 ? "The rest of what" : "What"} the turn had been handed and what reached you meanwhile follow, in the order they came.${away ? " Where this conversation holds one of them above already, it reached you before the cut, and is not asked of you twice." : ""}`
        : "What reached you meanwhile follows, in the order it came.",
  );
  return lines.join("\n");
}

/**
 * What the record of the session that was cut says of it: when and why, and, from the second in a
 * row on, what the runner does. That the agent is back is on the record of the session after.
 */
export function cutLine(
  cut: Pick<Cut, "at" | "by" | "booted" | "detail" | "times" | "until">,
  moment: Moment,
): string {
  const row = `It is the ${ordinal(cut.times)} cut in a row: the runner`;
  const next =
    cut.times > MAX_GOES_ON
      ? ` ${row} no longer brings the agent back by itself.`
      : cut.until === undefined
        ? ""
        : ` ${row} waits until ${moment(new Date(cut.until).toISOString())} before it brings the agent back.`;
  return `The agent was cut at work, ${whenOf(cut, moment)}: ${causeOf(cut, moment)}.${next}`;
}

/**
 * What a line of a cut carries beside its words, the moments as they are kept: how many times in a
 * row where the runner does something of it, waits for a while, whose end is said with it, or no
 * longer goes on by itself.
 */
export const cutFacts = (
  cut: Pick<Cut, "at" | "booted" | "detail"> & Partial<Pick<Cut, "times" | "until">>,
): Record<string, string | number> => {
  const over = (cut.times ?? 1) > MAX_GOES_ON;
  return {
    at: new Date(cut.at).toISOString(),
    ...(cut.booted === undefined ? {} : { booted: new Date(cut.booted).toISOString() }),
    ...(cut.detail === undefined ? {} : { exit: cut.detail.replace(/^(?:with|on) /, "") }),
    ...(cut.times === undefined || cut.times === 1 || (cut.until === undefined && !over)
      ? {}
      : { times: cut.times }),
    // Past the last time the runner goes on by itself it waits for nothing.
    ...(cut.until === undefined || over ? {} : { until: new Date(cut.until).toISOString() }),
  };
};

/** What the record of the session after it says: that the runner began it, for what was cut when and why. */
export const cutBackLine = (cut: CutFacts, moment: Moment): string =>
  `The runner brought the agent back, which was cut at work ${whenOf(cut, moment)}: ${causeOf(cut, moment)}.`;
