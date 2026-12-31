import { isUnheard } from "../agent-state.js";
import { lineToRun } from "../cli/to-run.js";
import type { ConsoleClient, FetchLike } from "../client.js";
import { boundedText } from "../desk-records.js";
import { MAX_RUNNER_LINE_LENGTH } from "../limits.js";
import {
  NOTIFICATION_DEFAULTS,
  NOTIFICATION_KINDS,
  type NotificationKind,
  notificationWaits,
} from "../notifications.js";
import { outsiderBounds } from "./messenger-outsiders.js";
import type { WakeHost, WakePlace, WakeSource } from "./types.js";

// The other consoles an agent account is signed in at (ADR-0394, docs/specs/runner/other-consoles.md).
// A member of one is told there of what waits for it, in a list nobody reads by itself, so its
// runner asks for it, with the sign-in the account's own command keeps for that console. Every
// word the agent is told of it is the runner's own: the address as the machine keeps it, counts,
// and names of this package's vocabulary. No word another console wrote is carried, and nothing
// is written there. What one answers is untrusted: the most it can do is have the agent look, as
// often a day as the account's settings let whoever is outside its console.

/** The name of the source, which its keys begin with and a word of the account's names one console by. */
export const CONSOLES = "consoles";
const NEWS_KEY = `${CONSOLES}:notifications`;
const STATE_KEY = `${CONSOLES}:state`;
/** How often the consoles are asked, a random part of a fifth of it later each time. */
export const CONSOLES_EVERY_MS = 5 * 60_000;
/** For how long a console gives no answer before the agent is told: less is a console started again. */
export const CONSOLES_AWAY_MS = 60 * 60_000;
/** How long one answer may take, and how many bytes of it are read. */
export const CONSOLES_ANSWER_MS = 20_000;
export const CONSOLES_ANSWER_BYTES = 1024 * 1024;
/** How many of the latest notifications are looked at: of more than that, the number is said. */
const LOOKED_AT = 50;
/** What a supervisor at a console told an account that is an agent account there: no kind of notification. */
const TELL = "tell";
/** The kinds that wake at once: somebody there waits for this member and for nobody else. */
const AT_ONCE: ReadonlySet<string> = new Set<NotificationKind | typeof TELL>([
  TELL,
  "decision",
  "review",
]);

/** Another console the account's command is signed in at, and who asks it: that sign-in, and no other. */
export interface OtherConsole {
  /** Its origin. */
  readonly url: string;
  /** The account there, as the command kept it; nothing where it kept none. */
  readonly account: string | undefined;
  /** When the command was signed in there. */
  readonly since: string | undefined;
  /** Whether it is signed in there as the account itself (`login --self`), and not with a token. */
  readonly self?: boolean | undefined;
  /** Why it is asked nothing, where the runner's host has a bound on how many are: said where the consoles stand. */
  readonly unasked?: string | undefined;
  readonly client: Pick<
    ConsoleClient,
    "me" | "agent" | "signals" | "notifications" | "notificationSettings" | "writers"
  >;
}

/** The consoles there are to ask, read anew each time: a sign-in is made and given up while a runner runs. */
export type OtherConsoles = () => Promise<readonly OtherConsole[]>;

/** A fetch whose every answer is bounded in time and in size: a console that is not the account's own is held to both. */
export const answeredWithin =
  (fetch: FetchLike): FetchLike =>
  async (input, init) => {
    const late = AbortSignal.timeout(CONSOLES_ANSWER_MS);
    const signal = init?.signal ? AbortSignal.any([init.signal, late]) : late;
    const response = await fetch(input, { ...init, signal });
    const body = await boundedText(response, CONSOLES_ANSWER_BYTES);
    if (body === undefined) {
      throw new Error("the answer is longer than is read of it");
    }
    return new Response(response.status === 204 || response.status === 304 ? null : body, {
      status: response.status,
      headers: response.headers,
    });
  };

const PLACE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

/** How a console is named after the source's name: its host, a port after `_`, since `:` begins a thread there. */
export const consolePlace = (url: string): string =>
  new URL(url).host.replaceAll(":", "_").slice(0, 64);

