import { pluginPath, REST_ROUTES } from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, expect } from "vitest";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { PluginDispatcher } from "../plugins/dispatcher.js";
import { Outbound, type OutboundAnswer, type OutboundSend } from "../plugins/outbound.js";
import { PluginScheduler } from "../plugins/scheduler.js";
import { Previews } from "../previews/previews.js";
import { apiOf } from "./api.js";
import { PREVIEW_THREAD, SIGN_IN_URL } from "./harness.js";
import { type PluginConsole, pluginApiOf, pluginsOn } from "./plugin-console.js";
import { AUDIT_PLUGIN_DIR, LEAVE_PLUGIN_DIR } from "./plugins.js";

// Test support: the board the tests of a plugin on the board share, made anew for each file of
// theirs: the leave plugin with a private board project of its own, and the audit plugin on the
// same board. Not compiled.

/** The key of the project the leave plugin's board is, which its enabling makes. */
export const BOARD = "leave-board";
/** What stands for a person's picture where the provider keeps it. */
export const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

type Request = Parameters<OutboundSend>[0];

/** Who is there: alice, who administers the workspace, and bob, a member listed in the board project. */
export interface LeavePeople {
  /** Alice's session, and bob's. */
  readonly admin: string;
  readonly member: string;
  readonly aliceId: string;
  readonly aliceLogin: string;
  readonly bobId: string;
}

export interface LeaveBoard {
  readonly h: PluginConsole;
  /** Who is there, once the board is made. */
  who(): LeavePeople;
  /** Hands the plugins what happened since the last pass: one of its own event, the next pass. */
  readonly dispatcher: { dispatch(): Promise<void> };
  /** Runs the jobs that are due at `time.scheduler`. */
  readonly scheduler: { tick(): Promise<void> };
  /** What the host outside was sent, in order. */
  readonly sent: Request[];
  /** What it answers, by path; a pong otherwise. */
  readonly answers: Map<string, unknown>;
  /** What it answers that is no JSON, by path: its type and its body. */
  readonly bodies: Map<string, { readonly type: string; readonly body: string }>;
  /** Where people's pictures were read, in order. */
  readonly pictured: string[];
  readonly time: {
    /** How far ahead of the machine the console's clock stands, to see a secret expire. */
    skewMs: number;
    /** The time the scheduler is told. */
    scheduler: Date;
  };
}

