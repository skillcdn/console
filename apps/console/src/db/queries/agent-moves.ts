import {
  type AgentMoveStands,
  type AgentMoveTo,
  cloudDriverOf,
  MOVE_KEY,
  MOVED_KEY,
  type MoveNeed,
  machineDriverOf,
  machineNeeds,
  moveChange,
  moveNeeds,
  type RestAgentMovePreparedInput,
  worksInCloud,
} from "@skillcdn/console/api";
import { and, desc, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { answersFor } from "../../auth/policy.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentMoves,
  agentRunners,
  agentSignals,
  type OwedOfMove,
  people,
  sessions,
} from "../schema.js";
import { calledInWords, writeSignal } from "./agent-runners.js";
import { type SettingsRecord, settingsHeld } from "./agent-settings.js";
import { tellAgent } from "./changes.js";
import { type Actor, recordEvent } from "./events.js";
import { roleOf } from "./hosting.js";
import { type PersonRecord, personColumns, stillIn, toPerson } from "./people.js";
import { signInsOf } from "./product-sign-ins.js";
import { workedOnSince } from "./transcript-turns.js";

// The move of an agent account between a machine and its product's cloud, as a supervisor asked
// for it (ADR-0392, docs/specs/runner/at-the-console.md). The account is woken to get ready and
// says how it stands with it; the worker makes the change of its settings once it is ready and
// what it needs where it goes is there; and where it works then it is told what it said before.
// The change itself is one of its settings like any other: whoever makes it at once makes the
// same one, and the move counts as made (`noteMoved`, in the settings' own transaction).
//
// What an account said that it brought, and what stays, belongs to the move until its first word
// where it works then was read: asked again, given a hand, moved back or called off, it stands,
// and is in the word that comes last.
//
// From when a move is made until its runner there begins, the account is owed that first word
// (`owes`). What is asked or called off in between changes the row alone, and is told with it:
// the runner of where it was would take a word of its own.

/** Whoever asked for it, beside the account the row is of. */
const askers = alias(people, "askers");
/** Whether whoever asked may have it done still: in, and a supervisor of the account now. */
const stillAsked = answersFor(askers);

type MoveRow = typeof agentMoves.$inferSelect;

/** What is known of the account's own runner beside its move: whether one was ever heard, and whether the first word of the move was read. */
const itsRunner = {
  heard: sql<boolean>`${agentRunners.heardAt} is not null`,
  read: sql<boolean>`coalesce(${agentMoves.told} <= coalesce(${agentRunners.delivered}, 0), false)`,
};

/** Whether an account did not begin yet where it works now, and so has nothing there; back where it last began it has. */
const notBegun = (owes: OwedOfMove | null | undefined): boolean =>
  owes != null && owes.from !== owes.to;

/**
 * How a move stands. An account no runner of which was ever heard, and that said nothing of it by
 * its command, has nothing to bring and nobody to wake: it is ready as it stands, for as long as
 * that is so. So is one that is asked back before it began where it works now.
 */
const standsOf = (
  move: Pick<MoveRow, "saidAt" | "againAt" | "movedAt" | "needs" | "owes">,
  heard: boolean,
): AgentMoveStands =>
  move.movedAt !== null
    ? "moved"
    : (!heard || notBegun(move.owes)) && move.saidAt === null
      ? "ready"
      : move.saidAt === null || move.againAt !== null
        ? "preparing"
        : move.needs.length > 0
          ? "help"
          : "ready";

/**
 * What stands of an account's own lines: none of those of a move before that it read since it was
 * asked anew, as long as it said nothing of this one.
 */
const standsOfIt = (
  move: Pick<MoveRow, "brought" | "stays" | "saidAt" | "movedAt">,
  read: boolean,
): Pick<MoveRow, "brought" | "stays"> =>
  read && move.movedAt === null && move.saidAt === null
    ? { brought: [], stays: [] }
    : { brought: move.brought, stays: move.stays };