/**
 * The source as the registry has it: what a word of the account's names. It has no `run` there,
 * since no setting names it: the runner keeps it where the account is signed in elsewhere.
 */
export const consoles: WakeSource = {
  name: CONSOLES,
  place: (where) => (PLACE.test(where) ? { conversation: where } : undefined),
};

/** Why a console could not be asked: as the page has it, and as the agent is told. */
const FAULTS = {
  sign_in: ["sign-in refused", "it takes your sign-in no more"],
  out: ["not a member there", "it says that you are in there no more"],
  version: ["another version", "its version and your command's do not go together"],
  away: ["no answer", "it gives no answer that reads"],
} as const;
type Fault = keyof typeof FAULTS;
/** What is kept of a console whose supervisors' words the sign-in there does not read, where a fault is. */
const DEAF = "deaf";
const DEAF_THERE = "its supervisors' words unread, sign in with --self";
/** How the console refuses an account's record to a token the account made. */
const NOT_ITSELF = "agent.own_command";

const FAULT_OF: Readonly<Record<string, Fault>> = {
  "auth.required": "sign_in",
  "auth.deactivated": "out",
  "auth.not_admitted": "out",
  "client.outdated": "version",
  "client.too_new": "version",
  "console.outdated": "version",
};

const codeOf = (error: unknown): string =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";

const faultOf = (error: unknown): Fault => {
  const code = codeOf(error);
  return Object.hasOwn(FAULT_OF, code) ? (FAULT_OF[code] ?? "away") : "away";
};

/** Why a console gave nothing, in this package's words and none of its own, and whether it stays so until the account signs in anew. */
export function whyNothing(error: unknown): { readonly why: string; readonly stays: boolean } {
  const fault = faultOf(error);
  return { why: FAULTS[fault][1], stays: fault !== "away" };
}

/**
 * What a console had for the account as the agent was last told of it, or had nothing new to be
 * told: what is not among it is new, whatever its date, since a notification is made a while
 * after what it tells of and carries the moment of that.
 */
interface Seen {
  /** The number of the latest signal in the account's record there. */
  readonly signal: number;
  /** Nothing dated before this is new: the first contact, or the oldest of as many as are looked at. */
  readonly since: number;
  /** The notifications there were, each by the end of its id. */
  readonly ids: readonly string[];
}

/** A notification by the end of its id, which is drawn by chance: its beginning is a moment. */
const markOf = (id: string): string => id.replace(/\W/g, "").slice(-8);

/**
 * How many of those ends stand under one name, and under how many names all that are looked at
 * do: a runner started again finds nothing of a name that holds more than two hundred
 * characters (`keptBySourceOf`), and would take a console it asked for one it never did.
 */
const IDS_A_NAME = 20;
const IDS_NAMES = Array.from({ length: Math.ceil(LOOKED_AT / IDS_A_NAME) }, (_, at) => `ids${at}`);

/** What is kept of a console as the agent was last told of it, by the name of the console; nothing where nothing that reads is. */
function seenOf(kept: ReadonlyMap<string, string>, name: string): Seen | undefined {
  const [, signal, since] = /^(\d{1,16}) (\d{1,16})$/.exec(kept.get(`seen:${name}`) ?? "") ?? [];
  return since === undefined
    ? undefined
    : {
        signal: Number(signal),
        since: Number(since),
        ids: IDS_NAMES.flatMap((each) => kept.get(`${each}:${name}`)?.split(",") ?? []),
      };
}

/** The same as it is kept: what stands under each name, nothing where none is needed. */
const seenAs = (name: string, { signal, since, ids }: Seen): readonly [string, string][] => [
  [`seen:${name}`, `${signal} ${since}`],
  ...IDS_NAMES.map((each, at): [string, string] => [
    `${each}:${name}`,
    ids.slice(at * IDS_A_NAME, (at + 1) * IDS_A_NAME).join(","),
  ]),
];

