import { describe, expect, it } from "vitest";
import { EXIT, runCli } from "./cli.js";
import { BOB, CATEGORY, ME, PERSON, PROJECT, WHEN } from "./testing/board.js";
import {
  fakeConsole,
  harness,
  IN,
  memoryDirectory,
  memoryStore,
  ORIGIN,
  SIGNED_IN,
} from "./testing/cli.js";

// What an administrator sets up: projects, people, teams, tokens and the workspace.

describe("configuring, as the person", () => {
  const OPS = {
    ...PROJECT,
    id: "0199c4d8-0000-7000-8000-000000000051",
    key: "ops",
    name: "Operations",
    description: "Runs the place.",
    color: "teal",
    symbol: "OP",
    role: "owner",
    openDecisions: 0,
  };
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it("writes a person's work email, or none, and prints it where the console answers one (ADR-0069)", async () => {
    const mailed = { ...BOB, email: "bob@example.test" };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`PATCH /api/v1/people/${BOB.id}`]: [{ body: mailed }, { body: { ...BOB, email: null } }],
    });
    const written = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "email", "bob", "Bob@Example.test"], written.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      email: "Bob@Example.test",
    });
    expect(written.out()).toBe("bob  Bob Example  <bob@example.test>  (member)\n");
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "email", "bob", "none"], cleared.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ email: null });
    expect(cleared.out()).toBe("bob  Bob Example  (member)\n");
    const missing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "email", "bob"], missing.io)).toBe(EXIT.usage);
  });

  it("writes what a member does, or none, and prints it beside their name (ADR-0084)", async () => {
    const titled = { ...BOB, title: "Release engineer" };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`PATCH /api/v1/people/${BOB.id}`]: [{ body: titled }, { body: { ...BOB, title: null } }],
    });
    const written = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "title", "bob", "Release engineer"], written.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      title: "Release engineer",
    });
    expect(written.out()).toBe("bob  Bob Example, Release engineer  (member)\n");
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "title", "bob", "none"], cleared.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ title: null });
    expect(cleared.out()).toBe("bob  Bob Example  (member)\n");
    const missing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "title", "bob"], missing.io)).toBe(EXIT.usage);
  });

  it("lists the people and says what one is", async () => {
    const dana = {
      id: "0199c4d8-0000-7000-8000-000000000077",
      host: "gh",
      login: "dana",
      createdAt: WHEN,
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people": {
        body: {
          items: [
            PERSON,
            BOB,
            {
              ...BOB,
              id: "0199c4d8-0000-7000-8000-000000000078",
              login: "erin",
              name: null,
              status: "deactivated",
              deactivatedAt: WHEN,
            },
          ],
          listed: [dana],
          organization: null,
        },
      },
      "GET /api/v1/people?login=Bob": { body: { items: [BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=carol": { body: { items: [], listed: [], organization: null } },
      "GET /api/v1/people?login=%40carol": { body: { items: [], listed: [], organization: null } },
      [`PATCH /api/v1/people/${BOB.id}`]: { body: { ...BOB, role: "admin" } },
    });
    const list = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["people"], list.io)).toBe(EXIT.ok);
    expect(list.out()).toBe(
      "alice  (member)\nbob  Bob Example  (member)\nerin  (member, deactivated)\ndana  (let in at GitHub, not signed in yet)\n",
    );
    const role = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "role", "Bob", "admin"], role.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `PATCH /api/v1/people/${BOB.id}`)?.body).toEqual({
      role: "admin",
    });
    expect(role.out()).toBe("bob  Bob Example  (admin)\n");
    const wrong = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "role", "bob", "boss"], wrong.io)).toBe(EXIT.usage);
    expect(wrong.err()).toContain("Not a role in the workspace");
    const nobody = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "role", "carol", "admin"], nobody.io)).toBe(EXIT.usage);
    expect(nobody.err()).toContain("console people");
    expect(await runCli(["person"], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.usage);
  });

  it("lets a login in, takes a listing away, and takes a person out and back in", async () => {
    const dana = {
      id: "0199c4d8-0000-7000-8000-000000000077",
      host: "google",
      login: "dana@acme.test",
      createdAt: WHEN,
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people": { body: { items: [PERSON, BOB], listed: [dana], organization: null } },
      "GET /api/v1/people?login=Bob": { body: { items: [BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      "POST /api/v1/listings": { status: 201, body: dana },
      [`DELETE /api/v1/listings/${dana.id}`]: { status: 204 },
      [`PATCH /api/v1/people/${BOB.id}`]: {
        body: { ...BOB, status: "deactivated", deactivatedAt: WHEN },
      },
    });
    const add = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "add", "dana@acme.test"], add.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "POST /api/v1/listings")?.body).toEqual({
      host: "google",
      login: "dana@acme.test",
    });
    expect(add.out()).toBe("dana@acme.test  (let in at Google, not signed in yet)\n");
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "add", "dana", "--host", "gh"], named.io)).toBe(EXIT.ok);
    expect(calls.filter((call) => call.key === "POST /api/v1/listings").at(-1)?.body).toEqual({
      host: "gh",
      login: "dana",
    });
    const wrongHost = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "add", "dana", "--host", "gitlab"], wrongHost.io)).toBe(
      EXIT.usage,
    );
    const remove = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "remove", "Dana@acme.test"], remove.io)).toBe(EXIT.ok);
    expect(calls.some((call) => call.key === `DELETE /api/v1/listings/${dana.id}`)).toBe(true);
    expect(remove.out()).toBe("dana@acme.test is no longer let in.\n");
    const nobody = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "remove", "bob"], nobody.io)).toBe(EXIT.usage);
    expect(nobody.err()).toContain("person deactivate");
    const out = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "deactivate", "Bob"], out.io)).toBe(EXIT.ok);
    expect(
      calls.filter((call) => call.key === `PATCH /api/v1/people/${BOB.id}`).at(-1)?.body,
    ).toEqual({ status: "deactivated" });
    expect(out.out()).toBe("bob  Bob Example  (member, deactivated)\n");
    const back = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "reactivate", "bob"], back.io)).toBe(EXIT.ok);
    expect(
      calls.filter((call) => call.key === `PATCH /api/v1/people/${BOB.id}`).at(-1)?.body,
    ).toEqual({ status: "active" });
    expect(await runCli(["person", "forget", "bob"], harness({ fetch, env: SIGNED_IN }).io)).toBe(
      EXIT.usage,
    );
  });

  it("makes a project, reads it, changes it, and gives it an image or takes it away", async () => {
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/projects": { status: 201, body: OPS },
      "GET /api/v1/projects/ops": { body: OPS },
      "PATCH /api/v1/projects/ops": { body: { ...OPS, name: "Ops", symbol: null } },
      "POST /api/v1/projects/ops/icon": {
        body: { ...OPS, icon: { sha256: "a".repeat(64), contentType: "image/png" } },
      },
      "DELETE /api/v1/projects/ops/icon": { body: OPS },
    });
    const made = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "project",
          "new",
          "ops",
          "Operations",
          "--description",
          "Runs the place.",
          "--visibility",
          "private",
          "--skills",
          "none",
          "--color",
          "teal",
          "--symbol",
          "OP",
        ],
        made.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "POST /api/v1/projects")?.body).toEqual({
      key: "ops",
      name: "Operations",
      description: "Runs the place.",
      visibility: "private",
      skillsAddress: null,
      color: "teal",
      symbol: "OP",
    });
    expect(made.out()).toContain("Project made: Operations (ops)");
    expect(made.out()).toContain("console use ops");
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "ops"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain("project ops: Operations");
    expect(one.out()).toContain("visibility: private  role: owner  skills: the organization's");
    expect(one.out()).toContain("color: teal  symbol: OP  glyph: none  image: none");
    expect(one.out()).toContain("Runs the place.");
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["project", "edit", "ops", "--name", "Ops", "--symbol", "none"], changed.io),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "PATCH /api/v1/projects/ops")?.body).toEqual({
      name: "Ops",
      symbol: null,
    });
    // The fields sent, by the words of their flags, and the project's head as it stands now,
    // never its description (ADR-0218).
    expect(changed.out()).toMatch(/^Changed on project ops: name, symbol\.\nproject ops: Ops\n/);
    expect(changed.out()).toContain("symbol: none");
    expect(changed.out()).not.toContain("Runs the place.");
    const pictured = harness({
      fetch,
      env: SIGNED_IN,
      readBytes: async (path) =>
        path === "mark.png" ? PNG : Promise.reject(new Error("no such file")),
    });
    expect(await runCli(["project", "icon", "ops", "mark.png"], pictured.io)).toBe(EXIT.ok);
    expect(
      calls.find((call) => call.key === "POST /api/v1/projects/ops/icon")?.init?.body,
    ).toBeInstanceOf(FormData);
    expect(pictured.out()).toContain("image: image/png");
    expect(pictured.out()).not.toContain("Runs the place.");
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "icon", "ops", "--remove"], bare.io)).toBe(EXIT.ok);
    expect(bare.out()).toContain("image: none");
    for (const args of [
      ["project", "new", "ops"],
      ["project", "edit", "ops"],
      ["project", "icon", "ops"],
      ["project", "icon", "ops", "mark.png", "--remove"],
      ["project", "new", "ops", "Operations", "--color", "crimson"],
      ["project", "new", "ops", "Operations", "--visibility", "secret"],
    ]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, wrong.io), args.join(" ")).toBe(EXIT.usage);
    }
  });

  it("gives a project's mark an icon of the pack by its name, and answers a name that is none with the pack's", async () => {
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/projects": { status: 201, body: { ...OPS, glyph: "flag" } },
      "PATCH /api/v1/projects/ops": { body: { ...OPS, glyph: null } },
    });
    const made = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "new", "ops", "Operations", "--glyph", "flag"], made.io)).toBe(
      EXIT.ok,
    );
    expect(calls.find((call) => call.key === "POST /api/v1/projects")?.body).toEqual({
      key: "ops",
      name: "Operations",
      glyph: "flag",
    });
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "edit", "ops", "--glyph", "none"], cleared.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "PATCH /api/v1/projects/ops")?.body).toEqual({
      glyph: null,
    });
    expect(cleared.out()).toContain("symbol: OP  glyph: none  image: none");
    // A name that is none of the pack's sends nothing, and says what the pack holds.
    const sent = calls.length;
    for (const name of ["no-such-icon", "Flag", "constructor", ""]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["project", "edit", "ops", "--glyph", name], wrong.io), name).toBe(
        EXIT.usage,
      );
      expect(wrong.err()).toContain("The pack's icons: ");
      expect(wrong.err()).toContain("calendar");
    }
    expect(calls).toHaveLength(sent);
  });

  it("archives a project and restores it by its key, lists the archived, and says of one that it is read and not written in (ADR-0193)", async () => {
    const ARCHIVED = { ...OPS, archivedAt: WHEN };
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/projects/ops/archive": { body: ARCHIVED },
      "POST /api/v1/projects/ops/restore": { body: { ...OPS, archivedAt: null } },
      "GET /api/v1/projects/ops": { body: ARCHIVED },
      "GET /api/v1/projects?archived=true": { body: { items: [ARCHIVED] } },
      "GET /api/v1/me": { body: ME },
      "POST /api/v1/projects/ops/tasks": {
        status: 409,
        body: { error: { code: "project.archived", message: "The project is archived." } },
      },
    });
    const put = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "archive", "ops"], put.io)).toBe(EXIT.ok);
    expect(calls.at(-1)).toMatchObject({ key: "POST /api/v1/projects/ops/archive" });
    expect(calls.at(-1)?.body).toBeUndefined();
    expect(put.out()).toBe(
      "Archived: Operations (ops). It is out of the listings and nothing is written in it; its record is read as before, by its key. To bring it back: console project restore ops\n",
    );
    const back = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "restore", "ops"], back.io)).toBe(EXIT.ok);
    expect(calls.at(-1)).toMatchObject({ key: "POST /api/v1/projects/ops/restore" });
    expect(back.out()).toBe(
      "Restored: Operations (ops). It is in the listings and worked in again, as it was left.\n",
    );
    // One archived says so wherever it is read, with the line that brings it back.
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["project", "ops"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain("\narchived: ");
    expect(one.out()).toContain(
      "nothing is written in it until an administrator restores it: console project restore ops",
    );
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["projects", "--archived"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toMatch(/^ops {2}Operations {2}\(owner; archived [^)]+\)\n$/);
    const here = { ...SIGNED_IN, CONSOLE_PROJECT: "ops" };
    const who = harness({ fetch, env: here });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(who.out()).toContain(
      "project ops (Operations), named by CONSOLE_PROJECT, which is archived: it is read, and nothing is written in it until an administrator restores it (console project restore ops)",
    );
    const asJson = harness({ fetch, env: here });
    expect(await runCli(["whoami", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toMatchObject({ project: "ops", projectArchived: true });
    const used = harness({ fetch, env: SIGNED_IN, directory: memoryDirectory().store });
    expect(await runCli(["use", "ops"], used.io)).toBe(EXIT.ok);
    expect(
      used
        .out()
        .startsWith(
          "The project is archived: it is read from here, and nothing is written in it until an administrator restores it: console project restore ops\n",
        ),
    ).toBe(true);
    // A write there is refused, and the answer says what brings the project back.
    const refused = harness({ fetch, env: here });
    expect(await runCli(["task", "new", "A task"], refused.io)).not.toBe(EXIT.ok);
    expect(refused.err()).toContain("project.archived: The project is archived.");
    // With the project's own key, read off the address that was refused: the line is one to run.
    expect(refused.err()).toContain(
      "An administrator brings it back first: console project restore ops\n",
    );
    expect(refused.err()).not.toContain("<key>");
    // Refused at an address that names no project, the line lists the archived by their keys.
    const elsewhere = fakeConsole({
      "POST /api/v1/pack-notes": {
        status: 409,
        body: { error: { code: "project.archived", message: "The project is archived." } },
      },
    });
    const noted = harness({ fetch: elsewhere.fetch, env: SIGNED_IN });
    expect(await runCli(["skill", "note", "--none", "A job no skill fit."], noted.io)).not.toBe(
      EXIT.ok,
    );
    expect(noted.err()).toContain(
      "An administrator brings it back first, by its key, which this lists: console projects --archived\n",
    );
    for (const args of [
      ["project", "archive"],
      ["project", "restore"],
      ["project", "archive", "ops", "web"],
    ]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, wrong.io), args.join(" ")).toBe(EXIT.usage);
      expect(wrong.err(), args.join(" ")).toContain(`console project ${args[1]} <key>`);
    }
  });

  it("shows the workspace's settings, and changes who sees whom for an administrator", async () => {
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": {
        body: { ...ME, workspace: { ...ME.workspace, peopleVisibility: "everyone" } },
      },
      "PATCH /api/v1/workspace": {
        body: { ...ME.workspace, peopleVisibility: "shared_projects" },
      },
    });
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace"], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain("workspace Acme");
    expect(shown.out()).toContain("people visibility: everyone");
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["workspace", "edit", "--people-visibility", "shared-projects"], changed.io),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      peopleVisibility: "shared_projects",
    });
    expect(changed.out()).toContain("people visibility: shared_projects");
    // What auto means is said where the week is left to it, and not beside a day that was
    // chosen: "monday (auto: ...)" read as two answers.
    expect(changed.out()).toContain(
      "week begins on: auto  (as each device has it; an agent account's briefing of the week on Monday)\n",
    );
    const onMonday = harness({
      fetch: fakeConsole({
        "GET /api/v1/me": { body: { ...ME, workspace: { ...ME.workspace, weekStart: "monday" } } },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["workspace"], onMonday.io)).toBe(EXIT.ok);
    expect(onMonday.out()).toContain("week begins on: monday\n");
    expect(changed.out()).toContain("time zone: none");
    // The week and the time zone go the same way; none takes the zone away.
    const planned = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["workspace", "edit", "--week-start", "monday", "--time-zone", "Asia/Seoul"],
        planned.io,
      ),
    ).toBe(EXIT.ok);
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "edit", "--time-zone", "none"], cleared.io)).toBe(EXIT.ok);
    expect(
      calls.filter((call) => call.key === "PATCH /api/v1/workspace").map((call) => call.body),
    ).toEqual([
      { peopleVisibility: "shared_projects" },
      { weekStart: "monday", timeZone: "Asia/Seoul" },
      { timeZone: null },
    ]);
    const wrong = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "edit", "--people-visibility", "friends"], wrong.io)).toBe(
      EXIT.usage,
    );
    expect(
      await runCli(
        ["workspace", "edit", "--week-start", "tuesday"],
        harness({ fetch, env: SIGNED_IN }).io,
      ),
    ).toBe(EXIT.usage);
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "edit"], nothing.io)).toBe(EXIT.usage);
    // The workspace's language (ADR-0081): one the console speaks, or none.
    const before = calls.length;
    expect(
      await runCli(
        ["workspace", "edit", "--language", "ko"],
        harness({ fetch, env: SIGNED_IN }).io,
      ),
    ).toBe(EXIT.ok);
    expect(
      await runCli(
        ["workspace", "edit", "--language", "none"],
        harness({ fetch, env: SIGNED_IN }).io,
      ),
    ).toBe(EXIT.ok);
    expect(
      calls
        .slice(before)
        .filter((call) => call.key === "PATCH /api/v1/workspace")
        .map((call) => call.body),
    ).toEqual([{ language: "ko" }, { language: null }]);
    const french = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "edit", "--language", "fr"], french.io)).toBe(EXIT.usage);
    expect(french.err()).toContain("a language the console speaks, or none");
  });

  it("names the organization's short name, its domain and the services its agents work with (ADR-0089)", async () => {
    const named = {
      ...ME.workspace,
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
      },
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": [{ body: ME }, { body: { ...ME, workspace: named } }],
      "PATCH /api/v1/workspace": { body: named },
      "POST /api/v1/agents": {
        status: 201,
        body: {
          person: {
            ...PERSON,
            login: "mira@acme.example",
            kind: "agent",
            handle: "mira",
            name: "Mira",
          },
          manager: null,
          supervised: true,
          state: null,
          runner: null,
        },
      },
    });
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace"], bare.io)).toBe(EXIT.ok);
    expect(bare.out()).toContain("handle: none  domain: none");
    expect(bare.out()).toContain("services: none");
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "workspace",
          "edit",
          "--handle",
          "@acme",
          "--domain",
          "Acme.Example",
          "--service",
          "identity=google-workspace",
          "--service",
          "git=github,organization=acme",
          "--service",
          "messenger=none",
        ],
        changed.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "PATCH /api/v1/workspace")?.body).toEqual({
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
        messenger: null,
      },
    });
    expect(changed.out()).toContain("handle: acme  domain: acme.example");
    expect(changed.out()).toContain("service identity: google-workspace");
    expect(changed.out()).toContain("service git: github, organization=acme");
    // Taken away with none.
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["workspace", "edit", "--handle", "none", "--domain", "none"], cleared.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ handle: null, domain: null });
    for (const service of [
      "github",
      "calendar=google",
      "git=",
      "git=github,organization",
      "git=github,kind=x",
    ]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["workspace", "edit", "--service", service], wrong.io), service).toBe(
        EXIT.usage,
      );
    }

    // An agent account's login is what the identity service makes of the names, unless one is said.
    const made = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "mira"], made.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "POST /api/v1/agents")?.body).toMatchObject({
      host: "google",
      login: "mira@acme.example",
      handle: "mira",
    });
  });

  it("sets, connects and removes the workspace's SkillCDN token for an administrator, and shows it to nobody", async () => {
    const held = {
      ...ME.workspace,
      skills: { ...ME.workspace.skills, packToken: { setAt: "2026-10-18T09:00:00.000Z" } },
    };
    const started = {
      code: "ABCD-EFGH",
      url: "https://skillcdn.test/connect/ABCD-EFGH",
      expiresAt: "2026-10-18T09:10:00.000Z",
      intervalSeconds: 1,
    };
    const { fetch, calls } = fakeConsole({
      "PUT /api/v1/workspace/pack-token": { body: held },
      "DELETE /api/v1/workspace/pack-token": {
        body: { ...ME.workspace, skills: { ...ME.workspace.skills, packToken: null } },
      },
      "POST /api/v1/workspace/pack-token/connect": { status: 201, body: started },
      "POST /api/v1/workspace/pack-token/connect/claim": [
        { body: { status: "pending", ...started } },
        { body: { status: "connected", workspace: held } },
      ],
    });
    const pasted = harness({ fetch, env: SIGNED_IN, readStdin: async () => "scdn_repo_hand\n" });
    expect(await runCli(["workspace", "pack-token", "--stdin"], pasted.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "PUT /api/v1/workspace/pack-token")?.body).toEqual({
      token: "scdn_repo_hand",
    });
    expect(pasted.out()).toContain("SkillCDN token: set");
    expect(pasted.out()).not.toContain("scdn_repo_hand");
    const connected = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "pack-token", "--connect"], connected.io)).toBe(EXIT.ok);
    expect(connected.out()).toContain("ABCD-EFGH");
    expect(connected.out()).toContain("Connected.");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["workspace", "pack-token", "--remove"], removed.io)).toBe(EXIT.ok);
    expect(removed.out()).toContain("SkillCDN token: none");
    expect(await runCli(["workspace", "pack-token"], harness({ fetch, env: SIGNED_IN }).io)).toBe(
      EXIT.usage,
    );
  });

  it("prints moments in the workspace's time zone as the login kept it, learned at whoami, and leaves --json as the API gives it", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/me": {
        body: { ...ME, workspace: { ...ME.workspace, timeZone: "Pacific/Kiritimati" } },
      },
      [`GET ${IN}/members`]: {
        body: { items: [{ person: PERSON, role: "owner", addedAt: WHEN, listed: true }] },
      },
      [`GET ${IN}`]: { body: PROJECT },
    });
    const store = memoryStore({
      default: ORIGIN,
      logins: [
        {
          url: ORIGIN,
          account: PERSON.login,
          token: "cns_t_secret",
          agent: undefined,
          since: undefined,
        },
      ],
    });
    const env = { CONSOLE_PROJECT: "web" };
    // Before the zone is known, a moment is as the API gave it.
    const before = harness({ fetch, env, store: store.store });
    expect(await runCli(["members"], before.io)).toBe(EXIT.ok);
    expect(before.out()).toBe(`${PERSON.login}  owner  (since 2026-10-09)\n`);
    // whoami learns the zone and keeps it on the login; from then on the moment is in it: the
    // day after, at fourteen hours ahead.
    const who = harness({ fetch, env, store: store.store });
    expect(await runCli(["whoami"], who.io)).toBe(EXIT.ok);
    expect(store.kept()?.logins[0]?.timeZone).toBe("Pacific/Kiritimati");
    const after = harness({ fetch, env, store: store.store });
    expect(await runCli(["members"], after.io)).toBe(EXIT.ok);
    expect(after.out()).toBe(`${PERSON.login}  owner  (since 2026-10-10)\n`);
    const raw = harness({ fetch, env, store: store.store });
    expect(await runCli(["members", "--json"], raw.io)).toBe(EXIT.ok);
    expect(raw.out()).toContain(WHEN);
  });

  it("says how an owner is listed in a project open to the workspace, where everyone is a member", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`POST ${IN}/members`]: {
        status: 409,
        body: { error: { code: "member.open_project", message: "Everyone is a member." } },
      },
    });
    const refused = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "add", "bob"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain("open to the workspace");
    expect(refused.err()).toContain("--role owner");
    // A login nobody of the workspace has, or one not the person's to see, is said so.
    const nobody = harness({
      fetch: fakeConsole({
        "GET /api/v1/people": { body: { items: [PERSON, BOB], listed: [], organization: null } },
        "GET /api/v1/people?login=zed": { body: { items: [], listed: [], organization: null } },
        "GET /api/v1/people?login=%40zed": { body: { items: [], listed: [], organization: null } },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["member", "add", "zed"], nobody.io)).toBe(EXIT.usage);
    expect(nobody.err()).toContain("not yours to see");
  });

  it("lists the members, adds one, changes what they are, and takes them off the list", async () => {
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people": { body: { items: [PERSON, BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      "GET /api/v1/people?login=carol": { body: { items: [], listed: [], organization: null } },
      "GET /api/v1/people?login=%40carol": { body: { items: [], listed: [], organization: null } },
      [`GET ${IN}/members`]: {
        body: { items: [{ person: PERSON, role: "owner", addedAt: WHEN, listed: true }] },
      },
      [`POST ${IN}/members`]: {
        status: 201,
        body: { person: BOB, role: "member", addedAt: WHEN, listed: true },
      },
      [`PATCH ${IN}/members/${BOB.id}`]: {
        body: { person: BOB, role: "owner", addedAt: WHEN, listed: true },
      },
      [`DELETE ${IN}/members/${BOB.id}`]: { status: 204 },
      "POST /api/v1/projects/ops/members": {
        status: 201,
        body: { person: BOB, role: "owner", addedAt: WHEN, listed: true },
      },
      "POST /api/v1/projects/dir/members": {
        status: 409,
        body: { error: { code: "member.exists", message: "The person is listed already." } },
      },
    });
    const list = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["members"], list.io)).toBe(EXIT.ok);
    expect(list.out()).toBe("alice  owner  (since 2026-10-09)\n");
    const added = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "add", "bob"], added.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `POST ${IN}/members`)?.body).toEqual({
      personId: BOB.id,
    });
    expect(added.out()).toBe("bob  member  (since 2026-10-09)\n");
    // Several projects at once: one listed already is said so, and the rest go on.
    const several = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["member", "add", "bob", "--project", "ops,dir,ops", "--role", "owner"],
        several.io,
      ),
    ).toBe(EXIT.ok);
    expect(
      calls
        .filter((call) => call.key === "POST /api/v1/projects/ops/members")
        .map((call) => call.body),
    ).toEqual([{ personId: BOB.id, role: "owner" }]);
    expect(calls.some((call) => call.key === "POST /api/v1/projects/dir/members")).toBe(true);
    expect(several.out()).toBe("ops  bob  owner  (since 2026-10-09)\ndir  bob is listed already\n");
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["member", "add", "bob", "--project", "ops,dir", "--json"], asJson.io),
    ).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toEqual([
      { project: "ops", member: { person: BOB, role: "owner", addedAt: WHEN, listed: true } },
      { project: "dir", member: null },
    ]);
    const empty = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "add", "bob", "--project", ","], empty.io)).toBe(EXIT.usage);
    const owner = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "role", "bob", "owner"], owner.io)).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `PATCH ${IN}/members/${BOB.id}`)?.body).toEqual({
      role: "owner",
    });
    expect(owner.out()).toBe("bob  owner  (since 2026-10-09)\n");
    const gone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "remove", "bob"], gone.io)).toBe(EXIT.ok);
    expect(gone.out()).toBe("bob is no longer listed in the project.\n");
    const nobody = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "add", "carol"], nobody.io)).toBe(EXIT.usage);
    expect(nobody.err()).toContain("Nobody of the workspace is called carol");
    const wrong = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "role", "bob", "boss"], wrong.io)).toBe(EXIT.usage);
    expect(await runCli(["member"], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.usage);
  });

  it("makes, changes and removes a category", async () => {
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/categories": { status: 201, body: CATEGORY },
      "PATCH /api/v1/categories/engineering": { body: { ...CATEGORY, name: "Eng" } },
      "DELETE /api/v1/categories/engineering": { status: 204 },
    });
    const made = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["category", "new", "engineering", "Engineering", "--color", "blue"], made.io),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === "POST /api/v1/categories")?.body).toEqual({
      key: "engineering",
      name: "Engineering",
      color: "blue",
    });
    expect(made.out()).toBe("engineering  Engineering  (blue)\n");
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["category", "edit", "engineering", "--name", "Eng"], changed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.find((call) => call.key === "PATCH /api/v1/categories/engineering")?.body).toEqual(
      { name: "Eng" },
    );
    expect(changed.out()).toBe("engineering  Eng  (blue)\n");
    const gone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["category", "remove", "engineering"], gone.io)).toBe(EXIT.ok);
    expect(gone.out()).toBe("Category engineering removed.\n");
    for (const args of [
      ["category"],
      ["category", "edit", "engineering"],
      ["category", "new", "ops"],
      ["category", "new", "ops", "Ops", "--color", "crimson"],
    ]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, wrong.io), args.join(" ")).toBe(EXIT.usage);
    }
    const help = harness({ fetch });
    expect(await runCli(["help", "category"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("category.in_use");
    const whole = harness({ fetch });
    expect(await runCli(["help"], whole.io)).toBe(EXIT.ok);
    expect(whole.out()).toContain(
      "  workspace  person  team  project  member  category    for an administrator or an owner",
    );
    const project = harness({ fetch });
    expect(await runCli(["help", "project", "new"], project.io)).toBe(EXIT.ok);
    expect(project.out()).toContain('project new <key> "<name>"');
  });
});
