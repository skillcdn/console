import { decodeString } from "micromark-util-decode-string";
import { hasHiddenCharacter } from "../text.js";
import type { TextNode } from "./markdown-written.js";

// Whether a page shows every word of a text (ADR-0359). What Markdown leaves out of what it draws
// has more forms than a list ever held, so this is none: the words of the source are looked for
// in what is drawn, and where one is in neither that nor in what a page may leave out, the page
// says so. An agent reads the text as it is kept, and a sentence only the agent is shown is a way
// to tell it something behind a person's back.

/**
 * A word of a text: letters and digits of the alphabet, or one character of any other writing or
 * of none, since what stands beside it in the source may be drawn apart from it. Spaces and marks
 * of punctuation are not looked for.
 */
const DRAWN = /[\dA-Za-z]+|[^\0-\x7F\s\p{P}\p{Z}]/gu;
/** The same in the source, where a character may stand as its number or its name, `&eacute;`. */
const WRITTEN =
  /(?:[\dA-Za-z]|&(?:#\d{1,7}|#[Xx][\dA-Fa-f]{1,6}|[A-Za-z][\dA-Za-z]{1,30});)+|[^\0-\x7F\s\p{P}\p{Z}]/gu;

/** What stands behind the fence a block of code begins with: its language, and words. */
const BEHIND_FENCE = /^(?:`{3,}|~{3,})[ \t]*(\S*)([^\r\n]*)/;
/** How a language looks: anything else behind a fence is words. */
const LANGUAGE = /^[\w+#.-]{1,40}$/;

/** The language a block of code says it is in, and the words behind that: all of them where the first is none. */
export function behindFence(block: string): { readonly language: string; readonly words: string } {
  const [, first = "", rest = ""] = BEHIND_FENCE.exec(block) ?? [];
  return LANGUAGE.test(first)
    ? { language: first, words: rest.trim() }
    : { language: "", words: (first + rest).trim() };
}

/** What a link or a footnote is known by where that is no words: one word, all of it seen. */
export const isLabel = (label: string): boolean =>
  /^\S{1,60}$/.test(label) && !hasHiddenCharacter(label);

/** Words with how often each is still looked for: below nothing where it was found more often. */
class Words {
  private readonly times = new Map<string, number>();

  add(words: string | null | undefined, times: number): void {
    for (const word of words?.normalize().match(DRAWN) ?? []) {
      this.times.set(word, (this.times.get(word) ?? 0) + times);
    }
  }

  /** Takes words as found where all of them were found more often than they were looked for. */
  spare(words: string): boolean {
    const asked = new Words();
    asked.add(words, 1);
    const found = [...asked.times].every(
      ([word, times]) => (this.times.get(word) ?? 0) + times <= 0,
    );
    if (found) {
      this.add(words, 1);
    }
    return found;
  }

  get missing(): boolean {
    return [...this.times.values()].some((times) => times > 0);
  }
}

/** What a definition or a footnote is found by, as what draws the tree finds it. */
export const idOf = (node: TextNode): string => String(node.identifier).toUpperCase();

/**
 * Takes as found what a page may leave out of the tree of a text, once what is drawn as it was
 * written is words in it: where a link or a picture leads, which a browser says or a title; a
 * label that is no words, or that a link shows; a language; and the number of an item.
 */
function leaveOut(root: TextNode, source: string, words: Words): void {
  const refers = new Map<string, { times: number; shown: boolean }>();
  const each = (node: TextNode, to: (node: TextNode) => void): void => {
    to(node);
    for (const child of node.children ?? []) {
      each(child, to);
    }
  };
  each(root, (node) => {
    if (node.type === "linkReference" || node.type === "imageReference") {
      const { times, shown } = refers.get(idOf(node)) ?? { times: 0, shown: false };
      const says = node.referenceType !== "full";
      refers.set(idOf(node), { times: times + 1, shown: shown || says });
      if (!says) {
        // The label is that of a definition, which has it drawn itself where it is words.
        words.add(node.label, -1);
      }
    }
  });
  each(root, (node) => {
    const at = node.position?.start.offset;
    switch (node.type) {
      case "link":
      case "image":
        // One made of an address in the words has the address as its words.
        if (at !== undefined && /[![]/.test(source.charAt(at))) {
          words.add(node.url, -1);
        }
        break;
      case "definition": {
        // Its title is said by each that refers to it, and written once.
        const { times, shown } = refers.get(idOf(node)) ?? { times: 0, shown: false };
        if (shown || isLabel(node.label ?? "")) {
          words.add(node.url, -1);
          words.add(node.label, -1);
          words.add(node.title, times - 1);
        } else {
          // Drawn as it was written beside that.
          words.add(node.title, times);
        }
        break;
      }
      case "footnoteDefinition":
      case "footnoteReference":
        if (isLabel(node.label ?? "")) {
          words.add(node.label, -1);
        }
        break;
      case "code":
        if (at !== undefined) {
          words.add(behindFence(source.slice(at, node.position?.end.offset)).language, -1);
        }
        break;
      case "listItem":
        if (at !== undefined) {
          words.add(/^\d*/.exec(source.slice(at, at + 9))?.[0], -1);
        }
        if (typeof node.checked === "boolean" && node.checked) {
          words.add("x X", -1);
        }
        break;
    }
  });
}

/**
 * Looks for the words of a text in what is drawn of it: `read` is given the tree of it once what
 * is drawn as it was written is words in it, and `drawn` that of the page, before a hidden
 * character of it is a mark.
 */
export function lookForWords(source: string): {
  readonly read: (root: TextNode) => void;
  readonly drawn: (root: TextNode) => void;
  /** Whether a word is in the source and nowhere on the page. */
  readonly missing: () => boolean;
} {
  const words = new Words();
  /** Those a character's number or name stands in: drawn as the character, or in code as it is written. */
  const either: string[] = [];
  for (const word of source.normalize().match(WRITTEN) ?? []) {
    if (word.includes("&")) {
      either.push(word);
    } else {
      words.add(word, 1);
    }
  }
  return {
    read: (root) => {
      leaveOut(root, source, words);
    },
    drawn: (root) => {
      const left = [root];
      for (let node = left.pop(); node !== undefined; node = left.pop()) {
        words.add(node.value, -1);
        for (const said of [node.properties?.alt, node.properties?.title]) {
          words.add(typeof said === "string" ? said : undefined, -1);
        }
        left.push(...(node.children ?? []));
      }
    },
    missing: () =>
      either.some((word) => !words.spare(word) && !words.spare(decodeString(word))) ||
      words.missing,
  };
}
