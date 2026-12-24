import { chmod, mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import process from "node:process";
import { setTimeout as after } from "node:timers/promises";
import * as z from "zod/mini";

// Words `console agent say` did not send because another wrote there since (ADR-0218), kept
// beside the credentials until words of the account are sent there: one text a place, for the
// account that meant to send it, so that the refusal's own line sends them (`--again`) and
// nobody writes them out a second time. They are an account's words to a conversation, so the file is the OS account's
// alone to read, as the credentials are, and nothing of it is ever printed but by the sending.
// Keeping them is a convenience: where they cannot be kept, the command says that the words go
// on standard input again. A file that is there and could not be read is never written over,
// since what it keeps for the other places would be gone with it and nobody would be told, and
// is never taken for one that keeps nothing: whoever asks is told that it is not known.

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
  /** What is kept for a place, nothing where nothing is; rejects where what is kept could not be read, which is not known to be nothing. */
  load(place: UnsentPlace): Promise<Unsent | undefined>;
  /** Keeps the words for a place, in the room of what was kept there; `false` where they could not be kept. */
  save(place: UnsentPlace, unsent: Unsent): Promise<boolean>;
  /**
   * Told of a sending at a place: takes away what was kept to go there, which is of before
   * whichever words went (`unsentFor`), and answers what became of it. With `alone`, the words
   * went into a thread the sending opened and not into the place itself: what is kept under the
   * place goes, and what other places keep to go there stays. With `rest`, what is left of the
   * sending is kept in the same writing: both came through, or neither did. What another command
   * keeps there once the file was first read stays, but where `rest` has its room, one text a
   * place; what it kept between the sending and that reading is of before too.
   */
  sent(place: UnsentPlace, how?: UnsentSending): Promise<UnsentGone>;
}

/** How a sending went, beside where: into a thread it opened, and with what left of its words, to be kept under which key. */
export interface UnsentSending {
  readonly alone?: boolean | undefined;
  readonly rest?: (Unsent & { readonly key: string }) | undefined;
}

/**
 * What became of the words kept to go to a place at a sending there, by the places they were
 * kept under, as a key names one: `took`, those whose words were taken away, and `kept`, those
 * whose words could not be and are kept still. Never the words, and twenty places at the most
 * between them.
 */
export interface UnsentGone {
  readonly took: readonly string[];
  readonly kept: readonly string[];
  /**
   * Those of `took` whose words were marked to go elsewhere than the place they were kept
   * under: what a reply left for its conversation, which the line of the sending says is gone.
   */
  readonly marked: readonly string[];
  /** Whether what is left of the sending is kept: never where there was none to keep. */
  readonly saved: boolean;
  /** What is kept could not be read: `kept` names the place the words were sent to, where some may be kept. */
  readonly unread?: true | undefined;
}
/** Nothing taken away, nothing kept still that should be gone, and nothing left to keep. */
export const NOTHING_GONE: UnsentGone = { took: [], kept: [], marked: [], saved: false };

/** The most places words are kept for at once: past it, the oldest kept goes. */
export const UNSENT_PLACES_AT_MOST = 20;
/** The most characters kept for one place: more than any messenger's one message carries. */
export const UNSENT_WORDS_AT_MOST = 40_000;

/** A wake's key as `console agent say` reads one from its argument: the name of a wake source, and what it names there. */
export const SAY_KEY = /^([a-z][a-z0-9-]{0,39}):(.+)$/;
/** What a key of the file is written in: the characters of ASCII that are seen, and so many at the most. */
const SEEN = /^[!-~]{1,300}$/;
/**
 * Whether words are kept under a key: one the command reads as a wake's key, written as every
 * wake source of the package names a place, with no space and nothing that is not seen. A
 * file's keys are printed, in the line that says under which places a sending took words away:
 * a key a hand wrote into the file is no sentence there, and nothing a terminal acts on.
 */
export const isUnsentKey = (key: string): boolean => SEEN.test(key) && SAY_KEY.test(key);
/** The moment words were kept, as the command writes one: it is printed too, with the word that they were sent. */
const KEPT_AT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z$/;

