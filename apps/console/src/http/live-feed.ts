import type { RestChanges } from "@skillcdn/console/api";
import { administers, peopleNarrowedFor } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import {
  accountsWatchedBy,
  type ChangeRecord,
  listChangesAfter,
  listChangesSince,
  projectsSeenBy,
} from "../db/queries/changes.js";
import { settledEnd } from "../db/queries/event-order.js";
import type { PersonRecord } from "../db/queries/people.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { Credential } from "./auth.js";
import { nudgeOf, type Word, wordsOf } from "./changes.js";

// What changed, as it changes, to whoever listens in this process: the windows, each told the
// names of what its person may see (ADR-0316), and whoever waits for a decision's answer. Any
// process that changes the board nudges them all (`recordEvent`, delivered through the listener),
// and one look at the feed is taken for everybody, a moment later, and with every beat in case a
// nudge was missed. It ends at the feed's settled end (ADR-0125): an event committed while one
// numbered before it is still under way is told once that one has ended.

export interface LiveFeedOptions {
  readonly database: Database;
  readonly workspace: () => Promise<{ readonly id: string }>;
  /** Whose each of some credentials is at this moment: what every stream of names is held to, whenever it is told something. */
  readonly standing: (held: readonly Credential[]) => Promise<ReadonlyMap<string, PersonRecord>>;
  /** Which of some members read a plugin's own events. */
  readonly readersOf: (
    plugin: string,
    members: readonly PersonRecord[],
  ) => Promise<ReadonlySet<string>>;
  readonly clock: Clock;
  readonly logger: Logger;
  /**
   * How long nudges are gathered before the board is looked at once for all of them, so that
   * what comes together, an import of five hundred tasks, is told in a few messages.
   */
  readonly gatherMs: number;
  /** How long after a look the next is taken at the soonest, however many nudges come. */
  readonly restMs: number;
  /** How long a stream goes in silence before it says that it is there. */
  readonly heartbeatMs: number;
  /** How long whoever waits for something new of an agent account goes without looking, nudge or no nudge. */
  readonly pollMs: number;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/**
 * Whoever waits in this process for something new of one agent account (ADR-0085, ADR-0086): its
 * runner's stream of signals, a watcher of its transcript. Woken on a channel of the account's
 * own, not on the board's, which would wake every reader of every feed for what one account is
 * told or does.
 */
export class AgentWakes {
  /** How long a wait goes in silence before whoever waits says it is alive and looks again, nudge or no nudge. */
  readonly quietMs: number;
  readonly #waiting = new Map<string, Set<() => void>>();
  #closed = false;
  #nudges = 0;

  constructor(quietMs: number) {
    this.quietMs = quietMs;
  }

  /**
   * The nudges so far, to take before a look and hand to the wait after it: a nudge that came
   * while looking, for something the look did not see yet, is then not slept through.
   */
  get mark(): number {
    return this.#nudges;
  }