/** What one console had for the account. */
interface Found {
  readonly one: OtherConsole;
  /** Whether the account is an agent account there: it reads all it was told as read. */
  readonly agent: boolean;
  /** Whether it is one whose supervisors' words there the sign-in does not read. */
  readonly deaf: boolean;
  readonly unread: number;
  /** What the agent was not told of, by kind. */
  readonly fresh: readonly { readonly kind: string; readonly mark: string }[];
  /** What there is, to be kept once the agent was told. */
  readonly seen: Seen;
  /** The kinds an agent account is told of by itself, and a person there who chose nothing is not. */
  readonly off: readonly NotificationKind[];
}

/** An account as a line may name it: what a console called it is that console's word, and any other is left out. */
const ACCOUNT = /^[A-Za-z0-9][A-Za-z0-9._@+-]{0,99}$/;
const accountOf = (one: OtherConsole): string | undefined =>
  one.account !== undefined && ACCOUNT.test(one.account) ? one.account : undefined;

/** A command for one console, whole: it names that console, wherever a plain command goes here. */
function lineFor(one: OtherConsole, command: string): string {
  const account = accountOf(one);
  return lineToRun(
    `${command} --url ${one.url}${account === undefined ? "" : ` --account ${account}`}`,
  );
}

const whereSaid = (one: OtherConsole): string => {
  const account = accountOf(one);
  return `${one.url}${account === undefined ? "" : ` (as ${account})`}`;
};

/** One console on the account's page: its host, as whom and since when the command is signed in there. */
function standsAs(one: OtherConsole, how?: string): string {
  const day = /^\d{4}-\d{2}-\d{2}/.exec(one.since ?? "")?.[0];
  const beside = [accountOf(one), day].filter((each) => each !== undefined).join(", ");
  return `${new URL(one.url).host}${beside === "" ? "" : ` (${beside})`}${how === undefined ? "" : `: ${how}`}`;
}

/** The consoles in the one line the page has for a source: as many as fit it, and how many more. */
function standsLine(said: readonly string[]): string {
  for (let shown = said.length; shown > 0; shown -= 1) {
    const more = said.length - shown;
    const line = `${said.slice(0, shown).join("; ")}${more === 0 ? "" : `; +${more}`}`;
    if (line.length <= MAX_RUNNER_LINE_LENGTH) {
      return line;
    }
  }
  return `${said.length}`;
}

/** Those that are asked nothing since there are too many, as one of the consoles in that line: some by their host, and how many more. */
function unaskedSaid(all: readonly OtherConsole[]): readonly string[] {
  const over = all.filter((one) => one.unasked !== undefined);
  const hosts = over.map((one) => new URL(one.url).host);
  let shown = Math.min(hosts.length, 3);
  while (shown > 0 && hosts.slice(0, shown).join(", ").length > MAX_RUNNER_LINE_LENGTH / 2) {
    shown -= 1;
  }
  const more = hosts.length - shown;
  const named = [...hosts.slice(0, shown), ...(more === 0 ? [] : [`+${more}`])];
  return over.length === 0 ? [] : [`not asked (${over[0]?.unasked}): ${named.join(", ")}`];
}

/** One that lets the account in no more before one that is away, and that before one that answers. */
const rankOf = ({ state, reason }: Pick<WakePlace, "state" | "reason">): number =>
  reason !== undefined ? 0 : state === "waiting" ? 1 : 2;

/** Whether what is told under a kind only waits: a kind this package does not have may ask something. */
const waitsOf = (kind: string): boolean =>
  NOTIFICATION_KINDS.some((one) => one === kind && notificationWaits(one));

/** How many of each kind, those that wait for an answer first; a kind this package does not have is not named. */
function kindsSaid(fresh: Found["fresh"]): string {
  const counts = new Map<string, number>();
  const kinds = fresh.map((one) => one.kind);
  for (const kind of kinds.sort((a, b) => Number(AT_ONCE.has(b)) - Number(AT_ONCE.has(a)))) {
    const name = kind === TELL || NOTIFICATION_KINDS.some((one) => one === kind) ? kind : "other";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts].map(([name, count]) => `${count} ${name}`).join(", ");
}