const entrySchema = z.object({
  url: z.string().check(z.maxLength(2_000)),
  account: z.string().check(z.maxLength(300)),
  key: z.string().check(z.refine(isUnsentKey)),
  words: z.string().check(z.maxLength(UNSENT_WORDS_AT_MOST)),
  keptAt: z.string().check(z.regex(KEPT_AT)),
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
 * Whether the file holds words as they are to be kept: of its length, under a key and at a
 * moment as it holds them, and marked for nowhere but the conversation of their place. Others
 * would not be read back, and the command would say that they are kept.
 */
const isHeld = (key: string, unsent: Unsent): boolean =>
  unsent.words.length <= UNSENT_WORDS_AT_MOST &&
  isUnsentKey(key) &&
  KEPT_AT.test(unsent.keptAt) &&
  (unsent.to === undefined || unsentGoesTo(key, unsent.to));

/** Whether two readings of the file found the same words of one account, by where and when they were kept. */
const same = (one: Entry, other: Entry): boolean =>
  one.key === other.key && one.keptAt === other.keptAt;

/** What a writing throws where another program has the file open, another command of this one say: nothing was written, and it is tried again. */
class FileHeld extends Error {}
/** How long each further try waits, in milliseconds: a command has the file open for less. */
const TRIED_AGAIN_AFTER = [30, 70];
/**
 * Runs a step of the store, its reading and its writing, and all of it again where the writing
 * found the file held. A command that had it open has mostly written it since: the list read
 * before the wait, put over that one, would lose the words it kept and bring back those it sent.
 */
async function tried(step: () => Promise<void>): Promise<void> {
  for (const pause of TRIED_AGAIN_AFTER) {
    try {
      return await step();
    } catch (error) {
      if (!(error instanceof FileHeld)) {
        throw error;
      }
      await after(pause);
    }
  }
  await step();
}

/**
 * A store of kept words over whatever reads and writes its entries, the command's file or a
 * test's memory: the rules are here, so that they are the same wherever the words are kept.
 * `read` answers what is kept, nothing where no file is there or the file is not one the
 * command wrote, and throws where a file is there and could not be read; `write` keeps the
 * entries whole, and throws where it cannot. What could not be read is never written over, so
 * a keeping answers then as where the writing failed, a sending says that it was not read, and
 * a load goes on as the failure it is.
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
      if (!isHeld(place.key, unsent)) {
        return false;
      }
      try {
        await tried(async () => write(withUnsent(await read(), place, unsent)));
        return true;
      } catch {
        return false;
      }
    },
    async sent(place, { alone = false, rest } = {}) {
      /** What the first reading found kept to go there: what is found there later is not of before. */
      let first: readonly Entry[] | undefined;
      // What became of it, as the last try left it.
      let gone: UnsentGone = NOTHING_GONE;
      const step = async (): Promise<void> => {
        // Where what is kept cannot be read, whatever is kept to go to the place is kept still,
        // and the one place that can be named is the place itself.
        gone = { ...NOTHING_GONE, kept: [place.key], unread: true };
        const entries = await read();
        const found = alone
          ? entries.filter((entry) => at(entry, place))
          : unsentFor(entries, place);
        first ??= found;
        const seen = first;
        const before = found.filter((entry) => seen.some((one) => same(one, entry)));
        gone = { ...NOTHING_GONE, kept: before.map((entry) => entry.key) };
        if (rest === undefined ? before.length === 0 : !isHeld(rest.key, rest)) {
          return;
        }
        const taken = entries.filter(
          (entry) =>
            before.includes(entry) ||
            (rest !== undefined && at(entry, { ...place, key: rest.key })),
        );
        const left = entries.filter((entry) => !taken.includes(entry));
        // In one writing: either all of it is gone and what is left is kept, or all of it is
        // said to be kept still. In two, one that fails between them loses words with no line.
        await write(
          rest === undefined ? left : withUnsent(left, { ...place, key: rest.key }, rest),
        );
        gone = {
          took: taken.map((entry) => entry.key),
          kept: [],
          marked: taken.filter((entry) => entry.to !== undefined).map((entry) => entry.key),
          saved: rest !== undefined,
        };
      };
      // A writing that did not come through is said by what became of the words.
      await tried(step).catch(() => undefined);
      return gone;
    },
  };
}

/** The failures that say that nothing is there: no file, or no directory to hold one. */
const ABSENT: ReadonlySet<unknown> = new Set(["ENOENT", "ENOTDIR"]);
/** The failures of a rename over a file another program has open, another command of this one say, which Windows refuses. */
const OPEN_ELSEWHERE: ReadonlySet<unknown> = new Set(["EPERM", "EACCES", "EBUSY"]);
const codeOf = (error: unknown): unknown =>
  error instanceof Error && "code" in error ? error.code : undefined;

export function createUnsentStore(directory: string): UnsentStore {
  const path = join(directory, FILE_NAME);
  const read = async (): Promise<readonly Entry[]> => {
    let text: string;
    try {
      const found = await stat(path);
      // Read, and not what the command writes: no file of its own, or one past its bound.
      if (!found.isFile() || found.size > MAX_FILE_BYTES) {
        return [];
      }
      text = await readFile(path, "utf8");
    } catch (error) {
      // Not there is nothing kept. There and not read, held by another program for a moment
      // say, is not known to be nothing: the failure goes on, and nothing is written over it.
      if (ABSENT.has(codeOf(error))) {
        return [];
      }
      throw error;
    }
    try {
      return parseUnsent(JSON.parse(text));
    } catch {
      return [];
    }
  };
  const moveOver = async (draft: string): Promise<void> => {
    try {
      await rename(draft, path);
    } catch (error) {
      throw OPEN_ELSEWHERE.has(codeOf(error)) ? new FileHeld("held", { cause: error }) : error;
    }
  };
  const write = async (entries: readonly Entry[]): Promise<void> => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    // Written beside the file and moved over it in one step, under the mode from its first
    // byte: the words are never in a file others read, and a command that stops half-way
    // leaves the file as it was.
    const draft = `${path}.${process.pid}.tmp`;
    try {
      await writeFile(draft, `${JSON.stringify({ unsent: entries }, null, 2)}\n`, {
        mode: 0o600,
      });
      await moveOver(draft);
    } catch (error) {
      // A writing that did not come through leaves no draft, with the words in it, behind.
      await rm(draft, { force: true }).catch(() => undefined);
      throw error;
    }
    // The mode above applies to a file made now; one that was there keeps its own, so it is set again.
    await chmod(path, 0o600).catch(() => undefined);
  };
  return unsentStoreOver(read, write);
}