export interface MoveRecord {
  readonly to: AgentMoveTo;
  readonly driver: string;
  readonly askedBy: PersonRecord;
  readonly askedAt: Date;
  readonly stands: AgentMoveStands;
  /** What the account said of it, in lines of its own, and when. */
  readonly said: RestAgentMovePreparedInput;
  readonly saidAt: Date | undefined;
  readonly movedAt: Date | undefined;
}

/** What an account's move came to, as the feed says it (`agent.move_changed`). */
export type MoveChange = "asked" | "help" | "place" | "moved" | "called_off";

/** The last move asked for of an account; nothing where none is, or it was called off. */
export async function moveOf(
  database: Database,
  personId: string,
): Promise<MoveRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select({ move: agentMoves, askedBy: personColumns(askers), ...itsRunner })
    .from(agentMoves)
    .innerJoin(askers, eq(askers.id, agentMoves.askedById))
    .leftJoin(agentRunners, eq(agentRunners.personId, agentMoves.personId))
    .where(eq(agentMoves.personId, personId));
  if (row === undefined || row.move.to === null) {
    return undefined;
  }
  const { move } = row;
  const { brought, stays } = standsOfIt(move, row.read);
  return {
    to: row.move.to,
    driver: move.driver,
    askedBy: toPerson(row.askedBy),
    askedAt: move.askedAt,
    stands: standsOf(move, row.heard),
    said: { brought: [...brought], stays: [...stays], needs: [...move.needs] },
    saidAt: move.saidAt ?? undefined,
    movedAt: move.movedAt ?? undefined,
  };
}

/** An account's move as its row has it, one that was called off too, with what is known of its runner. */
async function rowOf(
  tx: Transaction,
  personId: string,
): Promise<{ readonly move: MoveRow | null; readonly heard: boolean; readonly read: boolean }> {
  const [row] = await tx
    .select({ move: agentMoves, ...itsRunner })
    .from(people)
    .leftJoin(agentMoves, eq(agentMoves.personId, people.id))
    .leftJoin(agentRunners, eq(agentRunners.personId, people.id))
    .where(eq(people.id, personId));
  return row === undefined
    ? { move: null, heard: false, read: false }
    : {
        ...row,
        move: row.move === null ? null : { ...row.move, ...standsOfIt(row.move, row.read) },
      };
}

/** Where an account goes, as its own words say it. */
const PLACE: Readonly<Record<AgentMoveTo, string>> = {
  cloud: "your product's cloud",
  machine: "a machine",
};

const recordMove = (
  tx: Transaction,
  account: PersonRecord,
  actor: Actor | undefined,
  change: MoveChange,
  to: AgentMoveTo,
  now: Date,
): Promise<unknown> =>
  recordEvent(tx, {
    workspaceId: account.workspaceId,
    kind: "agent.move_changed",
    actor,
    data: {
      login: account.login,
      personId: account.id,
      ...(account.handle === undefined ? {} : { handle: account.handle }),
      detail: change,
      name: to,
    },
    now,
  });

const GET_READY =
  "Run console agent move me --prepare in your desk: it says what is left to do, and once you said that you are ready the console moves you.";
const ASKED_AND_MOVED =
  "You were asked to move, and were moved before you read it: nothing is left to do about it.";
/** Asks an account that was ready, and worked on, to look once more. */
const lookAgain = (to: AgentMoveTo): string =>
  `You can move to ${PLACE[to]} now, and you worked on since you said that you are ready. ${GET_READY}`;

const listed = (title: string, lines: readonly string[]): readonly string[] =>
  lines.length === 0 ? [] : [title, ...lines.map((line) => `- ${line}`)];
const hasLines = ({ brought, stays }: Pick<MoveRow, "brought" | "stays">): boolean =>
  brought.length + stays.length > 0;
/** What it brought and what stays, as the account said it: true wherever it reads that. */
const itsLines = ({ brought, stays }: Pick<MoveRow, "brought" | "stays">): readonly string[] => [
  ...listed("What you brought:", brought),
  ...(brought.length === 0
    ? []
    : ["Put it back where it belongs, and clear what was only for the move."]),
  ...listed("What you said stays where it was:", stays),
];

