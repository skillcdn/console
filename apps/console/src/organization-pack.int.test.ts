import {
  projectPath,
  REST_ROUTES,
  restErrorSchema,
  restPeopleSchema,
  restProjectsSchema,
  restSkillBrowseSchema,
  restSkillCodeSchema,
  restSkillFileSchema,
  restSkillFindSchema,
  restSkillLoadSchema,
  restSkillRowsSchema,
  restSkillsSchema,
} from "@skillcdn/console/api";
import { type Address, formatAddress, type RestMount, type RestSkill } from "@skillcdn/core";
import { beforeAll, describe, expect, it } from "vitest";
import { type Pack, PackError, type PackSource } from "./ports/skill-source.js";
import { apiOf, bearer, boardOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness } from "./testing/harness.js";

// The organization's pack, read where no project is named (ADR-0113): the reads of a project's
// pack under /api/v1/workspace/skills, for every member of the workspace. In a database of its
// own, where the one project is private, so that a member in no project is really in none.

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const ORG = REST_ROUTES.workspaceSkills;

function mountOf(address: Address): RestMount {
  return {
    address: formatAddress(address),
    repository: {
      host: address.host,
      owner: address.owner,
      name: address.repo,
      defaultBranch: "main",
      description: null,
      avatar: "https://avatars.example/acme.png",
    },
    ref: address.ref?.kind === "name" ? address.ref.name : null,
    pinned: false,
    commit: COMMIT,
    path: address.path,
    verified: false,
    image: null,
    index: {
      status: "ready",
      truncated: false,
      manifest: null,
      skillCount: 1,
      documentCount: 0,
      skills: [
        {
          path: "review/SKILL.md",
          name: "review",
          directory: "review",
          description: "Reviews a change.",
          warnings: [],
          translations: {},
        },
      ],
      documents: [],
      diagnostics: [],
    },
  };
}

const SKILL: RestSkill = {
  status: "ready",
  commit: COMMIT,
  skill: {
    path: "review/SKILL.md",
    ruleChain: [{ path: "SKILLCDN.md", body: "Be kind.", truncated: false }],
    references: [],
    complete: true,
    nextCursor: null,
    includedContents: [],
    name: "review",
    directory: "review",
    description: "Reviews a change.",
    license: "MIT",
    compatibility: null,
    allowedTools: null,
    metadata: {},
    body: "Read the diff.",
    files: ["review/guide.md"],
    filesTruncated: false,
    included: [],
    warnings: [],
    translations: {},
    rules: { path: "SKILLCDN.md", body: "Be kind.", truncated: false },
  },
};

/** The pack's reads as they were asked, with the token each was asked with. */
const tokens: (string | undefined)[] = [];
const asked: string[] = [];
const source: PackSource = {
  open(address, token): Pack {
    tokens.push(token);
    // A private pack: nothing is served to whoever comes without the workspace's token.
    const held = (): void => {
      if (token !== "scdn_repo_org") {
        throw new PackError(404, "repo.not_found", "Nothing is served here to the asker.");
      }
    };
    return {
      address,
      location: { kind: "deployment", url: "https://skillcdn.test" },
      async mount() {
        held();
        return mountOf(address);
      },
      async skill(path) {
        held();
        asked.push(`skill ${path}`);
        if (path !== "review/SKILL.md") {
          throw new PackError(404, "skill.not_found", "No skill at that SKILL.md path.");
        }
        return SKILL;
      },
      async file(query) {
        held();
        asked.push(`file ${query.path}`);
        return {
          kind: "file",
          commit: COMMIT,
          path: query.path,
          content: "How to review.",
          offset: query.offset ?? 0,
          nextOffset: null,
          totalLength: 14,
        };
      },
      async browse(query) {
        held();
        asked.push(`browse ${query.path ?? ""}`);
        // A document's outline, with the deployment's own address for its data.
        return {
          status: "ready",
          commit: COMMIT,
          path: query.path ?? "",
          entries: [],
          nextCursor: null,
          outline: {
            path: query.path ?? "",
            size: 400,
            totalLength: 400,
            headings: [],
            truncated: false,
            tables: { count: 1, rows: 2 },
            codeBlocks: 1,
            data: {
              rows: "https://skillcdn.test/api/v1/rows/gh/acme/skills?path=review/codes.md",
              code: "https://skillcdn.test/api/v1/code/gh/acme/skills?path=review/codes.md",
            },
          },
        };
      },
      async find(query) {
        held();
        asked.push("find");
        return {
          status: "ready",
          commit: COMMIT,
          query: query.query ?? null,
          path: query.path,
          items: [],
          nextCursor: null,
          totals: null,
        };
      },
      async rows(query) {
        held();
        asked.push(`rows ${query.path ?? ""}`);
        return {
          status: "ready",
          commit: COMMIT,
          path: query.path ?? "",
          tables: [
            { path: "review/codes.md", heading: ["Codes"], columns: ["Code"], rows: [["R1"]] },
          ],
          rowCount: 1,
          nextCursor: null,
        };
      },
      async code(query) {
        held();
        asked.push(`code ${query.path ?? ""}`);
        return {
          status: "ready",
          commit: COMMIT,
          path: query.path ?? "",
          blocks: [
            { path: "review/codes.md", heading: ["Codes"], language: "sh", text: "pnpm check\n" },
          ],
          nextCursor: null,
        };
      },
    };
  },
};

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider()],
  admins: ["alice"],
  skills: { address: "/gh/Acme/skills", source },
});
const { get, send, readAs, tokenOf } = apiOf(h);

