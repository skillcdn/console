import { randomInt, randomUUID } from "node:crypto";
import type { HostedDriver, LinkProblem, SignInForm, SignInStanding } from "@skillcdn/console/api";
import { HOSTED_DRIVERS, LINK_FAILED_HOURS, LINK_MINUTES } from "@skillcdn/console/api";
import { and, asc, eq, gt, inArray, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { answersFor } from "../../auth/policy.js";
import type { Secrets } from "../../auth/secrets.js";
import { DomainError } from "../../errors.js";
import { type Database, drizzleOf, type Transaction } from "../client.js";
import {
  agentHosted,
  agentProductLinks,
  agentProductSignIns,
  agentSettings,
  people,
} from "../schema.js";
import { tellAgent } from "./changes.js";
import { recordEvent } from "./events.js";
import {
  isErased,
  notErased,
  type PersonRecord,
  personColumns,
  stillIn,
  toPerson,
} from "./people.js";

// The sign-ins of the products an agent account at the console works with (ADR-0386, ADR-0387).
// One is linked by a person who supervises the account, for that account and no other: it is
// sealed with the account's id and the product in it, so that a row moved to another opens for
// nobody, and it is opened here alone, for one call of the account, by the process that has the
// account. It is good for as long as whoever linked it supervises the account: one person's
// sign-in never does the work of an account that is another's by now.

export class SignInError extends DomainError {
  constructor(code: keyof typeof SIGN_IN_ERROR_WORDS) {
    super(code, SIGN_IN_ERROR_WORDS[code]);
  }
}

const SIGN_IN_ERROR_WORDS = {
  "agent.sign_in_not_begun": "no sign-in that you began waits for a code",
  "agent.sign_in_not_linked": "no sign-in of that product is linked for the account",
} as const;

/** The files of a product's home that are its sign-in, by their names. */
export type SignInFiles = Readonly<Record<string, string>>;

/** Whoever linked it, beside the account the row is of. */
const linkers = alias(people, "linkers");

/**
 * Whether whoever linked a sign-in may have it used still: a person who is in, and supervises
 * the account now. Read on `people` as the account's row, joined with `linkers`.
 */
const stillLinked = answersFor(linkers);

/** A writing of a sign-in is told from every other by a number nobody counts: one linked anew after another was taken away is never taken for it. */
const aWriting = (): number => randomInt(1, 2 ** 47);

const sealedFor = (personId: string, driver: string, files: SignInFiles): string =>
  JSON.stringify({ a: personId, d: driver, f: files });

/** The files a sealed row holds, where it was sealed for this account and this product under this key. */
function openedFor(
  secrets: Secrets,
  personId: string,
  driver: string,
  sealed: string,
): SignInFiles | undefined {
  const text = secrets.open("product-sign-in", sealed);
  if (text === undefined) {
    return undefined;
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return undefined;
  }
  const { a, d, f } = Object(json) as Record<string, unknown>;
  if (a !== personId || d !== driver || typeof f !== "object" || f === null) {
    return undefined;
  }
  const files = Object.entries(f);
  return files.every((entry): entry is [string, string] => typeof entry[1] === "string")
    ? Object.fromEntries(files)
    : undefined;
}

const isDriver = (name: string): name is HostedDriver =>
  (HOSTED_DRIVERS as readonly string[]).includes(name);

/** A linked sign-in, as the pages say it. */
export interface SignInRecord {
  readonly driver: string;
  readonly form: SignInForm;
  readonly standing: SignInStanding;
  readonly linkedBy: PersonRecord;
  readonly linkedAt: Date;
  readonly endsAt: Date | undefined;
}

export async function signInsOf(
  database: Database,
  personId: string,
  now: Date,
): Promise<SignInRecord[]> {
  const rows = await drizzleOf(database)
    .select({
      driver: agentProductSignIns.driver,
      form: agentProductSignIns.form,
      linkedAt: agentProductSignIns.linkedAt,
      endsAt: agentProductSignIns.endsAt,
      outAt: agentProductSignIns.outAt,
      linker: personColumns(linkers),
      still: sql<boolean>`coalesce(${stillLinked}, false)`,
    })
    .from(agentProductSignIns)
    .innerJoin(people, eq(people.id, agentProductSignIns.personId))
    .innerJoin(linkers, eq(linkers.id, agentProductSignIns.linkedById))
    .where(eq(agentProductSignIns.personId, personId))
    .orderBy(asc(agentProductSignIns.driver));
  return rows.map((row) => ({
    driver: row.driver,
    form: row.form,
    // Its day may have passed with nothing here to mark it: the role is not up, say.
    standing:
      row.outAt !== null || (row.endsAt !== null && row.endsAt <= now)
        ? "out"
        : row.still
          ? "good"
          : "left",
    linkedBy: toPerson(row.linker),
    linkedAt: row.linkedAt,
    endsAt: row.endsAt ?? undefined,
  }));
}

/** Of some accounts, those whose sign-in of the product named beside each may be opened. */
export async function linkedAmong(
  database: Database,
  accounts: readonly { readonly personId: string; readonly driver: string | undefined }[],
): Promise<ReadonlySet<string>> {
  const wanted = new Map(accounts.map((one) => [one.personId, one.driver]));
  if (wanted.size === 0) {
    return new Set();
  }
  const rows = await drizzleOf(database)
    .select({ personId: agentProductSignIns.personId, driver: agentProductSignIns.driver })
    .from(agentProductSignIns)
    .innerJoin(people, eq(people.id, agentProductSignIns.personId))
    .innerJoin(linkers, eq(linkers.id, agentProductSignIns.linkedById))
    .where(
      and(
        inArray(agentProductSignIns.personId, [...wanted.keys()]),
        isNull(agentProductSignIns.outAt),
        stillLinked,
      ),
    );
  return new Set(
    rows.filter((row) => wanted.get(row.personId) === row.driver).map((row) => row.personId),
  );
}

/**
 * Opens an account's sign-in for one call, by the process that has the account: nothing where
 * the account is another process's, where none is linked, where it is out, where whoever
 * linked it does not supervise the account any more, or where the row does not open.
 */
export async function openSignIn(
  database: Database,
  secrets: Secrets,
  input: { readonly personId: string; readonly driver: string; readonly instance: string },
): Promise<{ readonly version: number; readonly files: SignInFiles } | undefined> {
  const [row] = await drizzleOf(database)
    .select({ version: agentProductSignIns.version, sealed: agentProductSignIns.sealed })
    .from(agentProductSignIns)
    .innerJoin(people, eq(people.id, agentProductSignIns.personId))
    .innerJoin(linkers, eq(linkers.id, agentProductSignIns.linkedById))
    .innerJoin(agentHosted, eq(agentHosted.personId, agentProductSignIns.personId))
    .where(
      and(
        eq(agentProductSignIns.personId, input.personId),
        eq(agentProductSignIns.driver, input.driver),
        eq(agentHosted.heldBy, input.instance),
        eq(people.status, "active"),
        isNull(agentProductSignIns.outAt),
        stillLinked,
      ),
    );
  if (row === undefined) {
    return undefined;
  }
  const files = openedFor(secrets, input.personId, input.driver, row.sealed);
  return files === undefined ? undefined : { version: row.version, files };
}

/**
 * Keeps what the product wrote anew over the writing it was handed, whichever process it was
 * handed by; answers which writing that is from now on, or nothing where another stands since.
 */
export async function keepRenewed(
  database: Database,
  secrets: Secrets,
  input: {
    readonly personId: string;
    readonly driver: string;
    readonly version: number;
    readonly files: SignInFiles;
  },
): Promise<number | undefined> {
  const { personId, driver } = input;
  const version = aWriting();
  const rows = await drizzleOf(database)
    .update(agentProductSignIns)
    .set({
      version,
      sealed: secrets.seal("product-sign-in", sealedFor(personId, driver, input.files)),
    })
    .where(
      and(
        eq(agentProductSignIns.personId, personId),
        eq(agentProductSignIns.driver, driver),
        eq(agentProductSignIns.version, input.version),
      ),
    )
    .returning({ version: agentProductSignIns.version });
  return rows[0]?.version;
}

/** What links a sign-in, by either way: who, for whom, and the files that are it. */
export interface SignInLink {
  readonly account: PersonRecord;
  readonly driver: HostedDriver;
  readonly form: SignInForm;
  readonly files: SignInFiles;
  readonly by: PersonRecord;
  readonly now: Date;
}

/** Writes a sign-in for an account in the place of the one it had, and tells the board that it was linked, by whom. */
async function link(tx: Transaction, secrets: Secrets, input: SignInLink): Promise<void> {
  const { account, driver, now } = input;
  const row = {
    version: aWriting(),
    sealed: secrets.seal("product-sign-in", sealedFor(account.id, driver, input.files)),
    form: input.form,
    linkedById: input.by.id,
    linkedAt: now,
    endsAt: null,
    outAt: null,
    toldDays: null,
  };
  await tx
    .insert(agentProductSignIns)
    .values({ personId: account.id, driver, ...row })
    .onConflictDoUpdate({
      target: [agentProductSignIns.personId, agentProductSignIns.driver],
      set: row,
    });
  await tellSignIn(tx, account, input.by, now);
}

const tellSignIn = async (
  tx: Transaction,
  account: PersonRecord,
  by: PersonRecord,
  now: Date,
): Promise<void> => {
  await recordEvent(tx, {
    workspaceId: account.workspaceId,
    kind: "person.updated",
    actor: { id: by.id },
    data: {
      login: account.login,
      handle: account.handle,
      personId: account.id,
      fields: ["sign_in"],
    },
    now,
  });
  await tellAgent(tx, account.id);
};

/** Asks, before any row is held, that whoever changes a sign-in is in and that its account was not erased (ADR-0352). */
async function bothStill(tx: Transaction, by: PersonRecord, account: PersonRecord): Promise<void> {
  await stillIn(tx, by.id);
  await notErased(tx, account.id);
}

/** Links the sign-in a person brought as a file. What was begun at the product's page for the account is let go of. */
export async function linkSignIn(
  database: Database,
  secrets: Secrets,
  input: SignInLink,
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await bothStill(tx, input.by, input.account);
    await tx.delete(agentProductLinks).where(eq(agentProductLinks.personId, input.account.id));
    await link(tx, secrets, input);
  });
}

