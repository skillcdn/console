import type {
  NoticeKey,
  RestNoticeCloseInput,
  RestNotices,
  RestStanding,
} from "@skillcdn/console/api";
import { NOTICE_KEYS } from "@skillcdn/console/api";
import { and, asc, eq, inArray, isNotNull, isNull, lt, or, type SQL, sql } from "drizzle-orm";
import { type AnyPgColumn, alias } from "drizzle-orm/pg-core";
import { answersFor } from "../../auth/policy.js";
import {
  type AccountKept,
  type Found,
  isMissed,
  isOff,
  type Kept,
  keptAfter,
  oneEach,
  type PluginKept,
  type Seen,
  saysIdle,
  seenOfAccount,
  seenOfBounds,
  seenOfDirectory,
  seenOfHosting,
  seenOfPlugin,
  seenOfToken,
  settled,
  thingOf,
  toneRank,
} from "../../own-notices.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentHosted,
  agentProductSignIns,
  agentRunners,
  agentSettings,
  memberDirectories,
  notifications,
  ownNotices,
  people,
  pluginNotices,
  sessions,
  workspaces,
} from "../schema.js";
import { tellPeople } from "./changes.js";
import { recordEvent } from "./events.js";
import { roleOf } from "./hosting.js";
import { isErased, type PersonRecord } from "./people.js";
import { tokensEnding } from "./tokens.js";

// The console's own notices as the database has them (ADR-0404): what is asked of it for the
// rules (`own-notices.ts`) to say what stands, whom each notice is for, and how each member
// stands to it. That is kept where a plugin's notice keeps it, under no plugin's key: who was
// told of which occasion, by which event, and who closed it. Of the thing itself it is kept since
// when it is broken, or well again, by the looks of the worker (`own_notices`).

/** The notices whose name stands on the page alone. */
const KEPT_OFF_EVENTS: readonly NoticeKey[] = ["environment", "token", "console_sign_in"];

/** The key the console's own stand under among the plugins'. */
const OWN = "";

/** A notice with the members it is for. */
export interface OwnNotice extends Found {
  readonly to: readonly string[];
  readonly account?:
    | { readonly id: string; readonly login: string; readonly handle: string | null }
    | undefined;
}

/** What a notice says, as an event and a page say it: that it is over is good to know and asks for nothing, whatever it was while it stood. */
const standingOf = ({ key, item, state, standing }: Found): RestStanding => ({
  key,
  item,
  ...standing,
  ...(state === "well" ? { state: "over", tone: "info" } : { state: "stands" }),
});

type Handle = Pick<Transaction, "select" | "selectDistinct" | "execute" | "insert">;

const isIn = and(eq(people.status, "active"), isNull(people.erasedAt));

/** The agent accounts that are in, each with what the console keeps of how it runs and where it is signed in. */
async function accountsKept(
  handle: Handle,
  workspaceId: string,
): Promise<{ readonly kept: AccountKept; readonly account: NonNullable<OwnNotice["account"]> }[]> {
  const givers = alias(people, "givers");
  const agents = and(eq(people.workspaceId, workspaceId), eq(people.kind, "agent"), isIn);
  const good = sql<boolean>`coalesce(${answersFor(givers)}, false)`;
  const [rows, linked, environments] = await Promise.all([
    handle
      .select({
        id: people.id,
        login: people.login,
        handle: people.handle,
        state: agentRunners.state,
        reason: agentRunners.reason,
        stateAt: agentRunners.stateAt,
        stateUntil: agentRunners.stateUntil,
        heardAt: agentRunners.heardAt,
        stopSignal: agentRunners.stopSignal,
        sources: agentRunners.sources,
        usage: agentRunners.usage,
        signIn: agentRunners.signIn,
        hosted: sql<boolean>`coalesce(${agentSettings.settings} ->> 'runs' = 'hosted', false)`,
        driver: sql<string | null>`${agentSettings.settings} ->> 'driver'`,
        waits: agentHosted.waits,
        hostedAt: agentHosted.updatedAt,
        restingAt: agentHosted.restingAt,
      })
      .from(people)
      .leftJoin(agentRunners, eq(agentRunners.personId, people.id))
      .leftJoin(agentSettings, eq(agentSettings.personId, people.id))
      .leftJoin(agentHosted, eq(agentHosted.personId, people.id))
      .where(agents)
      .orderBy(asc(people.id)),
    handle
      .select({
        personId: agentProductSignIns.personId,
        driver: agentProductSignIns.driver,
        version: agentProductSignIns.version,
        by: agentProductSignIns.linkedById,
        at: agentProductSignIns.linkedAt,
        endsAt: agentProductSignIns.endsAt,
        outAt: agentProductSignIns.outAt,
        good,
      })
      .from(agentProductSignIns)
      .innerJoin(people, eq(people.id, agentProductSignIns.personId))
      .innerJoin(givers, eq(givers.id, agentProductSignIns.linkedById))
      .where(agents),
    handle
      .select({
        id: sessions.id,
        personId: sessions.personId,
        name: sessions.name,
        by: givers.id,
        at: sessions.createdAt,
        endsAt: sessions.expiresAt,
        good,
      })
      .from(sessions)
      .innerJoin(people, eq(people.id, sessions.personId))
      .innerJoin(givers, eq(givers.id, sessions.madeById))
      .where(and(agents, eq(sessions.madeFor, "environment")))
      .orderBy(asc(sessions.createdAt), asc(sessions.id)),
  ]);
  const environmentsOf = Map.groupBy(environments, (one) => one.personId);
  return rows.map(({ id, login, handle: called, ...row }) => ({
    account: { id, login, handle: called },
    kept: {
      id,
      state: row.state,
      reason: row.reason,
      stateAt: row.stateAt,
      stateUntil: row.stateUntil,
      heardAt: row.heardAt,
      stopped: row.stopSignal !== null,
      sources: row.sources ?? [],
      usage: row.usage,
      signInEndsAt: row.signIn?.endsAt,
      hosted: row.hosted,
      waits: row.waits,
      hostedAt: row.hostedAt,
      resting: row.hosted && row.restingAt !== null,
      linked: linked.find((one) => one.personId === id && one.driver === row.driver),
      environments: (environmentsOf.get(id) ?? []).map((one) => ({
        ...one,
        name: one.name ?? "",
      })),
    },
  }));
}