/** What the console says to the account about its move: a wake of its own, which no setting turns off. */
const wakeOf = (
  account: PersonRecord,
  text: string,
  names: readonly PersonRecord[],
  now: Date,
  key: typeof MOVE_KEY | typeof MOVED_KEY = MOVE_KEY,
) =>
  ({
    account,
    kind: "wake",
    by: undefined,
    source: "console",
    key,
    text,
    names: names.map(calledInWords),
    set: undefined,
    now,
  }) as const;

/** What an asking came to: it stands, or why none was made of it. */
export type MoveAsked = "asked" | "there_already" | "no_cloud_driver" | "no_hosting";

/**
 * A supervisor asks an account to get ready and to move, and the account is woken with it: to
 * get ready anew where it is asked again, by the same words where it is to look once more, and
 * that somebody saw to it where it had asked for a hand. Nobody is woken where the account is
 * ready to go there, or where another product is named for the same place: that changes under
 * what it does. Whoever asked last is whom it is made for.
 *
 * The account's settings are held from the first line on: the worker, or whoever moves it at
 * once, may be making the very move, and an asking for one that is made would stand for good.
 */
export async function askMove(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly by: PersonRecord;
    readonly agent: string | undefined;
    readonly to: AgentMoveTo;
    /** The product's driver there; the same product's where none is named. */
    readonly driver: string | undefined;
    /** Whether the console runs accounts itself now. */
    readonly hosts: boolean;
    readonly now: Date;
  },
): Promise<MoveAsked> {
  const { account, by, to, now } = input;
  const actor: Actor = { id: by.id, agent: input.agent };
  return drizzleOf(database).transaction(async (tx): Promise<MoveAsked> => {
    await stillIn(tx, by.id);
    const { settings } = await settingsHeld(tx, account.id);
    if ((settings.runs === "hosted") === (to === "cloud")) {
      return "there_already";
    }
    const { move: before, heard, read } = await rowOf(tx, account.id);
    const pending = before?.to === to && before.movedAt === null ? before : undefined;
    const driver =
      input.driver ??
      pending?.driver ??
      (to === "cloud" ? cloudDriverOf(settings.driver) : machineDriverOf(settings.driver));
    if (driver === undefined || (to === "cloud" && !worksInCloud(driver))) {
      return "no_cloud_driver";
    }
    // As for the settings themselves: an account sent to a console that runs none would run nowhere.
    if (to === "cloud" && !input.hosts) {
      return "no_hosting";
    }
    const again = pending !== undefined && pending.againAt !== null;
    if (
      pending !== undefined &&
      (again || standsOf(pending, heard) === "ready" || driver !== pending.driver)
    ) {
      await tx
        .update(agentMoves)
        .set({ driver, askedById: by.id })
        .where(eq(agentMoves.personId, account.id));
      if (again) {
        await writeSignal(tx, wakeOf(account, lookAgain(to), [], now));
      }
      await tellAgent(tx, account.id);
      return "asked";
    }
    const row = {
      to,
      driver,
      askedById: by.id,
      askedAt: now,
      brought: read ? [] : (before?.brought ?? []),
      stays: read ? [] : (before?.stays ?? []),
      needs: [],
      saidAt: null,
      againAt: null,
      movedAt: null,
      // Its first word here may be on its way to it still: read, those lines are of before. A word
      // that called off gives way to this one, and they stand.
      told: read || before?.to === null ? null : (before?.told ?? null),
      owes: before?.owes ?? null,
    };
    const helped = pending !== undefined && pending.needs.length > 0;
    const who = `@${calledInWords(by).as}`;
    const asks = helped
      ? `${who} saw to what you asked for: go on getting ready to move to ${PLACE[to]}.`
      : `${who} asks you to move to ${PLACE[to]}. You get ready by yourself.`;
    if (!notBegun(row.owes)) {
      await writeSignal(tx, wakeOf(account, `${asks} ${GET_READY}`, [by], now));
    }
    await tx
      .insert(agentMoves)
      .values({ personId: account.id, ...row })
      .onConflictDoUpdate({ target: agentMoves.personId, set: row });
    await recordMove(tx, account, actor, "asked", to, now);
    await tellAgent(tx, account.id);
    return "asked";
  });
}

