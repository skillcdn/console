import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import {
  pluginPath,
  projectPath,
  REST_ROUTES,
  restErrorSchema,
  restMeSchema,
  restPluginDetailSchema,
  restPluginGrantSchema,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPgBlobStore } from "../adapters/pg-blob-store.js";
import { createSecrets } from "../auth/secrets.js";
import { ensureWorkspace } from "../db/queries/workspaces.js";
import { createTestDatabase, DEV_DATABASE_URL, type TestDatabase } from "../db/testing.js";
import { discoverPlugins } from "../plugins/discovery.js";
import { PluginHost } from "../plugins/host.js";
import { allowedReadRoots } from "../plugins/paths.js";
import { RecordStore } from "../plugins/records.js";
import { Plugins } from "../plugins/registry.js";
import { createFixtureProvider } from "../testing/fixture-provider.js";
import { createHarness, type Harness, SIGN_IN_URL } from "../testing/harness.js";
import {
  HOST_ENTRY,
  hostEnvironment,
  LEAVE_PLUGIN_DIR,
  writePluginsDir,
} from "../testing/plugins.js";

// Whom a person argument of a plugin's command names where the console keeps its people apart
// (ADR-0035, ADR-0185): one the caller may see, and anyone of the workspace only where the
// argument says so, the plugin holds the whole directory and the caller holds a role the command
// names by more than every member does. Against a real database and a real host, with the
// `leave` fixture, which holds `people:read:all`: `enroll` is its approvers' and its employees',
// which every member is, and `whois` names no roles. Board task #812 is what the first test
// reproduced: a holder of the role, no administrator, could name nobody outside their projects.

let testDatabase: TestDatabase;
let root: string;
let plugins: Plugins;
let h: Harness;
const cookies = new Map<string, string>();
const ids = new Map<string, string>();

const json = (body: unknown, cookie: string, method = "POST"): RequestInit => ({
  method,
  headers: { cookie, origin: SIGN_IN_URL, "content-type": "application/json" },
  body: JSON.stringify(body),
});
const cookieOf = (login: string): string => cookies.get(login) ?? "";
const idOf = (login: string): string => ids.get(login) ?? "";
const invoke = (login: string, argv: readonly string[]): Promise<Response> =>
  h.request(pluginPath("leave", "invoke"), json({ argv }, cookieOf(login)));
/** What a command answered with: whom it named, or the words of its refusal. */
const named = async (login: string, argv: readonly string[]): Promise<string> => {
  const response = await invoke(login, argv);
  if (response.status === 200) {
    return `named ${(restPluginInvocationSchema.parse(await response.json()).data as { who: { login: string } }).who.login}`;
  }
  const refusal = restErrorSchema.parse(await response.json()).error;
  return `${response.status} ${refusal.code}: ${refusal.message}`;
};
/** The refusal of a login in the caller's view: one sentence, whatever is behind it. */
const unseen = (login: string): string =>
  `400 plugin.invalid_args: who: no person ${login} you may see`;
const granting = async (body: Record<string, unknown>): Promise<string> => {
  const response = await h.request(pluginPath("leave", "grants"), json(body, cookieOf("alice")));
  expect(response.status, await response.clone().text()).toBe(201);
  return restPluginGrantSchema.parse(await response.json()).id;
};
const revoking = async (id: string): Promise<void> => {
  const response = await h.request(pluginPath("leave", "grants", id), {
    method: "DELETE",
    headers: { cookie: cookieOf("alice"), origin: SIGN_IN_URL },
  });
  expect(response.status, await response.clone().text()).toBeLessThan(300);
};