/** Takes an account's sign-in away: what is under way with it ends at the next look at the account. */
export async function unlinkSignIn(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly driver: string;
    readonly by: PersonRecord;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    await bothStill(tx, input.by, input.account);
    const rows = await tx
      .delete(agentProductSignIns)
      .where(
        and(
          eq(agentProductSignIns.personId, input.account.id),
          eq(agentProductSignIns.driver, input.driver),
        ),
      )
      .returning({ driver: agentProductSignIns.driver });
    if (rows.length === 0) {
      throw new SignInError("agent.sign_in_not_linked");
    }
    await tellSignIn(tx, input.account, input.by, input.now);
  });
}

// ---- A sign-in at the product's own page, begun by a person and run by the role

/** A sign-in that was begun, as the role and the page read it. */
export interface LinkRecord {
  readonly personId: string;
  readonly driver: string;
  readonly state: "asked" | "shown" | "sent" | "failed";
  readonly startedBy: PersonRecord;
  readonly endsAt: Date;
  readonly heldBy: string | undefined;
  readonly link: string | undefined;
  readonly code: string | undefined;
  readonly takesCode: boolean;
  readonly problem: LinkProblem | undefined;
}

const linkColumns = {
  personId: agentProductLinks.personId,
  driver: agentProductLinks.driver,
  state: agentProductLinks.state,
  starter: personColumns(linkers),
  endsAt: agentProductLinks.endsAt,
  heldBy: agentProductLinks.heldBy,
  link: agentProductLinks.link,
  code: agentProductLinks.code,
  takesCode: agentProductLinks.takesCode,
  problem: agentProductLinks.problem,
};

