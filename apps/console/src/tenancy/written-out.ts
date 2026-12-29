import { link, lstat, open, rename, rm } from "node:fs/promises";

// Files an operator's word leaves on their disk (ADR-0370). One is there under its name only once
// all of it is written: it is written beside that name first, to its owner alone from its first
// moment, and put under it when the disk has it. A run that failed, or was killed, leaves no file
// anybody could take for a whole one, and what it left beside is written anew by the next.

/** Where a file is written until all of it is. */
const besides = (file: string): string => `${file}.part`;

/** The system's own code of what went wrong, such as `ENOSPC`, and nothing for any other error. */
const codeOf = (error: unknown): string => {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  return /^E[A-Z0-9_]+$/.test(code) ? code : "";
};

/** Which file was not written, and why in words. */
export class Unwritten extends Error {
  readonly file: string;

  constructor(file: string, cause: unknown) {
    super(inWords(codeOf(cause)), { cause });
    this.file = file;
  }
}

function inWords(code: string): string {
  switch (code) {
    case "EEXIST":
      return "it is there already, and is not written over";
    case "ENOENT":
      return "its directory is not there";
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return "it may not be written there";
    case "ENOSPC":
    case "EDQUOT":
      return "there is no room for it";
    default:
      return `the system answered ${code}`;
  }
}

/** Rejects where something is there already, whoever put it there: nothing writes over it. */
async function refuseOver(file: string): Promise<void> {
  try {
    await lstat(file);
  } catch (error) {
    if (codeOf(error) === "ENOENT") {
      return;
    }
    throw error;
  }
  throw Object.assign(new Error("something is there"), { code: "EEXIST" });
}

/** Puts a written file under its name, which nobody took meanwhile. */
async function place(part: string, file: string, linking: typeof link): Promise<void> {
  try {
    // A name is given to it only where there is none, in one act.
    await linking(part, file);
  } catch (error) {
    if (codeOf(error) === "EEXIST") {
      throw error;
    }
    // A file system without links: looked at right before, which is all it offers.
    await refuseOver(file);
    await rename(part, file);
    return;
  }
  await rm(part, { force: true });
}

/** What a file is to hold: words, or lines that are still being read somewhere. */
export interface Writing {
  readonly file: string;
  readonly holds: string | AsyncIterable<string>;
}

/** Does something to a file, and rejects with which file it was where the system would not. */
async function of(file: string, act: Promise<void>): Promise<void> {
  try {
    await act;
  } catch (error) {
    throw codeOf(error) === "" ? error : new Unwritten(file, error);
  }
}

async function write({ file, holds }: Writing): Promise<void> {
  const part = besides(file);
  await rm(part, { force: true });
  // Made by this and by nobody before it, a link among them.
  const handle = await open(part, "wx", 0o600);
  try {
    await handle.writeFile(holds);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Writes files anew, all of them or none: each is whole on the disk before the first is put under
 * its name, in the order they are given, and one that cannot be put there takes those before it
 * away again. Rejects with {@link Unwritten}, or with what went wrong with what a file was to
 * hold. Answers how to take all of them away again. `linking` is the system's own, for a test.
 */
export async function writeOut(
  writings: readonly Writing[],
  linking: typeof link = link,
): Promise<() => Promise<void>> {
  const placed: string[] = [];
  const takeBack = async (): Promise<void> => {
    for (const file of placed) {
      await rm(file, { force: true });
    }
  };
  // Asked before anything is written, which may take long.
  for (const { file } of writings) {
    await of(file, refuseOver(file));
  }
  try {
    for (const writing of writings) {
      await of(writing.file, write(writing));
    }
    for (const { file } of writings) {
      await of(file, place(besides(file), file, linking));
      placed.push(file);
    }
  } catch (error) {
    await takeBack();
    for (const { file } of writings) {
      await rm(besides(file), { force: true }).catch(() => undefined);
    }
    throw error;
  }
  return takeBack;
}