beforeAll(async () => {
  testDatabase = await createTestDatabase(process.env.TEST_DATABASE_URL ?? DEV_DATABASE_URL);
  root = await writePluginsDir(await mkdtemp(join(tmpdir(), "console-plugin-person-")), [
    { name: "console-plugin-leave", dir: LEAVE_PLUGIN_DIR },
  ]);
  const logger = pino({ level: "warn" }, { write: () => {} });
  const holder: { current: Plugins | undefined } = { current: undefined };
  const host = new PluginHost({
    entry: HOST_ENTRY,
    allowRead: await allowedReadRoots(root),
    env: hostEnvironment(process.env),
    logger,
    onContext: (call) =>
      holder.current === undefined
        ? Promise.reject(new Error("not started"))
        : holder.current.contextHandler(call),
  });
  const provider = createFixtureProvider("gh");
  const people = ["alice", "bob", "carol", "dana", "eli"];
  h = createHarness(testDatabase, { providers: [provider], admins: ["alice"], listed: people });
  for (const login of people) {
    const cookie = await h.signIn(login);
    cookies.set(login, cookie);
    const me = restMeSchema.parse(
      await (await h.request(REST_ROUTES.me, { headers: { cookie } })).json(),
    );
    ids.set(login, me.person?.id ?? "");
  }
  const workspace = await ensureWorkspace(testDatabase.database, { name: "Acme", now: new Date() });
  const clock = { now: () => new Date() };
  plugins = new Plugins({
    database: testDatabase.database,
    workspace: async () => workspace,
    host,
    discovery: await discoverPlugins(root),
    memoryMb: 64,
    secrets: createSecrets("a secret for tests, long enough to be one"),
    records: new RecordStore({
      database: testDatabase.database,
      blobs: createPgBlobStore(testDatabase.database),
      clock,
      fileBytesAtMost: undefined,
    }),
    clock,
    logger,
    timeouts: { command: 10_000, query: 5_000, lifecycle: 5_000 },
  });
  holder.current = plugins;
  await host.start();
  await plugins.start();
  h = createHarness(testDatabase, {
    providers: [provider],
    admins: ["alice"],
    listed: people,
    plugins,
  });
  const enabled = await h.request(
    pluginPath("leave", "enable"),
    json(
      {
        consent: [
          "board:read",
          "board:tasks",
          "board:decisions",
          "board:documents",
          "events:console",
          "jobs",
          "people:read",
          "people:read:all",
        ],
        board: {
          create: { key: "leave-board", name: "Leave", description: "Leave and its approval." },
        },
        projects: ["leave-board"],
      },
      cookieOf("alice"),
    ),
  );
  expect(enabled.status, await enabled.clone().text()).toBe(200);
  expect(restPluginDetailSchema.parse(await enabled.json()).board?.key).toBe("leave-board");
  // Two private projects: bob, carol and eli work in one, dana in the other, alone. Nobody but
  // an administrator sees dana, then, once the people are kept apart.
  for (const [key, members] of [
    ["alpha", ["bob", "carol", "eli"]],
    ["beta", ["dana"]],
  ] as const) {
    await h.project(cookieOf("alice"), { key, name: key, visibility: "private" });
    for (const login of members) {
      const listed = await h.request(
        projectPath(key, "members"),
        json({ personId: idOf(login), role: "member" }, cookieOf("alice")),
      );
      expect(listed.status, await listed.clone().text()).toBe(201);
    }
  }
  const narrowed = await h.request(
    REST_ROUTES.workspace,
    json({ peopleVisibility: "shared_projects" }, cookieOf("alice"), "PATCH"),
  );
  expect(narrowed.status).toBe(200);
  // Bob is an approver, by a grant to him by name, and no administrator.
  await granting({ role: "approver", person: idOf("bob") });
}, 120_000);

afterAll(async () => {
  await plugins?.stop();
  await h?.close();
  await testDatabase?.drop();
  if (root !== undefined) {
    await rm(root, { recursive: true, force: true });
  }
});