/**
 * Whoever answers for each of some accounts: the nearest above it in the reporting line who is
 * in, and where that is an account that does not run, which reads nothing until it does, those
 * above it as well, up to the first who reads what they are told.
 */
async function answeringFor(
  handle: Handle,
  accountIds: readonly string[],
  idle: ReadonlySet<string>,
): Promise<ReadonlyMap<string, readonly string[]>> {
  if (accountIds.length === 0) {
    return new Map();
  }
  // The line never loops (ADR-0021); the bound is for a row nobody could write.
  const { rows } = await handle.execute<{ account: string; id: string }>(sql`
    with recursive line(account, id, far) as (
      select ${people.id}, ${people.managerId}, 1 from ${people}
        where ${people.id} = any(${sql.param(accountIds)}::uuid[]) and ${people.managerId} is not null
      union all
      select line.account, above.manager_id, line.far + 1
        from line join people as above on above.id = line.id
        where (above.status <> 'active' or above.id = any(${sql.param([...idle])}::uuid[]))
          and above.manager_id is not null and line.far < 100
    )
    select line.account, line.id
      from line join people as above on above.id = line.id
      where above.status = 'active'
      order by line.account, line.far`);
  return new Map(
    [...Map.groupBy(rows, (row) => row.account)].map(([account, line]) => [
      account,
      line.map((row) => row.id),
    ]),
  );
}

async function administratorsOf(handle: Handle, workspaceId: string): Promise<string[]> {
  const rows = await handle
    .select({ id: people.id })
    .from(people)
    .where(and(eq(people.workspaceId, workspaceId), eq(people.role, "admin"), isIn))
    .orderBy(asc(people.id));
  return rows.map((row) => row.id);
}

/**
 * The notices with the members each is for: whoever answers for the account, or alone can mend
 * the thing, and the administrators for what is the workspace's own, and for an account nobody
 * who reads it answers for. Who does not run is told all the same: it is theirs once they do.
 */
async function addressed(
  handle: Handle,
  workspaceId: string,
  found: readonly Found[],
  accounts: ReadonlyMap<string, NonNullable<OwnNotice["account"]>>,
  idle: ReadonlySet<string>,
): Promise<OwnNotice[]> {
  const above = await answeringFor(
    handle,
    [
      ...new Set(
        found.flatMap((one) =>
          one.state === "stands" && one.about !== undefined ? [one.about] : [],
        ),
      ),
    ],
    idle,
  );
  let administrators: string[] | undefined;
  const all: OwnNotice[] = [];
  for (const one of found) {
    const { about, whom } = one;
    const to = new Set<string>();
    if (one.state === "stands") {
      const isRead = () => [...to].some((id) => !idle.has(id));
      if (typeof whom === "object") {
        to.add(whom.member);
      }
      if (about !== undefined && !isRead()) {
        for (const id of above.get(about) ?? []) {
          to.add(id);
        }
      }
      // What is a member's own is nobody else's to mend, whether they read it now or not.
      if (!isRead() && (about !== undefined || whom === "administrators")) {
        administrators ??= await administratorsOf(handle, workspaceId);
        for (const id of administrators) {
          // Nobody supervises themselves: an account that administers is not whom it answers to.
          if (id !== about) {
            to.add(id);
          }
        }
      }
      if (one.itself === true && about !== undefined) {
        to.add(about);
      }
    }
    all.push({
      ...one,
      to: [...to],
      account: about === undefined ? undefined : accounts.get(about),
    });
  }
  return all;
}

/** Hears of one thing that could not be kept or told, which keeps no other from being: the next look tries it again. */
type Failed = (thing: Pick<Seen, "key" | "item">, error: unknown) => void;

/** What was kept of the things of some keys by the looks before, by the thing. */
async function keptOf(
  handle: Handle,
  workspaceId: string,
  keys: readonly NoticeKey[],
): Promise<ReadonlyMap<string, Kept>> {
  const rows = await handle
    .select()
    .from(ownNotices)
    .where(and(eq(ownNotices.workspaceId, workspaceId), inArray(ownNotices.notice, [...keys])));
  return new Map(
    rows.map(({ notice, item, what, brokenAt, goneAt, wellAt }) => [
      `${notice} ${item}`,
      { what, brokenAt, goneAt, wellAt },
    ]),
  );
}

/** On a row that says a thing by its notice and its item: whether it is one of these. */
const amongThings = (
  { notice, item }: Record<"notice" | "item", AnyPgColumn>,
  things: readonly string[],
): SQL => sql`${notice} || ' ' || ${item} = any(${sql.param(things)}::text[])`;

/**
 * Has the pages ask again of whoever was told of some things that are not seen broken any more:
 * they stand on none from then on, while it is said only once it lasted that they are mended.
 */
async function nudge(
  handle: Handle,
  workspaceId: string,
  things: readonly string[],
): Promise<void> {
  if (things.length > 0) {
    const told = await handle
      .selectDistinct({ id: pluginNotices.personId })
      .from(pluginNotices)
      .where(and(ofOwn(workspaceId), amongThings(pluginNotices, things)));
    await tellPeople(
      handle,
      told.map((one) => one.id),
    );
  }
}