/** What that console does not tell this member of, with the line that has it do so. */
const offSaid = ({ one, off }: Found): string =>
  `Nothing comes to you from ${one.url} of the kinds ${off.join(", ")}, which are off there for a person who chose nothing. To be told of them as your own console tells you: ${lineFor(one, `console notify ${off.map((kind) => `--on ${kind}`).join(" ")}`)}`;

/** What reads what is new at one console: its notifications, and what a supervisor there told the account. */
const readsOf = ({ one, agent, fresh }: Found): string =>
  [
    ...(fresh.some(({ kind }) => kind !== TELL)
      ? [lineFor(one, `console notifications${agent ? "" : " --unread"}`)]
      : []),
    ...(fresh.some(({ kind }) => kind === TELL) ? [lineFor(one, "console agent signals me")] : []),
  ].join(" and ");

function newsSaid(fresh: readonly Found[]): string[] {
  return [
    // An agent account there has a supervisor there, in what it does at that console.
    `Word for you at another console you are a member of. ${
      fresh.some((found) => found.agent)
        ? "Its"
        : "Nobody supervises you by what they are there, and its"
    } projects and numbers are its own: every command for it carries --url`,
    ...fresh.flatMap((found) => [
      `${whereSaid(found.one)}: ${found.fresh.length} new (${kindsSaid(found.fresh)})${found.agent ? "" : `, ${found.unread} unread`}. ${readsOf(found)}`,
      ...(found.off.length === 0 ? [] : [offSaid(found)]),
    ]),
    "Working there: references/another-console.md of the skill running-an-agent",
  ];
}

/** The line that signs in there: as the account itself where it is an agent account there too, whose supervisors' words no token reads. */
const loginSaid = (one: OtherConsole, itself: boolean): string =>
  `Sign in there again: ${lineToRun(`console login${itself ? " --self" : ""} --url ${one.url}`)}`;

const faultSaid = (one: OtherConsole, fault: Fault, itself: boolean): string =>
  `Your runner cannot ask ${whereSaid(one)} whether it has word for you: ${FAULTS[fault][1]}${
    fault === "sign_in" ? `. ${loginSaid(one, itself)}` : ""
  }`;

const deafSaid = (one: OtherConsole): string =>
  `What your supervisors at ${whereSaid(one)} tell you does not reach you: you are signed in there with a token, and only you yourself read it. ${loginSaid(one, true)}`;

/** What waits there from before the runner first asked that console: a number, said once. */
const beforeSaid = ({ one, unread }: Found): string =>
  `${whereSaid(one)}: ${unread} unread from before your runner asked there. ${lineFor(one, "console notifications --unread")}`;

/** What is kept of a number, nothing where it does not read as one. */
const numberOf = (value: string | undefined): number =>
  value !== undefined && /^\d{1,16}$/.test(value) ? Number(value) : 0;