  /** Wakes whoever waits on the account; on every account where none is named, after a nudge may have been missed. */
  nudge(accountId?: string): void {
    this.#nudges += 1;
    const sets =
      accountId === undefined ? [...this.#waiting.values()] : [this.#waiting.get(accountId)];
    for (const set of sets) {
      for (const wake of [...(set ?? [])]) {
        wake();
      }
    }
  }

  /**
   * Resolves when the account is nudged, at once when anything was nudged since `mark` was
   * taken, after the quiet time of nothing, or when the process is closing.
   */
  wait(accountId: string, mark: number): Promise<"woken" | "timeout" | "closed"> {
    if (this.#closed) {
      return Promise.resolve("closed");
    }
    if (mark !== this.#nudges) {
      return Promise.resolve("woken");
    }
    return new Promise((resolve) => {
      const set = this.#waiting.get(accountId) ?? new Set<() => void>();
      this.#waiting.set(accountId, set);
      const done = (how: "woken" | "timeout" | "closed") => {
        clearTimeout(timer);
        set.delete(wake);
        if (set.size === 0) {
          this.#waiting.delete(accountId);
        }
        resolve(how);
      };
      const wake = () => done(this.#closed ? "closed" : "woken");
      const timer = setTimeout(() => done("timeout"), this.quietMs);
      set.add(wake);
    });
  }

  /** Whether the process is closing: a stream that never ends would hold the server open. */
  get closed(): boolean {
    return this.#closed;
  }

  close(): void {
    this.#closed = true;
    this.nudge();
  }
}

/** How many events one read of the shared look takes at most; the rest follow at once. */
const CHANGES_PAGE = 1_000;
/** How far back a window that opens its stream is told of, on top of how long it was away: what it read as its page opened may be as old. */
const CHANGES_RECENT_MS = 30_000;
/** How many of the feed's last numbers a window that was away is told of by name; one away for more reads everything again. */
const CHANGES_WITHIN = 1_000;
/**
 * How many different things told by no event are held at once, for the next look and for a window
 * that opens. More than one change of the console's own tells, a notice for five thousand people;
 * past it the windows read everything again. A notification is nothing only the console sends: any
 * role of its database may, a plugin's among them, as many as it likes.
 */
export const WORDS_HELD_AT_MOST = 10_000;

/** A message of a stream of names, as it is written. */
export interface ChangeMessage {
  readonly event: "hello" | "changed" | "beat" | "end";
  readonly data: RestChanges;
}

/**
 * One window's stream of names (ADR-0316). It holds what its window was told and was not sent
 * yet, by name, so that a window that reads slowly is owed each name once however often it was
 * told; nothing is sent before the greeting, which says what changed until then.
 */
export class ChangeStream {
  /** What let the window in, looked at again before it is told anything. */
  readonly held: Credential;
  /** Whose window it is. */
  readonly personId: string;
  readonly #names = new Set<string>();
  readonly #onEnd: () => void;
  #greeting: RestChanges | undefined;
  #greeted = false;
  #beat = false;
  #ended: "closed" | "over" | undefined;
  #wake: (() => void) | undefined;

  constructor(held: Credential, personId: string, onEnd: () => void) {
    this.held = held;
    this.personId = personId;
    this.#onEnd = onEnd;
  }

  greet(greeting: RestChanges): void {
    this.#greeting = greeting;
    this.#wake?.();
  }

  tell(names: Iterable<string>): void {
    for (const name of names) {
      this.#names.add(name);
    }
    this.#wake?.();
  }

  beat(): void {
    this.#beat = true;
    this.#wake?.();
  }

  /** Ends it: `over` where whoever listened is let in no more, which its window is told so that it does not come back by itself. */
  end(how: "closed" | "over" = "closed"): void {
    if (this.#ended === undefined) {
      this.#ended = how;
      this.#onEnd();
      this.#wake?.();
    }
  }

  async *messages(): AsyncGenerator<ChangeMessage, void, undefined> {
    try {
      for (;;) {
        if (this.#ended !== undefined) {
          if (this.#ended === "over") {
            yield { event: "end", data: { names: [] } };
          }
          return;
        }
        const greeting = this.#greeting;
        if (greeting !== undefined) {
          this.#greeting = undefined;
          this.#greeted = true;
          yield { event: "hello", data: { ...greeting, names: this.#taken(greeting.names) } };
        } else if (this.#greeted && this.#names.size > 0) {
          yield { event: "changed", data: { names: this.#taken() } };
        } else if (this.#greeted && this.#beat) {
          this.#beat = false;
          yield { event: "beat", data: { names: [] } };
        } else {
          await new Promise<void>((resolve) => {
            this.#wake = resolve;
          });
          this.#wake = undefined;
        }
      }
    } finally {
      this.end();
    }
  }

  /** What it was told so far, with some more, which is sent and owed no longer. */
  #taken(more: readonly string[] = []): string[] {
    const names = [...new Set([...more, ...this.#names])].sort();
    this.#names.clear();
    return names;
  }
}

/** What the process was nudged about and has not looked at yet. */
interface Nudged {
  /** The board changed, in some project or in the workspace. */
  board: boolean;
  /** Every stream is owed its beat. */
  beat: boolean;
  /** What no event says, by who hears it: each once, by what it says ({@link wordKey}). */
  words: Map<string, Word>;
}

/** What a word is, for one told twice to be told once. */
const wordKey = (word: Word): string => JSON.stringify([word.name, word.to]);

/**
 * Whoever listens in this process. `nudge` has them told what changed; `close` ends them all,
 * which is how shutdown lets the listener go: a stream that never ends would hold the server open.
 */
export class LiveFeed {
  /** Whoever waits for something new of one agent account, woken apart from the windows. */
  readonly agents: AgentWakes;
  readonly #options: LiveFeedOptions;
  /** How many streams each person holds, for the bound on them; a person with none is not here. */
  readonly #streams = new Map<string, number>();
  /** The windows' streams of names, and whoever waits for an answer, by the decision: what the shared look is taken for. */
  readonly #windows = new Set<ChangeStream>();
  readonly #answers = new Map<string, Set<() => void>>();
  /** What was told of late by no event, with when, the oldest first and each once: for a window whose first reads were under way then. */
  readonly #late = new Map<string, { readonly at: number; readonly word: Word }>();
  /** When there were last too many of those to hold, and all were forgotten. */
  #lateLost = Number.NEGATIVE_INFINITY;
  #nudged: Nudged = { board: false, beat: false, words: new Map() };
  /** The number of the last event looked at; none while nobody listens. */
  #cursor: number | undefined;
  #looking = false;
  #lookedAt = Number.NEGATIVE_INFINITY;
  #next: ReturnType<typeof setTimeout> | undefined;
  #beats: ReturnType<typeof setInterval> | undefined;
  #closed = false;

  constructor(options: LiveFeedOptions) {
    this.#options = options;
    // One time for both: when a waiter says it is alive, and when it looks without a nudge.
    this.agents = new AgentWakes(Math.min(options.heartbeatMs, options.pollMs));
  }

  /** How many streams people hold in this process: their windows', an agent account's signals and the watches of its transcript. */
  get streams(): number {
    let total = 0;
    for (const held of this.#streams.values()) {
      total += held;
    }
    return total;
  }

  /** How many streams one person holds in this process. */
  streamsOf(owner: string): number {
    return this.#streams.get(owner) ?? 0;
  }

  /**
   * Counts a stream of `owner` among those they hold, and answers the way to let it go: called
   * when the stream ends, and once is enough.
   */
  hold(owner: string): () => void {
    this.#streams.set(owner, (this.#streams.get(owner) ?? 0) + 1);
    let held = true;
    return () => {
      if (held) {
        held = false;
        this.#release(owner);
      }
    };
  }

  /** One stream fewer of `owner`. */
  #release(owner: string): void {
    const held = (this.#streams.get(owner) ?? 1) - 1;
    if (held > 0) {
      this.#streams.set(owner, held);
    } else {
      this.#streams.delete(owner);
    }
  }

  /**
   * Something changed, as a notification of the database says: the board, for one that says
   * nothing; something of one member's own, of an agent account's or a plugin's, for one that
   * names them.
   */
  nudge(payload = ""): void {
    const words = nudgeOf(payload);
    if (words.length === 0) {
      this.#nudged.board = true;
    } else {
      for (const word of words) {
        this.#keep(word);
      }
    }
    this.#look();
  }

  /** Holds what no event says again: for the next look, and for a moment for a window that opens its stream after. */
  #keep(word: Word): void {
    const at = this.#options.clock.now().getTime();
    const key = wordKey(word);
    this.#late.delete(key);
    this.#late.set(key, { at, word });
    for (const [oldest, told] of this.#late) {
      if (told.at >= at - CHANGES_RECENT_MS) {
        break;
      }
      this.#late.delete(oldest);
    }
    if (this.#late.size > WORDS_HELD_AT_MOST) {
      this.#late.clear();
      this.#lateLost = at;
    }
    const { words } = this.#nudged;
    words.set(key, word);
    if (words.size > WORDS_HELD_AT_MOST) {
      words.clear();
      this.#letGo();
    }
  }

  /** Has every window come back and read everything: what it was to be told by name is not known. */
  #letGo(): void {
    for (const stream of [...this.#windows]) {
      stream.end();
    }
  }

  /**
   * Nudges may have been missed, while the connection they come over was lost: what no event
   * says is not found again, so the windows are let go, and each comes back and reads it.
   */
  missed(): void {
    this.#letGo();
    this.nudge();
  }

  /**
   * Opens the stream of names of one window, whose person `owner` is, let in by `held`, and
   * greets it with what changed since it last heard of anything, `awayMs` ago, and a little
   * before. Nothing where this process cannot say yet where the feed stands (ADR-0125).
   */
  async openWindow(
    owner: PersonRecord,
    held: Credential,
    awayMs: number,
  ): Promise<ChangeStream | undefined> {
    const { database, workspace, clock } = this.#options;
    const release = this.hold(owner.id);
    // Among the windows before the board is looked at: what is told meanwhile waits for the greeting.
    const stream = new ChangeStream(held, owner.id, () => {
      this.#windows.delete(stream);
      release();
      this.#rest();
    });
    if (this.#closed) {
      stream.end();
      return stream;
    }
    this.#windows.add(stream);
    this.#keepBeat();
    try {
      const { id } = await workspace();
      const [through, settings] = await Promise.all([
        settledEnd(database, "console"),
        readWorkspaceSettings(database, id),
      ]);
      if (through === undefined) {
        stream.end();
        return undefined;
      }
      const since = clock.now().getTime() - awayMs - CHANGES_RECENT_MS;
      const { items, far } = await listChangesSince(
        database,
        id,
        new Date(since),
        through,
        CHANGES_WITHIN,
      );
      const late = [...this.#late.values()].filter((one) => one.at >= since).map((one) => one.word);
      const all = far || this.#lateLost >= since;
      const heard = await this.#heard([...items.flatMap(wordsOf), ...late], [owner]);
      stream.greet({
        names: all ? [] : [...(heard.get(owner.id) ?? [])],
        ...(all ? { all: true } : {}),
        // Who sees a part of the people is told of none of them, by a word that would say that
        // something happened to another: their lists are read now and then.
        untold: peopleNarrowedFor(owner, settings) ? ["people", "teams", "agents"] : [],
      });
      return stream;
    } catch (error) {
      stream.end();
      throw error;
    }
  }

  /** Resolves once the decision was answered, after `waitMs` of none, or when the process is closing. */
  async answered(decisionId: string, waitMs: number, waits: () => Promise<boolean>): Promise<void> {
    const waiting = this.#answers.get(decisionId) ?? new Set<() => void>();
    this.#answers.set(decisionId, waiting);
    let done: () => void = () => {};
    const told = new Promise<void>((resolve) => {
      done = resolve;
    });
    waiting.add(done);
    this.#keepBeat();
    const timer = setTimeout(done, waitMs);
    try {
      // Asked once whoever waits is among those told, so that an answer given meanwhile is heard.
      if (!this.#closed && (await waits())) {
        await told;
      }
    } finally {
      clearTimeout(timer);
      waiting.delete(done);
      if (waiting.size === 0) {
        this.#answers.delete(decisionId);
      }
      this.#rest();
    }
  }

  get #listened(): boolean {
    return !this.#closed && (this.#windows.size > 0 || this.#answers.size > 0);
  }

  /** Has every window sent its beat, and the board looked at with it in case a nudge was missed, for as long as anybody listens. */
  #keepBeat(): void {
    this.#beats ??= setInterval(() => {
      this.#nudged.board = true;
      this.#nudged.beat = true;
      this.#look();
    }, this.#options.heartbeatMs);
  }

  /** Nobody listens any more: nothing is looked at, and where the feed stood is forgotten. */
  #rest(): void {
    if (!this.#listened) {
      clearInterval(this.#beats);
      this.#beats = undefined;
      clearTimeout(this.#next);
      this.#next = undefined;
      this.#cursor = undefined;
      this.#nudged = { board: false, beat: false, words: new Map() };
    }
  }

  /** Looks once for every nudge that comes together, a moment from now. */
  #look(): void {
    if (!this.#listened) {
      this.#rest();
      return;
    }
    if (this.#looking || this.#next !== undefined) {
      return;
    }
    const { gatherMs, restMs } = this.#options;
    const wait = Math.max(gatherMs, this.#lookedAt + restMs - performance.now());
    this.#next = setTimeout(() => {
      this.#next = undefined;
      this.#looking = true;
      this.#lookedAt = performance.now();
      const nudged = this.#nudged;
      this.#nudged = { board: false, beat: false, words: new Map() };
      this.#told(nudged).then(
        () => {
          this.#looking = false;
          const { board, beat, words } = this.#nudged;
          if (board || beat || words.size > 0) {
            this.#look();
          }
        },
        (error: unknown) => {
          this.#looking = false;
          this.#options.logger.warn({ err: error }, "the changes could not be told");
          // Told with the next look, which the beat takes at the latest.
          this.#nudged.words = new Map([...nudged.words, ...this.#nudged.words]);
          this.#nudged.board = true;
        },
      );
    }, wait);
  }

  /**
   * One look, for every window of the process: what the board's feed says changed since the
   * last, within its settled end (ADR-0125), and what was told by no event; then who may hear of
   * it now, asked once for all of them; then each window is told the names that are its
   * person's to hear, and nothing at all where there is none.
   */
  async #told(nudged: Nudged): Promise<void> {
    const { workspace, standing } = this.#options;
    let words = [...nudged.words.values()];
    let cursor = this.#cursor;
    if (nudged.board) {
      const changes = await this.#changesAfter((await workspace()).id, cursor);
      cursor = changes.cursor;
      for (const change of changes.items) {
        if (change.kind === "decision.answered" && change.decisionId !== undefined) {
          for (const done of [...(this.#answers.get(change.decisionId) ?? [])]) {
            done();
          }
        }
      }
      words = [...words, ...changes.items.flatMap(wordsOf)];
    }
    // Those there are once the board was read: one that opens its stream later is greeted with
    // what is found here.
    const windows = [...this.#windows];
    if (windows.length > 0 && (words.length > 0 || nudged.beat)) {
      const owners = await standing(windows.map((window) => window.held));
      const members = new Map([...owners.values()].map((member) => [member.id, member]));
      const heard = await this.#heard(words, [...members.values()]);
      for (const window of windows) {
        const owner = owners.get(window.held.id);
        if (owner === undefined) {
          window.end("over");
          continue;
        }
        const names = heard.get(owner.id);
        if (names !== undefined && names.size > 0) {
          window.tell(names);
        }
        if (nudged.beat) {
          window.beat();
        }
      }
    }
    if (this.#listened) {
      this.#cursor = cursor;
    }
  }

  /** What the feed says changed after the last look, and where it ends; where there was none yet, what is recent. */
  async #changesAfter(
    workspaceId: string,
    after: number | undefined,
  ): Promise<{ readonly items: readonly ChangeRecord[]; readonly cursor: number | undefined }> {
    const { database, clock } = this.#options;
    const through = await settledEnd(database, "console");
    if (through === undefined || (after !== undefined && through <= after)) {
      // An end below what was looked at is of a database put back from a copy: gone on from there.
      return { items: [], cursor: through ?? after };
    }
    if (after === undefined) {
      const since = new Date(clock.now().getTime() - CHANGES_RECENT_MS);
      const recent = await listChangesSince(database, workspaceId, since, through, CHANGES_WITHIN);
      return { items: recent.items, cursor: through };
    }
    const items: ChangeRecord[] = [];
    let last = after;
    for (;;) {
      const page = await listChangesAfter(database, workspaceId, last, through, CHANGES_PAGE);
      items.push(...page.items);
      last = page.items.at(-1)?.id ?? through;
      if (!page.more) {
        return { items, cursor: through };
      }
    }
  }

  /** The names each of some members hears of some words, by their id: asked of the policy as it stands now, once for all of them. */
  async #heard(
    words: readonly Word[],
    members: readonly PersonRecord[],
  ): Promise<ReadonlyMap<string, ReadonlySet<string>>> {
    const heard = new Map(members.map((member) => [member.id, new Set<string>()]));
    const [first] = members;
    if (words.length === 0 || first === undefined) {
      return heard;
    }
    const { database, readersOf } = this.#options;
    const told = [...new Map(words.map((word) => [wordKey(word), word])).values()];
    const ids = [...heard.keys()];
    const named = (what: "project" | "account" | "plugin"): string[] => [
      ...new Set(
        told.flatMap(({ to }) =>
          typeof to === "object" && what in to ? [(to as Record<string, string>)[what] ?? ""] : [],
        ),
      ),
    ];
    const [seen, watched, settings, readers] = await Promise.all([
      projectsSeenBy(database, ids, named("project")),
      accountsWatchedBy(database, ids, named("account")),
      told.some((word) => word.to === "whole")
        ? readWorkspaceSettings(database, first.workspaceId)
        : undefined,
      Promise.all(
        named("plugin").map(async (key) => [key, await readersOf(key, members)] as const),
      ).then((found) => new Map(found)),
    ]);
    const seenIn = Map.groupBy(seen, (one) => one.projectId);
    const watchedOf = Map.groupBy(watched, (one) => one.accountId);
    for (const { name, to } of told) {
      const hears = (is: (member: PersonRecord) => boolean): void => {
        for (const member of members) {
          if (name !== undefined && is(member)) {
            heard.get(member.id)?.add(name);
          }
        }
      };
      if (to === "everyone") {
        hears(() => true);
      } else if (to === "administrators") {
        hears(administers);
      } else if (to === "whole") {
        hears((member) => settings !== undefined && !peopleNarrowedFor(member, settings));
      } else if ("person" in to) {
        if (name !== undefined) {
          heard.get(to.person)?.add(name);
        }
      } else if ("login" in to) {
        hears((member) => member.login.toLowerCase() === to.login.toLowerCase());
      } else if ("plugin" in to) {
        hears((member) => readers.get(to.plugin)?.has(member.id) === true);
      } else if ("project" in to) {
        for (const one of seenIn.get(to.project) ?? []) {
          heard.get(one.personId)?.add(name ?? `project:${one.key}`);
        }
      } else {
        for (const one of watchedOf.get(to.account) ?? []) {
          heard.get(one.personId)?.add(`agent:${one.handle}`);
        }
      }
    }
    return heard;
  }

  /** Ends every stream and every wait, and lets nobody listen from then on. */
  close(): void {
    this.#closed = true;
    this.agents.close();
    for (const stream of [...this.#windows]) {
      stream.end();
    }
    for (const waiting of this.#answers.values()) {
      for (const done of [...waiting]) {
        done();
      }
    }
    this.#rest();
  }

  /** For tests: a moment of nobody listening, so that a close can be waited for. */
  async idle(): Promise<void> {
    while (this.#windows.size > 0) {
      await sleep(10);
    }
  }
}
