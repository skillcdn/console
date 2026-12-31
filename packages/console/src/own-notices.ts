import { usageWindowName } from "./agent-usage.js";
import type { Messages } from "./i18n/en.js";
import { localizedText } from "./plugin/manifest.js";
import { wordsForPluginProblems } from "./plugin-reason.js";
import { agentHref, agentsHref, PATHS, pluginSettingsHref } from "./router.js";
import type { RestEventData, RestStanding } from "./schemas.js";
import { ERASED_LOGIN } from "./vocabulary.js";

// What the console itself says (ADR-0404): that something which was connected broke or is about
// to end, that it is mended, that someone came in. The console says by codes what it is of; the
// words are the packs', put together here for whoever shows or carries them, the front page, the
// list under the bell, the command, the signal of an agent account and what a messenger is
// handed, so that a notice says the same wherever it is read.

/** What the words of a notice are put together of. */
export interface NoticeOf {
  /** Whose it is: an agent account as it is called, or who came in; nothing where it is the workspace's. */
  readonly who: string;
  /** What it is about, where that has a name: an environment, a messenger, a plugin, a bound. */
  readonly name: string;
  /** Until when, as the reader reads a moment. */
  readonly until: string | undefined;
  readonly window: string | undefined;
  /** Whether the account runs at the console, and not on a machine. */
  readonly atConsole: boolean;
  readonly why: string | undefined;
  /** How many came in. */
  readonly count: number;
  /** What the feed says of it after a name, for what an event of the feed told; `who` is that name. */
  readonly said: string;
}

/** A notice in words. */
export interface NoticeWords {
  readonly name: string;
  readonly says: string;
  /** The word of the way to where it is mended. */
  readonly action: string;
}

/** Which notice, whose, and the actor of the event that told of it, for one that is of a member. */
export type NoticeSaidOf = RestStanding & {
  /** The agent account it is of, by its handle, or its login while it has none. */
  readonly account?: string | null | undefined;
  /** Who came in, by the name shown. */
  readonly member?: string | undefined;
};

type Said = { readonly name: string; readonly says: (of: NoticeOf) => string };
type Block = Readonly<Record<string, unknown>> & { readonly action: string };

const isSaid = (value: unknown): value is Said =>
  typeof value === "object" && value !== null && "says" in value;

/** The words a pack has for a notice's key; nothing for one of a console newer than the pack. */
const blockOf = (pack: Messages, key: string): Block | undefined => {
  const blocks: Readonly<Record<string, unknown>> = pack.notices;
  const block = Object.hasOwn(blocks, key) ? blocks[key] : undefined;
  return typeof block === "object" && block !== null && "action" in block
    ? (block as Block)
    : undefined;
};

/** What a notice is about, in the pack's words where it has some for it. */
function nameIn(said: NoticeSaidOf, pack: Messages): string {
  const { name } = said;
  if (name === undefined) {
    return "";
  }
  if (typeof name !== "string") {
    return localizedText(name, pack.tag);
  }
  const names: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    directory: pack.notices.directory.which,
    bound: pack.feed.event.bounds,
    wake_source: pack.agents.page.settings.runs.sources,
  };
  const known = names[said.key];
  return known !== undefined && Object.hasOwn(known, name) ? (known[name] ?? name) : name;
}

const MOVE = "move_";

/**
 * What an event of the feed told of an agent account, in the words the feed has for it after a
 * name, and whose name that is: the list under the bell shows the same, so that one thing has one
 * sentence. An account says itself how it stands; that it moved, or is not to, is somebody's
 * doing, or the console's.
 */
function feedSays(
  said: NoticeSaidOf,
  pack: Messages,
  member: string | undefined,
): Pick<NoticeOf, "who" | "said"> | undefined {
  if (said.key !== "account") {
    return undefined;
  }
  const { event } = pack.feed;
  const { reasons } = pack.agents.page.state;
  const who = `@${said.account ?? ""}`;
  if (said.what === "stopped") {
    // That it was meant: a carrier shows it where the page is not at hand.
    return { who, said: `${event.agentStopped(undefined)}: ${reasons.stop}` };
  }
  if (said.what === "was_cut") {
    return { who, said: `${event.agentRunning(undefined)}: ${reasons.was_cut}` };
  }
  if (!said.what.startsWith(MOVE)) {
    return undefined;
  }
  const change = said.what.slice(MOVE.length);
  const to = said.name === "machine" ? "machine" : "cloud";
  return change === "help" || change === "place"
    ? { who, said: event.agentMove(change, undefined, to) }
    : { who: member ?? pack.feed.console, said: event.agentMove(change, who, to) };
}

