import { stat } from "node:fs/promises";

/**
 * What tells a file from what it was, without reading it: which file it is, its size and when it
 * was written last, as finely as the system says it. Nothing where none is there.
 */
export async function markOf(path: string): Promise<string | undefined> {
  try {
    const { dev, ino, size, mtimeNs } = await stat(path, { bigint: true });
    return [dev, ino, size, mtimeNs].join(" ");
  } catch {
    return undefined;
  }
}