/**
 * Keeps what a look saw of the things of some keys, and forgets those that are well for good or
 * there no more: what is kept by then. What of it cannot be written holds for this look alone.
 */
async function keepSeen(
  database: Database,
  { workspaceId, now, failed }: Looking,
  keys: readonly NoticeKey[],
  seen: readonly Seen[],
): Promise<ReadonlyMap<string, Kept>> {
  const handle = drizzleOf(database);
  const before = await keptOf(handle, workspaceId, keys);
  const after = new Map<string, Kept>();
  const changed: { readonly one: Seen; readonly kept: Kept }[] = [];
  for (const one of seen) {
    const thing = thingOf(one);
    const kept = keptAfter(one, before.get(thing), now);
    if (kept !== undefined) {
      after.set(thing, kept);
      if (kept !== before.get(thing)) {
        changed.push({ one, kept });
      }
    }
  }
  const write = (some: typeof changed) =>
    handle
      .insert(ownNotices)
      .values(
        some.map(({ one, kept }) => ({ workspaceId, notice: one.key, item: one.item, ...kept })),
      )
      .onConflictDoUpdate({
        target: [ownNotices.workspaceId, ownNotices.notice, ownNotices.item],
        set: {
          what: sql`excluded.what`,
          brokenAt: sql`excluded.broken_at`,
          goneAt: sql`excluded.gone_at`,
          wellAt: sql`excluded.well_at`,
        },
      });
  if (changed.length > 0) {
    try {
      await write(changed);
    } catch {
      // One of them the database does not take, and with it none: each by itself, while there is a
      // database to ask.
      await handle.execute(sql`select 1`);
      for (const { one, kept } of changed) {
        try {
          await write([{ one, kept }]);
        } catch (error) {
          failed(one, error);
        }
      }
    }
  }
  await nudge(
    handle,
    workspaceId,
    changed
      .map(({ one }) => thingOf(one))
      .filter((thing) => before.get(thing)?.goneAt === null && after.get(thing)?.goneAt !== null),
  );
  const gone = [...before.keys()].filter((thing) => !after.has(thing));
  if (gone.length > 0) {
    await handle
      .delete(ownNotices)
      .where(and(eq(ownNotices.workspaceId, workspaceId), amongThings(ownNotices, gone)));
  }
  return after;
}

/** The row that keeps when the console began to look: of no notice, so that no look at any reads it. */
const BEGAN = { notice: "", item: "", what: "" };
/** What was broken for so long before the console first looked is no news to anybody. */
const LONG_BROKEN_MS = 86_400_000;
/**
 * For how long after its first look the console finds what was broken before it: a quiet
 * workspace is looked at every few minutes, and what runs accounts at the console says its first
 * word a moment later. What it finds after that is new to it, since whenever it says it is so.
 */
const FIRST_LOOKS_MS = 3_600_000;

/** Since when the console looks at what broke in a workspace, which is its first look: what a release before this one left broken would else be told all at once. */
async function looksFrom(handle: Handle, workspaceId: string, now: Date): Promise<Date> {
  const [kept] = await handle
    .select({ at: ownNotices.brokenAt })
    .from(ownNotices)
    .where(and(eq(ownNotices.workspaceId, workspaceId), eq(ownNotices.notice, BEGAN.notice)));
  if (kept !== undefined) {
    return kept.at;
  }
  await handle
    .insert(ownNotices)
    .values({ ...BEGAN, workspaceId, brokenAt: now })
    .onConflictDoNothing();
  return now;
}

/** What the database knows of: everything but the plugins, which the process that runs them does, and who came in, which is news. */
const knownHere = (): readonly NoticeKey[] =>
  NOTICE_KEYS.filter((key) => key !== "plugin" && key !== "joined");

/** Of which workspace a look is, and when, and who hears of what fails in it. */
interface Looking {
  readonly workspaceId: string;
  readonly now: Date;
  readonly failed: Failed;
  /** For how long the process that looks has run, before which it cannot say who is silent; long enough when left out. */
  readonly upForMs?: number | undefined;
}

/** A look at everything of some keys: how each is, and the agent accounts they are of. */
interface Look {
  readonly seen: readonly Seen[];
  readonly accounts: ReadonlyMap<string, NonNullable<OwnNotice["account"]>>;
  /** Those of the accounts that run nowhere, by nobody's fault, and those that are to run at the console. */
  readonly off: readonly string[];
  readonly hosted: readonly string[];
}

/** How everything that may be broken is now, as the database says. */
async function seenHere(database: Database, workspaceId: string, now: Date): Promise<Look> {
  const handle = drizzleOf(database);
  const [hosting, ending, accounts, directories, [workspace]] = await Promise.all([
    roleOf(database, workspaceId, now),
    tokensEnding(handle, workspaceId, now),
    accountsKept(handle, workspaceId),
    handle
      .select({
        host: memberDirectories.host,
        connected: sql<boolean>`${memberDirectories.token} is not null`,
        connectedById: memberDirectories.connectedById,
        connectedAt: memberDirectories.connectedAt,
        failingSince: memberDirectories.failingSince,
        failure: memberDirectories.failure,
        toldAt: memberDirectories.toldAt,
        updatedAt: memberDirectories.updatedAt,
      })
      .from(memberDirectories)
      .where(eq(memberDirectories.workspaceId, workspaceId)),
    handle
      .select({ near: workspaces.boundsNear })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId)),
  ]);
  const kept = accounts.map((one) => one.kept);
  return {
    seen: oneEach([
      ...seenOfHosting(kept, hosting),
      ...kept.flatMap((one) => seenOfAccount(one, hosting, now)),
      ...ending.flatMap((one) => seenOfToken(one, now)),
      ...directories.flatMap((one) => seenOfDirectory(one, now)),
      ...seenOfBounds(workspace?.near ?? []),
    ]),
    accounts: new Map(accounts.map(({ account }) => [account.id, account])),
    off: kept.filter(isOff).map((one) => one.id),
    hosted: kept.filter((one) => one.hosted).map((one) => one.id),
  };
}

