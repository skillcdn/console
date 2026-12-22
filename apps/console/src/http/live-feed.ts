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
import { type EventRecord, type EventScope, listEventsAfter } from "../db/queries/events.js";
import type { PersonRecord } from "../db/queries/people.js";
import { readWorkspaceSettings } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { Credential } from "./auth.js";
import { nudgeOf, type Word, wordsOf } from "./changes.js";

// The feed as it happens: every subscriber holds a cursor, the number of the last event it was
// sent, and is woken to ask for what is after it whenever any process changes the board
// (`recordEvent`'s nudge, delivered through the listener), on a timer in case a nudge was
// missed, and for a heartbeat that keeps the connection known to be alive. What it is given ends
// at the feed's settled end (ADR-0125, `listEventsAfter`): an event committed while one numbered
// before it is still under way is sent once that one has ended, so that the cursor never passes
// an event that is still to come.

export type FeedMessage =
  | { readonly kind: "events"; readonly items: readonly EventRecord[] }
  | { readonly kind: "heartbeat" };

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
  /** How many events one wake-up sends at most before the next; the rest follow at once. */
  readonly pageLimit: number;
  /** How long a subscriber waits in silence before a heartbeat. */
  readonly heartbeatMs: number;
  /** How long a subscriber goes without asking, nudge or no nudge. */
  readonly pollMs: number;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

/** One subscriber: a cursor, the scope of the feed it reads, whose stream it is, and the way to wake it. */
export class Subscription implements AsyncIterable<FeedMessage> {
  #cursor: number;
  #wake: (() => void) | undefined;
  #pending = false;
  #ended = false;
  readonly #scope: EventScope;
  readonly #options: LiveFeedOptions;
  readonly #onEnd: () => void;
  readonly #owner: string | undefined;

  constructor(
    after: number,
    scope: EventScope,
    options: LiveFeedOptions,
    onEnd: () => void,
    owner?: string,
  ) {
    this.#cursor = after;
    this.#scope = scope;
    this.#options = options;
    this.#onEnd = onEnd;
    this.#owner = owner;
  }

  /** The number of the last event sent. */
  get cursor(): number {
    return this.#cursor;
  }

  /** The person whose stream this is, for one a person opened; nothing for the console's own waiting. */
  get owner(): string | undefined {
    return this.#owner;
  }

  /** Asks the subscriber to look again. A wake-up that arrives while it looks is not lost. */
  wake(): void {
    this.#pending = true;
    this.#wake?.();
  }

  /** Ends the subscription: the iterator finishes after what it is doing. */
  end(): void {
    if (!this.#ended) {
      this.#ended = true;
      this.#onEnd();
      this.#wake?.();
    }
  }

  async *[Symbol.asyncIterator](): AsyncGenerator<FeedMessage, void, undefined> {
    const { database, pageLimit, heartbeatMs, pollMs } = this.#options;
    let lastAsked = Date.now();
    let lastSent = Date.now();
    this.#pending = true;
    try {
      while (!this.#ended) {
        if (this.#pending) {
          this.#pending = false;
          lastAsked = Date.now();
          let more = true;
          while (more && !this.#ended) {
            const page = await listEventsAfter(database, this.#scope, this.#cursor, pageLimit);
            more = page.more;
            if (page.items.length > 0) {
              this.#cursor = page.items[page.items.length - 1]?.id ?? this.#cursor;
              lastSent = Date.now();
              yield { kind: "events", items: page.items };
            }
          }
          continue;
        }
        const now = Date.now();
        const untilPoll = Math.max(0, lastAsked + pollMs - now);
        const untilHeartbeat = Math.max(0, lastSent + heartbeatMs - now);
        const waited = await this.#waitFor(Math.min(untilPoll, untilHeartbeat));
        if (this.#ended) {
          break;
        }
        if (waited === "timeout") {
          if (Date.now() >= lastAsked + pollMs) {
            this.#pending = true;
          } else {
            lastSent = Date.now();
            yield { kind: "heartbeat" };
          }
        }
      }
    } finally {
      this.end();
    }
  }

  /** Resolves on a wake-up, or after `milliseconds` of none. */
  #waitFor(milliseconds: number): Promise<"woken" | "timeout"> {
    if (this.#pending || this.#ended) {
      return Promise.resolve("woken");
    }
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      this.#wake = () => {
        clearTimeout(timer);
        this.#wake = undefined;
        resolve("woken");
      };
      timer = setTimeout(() => {
        this.#wake = undefined;
        resolve("timeout");
      }, milliseconds);
    });
  }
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
  /** What no event says, by who hears it. */
  words: Word[];
}

/** What a word is, for one told twice to be told once. */
const wordKey = (word: Word): string => JSON.stringify([word.name, word.to]);