type LinkRow = Omit<LinkRecord, "startedBy" | "heldBy" | "link" | "code" | "problem"> & {
  readonly starter: Parameters<typeof toPerson>[0];
  readonly heldBy: string | null;
  readonly link: string | null;
  readonly code: string | null;
  readonly problem: LinkProblem | null;
};

const toLink = ({ starter, ...row }: LinkRow): LinkRecord => ({
  ...row,
  startedBy: toPerson(starter),
  heldBy: row.heldBy ?? undefined,
  link: row.link ?? undefined,
  code: row.code ?? undefined,
  problem: row.problem ?? undefined,
});

/** The sign-in that was begun for an account, if there is one. */
export async function linkingOf(
  database: Database,
  personId: string,
): Promise<LinkRecord | undefined> {
  const [row] = await drizzleOf(database)
    .select(linkColumns)
    .from(agentProductLinks)
    .innerJoin(linkers, eq(linkers.id, agentProductLinks.startedById))
    .where(eq(agentProductLinks.personId, personId));
  return row === undefined ? undefined : toLink(row);
}

/** Begins a sign-in at the product's page, in the place of one that was begun before; the role starts the product's command for it. */
export async function beginLinking(
  database: Database,
  input: {
    readonly account: PersonRecord;
    readonly driver: HostedDriver;
    readonly by: PersonRecord;
    readonly now: Date;
  },
): Promise<void> {
  const { account, now } = input;
  const row = {
    id: randomUUID(),
    driver: input.driver,
    state: "asked" as const,
    startedById: input.by.id,
    startedAt: now,
    endsAt: new Date(now.getTime() + LINK_MINUTES * 60_000),
    heldBy: null,
    link: null,
    code: null,
    takesCode: false,
    answer: null,
    problem: null,
  };
  await drizzleOf(database).transaction(async (tx) => {
    await bothStill(tx, input.by, account);
    await tx
      .insert(agentProductLinks)
      .values({ personId: account.id, ...row })
      .onConflictDoUpdate({ target: agentProductLinks.personId, set: row });
    await tellAgent(tx, account.id);
  });
}