/** What was seen, by how long it is so, with the members it is for. */
function settledFor(
  handle: Handle,
  workspaceId: string,
  { seen, accounts, off, hosted }: Look,
  kept: ReadonlyMap<string, Kept>,
  now: Date,
  upForMs?: number,
): Promise<OwnNotice[]> {
  const found = seen.map((one) => settled(one, kept.get(thingOf(one)), now, upForMs));
  const idle = found.flatMap((one) =>
    !saysIdle(one, kept.get(thingOf(one)), now)
      ? []
      : one.about === undefined
        ? hosted
        : [one.about],
  );
  return addressed(handle, workspaceId, found, accounts, new Set([...off, ...idle]));
}

/** The notices of everything the database knows of, for a page to show. */
export async function noticesKept(
  database: Database,
  workspaceId: string,
  now: Date,
): Promise<OwnNotice[]> {
  const handle = drizzleOf(database);
  const [look, kept] = await Promise.all([
    seenHere(database, workspaceId, now),
    keptOf(handle, workspaceId, knownHere()),
  ]);
  return settledFor(handle, workspaceId, look, kept, now);
}

const seenOfPlugins = (plugins: readonly PluginKept[]): Look => ({
  seen: plugins.map(seenOfPlugin),
  accounts: new Map(),
  off: [],
  hosted: [],
});

/** The same of the plugins, as the process that runs them finds them. */
export async function noticesOfPlugins(
  database: Database,
  workspaceId: string,
  plugins: readonly PluginKept[],
  now: Date,
): Promise<OwnNotice[]> {
  const handle = drizzleOf(database);
  const kept = await keptOf(handle, workspaceId, ["plugin"]);
  return settledFor(handle, workspaceId, seenOfPlugins(plugins), kept, now);
}

/** How a member stands to one of the notices: a row of `plugin_notices` under no plugin's key. */
interface Mark {
  readonly notice: string;
  readonly item: string;
  readonly personId: string;
  readonly occasion: string;
  /** Since when it is over for them: what the row says is of the past, and it goes a while after. */
  readonly clearedAt: Date | null;
  readonly closedAt: Date | null;
  readonly toldEventId: number | null;
  readonly toldAt: Date | null;
}

const markColumns = {
  notice: pluginNotices.notice,
  item: pluginNotices.item,
  personId: pluginNotices.personId,
  occasion: pluginNotices.occasion,
  clearedAt: pluginNotices.clearedAt,
  closedAt: pluginNotices.closedAt,
  toldEventId: pluginNotices.toldEventId,
  toldAt: pluginNotices.toldAt,
};

const ofOwn = (workspaceId: string): SQL | undefined =>
  and(eq(pluginNotices.workspaceId, workspaceId), eq(pluginNotices.pluginKey, OWN));

const markKey = [
  pluginNotices.workspaceId,
  pluginNotices.pluginKey,
  pluginNotices.notice,
  pluginNotices.personId,
  pluginNotices.item,
];

/** On a row of the marks: whether it is one of these, whatever their number. */
const amongMarks = (marks: readonly Pick<Mark, "notice" | "item" | "personId">[]): SQL =>
  sql`(${pluginNotices.notice}, ${pluginNotices.item}, ${pluginNotices.personId}) in (select * from unnest(${sql.param(
    marks.map((mark) => mark.notice),
  )}::text[], ${sql.param(marks.map((mark) => mark.item))}::text[], ${sql.param(
    marks.map((mark) => mark.personId),
  )}::uuid[]))`;

const markOf = (one: Pick<Found, "key" | "item">, personId: string): string =>
  `${one.key} ${personId} ${one.item}`;

/** Whether a member closed what stands, and not something it stood for before. */
const isClosed = (mark: Mark | undefined, notice: Found): boolean =>
  mark !== undefined &&
  mark.closedAt !== null &&
  mark.clearedAt === null &&
  mark.occasion === notice.occasion;

const rankOf = (notice: Found): number =>
  toneRank(notice.standing.tone) * NOTICE_KEYS.length + NOTICE_KEYS.indexOf(notice.key);

/** How many notices one member is answered: of more than that, how many. */
const ANSWERED_AT_MOST = 50;

/** What of the notices stands for one member and was not closed by them, the gravest first and of those the last to begin. */
export async function noticesFor(
  database: Database,
  workspaceId: string,
  personId: string,
  notices: readonly OwnNotice[],
): Promise<RestNotices> {
  const theirs = notices.filter((one) => one.state === "stands" && one.to.includes(personId));
  if (theirs.length === 0) {
    return { items: [], more: 0 };
  }
  const rows = await drizzleOf(database)
    .select(markColumns)
    .from(pluginNotices)
    .where(and(ofOwn(workspaceId), eq(pluginNotices.personId, personId)));
  const marks = new Map(
    rows.map((row) => [markOf({ key: row.notice as NoticeKey, item: row.item }, personId), row]),
  );
  const open = theirs
    .filter((one) => !isClosed(marks.get(markOf(one, personId)), one))
    .sort(
      (one, other) =>
        rankOf(one) - rankOf(other) ||
        (other.standing.since ?? "").localeCompare(one.standing.since ?? ""),
    );
  return {
    items: open.slice(0, ANSWERED_AT_MOST).map((one) => ({
      ...standingOf(one),
      occasion: one.occasion,
      closes: one.closes,
      account: one.account === undefined ? null : (one.account.handle ?? one.account.login),
    })),
    more: Math.max(0, open.length - ANSWERED_AT_MOST),
  };
}

