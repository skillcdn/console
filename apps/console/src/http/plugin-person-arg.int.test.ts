import process from "node:process";
import {
  pluginPath,
  REST_ROUTES,
  restErrorSchema,
  restPluginInvocationSchema,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import { apiOf } from "../testing/api.js";
import { pluginApiOf, pluginsOn } from "../testing/plugin-console.js";
import { LEAVE_PLUGIN_DIR } from "../testing/plugins.js";

// Whom a person argument of a plugin's command names where the console keeps its people apart
// (ADR-0035, ADR-0185): one the caller may see, and anyone of the workspace only where the
// argument says so, the plugin holds the whole directory and the caller holds a role the command
// names by more than every member does. Against a real database and a real host, with the
// `leave` fixture, which holds `people:read:all`: `enroll` is its approvers' and its employees',
// which every member is, and `whois` names no roles. Board task #812 is what the first test
// reproduced: a holder of the role, no administrator, could name nobody outside their projects.

const PEOPLE = ["alice", "bob", "carol", "dana", "eli"];
const h = pluginsOn(process.env, { leave: LEAVE_PLUGIN_DIR }, { harness: { listed: PEOPLE } });
const api = apiOf(h);
const { send } = api;
const { enable, grantTo, invoke, listIn } = pluginApiOf(h);
const cookies = new Map<string, string>();
const ids = new Map<string, string>();

const cookieOf = (login: string): string => cookies.get(login) ?? "";
const idOf = (login: string): string => ids.get(login) ?? "";
/** What a command answered with: whom it named, or the words of its refusal. */
const named = async (login: string, argv: readonly string[]): Promise<string> => {
  const response = await invoke(cookieOf(login), "leave", argv);
  if (response.status === 200) {
    return `named ${(restPluginInvocationSchema.parse(await response.json()).data as { who: { login: string } }).who.login}`;
  }
  const refusal = restErrorSchema.parse(await response.json()).error;
  return `${response.status} ${refusal.code}: ${refusal.message}`;
};
/** The refusal of a login in the caller's view: one sentence, whatever is behind it. */
const unseen = (login: string): string =>
  `400 plugin.invalid_args: who: no person ${login} you may see`;
const granting = async (to: unknown): Promise<string> =>
  (await grantTo(cookieOf("alice"), "leave", to)).id;
const revoking = async (id: string): Promise<void> => {
  const response = await send(cookieOf("alice"), "DELETE", pluginPath("leave", "grants", id));
  expect(response.status, await response.clone().text()).toBeLessThan(300);
};

beforeAll(async () => {
  for (const login of PEOPLE) {
    const cookie = await h.signIn(login);
    cookies.set(login, cookie);
    ids.set(login, await api.idOf(cookie));
  }
  expect(
    (
      await enable(cookieOf("alice"), "leave", {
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
      })
    ).board?.key,
  ).toBe("leave-board");
  // Two private projects: bob, carol and eli work in one, dana in the other, alone. Nobody but
  // an administrator sees dana, then, once the people are kept apart.
  for (const [key, members] of [
    ["alpha", ["bob", "carol", "eli"]],
    ["beta", ["dana"]],
  ] as const) {
    await h.project(cookieOf("alice"), { key, name: key, visibility: "private" });
    for (const login of members) {
      await listIn(cookieOf("alice"), key, idOf(login));
    }
  }
  const narrowed = await send(cookieOf("alice"), "PATCH", REST_ROUTES.workspace, {
    peopleVisibility: "shared_projects",
  });
  expect(narrowed.status).toBe(200);
  // Bob is an approver, by a grant to him by name, and no administrator.
  await granting({ role: "approver", person: idOf("bob") });
}, 120_000);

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
    const team = await send(cookieOf("alice"), "POST", REST_ROUTES.teams, {
      key: "approvers",
      name: "Approvers",
    });
    expect(team.status, await team.clone().text()).toBe(201);
    const joined = await send(cookieOf("alice"), "POST", `${REST_ROUTES.teams}/approvers/members`, {
      personId: idOf("eli"),
    });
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
    const reports = await send(cookieOf("alice"), "PATCH", `${REST_ROUTES.people}/${idOf("eli")}`, {
      managerId: idOf("carol"),
    });
    expect(reports.status).toBe(200);
    expect(await named("carol", ["cover", "dana"])).toBe("named dana");
    // And managing someone opens nothing on a command that names another role.
    expect(await named("carol", ["enroll", "dana"])).toBe(unseen("dana"));
  });
});