/** Lets go of a sign-in that was begun: the product's command that waits for it is ended by the role. */
export async function endLinking(database: Database, personId: string): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const rows = await tx
      .delete(agentProductLinks)
      .where(eq(agentProductLinks.personId, personId))
      .returning({ personId: agentProductLinks.personId });
    if (rows.length > 0) {
      await tellAgent(tx, personId);
    }
  });
}

/** Keeps the code a person brought back until the role hands it to the product's command: sealed, and theirs alone to give. */
export async function answerLinking(
  database: Database,
  secrets: Secrets,
  input: {
    readonly account: PersonRecord;
    readonly by: PersonRecord;
    readonly code: string;
    readonly now: Date;
  },
): Promise<void> {
  const { account, by, now } = input;
  await drizzleOf(database).transaction(async (tx) => {
    await bothStill(tx, by, account);
    const rows = await tx
      .update(agentProductLinks)
      .set({
        state: "sent",
        problem: null,
        answer: secrets.seal("product-sign-in", JSON.stringify({ a: account.id, c: input.code })),
      })
      .where(
        and(
          eq(agentProductLinks.personId, account.id),
          eq(agentProductLinks.startedById, by.id),
          eq(agentProductLinks.state, "shown"),
          eq(agentProductLinks.takesCode, true),
          gt(agentProductLinks.endsAt, now),
        ),
      )
      .returning({ personId: agentProductLinks.personId });
    if (rows.length === 0) {
      throw new SignInError("agent.sign_in_not_begun");
    }
    await tellAgent(tx, account.id);
  });
}

/** A sign-in under way as the role works on it: which one it is, and nothing of the person. */
export interface LinkWork {
  readonly id: string;
  readonly personId: string;
  readonly driver: HostedDriver;
  readonly state: LinkRecord["state"];
  readonly heldBy: string | undefined;
  readonly endsAt: Date;
  /** Whether whoever began it supervises the account still, and the account is in. */
  readonly still: boolean;
}

/** The sign-ins of the workspace that were begun and came to nothing yet. */
export async function linksUnderWay(database: Database): Promise<LinkWork[]> {
  const rows = await drizzleOf(database)
    .select({
      id: agentProductLinks.id,
      personId: agentProductLinks.personId,
      driver: agentProductLinks.driver,
      state: agentProductLinks.state,
      heldBy: agentProductLinks.heldBy,
      endsAt: agentProductLinks.endsAt,
      still: sql<boolean>`coalesce(${people.status} = 'active' and ${stillLinked}, false)`,
    })
    .from(agentProductLinks)
    .innerJoin(people, eq(people.id, agentProductLinks.personId))
    .innerJoin(linkers, eq(linkers.id, agentProductLinks.startedById))
    .where(ne(agentProductLinks.state, "failed"))
    .orderBy(asc(agentProductLinks.startedAt));
  return rows.flatMap((row) =>
    isDriver(row.driver) ? [{ ...row, driver: row.driver, heldBy: row.heldBy ?? undefined }] : [],
  );
}