/**
 * Calls off a move that is not made yet, and tells the account, with what it had brought for it
 * by then; `by` is nobody where whoever asked supervises it no more.
 */
export async function callOffMove(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly by?: { readonly person: PersonRecord; readonly agent: string | undefined } | undefined;
    readonly now: Date;
  },
): Promise<boolean> {
  const { account, by, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    if (by !== undefined) {
      await stillIn(tx, by.person.id);
    }
    await settingsHeld(tx, account.id);
    const { move } = await rowOf(tx, account.id);
    if (move === null || move.to === null || move.movedAt !== null) {
      return false;
    }
    // Another supervisor may have asked for it since it was read that whoever had is none now.
    if (by === undefined && (await pendingOf(tx, account.id))[0]?.stands !== false) {
      return false;
    }
    const who = by === undefined ? "" : ` by @${calledInWords(by.person).as}`;
    const { owes } = move;
    const told = notBegun(owes)
      ? null
      : await writeSignal(
          tx,
          wakeOf(
            account,
            [
              `Your move to ${PLACE[move.to]} is called off${who}: go on where you are, and clear what was only for it.`,
              ...itsLines(move),
            ].join("\n"),
            by === undefined ? [] : [by.person],
            now,
          ),
        );
    const its = eq(agentMoves.personId, account.id);
    await (told !== null && !hasLines(move)
      ? tx.delete(agentMoves).where(its)
      : tx
          .update(agentMoves)
          .set({
            to: null,
            needs: [],
            saidAt: null,
            againAt: null,
            movedAt: now,
            told,
            owes: told === null ? owes : null,
          })
          .where(its));
    await recordMove(
      tx,
      account,
      by === undefined ? undefined : { id: by.person.id, agent: by.agent },
      "called_off",
      move.to,
      now,
    );
    await tellAgent(tx, account.id);
    return true;
  });
}

/**
 * Asks an account that is ready, and worked on since it said so, to look once more before it
 * goes: its place came long after its word may have, and nobody looked at what it did meanwhile.
 * Once for a word: false where it said another by now, or was asked already.
 */
export async function askAgain(database: Database, move: MovePending, now: Date): Promise<boolean> {
  const { account, to } = move;
  return drizzleOf(database).transaction(async (tx) => {
    await settingsHeld(tx, account.id);
    if (!(await standsStill(tx, move))) {
      return false;
    }
    await writeSignal(tx, wakeOf(account, lookAgain(to), [], now));
    await tx.update(agentMoves).set({ againAt: now }).where(eq(agentMoves.personId, account.id));
    await tellAgent(tx, account.id);
    return true;
  });
}

/**
 * Keeps what the account says of its move, whole. Whoever asked is told where it needs a hand,
 * and where it is ready and something it needs there is not (`lacks`). False where nobody asks it
 * to move now, and where it did not begin yet where it works now: that is said from where it was.
 */
export async function sayPrepared(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly said: RestAgentMovePreparedInput;
    readonly lacks: boolean;
    readonly now: Date;
  },
): Promise<boolean> {
  const { account, said, now } = input;
  return drizzleOf(database).transaction(async (tx) => {
    await stillIn(tx, account.id);
    const [row] = await tx
      .update(agentMoves)
      .set({
        brought: said.brought,
        stays: said.stays,
        needs: said.needs,
        saidAt: now,
        againAt: null,
        told: null,
        owes: null,
      })
      .where(
        and(
          eq(agentMoves.personId, account.id),
          isNull(agentMoves.movedAt),
          sql`${agentMoves.owes}->>'from' is not distinct from ${agentMoves.owes}->>'to'`,
        ),
      )
      .returning({ to: agentMoves.to });
    if (row === undefined || row.to === null) {
      return false;
    }
    const change = said.needs.length > 0 ? "help" : input.lacks ? "place" : undefined;
    if (change !== undefined) {
      await recordMove(tx, account, { id: account.id }, change, row.to, now);
    }
    await tellAgent(tx, account.id);
    return true;
  });
}