/** What one console has for the account, asked of it alone. Of what it says, numbers, moments and names of kinds are read. */
async function look(
  one: OtherConsole,
  before: Seen,
  offKnown: boolean,
  now: number,
  signal: AbortSignal,
): Promise<Found | Fault> {
  try {
    const me = await one.client.me(signal);
    if (me.person === null) {
      return "sign_in";
    }
    const agent = me.person.kind === "agent";
    let { signal: latest, since } = before;
    let deaf = false;
    const tells: Found["fresh"][number][] = [];
    if (agent && typeof me.person.handle === "string") {
      // With a runner that console hears of its own, the account is woken by it: what came until
      // that one was last heard is told.
      const { state } = await one.client.agent(me.person.handle, signal);
      const heardAt = state?.heardAt ?? null;
      if (heardAt !== null && !isUnheard(state, now)) {
        return { one, agent, deaf, unread: 0, fresh: [], seen: before, off: [] };
      }
      since = Math.max(since, heardAt === null ? 0 : Date.parse(heardAt));
      // What its supervisors there told it is no notification. Its record is read with a
      // sign-in as the account itself, and with a token it made it is not.
      const { items } = await one.client
        .signals("me", { limit: LOOKED_AT }, signal)
        .catch((error: unknown) => {
          if (codeOf(error) !== NOT_ITSELF) {
            throw error;
          }
          deaf = true;
          return { items: [] };
        });
      for (const { kind, number, at } of items.slice(0, LOOKED_AT)) {
        if (kind === TELL && number > before.signal && Date.parse(at) >= since) {
          tells.push({ kind, mark: `${number}` });
        }
        latest = Math.max(latest, number);
      }
    }
    const unread = me.notifications?.unread ?? 0;
    // What an agent account is told is read as it is made, and so its latest are asked for.
    const items =
      agent || unread > 0
        ? (await one.client.notifications({ unread: !agent, limit: LOOKED_AT }, signal)).items
        : [];
    // No more of a list than was asked for, whatever it holds.
    const all = items.slice(0, LOOKED_AT).map(({ id, kind, createdAt }) => ({
      kind,
      mark: markOf(id),
      at: Date.parse(createdAt),
    }));
    const settings = agent || offKnown ? undefined : await one.client.notificationSettings(signal);
    return {
      one,
      agent,
      deaf,
      unread,
      fresh: [...tells, ...all.filter(({ mark, at }) => !before.ids.includes(mark) && at >= since)],
      seen: {
        signal: latest,
        // Of a list that holds every one there is, whatever is not in it is new when it comes;
        // of a record that was not read, nothing from before the first contact.
        since: deaf
          ? before.since
          : all.length < LOOKED_AT
            ? 0
            : Math.min(...all.map(({ at }) => at)),
        ids: all.map(({ mark }) => mark),
      },
      // What the member turned off there by their own choice is no news to them.
      off:
        settings === undefined
          ? []
          : NOTIFICATION_KINDS.filter(
              (kind) =>
                NOTIFICATION_DEFAULTS.agent[kind] &&
                settings.kinds[kind] === false &&
                settings.defaults[kind] === false,
            ),
    };
  } catch (error) {
    return faultOf(error);
  }
}

/**
 * The runner's own source of wakes for what other consoles have for the account: each is asked
 * every five minutes, and what is new at any of them is told in one wake.
 *
 * - A review and a decision at once, up to the day's bound the settings keep for whoever is
 *   outside the console (`gather.outsiders.day`). The rest once nothing newer came between two
 *   askings, so that twenty accounts that fell silent together are one wake, `gather.outsiders.every`
 *   after the wake before at the soonest, and up to half that bound, so that it takes no room of
 *   what somebody waits for.
 * - Nothing while a window of the product's allowance is near its limit (`short`), and what asks
 *   nothing of the agent in a wake that begins no turn (ADR-0214).
 * - Told once: what there was is kept for each console (`Seen`), and nothing is marked as read
 *   there, which the agent does as it reads. A first contact begins as the runner first finds
 *   the sign-in: what waits unread from before is a number, said once.
 * - A console that could not be asked is none that has nothing: it stands so on the account's
 *   page, and the agent is told once, and again only where the reason is another.
 */
export function consolesSource(
  others: OtherConsoles,
  own: {
    readonly random: () => number;
    readonly short: () => boolean;
    /** How often they are asked; `CONSOLES_EVERY_MS` where left out. */
    readonly everyMs?: number | undefined;
  },
): WakeSource {
  return {
    ...consoles,
    async run(host, signal) {
      const every = own.everyMs ?? CONSOLES_EVERY_MS;
      const pause = (ms: number): Promise<void> =>
        host.wait(ms + Math.floor((own.random() * every) / 5), signal);
      const pass = passOf(host, signal, others, own.short);
      // Not as the runner starts: many are started at one moment, by a machine or an update.
      await pause(0);
      while (!signal.aborted) {
        await pass();
        await pause(every);
      }
    },
  };
}