/**
 * The subscribers of this process. `nudge` wakes them all; `close` ends them all, which is how
 * shutdown lets the listener go: a stream that never ends would hold the server open.
 */
export class LiveFeed {
  /** Whoever waits for something new of one agent account, woken apart from the board's readers. */
  readonly agents: AgentWakes;
  readonly #options: LiveFeedOptions;
  readonly #subscriptions = new Set<Subscription>();
  /** How many streams each person holds, for the bound on them; a person with none is not here. */
  readonly #streams = new Map<string, number>();
  /** The windows' streams of names, and whoever waits for an answer, by the decision: what the shared look is taken for. */
  readonly #windows = new Set<ChangeStream>();
  readonly #answers = new Map<string, Set<() => void>>();
  /** What was told of late by no event, with when: for a window whose first reads were under way then. */
  #late: { readonly at: number; readonly word: Word }[] = [];
  #nudged: Nudged = { board: false, beat: false, words: [] };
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

  get size(): number {
    return this.#subscriptions.size;
  }

  /** How many streams people hold in this process: the subscriptions with an owner, and the agent accounts' streams. */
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
   * Counts a stream of `owner` that is no subscription of the feed, an agent account's signals
   * or a watch of its transcript, among the streams they hold, and answers the way to let it go:
   * called when the stream ends, and once is enough.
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
      for (const subscription of this.#subscriptions) {
        subscription.wake();
      }
      this.#nudged.board = true;
    } else {
      // No event says it again: kept for a moment, for a window that opens its stream after.
      const at = this.#options.clock.now().getTime();
      this.#late = this.#late.filter((one) => one.at >= at - CHANGES_RECENT_MS);
      this.#late.push(...words.map((word) => ({ at, word })));
      this.#nudged.words.push(...words);
    }
    this.#look();
  }

  /**
   * Nudges may have been missed, while the connection they come over was lost: what no event
   * says is not found again, so the windows are let go, and each comes back and reads it.
   */
  missed(): void {
    for (const stream of [...this.#windows]) {
      stream.end();
    }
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
      const late = this.#late.filter((one) => one.at >= since).map((one) => one.word);
      const heard = await this.#heard([...items.flatMap(wordsOf), ...late], [owner]);
      stream.greet({
        names: far ? [] : [...(heard.get(owner.id) ?? [])],
        ...(far ? { all: true } : {}),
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
      this.#nudged = { board: false, beat: false, words: [] };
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
      this.#nudged = { board: false, beat: false, words: [] };
      this.#told(nudged).then(
        () => {
          this.#looking = false;
          const { board, beat, words } = this.#nudged;
          if (board || beat || words.length > 0) {
            this.#look();
          }
        },
        (error: unknown) => {
          this.#looking = false;
          this.#options.logger.warn({ err: error }, "the changes could not be told");
          // Told with the next look, which the beat takes at the latest.
          this.#nudged.words.push(...nudged.words);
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
    let { words } = nudged;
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
      return { items: [], cursor: after };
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
        hears((member) => member.id === to.person);
      } else if ("login" in to) {
        hears((member) => member.login.toLowerCase() === to.login.toLowerCase());
      } else if ("plugin" in to) {
        hears((member) => readers.get(to.plugin)?.has(member.id) === true);
      } else if ("project" in to) {
        for (const one of seen) {
          if (one.projectId === to.project) {
            heard.get(one.personId)?.add(name ?? `project:${one.key}`);
          }
        }
      } else {
        for (const one of watched) {
          if (one.accountId === to.account) {
            heard.get(one.personId)?.add(`agent:${one.handle}`);
          }
        }
      }
    }
    return heard;
  }

  /**
   * A subscription to one scope of the feed from event number `after` on, counted as a stream
   * of `owner` when a person opened it; ended at once when the feed is closed.
   */
  subscribe(after: number, scope: EventScope, owner?: string): Subscription {
    const subscription = new Subscription(
      after,
      scope,
      this.#options,
      () => {
        if (this.#subscriptions.delete(subscription) && owner !== undefined) {
          this.#release(owner);
        }
      },
      owner,
    );
    if (this.#closed) {
      subscription.end();
    } else {
      this.#subscriptions.add(subscription);
      if (owner !== undefined) {
        this.#streams.set(owner, (this.#streams.get(owner) ?? 0) + 1);
      }
    }
    return subscription;
  }

  /** Ends every subscription and refuses new ones. */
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
    for (const subscription of [...this.#subscriptions]) {
      subscription.end();
    }
  }

  /** For tests: a moment of no subscriber busy, so that a close can be waited for. */
  async idle(): Promise<void> {
    while (this.#subscriptions.size > 0 || this.#windows.size > 0) {
      await sleep(10);
    }
  }
}
