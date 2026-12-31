// What of a text is a secret for certain (ADR-0398): a value an agent account's store keeps, as
// it is kept, and what its form alone says to be a credential. Nothing here is guessed: no word
// is on a list, nothing is weighed, and what a sentence, a name, an address or a short id may
// look like is no form of this file. The one rule for "written by nobody by chance" is how often
// a text changes between small letters, capitals and digits (`mixOf`): it says which values of a
// store are looked for, and tells a token from a placeholder of one. Where a value may be an
// ordinary word as well, it is missed rather than held: a word held costs its writer a turn.
//
// One look (`lookOver`) says where in a text they stand. The console holds words back by it, and
// the runner takes secrets out of what leaves the machine by it (`redact.ts`), so that nothing
// the runner cleaned is held back after.

/** The fewest characters a value is looked for by. */
const MIN_PART = 12;
/** The most: a longer part of one is looked for by its end, where a signed token is its own and no other's. */
const MAX_PART = 64;
/** The fewest of letters of one case with digits, since a machine and a resource are named so: `DESKTOP-7K2J9QX`. */
const MIN_OF_ONE_CASE = 20;
/** The fewest hexadecimal digits: an id is shorter, and a UUID is parted. A key, a commit and a digest are as long. */
const MIN_HEX = 32;

