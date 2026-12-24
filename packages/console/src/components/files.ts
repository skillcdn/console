// The files people and agents put on the board, as the pages treat them: which are pictures the
// pages show in place, the one a text names, the Markdown that places one, and a name for one
// more among those taken. Shared by the discussion, the runs and the documents.
import { namesFile, placesFile } from "../placed-files.js";
import type { RestFile } from "../schemas.js";

/** The kinds of picture the pages show in place: what a browser renders and cannot run. */
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
]);

/** Whether a file is a picture the pages show in place, by the media type the console kept. */
export function isPicture(contentType: string): boolean {
  return PICTURE_TYPES.has(contentType);
}

/** What came with a text and holds a file; a run hands in links too, which hold none. */
interface Attached {
  readonly file: RestFile | null;
}

/** The picture a source names in a text, among what came with it. */
export function namedPicture<T extends Attached>(
  attached: readonly T[],
  source: string,
): T | undefined {
  return attached.find(
    ({ file }) => file !== null && isPicture(file.contentType) && namesFile(source, file.name),
  );
}

/** What came with a text and is listed after it: all but the pictures it shows or leads to. */
export function listedAfter<T extends Attached>(
  attached: readonly T[],
  body: string,
): readonly T[] {
  return attached.filter(
    ({ file }) => file === null || !isPicture(file.contentType) || !placesFile(body, file.name),
  );
}

/** Where an image leads, as Markdown reads it back: a name with a space or a bracket in `<>`. */
const destinationOf = (name: string): string =>
  /[\s()<>]/.test(name) ? `<${name.replace(/[<>]/g, "\\$&")}>` : name;

/** The text with the pictures named placed after what is written, one `![](name)` a line. */
export function placing(body: string, names: readonly string[]): string {
  const lines = names.map((name) => `![](${destinationOf(name)})`).join("\n");
  return body.trim().length === 0 ? lines : `${body.trimEnd()}\n\n${lines}`;
}

/** A name for a file among those taken already: the same, or with a count before its extension. */
export function unusedName(name: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(name)) {
    return name;
  }
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";
  for (let n = 2; ; n += 1) {
    const candidate = `${stem}-${n}${extension}`;
    if (!names.has(candidate)) {
      return candidate;
    }
  }
}
