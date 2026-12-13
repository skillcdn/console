import type { RestPlace } from "./api.js";

// Where a client was, as a page says it (ADR-0240, ADR-0241): the city, the region and the
// country the proxy in front of the console named for its address, the country by its name in
// the reader's language. The proxy's word, said as it came; what is not known is left out.

/** How a language joins the parts of a place, given from the smallest to the largest. */
export type PlaceJoin = (smallToLarge: readonly string[]) => string;

/** The name of a country in a language, by its two-letter code; the code where the language has no name for it. */
export function countryName(code: string, tag: string): string {
  try {
    return new Intl.DisplayNames([tag], { type: "region", fallback: "code" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/**
 * A place in words, the parts the proxy named joined as the language joins them, a part that
 * repeats the one before it once (a city that is its own region); nothing where no part is known.
 */
export function placeText(
  place: RestPlace | undefined,
  tag: string,
  join: PlaceJoin,
): string | undefined {
  if (place === undefined) {
    return undefined;
  }
  const parts: string[] = [];
  for (const part of [
    place.city,
    place.region,
    place.country === null ? null : countryName(place.country, tag),
  ]) {
    if (part !== null && part.length > 0 && parts.at(-1)?.toLowerCase() !== part.toLowerCase()) {
      parts.push(part);
    }
  }
  return parts.length === 0 ? undefined : join(parts);
}

/** Whether two places are the same address in the same place, every part alike. */
export function samePlace(one: RestPlace | undefined, other: RestPlace | undefined): boolean {
  return (
    one?.address?.toLowerCase() === other?.address?.toLowerCase() &&
    one?.country === other?.country &&
    one?.region === other?.region &&
    one?.city === other?.city
  );
}

/** Whether anything of a place is known: its address or any part of it. */
export function knownPlace(place: RestPlace | undefined): place is RestPlace {
  return (
    place !== undefined &&
    (place.address !== null ||
      place.country !== null ||
      place.region !== null ||
      place.city !== null)
  );
}