/**
 * Says of every sign-in whose time is over that it is, and lets go of its link, its code and
 * what its person brought back. The role does so as it looks; this is the worker's, for one
 * whose role went away while it waited. Answers how many there were.
 */
export async function endLinksOver(database: Database, now: Date): Promise<number> {
  return drizzleOf(database).transaction(async (tx) => {
    const rows = await tx
      .update(agentProductLinks)
      .set({ state: "failed", link: null, code: null, answer: null, problem: "expired" })
      .where(and(ne(agentProductLinks.state, "failed"), lte(agentProductLinks.endsAt, now)))
      .returning({ personId: agentProductLinks.personId });
    for (const { personId } of rows) {
      await tellAgent(tx, personId);
    }
    return rows.length;
  });
}

/** Lets go of what was begun and came to nothing, once the page has said it for as long as it does: nobody waits for it, and it names who began it. */
export async function forgetLinks(database: Database, now: Date): Promise<void> {
  await drizzleOf(database)
    .delete(agentProductLinks)
    .where(
      and(
        eq(agentProductLinks.state, "failed"),
        lt(agentProductLinks.endsAt, new Date(now.getTime() - LINK_FAILED_HOURS * 3_600_000)),
      ),
    );
}

/** The row of a sign-in under way, for as long as it is with whoever has it by `link` and came to nothing yet: a process that has it no more writes nothing of it. */
const underWay = (link: Pick<LinkWork, "id" | "heldBy">) =>
  and(
    eq(agentProductLinks.id, link.id),
    ne(agentProductLinks.state, "failed"),
    link.heldBy === undefined
      ? isNull(agentProductLinks.heldBy)
      : eq(agentProductLinks.heldBy, link.heldBy),
  );

/** Takes a sign-in that was begun for this process; false where another has it, or it is gone. */
export async function takeLink(database: Database, id: string, instance: string): Promise<boolean> {
  const rows = await drizzleOf(database)
    .update(agentProductLinks)
    .set({ heldBy: instance })
    .where(
      and(
        eq(agentProductLinks.id, id),
        eq(agentProductLinks.state, "asked"),
        isNull(agentProductLinks.heldBy),
      ),
    )
    .returning({ id: agentProductLinks.id });
  return rows.length > 0;
}

/** Writes how a sign-in under way stands, where it is this one still; false where it is not. */
export async function sayLink(
  database: Database,
  link: Pick<LinkWork, "id" | "personId" | "heldBy">,
  said:
    | {
        readonly state: "shown";
        readonly link: string;
        readonly code: string | undefined;
        readonly takesCode: boolean;
        readonly endsAt: Date;
        readonly problem?: LinkProblem | undefined;
      }
    | { readonly state: "failed"; readonly problem: LinkProblem },
): Promise<boolean> {
  return drizzleOf(database).transaction(async (tx) => {
    const rows = await tx
      .update(agentProductLinks)
      .set(
        said.state === "shown"
          ? {
              state: "shown",
              link: said.link,
              code: said.code ?? null,
              takesCode: said.takesCode,
              endsAt: said.endsAt,
              problem: said.problem ?? null,
            }
          : { state: "failed", link: null, code: null, answer: null, problem: said.problem },
      )
      .where(underWay(link))
      .returning({ id: agentProductLinks.id });
    if (rows.length > 0) {
      await tellAgent(tx, link.personId);
    }
    return rows.length > 0;
  });
}

/** Takes the code a person brought back out of the row, to be handed over once; nothing where none stands. */
export async function takeAnswer(
  database: Database,
  secrets: Secrets,
  link: Pick<LinkWork, "id" | "personId" | "heldBy">,
): Promise<string | undefined> {
  const sealed = await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .select({ answer: agentProductLinks.answer })
      .from(agentProductLinks)
      .where(and(underWay(link), isNotNull(agentProductLinks.answer)))
      .for("update");
    if (row === undefined) {
      return null;
    }
    await tx
      .update(agentProductLinks)
      .set({ answer: null })
      .where(eq(agentProductLinks.id, link.id));
    return row.answer;
  });
  const text = sealed === null ? undefined : secrets.open("product-sign-in", sealed);
  if (text === undefined) {
    return undefined;
  }
  const { a, c } = Object(JSON.parse(text)) as Record<string, unknown>;
  return a === link.personId && typeof c === "string" ? c : undefined;
}

