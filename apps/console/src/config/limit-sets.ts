import * as z from "zod";
import { DEFAULT_QUOTAS, type Quotas } from "../quotas.js";

// The named sets of bounds a deployment writes (ADR-0365), read once at boot from one
// setting, `WORKSPACE_LIMIT_SETS`: a JSON document of names, each a set of numbers. A set says
// how much a workspace may hold, by the names of `Quotas`, and under `protect` how much of one
// process it may take in a minute. The code knows one name, `default`, which holds for a
// workspace whose row names no set and for a console over its one database; every other name is
// the operator's own, and means nothing here but the numbers under it. Nothing in a set says what
// it costs, who pays or what it is sold as (rule 6).

/** The one name the code knows: the set of a workspace that names none, and of a single console. */
export const DEFAULT_LIMIT_SET = "default";

/** How long the setting may be, in characters: a few dozen sets of a few numbers each. */
export const LIMIT_SETS_CHARACTERS_AT_MOST = 16 * 1024;
/** How many sets a deployment names at most. */
export const LIMIT_SETS_AT_MOST = 50;

/** What a set is called: lowercase letters, digits and hyphens, a letter first, forty at most. */
const SET_NAME = /^[a-z][a-z0-9-]{0,39}$/;

/**
 * How much of one process a workspace, and each credential of it, may take: the
 * points a minute and how many more may come at once after a pause, the requests in flight
 * together, and the milliseconds of answering in a minute.
 */
export interface ProtectFigures {
  readonly pointsPerMinute: number;
  readonly burst: number;
  readonly atOnce: number;
  readonly busyMsPerMinute: number;
}

/**
 * What a set says under `protect` (ADR-0366): the workspace's figures, and under `credential`
 * those of each credential of it, and of each address that presents none the console knows.
 */
export interface Protect extends ProtectFigures {
  /** Less than the workspace's in every figure, so that no one credential is all of it. Left out: half of the workspace's, as `eachOf` says. */
  readonly credential?: ProtectFigures | undefined;
}

/** What each credential is held to: what the set says, or half of the workspace's, never under 1. */
export function eachOf(protect: Protect): ProtectFigures {
  if (protect.credential !== undefined) {
    return protect.credential;
  }
  const half = (whole: number): number => Math.max(1, Math.ceil(whole / 2));
  return {
    pointsPerMinute: half(protect.pointsPerMinute),
    burst: half(protect.burst),
    atOnce: half(protect.atOnce),
    busyMsPerMinute: half(protect.busyMsPerMinute),
  };
}

/** One named set: the bounds it says, and what it lets a workspace take of a process, where it says. */
export interface LimitSet {
  readonly quotas: Partial<Quotas>;
  readonly protect: Protect | undefined;
}

/** The sets by name. A map, so that a name such as `constructor` is a name and nothing else. */
export type LimitSets = ReadonlyMap<string, LimitSet>;

/** The bounds a set may say, by the names of `Quotas`. */
export const BOUND_NAMES = Object.keys(DEFAULT_QUOTAS) as readonly (keyof Quotas)[];

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);

const figuresOf = (least: number) => ({
  pointsPerMinute: z.number().int().min(least).max(10_000_000),
  /** Left out: as many as a minute's points, and of a credential half of the workspace's at most. */
  burst: z.number().int().min(least).max(10_000_000).optional(),
  atOnce: z.number().int().min(least).max(100_000),
  busyMsPerMinute: z.number().int().min(least).max(600_000_000),
});
const credentialSchema = z.strictObject(figuresOf(1));
/** A workspace's are 2 or more, so that a credential's can be less. */
const protectSchema = z.strictObject({ ...figuresOf(2), credential: credentialSchema.optional() });

/** The figures by which no one credential may be all of the workspace. */
const FIGURES = ["pointsPerMinute", "burst", "atOnce", "busyMsPerMinute"] as const;

/** The figures as they hold: a burst left out is a minute's points, and never more than `most`. */
const whole = (
  { burst, ...said }: z.infer<typeof credentialSchema>,
  most = Number.POSITIVE_INFINITY,
): ProtectFigures => ({
  ...said,
  burst: burst ?? Math.min(said.pointsPerMinute, most),
});

