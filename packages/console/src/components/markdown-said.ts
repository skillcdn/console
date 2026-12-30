import { firstOf } from "../text.js";
import { hiddenWritten } from "./hidden.js";

// What is said where the pointer rests on a link or a picture of a text (ADR-0359). A browser
// says one title, that of what is nearest to the pointer, and never a picture's words: so over a
// picture stands all there is to say of it and of the link it is in, and nowhere else is it made.

/** How much is said at the most, since a browser shows no title of any length. */
const MAX_SAID = 1000;

export interface Said {
  readonly title: string | undefined;
  /** Whether that is all there is to say, and not cut. */
  readonly whole: boolean;
}

/** A link of a text, as it is told of where the pointer rests on it or on a picture in it. */
export interface LinkSaid {
  readonly title: string | undefined;
  /** Where it leads, as a person reads it. */
  readonly address: string;
  /** Whether the page opens that, and a browser says it by itself. */
  readonly opened: boolean;
}

/**
 * How a picture of a text stands on the page: seen; where it could not be had; as a link to where
 * it is; as its words, where the page does not read it; or as it was written, with all of it.
 */
export type PictureStands = "seen" | "gone" | "linked" | "words" | "written";

export interface PictureSaid {
  readonly alt: string;
  readonly title: string | undefined;
  readonly address: string;
}

/** An address as a person reads it: its percents as the characters they stand for. */
export function readable(address: string): string {
  try {
    return hiddenWritten(decodeURI(address));
  } catch {
    // Percents that spell no text: the address as it came.
    return address;
  }
}

/** Each part there is, once, and of one that is too long no more than it takes to know that: a link may be around thousands of pictures. */
const joined = (parts: readonly (string | undefined)[]): string =>
  [...new Set(parts)]
    .flatMap((part) => (part === undefined || part === "" ? [] : [part.slice(0, MAX_SAID + 1)]))
    .join(" · ");

function say(called: readonly (string | undefined)[], addresses: readonly string[]): Said {
  const names = joined(called);
  const where = joined(addresses);
  const all = names === "" || where === "" ? names + where : `${names} (${where})`;
  return all.length > MAX_SAID
    ? { title: `${firstOf(all, MAX_SAID)}…`, whole: false }
    : { title: all === "" ? undefined : all, whole: true };
}

/** What a link says over its own words. */
export const linkSays = ({ title, address, opened }: LinkSaid): Said =>
  say([title], opened ? [] : [address]);

/** What a picture says: whatever of it and of the link it is in is not on the page beside that. */
export function pictureSays(
  { alt, title, address }: PictureSaid,
  stands: PictureStands,
  link: LinkSaid | undefined,
): Said {
  const image = stands === "seen" || stands === "gone";
  // A picture that is a link itself is what is opened there, and not the link around it.
  const around = link !== undefined && (stands === "linked" || !link.opened) ? [link.address] : [];
  return say(
    [image ? alt : undefined, stands === "written" ? undefined : title, link?.title],
    [...(stands === "gone" || stands === "words" ? [address] : []), ...around],
  );
}
