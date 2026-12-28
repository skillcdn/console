import { setTimeout as sleep } from "node:timers/promises";
import {
  agentPath,
  projectPath,
  REST_ROUTES,
  restAgentSecretValueSchema,
  restRunSchema,
  restTasksSchema,
} from "@skillcdn/console/api";
import { Client } from "pg";
import type { WorkspacesConfig } from "../config/config.js";
import { createDatabase } from "../db/client.js";
import type { BlobStore } from "../ports/blob-store.js";
import { apiOf, bearer, formOf, workIn } from "./api.js";
import { createFixtureProvider } from "./fixture-provider.js";
import { createHarness, type Harness, type HarnessOptions } from "./harness.js";
import { serveWorkspaces } from "./workspaces-api.js";

// Test support: a console with work in it, and what must still hold of it once its database runs
// somewhere else, under another role, another secret or in a deployment of several workspaces
// (ADR-0370). What it is written through is the API, as people and agents write it. Not compiled.

/** The database a console is written into, with the secret its values are sealed under. */
export interface Written {
  readonly connectionString: string;
  readonly secret: string;
  readonly blobs?: BlobStore | undefined;
  /** Who is let in beside the listed: a domain, an organization. */
  readonly admission?: Pick<HarnessOptions, "domains" | "organization"> | undefined;
}

/** What whoever worked on a console holds of it, and what it keeps for them. */
export interface Work {
  /** Alice's session, as the Cookie header her browser sends; she administers. */
  readonly session: string;
  /** A token she made for an agent of hers. */
  readonly token: string;
  /** What Mira's command holds, signed in as the agent account itself. */
  readonly command: string;
  /** What Mira keeps in her secret store. */
  readonly secret: { readonly name: string; readonly value: string };
  /** A file a run handed in, by the address it is read at. */
  readonly file: { readonly path: string; readonly content: string };
}

/** Whoever answers for a console: a harness, a unit, a deployment asked at a workspace's host. */
export type Asked = (path: string, headers: Readonly<Record<string, string>>) => Promise<Response>;

const PROJECT = projectPath("ops");

/** Runs `use` over a harness on the database, and closes both. */
export async function onHarness<T>(at: Written, use: (h: Harness) => Promise<T>): Promise<T> {
  const database = createDatabase({
    connectionString: at.connectionString,
    maxConnections: 4,
    // As long as a server that every other file is loading may take to let it in.
    connectTimeoutMs: 30_000,
  });
  const h = createHarness(
    { database, connectionString: at.connectionString, drop: () => Promise.resolve() },
    {
      providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
      admins: ["alice"],
      listed: ["alice"],
      secret: at.secret,
      blobs: at.blobs,
      ...at.admission,
    },
  );
  try {
    return await use(h);
  } finally {
    await h.close();
    await database.close();
  }
}

/** Puts a person's work, an agent account's and a file on a console's database. */
export function workOn(at: Written): Promise<Work> {
  return onHarness(at, async (h) => {
    const { send, sendAs, commandOf, tokenOf, makeAgent } = apiOf(h);
    const session = await h.signIn("alice");
    const token = await tokenOf(session, "an agent");
    await h.project(session, { key: "ops", name: "Operations", visibility: "workspace" });
    const task = await workIn(h, PROJECT).createTask(session, {
      title: "Move the board",
      state: "ready",
    });
    const run = await sendAs(restRunSchema, bearer(token), "POST", `${PROJECT}/runs`, {
      taskId: task.id,
    });
    const content = "# What was handed in\n";
    const handed = restRunSchema.parse(
      await (
        await send(
          bearer(token),
          "POST",
          `${PROJECT}/runs/${run.id}/files`,
          formOf({}, [{ name: "first-report.md", type: "text/markdown", bytes: content }]),
        )
      ).json(),
    );
    await makeAgent(session, { login: "carol", handle: "mira", name: "Mira" });
    const command = await commandOf(await h.signIn("carol"));
    const secret = { name: "git-token", value: "not-a-real-token-moved" };
    await sendAs(
      { parse: (data) => data },
      bearer(command),
      "PUT",
      agentPath("me", "secrets", secret.name),
      { value: secret.value },
    );
    return {
      session,
      token,
      command,
      secret,
      file: { path: `${PROJECT}/files/${handed.artifacts[0]?.id ?? ""}`, content },
    };
  });
}