let admin: string;
let member: string;
let apart: string;

beforeAll(async () => {
  admin = await h.signIn("alice");
  member = await h.signIn("bob");
  apart = await h.signIn("carol");
  // The one project is private and Alice's alone, with a pack of its own.
  await h.project(admin, {
    key: "closed",
    name: "Closed",
    visibility: "private",
    skillsAddress: "/gh/acme/closed",
  });
  const set = await send(admin, "PUT", REST_ROUTES.workspacePackToken, { token: "scdn_repo_org" });
  expect(set.status).toBe(200);
});

const codeOf = async (response: Response) =>
  restErrorSchema.parse(await response.json()).error.code;

describe("the organization's pack, read where no project is named (ADR-0113)", () => {
  it("is read by every member of the workspace, one in no project too, with the workspace's token", async () => {
    // Carol is in no project: the one there is, is private and not hers.
    const hers = await readAs(restProjectsSchema, apart, REST_ROUTES.projects);
    expect(hers.items).toEqual([]);
    expect((await get(apart, projectPath("closed", "skills"))).status).toBe(404);

    tokens.length = 0;
    asked.length = 0;
    const headers = { cookie: apart };
    const listed = await readAs(restSkillsSchema, headers, ORG);
    expect(listed).toMatchObject({
      address: "/gh/acme/skills",
      source: "https://skillcdn.test",
      page: "https://skillcdn.test/gh/acme/skills",
      status: "ready",
      refusal: null,
    });
    expect(listed.items.map((item) => item.path)).toEqual(["review/SKILL.md"]);
    // Every read of a project's pack has its twin, answered in the same envelope.
    const one = await readAs(restSkillLoadSchema, headers, `${ORG}/one?path=review%2FSKILL.md`);
    expect(one.read?.status === "ready" ? one.read.skill.body : undefined).toBe("Read the diff.");
    const file = await readAs(restSkillFileSchema, headers, `${ORG}/file?path=review%2Fguide.md`);
    expect(file.read).toMatchObject({ kind: "file", content: "How to review." });
    const found = await readAs(restSkillFindSchema, headers, `${ORG}/find?query=review&limit=5`);
    expect(found.status).toBe("ready");
    const rows = await readAs(restSkillRowsSchema, headers, `${ORG}/rows?path=review%2Fcodes.md`);
    expect(rows.read?.status === "ready" ? rows.read.rowCount : undefined).toBe(1);
    const code = await readAs(restSkillCodeSchema, headers, `${ORG}/code?path=review`);
    expect(code.read?.status === "ready" ? code.read.blocks[0]?.text : undefined).toBe(
      "pnpm check\n",
    );
    // An outline names the workspace's own routes for its tables and its code, never the
    // deployment's, which the console's token does not read, and never a project's.
    const outlined = await readAs(
      restSkillBrowseSchema,
      headers,
      `${ORG}/browse?path=review%2Fcodes.md`,
    );
    expect(outlined.read?.status === "ready" ? outlined.read.outline?.data : undefined).toEqual({
      rows: `${ORG}/rows?path=review%2Fcodes.md`,
      code: `${ORG}/code?path=review%2Fcodes.md`,
    });
    expect(JSON.stringify(outlined)).not.toContain("skillcdn.test/api/v1");
    // Each read went to the deployment with the workspace's token, and is logged with who read
    // which path, with no project, and never with the token or what was read.
    expect(asked).toEqual([
      "skill review/SKILL.md",
      "file review/guide.md",
      "find",
      "rows review/codes.md",
      "code review",
      "browse review/codes.md",
    ]);
    expect(new Set(tokens)).toEqual(new Set(["scdn_repo_org"]));
    const read = h.logs.filter((line) => line.msg === "a skill of the pack was read").at(-1);
    expect(read).toMatchObject({ address: "/gh/acme/skills", path: "review/SKILL.md" });
    expect(read).not.toHaveProperty("project");
    expect(JSON.stringify(h.logs)).not.toContain("scdn_repo");
    expect(JSON.stringify(h.logs)).not.toContain("Read the diff.");

    // What is asked wrong is refused here, as on a project's routes.
    expect((await get(headers, `${ORG}/one`)).status).toBe(400);
    expect((await get(headers, `${ORG}/find`)).status).toBe(400);
    expect((await get(headers, `${ORG}/rows?limit=5001`)).status).toBe(400);
    // A skill that is not there is the pack's own refusal.
    expect(
      await readAs(restSkillLoadSchema, headers, `${ORG}/one?path=nothing%2FSKILL.md`),
    ).toMatchObject({ status: "not_found", refusal: { code: "skill.not_found" }, read: null });
  });

  it("is read through an agent's token as its person, and by nobody who is not in", async () => {
    // A person's agent, with the token they made: the same pack.
    const token = await tokenOf(member, "Codex on the desk");
    const codex = bearer(token);
    expect((await readAs(restSkillsSchema, codex, ORG)).status).toBe("ready");
    expect((await get(codex, `${ORG}/one?path=review%2FSKILL.md`)).status).toBe(200);

    // Nobody signed in, and a token the console does not know, read none of it.
    for (const path of [
      ORG,
      `${ORG}/one?path=review%2FSKILL.md`,
      `${ORG}/file?path=review%2Fguide.md`,
      `${ORG}/browse`,
      `${ORG}/find?query=review`,
      `${ORG}/rows`,
      `${ORG}/code`,
    ]) {
      expect((await h.request(path)).status, path).toBe(401);
      expect((await get({ authorization: "Bearer cns_t_unknown" }, path)).status, path).toBe(401);
    }

    // Someone who is out reads none of it, by their session or by their agent's token, and is
    // told why through the token, which the console keeps (ADR-0044); back in, they read again.
    const people = await readAs(restPeopleSchema, admin, REST_ROUTES.people);
    const bobId = people.items.find((person) => person.login === "bob")?.id ?? "";
    const standing = (status: string) =>
      send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { status });
    expect((await standing("deactivated")).status).toBe(200);
    try {
      expect((await get(member, ORG)).status).toBe(401);
      const out = await get(codex, `${ORG}/one?path=review%2FSKILL.md`);
      expect(out.status).toBe(403);
      expect(await codeOf(out)).toBe("auth.deactivated");
    } finally {
      expect((await standing("active")).status).toBe(200);
    }
    expect((await get(codex, ORG)).status).toBe(200);
  });

  it("says what a pack with no token, and a console with no address, say of themselves", async () => {
    // The workspace's token taken away: the private pack is served to the console no more.
    const removed = await send(admin, "DELETE", REST_ROUTES.workspacePackToken);
    expect(removed.status).toBe(200);
    const unserved = await readAs(restSkillsSchema, apart, ORG);
    expect(unserved).toMatchObject({ address: "/gh/acme/skills", status: "not_found", items: [] });
    // A console that names no address for the organization's skills has no pack to read there.
    const bare = createHarness(h.testDatabase, { providers: [createFixtureProvider()] });
    const on = apiOf(bare);
    const cookie = await bare.signIn("carol");
    expect(await on.readAs(restSkillsSchema, cookie, ORG)).toMatchObject({
      address: null,
      status: "none",
    });
  });
});
