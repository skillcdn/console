import type { ConsoleClient, PluginClient } from "../client.js";
import { type Keeper, type Kept, keeperOf } from "../kept.js";
import type { RestPluginEvent } from "../plugin/rest-schemas.js";

// A plugin's own events (docs/specs/plugins/the-bridge.md, "The bridge"), as the frames of the
// plugin hear them: nothing reaches a frame but through the console's page, so the page asks the
// console for them when it is told that there are some (ADR-0316), and as everything on it is kept
// (`kept.ts`): with the beat where nothing tells of them, and not while it is out of view. One
// reader serves every frame of a plugin on the page, however many widgets and pages of it
// stand there.

/** How many events one ask reads at most; what is past them comes with the next. */
const EVENTS_PAGE = 50;

export type HearPluginEvent = (event: RestPluginEvent) => void;

/**
 * One reader of a plugin's events for the frames of it on the page. While someone listens it
 * asks for what came after the last event it saw, and tells every listener of each event. The
 * events are read from where they stand when the first listener comes: what the plugin emitted
 * before is not replayed, nor what it emitted while nobody listened.
 */
export class PluginEventsReader {
  readonly #client: Pick<PluginClient, "pluginEvents">;
  readonly #key: string;
  readonly #keeper: Pick<Keeper, "keep">;
  readonly #listeners = new Set<HearPluginEvent>();
  #kept: Kept | undefined;

  constructor(
    client: Pick<PluginClient, "pluginEvents">,
    key: string,
    keeper: Pick<Keeper, "keep">,
  ) {
    this.#client = client;
    this.#key = key;
    this.#keeper = keeper;
  }

  /** Whether any frame listens. */
  get listening(): boolean {
    return this.#listeners.size > 0;
  }

  /** Hears every event from now on, until what is returned is called. */
  listen(hear: HearPluginEvent): () => void {
    this.#listeners.add(hear);
    if (this.#kept === undefined) {
      this.#kept = this.#keep();
      this.#kept.again().catch(() => undefined);
    }
    return () => {
      this.#listeners.delete(hear);
      if (this.#listeners.size === 0) {
        this.#kept?.stop();
        this.#kept = undefined;
      }
    };
  }

  #keep(): Kept {
    /** The number of the last event seen; none until the reader has found where the events stand. */
    let after: number | undefined;
    const under = `/api/v1/plugins/${this.#key}/`;
    const kept = this.#keeper.keep({
      again: "told",
      on: [`plugin:${this.#key}`],
      after: (write) => write.path.startsWith(under),
      read: async () =>
        after === undefined
          ? // Where they stand: the number of the newest, 0 where there is none.
            { after: (await this.#client.pluginEvents({ after: 0, limit: 1 })).newest, items: [] }
          : { after, ...(await this.#client.pluginEvents({ after, limit: EVENTS_PAGE })) },
      take: (page: {
        readonly after: number;
        readonly items: readonly RestPluginEvent[];
        readonly more?: boolean;
        readonly newest?: number;
        readonly behind?: boolean | undefined;
      }) => {
        // Numbers that ended before the last one seen are of a database put back from a copy,
        // which gives them again: gone on from where they stand.
        after =
          page.newest === undefined || page.behind === true
            ? page.after
            : Math.min(page.after, page.newest);
        for (const event of page.items) {
          after = Math.max(after, event.id);
          for (const hear of this.#listeners) {
            hear(event);
          }
        }
        if (page.more === true || page.behind === true) {
          kept.changed();
        }
      },
    });
    return kept;
  }
}

const readers = new WeakMap<ConsoleClient, Map<string, PluginEventsReader>>();

/** The one reader of a plugin's events on the pages of a console, made when first asked for. */
export function pluginEventsReaderOf(client: ConsoleClient, key: string): PluginEventsReader {
  let mine = readers.get(client);
  if (mine === undefined) {
    mine = new Map();
    readers.set(client, mine);
  }
  let reader = mine.get(key);
  if (reader === undefined) {
    reader = new PluginEventsReader(client.plugin(key), key, keeperOf(client));
    mine.set(key, reader);
  }
  return reader;
}