/**
 * Marks the move asked for as made, in the transaction that changed where the account runs, by
 * whichever way that was changed; `by` is whoever made it at once, who is told of nothing they
 * did; nobody where the console did. Where none was asked for to there, but the account is owed
 * the first word of a move before, or did not read yet what it brought at one, that goes along.
 */
export async function noteMoved(
  tx: Transaction,
  account: PersonRecord,
  by: Actor | undefined,
  to: AgentMoveTo,
  now: Date,
): Promise<void> {
  // Whatever it was told of its move and did not read yet is of before: it says so by then,
  // begins no turn, and gives way to the first word where the account goes. The numbers of an
  // account's signals have no gap.
  await tx
    .update(agentSignals)
    .set({ key: MOVED_KEY, text: ASKED_AND_MOVED, names: [], waits: true })
    .where(
      and(
        eq(agentSignals.personId, account.id),
        eq(agentSignals.source, "console"),
        inArray(agentSignals.key, [MOVE_KEY, MOVED_KEY]),
        sql`${agentSignals.number} > (select ${agentRunners.delivered} from ${agentRunners} where ${agentRunners.personId} = ${account.id})`,
      ),
    );
  const { move, heard, read } = await rowOf(tx, account.id);
  if (move === null) {
    return;
  }
  const made = move.to === to && move.movedAt === null;
  const tells = made
    ? heard || move.saidAt !== null || hasLines(move)
    : move.owes !== null || (!read && hasLines(move));
  if (!made && !tells) {
    return;
  }
  // Moved on before it began where it was, it left what it had where it last began.
  const left = move.owes ?? {
    from: to === "cloud" ? ("machine" as const) : ("cloud" as const),
    saidAt: null,
    needs: [],
  };
  const said =
    made && move.saidAt !== null
      ? { saidAt: move.saidAt.toISOString(), needs: move.needs }
      : undefined;
  await tx
    .update(agentMoves)
    .set({
      brought: move.brought,
      stays: move.stays,
      movedAt: now,
      told: null,
      owes: tells ? { ...left, to, ...said } : null,
      ...(made
        ? {}
        : {
            to,
            driver:
              to === "cloud"
                ? (cloudDriverOf(move.driver) ?? move.driver)
                : machineDriverOf(move.driver),
            needs: [],
            saidAt: null,
            againAt: null,
          }),
    })
    .where(eq(agentMoves.personId, account.id));
  if (made) {
    await recordMove(tx, account, by, "moved", to, now);
  }
}

/** Marks as made a move to where the account runs by now, by whatever way it came there: nothing would change its settings, and so say that it is. */
export async function noteThere(database: Database, move: MovePending, now: Date): Promise<void> {
  const { account, to } = move;
  await drizzleOf(database).transaction(async (tx) => {
    const { settings } = await settingsHeld(tx, account.id);
    if ((settings.runs === "hosted") === (to === "cloud") && (await standsStill(tx, move))) {
      await noteMoved(tx, account, undefined, to, now);
    }
  });
}

/** For how long after it was last noted a machine's command counts as there: a session's use is noted once an hour, and a runner that stands by asks every minute. */
const STANDS_BY_MS = 65 * 60_000;

