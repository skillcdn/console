/** What a value is refused for that `keptAsJson` says is not kept, after what it is. */
export const NOT_KEPT_AS_JSON = "holds U+0000 or half of a character, which are not kept";

/**
 * Whether the database keeps a value as `jsonb`: no text in it, the name of a field among them,
 * holds U+0000 or half of a character, for which it refuses the whole row.
 */
export function keptAsJson(value: unknown): boolean {
  const keeps = (text: string): boolean => text.isWellFormed() && !text.includes("\u0000");
  let kept = true;
  JSON.stringify(value, (name, held: unknown) => {
    kept &&= keeps(name) && (typeof held !== "string" || keeps(held));
    return held;
  });
  return kept;
}