/** What told some members of what is over for them, or closed, is read: their bell is not marked for it any more. */
async function readWhatTold(
  tx: Transaction,
  marks: readonly Pick<Mark, "personId" | "toldEventId">[],
  now: Date,
): Promise<void> {
  const told = marks.filter((mark) => mark.toldEventId !== null);
  if (told.length > 0) {
    await tx
      .update(notifications)
      .set({ readAt: now })
      .where(
        and(
          isNull(notifications.readAt),
          sql`(${notifications.personId}, ${notifications.eventId}) in (select * from unnest(${sql.param(
            told.map((mark) => mark.personId),
          )}::uuid[], ${sql.param(told.map((mark) => mark.toldEventId))}::bigint[]))`,
        ),
      );
  }
}

/**
 * Whether a notice of the console's own that a member was told of stands for them still, neither
 * closed nor over: that it is mended they are told by it, and by nothing else before.
 */
export async function isToldAndStands(
  database: Database,
  of: {
    readonly workspaceId: string;
    readonly personId: string;
    readonly key: NoticeKey;
    readonly item: string;
  },
): Promise<boolean> {
  const [mark] = await drizzleOf(database)
    .select({ item: pluginNotices.item })
    .from(pluginNotices)
    .where(
      and(
        ofOwn(of.workspaceId),
        eq(pluginNotices.personId, of.personId),
        eq(pluginNotices.notice, of.key),
        eq(pluginNotices.item, of.item),
        isNotNull(pluginNotices.toldEventId),
        isNull(pluginNotices.closedAt),
        isNull(pluginNotices.clearedAt),
      ),
    )
    .limit(1);
  return mark !== undefined;
}

/**
 * Keeps that a member closed a notice, for the occasion it stood for: they see it no more, and
 * are told nothing more of it, until it is about something else.
 */
export async function closeOwnNotice(
  tx: Transaction,
  input: {
    readonly workspaceId: string;
    readonly personId: string;
    readonly key: NoticeKey;
    readonly item: string;
    readonly occasion: string;
    readonly now: Date;
  },
): Promise<void> {
  const { workspaceId, personId, key, item, occasion, now } = input;
  if (await isErased(tx, personId)) {
    return;
  }
  const [mark] = await tx
    .insert(pluginNotices)
    .values({
      workspaceId,
      pluginKey: OWN,
      notice: key,
      personId,
      item,
      occasion,
      closedAt: now,
    })
    .onConflictDoUpdate({
      target: markKey,
      set: { occasion, closedAt: now, clearedAt: null },
    })
    .returning(markColumns);
  await readWhatTold(tx, mark === undefined ? [] : [mark], now);
  await tellPeople(tx, [personId]);
}

/** The same as the member asks it: of what stands for them, of the occasion they were shown, where it may be closed. */
export async function closeNoticeFor(
  database: Database,
  person: Pick<PersonRecord, "id" | "workspaceId">,
  notices: readonly OwnNotice[],
  shown: RestNoticeCloseInput,
  now: Date,
): Promise<void> {
  const notice = notices.find(
    (one) =>
      one.key === shown.key &&
      one.item === shown.item &&
      one.occasion === shown.occasion &&
      one.state === "stands" &&
      one.closes &&
      one.to.includes(person.id),
  );
  if (notice !== undefined) {
    const { key, item, occasion } = notice;
    await drizzleOf(database).transaction((tx) =>
      closeOwnNotice(tx, {
        workspaceId: person.workspaceId,
        personId: person.id,
        key,
        item,
        occasion,
        now,
      }),
    );
  }
}

/** How long a member is told nothing more of a thing after they were told of it, so that what breaks and mends all day long is not told each time: it stands on their front page meanwhile. */
const TOLD_AGAIN_AFTER_MS = 3_600_000;
/** How much is told in one transaction: it holds the workspace, and whatever else is written there waits for it. */
const TOLD_AT_ONCE = 50;
/** How long the row of what is over is kept, for the hour above and for what is told of it to be read by. */
const OVER_KEPT_MS = 86_400_000;

/** What one pass has to tell and to put right. */
interface Plan {
  readonly tell: readonly { readonly notice: OwnNotice; readonly to: readonly string[] }[];
  readonly over: readonly { readonly notice: OwnNotice; readonly marks: readonly Mark[] }[];
  /** Over with nobody told so: the thing is there no more, or theirs no more, or they closed it. */
  readonly gone: readonly Mark[];
  readonly old: readonly Mark[];
}

/**
 * Which of the members who were told of what does not stand now, or closed it, it is for still:
 * whom it was told to is found of what stands alone, and the account may have been put under
 * somebody else since. Whoever answers for the account hears that it is mended, the nearest or
 * not, and an administrator what is the workspace's.
 */
async function stillTheirs(
  handle: Handle,
  workspaceId: string,
  marks: readonly Mark[],
  things: ReadonlyMap<string, OwnNotice>,
): Promise<ReadonlySet<Mark>> {
  const asked = marks.flatMap((mark) => {
    const notice = things.get(`${mark.notice} ${mark.item}`);
    return notice === undefined || notice.state === "stands" || mark.clearedAt !== null
      ? []
      : [{ mark, about: notice.about, whom: notice.whom }];
  });
  if (asked.length === 0) {
    return new Set();
  }
  const pairs = asked.filter(({ about }) => about !== undefined);
  const givers = alias(people, "givers");
  const [administrators, answering] = await Promise.all([
    administratorsOf(handle, workspaceId),
    pairs.length === 0
      ? { rows: [] }
      : handle.execute<{ account: string; person: string }>(sql`
          select distinct ${people.id} as account, ${givers.id} as person
            from unnest(${sql.param(pairs.map(({ about }) => about))}::uuid[],
                ${sql.param(pairs.map(({ mark }) => mark.personId))}::uuid[]) as pair(account, person)
              join ${people} on ${people.id} = pair.account
              join ${people} as givers on ${givers.id} = pair.person
            where ${answersFor(givers)}`),
  ]);
  const answers = new Set(answering.rows.map(({ account, person }) => `${account} ${person}`));
  return new Set(
    asked
      .filter(({ mark: { personId }, about, whom }) =>
        about !== undefined
          ? about === personId || answers.has(`${about} ${personId}`)
          : typeof whom === "object"
            ? whom.member === personId
            : administrators.includes(personId),
      )
      .map(({ mark }) => mark),
  );
}