/** Whether a runner of the account may stand by on a machine: its command there asked lately, signed in as the account itself. */
async function standsBy(database: Database, personId: string, now: Date): Promise<boolean> {
  const [row] = await drizzleOf(database)
    .select({ seen: sessions.lastSeenAt })
    .from(sessions)
    .where(
      and(
        eq(sessions.personId, personId),
        eq(sessions.kind, "command"),
        isNull(sessions.madeFor),
        gt(sessions.expiresAt, now),
        gt(sessions.lastSeenAt, new Date(now.getTime() - STANDS_BY_MS)),
      ),
    )
    .orderBy(desc(sessions.lastSeenAt))
    .limit(1);
  return row !== undefined;
}

/** What is not there of what an account needs where it moves to, as its settings stand. */
export async function moveLacks(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly move: Pick<MoveRecord, "to" | "driver">;
    readonly settings: SettingsRecord["settings"];
    readonly now: Date;
  },
): Promise<readonly MoveNeed[]> {
  const { account, move, settings, now } = input;
  if (move.to === "machine") {
    return [
      ...machineNeeds(account.login),
      { need: "machine" as const, ready: await standsBy(database, account.id, now) },
    ].flatMap(({ need, ready }) => (ready ? [] : [need]));
  }
  const driver = worksInCloud(move.driver) ? move.driver : cloudDriverOf(move.driver);
  if (driver === undefined) {
    return ["place"];
  }
  const [role, items] = await Promise.all([
    roleOf(database, account.workspaceId, now),
    signInsOf(database, account.id, now),
  ]);
  const { cloud } = moveChange(settings, "cloud", { driver }) ?? {};
  return moveNeeds(
    { driver, cloud: cloud ?? undefined },
    { up: role.up, signIns: { items } },
  ).flatMap(({ need, ready }) => (ready ? [] : [need]));
}

/** A move that is asked for and not made. */
export interface MovePending {
  readonly account: PersonRecord;
  readonly to: AgentMoveTo;
  readonly driver: string;
  readonly askedBy: PersonRecord;
  /** Whether whoever asked supervises the account still. */
  readonly stands: boolean;
  /** Whether the account said that it is ready, needs nobody for anything, and is not asked to look once more. */
  readonly ready: boolean;
  readonly saidAt: Date | null;
}

/** The moves that are asked for and not made: of every account that is in, or of one. */
async function pendingOf(
  database: Pick<Transaction, "select">,
  personId?: string,
): Promise<readonly MovePending[]> {
  const rows = await database
    .select({
      account: personColumns(people),
      askedBy: personColumns(askers),
      move: agentMoves,
      stands: sql<boolean>`coalesce(${stillAsked}, false)`,
      heard: itsRunner.heard,
    })
    .from(agentMoves)
    .innerJoin(people, eq(people.id, agentMoves.personId))
    .innerJoin(askers, eq(askers.id, agentMoves.askedById))
    .leftJoin(agentRunners, eq(agentRunners.personId, agentMoves.personId))
    .where(
      and(
        isNull(agentMoves.movedAt),
        eq(people.status, "active"),
        personId === undefined ? undefined : eq(agentMoves.personId, personId),
      ),
    )
    .orderBy(agentMoves.askedAt);
  return rows.flatMap(({ account, askedBy, move, stands, heard }) =>
    move.to === null
      ? []
      : [
          {
            account: toPerson(account),
            askedBy: toPerson(askedBy),
            to: move.to,
            driver: move.driver,
            stands,
            ready: standsOf(move, heard) === "ready",
            saidAt: move.saidAt,
          },
        ],
  );
}

export const movesPending = (database: Database): Promise<readonly MovePending[]> =>
  pendingOf(drizzleOf(database));

/**
 * Whether a move that was ready as it was read is so still, by the same word, for the same
 * asking: asked with the account's settings held, by whatever goes by that reading. Called off
 * since, or given up for a hand, it is not made.
 */
export async function standsStill(tx: Transaction, move: MovePending): Promise<boolean> {
  const [now] = await pendingOf(tx, move.account.id);
  return (
    now?.ready === true &&
    now.stands &&
    now.to === move.to &&
    now.driver === move.driver &&
    now.askedBy.id === move.askedBy.id &&
    now.saidAt?.getTime() === move.saidAt?.getTime()
  );
}

