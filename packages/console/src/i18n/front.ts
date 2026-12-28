import { type FrontWords, frontEn } from "./front-en.js";
import { frontKo } from "./front-ko.js";
import { ENGLISH, KOREAN, useLanguage } from "./index.js";

// The front door's own words beside the console's (ADR-0367): the pages of a deployment that
// holds several workspaces take both, the parts' words from the console's packs and theirs from
// here, in the same language.

export type { FrontWords } from "./front-en.js";

const FRONT_WORDS: Readonly<Record<string, FrontWords>> = {
  [ENGLISH.tag]: frontEn,
  [KOREAN.tag]: frontKo,
};

/** The front door's words in the language the page is in. */
export function useFrontWords(): FrontWords {
  return FRONT_WORDS[useLanguage().tag] ?? frontEn;
}