function planOf(
  marks: readonly Mark[],
  notices: readonly OwnNotice[],
  byThing: ReadonlyMap<string, OwnNotice>,
  still: ReadonlySet<Mark>,
  now: Date,
): Plan {
  const byMember = new Map(
    marks.map((mark) => [
      markOf({ key: mark.notice as NoticeKey, item: mark.item }, mark.personId),
      mark,
    ]),
  );
  const tell = notices.flatMap((notice) => {
    const to =
      notice.state !== "stands"
        ? []
        : notice.to.filter((personId) => {
            const mark = byMember.get(markOf(notice, personId));
            return (
              mark === undefined ||
              // Of this occasion they were told, or closed it, while it stood.
              ((mark.clearedAt !== null ||
                mark.occasion !== notice.occasion ||
                (mark.toldAt === null && mark.closedAt === null)) &&
                (mark.toldAt === null ||
                  // By how far off that is: a clock that was ahead and is set right told in what is to come.
                  Math.abs(now.getTime() - mark.toldAt.getTime()) >= TOLD_AGAIN_AFTER_MS))
            );
          });
    return to.length === 0 ? [] : [{ notice, to }];
  });
  const over = new Map<OwnNotice, Mark[]>();
  const gone: Mark[] = [];
  const old: Mark[] = [];
  for (const mark of marks) {
    const notice = byThing.get(`${mark.notice} ${mark.item}`);
    const theirs = notice?.state === "stands" ? notice.to.includes(mark.personId) : still.has(mark);
    if (theirs && notice?.state !== "well") {
      continue;
    }
    if (mark.clearedAt !== null) {
      if (now.getTime() - mark.clearedAt.getTime() >= OVER_KEPT_MS) {
        old.push(mark);
      }
    } else if (
      theirs &&
      notice !== undefined &&
      mark.toldEventId !== null &&
      mark.closedAt === null
    ) {
      over.set(notice, [...(over.get(notice) ?? []), mark]);
    } else {
      gone.push(mark);
    }
  }
  return { tell, over: [...over].map(([notice, of]) => ({ notice, marks: of })), gone, old };
}

const hasWork = (plan: Plan): boolean =>
  plan.tell.length + plan.over.length + plan.gone.length + plan.old.length > 0;

/** Holds the workspace, so that of two processes that tell at once the second finds what the first told. */
const holdWorkspace = (tx: Transaction, workspaceId: string) =>
  tx
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .for("no key update");

/** Of some members, those that were not erased meanwhile, each held so until the end: nothing is kept for one that was (ADR-0352). */
async function stillHere(tx: Transaction, personIds: readonly string[]): Promise<string[]> {
  const here: string[] = [];
  for (const id of [...personIds].sort()) {
    if (!(await isErased(tx, id))) {
      here.push(id);
    }
  }
  return here;
}

/** Whether the account a notice is of was erased since, held as it is until the end where it was not: nothing is written of one that was. */
const isOfErased = async (tx: Transaction, { account }: OwnNotice): Promise<boolean> =>
  account !== undefined && (await isErased(tx, account.id));

/** Writes the event that tells of a notice, of no account that was erased since. */
async function record(
  tx: Transaction,
  workspaceId: string,
  notice: OwnNotice,
  members: number,
  by: string | undefined,
  now: Date,
): Promise<number> {
  const { account } = notice;
  const [mender] =
    by === undefined
      ? []
      : await tx
          .select({ id: people.id })
          .from(people)
          .where(and(eq(people.id, by), isIn))
          .for("key share");
  const { name, problems, reasons, ...standing } = standingOf(notice);
  return recordEvent(tx, {
    workspaceId,
    kind: "workspace.notified",
    actor: mender,
    data: {
      standing: {
        ...standing,
        // What somebody called an environment or a token is theirs, and an event stays for good; and the
        // address of another console, which a runner says, is a link in a messenger.
        ...(name === undefined || KEPT_OFF_EVENTS.includes(notice.key) ? {} : { name }),
        ...(problems === undefined ? {} : { problems: problems.slice(0, 1) }),
        ...(reasons === undefined ? {} : { reasons: reasons.slice(0, 1) }),
      },
      members,
      ...(account === undefined
        ? {}
        : {
            personId: account.id,
            login: account.login,
            ...(account.handle === null ? {} : { handle: account.handle }),
          }),
    },
    now,
  });
}

/**
 * Tells of the notices of these keys, one event a notice for all it is new to, and says that
 * those are over which are: to whoever was told, but the one who mended it. Each member is told
 * of an occasion once, whatever becomes of the process and however many there are; the event says
 * who, by the marks that name it, and the board's pass over the feed makes their notifications
 * (`toldOf`). What cannot be told of one keeps no other from being. How many events it wrote.
 */