function passOf(
  host: WakeHost,
  signal: AbortSignal,
  others: OtherConsoles,
  short: () => boolean,
): () => Promise<void> {
  const { kept } = host;
  const now = (): number => host.now?.() ?? 0;
  const nameOf = (one: OtherConsole): string => `${one.url} ${one.account ?? ""}`.slice(0, 180);
  /** Keeps a word under a name, and nothing where it stands there already: what is kept is written down where it changed. */
  const keep = (name: string, value: string): void => {
    if (kept.get(name) !== value) {
      kept.set(name, value);
    }
  };
  /** Keeps what there was at a console once the agent has been told, or had nothing to be told of it. */
  const keepSeen = ({ one, seen }: Found): void => {
    for (const [name, value] of seenAs(nameOf(one), seen)) {
      if (value === "") {
        kept.delete(name);
      } else {
        keep(name, value);
      }
    }
  };
  /** A moment that was kept; nothing where none was, or where it is still to come: the machine's clock was ahead as it was written. */
  const momentOf = (name: string): number => {
    const at = numberOf(kept.get(name));
    return at > now() ? 0 : at;
  };
  /** What the last asking found new, and since when something is: what is gathered waits until it is still. */
  let before = { of: "", since: 0 };
  /** Whether the page has a line of this source: none while there was never a console to ask. */
  let stood = false;

  /** Whether what is new is told now. */
  const due = (fresh: readonly Found[], kinds: readonly string[]): boolean => {
    const of = fresh
      .map((each) => [nameOf(each.one), ...each.fresh.map(({ mark }) => mark)].join(" "))
      .join("\n");
    const still = of === before.of;
    before = { of, since: before.of === "" ? now() : before.since };
    if (kinds.length === 0 || short()) {
      return false;
    }
    const { every, day } = outsiderBounds(host);
    const atOnce = kinds.some((kind) => AT_ONCE.has(kind));
    return (
      told() < (atOnce ? day : Math.ceil(day / 2)) &&
      (atOnce || (now() - momentOf("last") >= every && (still || now() - before.since >= every)))
    );
  };
  const today = (): number => Math.floor(now() / 86_400_000);
  /** How many wakes were raised today. */
  const told = (): number => {
    const [day, count] = (kept.get("day") ?? "").split(":");
    return numberOf(day) === today() ? numberOf(count) : 0;
  };

  const raise = async (key: string, says: readonly string[], waits: boolean): Promise<boolean> =>
    // One that waits is read with what wakes the agent next: until then no second is raised.
    !(waits && host.holds?.(key) === true) &&
    // A wake the account's own console could not be reached for is told at the next asking.
    (await host
      .raise({
        key,
        parts: says.map((line) => ({ says: line })),
        ...(waits ? { waits: true } : {}),
      })
      .catch(() => false));

  return async () => {
    // Sign-ins that do not read are none given up: what is kept of them stands.
    const all = await others().catch(() => undefined);
    if (all === undefined || signal.aborted) {
      return;
    }
    // What is kept of a console goes with the sign-in there.
    const names = new Set(all.map(nameOf));
    for (const name of [...kept.keys()]) {
      const [, of] = /^(?:seen|ids\d+|first|agent|off|fault|since):(.*)$/s.exec(name) ?? [];
      if (of !== undefined && !names.has(of)) {
        kept.delete(name);
      }
    }
    if (all.length === 0) {
      if (stood) {
        host.stands("waiting", "signed in at no other console");
      }
      return;
    }
    stood = true;
    const off = new Set(host.listens().flatMap((word) => (word.off ? [word.conversation] : [])));
    const found: Found[] = [];
    const faults: { readonly one: OtherConsole; readonly fault: Fault | typeof DEAF }[] = [];
    const said: string[] = [];
    /** How each stands, by its host: one that lets the account in no more is what no waiting mends. */
    const places = new Map<string, WakePlace>();
    const placed = (one: OtherConsole, state: WakePlace["state"], reason?: "signed_out"): void => {
      const name = new URL(one.url).host;
      const before = places.get(name);
      // Of two accounts at one console the one that stands worse is what is said of it.
      if (before === undefined || rankOf(before) > rankOf({ state, reason })) {
        places.set(name, { name, state, ...(reason === undefined ? {} : { reason }) });
      }
    };
    for (const one of all) {
      const name = nameOf(one);
      if (off.has(consolePlace(one.url))) {
        said.push(standsAs(one, "off"));
        continue;
      }
      if (one.unasked !== undefined) {
        continue;
      }
      const seen = seenOf(kept, name);
      if (seen === undefined && momentOf(`first:${name}`) === 0) {
        kept.set(`first:${name}`, `${now()}`);
      }
      const looked = await look(
        one,
        seen ?? { signal: 0, since: momentOf(`first:${name}`), ids: [] },
        kept.has(`off:${name}`),
        now(),
        signal,
      );
      if (signal.aborted) {
        return;
      }
      if (typeof looked !== "string") {
        said.push(standsAs(one, looked.deaf ? DEAF_THERE : undefined));
        if (!looked.deaf) {
          kept.delete(`fault:${name}`);
        } else if (kept.get(`fault:${name}`) !== DEAF) {
          faults.push({ one, fault: DEAF });
        }
        kept.delete(`since:${name}`);
        keep(`agent:${name}`, looked.agent ? "yes" : "no");
        found.push(looked);
        placed(one, "connected");
        continue;
      }
      placed(one, "waiting", looked === "sign_in" || looked === "out" ? "signed_out" : undefined);
      said.push(standsAs(one, FAULTS[looked][0]));
      if (momentOf(`since:${name}`) === 0) {
        kept.set(`since:${name}`, `${now()}`);
      }
      const lasts = now() - momentOf(`since:${name}`) >= CONSOLES_AWAY_MS;
      if (kept.get(`fault:${name}`) !== looked && (looked !== "away" || lasts)) {
        faults.push({ one, fault: looked });
      }
    }
    const worst = [...places.values()].sort((one, other) => rankOf(one) - rankOf(other));
    host.stands(
      worst[0]?.state ?? "connected",
      standsLine([...unaskedSaid(all), ...said]),
      worst[0]?.reason,
      worst,
    );

    const fresh = found.filter((each) => each.fresh.length > 0);
    const kinds = fresh.flatMap((each) => each.fresh.map(({ kind }) => kind));
    for (const each of found) {
      if (each.fresh.length === 0) {
        keepSeen(each);
      }
      if (each.fresh.length === 0 && each.unread === 0) {
        kept.delete(`first:${nameOf(each.one)}`);
      }
    }
    const tell = due(fresh, kinds);
    if (tell) {
      const waits = kinds.every(waitsOf);
      if (await raise(NEWS_KEY, newsSaid(fresh), waits)) {
        before = { of: "", since: 0 };
        kept.set("last", `${now()}`);
        kept.set("day", `${today()}:${told() + 1}`);
        for (const each of fresh) {
          const { one } = each;
          keepSeen(each);
          kept.set(`off:${nameOf(one)}`, "said");
          // With them went the number of all that is unread there.
          kept.delete(`first:${nameOf(one)}`);
        }
      }
    }
    // What asks nothing now: a console that cannot be asked, and where nothing new waits there
    // whose wake will say so, what one tells this member nothing of and what waits from before.
    const unsaid = found.filter((each) => each.off.length > 0 && each.fresh.length === 0);
    const old = found.filter(
      (each) => each.fresh.length === 0 && kept.has(`first:${nameOf(each.one)}`),
    );
    for (const { one, off: none } of found) {
      if (none.length === 0) {
        keep(`off:${nameOf(one)}`, "said");
      }
    }
    const state = [
      ...faults.map(({ one, fault }) =>
        fault === DEAF
          ? deafSaid(one)
          : faultSaid(
              one,
              fault,
              (kept.get(`agent:${nameOf(one)}`) ?? (one.self && "yes")) === "yes",
            ),
      ),
      ...old.map(beforeSaid),
      ...unsaid.map(offSaid),
    ];
    if (state.length > 0 && (await raise(STATE_KEY, state, true))) {
      for (const { one, fault } of faults) {
        kept.set(`fault:${nameOf(one)}`, fault);
      }
      for (const { one } of unsaid) {
        kept.set(`off:${nameOf(one)}`, "said");
      }
      for (const { one } of old) {
        kept.delete(`first:${nameOf(one)}`);
      }
    }
  };
}
