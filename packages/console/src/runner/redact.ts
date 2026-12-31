// A secret is taken out of an event before it leaves the machine (ADR-0086): every
// value of the account's store, as it is and in the encodings a value is commonly carried in,
// whether the runner handed it to the session or the agent read it itself. The forms are those
// the console takes out of a plugin's answers (ADR-0079): spelled as JSON, a URL's part or a
// form spell it, and in base64, whole or inside a longer run of it. With them goes everything the
// console holds an agent's words back for, by the same look (`secret-forms.ts`): the parts of a
// value that tell, the key of an address say, and whatever is a credential by its form alone,
// since the sign-in the machine's command signs in with is in no store, and stands in a file or a
// variable that an agent may print. So does a code of the console's own that is shown once,
// where it is written as one.

import { CREDENTIAL_BEGUN, CREDENTIAL_KNOWN_BY, lookOver, withoutHeld } from "./secret-forms.js";

/** What stands in an event where a secret was. */
export const WITHHELD = "[withheld]";

/** The fewest characters a value is looked for by: a shorter one is in any text by chance. */
const MIN_LENGTH = 4;
/** The characters a form has at the least that is taken out before the parts of a value are: a shorter one may be in the middle of one. */
const MIN_FIRST = 12;
/** The fewest bytes a value is looked for in base64 by: a shorter one's letters turn up in any base64 by chance. */
const MIN_BASE64_BYTES = 8;

/** A percent-encoding with its hex digits small, as some spell it. */
const smallHex = (encoded: string): string =>
  encoded.replace(/%[0-9A-F]{2}/g, (sequence) => sequence.toLowerCase());

/** Base64 in the alphabet of a URL. */
const urlAlphabet = (base64: string): string => base64.replaceAll("+", "-").replaceAll("/", "_");

/** A value as a query or a form encodes it. */
const formEncoded = (text: string): string => new URLSearchParams([["", text]]).toString().slice(1);

/** A value as JSON spells it between its quotes. */
const jsonEscaped = (text: string): string => JSON.stringify(text).slice(1, -1);

function spelledForms(text: string): readonly string[] {
  const part = encodeURIComponent(text.toWellFormed());
  const query = formEncoded(text);
  return [text, jsonEscaped(text), part, query, smallHex(part), smallHex(query)];
}

/**
 * A value in base64, in a header's alphabet and in a URL's: whole, padded or not, and inside a
 * longer run of base64 at each of the three places its first byte may fall, without the letters
 * it shares with what is around it.
 */
function base64Forms(text: string): readonly string[] {
  const bytes = Buffer.from(text.toWellFormed(), "utf8");
  if (bytes.byteLength < MIN_BASE64_BYTES) {
    return [];
  }
  const whole = bytes.toString("base64");
  const forms = [whole, whole.replace(/=+$/, ""), bytes.toString("base64url")];
  for (const offset of [0, 1, 2]) {
    const shifted = Buffer.concat([Buffer.alloc(offset), bytes]).toString("base64");
    const inside = shifted.slice(
      Math.ceil((offset * 8) / 6),
      Math.floor(((offset + bytes.byteLength) * 8) / 6),
    );
    forms.push(inside, urlAlphabet(inside));
  }
  return forms;
}

/** What a driver ends a text with that it cut: a tool's input is shown to a length, and no further. */
const CUT_MARK = "\u2026";

/**
 * The code of an agent account's invitation (ADR-0088), or of a sign-in that waits to be
 * approved, where it is written as one: in the address of its guide (`setupHref`) or of its
 * approval (`connectHref`), behind a command's `--code`, and as an answer's `code`. Never by
 * its letters alone, which a task's key has the shape of.
 */