export async function tellOwnNotices(
  database: Database,
  input: {
    readonly keys: readonly NoticeKey[];
    readonly notices: readonly OwnNotice[];
    /** Which of them stand on the front page alone: whoever each is for is taken to know of it, and no event says it. */
    readonly quiet?: ((notice: OwnNotice) => boolean) | undefined;
  } & Looking,
): Promise<number> {
  const { workspaceId, notices, now, failed, quiet = () => false } = input;
  const byThing = new Map(notices.map((one) => [thingOf(one), one]));
  const read = async (handle: Handle): Promise<Plan> => {
    const marks = await handle
      .select(markColumns)
      .from(pluginNotices)
      .where(and(ofOwn(workspaceId), inArray(pluginNotices.notice, [...input.keys])));
    const still = await stillTheirs(handle, workspaceId, marks, byThing);
    return planOf(marks, notices, byThing, still, now);
  };
  if (!hasWork(await read(drizzleOf(database)))) {
    return 0;
  }
  let written = 0;
  // What was gone through, told or not: of an account that was erased meanwhile there is nothing.
  const done = new Set<string>();
  let atOnce = TOLD_AT_ONCE;
  for (let left = true; left; ) {
    let some: readonly OwnNotice[] = [];
    try {
      const told = await drizzleOf(database).transaction(async (tx) => {
        await holdWorkspace(tx, workspaceId);
        const plan = await read(tx);
        const all = [
          ...plan.tell.map((one) => ({ ...one, marks: undefined })),
          ...plan.over.map((one) => ({ ...one, to: undefined })),
        ].filter(({ notice }) => !done.has(thingOf(notice)));
        const turn = all.slice(0, atOnce);
        some = turn.map(({ notice }) => notice);
        if (turn.length === 0) {
          await clear(tx, workspaceId, plan, now);
          return { events: 0, left: false };
        }
        let events = 0;
        for (const { notice, to, marks } of turn) {
          events +=
            to !== undefined
              ? await tellOf(tx, workspaceId, notice, to, quiet(notice), now)
              : await tellOver(tx, workspaceId, notice, marks, now);
        }
        return { events, left: true };
      });
      written += told.events;
      left = told.left;
    } catch (error) {
      const [one] = some;
      if (one === undefined) {
        throw error;
      }
      if (atOnce > 1) {
        // Nobody was told of any of them: each by itself from here on, for the one to fail alone.
        atOnce = 1;
        continue;
      }
      failed(one, error);
    }
    for (const notice of some) {
      done.add(thingOf(notice));
    }
  }
  return written;
}

