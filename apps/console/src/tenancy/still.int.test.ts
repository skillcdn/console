import { browserSaidOf } from "@skillcdn/core";
import { eq, isNotNull, lt, or, sql } from "drizzle-orm";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { Sessions } from "../auth/sessions.js";
import { Tokens } from "../auth/tokens.js";
import { createDatabase, type Database, drizzleOf } from "../db/client.js";
import { listOperatorActs } from "../db/control/audit.js";
import { controlDrizzleOf } from "../db/control/client.js";
import { controlWorkspaces } from "../db/control/schema.js";
import {
  findWorkspaceRow,
  moveWorkspaceState,
  setWorkspaceState,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import {
  findMemberDirectory,
  noteDirectoryFailed,
  TELL_FAILING_AFTER_MS,
} from "../db/queries/member-directories.js";
import { type PersonRecord, savePerson } from "../db/queries/people.js";
import { createSession } from "../db/queries/sessions.js";
import { takeStillnessOut } from "../db/queries/stillness.js";
import { ensureMonths, putAwayMonths } from "../db/queries/transcript.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import {
  agentHosted,
  agentRunners,
  people,
  projects,
  runs,
  sessions,
  tasks,
  tokens,
  transcriptSessions,
  workspaces,
} from "../db/schema.js";
import { RunCloser } from "../jobs/run-closer.js";
import { RUNNER_UNHEARD_MS, RunnerWatch } from "../jobs/runner-watch.js";
import { accountOf } from "../testing/workspace-people.js";
import { deploymentOf } from "../testing/workspaces.js";
import { stillnessTaker } from "./opening.js";
import { runWorkspacesRole } from "./roles.js";
import { changeStanding } from "./standing.js";
import { workspaceConfigOf } from "./unit-config.js";

// A workspace that is suspended or closed stands still (ADR-0407): opened again, what counts by
// time in it goes on as if none had passed. The words are run as an operator runs them, over real
// databases; how long ago it was closed is written into its row, and into what was in it by then.

const deployment = deploymentOf(process.env.TEST_DATABASE_URL);
const logger = pino({ level: "silent" });
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LONG = 90_000;
/** How many days a sign-in is good for that nobody uses, as the deployment says where it says nothing. */
const SESSION_DAYS = 30;
const CLIENT = { said: browserSaidOf(new Headers()), address: undefined };

/** Forty days ago: longer than a sign-in lasts, and than the thirty days before a deletion. */
let since: Date;
beforeAll(() => {
  since = new Date(Date.now() - 40 * DAY);
});
const sinceThen = (ms: number): Date => new Date(since.getTime() + ms);
const say = (...words: string[]) =>
  runWorkspacesRole(deployment.config, logger, "admin", ["workspace", ...words]);
const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`${slug} is not there`);
  }
  return row;
};
/** When the control database says a workspace began to stand still. */
const stillSinceOf = async (slug: string): Promise<Date | null> => (await rowOf(slug)).stillSince;
const writeStillSince = (id: string, stillSince: Date | null) =>
  controlDrizzleOf(deployment.control)
    .update(controlWorkspaces)
    .set({ stillSince })
    .where(eq(controlWorkspaces.id, id));

interface Inside {
  readonly database: Database;
  readonly db: ReturnType<typeof drizzleOf>;
  /** Lets a login in, as a sign-in at `now` would. */
  readonly person: (login: string, now: Date) => Promise<PersonRecord>;
  readonly sessions: (now: Date) => Sessions;
  readonly tokens: (now: Date) => Tokens;
}
/** The workspace's own database, and what asks it at a moment, for as long as `work` takes. */
async function inside<T>(row: WorkspaceRow, work: (at: Inside) => Promise<T>): Promise<T> {
  const database = createDatabase({
    connectionString: workspaceConfigOf(deployment.config, row)?.database.url ?? "",
    maxConnections: 2,
    applicationName: "console-test",
    connectTimeoutMs: 30_000,
  });
  const at = (now: Date) => ({ database, clock: { now: () => now }, logger });
  try {
    return await work({
      database,
      db: drizzleOf(database),
      person: async (login, now) => {
        const board = await ensureWorkspace(database, { name: row.name, now, rename: false });
        const saved = await savePerson(database, {
          workspaceId: board.id,
          host: "gh",
          account: {
            hostAccountId: accountOf(login).accountId,
            login,
            name: undefined,
            avatarUrl: undefined,
          },
          source: "listed",
          now,
        });
        if (typeof saved === "string") {
          throw new Error(`${login} was not let in: ${saved}`);
        }
        return saved.person;
      },
      sessions: (now) =>
        new Sessions({
          ...at(now),
          ttlMs: SESSION_DAYS * DAY,
          historyMs: 90 * DAY,
          secure: true,
        }),
      tokens: (now) => new Tokens({ ...at(now), limit: 50 }),
    });
  } finally {
    await database.close();
  }
}

