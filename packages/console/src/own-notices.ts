import { usageWindowName } from "./agent-usage.js";
import type { Messages } from "./i18n/en.js";
import { localizedText } from "./plugin/manifest.js";
import { wordsForPluginProblems } from "./plugin-reason.js";
import { agentHref, agentsHref, PATHS, pluginSettingsHref } from "./router.js";
import type { RestEventData, RestStanding } from "./schemas.js";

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
  const found =
    said.state === "over"
      ? block?.over
      : ((Object.hasOwn(block ?? {}, said.what) ? block?.[said.what] : undefined) ?? block?.other);
  if (block === undefined || !isSaid(found)) {
    return undefined;
  }
  const { account, until, since, window, problems, reasons } = said;
  const text = found.says({
    who: account === undefined || account === null ? (said.member ?? "") : `@${account}`,
    name: nameIn(said, pack),
    until: until === undefined ? undefined : moment(until),
    window: window === undefined ? undefined : usageWindowName(pack.agents.usage, window),
    atConsole: said.place === "console",
    why: wordsForPluginProblems({ problems: problems ?? [], reasons }, pack, moment)[0]?.says,
    count: said.count ?? 1,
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
      // Why it does not start at the console is said beside where it is set to run there.
      return account === undefined || account === null
        ? undefined
        : agentHref(account, said.what === "waits" ? "settings" : undefined);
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