/**
 * Links what the product's command wrote once its person had signed in, by the hand of whoever
 * began it; false where it was let go of meanwhile or is another process's by now, or they
 * supervise the account no more.
 */
export async function finishLink(
  database: Database,
  secrets: Secrets,
  input: {
    readonly link: Pick<LinkWork, "id" | "personId" | "heldBy">;
    readonly files: SignInFiles;
    readonly now: Date;
  },
): Promise<boolean> {
  return drizzleOf(database).transaction(async (tx) => {
    const [begun] = await tx
      .select({ by: agentProductLinks.startedById })
      .from(agentProductLinks)
      .where(eq(agentProductLinks.id, input.link.id));
    // Both before the row is held, as an erasure holds them (ADR-0352).
    if (
      begun === undefined ||
      (await isErased(tx, begun.by)) ||
      (await isErased(tx, input.link.personId))
    ) {
      return false;
    }
    const [row] = await tx
      .select({
        driver: agentProductLinks.driver,
        account: personColumns(people),
        by: personColumns(linkers),
      })
      .from(agentProductLinks)
      .innerJoin(people, eq(people.id, agentProductLinks.personId))
      .innerJoin(linkers, eq(linkers.id, agentProductLinks.startedById))
      .where(and(underWay(input.link), eq(people.status, "active"), stillLinked))
      .for("update", { of: agentProductLinks });
    if (row === undefined || !isDriver(row.driver)) {
      return false;
    }
    await tx.delete(agentProductLinks).where(eq(agentProductLinks.id, input.link.id));
    await link(tx, secrets, {
      account: toPerson(row.account),
      driver: row.driver,
      form: "page",
      files: input.files,
      by: toPerson(row.by),
      now: input.now,
    });
    return true;
  });
}

// ---- Until when a sign-in is good, and that it ended (ADR-0389)

const DAY_MS = 86_400_000;
/** How many days ahead of its end whoever linked a sign-in is told. */
const TOLD_DAYS = [1, 3, 7] as const;

/** Keeps when the product says that the sign-in ends, of the writing it was asked with. An end a day or more after the one kept begins anew what is told of it. */
export async function noteSignInEnd(
  database: Database,
  input: {
    readonly personId: string;
    readonly driver: string;
    readonly version: number;
    readonly endsAt: Date;
  },
): Promise<void> {
  const { endsAt } = input;
  const at = sql`${endsAt.toISOString()}::timestamptz`;
  await drizzleOf(database)
    .update(agentProductSignIns)
    .set({
      endsAt,
      toldDays: sql`case when ${agentProductSignIns.endsAt} is null or ${at} >= ${agentProductSignIns.endsAt} + interval '1 day' then null else ${agentProductSignIns.toldDays} end`,
    })
    .where(
      and(
        eq(agentProductSignIns.personId, input.personId),
        eq(agentProductSignIns.driver, input.driver),
        eq(agentProductSignIns.version, input.version),
        sql`${agentProductSignIns.endsAt} is distinct from ${at}`,
      ),
    );
}

/**
 * Says that a sign-in is out: the product said that nobody is signed in with it. Of the writing
 * named alone, so that one linked meanwhile stays; whoever linked it is told once.
 */
export async function signInOut(
  database: Database,
  input: {
    readonly personId: string;
    readonly driver: string;
    readonly version: number;
    readonly now: Date;
  },
): Promise<void> {
  await drizzleOf(database).transaction(async (tx) => {
    const [row] = await tx
      .update(agentProductSignIns)
      .set({ outAt: input.now })
      .where(
        and(
          eq(agentProductSignIns.personId, input.personId),
          eq(agentProductSignIns.driver, input.driver),
          eq(agentProductSignIns.version, input.version),
          isNull(agentProductSignIns.outAt),
        ),
      )
      .returning({ personId: agentProductSignIns.personId });
    if (row !== undefined && (await isTold(tx, input))) {
      await tellEnd(tx, input, { detail: "ended", until: input.now, now: input.now });
    }
  });
}