/** A stretch of one kind of character: a word with its capital, capitals, a number. */
const STRETCH = /[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+/g;
/** A letter or two by themselves, which no word is. */
const isBit = (stretch = ""): boolean => stretch.length < 3 && /^[A-Za-z]/.test(stretch);

/** How often a text changes from one kind of character to another within a word, and how often beside a letter or two alone. */
function mixOf(text: string): { readonly changes: number; readonly atBits: number } {
  let changes = 0;
  let atBits = 0;
  for (const word of text.match(/[A-Za-z0-9]+/g) ?? []) {
    const stretches = word.match(STRETCH) ?? [];
    changes += stretches.length - 1;
    for (let at = 1; at < stretches.length; at += 1) {
      atBits += isBit(stretches[at - 1]) || isBit(stretches[at]) ? 1 : 0;
    }
  }
  return { changes, atBits };
}

/**
 * Whether a run of characters is mixed as no name is, however long: `projectOwnerId` changes
 * twice, `createS3BlobStore` four times, and hardly beside a letter or two. Of the 12,800 words
 * and names of this repository and of the types it builds with some fifteen do, `readUInt16LE`.
 */
function isMixed(run: string): boolean {
  if (run.length < MIN_PART) {
    return false;
  }
  const { changes, atBits } = mixOf(run);
  const bothCases = /[a-z]/.test(run) && /[A-Z]/.test(run);
  if (!/\d/.test(run)) {
    return bothCases && atBits >= 5;
  }
  if (bothCases) {
    return changes >= 4 && atBits >= 3;
  }
  return changes >= 4 && run.length >= (/^[A-Fa-f\d]+$/.test(run) ? MIN_HEX : MIN_OF_ONE_CASE);
}

/** What stands behind a maker's own word, where only a placeholder is to be told from a token. */
const isDrawn = (found: string): boolean => mixOf(found).changes >= 3;

/** A host, with what stands for any ahead of it, the dot of its root and its port: some are drawn by a machine, and none is a secret. */
const HOST = String.raw`(?:\*\.)?(?:[a-z0-9_-]+\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]+)\.?(?::\d+)?`;
const IS_HOST = new RegExp(`^${HOST}$`, "i");
/** Mail addresses in a word, the name ahead of the `@` with them; never `<token>@<host>/<path>` of an address that signs in. */
const MAIL = /(?<=^(?:mailto:)?|[<([{=,;|])[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,24}(?!\.?[\w@:/-])/gi;

/** A text with a blank for each mail address in it. */
const withoutMail = (text: string): string => (text.includes("@") ? text.replace(MAIL, " ") : text);

/** One between two characters or at the end, where a version (`^1.10.0`), a variable (`$BASE_URL`) and a pattern of files have none. */
const HAS_SIGN = /[A-Za-z0-9][!$%^*]+[A-Za-z0-9]|[A-Za-z0-9][!$^]+$/;

/** Characters of one kind next to each other: small letters, capitals, digits, signs. */
const KIND = /[a-z]+|[A-Z]+|\d+|[^A-Za-z\d]+/g;
/** A sign no name is put together with. */
const NO_NAMES_SIGN = /[^A-Za-z\d./_:-]/g;
/** A sign no list and no setting is written with besides: `HOURS=09:00-18:00,Mon-Fri`. */
const NO_LISTS_SIGN = /[^A-Za-z\d./_:,;=-]/;
/** What a pattern, a template and a call are written with, whose signs stand as close: `[A-Za-z0-9]`, `\d+`, `${name}`, `f()`. */
const OF_A_PROGRAM = /A-Z|a-z|0-9|\\[bdsw][+*?{)\]\\]|[$#]\{|\{\{|\(\)/;

/**
 * Whether a program drew it with signs among its letters of both cases and its digits: hardly two
 * of a kind stand next to each other, and two of the signs at the least are of no name, one of
 * them of no list either.
 */
function isDrawnWithSigns(word: string): boolean {
  const kinds = word.match(KIND)?.length ?? 0;
  const signs = new Set(word.match(NO_NAMES_SIGN)).size;
  return (
    word.length >= MIN_PART &&
    /^[!-~]+$/.test(word) &&
    /[a-z]/.test(word) &&
    /[A-Z]/.test(word) &&
    signs >= (/\d/.test(word) ? 2 : 3) &&
    NO_LISTS_SIGN.test(word) &&
    word.length <= 1.7 * kinds &&
    !OF_A_PROGRAM.test(word)
  );
}

/** Whether a part reads as a password: letters, digits and a sign, as somebody chooses one, or as a program draws one. */
const isPassword = (part: string): boolean =>
  (part.length >= MIN_PART &&
    /[A-Za-z]/.test(part) &&
    /\d/.test(part) &&
    !/[/\\]/.test(part) &&
    HAS_SIGN.test(part)) ||
  isDrawnWithSigns(part);

/** A part of an address as it reads: what is written `%EC%9A%B4` there is a letter of a word. */
const asRead = (part: string): string =>
  part.replace(/(?:%[0-9A-Fa-f]{2})+/g, (written) => {
    try {
      return decodeURIComponent(written);
    } catch {
      return " ".repeat(written.length);
    }
  });

/** What stands between the runs a part is judged by: the signs names are put together with, and letters no key is drawn from. */
const BETWEEN_RUNS = /[-_./:\s\u0080-\uffff]+/;

/** Whether a part of a value is looked for: by its runs, each for itself, or as a password is. */
function isTelling(part: string): boolean {
  if (part.length < MIN_PART) {
    return false;
  }
  const read = withoutMail(asRead(part));
  return !IS_HOST.test(read) && (read.split(BETWEEN_RUNS).some(isMixed) || isPassword(read));
}

/** The breaks of a text's lines, with what indents and quotes the next. It begins where blanks do, so that a line of blanks is gone through once. */
const LINE_BREAK = /(?<![ \t])[ \t]*(?:\\?(?:\r?\n|\r)|\\[nr])[ \t>]*/g;

/** What stands around the values of a text of several, a file of settings, an address, a key as JSON. */
const BETWEEN_WORDS = /[\s"'`]+|\\[nrt]/;
const BETWEEN_PARTS = /[/\\:@?&=,;|(){}[\]<>]+/;

/** What a setting's value stands behind and between: `PASSWORD="`. */
const SETTING = /^[A-Za-z_][\w.-]*[=:](?=.)/;
/** Of these, a name as somebody writes one, `NO_PROXY=` or `AllowedIPs=`, where a drawn password may begin with any: `aB3=`. */
const NAMED = /^(?:[A-Z][A-Z\d_]*|[a-z][a-z\d_.-]*|[A-Za-z_-]+)[=:]/;
const QUOTED = /^(["'`])(.*)\1[,;]?$/s;

/** The texts a value is: itself, or the strings in it where it is JSON, as some services keep a sign-in. */
function textsOf(value: string): readonly string[] {
  if (!/^\s*[{[]/.test(value)) {
    return [value];
  }
  const texts: string[] = [];
  try {
    JSON.parse(value, (_key, one: unknown) => {
      if (typeof one === "string") {
        texts.push(one);
      }
      return one;
    });
    return texts;
  } catch {
    return [value];
  }
}

/** The parts that tell of a word between two blanks: those between the signs an address is parted by, or the word whole where it is a password with such signs in it. */
function partsOf(word: string): readonly string[] {
  const read = word.split(BETWEEN_WORDS).map(withoutMail);
  const within = read.flatMap((one) => one.split(BETWEEN_PARTS).filter(isTelling));
  if (within.length > 0 || word.includes("://")) {
    return within;
  }
  // Without the setting's name ahead of it, and the quotation marks around it: a name in
  // capitals and a list in small letters would read as a password together. With it only where
  // it is no name.
  const value = word.replace(SETTING, "");
  return (NAMED.test(word) ? [value] : [value, word])
    .map((one) => one.replace(QUOTED, "$2"))
    .filter((one) => withoutMail(one) === one && isPassword(asRead(one)))
    .slice(0, 1);
}

/** What a value is looked for by, and the longer part it is of, where it begins in that. */
interface Telling {
  readonly part: string;
  readonly of: string;
  readonly from: number;
}

/** A part as it is looked for: a long one by the last characters of it that tell, not at all where none do. */
function lookedFor(word: string): readonly Telling[] {
  let begins = Math.max(0, word.length - MAX_PART);
  while (begins > 0 && !isTelling(word.slice(begins, begins + MAX_PART))) {
    begins = Math.max(0, begins - MAX_PART / 2);
  }
  const cut = word.slice(begins, begins + MAX_PART);
  if (cut !== word && !isTelling(cut)) {
    return [];
  }
  // As it stands in a text whose lines are joined, where a backslash and an `n` are a break too.
  const joined = (text: string): string => text.replace(LINE_BREAK, "").replace(/^>+|\\+$/g, "");
  const asJson = (text: string): string => JSON.stringify(text).slice(1, -1);
  // As it is, and as JSON spells it: a password with a quotation mark in it, in a file of settings.
  const spelled = /["\\]/.test(word) ? [joined, (text: string) => joined(asJson(text))] : [joined];
  return spelled.flatMap((spell) => {
    const [part, of] = [spell(cut), spell(word)];
    return part.length < MIN_PART ? [] : [{ part, of, from: Math.max(0, of.lastIndexOf(part)) }];
  });
}

const tellingOf = (value: string): readonly Telling[] =>
  [...new Set(textsOf(value).flatMap((text) => text.split(/\s+/).flatMap(partsOf)))].flatMap(
    lookedFor,
  );

/**
 * The parts a secret's value is looked for by: long and mixed enough that no sentence holds one
 * by chance. A token is its own part; an address with a key in it, a file of settings and a
 * private key are known by the parts of them that tell, so that a value written in pieces, or a
 * line of it alone, is known too. None for a value nothing of which tells: `true`, a port, a
 * name, a host, a mail address, a path, a UUID, words.
 */
export const tellingParts = (value: string): readonly string[] => [
  ...new Set(tellingOf(value).map(({ part }) => part)),
];

/** What a credential is by its form alone. */
interface CredentialForm {
  /** What it is named by where one is let through: spelled as a secret's name is. */
  readonly name: string;
  /** What it is called in a sentence. */
  readonly what: string;
  readonly shape: RegExp;
  /** What the shape does not say: that it is no placeholder of one. */
  readonly holds: (found: string) => boolean;
  /** Whether a name may end as it begins: `task-admin-`, `linuxapp-7`. */
  readonly endsNames?: boolean;
}

/** A Discord bot's token begins with its application's id, in base64. */
const namesAnApplication = (found: string): boolean =>
  /^\d{17,20}$/.test(Buffer.from(found.split(".")[0] ?? "", "base64url").toString("latin1"));

/**
 * Where a credential may begin: not in the middle of a word, `sk-admin-` of `task-admin-pages`.
 * A letter that ends what a tool writes for a line's end, a colour or a sign is of no word.
 */
const STARTS = String.raw`(?:(?<![A-Za-z0-9])|(?<=\\[nrt]|\\u[0-9A-Fa-f]{4}|\\x[0-9A-Fa-f]{2}|%[0-9A-Fa-f]{2}|\[[0-9;]{0,20}m))`;

/** What stands between two lines of a key: the line's end, as it is or as JSON spells it, and a quotation's mark. */
const LINE = String.raw`(?:\s|\\[nr]|>){0,200}`;
// Every repetition has an end, here and in the forms below, since one without fills the stack
// over a run of some megabytes. No key is as long, and a longer run is held by its beginning.
const PRIVATE_KEY = new RegExp(
  "-----BEGIN (?:[A-Z0-9]{1,20} ){0,6}PRIVATE KEY(?: BLOCK)?-----" +
    // The lines ahead of a key's body, of a key under a passphrase, and the body.
    `(?:${LINE}${String.raw`(?:[A-Za-z][A-Za-z0-9-]{1,30}: [^\n\\]{1,100}|[A-Za-z0-9+/=]{16,1024})){1,2000}`}` +
    `(?:${LINE}[A-Za-z0-9+/=]{1,15})?(?:${LINE}-----END [A-Z0-9 ]{1,60}-----)?`,
);

/**
 * A sign-in of a console: a token of a person's agent, a session of the pages or of a command, the
 * secret a connection is claimed with. `cns_`, a letter for what it is, and 32 random bytes in the
 * base64 of a URL, as the console makes every one (a test of the app holds the two together).
 */
const CONSOLE_SIGN_IN = /cns_[a-z]_[A-Za-z0-9_-]{43}/;

/** Whether a text is a sign-in of a console, this one or another, and nothing beside it. */
export const readsAsSignIn = (text: string): boolean =>
  new RegExp(`^${CONSOLE_SIGN_IN.source}$`).test(text);

/**
 * The credentials that are certain by their form, and no others: what signs in to this console,
 * a private key, and the tokens whose makers begin them with a word of their own, at the git
 * hosts, the clouds and the messengers accounts work with and at the products they run on. An
 * id, a public key and a key for a page (a cloud's access key id, a client id) are none.
 */
const CREDENTIAL_FORMS: readonly (CredentialForm & {
  /** The same in the middle of a word too, where no name ends so, for whoever takes one out: too much taken out holds nobody up. */
  readonly anywhere: RegExp;
})[] = [
  {
    name: "console-token",
    what: "a sign-in of a console",
    shape: CONSOLE_SIGN_IN,
    holds: isDrawn,
  },
  { name: "private-key", what: "a private key", shape: PRIVATE_KEY, holds: isDrawn },
  {
    name: "github-token",
    what: "a GitHub token",
    shape: /gh[opru]_[A-Za-z0-9]{36}|ghs_[A-Za-z0-9._-]{36,4096}|github_pat_[A-Za-z0-9_]{82}/,
    holds: isDrawn,
  },
  {
    name: "gitlab-token",
    what: "a GitLab token",
    shape:
      /gl(?:pat|dt|rtr?|cbt|ptt|oas|soat|agent)-[A-Za-z0-9_-]{20,4096}(?:\.[0-9a-z]{2,9}){0,4}/,
    holds: isDrawn,
  },
  {
    name: "slack-token",
    what: "a Slack token",
    shape: /(?:(?:xoxe\.)?xox[abeoprs]|xapp-\d)-[A-Za-z0-9-]{24,4096}/,
    holds: isDrawn,
    endsNames: true,
  },
  {
    name: "discord-token",
    what: "a Discord bot's token",
    shape: /[MNO][A-Za-z0-9_-]{22,27}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}/,
    holds: namesAnApplication,
  },
  {
    name: "cloudflare-token",
    what: "a Cloudflare token",
    shape: /cf(?:k|ut|at|ast)_[A-Za-z0-9]{40,4096}/,
    holds: isDrawn,
  },
  {
    name: "digitalocean-token",
    what: "a DigitalOcean token",
    shape: /do[opr]_v1_[a-f0-9]{64}/,
    holds: isDrawn,
  },
  {
    name: "claude-key",
    what: "a key of Claude",
    shape: /sk-ant-[a-z]{2,8}\d{2}-[A-Za-z0-9_-]{80,4096}/,
    holds: isDrawn,
  },
  {
    name: "openai-key",
    what: "a key of OpenAI",
    shape: /sk-(?:proj|svcacct|admin)-[A-Za-z0-9_-]{40,4096}/,
    holds: isDrawn,
    endsNames: true,
  },
].map((form: CredentialForm) => {
  const shape = new RegExp(`${STARTS}(?:${form.shape.source})`, "g");
  return { ...form, shape, anywhere: form.endsNames ? shape : new RegExp(form.shape.source, "g") };
});

/** The characters by which each of the forms is known, for whoever cuts a text that may hold one. */
export const CREDENTIAL_KNOWN_BY = 96;

/** How each of them begins that begins with a word of its maker's. */
const BEGINNING =
  "(?:cns_[a-z]_|gh[oprsu]_|github_pat_|gl(?:pat|dt|rtr?|cbt|ptt|oas|soat|agent)-|(?:(?:xoxe\\.)?xox[abeoprs]|xapp-\\d)-|cf(?:k|ut|at|ast)_|do[opr]_v1_|sk-(?:ant|proj|svcacct|admin)-)";

/** What one of them ends as where a text was cut inside it, before its form was whole: within `CREDENTIAL_KNOWN_BY`. The console's own is known wherever it begins. */
export const CREDENTIAL_BEGUN = new RegExp(
  `(?:${STARTS}${BEGINNING}|cns_[a-z]_)[A-Za-z0-9._-]{1,96}$`,
);

/** A secret a text holds: by its name in the store, or by what its form says it is; never the value. */
export interface SecretFound {
  /** What it is let through by: the name of the store's, or of the form. */
  readonly name: string;
  /** What it is called in a sentence that names it. */
  readonly what: string;
}

/** The secrets a text holds as a refusal says them: `your secret mail.password and a GitHub token`. */
export const secretsSaid = (found: readonly Pick<SecretFound, "what">[]): string => {
  const what = found.map((one) => one.what);
  return [what.slice(0, -1).join(", "), what.at(-1)].filter((part) => part !== "").join(" and ");
};

/** The flags of the command that let them through, as a refusal hands them over (`SECRET_HEADER`). */
export const secretFlags = (found: readonly Pick<SecretFound, "name">[]): string =>
  found.map(({ name }) => `--secret ${name}`).join(" ");

/** How a Discord bot's token begins: six digits in base64. Of the lines a longer token goes on with, one in twenty begins with an `M`, an `N` or an `O`. */
const DIGITS = "(?:[MNO][DTjz][AEIMQUYcgk][w-z0-5]){2}";

/**
 * A credential at the beginning of a line, or the name of a setting, which is none of the word
 * the line before ends with: a token of no certain length ends ahead of the next variable.
 */
const BEGINS_LINE = new RegExp(
  String.raw`${BEGINNING}|-----BEGIN |${DIGITS}|[A-Za-z_]\w{0,80}=|[a-z_-]{1,80}: `,
  "y",
);

/** Every part is found by this many characters of it, at one of five places next to each other. */
const HEAD = 8;
const STEP = MIN_PART - HEAD + 1;
/** As many parts at the most are told apart where a text holds what they have in common. */
const MANY = 4;

/** Where something stands in a text. */
interface Place {
  from: number;
  to: number;
}

/** What is in a text: where each value of a store stands, by its name, and each credential by its form. */
interface Held {
  readonly kept: ReadonlyMap<string, readonly Place[]>;
  readonly forms: ReadonlyMap<CredentialForm, readonly Place[]>;
}

/** The look over a text for the secrets of one store. */
export interface Look {
  /** Where they stand; with `anywhere`, a credential in the middle of a word too. */
  (text: string, anywhere?: boolean): Held;
  /** The parts its values are looked for by, a long one whole, for whoever takes out the beginning of one as well. */
  readonly parts: ReadonlySet<string>;
}

/**
 * Where in a text what is found in it with its lines joined stands. The breaks are gone through
 * a second time for that alone, and only where something was found, so that a text of nothing
 * but breaks costs no room. `stays` says of a break, by where the next line begins, that one
 * character of it is left.
 */
function placed(text: string, places: readonly Place[], stays: (next: number) => boolean): void {
  /** The characters asked for, each the first of a place or its last, by where they stand with the lines joined. */
  const ends = places
    .flatMap((place) => [
      { at: place.from, put: (at: number) => (place.from = at) },
      { at: place.to - 1, put: (at: number) => (place.to = at + 1) },
    ])
    .sort((one, other) => one.at - other.at);
  let gone = 0;
  let next = 0;
  LINE_BREAK.lastIndex = 0;
  while (next < ends.length) {
    const gap = LINE_BREAK.exec(text);
    const to = gap === null ? text.length : gap.index;
    for (; next < ends.length; next += 1) {
      const end = ends[next];
      if (end === undefined || end.at + gone >= to) {
        break;
      }
      end.put(end.at + gone);
    }
    if (gap === null) {
      break;
    }
    gone += gap[0].length - (stays(gap.index + gap[0].length) ? 1 : 0);
  }
  LINE_BREAK.lastIndex = 0;
}

/**
 * The look for the values of a store and for what is a credential by its form alone. It goes
 * through a text once however many values there are: at every fifth place eight characters are
 * looked up among those the parts are known by, each part by its first that not many others
 * share. A part all of which many share is not looked for: no value that was drawn is one, and
 * a store made of such could hold a process up for minutes.
 */
export function lookOver(store: Iterable<{ readonly name: string; readonly value: string }>): Look {
  const heads = new Map<string, { telling: Telling; at: number; name: string }[]>();
  const parts = new Set<string>();
  for (const { name, value } of store) {
    for (const telling of tellingOf(value)) {
      const { part } = telling;
      parts.add(telling.of);
      for (let from = 0; from + MIN_PART <= part.length; from += STEP) {
        const places = Array.from({ length: STEP }, (_, index) => from + index);
        const headAt = (at: number): string => part.slice(at, at + HEAD);
        if (places.every((at) => (heads.get(headAt(at))?.length ?? 0) < MANY)) {
          for (const at of places) {
            const those = heads.get(headAt(at));
            if (those === undefined) {
              heads.set(headAt(at), [{ telling, at, name }]);
            } else {
              those.push({ telling, at, name });
            }
          }
          break;
        }
      }
    }
  }

  /** The values in a text whose lines are joined: each with as much of the long part it is of as stands around it. */
  const keptIn = (text: string): ReadonlyMap<string, Place[]> => {
    const kept = new Map<string, Place[]>();
    for (let from = 0; heads.size > 0 && from + HEAD <= text.length; from += STEP) {
      for (const { telling, at, name } of heads.get(text.slice(from, from + HEAD)) ?? []) {
        const { part, of, from: within } = telling;
        const start = from - at;
        if (start < 0) {
          continue;
        }
        const those = kept.get(name) ?? [];
        const last = those.at(-1);
        const place = { from: start, to: start + part.length };
        // What was found is not gone over again: a text may be one value from end to end.
        if (last !== undefined && last.from <= place.from && place.to <= last.to) {
          continue;
        }
        if (!text.startsWith(part, start)) {
          continue;
        }
        const least = last === undefined ? 0 : Math.min(last.to, start);
        for (let one = within - 1; one >= 0 && place.from > least; one -= 1, place.from -= 1) {
          if (text[place.from - 1] !== of[one]) {
            break;
          }
        }
        for (let one = within + part.length; one < of.length; one += 1, place.to += 1) {
          if (text[place.to] !== of[one]) {
            break;
          }
        }
        if (last !== undefined && place.from <= last.to) {
          last.from = Math.min(last.from, place.from);
          last.to = Math.max(last.to, place.to);
        } else {
          those.push(place);
          kept.set(name, those);
        }
      }
    }
    return kept;
  };

  const look = (text: string, anywhere = false): Held => {
    // Its lines joined, so that what is broken over two of them is read whole: all of them for a
    // value, and for a credential all but one ahead of what may be the next, or a setting.
    const kept = keptIn(text.replace(LINE_BREAK, ""));
    const begins = (next: number): boolean => {
      BEGINS_LINE.lastIndex = next;
      return BEGINS_LINE.test(text);
    };
    const words = text.replace(LINE_BREAK, (gap, at: number) =>
      begins(at + gap.length) ? "\n" : "",
    );
    const forms = new Map<CredentialForm, Place[]>();
    for (const form of CREDENTIAL_FORMS) {
      const places: Place[] = [];
      // Both, since what is found in the middle of a word may be no credential and hold one.
      for (const shape of new Set(anywhere ? [form.anywhere, form.shape] : [form.shape])) {
        for (const found of words.matchAll(shape)) {
          if (form.holds(found[0])) {
            places.push({ from: found.index, to: found.index + found[0].length });
          }
        }
      }
      if (places.length > 0) {
        forms.set(form, places);
      }
    }
    placed(text, [...kept.values()].flat(), () => false);
    placed(text, [...forms.values()].flat(), begins);
    return { kept, forms };
  };

  return Object.assign(look, { parts });
}

/** How often a text is gone over: what is left once a secret is out of it is hardly ever another. */
const MAX_ROUNDS = 10;

/** A text with everything in it that a look finds replaced by a mark, until it finds nothing more; nothing but the mark where that has no end. */
export function withoutHeld(look: Look, text: string, mark: string): string {
  let out = text;
  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const { kept, forms } = look(out, true);
    const places = [...kept.values(), ...forms.values()]
      .flat()
      .sort((one, other) => one.from - other.from);
    if (places.length === 0) {
      return out;
    }
    let left = "";
    let to = 0;
    for (const place of places) {
      if (place.from >= to) {
        left += out.slice(to, place.from) + mark;
      }
      to = Math.max(to, place.to);
    }
    out = left + out.slice(to);
  }
  return mark;
}

/** The secrets a text holds, each once: values of the store first, in the store's order. */
export function secretsIn(
  text: string,
  store: readonly { readonly name: string; readonly value: string }[] = [],
): readonly SecretFound[] {
  const { kept, forms } = lookOver(store)(text);
  const values = [...kept.values()].flat().sort((one, other) => one.from - other.from);
  // A value of the store is said by its name there alone, whatever its form says besides: where
  // the credential begins in one, or one is a line of the key.
  const isAnyNew = (form: CredentialForm, places: readonly Place[]): boolean => {
    let next = 0;
    let reached = 0;
    return places.some(({ from, to }) => {
      const until = form.name === "private-key" ? to - 1 : from;
      for (; (values[next]?.from ?? Number.POSITIVE_INFINITY) <= until; next += 1) {
        reached = Math.max(reached, values[next]?.to ?? 0);
      }
      return reached <= from;
    });
  };
  return [
    ...store
      .filter(({ name }) => kept.has(name))
      .map(({ name }) => ({ name, what: `your secret ${name}` })),
    ...[...forms]
      .filter(([form, places]) => isAnyNew(form, places))
      .map(([{ name, what }]) => ({ name, what })),
  ];
}
