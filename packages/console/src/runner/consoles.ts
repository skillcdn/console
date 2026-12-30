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
import type { WakeHost, WakeSource } from "./types.js";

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

const FAULT_OF: Readonly<Record<string, Fault>> = {
  "auth.required": "sign_in",
  "auth.deactivated": "out",
  "auth.not_admitted": "out",
  "client.outdated": "version",
  "client.too_new": "version",
  "console.outdated": "version",
};

function faultOf(error: unknown): Fault {
  const code =
    typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
  return Object.hasOwn(FAULT_OF, code) ? (FAULT_OF[code] ?? "away") : "away";
}

/** What one console had for the account. */
interface Found {
  readonly one: OtherConsole;
  /** Whether the account is an agent account there: it reads all it was told as read. */
  readonly agent: boolean;
  readonly unread: number;
  /** The kinds of those the agent was not told of. */
  readonly fresh: readonly string[];
  /** The moment of the latest there is, in milliseconds. */
  readonly latest: number;
  /** The kinds an agent account is told of by itself, and this member there is not. */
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

/** Whether what is told under a kind only waits: a kind this package does not have may ask something. */
const waitsOf = (kind: string): boolean =>
  NOTIFICATION_KINDS.some((one) => one === kind && notificationWaits(one));

/** How many of each kind, those that wait for an answer first; a kind this package does not have is not named. */
function kindsSaid(kinds: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const kind of [...kinds].sort((a, b) => Number(AT_ONCE.has(b)) - Number(AT_ONCE.has(a)))) {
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
    ...(fresh.some((kind) => kind !== TELL)
      ? [lineFor(one, `console notifications${agent ? "" : " --unread"}`)]
      : []),
    ...(fresh.includes(TELL) ? [lineFor(one, "console agent signals me")] : []),
  ].join(" and ");

function newsSaid(fresh: readonly Found[]): string[] {
  return [
    "Word for you at another console you are a member of. Nobody supervises you by what they are there, and its projects and numbers are its own: every command for it carries --url",
    ...fresh.flatMap((found) => [
      `${whereSaid(found.one)}: ${found.fresh.length} new (${kindsSaid(found.fresh)})${found.agent ? "" : `, ${found.unread} unread`}. ${readsOf(found)}`,
      ...(found.off.length === 0 ? [] : [offSaid(found)]),
    ]),
    "Working there: references/another-console.md of the skill running-an-agent",
  ];
}

const faultSaid = (one: OtherConsole, fault: Fault): string =>
  `Your runner cannot ask ${whereSaid(one)} whether it has word for you: ${FAULTS[fault][1]}${
    fault === "sign_in"
      ? `. Sign in there again: ${lineToRun(`console login --url ${one.url}`)}`
      : ""
  }`;

/** What is kept of a number, nothing where it does not read as one. */
const numberOf = (value: string | undefined): number =>
  value !== undefined && /^\d{1,16}$/.test(value) ? Number(value) : 0;

/** What one console has for the account, asked of it alone. Of what it says, numbers, moments and names of kinds are read. */
async function look(
  one: OtherConsole,
  told: number,
  offKnown: boolean,
  signal: AbortSignal,
): Promise<Found | Fault> {
  const none = { one, agent: true, unread: 0, fresh: [], latest: told, off: [] };
  try {
    const me = await one.client.me(signal);
    if (me.person === null) {
      return "sign_in";
    }
    const agent = me.person.kind === "agent";
    const later = (at: string): boolean => Date.parse(at) > told;
    const tells: string[] = [];
    if (agent && typeof me.person.handle === "string") {
      // With a runner that console hears of its own, the account is woken by it.
      const { state } = await one.client.agent(me.person.handle, signal);
      if (state !== null && state.heardAt !== null && state.state !== "unheard") {
        return none;
      }
      // What its supervisors there told it is no notification. Its record is read with a
      // sign-in as the account itself, and with a token it made it is not.
      const { items } = await one.client
        .signals("me", { limit: LOOKED_AT }, signal)
        .catch(() => ({ items: [] }));
      tells.push(
        ...items.flatMap((item) => (item.kind === TELL && later(item.at) ? [item.at] : [])),
      );
    }
    const unread = me.notifications?.unread ?? 0;
    // What an agent account is told is read as it is made, and so its latest are asked for.
    const items =
      agent || unread > 0
        ? (await one.client.notifications({ unread: !agent, limit: LOOKED_AT }, signal)).items
        : [];
    const fresh = items.filter((item) => later(item.createdAt));
    const kinds =
      agent || offKnown ? undefined : (await one.client.notificationSettings(signal)).kinds;
    return {
      one,
      agent,
      unread,
      fresh: [...tells.map(() => TELL), ...fresh.map((item) => item.kind)],
      latest: Math.max(
        told,
        ...[...tells, ...fresh.map((item) => item.createdAt)].map((at) => Date.parse(at)),
      ),
      off:
        kinds === undefined
          ? []
          : NOTIFICATION_KINDS.filter(
              (kind) => NOTIFICATION_DEFAULTS.agent[kind] && kinds[kind] === false,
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
 * - Told once: the moment of the latest that was told is kept for each console, and nothing is
 *   marked as read there, which the agent does as it reads.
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
  /** What the last asking found new, and since when something is: what is gathered waits until it is still. */
  let before = { of: "", since: 0 };
  /** Whether the page has a line of this source: none while there was never a console to ask. */
  let stood = false;

  /** Whether what is new is told now. */
  const due = (fresh: readonly Found[], kinds: readonly string[]): boolean => {
    const of = fresh
      .map((each) => `${nameOf(each.one)} ${each.latest} ${each.fresh.length}`)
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
      (atOnce ||
        (now() - numberOf(kept.get("last")) >= every && (still || now() - before.since >= every)))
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
      const [, of] = /^(?:at|off|fault|since):(.*)$/s.exec(name) ?? [];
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
    const faults: { readonly one: OtherConsole; readonly fault: Fault }[] = [];
    const said: string[] = [];
    let failing = false;
    for (const one of all) {
      const name = nameOf(one);
      if (off.has(consolePlace(one.url))) {
        said.push(standsAs(one, "off"));
        continue;
      }
      const looked = await look(
        one,
        numberOf(kept.get(`at:${name}`)),
        kept.has(`off:${name}`),
        signal,
      );
      if (signal.aborted) {
        return;
      }
      if (typeof looked !== "string") {
        said.push(standsAs(one));
        kept.delete(`fault:${name}`);
        kept.delete(`since:${name}`);
        found.push(looked);
        continue;
      }
      failing = true;
      said.push(standsAs(one, FAULTS[looked][0]));
      if (!kept.has(`since:${name}`)) {
        kept.set(`since:${name}`, `${now()}`);
      }
      const lasts = now() - numberOf(kept.get(`since:${name}`)) >= CONSOLES_AWAY_MS;
      if (kept.get(`fault:${name}`) !== looked && (looked !== "away" || lasts)) {
        faults.push({ one, fault: looked });
      }
    }
    host.stands(failing ? "waiting" : "connected", standsLine(said));

    const fresh = found.filter((each) => each.fresh.length > 0);
    const kinds = fresh.flatMap((each) => each.fresh);
    const tell = due(fresh, kinds);
    if (tell) {
      const waits = kinds.every(waitsOf);
      if (await raise(NEWS_KEY, newsSaid(fresh), waits)) {
        before = { of: "", since: 0 };
        kept.set("last", `${now()}`);
        kept.set("day", `${today()}:${told() + 1}`);
        for (const { one, latest } of fresh) {
          kept.set(`at:${nameOf(one)}`, `${latest}`);
          kept.set(`off:${nameOf(one)}`, "said");
        }
      }
    }
    // What asks nothing now: a console that cannot be asked, and what one tells this member
    // nothing of, where nothing new waits there whose wake will say so.
    const unsaid = found.filter((each) => each.off.length > 0 && each.fresh.length === 0);
    for (const { one, off: none } of found) {
      if (none.length === 0) {
        kept.set(`off:${nameOf(one)}`, "said");
      }
    }
    const state = [
      ...faults.map((each) => faultSaid(each.one, each.fault)),
      ...unsaid.map(offSaid),
    ];
    if (state.length > 0 && (await raise(STATE_KEY, state, true))) {
      for (const { one, fault } of faults) {
        kept.set(`fault:${nameOf(one)}`, fault);
      }
      for (const { one } of unsaid) {
        kept.set(`off:${nameOf(one)}`, "said");
      }
    }
  };
}
