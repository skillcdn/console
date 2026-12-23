import { STREAM_RETRY_MOST_MS, STREAM_RETRY_MS, type StreamSource } from "./agent-stream.js";
import { type RestChanges, restChangesSchema, SECONDS_AWAY_AT_MOST } from "./api.js";
import { documentView, type PageView } from "./page-view.js";

// The one stream a window holds (ADR-0316): the console says the names of what changed, and
// the keeper (`kept.ts`) reads what the pages show of them. It is held while the window is
// looked at and let go of a while after it is not, so that a browser with forty windows of the
// console holds one stream and not forty. Whatever ends it, it is opened again here and never by
// the browser: with a wait that grows and differs from window to window, so that a console that
// restarts is not asked by all of them at one moment, and with how long the window heard
// nothing, so that the console says first what changed meanwhile. No React here, and no clock: a
// test brings a stream, a view and a clock of its own.

/** How long after a window went out of view its stream is let go of: whoever looks something up in another window comes back to one that never stopped hearing. */
export const CHANGES_HIDDEN_MS = 30_000;
/**
 * How long a stream may say nothing before it is taken for dead: the console says that it is
 * there every 25 seconds, so two of its beats were lost, or a proxy on the way keeps them.
 */
export const CHANGES_SILENT_MS = 60_000;

/** What a member hears of no event: read again after every gap, since nothing can say that it changed in it. */
const UNNUMBERED = ["me", "tokens", "agent:", "plugin:"] as const;

export interface FollowChangesOptions {
  /** Where the stream is, for a window that heard nothing for so many seconds; for one that begins to listen, with none. */
  readonly url: (away: number | undefined) => string;
  /** The names of what changed, or, with `all`, more than was named. */
  readonly onNames: (names: readonly string[], all: boolean) => void;
  /** Whether the window hears the names, said each time that changes, and which of them it is never told. */
  readonly onLive: (live: boolean, untold: readonly string[]) => void;
  /** The console's version, said with each greeting: another than before where the console was updated meanwhile. */
  readonly onVersion?: ((version: string) => void) | undefined;
  /** What opens a stream: the browser's `EventSource` where left out, and no stream where there is none. */
  readonly EventSource?: (new (url: string) => StreamSource) | undefined;
  readonly view?: PageView | undefined;
  /** Runs something later and answers the way to call it off; `setTimeout`, where left out. */
  readonly later?: ((run: () => void, ms: number) => () => void) | undefined;
  /** The moment it is, in milliseconds; the clock's, where left out. */
  readonly now?: (() => number) | undefined;
  /** A number from 0 to 1, for the waits of two windows to differ; `Math.random`, where left out. */
  readonly random?: (() => number) | undefined;
}

const soon = (run: () => void, ms: number): (() => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

/** Follows the names of what changes until the function it answers is called. */
export function followChanges(options: FollowChangesOptions): () => void {
  const Source =
    options.EventSource ??
    (typeof EventSource === "undefined"
      ? undefined
      : (EventSource as unknown as new (
          url: string,
        ) => StreamSource));
  if (Source === undefined) {
    return () => undefined;
  }
  const view = options.view ?? documentView;
  const later = options.later ?? soon;
  const now = options.now ?? Date.now;
  const random = options.random ?? Math.random;
  let source: StreamSource | undefined;
  let live = false;
  /** When the window last heard anything, by any of its streams, and until it did, when it began to listen: what it shows may be as old. */
  let heardAt = now();
  /** When the stream there is was opened, or last said anything. */
  let aliveAt = heardAt;
  let wait = STREAM_RETRY_MS;
  /** The ways to call off the next try, the end of the silence and the end of a view that is gone. */
  let retry: (() => void) | undefined;
  let silent: (() => void) | undefined;
  let hidden: (() => void) | undefined;

  const close = (): void => {
    silent?.();
    silent = undefined;
    source?.close();
    source = undefined;
    if (live) {
      live = false;
      options.onLive(false, []);
    }
  };
  /** Opens it again a while from now, later each time; not where nobody looks, which the view's return does. */
  const again = (least = 0): void => {
    close();
    retry?.();
    retry = later(
      () => {
        retry = undefined;
        if (!view.hidden()) {
          open(away());
        }
      },
      Math.max(least, wait * (0.5 + random())),
    );
    wait = Math.min(wait * 2, STREAM_RETRY_MOST_MS);
  };
  /**
   * For how long the window heard nothing, in seconds. A clock set back meanwhile does not say,
   * and is taken for the longest there is: everything is then read again.
   */
  const away = (): number => {
    const seconds = Math.ceil((now() - heardAt) / 1000);
    return seconds < 0 ? SECONDS_AWAY_AT_MOST : Math.min(seconds, SECONDS_AWAY_AT_MOST);
  };
  const heard = (): void => {
    heardAt = now();
    aliveAt = heardAt;
    silent?.();
    silent = later(() => again(), CHANGES_SILENT_MS);
  };
  /** Opens it, after `gap` seconds of hearing nothing; none for the first one of a window in view, which missed nothing yet. */
  const open = (gap?: number): void => {
    const stream = new Source(options.url(gap));
    source = stream;
    aliveAt = now();
    // Nothing is said of it before its greeting: a proxy may open it and hold every word back.
    silent = later(() => again(), CHANGES_SILENT_MS);
    // Closed at any failure, the ones a browser would mend by itself among them: it would open
    // the same address again, with how long the window was away when it was first opened.
    stream.onerror = () => {
      if (source === stream) {
        again();
      }
    };
    const on = (event: string, then: (told: RestChanges) => void): void => {
      stream.addEventListener(event, (message) => {
        if (source !== stream) {
          return;
        }
        let told: ReturnType<typeof restChangesSchema.safeParse>;
        try {
          told = restChangesSchema.safeParse(JSON.parse(String(message.data)));
        } catch {
          return;
        }
        if (told.success) {
          heard();
          then(told.data);
        }
      });
    };
    on("hello", ({ names, all, untold, version }) => {
      if (version !== undefined) {
        options.onVersion?.(version);
      }
      wait = STREAM_RETRY_MS;
      live = true;
      options.onLive(true, untold ?? []);
      options.onNames(gap === undefined ? names : [...names, ...UNNUMBERED], all === true);
    });
    on("changed", ({ names }) => options.onNames(names, false));
    on("beat", () => undefined);
    on("end", () => {
      // Whoever was let in is let in no more: who is signed in is asked, and says so. Where it
      // says that they still are, in as another session, the stream is tried again, not soon.
      again(CHANGES_SILENT_MS);
      options.onNames(["me"], false);
    });
  };
  const unwatch = view.onVisible(() => {
    hidden?.();
    hidden = undefined;
    if (source !== undefined && now() - aliveAt >= CHANGES_SILENT_MS) {
      // The machine slept, and the timer that takes a silent stream for dead did not run.
      close();
    }
    if (source === undefined) {
      // A person looks: at once, whatever pause a failure left.
      retry?.();
      retry = undefined;
      wait = STREAM_RETRY_MS;
      open(away());
    }
  });
  const unwatchHidden = view.onHidden(() => {
    hidden ??= later(() => {
      hidden = undefined;
      retry?.();
      retry = undefined;
      close();
    }, CHANGES_HIDDEN_MS);
  });
  if (!view.hidden()) {
    open();
  }
  return () => {
    unwatch();
    unwatchHidden();
    retry?.();
    hidden?.();
    close();
  };
}
