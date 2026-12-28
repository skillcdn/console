// The routes of the notes on the pack (docs/specs/rest/pack.md, "The notes on the pack"; ADR-0178):
// any member leaves one, on a skill or a page of the pack or for a job no skill fit; an
// administrator reads everyone's and closes any, and so does whoever keeps the pack, of the
// notes on the organization's pack and of those on a pack a project names for itself where
// they may see the project; anyone else reads their own and takes one back. Who reads what is
// the policy's to say (`packNoteReadableBy`), and a member a note names is named to whoever may
// see them. A note is kept by the console and is no event of the feed.

import {
  MAX_PACK_NOTES_OPEN_BY_ONE,
  MAX_PACK_NOTES_PAGE_LIMIT,
  MAX_PACK_NOTES_PER_HOUR,
  MAX_PROJECT_KEY_LENGTH,
  PACK_NOTES_PAGE_LIMIT,
  REST_ROUTES,
  type RestPackNote,
  type RestPackNoteLeft,
  type RestPackNotes,
  restPackNoteCloseInputSchema,
  restPackNoteInputSchema,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import { keepsPack, packNoteReadableBy, personVisibleTo } from "../auth/policy.js";
import type { Database } from "../db/client.js";
import type { Actor } from "../db/queries/events.js";
import {
  closePackNote,
  leavePackNote,
  listPackNotes,
  PackNoteError,
  type PackNoteReader,
  type PackNoteRecord,
  readPackKeeper,
} from "../db/queries/pack-notes.js";
import { findProjectFor, listProjectsFor } from "../db/queries/projects.js";
import { readWorkspaceSettings, type WorkspaceSettings } from "../db/queries/workspaces.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { statusOf } from "../refusals.js";
import { errorBody } from "./app.js";
import { type Access, type AccessCaller, foreignOrigin, signInRequired } from "./auth.js";
import { type Issue, type Problem, problemOf } from "./problem.js";
import { askedOf, takes } from "./query.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";

export interface PackNotesRestDependencies {
  readonly database: Database;
  readonly access: Access;
  /** The organization's skills: the address a project that names none reads. */
  readonly skills: { readonly address: string | undefined };
  readonly clock: Clock;
  readonly logger: Logger;
}

const MAX_BODY_BYTES = 64 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A project's key, as the package's schema has it; anything else is not found. */
const PROJECT_KEY = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

const notesQuery = z.object({
  state: z.enum(["open", "all"]).default("open"),
  mine: z.enum(["true", "false"]).optional(),
  path: z.string().trim().min(1).max(300).optional(),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(MAX_PACK_NOTES_PAGE_LIMIT)
    .default(PACK_NOTES_PAGE_LIMIT),
  offset: z.coerce.number().int().min(0).max(1_000_000).default(0),
});

/** Who a note is attributed to: the member, and the agent they act as when with a token. */
const actorOf = (caller: AccessCaller): Actor =>
  caller.token === undefined
    ? { id: caller.person.id }
    : { id: caller.person.id, agent: caller.token.name };

/**
 * A note as it is answered. The project it was left from is named only to whoever may see that
 * project: whoever keeps the pack reads a note on the organization's pack all the same, and
 * learns of no project by it. Who left it and who closed it are named, with the agent each
 * acted through, only to whoever may see them (ADR-0035): where people see those they share a
 * project with, a keeper reads what a note says and not who said it.
 */
const restNote = (note: PackNoteRecord, visible: ReadonlySet<string>): RestPackNote => ({
  id: note.id,
  pack: note.pack ?? null,
  path: note.path ?? null,
  body: note.body,
  state: note.state,
  by: note.authorVisible ? restPerson(note.author) : null,
  agent: note.authorVisible ? (note.agent ?? null) : null,
  project: note.project !== undefined && visible.has(note.project.id) ? note.project.key : null,
  at: note.at.toISOString(),
  outcome: note.outcome ?? null,
  closedBy: note.closedBy === undefined || !note.closerVisible ? null : restPerson(note.closedBy),
  closedAgent: note.closerVisible ? (note.closedAgent ?? null) : null,
  closedAt: note.closedAt?.toISOString() ?? null,
});

export function registerPackNotesRest(
  app: Hono<AppEnv>,
  dependencies: PackNotesRestDependencies,
): void {
  const { database, access, skills, clock, logger } = dependencies;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const invalid = (c: Context<AppEnv>, problem: string | Problem): Response =>
    c.json(errorBody("request.invalid", problem), 400);
  const noSuchNote = (c: Context<AppEnv>): Response =>
    c.json(errorBody("note.not_found", "The note was not found."), 404);
  const failure = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof PackNoteError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    throw error;
  };
  const asking = async (c: Context<AppEnv>): Promise<AccessCaller | Response> =>
    (await access.caller(c)) ?? signInRequired(c);
  /** Who leaves or closes a note: from the console's own pages, or with a token. */
  const changing = async (c: Context<AppEnv>): Promise<AccessCaller | Response> => {
    if (!access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    return asking(c);
  };
  const bodyOf = async <T>(
    c: Context<AppEnv>,
    schema: {
      safeParse: (data: unknown) => {
        success: boolean;
        data?: T;
        error?: { issues: readonly Issue[] };
      };
    },
    problem: string,
  ): Promise<T | Response> => {
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = schema.safeParse(json);
    if (parsed.success && parsed.data !== undefined) {
      return parsed.data;
    }
    // What is wrong in a few words of the route's, but for a character nobody sees, which is named.
    const found = problemOf(parsed.error?.issues);
    return invalid(c, found.character === undefined ? problem : found);
  };
  /** What the asker reads of the notes and sees of the people they name, by the policy. */
  const readerOf = (caller: AccessCaller, settings: WorkspaceSettings): PackNoteReader => ({
    readable: packNoteReadableBy(caller.person, settings.packKeeperId, skills.address),
    visible: personVisibleTo(caller.person, settings),
  });
  /** Whether a member keeps the pack, and who, for whoever may see them. */
  const keeperFor = async (caller: AccessCaller, settings: WorkspaceSettings) => {
    const found = await readPackKeeper(
      database,
      caller.person.workspaceId,
      personVisibleTo(caller.person, settings),
    );
    return {
      kept: found !== undefined,
      keeper: found?.visible === true ? restPerson(found.keeper) : null,
    };
  };
  /**
   * The projects the asker may see, by id: the ones a note names to them. The archived are among
   * them (ADR-0193): a note is of the workspace's skills and no part of its project's work, and
   * the project it was left from is read by its key as before.
   */
  const visibleTo = async (caller: AccessCaller): Promise<ReadonlySet<string>> => {
    const { workspaceId } = caller.person;
    const [inUse, archived] = await Promise.all([
      listProjectsFor(database, workspaceId, caller.person),
      listProjectsFor(database, workspaceId, caller.person, "archived"),
    ]);
    return new Set([...inUse, ...archived].map((view) => view.id));
  };

  // A note left (ADR-0178): by any member, themselves or through their agent. On the
  // pack of the project the command names, which is the organization's where the project names
  // none, and on the organization's where it names no project.
  app.post(REST_ROUTES.packNotes, tooLarge, async (c) => {
    c.header("cache-control", "no-store");
    const caller = await changing(c);
    if (caller instanceof Response) {
      return caller;
    }
    const input = await bodyOf(
      c,
      restPackNoteInputSchema,
      "A note says something, within its length, and names a path of the pack or none.",
    );
    if (input instanceof Response) {
      return input;
    }
    const { person } = caller;
    let project: { readonly id: string; readonly skillsAddress: string | undefined } | undefined;
    if (input.project !== undefined) {
      const found =
        input.project.length <= MAX_PROJECT_KEY_LENGTH && PROJECT_KEY.test(input.project)
          ? await findProjectFor(database, person.workspaceId, input.project, person)
          : undefined;
      if (found === undefined) {
        return c.json(errorBody("project.not_found", "The project was not found."), 404);
      }
      project = found;
    }
    const settings = await readWorkspaceSettings(database, person.workspaceId);
    try {
      const note = await leavePackNote(database, {
        workspaceId: person.workspaceId,
        actor: actorOf(caller),
        pack: project?.skillsAddress ?? skills.address,
        path: input.path ?? undefined,
        body: input.body,
        projectId: project?.id,
        limit: MAX_PACK_NOTES_OPEN_BY_ONE,
        perHour: MAX_PACK_NOTES_PER_HOUR,
        reader: readerOf(caller, settings),
        now: clock.now(),
      });
      logger.info(
        { person: person.id, note: note.id, requestId: c.get("requestId") },
        "a note on the pack was left",
      );
      const body: RestPackNoteLeft = {
        note: restNote(note, new Set(project === undefined ? [] : [project.id])),
        ...(await keeperFor(caller, settings)),
      };
      return c.json(body, 201);
    } catch (error) {
      return failure(c, error);
    }
  });

  // The notes the asker reads: everyone's for an administrator and, as the policy has it, for
  // whoever keeps the pack; their own for anyone else, who is answered nothing of another's
  // whatever they ask for.
  app.get(REST_ROUTES.packNotes, takes(notesQuery), async (c) => {
    c.header("cache-control", "no-store");
    const caller = await asking(c);
    if (caller instanceof Response) {
      return caller;
    }
    const query = askedOf(c, notesQuery);
    if (!query.success) {
      return invalid(c, "The list is asked for by state, mine, path, limit and offset.");
    }
    const { person } = caller;
    const settings = await readWorkspaceSettings(database, person.workspaceId);
    const everyones = keepsPack(person, settings.packKeeperId) && query.data.mine !== "true";
    const [listed, keeper, visible] = await Promise.all([
      listPackNotes(database, {
        workspaceId: person.workspaceId,
        reader: readerOf(caller, settings),
        authorId: everyones ? undefined : person.id,
        state: query.data.state,
        path: query.data.path,
        limit: query.data.limit,
        offset: query.data.offset,
      }),
      keeperFor(caller, settings),
      visibleTo(caller),
    ]);
    const body: RestPackNotes = {
      items: listed.items.map((note) => restNote(note, visible)),
      open: listed.open,
      total: listed.total,
      everyones,
      ...keeper,
      roundAt: settings.packRoundAt,
    };
    return c.json(body);
  });

  // A note closed, with what became of it: by an administrator, any; by whoever keeps the
  // pack, any they read; by its author, their own, which takes it back. Another's is not found.
  app.post(`${REST_ROUTES.packNotes}/:id/close`, tooLarge, async (c) => {
    c.header("cache-control", "no-store");
    const caller = await changing(c);
    if (caller instanceof Response) {
      return caller;
    }
    const id = c.req.param("id") ?? "";
    if (!UUID.test(id)) {
      return noSuchNote(c);
    }
    const input = await bodyOf(
      c,
      restPackNoteCloseInputSchema,
      "A note is closed as done or dropped, with what became of it in a sentence or two.",
    );
    if (input instanceof Response) {
      return input;
    }
    const { person } = caller;
    const settings = await readWorkspaceSettings(database, person.workspaceId);
    try {
      const note = await closePackNote(database, {
        workspaceId: person.workspaceId,
        id,
        actor: actorOf(caller),
        reader: readerOf(caller, settings),
        keeps: keepsPack(person, settings.packKeeperId),
        state: input.state,
        outcome: input.outcome,
        now: clock.now(),
      });
      return c.json(restNote(note, await visibleTo(caller)));
    } catch (error) {
      return failure(c, error);
    }
  });
}