/** A name a refusal may repeat: a key somebody typed, short and of letters, never a value. */
const sayable = (key: string): string => (/^[A-Za-z][A-Za-z0-9_-]{0,39}$/.test(key) ? key : "one");

/**
 * The bounds one object says, or why it does not read: a name that is no bound of the console's,
 * a value that is no whole number from zero up, or more than the console holds anywhere (a set
 * narrows the bounds the package publishes and never widens them, so that what the command's
 * help says holds on every console).
 */
function boundsOf(
  value: Readonly<Record<string, unknown>>,
  where: string,
): { readonly quotas: Partial<Quotas> } | { readonly problems: string[] } {
  const problems: string[] = [];
  const quotas: Partial<Record<keyof Quotas, number>> = {};
  for (const [key, given] of Object.entries(value)) {
    const bound = BOUND_NAMES.find((name) => name === key);
    if (bound === undefined) {
      problems.push(`${where}: ${sayable(key)} is no bound the console knows`);
      continue;
    }
    const parsed = count.safeParse(given);
    if (!parsed.success) {
      problems.push(`${where}: ${bound} must be a whole number, 0 or more`);
      continue;
    }
    if (parsed.data > DEFAULT_QUOTAS[bound]) {
      problems.push(
        `${where}: ${bound} is more than the console holds anywhere (${DEFAULT_QUOTAS[bound]})`,
      );
      continue;
    }
    quotas[bound] = parsed.data;
  }
  return problems.length > 0 ? { problems } : { quotas };
}

/**
 * The sets a deployment wrote, or why the setting does not read. Problems name the set and the
 * rule, never a value. Left unset, there is no set, and every console behaves as one without
 * the setting always did.
 */
export function parseLimitSets(
  text: string | undefined,
): { readonly sets: LimitSets } | { readonly problems: string[] } {
  if (text === undefined || text.trim() === "") {
    return { sets: new Map() };
  }
  if (text.length > LIMIT_SETS_CHARACTERS_AT_MOST) {
    return { problems: [`is longer than ${LIMIT_SETS_CHARACTERS_AT_MOST} characters`] };
  }
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return { problems: ["must be a JSON object of named sets"] };
  }
  if (typeof read !== "object" || read === null || Array.isArray(read)) {
    return { problems: ["must be a JSON object of named sets"] };
  }
  const entries = Object.entries(read);
  if (entries.length > LIMIT_SETS_AT_MOST) {
    return { problems: [`names more than ${LIMIT_SETS_AT_MOST} sets`] };
  }
  const problems: string[] = [];
  const sets = new Map<string, LimitSet>();
  for (const [name, value] of entries) {
    if (!SET_NAME.test(name)) {
      problems.push(
        "a set's name is lowercase letters, digits and hyphens, a letter first, forty at most",
      );
      continue;
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      problems.push(`${name}: must be an object of bounds`);
      continue;
    }
    const { protect: protectSaid, ...bounds } = value as Record<string, unknown>;
    const parsed = boundsOf(bounds, name);
    if ("problems" in parsed) {
      problems.push(...parsed.problems);
      continue;
    }
    let protect: Protect | undefined;
    if (protectSaid !== undefined) {
      const guarded = protectSchema.safeParse(protectSaid);
      if (!guarded.success) {
        problems.push(
          `${name}: protect must say pointsPerMinute, atOnce and busyMsPerMinute as whole numbers of 2 or more, and may say burst, and the same under credential, of 1 or more`,
        );
        continue;
      }
      const { credential, ...said } = guarded.data;
      const workspace = whole(said);
      const each =
        credential === undefined
          ? undefined
          : whole(credential, Math.max(1, Math.ceil(workspace.burst / 2)));
      const asMuch = FIGURES.filter((figure) => (each?.[figure] ?? 0) >= workspace[figure]);
      if (asMuch.length > 0) {
        problems.push(
          `${name}: protect gives one credential as much as the whole workspace (${asMuch.join(", ")}): say less under credential, or leave it out for half`,
        );
        continue;
      }
      protect = { ...workspace, ...(each === undefined ? {} : { credential: each }) };
    }
    sets.set(name, { quotas: parsed.quotas, protect });
  }
  return problems.length > 0 ? { problems } : { sets };
}