/** The board, made before the first test of the file and ended after its last. `env` is the process's. */
export function leaveBoard(env: Readonly<Record<string, string | undefined>>): LeaveBoard {
  let previews: Previews | undefined;
  let dispatcher: PluginDispatcher | undefined;
  let scheduler: PluginScheduler | undefined;
  let people: LeavePeople | undefined;
  const sent: Request[] = [];
  const answers = new Map<string, unknown>();
  const bodies = new Map<string, { readonly type: string; readonly body: string }>();
  const pictured: string[] = [];
  const time = { skewMs: 0, scheduler: new Date("2026-11-02T09:00:00.000Z") };
  /** The console's clock, `time.skewMs` ahead of the machine's. */
  const clock = { now: () => new Date(Date.now() + time.skewMs) };
  /**
   * The host outside: `/echo` answers with the request it received, as a server answering TRACE
   * does, its authorization in a header too; `/redirect` sends the client to the URL it was asked
   * for; a path in `bodies` answers that body, and any other the JSON in `answers`.
   */
  function answerOf(input: Request): OutboundAnswer {
    const encode = (text: string) => new TextEncoder().encode(text);
    if (input.url.pathname === "/echo") {
      return {
        status: 200,
        headers: {
          "content-type": "application/json",
          "x-echo-authorization": input.headers.authorization ?? "",
        },
        bytes: encode(
          JSON.stringify({
            url: input.url.href,
            headers: input.headers,
            body: input.body === undefined ? null : new TextDecoder().decode(input.body),
          }),
        ),
      };
    }
    if (input.url.pathname === "/redirect") {
      return { status: 302, headers: { location: input.url.href }, bytes: new Uint8Array(0) };
    }
    const raw = bodies.get(input.url.pathname);
    return {
      status: 200,
      headers: { "content-type": raw?.type ?? "application/json" },
      bytes: encode(raw?.body ?? JSON.stringify(answers.get(input.url.pathname) ?? { pong: true })),
    };
  }
  const h = pluginsOn(
    env,
    { leave: LEAVE_PLUGIN_DIR, audit: AUDIT_PLUGIN_DIR },
    {
      clock,
      plugins: ({ database, clock, logger }) => {
        previews = new Previews({ worker: PREVIEW_THREAD, logger });
        return {
          blobs: createPgBlobStore(database),
          previews,
          outbound: new Outbound({
            clock,
            logger,
            resolve: async () => ["93.184.216.34"],
            send: async (input) => {
              sent.push(input);
              return answerOf(input);
            },
          }),
          publicUrl: SIGN_IN_URL,
        };
      },
      harness: {
        pictures: {
          async fetch(request) {
            pictured.push(request.url);
            return {
              kind: "picture",
              bytes: PNG,
              contentType: "image/png",
              etag: '"v1"',
              lastModified: undefined,
            };
          },
        },
      },
    },
  );
  const { send, personOf, idOf } = apiOf(h);
  const { enable, grantTo, listIn } = pluginApiOf(h);

  beforeAll(async () => {
    const admin = await h.signIn("alice");
    const member = await h.signIn("bob");
    const bobId = await idOf(member);
    const alice = await personOf(admin);
    people = { admin, member, aliceId: alice.id, aliceLogin: alice.login, bobId };
    const logger = pino({ level: "silent" });
    const { plugins, workspace } = h;
    dispatcher = new PluginDispatcher({
      database: h.database,
      workspace: async () => workspace,
      plugins,
      clock,
      logger,
      retries: 2,
      backoffMs: () => 0,
    });
    scheduler = new PluginScheduler({
      database: h.database,
      workspace: async () => workspace,
      plugins,
      clock: { now: () => time.scheduler },
      logger,
    });
    // A second project the plugin is placed on, beside its board (ADR-0080): a call on it asks there.
    const elsewhere = await send(admin, "POST", REST_ROUTES.projects, {
      key: "leave-elsewhere",
      name: "Elsewhere",
      visibility: "workspace",
    });
    expect(elsewhere.status, await elsewhere.clone().text()).toBe(201);
    expect(
      (
        await enable(admin, "leave", {
          consent: [
            "board:read",
            "board:tasks",
            "board:decisions",
            "board:documents",
            "events:console",
            "jobs",
            "people:read",
            "people:read:all",
            "outbound:api.example.test",
          ],
          board: {
            create: {
              key: BOARD,
              name: "Leave",
              description: "Leave and its approval.",
              glyph: "leave",
              color: "green",
            },
          },
          projects: [BOARD, "leave-elsewhere"],
        })
      ).board?.key,
    ).toBe(BOARD);
    const sealed = await send(admin, "PUT", pluginPath("leave", "secrets", "apiToken"), {
      value: "t0k3n",
    });
    expect(sealed.status).toBe(204);
    // The board project is private: bob is listed in it, so that he requests there.
    await listIn(admin, BOARD, bobId);
    await enable(admin, "audit", {
      consent: [
        "board:read",
        "board:tasks",
        "events:console",
        "events:plugins",
        "plugins:leave",
        "people:act",
      ],
      board: { project: BOARD },
      projects: [BOARD],
    });
    // Audit holds Leave's approver role as a plugin (ADR-0072), to read every request as itself.
    expect(await grantTo(admin, "leave", { role: "approver", plugin: "audit" })).toMatchObject({
      role: "approver",
      plugin: "audit",
      person: null,
      everyone: false,
    });
  }, 120_000);

  afterAll(async () => {
    await dispatcher?.close();
    await scheduler?.close();
    await previews?.close();
  });

  /** What `beforeAll` made; asked for before it did, a mistake of the test's. */
  const made = <T>(one: T | undefined): T => {
    if (one === undefined) {
      throw new Error("the board is made before the first test: ask it in one, or in a beforeAll");
    }
    return one;
  };
  return {
    h,
    who: () => made(people),
    dispatcher: { dispatch: async () => void (await made(dispatcher).dispatch()) },
    scheduler: { tick: async () => void (await made(scheduler).tick()) },
    sent,
    answers,
    bodies,
    pictured,
    time,
  };
}
