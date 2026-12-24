import { chmod, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import * as z from "zod/mini";

// Words `console agent say` did not send because another wrote there since (ADR-0218), kept
// beside the credentials until they are sent: one text a place, for the account that meant to
// send it, so that the refusal's own line sends them (`--again`) and nobody writes them out a
// second time. They are an account's words to a conversation, so the file is the OS account's
// alone to read, as the credentials are, and nothing of it is ever printed but by the sending.
// Keeping them is a convenience: a file that cannot be read or written is as good as none, and
// the command says then that the words go on standard input again.

/** Where words were meant to go, and as whom: a console, the account's login there, and the place as a wake's header names it. */
export interface UnsentPlace {
  readonly url: string;
  readonly account: string;
  readonly key: string;
}

export interface Unsent {
  readonly words: string;
  /** When they were kept, which the word that they were sent says. */
  readonly keptAt: string;
  /**
   * Where the words go, where that is not the place they are kept under: the conversation
   * itself, for what follows an answer to a message of it (ADR-0326). The answer stands, and
   * what is left of the words answers nobody a second time; it is kept under the answer's own
   * place, so that nothing kept for the conversation is replaced by it.
   */
  readonly to?: string | undefined;
}

export interface UnsentStore {
  load(place: UnsentPlace): Promise<Unsent | undefined>;
  /** Keeps the words for a place, in the room of what was kept there; `false` where they could not be kept. */
  save(place: UnsentPlace, unsent: Unsent): Promise<boolean>;
  /** Takes away what is kept for a place; `false` where it could not be, and is kept still. */
  remove(place: UnsentPlace): Promise<boolean>;
  /**
   * Told that words of a sending stand at a place: takes away what was kept to go there, which
   * is of before whichever words went (`unsentFor`), and answers what became of it.
   */
  sent(place: UnsentPlace): Promise<UnsentGone>;
}

/**
 * What became of the words kept to go to a place once words of a sending stood there, by the
 * places they were kept under, as a key names one: `took`, those whose words were taken away,
 * and `kept`, those whose words could not be and are kept still. Never the words, and twenty
 * places at the most between them.
 */
export interface UnsentGone {
  readonly took: readonly string[];
  readonly kept: readonly string[];
}

/** The most places words are kept for at once: past it, the oldest kept goes. */
export const UNSENT_PLACES_AT_MOST = 20;
/** The most characters kept for one place: more than any messenger's one message carries. */
export const UNSENT_WORDS_AT_MOST = 40_000;

const entrySchema = z.object({
  url: z.string().check(z.maxLength(2_000)),
  account: z.string().check(z.maxLength(300)),
  key: z.string().check(z.maxLength(300)),
  words: z.string().check(z.maxLength(UNSENT_WORDS_AT_MOST)),
  keptAt: z.string().check(z.maxLength(40)),
  to: z.optional(z.string().check(z.minLength(1), z.maxLength(300))),
});
const fileSchema = z.object({
  unsent: z.array(z.unknown()).check(z.maxLength(UNSENT_PLACES_AT_MOST)),
});

/** Words kept, with where they are kept: one entry of the file. */
export type UnsentEntry = z.infer<typeof entrySchema>;
type Entry = UnsentEntry;

const FILE_NAME = "unsent.json";
/** The file is read no further than this: every place at its bound, with room for the JSON around it. */
const MAX_FILE_BYTES = 4 * UNSENT_PLACES_AT_MOST * (UNSENT_WORDS_AT_MOST + 3_000);

const at = (entry: Entry, place: UnsentPlace): boolean =>
  entry.url === place.url && entry.account === place.account && entry.key === place.key;

/**
 * Whether words kept under a place may go where they are marked for: to the conversation the
 * place is of, the first part of what a wake's key names after the source's name, and nowhere
 * else. That is all the command marks words with, so a mark of any other leading part of the
 * place is none. Words are never sent anywhere a file says and the place does not.
 */
export const unsentGoesTo = (key: string, to: string): boolean => {
  const place = key.slice(key.indexOf(":") + 1);
  const first = place.indexOf(":");
  return first > 0 && place.slice(0, first) === to;
};

/**
 * What was kept to go to a place, which a sending that stands there leaves behind it as of
 * before: what is kept under the place, and what is kept under another place marked for it, the
 * rest of an answer to a message of a conversation (ADR-0326), for the same account at the same
 * console and by the same source. Sent again after words went there, it would stand twice. The
 * look is of the places kept, twenty at the most.
 */
export const unsentFor = (entries: readonly Entry[], place: UnsentPlace): readonly Entry[] =>
  entries.filter(
    (entry) =>
      at(entry, place) ||
      (entry.to !== undefined &&
        entry.url === place.url &&
        entry.account === place.account &&
        `${entry.key.slice(0, entry.key.indexOf(":") + 1)}${entry.to}` === place.key),
  );

/**
 * What a file of kept words holds, as entries: nothing where it is not one the command wrote.
 * An entry that is not one the command wrote is left out alone, so that the next save, which
 * writes the file anew, keeps what was kept for the other places.
 */
export function parseUnsent(json: unknown): readonly Entry[] {
  const parsed = fileSchema.safeParse(json);
  if (!parsed.success) {
    return [];
  }
  return parsed.data.unsent.flatMap((entry) => {
    const one = entrySchema.safeParse(entry);
    return one.success && (one.data.to === undefined || unsentGoesTo(one.data.key, one.data.to))
      ? [one.data]
      : [];
  });
}

/** The entries with the words kept for a place, in the room of what was kept there, the newest last and the oldest gone past the bound. */
export function withUnsent(
  entries: readonly Entry[],
  place: UnsentPlace,
  unsent: Unsent,
): readonly Entry[] {
  return [...entries.filter((entry) => !at(entry, place)), { ...place, ...unsent }].slice(
    -UNSENT_PLACES_AT_MOST,
  );
}

/** The entries without what was kept for a place. */
export const withoutUnsent = (entries: readonly Entry[], place: UnsentPlace): readonly Entry[] =>
  entries.filter((entry) => !at(entry, place));

/** What is kept for a place, if anything. */
export function unsentAt(entries: readonly Entry[], place: UnsentPlace): Unsent | undefined {
  const found = entries.find((entry) => at(entry, place));
  return found === undefined
    ? undefined
    : {
        words: found.words,
        keptAt: found.keptAt,
        ...(found.to === undefined ? {} : { to: found.to }),
      };
}

/**
 * A store of kept words over whatever reads and writes its entries, the command's file or a
 * test's memory: the rules are here, so that they are the same wherever the words are kept.
 * `read` answers what is kept, and nothing where it cannot be read; `write` keeps the entries
 * whole, and throws where it cannot.
 */
export function unsentStoreOver(
  read: () => Promise<readonly Entry[]>,
  write: (entries: readonly Entry[]) => Promise<void>,
): UnsentStore {
  return {
    async load(place) {
      return unsentAt(await read(), place);
    },
    async save(place, unsent) {
      // Nor words marked for anywhere but the conversation of their place: they would not be
      // read back, and the command would say they are kept.
      if (
        unsent.words.length > UNSENT_WORDS_AT_MOST ||
        (unsent.to !== undefined && !unsentGoesTo(place.key, unsent.to))
      ) {
        return false;
      }
      try {
        await write(withUnsent(await read(), place, unsent));
        return true;
      } catch {
        return false;
      }
    },
    async remove(place) {
      const entries = await read();
      if (!entries.some((entry) => at(entry, place))) {
        return true;
      }
      try {
        await write(withoutUnsent(entries, place));
        return true;
      } catch {
        return false;
      }
    },
    async sent(place) {
      const entries = await read();
      const before = unsentFor(entries, place);
      const keys = before.map((entry) => entry.key);
      if (before.length === 0) {
        return { took: [], kept: [] };
      }
      try {
        // In one writing: either all of it is gone, or all of it is said to be kept still.
        await write(entries.filter((entry) => !before.includes(entry)));
        return { took: keys, kept: [] };
      } catch {
        return { took: [], kept: keys };
      }
    },
  };
}

export function createUnsentStore(directory: string): UnsentStore {
  const path = join(directory, FILE_NAME);
  const read = async (): Promise<readonly Entry[]> => {
    try {
      if ((await stat(path)).size > MAX_FILE_BYTES) {
        return [];
      }
      return parseUnsent(JSON.parse(await readFile(path, "utf8")));
    } catch {
      return [];
    }
  };
  const write = async (entries: readonly Entry[]): Promise<void> => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // Written beside the file and moved over it in one step, under the mode from its first
    // byte: the words are never in a file others read, and a command that stops half-way
    // leaves the file as it was.
    const draft = `${path}.${process.pid}.tmp`;
    await writeFile(draft, `${JSON.stringify({ unsent: entries }, null, 2)}\n`, { mode: 0o600 });
    await rename(draft, path);
    // The mode above applies to a file made now; one that was there keeps its own, so it is set again.
    await chmod(path, 0o600).catch(() => undefined);
  };
  return unsentStoreOver(read, write);
}