const CODE =
  /((?:\/setup\/|\/connect\/|--code[ =]["']?|\\?"code\\?":\s*\\?"))[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}(?![A-Za-z0-9])/g;
const CODE_BEGUN =
  /(\/setup\/|\/connect\/|--code[ =]["']?|\\?"code\\?":\s*\\?")[A-HJ-NP-Z2-9]{4}-?[A-HJ-NP-Z2-9]{0,3}$/;

/** For each place in a form, how long the longest beginning of the form is that also ends there. */
function bordersOf(form: string): Int32Array {
  const borders = new Int32Array(form.length);
  let matched = 0;
  for (let at = 1; at < form.length; at += 1) {
    while (matched > 0 && form[at] !== form[matched]) {
      matched = borders[matched - 1] ?? 0;
    }
    if (form[at] === form[matched]) {
      matched += 1;
    }
    borders[at] = matched;
  }
  return borders;
}

/** How many characters at the end of a text are the beginning of a form, the whole form never among them. */
function beginningAtEnd(text: string, form: string, borders: Int32Array): number {
  const tail = text.slice(-(form.length - 1));
  let matched = 0;
  for (let at = 0; at < tail.length; at += 1) {
    while (matched > 0 && (matched === form.length || tail[at] !== form[matched])) {
      matched = borders[matched - 1] ?? 0;
    }
    if (tail[at] === form[matched]) {
      matched += 1;
    }
  }
  return matched;
}

/** The forms one value may be in, the longest first, so that a shorter form never tears a longer one. */
export function formsOf(value: string): readonly string[] {
  if (value.length < MIN_LENGTH) {
    return [];
  }
  const forms = [...spelledForms(value), ...base64Forms(value)];
  const escaped = forms.flatMap((form) =>
    form.includes("/") ? [form, form.replaceAll("/", "\\/")] : [form],
  );
  return [...new Set(escaped)].filter((form) => form.length >= MIN_LENGTH);
}

/** What takes the values out of a text, and how long the longest form it looks for is. */
export interface Redactor {
  (text: string): string;
  /** The characters of the longest form looked for: those a credential is known by at the least. */
  readonly longest: number;
}

/**
 * What takes the values out of a text: each form of each value replaced by `[withheld]`. A value
 * of several lines is looked for whole and a line at a time, since a tool prints a key a line at
 * a time. A text cut by anything else than `cutShown` may end inside a value: the beginning of
 * one that it ends in, of four characters or more, is taken out as well. What is a credential by
 * its form is taken out before the values, whatever they are and where there is none. What is
 * left holds nothing the console holds words back for (`secretsIn`), with the same store.
 */
export function redactorOf(values: Iterable<string>): Redactor {
  const kept = [...values];
  const look = lookOver(kept.map((value) => ({ name: "", value })));
  const lookOfForms = lookOver([]);
  const forms = new Set<string>(look.parts);
  for (const value of kept) {
    const whole = value.trim();
    for (const form of formsOf(whole)) {
      forms.add(form);
    }
    const lines = whole.split(/\r?\n/).map((line) => line.trim());
    if (lines.length > 1) {
      // The lines of a key that say nothing of it, its first and its last, stay.
      for (const line of lines) {
        if (line.length >= 16 && !/^-{3,}.*-{3,}$/.test(line)) {
          for (const form of formsOf(line)) {
            forms.add(form);
          }
        }
      }
    }
  }
  const ordered = [...forms].sort((a, b) => b.length - a.length);
  const borders = ordered.map(bordersOf);
  const short = ordered.findIndex((form) => form.length < MIN_FIRST);
  const [long, rest] = short < 0 ? [ordered, []] : [ordered.slice(0, short), ordered.slice(short)];
  const without = (text: string, those: readonly string[]): string =>
    those.reduce((out, form) => (out.includes(form) ? out.replaceAll(form, WITHHELD) : out), text);
  const redact = (text: string): string => {
    // First, over the text as it came, so that a short value never tears one and leaves the
    // rest of it standing, nor the line it begins on the lines it goes on with.
    const known = withoutHeld(lookOfForms, text, WITHHELD).replace(CODE, `$1${WITHHELD}`);
    const looked = withoutHeld(look, without(known, long), WITHHELD);
    let out = without(looked, rest);
    if (out !== looked) {
      out = withoutHeld(look, out, WITHHELD);
    }
    if (out.endsWith(CUT_MARK)) {
      const body = out.slice(0, -CUT_MARK.length);
      const code = CODE_BEGUN.exec(body);
      let most = CREDENTIAL_BEGUN.exec(body)?.[0].length ?? 0;
      if (code !== null) {
        most = code[0].length - (code[1]?.length ?? 0);
      }
      ordered.forEach((form, index) => {
        const held = borders[index];
        if (held !== undefined) {
          most = Math.max(most, beginningAtEnd(body, form, held));
        }
      });
      if (most >= MIN_LENGTH) {
        out = `${body.slice(0, body.length - most)}${WITHHELD}${CUT_MARK}`;
      }
    }
    return out;
  };
  return Object.assign(redact, { longest: Math.max(CREDENTIAL_KNOWN_BY, ordered[0]?.length ?? 0) });
}

/**
 * The most of a text that is looked through for one cut: a text that is values from end to end
 * is cut short of what it could show, and no megabyte is read for a line of four thousand.
 */
export const MAX_CUT_WINDOW = 512 * 1024;

/**
 * A text within `most` characters as a transcript shows it, ended by the mark of a cut where it
 * was longer: the values are taken out first and the text is cut after, so that no part of a
 * value stands at the cut, however short the part and whatever the value's shape. What is
 * looked through is the beginning of the text, as far as the cut and one form beyond it, and
 * further only where taking values out left less than `most` to show: never the whole of a
 * long text. The last characters looked through may be the beginning of a value whose end was
 * not read, so nothing of them is shown; so it is with the end of a text that is itself the
 * beginning of a longer one, kept to a bound by whoever hands it over, which `more` says. A
 * text within `most` that is whole comes through as it is: taking its values out is the caller's.
 */
export function cutShown(redact: Redactor, text: string, most: number, more = false): string {
  if (text.length <= most && !more) {
    return text;
  }
  const beyond = Math.max(0, redact.longest - 1);
  let window = Math.min(text.length, most + beyond);
  for (;;) {
    const out = redact(text.slice(0, window));
    // Read to its end and whole: nothing follows what was looked through.
    const whole = window >= text.length && !more;
    const safe = whole ? out.length : out.length - beyond;
    if (safe >= most) {
      return whole && out.length <= most ? out : `${out.slice(0, most)}${CUT_MARK}`;
    }
    if (whole) {
      // Within the length once its values are out: shown whole.
      return out;
    }
    if (window >= text.length || window >= MAX_CUT_WINDOW) {
      return `${out.slice(0, Math.max(0, safe))}${CUT_MARK}`;
    }
    window = Math.min(text.length, MAX_CUT_WINDOW, window * 2);
  }
}

/**
 * The end of a text within `most` characters as a transcript shows it, begun by the mark of a
 * cut where it was longer: what a process wrote last, which says why it ended. As `cutShown`,
 * from the other side: the values are taken out of the end of the text first, as far back as
 * the cut and one form before it, and the text is cut after, so that no part of a value stands
 * at the cut. The first characters looked through may be the end of a value whose beginning
 * was not read, so nothing of them is shown; so it is with the beginning of a text that is
 * itself the end of a longer one, kept to a bound by whoever hands it over, which `more` says.
 * A text within `most` that is whole comes through as it is: taking its values out is the
 * caller's.
 */
export function cutShownEnd(redact: Redactor, text: string, most: number, more = false): string {
  if (text.length <= most && !more) {
    return text;
  }
  const beyond = Math.max(0, redact.longest - 1);
  let window = Math.min(text.length, most + beyond);
  for (;;) {
    const out = redact(text.slice(text.length - window));
    // Read from its beginning and whole: nothing comes before what was looked through.
    const whole = window >= text.length && !more;
    const safe = whole ? out.length : out.length - beyond;
    if (safe >= most) {
      return whole && out.length <= most ? out : `${CUT_MARK}${out.slice(out.length - most)}`;
    }
    if (whole) {
      // Within the length once its values are out: shown whole.
      return out;
    }
    if (window >= text.length || window >= MAX_CUT_WINDOW) {
      return `${CUT_MARK}${out.slice(out.length - Math.max(0, safe))}`;
    }
    window = Math.min(text.length, MAX_CUT_WINDOW, window * 2);
  }
}