/**
 * Whether the end of an account's sign-in is anybody's to hear of: the account is in and runs at
 * the console, and whoever linked it may link it again.
 */
const isTold = async (
  tx: Transaction,
  { personId, driver }: { readonly personId: string; readonly driver: string },
): Promise<boolean> => {
  const rows = await tx
    .select({ personId: people.id })
    .from(agentProductSignIns)
    .innerJoin(people, eq(people.id, agentProductSignIns.personId))
    .innerJoin(linkers, eq(linkers.id, agentProductSignIns.linkedById))
    .innerJoin(agentSettings, eq(agentSettings.personId, agentProductSignIns.personId))
    .where(
      and(
        eq(agentProductSignIns.personId, personId),
        eq(agentProductSignIns.driver, driver),
        eq(people.status, "active"),
        sql`${agentSettings.settings} ->> 'runs' = 'hosted'`,
        stillLinked,
      ),
    );
  return rows.length > 0;
};

const tellEnd = async (
  tx: Transaction,
  { personId, driver }: { readonly personId: string; readonly driver: string },
  said: { readonly detail: "linked" | "ended"; readonly until: Date; readonly now: Date },
): Promise<void> => {
  const [account] = await tx.select().from(people).where(eq(people.id, personId));
  if (account === undefined) {
    return;
  }
  await recordEvent(tx, {
    workspaceId: account.workspaceId,
    kind: "agent.sign_in_ending",
    actor: undefined,
    data: {
      login: account.login,
      personId: account.id,
      ...(account.handle === null ? {} : { handle: account.handle }),
      until: said.until.toISOString(),
      detail: said.detail,
      name: driver,
    },
    now: said.now,
  });
  await tellAgent(tx, personId);
};

/**
 * Tells of the sign-ins whose end is near, once at each of the days ahead, and marks out those
 * whose end has passed: of an account that rests nothing else would find it. Of one that nobody
 * is to hear of now nothing is said, and it is told of once somebody is.
 */
export async function tellSignInEnds(database: Database, now: Date): Promise<void> {
  const near = await drizzleOf(database)
    .select({
      personId: agentProductSignIns.personId,
      driver: agentProductSignIns.driver,
    })
    .from(agentProductSignIns)
    .where(
      and(
        isNull(agentProductSignIns.outAt),
        lte(agentProductSignIns.endsAt, new Date(now.getTime() + Math.max(...TOLD_DAYS) * DAY_MS)),
      ),
    );
  for (const { personId, driver } of near) {
    await drizzleOf(database).transaction(async (tx) => {
      const its = and(
        eq(agentProductSignIns.personId, personId),
        eq(agentProductSignIns.driver, driver),
      );
      const [row] = await tx
        .select({
          endsAt: agentProductSignIns.endsAt,
          outAt: agentProductSignIns.outAt,
          told: agentProductSignIns.toldDays,
        })
        .from(agentProductSignIns)
        .where(its)
        .for("update");
      if (row === undefined || row.endsAt === null || row.outAt !== null) {
        return;
      }
      const left = row.endsAt.getTime() - now.getTime();
      if (left <= 0) {
        await tx.update(agentProductSignIns).set({ outAt: now }).where(its);
        if (await isTold(tx, { personId, driver })) {
          await tellEnd(tx, { personId, driver }, { detail: "ended", until: row.endsAt, now });
        }
        return;
      }
      const due = TOLD_DAYS.find((days) => left <= days * DAY_MS);
      if (
        due === undefined ||
        (row.told !== null && row.told <= due) ||
        !(await isTold(tx, { personId, driver }))
      ) {
        return;
      }
      await tx.update(agentProductSignIns).set({ toldDays: due }).where(its);
      await tellEnd(tx, { personId, driver }, { detail: "linked", until: row.endsAt, now });
    });
  }
}

/** Whoever linked an account's sign-in of a product, for a word of its end: nobody where none is linked. */
export async function linkerOf(
  database: Database,
  personId: string,
  driver: string,
): Promise<string | undefined> {
  const [row] = await drizzleOf(database)
    .select({ linker: agentProductSignIns.linkedById })
    .from(agentProductSignIns)
    .where(and(eq(agentProductSignIns.personId, personId), eq(agentProductSignIns.driver, driver)));
  return row?.linker ?? undefined;
}