/** What is read of a console with what was held of it before: the same words wherever it runs. */
export async function readWork(asked: Asked, work: Work): Promise<Record<string, unknown>> {
  const read = async (path: string, headers: Readonly<Record<string, string>>) => {
    const answered = await asked(path, headers);
    const text = await answered.text();
    return answered.status === 200 ? text : `${answered.status} ${text}`;
  };
  const whoever = async (headers: Readonly<Record<string, string>>): Promise<unknown> => {
    const text = await read(REST_ROUTES.me, headers);
    try {
      return (JSON.parse(text) as { person: { login: string; role: string } | null }).person;
    } catch {
      return text;
    }
  };
  const pick = (person: unknown): unknown =>
    person !== null && typeof person === "object" && "login" in person && "role" in person
      ? [person.login, person.role]
      : person;
  const secret = await read(agentPath("me", "secrets", work.secret.name), bearer(work.command));
  const tasks = await read(`${PROJECT}/tasks`, bearer(work.token));
  return {
    session: pick(await whoever({ cookie: work.session })),
    token: pick(await whoever(bearer(work.token))),
    command: pick(await whoever(bearer(work.command))),
    secret: secret.startsWith("{")
      ? restAgentSecretValueSchema.parse(JSON.parse(secret)).value
      : secret,
    file: await read(work.file.path, bearer(work.token)),
    tasks: tasks.startsWith("{")
      ? restTasksSchema.parse(JSON.parse(tasks)).items.map((task) => task.title)
      : tasks,
  };
}

/** How long a workspace may take to answer at all: a loaded machine is slow to give a connection. */
const ANSWERS_WITHIN_MS = 30_000;

/** The same, read of a workspace that a process serves, asked over a socket at its host. */
export async function readAtHost(
  config: WorkspacesConfig,
  host: string,
  work: Work,
): Promise<Record<string, unknown>> {
  const serving = await serveWorkspaces(config);
  try {
    return await readWork(async (path, headers) => {
      // What could not be served is asked again; what was refused is the answer.
      for (const since = Date.now(); ; await sleep(250)) {
        const { status, text } = await serving.ask(host, path, { headers });
        if (status < 500 || Date.now() - since > ANSWERS_WITHIN_MS) {
          return new Response(text, { status });
        }
      }
    }, work);
  } finally {
    await serving.stop();
  }
}

/** What {@link readWork} answers of a console that kept all of it. */
export const allOf = (work: Work): Record<string, unknown> => ({
  session: ["Alice", "admin"],
  token: ["Alice", "admin"],
  command: ["carol", "member"],
  secret: work.secret.value,
  file: work.file.content,
  tasks: ["Move the board"],
});

/** How many rows each table of a database holds, the console's own and those of its migrations. */
export async function rowsOf(connectionString: string): Promise<Record<string, number>> {
  const session = new Client({ connectionString });
  await session.connect();
  try {
    const { rows: tables } = await session.query<{ table: string }>(
      "select format('%I.%I', schemaname, tablename) as table from pg_tables where schemaname not in ('pg_catalog', 'information_schema') order by 1",
    );
    const counts: Record<string, number> = {};
    for (const { table } of tables) {
      const { rows } = await session.query<{ rows: number }>(
        `select count(*)::int as rows from ${table}`,
      );
      counts[table] = rows[0]?.rows ?? 0;
    }
    return counts;
  } finally {
    await session.end();
  }
}