describe("a person a plugin's command names, where the people are kept apart (ADR-0185)", () => {
  it("lets a holder of the command's role name anyone of the workspace, who is no administrator (board #812)", async () => {
    expect(await named("bob", ["enroll", "dana"])).toBe("named dana");
    // Whom they see they name as before, and themselves.
    expect(await named("bob", ["enroll", "carol"])).toBe("named carol");
    expect(await named("bob", ["enroll", "me"])).toBe("named bob");
    // A login nobody has is said as that: whoever may name anyone learns nothing new by it.
    expect(await named("bob", ["enroll", "nobody-there"])).toBe(
      "400 plugin.invalid_args: who: no person nobody-there in the workspace",
    );
  });

  it("keeps a member without the role to whom they may see, on the same command", async () => {
    // Carol runs it as an employee, which every member is: the option changes nothing for her.
    expect(await named("carol", ["enroll", "bob"])).toBe("named bob");
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
  });

  it("refuses a login nobody has and one outside the view in the same words", async () => {
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
    expect(await named("carol", ["enroll", "nobody-there"])).toBe(unseen("nobody-there"));
  });

  it("keeps a command every member may run to the caller's view, whoever runs it and whatever the option says", async () => {
    // `whois` names no roles: an approver names nobody there that they do not see.
    expect(await named("bob", ["whois", "carol"])).toBe("named carol");
    expect(await named("bob", ["whois", "dana"])).toBe(unseen("dana"));
    expect(await named("bob", ["whois", "nobody-there"])).toBe(unseen("nobody-there"));
    expect(await named("carol", ["whois", "dana"])).toBe(unseen("dana"));
  });

  it("names anyone for an administrator, who sees everyone as it is", async () => {
    expect(await named("alice", ["enroll", "dana"])).toBe("named dana");
    expect(await named("alice", ["whois", "dana"])).toBe("named dana");
  });

  it("counts a role granted to a team or to the members of a private project, as one granted by name", async () => {
    expect(await named("eli", ["enroll", "dana"])).toBe(unseen("dana"));
    const team = await h.request(
      REST_ROUTES.teams,
      json({ key: "approvers", name: "Approvers" }, cookieOf("alice")),
    );
    expect(team.status, await team.clone().text()).toBe(201);
    const joined = await h.request(
      `${REST_ROUTES.teams}/approvers/members`,
      json({ personId: idOf("eli") }, cookieOf("alice")),
    );
    expect(joined.status, await joined.clone().text()).toBeLessThan(300);
    const toTeam = await granting({ role: "approver", team: "approvers" });
    expect(await named("eli", ["enroll", "dana"])).toBe("named dana");
    await revoking(toTeam);
    expect(await named("eli", ["enroll", "dana"])).toBe(unseen("dana"));
    // The members of a private project are those it lists: carol and eli, with bob.
    const toProject = await granting({ role: "approver", project: "alpha" });
    expect(await named("carol", ["enroll", "dana"])).toBe("named dana");
    await revoking(toProject);
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
  });

  it("counts no role every member holds: one granted to everyone opens nothing", async () => {
    // A grant to a project open to the workspace is every member's too; with such a project
    // everyone shares one and sees everyone, so only the policy's own test can tell it apart
    // (auth/policy.test.ts, `listedInPrivateProject`).
    const toEveryone = await granting({ role: "approver", everyone: true });
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
    expect(await named("carol", ["enroll", "nobody-there"])).toBe(unseen("nobody-there"));
    // Bob holds it by name as well, and names anyone still.
    expect(await named("bob", ["enroll", "dana"])).toBe("named dana");
    await revoking(toEveryone);
  });

  it("counts a role held by the reporting line: whoever manages someone names anyone on a command of the managers'", async () => {
    // Nobody reports to carol: the managers' command is not hers to run.
    expect(await named("carol", ["cover", "bob"])).toBe(
      "403 plugin.forbidden: the command cover needs a role you do not hold in the plugin",
    );
    const reports = await h.request(
      `${REST_ROUTES.people}/${idOf("eli")}`,
      json({ managerId: idOf("carol") }, cookieOf("alice"), "PATCH"),
    );
    expect(reports.status).toBe(200);
    expect(await named("carol", ["cover", "dana"])).toBe("named dana");
    // And managing someone opens nothing on a command that names another role.
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
  });
});