/** Tells some members of what stands; one event, or none where that is quiet, or where nobody of them is there any more. */
async function tellOf(
  tx: Transaction,
  workspaceId: string,
  notice: OwnNotice,
  to: readonly string[],
  isQuiet: boolean,
  now: Date,
): Promise<number> {
  const here = await stillHere(tx, to);
  if (here.length === 0 || (await isOfErased(tx, notice))) {
    return 0;
  }
  const toldEventId = isQuiet
    ? null
    : await record(tx, workspaceId, notice, here.length, undefined, now);
  await tx
    .insert(pluginNotices)
    .values(
      here.map((personId) => ({
        workspaceId,
        pluginKey: OWN,
        notice: notice.key,
        personId,
        item: notice.item,
        occasion: notice.occasion,
        toldEventId,
        toldAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: markKey,
      set: {
        occasion: notice.occasion,
        clearedAt: null,
        closedAt: null,
        toldEventId,
        toldAt: now,
      },
    });
  await tellPeople(tx, here);
  return isQuiet ? 0 : 1;
}

/** Tells those who were told that it is mended, but whoever did it. */
async function tellOver(
  tx: Transaction,
  workspaceId: string,
  notice: OwnNotice,
  marks: readonly Mark[],
  now: Date,
): Promise<number> {
  const { mended } = notice;
  const by = marks.some((mark) => mended !== undefined && mended.at >= (mark.toldAt ?? now))
    ? mended?.by
    : undefined;
  await readWhatTold(tx, marks, now);
  const toldEventId = (await isOfErased(tx, notice))
    ? null
    : await record(tx, workspaceId, notice, marks.length, by, now);
  await tx
    .update(pluginNotices)
    .set({ clearedAt: now, toldEventId })
    .where(and(ofOwn(workspaceId), amongMarks(marks)));
  await tellPeople(
    tx,
    marks.map((mark) => mark.personId),
  );
  return toldEventId === null ? 0 : 1;
}

/** Puts right how members stand to what is over with nobody told so, and forgets what was over long ago. */
async function clear(
  tx: Transaction,
  workspaceId: string,
  plan: Pick<Plan, "gone" | "old">,
  now: Date,
): Promise<void> {
  if (plan.gone.length > 0) {
    await readWhatTold(tx, plan.gone, now);
    await tx
      .update(pluginNotices)
      .set({ clearedAt: now, toldEventId: null })
      .where(and(ofOwn(workspaceId), amongMarks(plan.gone)));
    await tellPeople(
      tx,
      plan.gone.map((mark) => mark.personId),
    );
  }
  if (plan.old.length > 0) {
    await tx.delete(pluginNotices).where(and(ofOwn(workspaceId), amongMarks(plan.old)));
  }
}

/** One look of the worker's at everything the database knows of: keeps what it sees, and tells of what is new. How many events it wrote. */
export async function lookForNotices(database: Database, input: Looking): Promise<number> {
  const { workspaceId, now } = input;
  const look = await seenHere(database, workspaceId, now);
  const keys = knownHere();
  const kept = await keepSeen(database, input, keys, look.seen);
  const notices = await settledFor(
    drizzleOf(database),
    workspaceId,
    look,
    kept,
    now,
    input.upForMs,
  );
  const from = (await looksFrom(drizzleOf(database), workspaceId, now)).getTime();
  const old = from - LONG_BROKEN_MS;
  const isFirst = now.getTime() - from < FIRST_LOOKS_MS;
  // A silence is of the console's own finding: one from before the first look was seen by it,
  // though the process had not run for long enough to say so, nor another within the hour.
  const isQuiet = (notice: OwnNotice) =>
    (isFirst || isMissed(notice)) && (kept.get(thingOf(notice))?.brokenAt.getTime() ?? old) < old;
  return tellOwnNotices(database, {
    ...input,
    keys,
    notices,
    quiet: isQuiet,
  });
}

/** The same look at the plugins, by the process that runs them. */
export async function lookAtPlugins(
  database: Database,
  { plugins, ...input }: Looking & { readonly plugins: readonly PluginKept[] },
): Promise<number> {
  const { workspaceId, now } = input;
  const keys = ["plugin"] as const;
  const look = seenOfPlugins(plugins);
  const kept = await keepSeen(database, input, keys, look.seen);
  const notices = await settledFor(drizzleOf(database), workspaceId, look, kept, now);
  return tellOwnNotices(database, { ...input, keys, notices });
}

/** Whom an event told of a notice, but whoever closed it since: they saw it where it stands. */
export async function toldOf(
  database: Database,
  event: { readonly id: number; readonly workspaceId: string },
): Promise<string[]> {
  const rows = await drizzleOf(database)
    .selectDistinct({ personId: pluginNotices.personId })
    .from(pluginNotices)
    .where(
      and(
        ofOwn(event.workspaceId),
        eq(pluginNotices.toldEventId, event.id),
        isNull(pluginNotices.closedAt),
      ),
    );
  return rows.map((row) => row.personId);
}

// ---- Who came in, which is news: it stands nowhere, and is told once

const JOINED = "joined" satisfies NoticeKey;
/** How long the administrators are told of nobody else after they were told that somebody came in: who comes meanwhile is told together. */
const GATHERED_MS = 300_000;

/** Keeps for each administrator that somebody came in, until they are told. */
export async function noteJoined(
  database: Database,
  input: { readonly workspaceId: string; readonly personId: string; readonly at: Date },
): Promise<void> {
  const { workspaceId, personId, at } = input;
  await drizzleOf(database).transaction(async (tx) => {
    const administrators = await stillHere(
      tx,
      (await administratorsOf(tx, workspaceId)).filter((id) => id !== personId),
    );
    if (administrators.length > 0) {
      await tx
        .insert(pluginNotices)
        .values(
          administrators.map((id) => ({
            workspaceId,
            pluginKey: OWN,
            notice: JOINED,
            personId: id,
            item: personId,
            shownAt: at,
          })),
        )
        .onConflictDoNothing();
    }
  });
}

/** Tells the administrators who came in since they were last told, all of them at once: how many events it wrote. */
export async function tellJoined(
  database: Database,
  input: { readonly workspaceId: string; readonly now: Date },
): Promise<number> {
  const { workspaceId, now } = input;
  const ofJoined = and(ofOwn(workspaceId), eq(pluginNotices.notice, JOINED));
  const lately = new Date(now.getTime() - GATHERED_MS);
  const before = await drizzleOf(database)
    .select({ item: pluginNotices.item })
    .from(pluginNotices)
    .where(
      and(
        ofJoined,
        or(
          isNull(pluginNotices.toldAt),
          lt(pluginNotices.toldAt, new Date(now.getTime() - OVER_KEPT_MS)),
        ),
      ),
    )
    .limit(1);
  if (before.length === 0) {
    return 0;
  }
  return drizzleOf(database).transaction(async (tx) => {
    await holdWorkspace(tx, workspaceId);
    await tx
      .delete(pluginNotices)
      .where(and(ofJoined, lt(pluginNotices.toldAt, new Date(now.getTime() - OVER_KEPT_MS))));
    const rows = await tx
      .select({
        personId: pluginNotices.personId,
        item: pluginNotices.item,
        toldAt: pluginNotices.toldAt,
      })
      .from(pluginNotices)
      .where(ofJoined)
      .orderBy(asc(pluginNotices.shownAt), asc(pluginNotices.item));
    if (rows.some((row) => row.toldAt !== null && row.toldAt > lately)) {
      return 0;
    }
    const waiting = rows.filter((row) => row.toldAt === null);
    const came = new Set(
      waiting.length === 0
        ? []
        : (
            await tx
              .select({ id: people.id })
              .from(people)
              .where(and(inArray(people.id, [...new Set(waiting.map((row) => row.item))]), isIn))
              .orderBy(asc(people.id))
              .for("key share")
          ).map((row) => row.id),
    );
    // Nobody is told of themselves, so one who came in and administers has a list of their own.
    const lists = Map.groupBy(
      Map.groupBy(
        waiting.filter((row) => came.has(row.item)),
        (row) => row.personId,
      ),
      ([, theirs]) => theirs.map((row) => row.item).join(" "),
    );
    let written = 0;
    for (const members of lists.values()) {
      const items = members[0]?.[1].map((row) => row.item) ?? [];
      const [first] = items;
      const here = await stillHere(
        tx,
        members.map(([id]) => id),
      );
      if (first === undefined || here.length === 0) {
        continue;
      }
      const toldEventId = await recordEvent(tx, {
        workspaceId,
        kind: "workspace.notified",
        actor: { id: first },
        data: {
          standing: {
            key: JOINED,
            item: first,
            state: "news",
            what: JOINED,
            tone: "info",
            count: items.length,
          },
          members: here.length,
        },
        now,
      });
      written += 1;
      await tx
        .update(pluginNotices)
        .set({ toldEventId })
        .where(and(ofJoined, inArray(pluginNotices.personId, here), isNull(pluginNotices.toldAt)));
    }
    // Told, or of nobody who is in any more.
    await tx
      .update(pluginNotices)
      .set({ toldAt: now })
      .where(and(ofJoined, isNull(pluginNotices.toldAt)));
    return written;
  });
}