/** The moment a workspace was opened again, as it wrote it with the dates it moved. */
const openedIn = async ({ db }: Inside): Promise<Date> => {
  const [row] = await db.select({ until: workspaces.stillUntil }).from(workspaces);
  if (row?.until == null) {
    throw new Error("no time was taken out of the workspace's dates");
  }
  return row.until;
};
const cookieIn = (setCookie: string): string => setCookie.slice(0, setCookie.indexOf(";"));
/** Every date that counts by time in a workspace, by the names of what they are of: what an opening moves. */
const datesIn = async ({ db }: Inside) => ({
  sessions: await db
    .select({ id: sessions.id, at: sessions.expiresAt, ended: sessions.endedAt })
    .from(sessions)
    .orderBy(sessions.id),
  tokens: await db.select({ id: tokens.id, at: tokens.expiresAt }).from(tokens).orderBy(tokens.id),
  erasures: await db.select({ id: people.id, at: people.eraseAt }).from(people).orderBy(people.id),
});

describe("the time of a workspace that is opened again", () => {
  it(
    "goes on for its sign-ins and its tokens as if none had passed, and for none that had ended before",
    async () => {
      const row = await deployment.make("rested");
      const kept = await inside(row, async (at) => {
        const ten = sinceThen(-10 * DAY);
        const ada = await at.person("ada", sinceThen(-60 * DAY));
        const bob = await at.person("bob", ten);
        // A command is signed in as an agent account alone.
        await at.db
          .update(people)
          .set({
            kind: "agent",
            handle: "bob",
            managerId: ada.id,
            avatarParts: {
              set: 1,
              palette: 3,
              ground: 0,
              form: 1,
              material: 0,
              accent: 0,
              vein: 7,
            },
          })
          .where(eq(people.id, bob.id));
        const browser = cookieIn(await at.sessions(ten).start(ada, CLIENT, "gh"));
        const command = await at.sessions(ten).startCommand(bob, "console", CLIENT);
        const token = await at.tokens(ten).issue(bob, { name: "good", ttlMs: 15 * DAY });
        const always = await at.tokens(ten).issue(bob, { name: "always", ttlMs: undefined });
        // Signed out, revoked and run out, each before the closing.
        const left = cookieIn(await at.sessions(ten).start(ada, CLIENT, "gh"));
        await at.sessions(sinceThen(-DAY)).end(left);
        const old = cookieIn(
          await at.sessions(sinceThen(-(SESSION_DAYS * DAY + 1_000))).start(ada, CLIENT, "gh"),
        );
        const gaveUp = await at.sessions(ten).startCommand(bob, "console", CLIENT);
        const given = await at.sessions(ten).resolveCommand(`Bearer ${gaveUp.secret}`, CLIENT);
        expect(given !== undefined && (await at.sessions(ten).endCommand(given.command))).toBe(
          true,
        );
        const revoked = await at.tokens(ten).issue(bob, { name: "revoked", ttlMs: 15 * DAY });
        expect(await at.tokens(ten).revoke(bob, revoked.token.id)).toBe(true);
        const ranOut = await at
          .tokens(ten)
          .issue(bob, { name: "ran out", ttlMs: 10 * DAY - 1_000 });
        // The console's own runner makes one at each start, and left this behind.
        await createSession(at.database, {
          personId: bob.id,
          tokenHash: "f".repeat(64),
          expiresAt: sinceThen(HOUR),
          now: sinceThen(-HOUR),
          userAgent: null,
          from: { address: null, country: null, region: null, city: null },
          kind: "command",
          name: "a runner",
          madeFor: "runner",
        });
        return {
          browser,
          command: command.secret,
          token: token.secret,
          always: always.secret,
          left,
          old,
          gaveUp: gaveUp.secret,
          revoked: revoked.secret,
          ranOut: ranOut.secret,
        };
      });
      await setWorkspaceState(deployment.control, row.id, "closed", since);

      expect(await say("resume", "rested")).toEqual({
        said: "rested is served again, once every process has read the registry again, within a minute: its sign-ins, its open runs and whoever waits to be erased have the time they had left",
        refused: false,
      });
      expect(await stillSinceOf("rested")).toBeNull();
      await inside(row, async (at) => {
        const opened = await openedIn(at);
        expect(Math.abs(Date.now() - opened.getTime())).toBeLessThan(MINUTE);
        const later = (ms: number): Date => new Date(opened.getTime() + ms);
        const browser = async (cookie: string, now: Date) =>
          (await at.sessions(now).resolve(cookie, CLIENT))?.person.login;
        const command = async (secret: string, now: Date) =>
          (await at.sessions(now).resolveCommand(`Bearer ${secret}`, CLIENT))?.person.login;
        const token = async (secret: string, now: Date) =>
          (await at.tokens(now).resolve(`Bearer ${secret}`))?.person.login;
        // Asked at the last moment first: being asked is what gives a sign-in its days anew.
        const twenty = (SESSION_DAYS - 10) * DAY;
        expect(await browser(kept.browser, later(twenty + 1_000))).toBeUndefined();
        expect(await command(kept.command, later(twenty + 1_000))).toBeUndefined();
        expect(await browser(kept.browser, later(twenty - 1_000))).toBe("ada");
        expect(await command(kept.command, later(twenty - 1_000))).toBe("bob");
        expect(await token(kept.token, later(5 * DAY + 1_000))).toBeUndefined();
        expect(await token(kept.token, later(5 * DAY - 1_000))).toBe("bob");
        expect(await token(kept.always, later(0))).toBe("bob");
        // What had ended by the closing opens nothing, at the opening or after.
        for (const now of [later(0), later(DAY)]) {
          expect(await browser(kept.left, now)).toBeUndefined();
          expect(await browser(kept.old, now)).toBeUndefined();
          expect(await command(kept.gaveUp, now)).toBeUndefined();
          expect(await token(kept.revoked, now)).toBeUndefined();
          expect(await token(kept.ranOut, now)).toBeUndefined();
        }
        // Nor is it touched: when it ended is what it was.
        const ended = await at.db
          .select({ at: sessions.expiresAt, ended: sessions.endedAt })
          .from(sessions)
          .where(or(isNotNull(sessions.endedAt), lt(sessions.expiresAt, since)))
          .orderBy(sessions.expiresAt);
        expect(ended).toEqual([
          { at: sinceThen(-10 * DAY), ended: sinceThen(-10 * DAY) },
          { at: sinceThen(-DAY), ended: sinceThen(-DAY) },
          { at: sinceThen(-1_000), ended: null },
        ]);
        expect(
          await at.db
            .select({ at: tokens.expiresAt })
            .from(tokens)
            .where(eq(tokens.name, "ran out")),
        ).toEqual([{ at: sinceThen(-1_000) }]);
        expect(
          await at.db
            .select({ at: sessions.expiresAt })
            .from(sessions)
            .where(eq(sessions.madeFor, "runner")),
        ).toEqual([{ at: sinceThen(HOUR) }]);
      });
    },
    LONG,
  );

  it(
    "is that of one that was suspended first and then closed, and what was ended meanwhile stays ended",
    async () => {
      const row = await deployment.make("both");
      const kept = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        const start = async (now: Date) =>
          cookieIn(await at.sessions(now).start(ada, CLIENT, "gh"));
        const early = await start(sinceThen(-DAY));
        const out = await start(sinceThen(-DAY));
        await setWorkspaceState(deployment.control, row.id, "suspended", since);
        // Suspended, it is read, signed in to and signed out of.
        await at.sessions(sinceThen(DAY)).end(out);
        return { early, out, late: await start(sinceThen(35 * DAY)) };
      });
      expect(await say("close", "both")).toMatchObject({ refused: false });
      expect(await stillSinceOf("both")).toEqual(since);
      expect(await say("suspend", "both")).toMatchObject({ refused: false });
      expect(await stillSinceOf("both")).toEqual(since);
      expect(await say("resume", "both")).toMatchObject({ refused: false });
      await inside(row, async (at) => {
        const opened = await openedIn(at);
        const read = async (cookie: string, after: number) =>
          (await at.sessions(new Date(opened.getTime() + after)).resolve(cookie, CLIENT))?.person
            .login;
        expect(await read(kept.out, 0)).toBeUndefined();
        expect(
          await at.db
            .select({ at: sessions.expiresAt })
            .from(sessions)
            .where(isNotNull(sessions.endedAt)),
        ).toEqual([{ at: sinceThen(DAY) }]);
        expect(await read(kept.early, (SESSION_DAYS - 1) * DAY + 1_000)).toBeUndefined();
        expect(await read(kept.early, (SESSION_DAYS - 1) * DAY - 1_000)).toBe("ada");
        // One begun while it was suspended has its whole days from the opening, and none beyond.
        expect(await read(kept.late, SESSION_DAYS * DAY + 1_000)).toBeUndefined();
        expect(await read(kept.late, SESSION_DAYS * DAY - 1_000)).toBe("ada");
      });
      // Suspended anew, it stands still from then.
      const before = Date.now();
      expect(await say("suspend", "both")).toMatchObject({ refused: false });
      expect((await stillSinceOf("both"))?.getTime()).toBeGreaterThanOrEqual(before - 1_000);
    },
    LONG,
  );

  it(
    "goes on for its open runs and its runners, so that none is said to be silent at the opening",
    async () => {
      const row = await deployment.make("busy");
      const ids = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        const { workspaceId } = ada;
        const [project] = await at.db
          .insert(projects)
          .values({ workspaceId, key: "ops", name: "Ops" })
          .returning({ id: projects.id });
        const projectId = project?.id ?? "";
        const run = async (
          number: number,
          heard: Date,
          status: "running" | "waiting" | "finished",
        ) => {
          const [task] = await at.db
            .insert(tasks)
            .values({ workspaceId, projectId, number, title: "Work", ownerId: ada.id })
            .returning({ id: tasks.id });
          const [made] = await at.db
            .insert(runs)
            .values({
              workspaceId,
              projectId,
              taskId: task?.id ?? "",
              personId: ada.id,
              agent: "an agent",
              status,
              startedAt: sinceThen(-DAY),
              endedAt: status === "finished" ? heard : null,
              lastHeardAt: heard,
              updatedAt: heard,
            })
            .returning({ id: runs.id });
          return made?.id ?? "";
        };
        const runner = async (
          login: string,
          heard: Date | null,
          said: Partial<typeof agentRunners.$inferInsert> = {},
          left?: Partial<typeof agentHosted.$inferInsert>,
        ) => {
          const { id } = await at.person(login, sinceThen(-DAY));
          await at.db.insert(agentRunners).values({ personId: id, heardAt: heard, ...said });
          if (left !== undefined) {
            await at.db.insert(agentHosted).values({ personId: id, ...left });
          }
          return id;
        };
        const quiet = sinceThen(-2 * MINUTE);
        return {
          running: await run(1, sinceThen(-11 * HOUR), "running"),
          // Heard of in the minute in which not every process knew that it is closed.
          late: await run(4, sinceThen(MINUTE / 2), "running"),
          waiting: await run(2, sinceThen(-11 * HOUR), "waiting"),
          done: await run(3, sinceThen(-11 * HOUR), "finished"),
          there: await runner("bob", quiet, { state: "running" }),
          missed: await runner("carol", sinceThen(-DAY), { state: "unheard" }),
          stopped: await runner("hugo", sinceThen(-DAY), { state: "stopped", stopSignal: 1 }),
          never: await runner("finn", null),
          left: await runner("dana", quiet, { state: "running" }, { leftAt: quiet }),
          back: await runner("eli", quiet, { state: "running" }, { leftAt: sinceThen(-DAY) }),
          rests: await runner(
            "gus",
            sinceThen(-DAY),
            { state: "running" },
            { restingAt: sinceThen(-DAY), leftAt: sinceThen(-DAY) },
          ),
        };
      });
      await setWorkspaceState(deployment.control, row.id, "closed", since);
      expect(await say("resume", "busy")).toMatchObject({ refused: false });

      await inside(row, async (at) => {
        const { db, database } = at;
        const opened = await openedIn(at);
        const later = (ms: number): Date => new Date(opened.getTime() + ms);
        const statusOf = async (id: string) =>
          (await db.select({ is: runs.status }).from(runs).where(eq(runs.id, id)))[0]?.is;
        const runnerOf = async (id: string) =>
          (
            await db
              .select({
                state: agentRunners.state,
                heardAt: agentRunners.heardAt,
                leftAt: agentHosted.leftAt,
              })
              .from(agentRunners)
              .leftJoin(agentHosted, eq(agentHosted.personId, agentRunners.personId))
              .where(eq(agentRunners.personId, id))
          )[0];
        const passAt = async (now: Date) => {
          const job = { database, logger, clock: { now: () => now } };
          await new RunCloser({ ...job, afterHours: 12 }).sweep();
          await new RunnerWatch(job).sweep();
        };
        const heardOf = async (id: string) =>
          (
            await db
              .select({ heard: runs.lastHeardAt, updated: runs.updatedAt })
              .from(runs)
              .where(eq(runs.id, id))
          )[0];
        expect(await heardOf(ids.running)).toEqual({
          heard: later(-11 * HOUR),
          updated: later(-11 * HOUR),
        });
        expect(await heardOf(ids.late)).toEqual({ heard: opened, updated: opened });
        await passAt(opened);
        expect(await statusOf(ids.running)).toBe("running");
        expect(await runnerOf(ids.there)).toEqual({
          state: "running",
          heardAt: opened,
          leftAt: null,
        });
        // Every runner has its whole five minutes, however long before the closing it was heard.
        await passAt(later(RUNNER_UNHEARD_MS - 1_000));
        expect(await runnerOf(ids.there)).toMatchObject({ state: "running" });
        // Whose word is the last is as it was: what a machine's runner left, and what it has since.
        expect(await runnerOf(ids.left)).toMatchObject({ heardAt: opened, leftAt: opened });
        expect(await runnerOf(ids.back)).toMatchObject({
          heardAt: opened,
          leftAt: sinceThen(-DAY),
        });
        // One missed by then stays missed, and one at rest at the console is heard of no later.
        expect(await runnerOf(ids.missed)).toMatchObject({
          state: "unheard",
          heardAt: sinceThen(-DAY),
        });
        // Nobody misses one that was stopped: its runner's last word is as old as it was.
        expect(await runnerOf(ids.stopped)).toMatchObject({
          state: "stopped",
          heardAt: sinceThen(-DAY),
        });
        expect(await runnerOf(ids.rests)).toMatchObject({
          state: "running",
          heardAt: sinceThen(-DAY),
          leftAt: sinceThen(-DAY),
        });
        await passAt(later(RUNNER_UNHEARD_MS + 1_000));
        expect(await runnerOf(ids.there)).toMatchObject({ state: "unheard" });
        // Nobody misses one that was never there.
        expect(await runnerOf(ids.never)).toEqual({ state: null, heardAt: null, leftAt: null });
        expect(await runnerOf(ids.rests)).toMatchObject({ state: "running" });
        // A run has what was left of its hours, one that waits is ended by no time, and one that is through is as it was.
        await passAt(later(HOUR - 1_000));
        expect(await statusOf(ids.running)).toBe("running");
        await passAt(later(HOUR + 1_000));
        expect(await statusOf(ids.running)).toBe("abandoned");
        expect(await statusOf(ids.waiting)).toBe("waiting");
        const [done] = await db
          .select({ endedAt: runs.endedAt, updatedAt: runs.updatedAt, heard: runs.lastHeardAt })
          .from(runs)
          .where(eq(runs.id, ids.done));
        const then = sinceThen(-11 * HOUR);
        expect(done).toEqual({ endedAt: then, updatedAt: then, heard: then });
      });
    },
    LONG,
  );

  it(
    "goes on for what its agent accounts have open of their transcripts, so that no month of them is put away for it",
    async () => {
      const row = await deployment.make("recorded");
      const ids = await inside(row, async (at) => {
        const session = async (
          login: string,
          startedAt: Date,
          said: Partial<typeof transcriptSessions.$inferInsert>,
        ) => {
          const { id: personId, workspaceId } = await at.person(login, sinceThen(-50 * DAY));
          const month = startedAt.toISOString().slice(0, 7);
          await ensureMonths(at.database, [month]);
          const [made] = await at.db
            .insert(transcriptSessions)
            .values({
              workspaceId,
              personId,
              month,
              startedAt,
              product: { driver: "claude-code", name: "a product", version: null, tried: true },
              resumed: false,
              machine: { name: "a machine", os: "linux", user: "somebody" },
              ...said,
            })
            .returning({ id: transcriptSessions.id });
          return made?.id ?? "";
        };
        const heard = { events: 3, lastEventAt: sinceThen(-MINUTE) };
        return {
          open: await session("ada", sinceThen(-35 * DAY), heard),
          silent: await session("bob", sinceThen(-22 * DAY), {}),
          late: await session("carol", sinceThen(-22 * DAY), {
            events: 3,
            lastEventAt: sinceThen(MINUTE / 2),
          }),
          over: await session("dana", sinceThen(-22 * DAY), {
            ...heard,
            endedAt: sinceThen(-MINUTE),
            ended: "stopped",
          }),
        };
      });
      await setWorkspaceState(deployment.control, row.id, "closed", since);
      expect(await say("resume", "recorded")).toMatchObject({ refused: false });
      await inside(row, async (at) => {
        const opened = await openedIn(at);
        const later = (ms: number): Date => new Date(opened.getTime() + ms);
        const [open, silent, late, over] = await Promise.all(
          [ids.open, ids.silent, ids.late, ids.over].map(async (id) => {
            const [found] = await at.db
              .select({
                startedAt: transcriptSessions.startedAt,
                lastEventAt: transcriptSessions.lastEventAt,
                endedAt: transcriptSessions.endedAt,
              })
              .from(transcriptSessions)
              .where(eq(transcriptSessions.id, id));
            return found;
          }),
        );
        expect(open).toEqual({
          startedAt: sinceThen(-35 * DAY),
          lastEventAt: later(-MINUTE),
          endedAt: null,
        });
        // Nothing was heard of it yet: it is as long silent as it was open before the closing.
        expect(silent?.lastEventAt).toEqual(later(-22 * DAY));
        expect(late?.lastEventAt).toEqual(opened);
        expect(over).toMatchObject({
          lastEventAt: sinceThen(-MINUTE),
          endedAt: sinceThen(-MINUTE),
        });
        // What is said next is recorded, as long as it was silent for less than thirty days.
        const passAt = (now: Date) =>
          putAwayMonths(at.database, { before: new Date(now.getTime() - 30 * DAY) });
        const month = sinceThen(-35 * DAY)
          .toISOString()
          .slice(0, 7);
        expect(await passAt(opened)).toEqual([]);
        expect(await passAt(later(30 * DAY - 2 * MINUTE))).not.toContain(month);
        expect(await passAt(later(30 * DAY + MINUTE))).toContain(month);
      });
    },
    LONG,
  );

  it(
    "goes on for a list of members that could not be read, so that nobody is told of it too soon",
    async () => {
      const row = await deployment.make("listed");
      const fail = (at: Inside, workspaceId: string, now: Date) =>
        noteDirectoryFailed(at.database, {
          workspaceId,
          host: "google",
          failure: "unreachable",
          now,
        });
      const workspaceId = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        expect(await fail(at, ada.workspaceId, sinceThen(-HOUR))).toBe(false);
        // Told of already, since when it fails is a record.
        const { workspaceId } = ada;
        const revoked = { workspaceId, host: "gh", failure: "revoked" } as const;
        expect(await noteDirectoryFailed(at.database, { ...revoked, now: sinceThen(-HOUR) })).toBe(
          true,
        );
        return workspaceId;
      });
      await setWorkspaceState(deployment.control, row.id, "closed", since);
      expect(await say("resume", "listed")).toMatchObject({ refused: false });
      await inside(row, async (at) => {
        const opened = await openedIn(at);
        const later = (ms: number): Date => new Date(opened.getTime() + ms);
        const told = await findMemberDirectory(at.database, workspaceId, "gh");
        expect(told?.failingSince).toEqual(sinceThen(-HOUR));
        const left = TELL_FAILING_AFTER_MS - HOUR;
        expect(await fail(at, workspaceId, opened)).toBe(false);
        expect(await fail(at, workspaceId, later(left - 1_000))).toBe(false);
        expect(await fail(at, workspaceId, later(left + 1_000))).toBe(true);
      });
    },
    LONG,
  );

  it(
    "is taken out once, however often it is opened, by how many at once, and wherever it was cut off",
    async () => {
      const row = await deployment.make("twice");
      const { control } = deployment;
      const before = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        await at.sessions(sinceThen(-DAY)).start(ada, CLIENT, "gh");
        await at.tokens(sinceThen(-DAY)).issue(ada, { name: "good", ttlMs: 10 * DAY });
        const { id } = await at.person("bob", sinceThen(-DAY));
        await at.db
          .update(people)
          .set({
            status: "deactivated",
            deactivatedAt: sinceThen(-DAY),
            eraseAt: sinceThen(3 * DAY),
            eraseById: ada.id,
          })
          .where(eq(people.id, id));
        return datesIn(at);
      });
      /** The dates as they were before, each that counts by time so much later. */
      const by = (ms: number) => {
        const moved = <T extends { readonly at: Date | null }>(of: T): T => ({
          ...of,
          at: of.at === null ? null : new Date(of.at.getTime() + ms),
        });
        return {
          sessions: before.sessions.map(moved),
          tokens: before.tokens.map(moved),
          erasures: before.erasures.map(moved),
        };
      };
      await setWorkspaceState(control, row.id, "closed", since);
      // Cut off once its own database was done with, ten days ago: the registry has it closed still.
      const cutOff = sinceThen(30 * DAY);
      await inside(row, async (at) => {
        await takeStillnessOut(at.database, { since, now: cutOff });
        expect(await datesIn(at)).toEqual(by(30 * DAY));
        // Again by the same words, and by a clock that is behind.
        await takeStillnessOut(at.database, { since, now: cutOff });
        await takeStillnessOut(at.database, { since, now: sinceThen(29 * DAY) });
        expect(await datesIn(at)).toEqual(by(30 * DAY));
      });
      expect(await rowOf("twice")).toMatchObject({ state: "closed" });
      // Opened by two at once: one does it, and the other finds it done.
      const answers = await Promise.all([say("resume", "twice"), say("resume", "twice")]);
      expect(answers).toContainEqual({
        said: expect.stringMatching(/^twice is served again, /),
        refused: false,
      });
      expect(answers).toContainEqual({ said: "twice is served already", refused: false });
      const stood = await inside(row, async (at) => {
        const opened = await openedIn(at);
        const whole = opened.getTime() - since.getTime();
        expect(await datesIn(at)).toEqual(by(whole));
        return whole;
      });
      // Said once more of one that is served, nothing moves; closed and opened again, by the new time alone.
      expect(await say("resume", "twice")).toMatchObject({ refused: false });
      const anew = new Date(Date.now() - 1_000);
      await setWorkspaceState(control, row.id, "closed", anew);
      expect(await say("resume", "twice")).toMatchObject({ refused: false });
      await inside(row, async (at) => {
        const opened = await openedIn(at);
        const from = Math.max(anew.getTime(), since.getTime() + stood);
        expect(await datesIn(at)).toEqual(by(stood + opened.getTime() - from));
      });
    },
    LONG,
  );

  it(
    "is left where it is, and the workspace closed, as long as its own database cannot be asked",
    async () => {
      const row = await deployment.make("away");
      const before = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        await at.sessions(sinceThen(-DAY)).start(ada, CLIENT, "gh");
        return datesIn(at);
      });
      await setWorkspaceState(deployment.control, row.id, "closed", since);
      const stands = async () => {
        expect(await rowOf("away")).toMatchObject({ state: "closed", closedAt: since });
        expect(await stillSinceOf("away")).toEqual(since);
        const [act] = await listOperatorActs(deployment.control);
        return [act?.act, act?.outcome, act?.detail];
      };
      const refused = (notOpened: string, why: string) => ({
        said: `away is not opened, and stands as it did: ${why}`,
        refused: true,
        notOpened,
      });

      const role = `"${row.databaseName}"`;
      await deployment.admin.query(`alter role ${role} nologin`);
      try {
        expect(await say("resume", "away")).toEqual(
          refused(
            "unreachable",
            "its database does not answer: run the same words again once it does",
          ),
        );
      } finally {
        await deployment.admin.query(`alter role ${role} login`);
      }
      expect(await stands()).toEqual([
        "workspace resume",
        "refused",
        { slug: "away", not_opened: "unreachable" },
      ]);

      // Behind this build's schema, as in a rollout its migration has not come to yet.
      const { rows } = await inside(row, ({ db }) =>
        db.execute<{ id: number; hash: string; created_at: string }>(
          sql`delete from drizzle.__drizzle_migrations where id = (select max(id) from drizzle.__drizzle_migrations) returning id, hash, created_at`,
        ),
      );
      const [last] = rows;
      expect(await say("resume", "away")).toEqual(
        refused("schema", "its database is not at this build's schema: run migrate first"),
      );
      expect(await stands()).toEqual([
        "workspace resume",
        "refused",
        { slug: "away", not_opened: "schema" },
      ]);
      await inside(row, ({ db }) =>
        db.execute(
          sql`insert into drizzle.__drizzle_migrations (id, hash, created_at) values (${last?.id}, ${last?.hash}, ${last?.created_at})`,
        ),
      );

      // Under another secret than the one its keys were sealed with.
      const elsewhere = deployment.configWith({ AUTH_SECRET: "b".repeat(48) });
      expect(
        await changeStanding(
          {
            control: deployment.control,
            now: new Date(),
            takeStillnessOut: stillnessTaker({
              config: elsewhere,
              logger,
              applicationName: "console-test",
            }),
          },
          "resume",
          "away",
        ),
      ).toMatchObject({ refused: true, notOpened: "keys" });
      await stands();

      expect(await inside(row, datesIn)).toEqual(before);
      expect(await say("resume", "away")).toMatchObject({ refused: false });
      expect((await inside(row, datesIn)).sessions).not.toEqual(before.sessions);
    },
    LONG,
  );

  it(
    "is taken out once by whoever opens it first, and whoever asks meanwhile is told so in words",
    async () => {
      const row = await deployment.make("slow");
      await setWorkspaceState(deployment.control, row.id, "closed", since);
      let asked = (): void => {};
      let answers = (): void => {};
      const isAsked = new Promise<void>((resolve) => {
        asked = resolve;
      });
      const answered = new Promise<void>((resolve) => {
        answers = resolve;
      });
      const first = changeStanding(
        {
          control: deployment.control,
          now: new Date(),
          takeStillnessOut: async () => {
            asked();
            await answered;
            return "unreachable";
          },
        },
        "resume",
        "slow",
      );
      try {
        await isAsked;
        const meanwhile = {
          said: "slow is being opened already, and its database is asked for that: run the same words again in a moment",
          refused: true,
          beingOpened: true,
        };
        expect(await Promise.all([say("resume", "slow"), say("suspend", "slow")])).toEqual([
          meanwhile,
          meanwhile,
        ]);
      } finally {
        answers();
      }
      expect(await first).toMatchObject({ refused: true, notOpened: "unreachable" });
      expect(await rowOf("slow")).toMatchObject({ state: "closed", closedAt: since });
      expect(await say("resume", "slow")).toMatchObject({ refused: false });
    },
    LONG,
  );

  it(
    "is left as it is of one an image of before suspended, which wrote no moment, and says so",
    async () => {
      const row = await deployment.make("older");
      const before = await inside(row, async (at) => {
        const ada = await at.person("ada", sinceThen(-DAY));
        await at.sessions(sinceThen(-DAY)).start(ada, CLIENT, "gh");
        return datesIn(at);
      });
      await setWorkspaceState(deployment.control, row.id, "suspended", since);
      await writeStillSince(row.id, null);
      expect(await say("resume", "older")).toEqual({
        said: "older is served again, once every process has read the registry again, within a minute: since when it was not served is not known, so its dates are left as they are",
        refused: false,
      });
      expect(await inside(row, datesIn)).toEqual(before);
      // What such an image left of a moment on one it served again says nothing of the next time.
      await writeStillSince(row.id, since);
      const now = new Date();
      expect(
        await moveWorkspaceState(deployment.control, await rowOf("older"), "suspended", now),
      ).toBe(true);
      expect(await stillSinceOf("older")).toEqual(now);
    },
    LONG,
  );
});
