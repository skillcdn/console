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

type Entry = z.infer<typeof entrySchema>;

const FILE_NAME = "unsent.json";
/** The file is read no further than this: every place at its bound, with room for the JSON around it. */
const MAX_FILE_BYTES = 4 * UNSENT_PLACES_AT_MOST * (UNSENT_WORDS_AT_MOST + 3_000);

const at = (entry: Entry, place: UnsentPlace): boolean =>
  entry.url === place.url && entry.account === place.account && entry.key === place.key;

/**
 * Whether words kept under a place may go where they are marked for: to the conversation the
 * place is of, as a wake's key names one after the source's name, and nowhere else. Words are
 * never sent anywhere a file says and the place does not.
 */
export const unsentGoesTo = (key: string, to: string): boolean =>
  key.slice(key.indexOf(":") + 1).startsWith(`${to}:`);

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
  };
}
