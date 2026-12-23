import type { SecretSeal, WithholdOutcome } from "./context.js";
import { PluginRefusal } from "./refusals.js";

// What a plugin names of an outbound answer for the console to keep from it
// (docs/specs/plugins/outbound-requests-and-secrets.md, "Outbound requests and secrets",
// `ctx.fetch`; ADR-0264), and the path `seal` and `withhold` name a value by. Pure, and one code
// for the console and for the context a plugin's own tests run against, so that what a test proves
// of a path is what the console does with it.

/** A path into an answer's JSON, as `$.a.b.0.c` spells one: the keys and indexes it names. */
export const ANSWER_PATH = /^\$(?:\.[A-Za-z0-9_-]+)+$/;

/** What the plugin reads where the console withheld a value of an answer. */
export const WITHHELD_MARK = "[withheld]";

/** How many values of its answer one request may name to withhold. */
export const WITHHOLD_PER_REQUEST = 5;

/**
 * The first console that withholds. One before it reads past `withhold` and hands the plugin the
 * answer whole, the values named in it, so a plugin that names `withhold` runs on none of them
 * (ADR-0273).
 */
export const WITHHOLD_SINCE = "0.7.0";

/**
 * Whether built code names `withhold` as `ctx.fetch`'s `init` takes it: a key of an object, as
 * written, quoted or short for a variable of the name, or a property set or named by a string.
 * Read as text, as `console-plugin check` reads a server module for what the host refuses: what
 * a plugin spells another way is its own to answer for, since withholding is its own care.
 */
export function namesWithhold(source: string): boolean {
  return /[{,]\s*["'`]?withhold["'`]?\s*[:,}]|\.withhold\s*=(?!=)|\[\s*["'`]withhold["'`]\s*\]/.test(
    source,
  );
}

/**
 * The value at a path in parsed JSON, or nothing where the path leads nowhere: a key the answer
 * holds itself, never one every object inherits (`$.constructor`).
 */
export function readAnswerPath(value: unknown, path: string): unknown {
  if (!ANSWER_PATH.test(path)) {
    throw new PluginRefusal("plugin.invalid_args", `${path} is not a path as $.a.b spells one`);
  }
  let current: unknown = value;
  for (const step of path.slice(2).split(".")) {
    if (Array.isArray(current)) {
      const index = Number(step);
      current = Number.isInteger(index) && index >= 0 ? current[index] : undefined;
    } else if (typeof current === "object" && current !== null) {
      current = Object.hasOwn(current, step)
        ? (current as Record<string, unknown>)[step]
        : undefined;
    } else {
      return undefined;
    }
  }
  return current;
}

/**
 * Puts a mark where a path leads in parsed JSON, in place: for a path `readAnswerPath` found a
 * value at, and nothing where the way there is no object or array any more, as where a path above
 * it was marked first.
 */
export function markAnswerPath(value: unknown, path: string, mark: string): void {
  const steps = path.slice(2).split(".");
  const last = steps.pop();
  let current: unknown = value;
  for (const step of steps) {
    if (Array.isArray(current)) {
      current = current[Number(step)];
    } else if (typeof current === "object" && current !== null) {
      current = (current as Record<string, unknown>)[step];
    } else {
      return;
    }
  }
  if (last === undefined) {
    return;
  }
  if (Array.isArray(current)) {
    current[Number(last)] = mark;
  } else if (typeof current === "object" && current !== null) {
    (current as Record<string, unknown>)[last] = mark;
  }
}

/**
 * The paths a request names to withhold, read at the edge before it goes out: a list of five at
 * most, each spelled as `$.a.b` spells one, a path named twice taken once, and none that `seal`
 * names as the value to seal, since a value is sealed or withheld and never both. Anything else
 * is refused, and the request is never made.
 */
export function validateWithhold(
  value: unknown,
  seal?: Readonly<Record<string, SecretSeal>>,
): readonly string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new PluginRefusal(
      "plugin.invalid_args",
      "withhold names the paths into the answer to withhold, as a list",
    );
  }
  if (value.length > WITHHOLD_PER_REQUEST) {
    throw new PluginRefusal(
      "plugin.invalid_args",
      `a request withholds at most ${WITHHOLD_PER_REQUEST} values of its answer`,
    );
  }
  const sealed = new Set(
    Object.values(seal ?? {}).map((one) => (typeof one === "string" ? one : one?.path)),
  );
  const paths: string[] = [];
  for (const path of value as readonly unknown[]) {
    if (typeof path !== "string" || !ANSWER_PATH.test(path)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        "withhold names each path into the answer as $.a.b spells one",
      );
    }
    if (sealed.has(path)) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `${path} is named to seal and to withhold: a value is one or the other`,
      );
    }
    if (!paths.includes(path)) {
      paths.push(path);
    }
  }
  return paths;
}

/** An answer as withholding leaves it: the bytes the plugin reads, and what became of each path named. */
export interface WithheldAnswer {
  readonly bytes: Uint8Array;
  readonly outcomes: Readonly<Record<string, WithholdOutcome>>;
  /** The strings taken out where they stood that are looked for in the rest of the answer too. */
  readonly taken: readonly string[];
}

const decoder = new TextDecoder();
const encoder = new TextEncoder();

/**
 * Withholds what the plugin named of an answer (ADR-0264), and fails closed: the answer's JSON is
 * read, and `"[withheld]"` stands where each value named stood. A string is handed back in
 * `taken`, for whoever calls to take it out of the rest of the answer; a value that is no string,
 * and a string of more than `maxLength` characters, which is what a secret may be, is replaced
 * where it stood and looked for nowhere else, since the forms of a long value cost many times
 * the answer to make (ADR-0269). A path that leads to nothing, `null` or an empty string takes
 * nothing out. An answer that is no JSON object or array is withheld whole, since nothing in it
 * can be told apart from the values named. Every value is read before any is replaced, so that no
 * path reads another's mark. Nothing is kept: what was taken out is in `taken` alone, for the
 * search, and dropped with it.
 */
export function withholdAnswer(
  bytes: Uint8Array,
  paths: readonly string[],
  maxLength: number,
): WithheldAnswer {
  if (paths.length === 0) {
    return { bytes, outcomes: {}, taken: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    parsed = undefined;
  }
  if (typeof parsed !== "object" || parsed === null) {
    const outcome: WithholdOutcome = "not_json";
    return {
      bytes: new Uint8Array(0),
      outcomes: Object.fromEntries(paths.map((path) => [path, outcome])),
      taken: [],
    };
  }
  const named = paths.map((path) => ({ path, value: readAnswerPath(parsed, path) }));
  const outcomes: Record<string, WithholdOutcome> = {};
  const taken: string[] = [];
  const marked: string[] = [];
  for (const { path, value } of named) {
    if (value === undefined || value === null || value === "") {
      outcomes[path] = "absent";
      continue;
    }
    if (typeof value !== "string") {
      outcomes[path] = "not_a_string";
    } else if (value.length > maxLength) {
      outcomes[path] = "too_long";
    } else {
      taken.push(value);
      outcomes[path] = "withheld";
    }
    marked.push(path);
  }
  for (const path of marked) {
    markAnswerPath(parsed, path, WITHHELD_MARK);
  }
  return {
    bytes: marked.length === 0 ? bytes : encoder.encode(JSON.stringify(parsed)),
    outcomes,
    taken,
  };
}