/**
 * What an account that moved is told first where it works now: what it said itself before it
 * went, and what it left where it was. Nothing where it is back before it began elsewhere, and
 * there is nothing of it to say.
 */
function firstWordOf(
  move: OwedOfMove &
    Pick<MoveRow, "brought" | "stays"> & {
      /** Whether it worked on where it was after it said that it is ready. */
      readonly workedOn: boolean;
      /** Where it was asked to go since, before it was told of this. */
      readonly asked: AgentMoveTo | undefined;
    },
): string | undefined {
  const { to, from, saidAt, needs, asked } = move;
  const there = to === "cloud" ? "on your machine" : "in the cloud";
  const left =
    from === to
      ? []
      : [
          ...(saidAt === null || needs.length > 0
            ? [
                `You were moved before you said that you are ready: what was not pushed is ${there}.`,
              ]
            : move.workedOn
              ? [
                  `You said that you are ready at ${saidAt.slice(0, 16)}Z, and worked on: nothing was looked at since, and what you did not push is ${there}.`,
                ]
              : []),
          ...listed("What you asked for, and nobody saw to before you went:", needs),
        ];
  const says = [
    ...left,
    ...itsLines(move),
    ...(asked === undefined ? [] : [`You are asked to move on, to ${PLACE[asked]}. ${GET_READY}`]),
  ];
  return from === to && says.length === 0
    ? undefined
    : [
        to === "cloud" ? "You work in your product's cloud now." : "You work on a machine now.",
        ...says,
      ].join("\n");
}

/**
 * Gives an account that moved its first word where it works now, once: as its runner there begins
 * to take what waits for it, so that the word comes with that. `session` is the sign-in of the
 * runner that asks. The runner of where the account was may be at its last turn still, and would
 * take a word that was written as it moved.
 */
export async function tellMoved(
  database: Database,
  at: { readonly account: PersonRecord; readonly session: string; readonly now: Date },
): Promise<void> {
  const { account, now } = at;
  const owedOf = async (db: Pick<Transaction, "select">) => {
    const [move] = await db
      .select()
      .from(agentMoves)
      .where(
        and(
          eq(agentMoves.personId, account.id),
          sql`(${agentMoves.owes}->>'to' = 'cloud') = exists (select 1 from ${sessions} where ${sessions.id} = ${at.session} and ${sessions.madeFor} = 'runner')`,
        ),
      );
    return move?.owes == null ? undefined : { ...move, owes: move.owes };
  };
  const db = drizzleOf(database);
  const saidAt = (await owedOf(db))?.owes.saidAt;
  if (saidAt === undefined) {
    return;
  }
  // Asked before anything is held, on a connection of its own.
  const workedOn = saidAt !== null && (await workedOnSince(database, account.id, new Date(saidAt)));
  await db.transaction(async (tx) => {
    await settingsHeld(tx, account.id);
    const move = await owedOf(tx);
    if (move === undefined) {
      return;
    }
    const { owes, brought, stays } = move;
    const asked = notBegun(owes) && move.movedAt === null ? (move.to ?? undefined) : undefined;
    const word = firstWordOf({ ...owes, brought, stays, workedOn, asked });
    const told =
      word === undefined ? null : await writeSignal(tx, wakeOf(account, word, [], now, MOVED_KEY));
    await tx
      .update(agentMoves)
      .set({ owes: null, told })
      .where(eq(agentMoves.personId, account.id));
  });
}

/** Whoever asked for the account's last move, whom what becomes of it is told. */
export async function moveAskerOf(
  database: Database,
  personId: string,
): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ id: agentMoves.askedById })
    .from(agentMoves)
    .innerJoin(people, eq(people.id, agentMoves.personId))
    .innerJoin(askers, eq(askers.id, agentMoves.askedById))
    .where(and(eq(agentMoves.personId, personId), stillAsked));
  return row?.id;
}