/** What somebody else put into words, as a sentence with another after it: with a full stop where it ends with no mark of its own. */
const ended = (words: string): string =>
  /[.!?\u2026\u3002]["'\u201d\u2019)\]]*$/u.test(words) ? words : `${words}.`;

/**
 * A notice in the words of a pack, with each moment as `moment` writes one; nothing for one the
 * pack has no words for, a later console's.
 */
export function noticeWords(
  said: NoticeSaidOf,
  pack: Messages,
  moment: (instant: string) => string,
): NoticeWords | undefined {
  const block = blockOf(pack, said.key);
  // Of several who came in the title says so too.
  const what = said.key === "joined" && (said.count ?? 1) > 1 ? "several" : said.what;
  const found =
    said.state === "over"
      ? block?.over
      : ((Object.hasOwn(block ?? {}, what) ? block?.[what] : undefined) ?? block?.other);
  if (block === undefined || !isSaid(found)) {
    return undefined;
  }
  const { account, until, since, window, problems, reasons } = said;
  const member = said.member === ERASED_LOGIN ? pack.feed.removedMember : said.member;
  const why = wordsForPluginProblems({ problems: problems ?? [], reasons }, pack, moment)[0]?.says;
  const text = found.says({
    who: account === undefined || account === null ? (member ?? "") : `@${account}`,
    name: nameIn(said, pack),
    until: until === undefined ? undefined : moment(until),
    window: window === undefined ? undefined : usageWindowName(pack.agents.usage, window),
    atConsole: said.place === "console",
    why: why === undefined ? undefined : ended(why),
    count: said.count ?? 1,
    said: "",
    ...feedSays(said, pack, member),
  });
  return {
    name: found.name,
    says:
      since === undefined || said.state === "over"
        ? text
        : `${text} ${pack.notices.since(moment(since))}`,
    action: block.action,
  };
}

/** The page a notice is mended on, or nothing where the page has none for it. */
export function noticePage(said: NoticeSaidOf): string | undefined {
  const { account } = said;
  switch (said.key) {
    case "account":
      // Why it does not start at the console is said beside where it is set to run there, and
      // how far a move is, with what the account asks for, on the page it is asked for on.
      return account === undefined || account === null
        ? undefined
        : agentHref(
            account,
            said.what === "waits" ? "settings" : said.what.startsWith(MOVE) ? "cloud" : undefined,
          );
    case "sign_in":
    case "environment":
    case "console_sign_in":
    case "wake_source":
      return account === undefined || account === null ? undefined : agentHref(account, "settings");
    case "plugin":
      return pluginSettingsHref(said.item);
    case "hosting":
      return PATHS.agents;
    case "token":
      return agentsHref("connected");
    case "directory":
    case "bound":
      return PATHS.settings;
    case "joined":
      return PATHS.people;
    default:
      return undefined;
  }
}

/** A notice an event told of, with whose it is, or nothing for an event of another kind. */
export function noticeOfEvent(event: {
  readonly kind: string;
  readonly actor: { readonly name: string | null; readonly login: string } | null;
  readonly data: Pick<RestEventData, "standing" | "handle" | "login">;
}): NoticeSaidOf | undefined {
  const { standing, handle, login } = event.data;
  return event.kind !== "workspace.notified" || standing === undefined
    ? undefined
    : {
        ...standing,
        account: handle ?? login ?? null,
        ...(event.actor === null ? {} : { member: event.actor.name ?? event.actor.login }),
      };
}

const MOVE_TOLD: readonly string[] = ["help", "place", "moved", "called_off"];

/**
 * What an event of the feed tells of an agent account, as a notice (ADR-0404), for whoever
 * carries it out of the console and for the page it leads to: that the account was stopped, runs
 * again, or goes on by itself with work that was cut, and what became of a move of it. What is
 * broken of it is told by a notice of the console's own (`noticeOfEvent`), and nothing here.
 *
 * A stop stands until the account runs again, and is over with it. A move's words stand nowhere:
 * its end is another event with words of its own, and the same account may be stopped meanwhile.
 * What the account asks for before it moves are its own words, and stay on that page.
 */
export function noticeOfAccount(event: {
  readonly kind: string;
  readonly actor: { readonly name: string | null; readonly login: string } | null;
  readonly data: Pick<
    RestEventData,
    "personId" | "handle" | "login" | "state" | "was" | "detail" | "name"
  >;
}): NoticeSaidOf | undefined {
  const { personId: item, handle, login, state, was, detail, name } = event.data;
  if (item === undefined || login === undefined || login === ERASED_LOGIN) {
    return undefined;
  }
  const of = { key: "account", item, account: handle ?? login };
  if (event.kind === "agent.state_changed") {
    return state === "stopped"
      ? { ...of, state: "stands", what: "stopped", tone: "warning" }
      : // One that runs for the first time does not run again.
        state !== "running" || (was ?? null) === null
        ? undefined
        : detail === "was_cut"
          ? { ...of, state: "news", what: "was_cut", tone: "info" }
          : { ...of, state: "over", what: "over", tone: "info" };
  }
  return event.kind !== "agent.move_changed" || !MOVE_TOLD.includes(detail ?? "")
    ? undefined
    : {
        ...of,
        state: "news",
        what: `${MOVE}${detail}`,
        tone: detail === "help" || detail === "place" ? "todo" : "info",
        name: name === "machine" ? "machine" : "cloud",
        ...(event.actor === null ? {} : { member: event.actor.name ?? event.actor.login }),
      };
}
