import { en } from "./i18n/en.js";
import { ko } from "./i18n/ko.js";
import { type NoticeSaidOf, noticeWords } from "./own-notices.js";
import type { Localized } from "./plugin/manifest.js";

// A notice of the console's own in every language of the packs (ADR-0404), for whoever carries
// it out of the console and has no words of its own: a messenger is handed the name and the
// sentence, as it is handed a plugin's notice. For the console alone, which has the packs loaded
// for nothing else: a page has its reader's.

/** The packs the package ships, English first: the languages of `DEFAULT_LANGUAGES`, without what a page needs of them. */
const PACKS = [en, ko] as const;

/** A notice as a carrier is handed it: what it is called, its sentence and the word of the way to it, by language. */
export interface NoticeInLanguages {
  readonly name: Localized;
  readonly description: Localized;
  readonly action: Localized;
}

/**
 * A notice in each language, with each moment as `moment` writes one in the language named;
 * nothing for one the packs have no words for.
 */
export function noticeInLanguages(
  said: NoticeSaidOf,
  moment: (instant: string, language: string) => string,
): NoticeInLanguages | undefined {
  const all = PACKS.flatMap((pack) => {
    const words = noticeWords(said, pack, (instant) => moment(instant, pack.tag));
    return words === undefined ? [] : [[pack.tag, words] as const];
  });
  if (all.length < PACKS.length) {
    return undefined;
  }
  return {
    name: Object.fromEntries(all.map(([tag, words]) => [tag, words.name])),
    description: Object.fromEntries(all.map(([tag, words]) => [tag, words.says])),
    action: Object.fromEntries(all.map(([tag, words]) => [tag, words.action])),
  };
}
