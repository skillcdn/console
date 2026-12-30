/**
 * The text of a file a person or a program of theirs wrote: in the encoding the mark it begins
 * with names, and in UTF-8 where it begins with none. The mark itself is no part of the text:
 * no editor shows it, and Windows PowerShell 5.1 writes one before every file it makes, in UTF-8
 * where it is asked for that and in UTF-16 where it is not. `fatal` has bytes that are no text
 * in the encoding throw, and does not put a sign in the place of each.
 */
export function textOfFile(bytes: Uint8Array, options: { readonly fatal?: boolean } = {}): string {
  const [first, second] = bytes;
  const encoding =
    first === 0xff && second === 0xfe
      ? "utf-16le"
      : first === 0xfe && second === 0xff
        ? "utf-16be"
        : "utf-8";
  // The decoder takes the mark off.
  return new TextDecoder(encoding, { fatal: options.fatal === true }).decode(bytes);
}
