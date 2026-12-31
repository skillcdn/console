// What `--json` prints where the command puts the answer together itself (docs/specs/cli.md,
// ADR-0340). Most of what `--json` prints is what the console answered, held to the snapshot of
// the REST API; what is composed here passed no schema, so its keys stand in one table, are held
// to it where each answer is made, by the compiler, and are recorded in `surface/answers.txt`.

/** That the keys of what the console answered come first, and that the keys after are beside them. */
const THEIRS = "...";

/**
 * The keys of each answer the command composes, by the form that prints it. One that ends in `?`
 * is left out where there is nothing to say; with `...` the answer is the console's own and
 * carries the keys named beside it. What such an answer holds that the command puts together as
 * well, a login in a list say, has a line of its own behind the form's.
 */
export const COMPOSED_ANSWERS = {
  "console logins": ["default", "logins", "waiting?"],
  "console logins, one of logins": ["url", "account", "agent", "self", "since", "default"],
  "console logins, one of waiting": ["url", "code", "expiresAt", "self"],
  "console whoami": [
    THEIRS,
    "project",
    "projectName",
    "projectArchived",
    "projectSource",
    "onlyProject",
    "command",
  ],
  "console whoami, its command": ["version", "install"],
  "console rules": [THEIRS, "mark"],
  "console take": ["run", "task", "decisions", "comments", "rules"],
  "console take, its rules": ["workspace", "project", "plugins", "mark"],
  "console task": ["task", "decisions", "runs", "comments", "follow"],
  "console task new --take": ["written", "run", "task", "decisions", "comments", "rules"],
  "console task new --take, written and not taken": ["written", "run?"],
  "console task archive --goal": ["archived"],
  "console goal": ["goal", "tasks"],
  "console file": ["id", "name", "contentType", "size", "path", "preview?", "reason?"],
  "console skills and console skill, a read of the pack": [THEIRS, "read"],
  "console plugin <key> close-notice": ["closed", "items"],
  "console plugin <key> secret": ["name", "key?", "set"],
  "console secret --copy": ["copied", "code?", "seconds", "host?"],
  "console secret --decline": ["left"],
  "console secret --remove": ["removed"],
  "console agent <handle>": [THEIRS, "listens?", "writers?", "conversation?", "wakes?"],
  "console agent <handle> --avatar": ["handle", "file", "pixels", "bytes"],
  "console agent hear": ["writers", "revision"],
  "console agent invite": ["handle", "invitation", "file"],
  "console agent invite --revoke": ["handle", "revoked"],
  "console agent messages": ["key", "parts"],
  "console agent messages and console agent say, one part of what was written": ["says?", "words?"],
  "console agent say, sent": [
    "key",
    "sent",
    "message",
    "parts?",
    "place?",
    "to?",
    "notes?",
    "crossed?",
    "taken?",
    "stale?",
  ],
  "console agent say, not sent for what was written since": [
    "key",
    "sent",
    "since",
    "seen",
    "stale?",
  ],
  "console agent say, sent in part": [
    "key",
    "sent",
    "why",
    "unknown?",
    "stands",
    "notes?",
    "crossed?",
    "taken?",
    "stale?",
  ],
  "console agent say, sent in part, its stands": [
    "parts",
    "of",
    "seen",
    "place",
    "chars?",
    "otherwise?",
    "kept",
    "under?",
    "still?",
  ],
  "console agent move": ["handle", "move", "moved"],
  "console agent move --prepare": ["to", "asked", "left", "repository", "consoles"],
  "console agent move --prepare, one of left": ["what", "looked", "found?", "missed?"],
  "console agent secret --remove": ["handle", "removed"],
  "console agent secret --revoke": ["handle", "revoked"],
  "console agent setup": ["setup", "guide"],
  "console agent setup, its guide": ["title", "about", "expiresAt", "sections"],
  "console agent setup, a section of its guide": ["key", "who", "title", "about", "line?", "steps"],
  "console agent setup, a step of a section": ["title", "body"],
  "console agent signals": [THEIRS, "kept?"],
  "console agent signals me --files": ["signal", "files"],
  "console agent signals me --files, one of files": ["id", "name", "contentType", "size", "path"],
  "console agent wake <handle> --cancel": ["handle", "cancelled", "waiting?"],
  "console agent wake me --cancel": ["cancelled", "waiting?"],
  "console desk": ["directory", "written", "kept", "web", "next"],
  "console desk, its web": ["directory", "written", "version"],
  "console desk check": ["directory", "found", "collections", "problems", "notes"],
  "console desk check, one of collections": ["key", "items", "uses", "metricRows"],
  "console desk check, one of problems or notes": ["file", "problem"],
  "console category remove": ["removed"],
  "console member remove": ["removed"],
  "console person erase --writer": [
    "words",
    "counts",
    "signals",
    "events",
    "monthsAway",
    "textsLeft",
  ],
  "console person remove": ["removed"],
  "console team remove": ["removed"],
} as const satisfies Readonly<Record<string, readonly string[]>>;

type Answers = typeof COMPOSED_ANSWERS;
type Said<F extends keyof Answers> = Exclude<Answers[F][number], typeof THEIRS>;
type Named<K> = K extends `${infer Name}?` ? Name : K;
type Always<F extends keyof Answers> = Exclude<Said<F>, `${string}?`>;
type Sometimes<F extends keyof Answers> = Named<Extract<Said<F>, `${string}?`>>;

/** What JSON keeps a key for: `undefined` takes the key with it. */
type Value = NonNullable<unknown> | null;
type Shape<F extends keyof Answers> = { readonly [K in Always<F>]: Value } & {
  readonly [K in Sometimes<F> & string]?: Value | undefined;
};
/** The keys of a value, those of each form it may have. */
type KeysOf<V> = V extends unknown ? keyof V : never;
/** No key beside those of the table: one more is an addition to write down there first. */
type NoOther<F extends keyof Answers, V> = {
  readonly [K in Exclude<KeysOf<V>, Named<Said<F>>>]: never;
};

/** The answers that are the console's with keys beside them, and those of the command alone. */
type JoinedForm = {
  [F in keyof Answers]: typeof THEIRS extends Answers[F][number] ? F : never;
}[keyof Answers];
type OwnForm = Exclude<keyof Answers, JoinedForm>;

/** An answer the command puts together, held to the keys the table has for its form. */
export function own<F extends OwnForm, V extends Shape<F>>(_form: F, answer: V & NoOther<F, V>): V {
  return answer;
}

/** What the console answered, with the keys the command puts beside it, which the table names. */
export function joined<F extends JoinedForm, V extends Shape<F>>(
  _form: F,
  theirs: object,
  beside: V & NoOther<F, V>,
): unknown {
  return { ...theirs, ...beside };
}