/** The bounds a workspace's own row says beyond its set, and the names there that give none. */
export interface OwnBounds {
  /** Nothing where the row says no bound that reads. */
  readonly quotas: Partial<Quotas> | undefined;
  /** What the row keeps and this build reads no bound of, by a name that may be repeated. */
  readonly unread: readonly string[];
}

/**
 * The bounds a workspace's own row says beyond its set, as the control database keeps them. A row
 * is written through the operator's words, which hold it to the rule of a set; one written by a
 * later build, or under a wider bound of the package than this build's, says some this one does
 * not read: each gives nothing, takes nothing of the others away, and is named to the operator.
 */
export function ownBoundsRead(value: unknown): OwnBounds {
  if (value === null || value === undefined) {
    return { quotas: undefined, unread: [] };
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return { quotas: undefined, unread: ["one"] };
  }
  const quotas: Partial<Record<keyof Quotas, number>> = {};
  const unread: string[] = [];
  for (const [key, given] of Object.entries(value)) {
    const parsed = boundsOf({ [key]: given }, "limits");
    if ("problems" in parsed) {
      unread.push(sayable(key));
    } else {
      Object.assign(quotas, parsed.quotas);
    }
  }
  return { quotas: Object.keys(quotas).length === 0 ? undefined : quotas, unread };
}

/** What a row keeps of its own that this build reads no bound of, as it is kept: for a change that leaves it so. */
export function boundsUnread(
  value: Readonly<Record<string, number>> | null,
): Readonly<Record<string, number>> {
  return Object.fromEntries(
    Object.entries(value ?? {}).filter(
      ([key, given]) => "problems" in boundsOf({ [key]: given }, "limits"),
    ),
  );
}

/** One bound as an operator types it, `<name>=<number>`, or why it does not read. */
export function boundTyped(
  word: string,
): { readonly bound: keyof Quotas; readonly value: number } | { readonly said: string } {
  const at = word.indexOf("=");
  const key = at === -1 ? word : word.slice(0, at);
  const typed = at === -1 ? "" : word.slice(at + 1);
  const parsed = boundsOf(
    { [key]: /^[0-9]{1,16}$/.test(typed) ? Number(typed) : typed },
    "--limit",
  );
  if ("problems" in parsed) {
    return { said: parsed.problems[0] ?? "--limit: not read" };
  }
  const bound = BOUND_NAMES.find((name) => name === key);
  const value = bound === undefined ? undefined : parsed.quotas[bound];
  return bound === undefined || value === undefined
    ? { said: "--limit: say <bound>=<number>" }
    : { bound, value };
}

/**
 * What one workspace is held to (ADR-0365): the bounds of the set its row names, or of `default`
 * where it names none; what the row says of its own beyond them, with the moment that ends, and
 * the names there that this build reads no bound of; what the set lets it take of a process; and
 * the name of a set the row names that the deployment does not hold. Such a workspace is served by `default` and not refused: a set taken out of
 * the setting must not be an outage for whoever was in it, and `admin workspace check` says it.
 */
export function limitsOf(
  sets: LimitSets,
  row: {
    readonly limitSet: string | null;
    readonly limits: unknown;
    readonly limitsUntil: Date | null;
  },
): {
  readonly quotas: Partial<Quotas>;
  readonly own: { readonly quotas: Partial<Quotas>; readonly until: Date | undefined } | undefined;
  readonly protect: Protect | undefined;
  readonly unknownSet: string | undefined;
  readonly unread: readonly string[];
} {
  const named = row.limitSet ?? DEFAULT_LIMIT_SET;
  const found = sets.get(named);
  const set = found ?? sets.get(DEFAULT_LIMIT_SET);
  const { quotas: own, unread } = ownBoundsRead(row.limits);
  return {
    quotas: set?.quotas ?? {},
    own: own === undefined ? undefined : { quotas: own, until: row.limitsUntil ?? undefined },
    protect: set?.protect,
    unknownSet: found === undefined && row.limitSet !== null ? row.limitSet : undefined,
    unread,
  };
}
