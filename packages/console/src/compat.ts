// Whether the command and the console go together (ADR-0025, ADR-0038). The command names its version on
// every request, in the product token of its user-agent; the console answers every request of
// the API with its own version and the range of command versions it takes, and refuses a
// command outside the range with `426` and the words to update. One rule for both sides, kept
// here so that the command and the console read the same one, and narrowed by the console's
// policy below only, never widened: what the rule promises stays predictable. The command holds
// the console to a floor of its own the same way (ADR-0038). What a release keeps of all this is
// docs/specs/stability.md, "The command and the console together".

/** The product token the command names itself with: `skillcdn-console/<version>`. */
export const CLIENT_PRODUCT = "skillcdn-console";
/** On every answer of the API: the console's version. */
export const VERSION_HEADER = "console-version";
/** On every answer of the API: the range of command versions the console takes, as npm spells one. */
export const CLIENT_RANGE_HEADER = "console-client-range";

export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/** `x.y.z`, each a number of at most nine digits without a leading zero; no tag, no build. */
const VERSION = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const MAX_VERSION_LENGTH = 32;

/** A version as the package spells one, or nothing for any other text. */
export function parseVersion(text: string | null | undefined): Version | undefined {
  if (typeof text !== "string" || text.length > MAX_VERSION_LENGTH) {
    return undefined;
  }
  const match = VERSION.exec(text);
  return match === null
    ? undefined
    : { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function formatVersion(version: Version): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

/** Negative when `a` is the older, zero when they are the same, positive when `a` is the newer. */
export function compareVersions(a: Version, b: Version): number {
  return a.major - b.major || a.minor - b.minor || a.patch - b.patch;
}

/** A half-open range of versions: from `atLeast` on, and before `below`. */
export interface VersionRange {
  readonly atLeast: Version;
  readonly below: Version;
}

/** The range as npm spells one: `>=0.1.18 <0.2.0`. */
export function formatRange(range: VersionRange): string {
  return `>=${formatVersion(range.atLeast)} <${formatVersion(range.below)}`;
}

const RANGE = /^>=(\S+) <(\S+)$/;
const MAX_RANGE_LENGTH = 2 * MAX_VERSION_LENGTH + 4;

/** A range as `formatRange` spells one, or nothing for any other text. */
export function parseRange(text: string | null | undefined): VersionRange | undefined {
  if (typeof text !== "string" || text.length > MAX_RANGE_LENGTH) {
    return undefined;
  }
  const match = RANGE.exec(text);
  const atLeast = parseVersion(match?.[1]);
  const below = parseVersion(match?.[2]);
  return atLeast !== undefined && below !== undefined && compareVersions(atLeast, below) < 0
    ? { atLeast, below }
    : undefined;
}

export function inRange(version: Version, range: VersionRange): boolean {
  return compareVersions(version, range.atLeast) >= 0 && compareVersions(version, range.below) < 0;
}

/**
 * The first version of the rule of two lines (ADR-0038, ADR-0339): from it on a command and a
 * console of lines next to each other go together, and nothing older is taken by either side.
 * A version before it went by its line alone, and is judged so.
 */
export const LINES_TOGETHER_FROM = "0.9.0";
const TOGETHER_FROM: Version = { major: 0, minor: 9, patch: 0 };

/**
 * The common rule, for a console or a command of `own`: the versions of the other side it goes
 * with. The line is the major and the minor, SkillCDN's own (ADR-0034), and a patch is a release
 * of the console's. Two go together where their lines are the same or next to each other within
 * one major, whatever the patch: a console takes the commands of the line before it, of its own
 * and of the line after, and a command works with the consoles of the same three. So a console
 * moves to the next line, and back, while the commands of its machines stay where they are.
 * Nothing before `LINES_TOGETHER_FROM` is taken, and a version before it takes its line alone,
 * as it did when it was released.
 */
export function commonRange(own: Version): VersionRange {
  if (compareVersions(own, TOGETHER_FROM) < 0) {
    return {
      atLeast: { major: own.major, minor: own.minor, patch: 0 },
      below: { major: own.major, minor: own.minor + 1, patch: 0 },
    };
  }
  const before: Version = { major: own.major, minor: Math.max(0, own.minor - 1), patch: 0 };
  return {
    atLeast: compareVersions(before, TOGETHER_FROM) < 0 ? TOGETHER_FROM : before,
    below: { major: own.major, minor: own.minor + 2, patch: 0 },
  };
}

/**
 * What the console narrows the common rule by, and nothing it widens it by: a floor above the
 * rule's, and versions refused whatever the rule says, for a release whose command is wrong.
 * A floor stays where it is through the patches of a line, since a command that was answered
 * is answered by the next release (docs/specs/stability.md): it moves at a line's first
 * release, to no later than the release of the line before that announced what the line takes
 * away, or with the mend of a fault that cannot wait, and a changeset says which.
 */
export interface ClientPolicy {
  /** The oldest command this console answers, when the common rule's floor is too low. */
  readonly atLeast?: string | undefined;
  /** Versions of the command refused outright. */
  readonly refused?: readonly string[] | undefined;
}

/**
 * The console's policy: the oldest command this console answers, raised by the release that
 * last changed what the command reads or sends (ADR-0038), whose changelog entry begins with
 * `Breaking:`, or with `Security:` where a fault was mended; `pnpm check` holds it to a
 * version of the package's line or of the line before, one it has or is about to have.
 */
export const CLIENT_POLICY: ClientPolicy = { atLeast: "0.9.0" };

/**
 * The oldest console this command works with (ADR-0038): raised by the release that last
 * changed what the command asks of the console, as the console's floor is and no sooner.
 * The command compares it with the version every answer names and refuses a console below it
 * itself, naming the command to install instead; `pnpm check` holds it as it holds the
 * console's floor.
 */
export const CONSOLE_AT_LEAST = "0.9.0";

/** `common` from `atLeast` on, where that floor is within it; `common` as it is otherwise. */
function narrowed(common: VersionRange, atLeast: string | undefined): VersionRange {
  const floor = parseVersion(atLeast);
  return floor !== undefined &&
    compareVersions(floor, common.atLeast) > 0 &&
    compareVersions(floor, common.below) < 0
    ? { atLeast: floor, below: common.below }
    : common;
}

/** The range of command versions a console of `server` takes: the common rule, narrowed by the policy's floor where that floor is within it. */
export function clientRange(server: Version, policy: ClientPolicy = CLIENT_POLICY): VersionRange {
  return narrowed(commonRange(server), policy.atLeast);
}

/** The range of console versions a command of `client` works with: the common rule, narrowed by the command's floor where that floor is within it. */
export function consoleRange(client: Version, atLeast: string = CONSOLE_AT_LEAST): VersionRange {
  return narrowed(commonRange(client), atLeast);
}

/**
 * What a command of one version is to a console of another: within the range and the same
 * (`current`), older (`behind`) or newer (`ahead`), which the console answers; or outside it,
 * older (`outdated`) or newer (`too_new`), which the console refuses.
 */
export type ClientVerdict = "current" | "behind" | "ahead" | "outdated" | "too_new";

export interface ClientJudgement {
  readonly verdict: ClientVerdict;
  readonly range: VersionRange;
}

export function judgeClient(
  client: Version,
  server: Version,
  policy: ClientPolicy = CLIENT_POLICY,
): ClientJudgement {
  const range = clientRange(server, policy);
  const order = compareVersions(client, server);
  const refused = (policy.refused ?? []).some((text) => {
    const version = parseVersion(text);
    return version !== undefined && compareVersions(version, client) === 0;
  });
  if (refused) {
    return { verdict: order > 0 ? "too_new" : "outdated", range };
  }
  if (compareVersions(client, range.atLeast) < 0) {
    return { verdict: "outdated", range };
  }
  if (compareVersions(client, range.below) >= 0) {
    return { verdict: "too_new", range };
  }
  return { verdict: order === 0 ? "current" : order < 0 ? "behind" : "ahead", range };
}

/**
 * What a console of one version is to a command of another (ADR-0038): within the range the
 * command works with, the same (`current`), older (`behind`) or newer (`ahead`); below it
 * (`outdated`), which the command refuses itself, naming the command to install; or beyond it
 * (`too_new`), which the console refuses the command for.
 */
export function judgeConsole(
  server: Version,
  client: Version,
  atLeast: string = CONSOLE_AT_LEAST,
): ClientJudgement {
  const range = consoleRange(client, atLeast);
  if (compareVersions(server, range.atLeast) < 0) {
    return { verdict: "outdated", range };
  }
  if (compareVersions(server, range.below) >= 0) {
    return { verdict: "too_new", range };
  }
  const order = compareVersions(server, client);
  return { verdict: order === 0 ? "current" : order < 0 ? "behind" : "ahead", range };
}

/** What the command sends as its user-agent: its product token, and, in a comment, where it runs. */
export function userAgentOf(version: string, comment?: string): string {
  // A comment holds printable ASCII without parentheses or backslashes; nothing else is said.
  const safe = comment?.replaceAll(/[^\x20-\x27\x2a-\x5b\x5d-\x7e]/g, "").trim();
  return `${CLIENT_PRODUCT}/${version}${safe === undefined || safe.length === 0 ? "" : ` (${safe})`}`;
}

const MAX_USER_AGENT_LENGTH = 512;
const CLIENT_TOKEN = new RegExp(
  `(?:^|\\s)${CLIENT_PRODUCT}/(\\d{1,9}\\.\\d{1,9}\\.\\d{1,9})(?![\\w.-])`,
);

/** The version of the command a request's user-agent names, or nothing for any other client. */
export function clientVersionOf(userAgent: string | null | undefined): Version | undefined {
  if (typeof userAgent !== "string") {
    return undefined;
  }
  return parseVersion(CLIENT_TOKEN.exec(userAgent.slice(0, MAX_USER_AGENT_LENGTH))?.[1]);
}
