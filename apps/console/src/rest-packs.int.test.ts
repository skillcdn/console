import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  projectPath,
  REST_ROUTES,
  restEventsSchema,
  restMeSchema,
  restPackConnectSchema,
  restPackConnectStartedSchema,
  restProjectSchema,
  restSkillBrowseSchema,
  restSkillCodeSchema,
  restSkillFileSchema,
  restSkillFindSchema,
  restSkillLoadSchema,
  restSkillRowsSchema,
  restSkillsSchema,
  restWorkspacePackConnectSchema,
  restWorkspaceSchema,
} from "@skillcdn/console/api";
import {
  type Address,
  formatAddress,
  parseAddress,
  type RestBrowse,
  type RestCode,
  type RestFile,
  type RestFind,
  type RestMount,
  type RestRows,
  type RestSkill,
} from "@skillcdn/core";
import { pino } from "pino";
import { beforeAll, describe, expect, it } from "vitest";
import { createDirectorySource } from "./adapters/directory-packs.js";
import { type Pack, type PackConnector, PackError, type PackSource } from "./ports/skill-source.js";
import { apiOf, boardOf, errorOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness } from "./testing/harness.js";

// The packs read through the console, over the REST API: the organization's and a project's own,
// from a deployment or from this machine, and the token one is read with, set or connected with a
// code. The describes share one database and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { readAs } = apiOf(h);
let alice: string;

/** The project the board's tests work in, open to the workspace, under its key. */
const IN = projectPath("web");
const { latestEventIn } = workIn(h, IN);

beforeAll(async () => {
  alice = await h.signIn("alice");
  await h.signIn("bob");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  // And one of Alice's alone.
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
});

const parseAddressOrThrow = (text: string): Address => {
  const parsed = parseAddress(text);
  if (!parsed.ok) {
    throw new Error(parsed.error.message);
  }
  return parsed.value;
};

/** A pack whose reads are never asked: what the tests of the listing need of them. */
const unread = {
  browse: async (): Promise<RestBrowse> => {
    throw new Error("not asked");
  },
  find: async (): Promise<RestFind> => {
    throw new Error("not asked");
  },
  skill: async (): Promise<RestSkill> => {
    throw new Error("not asked");
  },
  file: async (): Promise<RestFile> => {
    throw new Error("not asked");
  },
  rows: async (): Promise<RestRows> => {
    throw new Error("not asked");
  },
  code: async (): Promise<RestCode> => {
    throw new Error("not asked");
  },
};
const COMMIT = "0123456789abcdef0123456789abcdef01234567";

/** What an address serves, as a pack answers it: one skill, with a title in Korean. */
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
          translations: { ko: { title: "리뷰", description: null } },
        },
      ],
      documents: [],
      diagnostics: [],
    },
  };
}

describe("skills", () => {
  it("are none without an address, the organization's with one, and a project's own when it names one", async () => {
    const none = await readAs(restSkillsSchema, alice, `${IN}/skills`);
    expect(none).toEqual({
      address: null,
      source: "https://skillcdn.ai",
      page: null,
      status: "none",
      refusal: null,
      items: [],
      mount: null,
    });

    const asked: string[] = [];
    const source: PackSource = {
      open(address) {
        return {
          address,
          location: { kind: "deployment", url: "https://skillcdn.test" },
          ...unread,
          async mount() {
            asked.push(formatAddress(address));
            return mountOf(address);
          },
        };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source },
    });
    const on = apiOf(served);
    const cookie = await served.signIn("alice");
    const read = async (at = IN) => await on.readAs(restSkillsSchema, cookie, `${at}/skills`);
    const first = await read();
    expect(first).toMatchObject({
      address: "/gh/acme/skills",
      source: "https://skillcdn.test",
      page: "https://skillcdn.test/gh/acme/skills",
      status: "ready",
      refusal: null,
    });
    expect(first.items).toEqual([
      {
        name: "review",
        description: "Reviews a change.",
        directory: "review",
        path: "review/SKILL.md",
        page: "https://skillcdn.test/gh/acme/skills?skill=review%2FSKILL.md",
        uri: "skill://gh/acme/skills/review/SKILL.md",
        translations: { ko: { title: "리뷰", description: null } },
      },
    ]);
    // What the pack answered travels with the listing, as it was answered.
    expect(first.mount).toEqual(mountOf(parseAddressOrThrow("/gh/acme/skills")));
    // Held for a while: a second read asks the pack nothing.
    expect(await read()).toEqual(first);
    expect(asked).toEqual(["/gh/acme/skills"]);
    // A project that names its own address is read at it, and held on its own.
    const named = await on.send(cookie, "PATCH", projectPath("docs"), {
      skillsAddress: "/gh/acme/writing",
    });
    expect(named.status).toBe(200);
    const own = await read(projectPath("docs"));
    expect(own).toMatchObject({ address: "/gh/acme/writing", status: "ready" });
    expect(own.items[0]?.uri).toBe("skill://gh/acme/writing/review/SKILL.md");
    expect(asked).toEqual(["/gh/acme/skills", "/gh/acme/writing"]);
    expect((await on.get({}, `${IN}/skills`)).status).toBe(401);
    await served.close();
  });
});

describe("a pack served from the console's machine (ADR-0031)", () => {
  it("is read from the directory the console was given, as a deployment's own reads would answer it, with no page and no token", async () => {
    const root = await mkdtemp(join(tmpdir(), "console-packs-"));
    try {
      const directory = join(root, "acme", "skills");
      await mkdir(join(directory, "review"), { recursive: true });
      await writeFile(
        join(directory, "SKILLCDN.md"),
        "---\nname: Acme\ndescription: What Acme does, as skills.\n---\nBe kind.\n",
      );
      await writeFile(
        join(directory, "review", "SKILL.md"),
        "---\nname: review\ndescription: Reviews a change.\n---\nRead the diff.\n",
      );
      const deployment: PackSource = {
        open: () => {
          throw new Error("the deployment is not asked for a local address");
        },
      };
      const served = createHarness(h.testDatabase, {
        providers: [createFixtureProvider()],
        admins: ["alice"],
        skills: {
          address: "/local/acme/skills",
          source: deployment,
          directory: createDirectorySource({
            root,
            clock: { now: () => new Date() },
            logger: pino({ level: "silent" }),
          }),
        },
      });
      const on = apiOf(served);
      const cookie = await served.signIn("alice");
      const headers = { cookie };
      const listed = await on.readAs(restSkillsSchema, headers, `${IN}/skills`);
      expect(listed).toMatchObject({
        address: "/local/acme/skills",
        source: null,
        page: null,
        status: "ready",
        refusal: null,
        pack: { name: "Acme", description: "What Acme does, as skills." },
        counts: { skills: 1, documents: 0 },
        items: [
          { path: "review/SKILL.md", page: null, uri: "skill://local/acme/skills/review/SKILL.md" },
        ],
      });
      expect(listed.mount).toMatchObject({
        verified: true,
        repository: { host: "local", owner: "acme", name: "skills" },
      });
      const one = await on.readAs(
        restSkillLoadSchema,
        headers,
        `${IN}/skills/one?path=review%2FSKILL.md`,
      );
      expect(one.status).toBe("ready");
      expect(one.read?.status === "ready" ? one.read.skill.body : "").toContain("Read the diff.");
      expect(
        one.read?.status === "ready" ? one.read.skill.ruleChain?.map((rule) => rule.body) : [],
      ).toEqual(["Be kind."]);
      const found = await on.readAs(restSkillFindSchema, headers, `${IN}/skills/find?query=review`);
      expect(
        found.read?.status === "ready" ? found.read.items.map((item) => item.path) : [],
      ).toEqual(["review/SKILL.md"]);
      // A pack that is not in the directory is not found, in the pack's own words; the
      // deployment is never asked for a local address.
      const named = await on.send(cookie, "POST", "/api/v1/projects", {
        key: "packs",
        name: "Packs",
        skillsAddress: "/local/acme/missing",
      });
      expect(named.status).toBe(201);
      const missing = await on.readAs(restSkillsSchema, headers, `${projectPath("packs")}/skills`);
      expect(missing).toMatchObject({
        status: "not_found",
        refusal: { code: "mount.repo_not_found" },
        items: [],
        mount: null,
      });
      await served.close();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe("the pack of a project (ADR-0028)", () => {
  it("is read through the console with the pack token an owner sets, which goes to the deployment and nowhere else, and answered as the pack answered it", async () => {
    const tokens: (string | undefined)[] = [];
    const asked: string[] = [];
    const page = (cursor: string | undefined): RestSkill => ({
      status: "ready",
      commit: COMMIT,
      skill: {
        path: "review/SKILL.md",
        ruleChain: [{ path: "SKILLCDN.md", body: "Be kind.", truncated: false }],
        references: [],
        complete: cursor !== undefined,
        nextCursor: cursor === undefined ? "page-2" : null,
        includedContents: [],
        name: "review",
        directory: "review",
        description: "Reviews a change.",
        license: "MIT",
        compatibility: null,
        allowedTools: null,
        metadata: {},
        body: cursor === undefined ? "Read the diff. " : "Then say so.",
        files: ["review/guide.md"],
        filesTruncated: false,
        included: [],
        warnings: [],
        translations: {},
        rules: { path: "SKILLCDN.md", body: "Be kind.", truncated: false },
      },
    });
    const source: PackSource = {
      open(address, token): Pack {
        tokens.push(token);
        return {
          address,
          location: { kind: "deployment", url: "https://skillcdn.test" },
          async mount() {
            if (token === "scdn_repo_bad") {
              throw new PackError(401, "auth.invalid_token", "The token is no good here.");
            }
            return mountOf(address);
          },
          async skill(path, cursor) {
            if (path !== "review/SKILL.md") {
              throw new PackError(404, "skill.not_found", "No skill at that SKILL.md path.");
            }
            return page(cursor);
          },
          async file(query) {
            if (query.path !== "review/guide.md") {
              throw new PackError(404, "file.not_found", "No file at that path in this pack.");
            }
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
          async rows(query) {
            asked.push(`rows ${JSON.stringify(query)}`);
            if (query.path === "nothing") {
              throw new PackError(
                404,
                "file.not_found",
                "No Markdown document at that path in this mount, and none under it.",
              );
            }
            return {
              status: "ready",
              commit: COMMIT,
              path: query.path ?? "",
              tables: [
                {
                  path: "review/codes.md",
                  heading: ["Codes"],
                  columns: ["Code", "Meaning"],
                  rows: [
                    ["R1", "Reads well"],
                    ["R2", "Needs a test"],
                  ],
                },
              ],
              rowCount: 2,
              nextCursor: null,
            };
          },
          async code(query) {
            asked.push(`code ${JSON.stringify(query)}`);
            return {
              status: "ready",
              commit: COMMIT,
              path: query.path ?? "",
              blocks: [
                {
                  path: "review/codes.md",
                  heading: ["Codes"],
                  language: "sh",
                  text: "pnpm check\n",
                },
              ],
              nextCursor: null,
            };
          },
          async browse(query) {
            if (query.path === "review/codes.md") {
              // A document's outline, with the deployment's own address for its data.
              return {
                status: "ready",
                commit: COMMIT,
                path: query.path,
                entries: [],
                nextCursor: null,
                outline: {
                  path: query.path,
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
            }
            return {
              status: "ready",
              commit: COMMIT,
              path: query.path ?? "",
              entries: [
                {
                  kind: "skill",
                  path: "review/SKILL.md",
                  name: "review",
                  description: "Reviews a change.",
                  skillCount: 0,
                  documentCount: 0,
                  size: null,
                  manifestPath: null,
                  language: null,
                  license: { kind: "permissive", name: "MIT", source: null },
                },
              ],
              nextCursor: null,
            };
          },
          async find(query) {
            return {
              status: "ready",
              commit: COMMIT,
              query: query.query ?? null,
              path: query.path,
              items: [
                {
                  kind: "skill",
                  path: "review/SKILL.md",
                  directory: "review",
                  name: "review",
                  description: "Reviews a change.",
                  translations: {},
                  files: [],
                  moreFiles: 0,
                  license: { kind: "permissive", name: "MIT", source: null },
                },
              ],
              nextCursor: null,
              totals: null,
            };
          },
        };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source },
    });
    const on = apiOf(served);
    const owner = await served.signIn("alice");
    const member = await served.signIn("bob");
    const put = (cookie: string, token: string) =>
      on.send(cookie, "PUT", `${IN}/pack-token`, { token });
    // A member is refused; a token the deployment refuses is refused here, and kept nowhere.
    expect((await put(member, "scdn_repo_of_bob")).status).toBe(403);
    const bad = await put(owner, "scdn_repo_bad");
    expect(bad.status).toBe(400);
    expect(await errorOf(bad)).toBe("project.pack_token_refused");
    expect((await put(owner, "short")).status).toBe(400);
    const set = await put(owner, "scdn_repo_ok");
    expect(set.status).toBe(200);
    const project = restProjectSchema.parse(await set.json());
    expect(project.packToken?.setAt).toEqual(expect.any(String));
    expect(JSON.stringify(project)).not.toContain("scdn_repo");
    // The listing and the reads go to the deployment with the token, for a member too, and
    // come back as the pack answered them, in the console's envelope.
    const headers = { cookie: member };
    const listed = await on.readAs(restSkillsSchema, headers, `${IN}/skills`);
    expect(listed.status).toBe("ready");
    const one = await on.readAs(
      restSkillLoadSchema,
      headers,
      `${IN}/skills/one?path=review%2FSKILL.md`,
    );
    expect(one).toMatchObject({
      address: "/gh/acme/skills",
      source: "https://skillcdn.test",
      page: "https://skillcdn.test/gh/acme/skills",
      status: "ready",
      refusal: null,
    });
    expect(one.read).toEqual(page(undefined));
    const next = await on.readAs(
      restSkillLoadSchema,
      headers,
      `${IN}/skills/one?path=review%2FSKILL.md&cursor=page-2`,
    );
    expect(next.read).toEqual(page("page-2"));
    const file = await on.readAs(
      restSkillFileSchema,
      headers,
      `${IN}/skills/file?path=review%2Fguide.md`,
    );
    expect(file.read).toMatchObject({ kind: "file", content: "How to review." });
    // A folder and a search go the same way, with the token; what is asked wrong is refused.
    const browsed = await on.readAs(
      restSkillBrowseSchema,
      headers,
      `${IN}/skills/browse?path=review`,
    );
    expect(browsed.status).toBe("ready");
    expect(browsed.read?.status === "ready" ? browsed.read.path : undefined).toBe("review");
    expect(
      browsed.read?.status === "ready"
        ? browsed.read.entries.map((entry) => `${entry.kind} ${entry.path}`)
        : [],
    ).toEqual(["skill review/SKILL.md"]);
    const found = await on.readAs(
      restSkillFindSchema,
      headers,
      `${IN}/skills/find?query=review&limit=5`,
    );
    expect(found.read?.status === "ready" ? found.read.query : undefined).toBe("review");
    expect(found.read?.status === "ready" ? found.read.items.map((item) => item.path) : []).toEqual(
      ["review/SKILL.md"],
    );
    expect((await on.get(headers, `${IN}/skills/find`)).status).toBe(400);
    expect((await on.get(headers, `${IN}/skills/find?query=x&limit=26`)).status).toBe(400);
    expect((await on.get(headers, `${IN}/skills/browse?limit=0`)).status).toBe(400);
    expect(tokens.filter((token) => token === "scdn_repo_ok").length).toBeGreaterThanOrEqual(7);
    // The tables and the code blocks of a document as data (ADR-0100): read with the token as
    // the other reads are, a page as the pack answered it; and the document's outline names
    // the console's own reads of them, never the deployment's.
    const before = tokens.length;
    const table = await on.readAs(
      restSkillRowsSchema,
      headers,
      `${IN}/skills/rows?path=review%2Fcodes.md&heading=Codes&cursor=two&limit=50`,
    );
    expect(table).toMatchObject({
      address: "/gh/acme/skills",
      source: "https://skillcdn.test",
      status: "ready",
      refusal: null,
    });
    expect(table.read?.status === "ready" ? table.read.tables : []).toEqual([
      {
        path: "review/codes.md",
        heading: ["Codes"],
        columns: ["Code", "Meaning"],
        rows: [
          ["R1", "Reads well"],
          ["R2", "Needs a test"],
        ],
      },
    ]);
    const blocks = await on.readAs(restSkillCodeSchema, headers, `${IN}/skills/code?path=review`);
    expect(blocks.read?.status === "ready" ? blocks.read.blocks.map((b) => b.text) : []).toEqual([
      "pnpm check\n",
    ]);
    expect(asked).toEqual([
      'rows {"path":"review/codes.md","heading":"Codes","cursor":"two","limit":50}',
      'code {"path":"review"}',
    ]);
    expect(tokens.slice(before)).toEqual(["scdn_repo_ok", "scdn_repo_ok"]);
    const outlined = await on.readAs(
      restSkillBrowseSchema,
      headers,
      `${IN}/skills/browse?path=review%2Fcodes.md`,
    );
    expect(outlined.read?.status === "ready" ? outlined.read.outline?.data : undefined).toEqual({
      rows: `${IN}/skills/rows?path=review%2Fcodes.md`,
      code: `${IN}/skills/code?path=review%2Fcodes.md`,
    });
    expect(JSON.stringify(outlined)).not.toContain("skillcdn.test/api/v1");
    // Nothing at the path is the pack's own refusal; what is asked wrong is refused here.
    expect(
      await on.readAs(restSkillRowsSchema, headers, `${IN}/skills/rows?path=nothing`),
    ).toMatchObject({ status: "not_found", refusal: { code: "file.not_found" }, read: null });
    expect((await on.get(headers, `${IN}/skills/rows?limit=5001`)).status).toBe(400);
    expect((await on.get(headers, `${IN}/skills/code?limit=501`)).status).toBe(400);
    expect((await on.get(headers, `${IN}/skills/code?limit=0`)).status).toBe(400);
    // Whoever is not signed in reads none of it.
    expect((await on.get({}, `${IN}/skills/rows?path=review`)).status).toBe(401);
    // A skill that is not there, with the pack's own words; and a read that is not asked right.
    const missing = await on.readAs(
      restSkillLoadSchema,
      headers,
      `${IN}/skills/one?path=nothing%2FSKILL.md`,
    );
    expect(missing).toMatchObject({
      status: "not_found",
      refusal: { code: "skill.not_found", message: "No skill at that SKILL.md path." },
      read: null,
    });
    expect((await on.get(headers, `${IN}/skills/one`)).status).toBe(400);
    expect((await on.get(headers, `${IN}/skills/file?path=x&limit=0`)).status).toBe(400);
    // Taken away: the next read goes without a token, and the feed says the field changed, never the token.
    expect(
      (await on.sendAs(restProjectSchema, owner, "DELETE", `${IN}/pack-token`, undefined, 200))
        .packToken,
    ).toBeNull();
    await on.get(headers, `${IN}/skills`);
    expect(tokens.at(-1)).toBeUndefined();
    const events = await on.readAs(restEventsSchema, owner, `${IN}/events?after=0`);
    const changes = events.items.filter(
      (event) =>
        event.kind === "project.updated" && JSON.stringify(event.data).includes("packToken"),
    );
    expect(changes).toHaveLength(2);
    expect(JSON.stringify([events, served.logs])).not.toContain("scdn_repo");
  });
});

describe("a private pack connected with a code (ADR-0036)", () => {
  const unserved: PackSource = { open: () => undefined };
  const soon = () => new Date(Date.now() + 600_000).toISOString();
  const started = (expiresAt = soon()) => ({
    code: "ABCD-EFGH",
    url: "https://skillcdn.test/connect/ABCD-EFGH",
    secret: "scdn_cx_secret",
    expiresAt,
    intervalSeconds: 1,
  });
  const connected = {
    status: "connected" as const,
    token: "scdn_repo_connected",
    item: {
      id: "token-1",
      address: "/gh/acme/skills",
      label: "Acme Console",
      createdAt: soon(),
      expiresAt: soon(),
      lastUsedAt: null,
    },
  };
  const connecting = (h: Harness, cookie: string, method: "POST" | "DELETE" = "POST") =>
    apiOf(h).send(cookie, method, `${IN}/pack-token/connect`);
  const standing = (h: Harness, cookie: string) => apiOf(h).get(cookie, `${IN}/pack-token/connect`);
  const claiming = (h: Harness, cookie: string) =>
    apiOf(h).send(cookie, "POST", `${IN}/pack-token/connect/claim`);
  /** Where the connection stands, as an answer of either says it. */
  const stateOf = async (answer: Promise<Response>) =>
    restPackConnectSchema.parse(await (await answer).json());

  it("asks the deployment as nobody, shows the owner the code and the page, and keeps the token once approved", async () => {
    let claims = 0;
    const connector: PackConnector = {
      async connect(address, agent) {
        expect(formatAddress(address)).toBe("/gh/acme/skills");
        expect(agent).toBe("Acme Console");
        return started();
      },
      async claim(secret) {
        expect(secret).toBe("scdn_cx_secret");
        claims += 1;
        return claims < 2 ? { status: "pending", expiresAt: soon() } : connected;
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source: unserved },
      packConnector: connector,
    });
    const on = apiOf(served);
    const owner = await served.signIn("alice");
    const member = await served.signIn("bob");
    expect((await connecting(served, member)).status).toBe(403);
    expect((await standing(served, member)).status).toBe(403);
    expect((await claiming(served, member)).status).toBe(403);
    expect(await stateOf(standing(served, owner))).toEqual({
      status: "none",
    });
    const begun = await connecting(served, owner);
    expect(begun.status).toBe(201);
    const shown = await begun.text();
    expect(shown).not.toContain("scdn_cx");
    expect(restPackConnectStartedSchema.parse(JSON.parse(shown))).toMatchObject({
      code: "ABCD-EFGH",
      url: "https://skillcdn.test/connect/ABCD-EFGH",
      intervalSeconds: 1,
    });
    // Read, the request stands and the deployment is not asked (ADR-0046); claimed once, the
    // person has not approved; claimed again, the token is kept and gone from here.
    expect(await stateOf(standing(served, owner))).toMatchObject({
      status: "pending",
      code: "ABCD-EFGH",
    });
    expect(await stateOf(claiming(served, owner))).toMatchObject({
      status: "pending",
      code: "ABCD-EFGH",
    });
    const done = await claiming(served, owner);
    const body = await done.text();
    expect(body).not.toContain("scdn_repo");
    const state = restPackConnectSchema.parse(JSON.parse(body));
    expect(state.status).toBe("connected");
    if (state.status === "connected") {
      expect(state.project.packToken?.setAt).toEqual(expect.any(String));
    }
    expect(await stateOf(standing(served, owner))).toEqual({
      status: "none",
    });
    expect((await on.readAs(restProjectSchema, owner, IN)).packToken).not.toBeNull();
    // Given up before anyone approved: nothing stands.
    expect((await connecting(served, owner)).status).toBe(201);
    expect((await connecting(served, owner, "DELETE")).status).toBe(204);
    expect(await stateOf(standing(served, owner))).toEqual({
      status: "none",
    });
  });

  it("says how a connection ended, and passes the deployment's refusals on", async () => {
    const declining: PackConnector = {
      connect: async () => started(),
      claim: async () => {
        throw new PackError(404, "connect.not_found", "no such request");
      },
    };
    const declined = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source: unserved },
      packConnector: declining,
    });
    const owner = await declined.signIn("alice");
    expect((await connecting(declined, owner)).status).toBe(201);
    expect(await stateOf(claiming(declined, owner))).toEqual({
      status: "ended",
      reason: "declined",
    });
    expect(await stateOf(standing(declined, owner))).toEqual({
      status: "none",
    });

    const expiring: PackConnector = {
      connect: async () => started(new Date(Date.now() - 1000).toISOString()),
      claim: async () => connected,
    };
    const expired = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source: unserved },
      packConnector: expiring,
    });
    expect((await connecting(expired, owner)).status).toBe(201);
    // Read, the request is said to have expired and stays; claimed, it goes.
    expect(await stateOf(standing(expired, owner))).toEqual({
      status: "ended",
      reason: "expired",
    });
    expect(await stateOf(claiming(expired, owner))).toEqual({
      status: "ended",
      reason: "expired",
    });
    expect(await stateOf(standing(expired, owner))).toEqual({
      status: "none",
    });

    const refusing: PackConnector = {
      connect: async () => {
        throw new PackError(400, "token.public_repository", "everyone reads it");
      },
      claim: async () => connected,
    };
    const refused = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source: unserved },
      packConnector: refusing,
    });
    const refusal = await connecting(refused, owner);
    expect(refusal.status).toBe(400);
    expect(await errorOf(refusal)).toBe("project.pack_connect_refused");

    const away: PackConnector = {
      connect: async () => {
        throw new PackError(0, "network", "away");
      },
      claim: async () => connected,
    };
    const unreachable = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source: unserved },
      packConnector: away,
    });
    const gone = await connecting(unreachable, owner);
    expect(gone.status).toBe(503);
    expect(await errorOf(gone)).toBe("skills.unavailable");
  });

  it("lets go of the project's token, and of a connection begun, once its address names another repository", async () => {
    const opened: string[] = [];
    const nothing = async (): Promise<never> => {
      throw new PackError(404, "file.not_found", "Nothing at that path.");
    };
    const source: PackSource = {
      open(address, token): Pack {
        opened.push(`${formatAddress(address)} ${token ?? "none"}`);
        return {
          address,
          location: { kind: "deployment", url: "https://skillcdn.test" },
          mount: async () => mountOf(address),
          skill: nothing,
          file: nothing,
          rows: nothing,
          code: nothing,
          browse: nothing,
          find: nothing,
        };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source },
      packConnector: { connect: async () => started(), claim: async () => connected },
    });
    const on = apiOf(served);
    const owner = await served.signIn("alice");
    const patch = (skillsAddress: string | null) =>
      on.sendAs(restProjectSchema, owner, "PATCH", IN, { skillsAddress }, 200);
    const readsWith = async () => {
      opened.length = 0;
      await on.get(owner, `${IN}/skills`);
      return [...new Set(opened)];
    };
    const before = await latestEventIn(owner);
    try {
      const set = await on.send(owner, "PUT", `${IN}/pack-token`, { token: "scdn_repo_given" });
      expect(set.status).toBe(200);
      // The organization's repository named by the project itself, then another ref of it: the
      // token is still the one the pack is read with.
      expect((await patch("/gh/acme/skills")).packToken).not.toBeNull();
      expect((await patch("/gh/acme/skills@main")).packToken).not.toBeNull();
      expect(await readsWith()).toEqual(["/gh/acme/skills@main scdn_repo_given"]);
      // A connection begun, then another repository named: neither the token nor the
      // connection goes with the project to it, and the feed says the token changed.
      expect((await connecting(served, owner)).status).toBe(201);
      expect((await patch("/gh/acme/other")).packToken).toBeNull();
      expect(await stateOf(standing(served, owner))).toEqual({
        status: "none",
      });
      expect(await readsWith()).toEqual(["/gh/acme/other none"]);
      const events = await on.readAs(restEventsSchema, owner, `${IN}/events?after=${before}`);
      expect(
        events.items
          .filter((event) => event.kind === "project.updated")
          .map((event) => (event.data as { readonly fields?: unknown }).fields),
      ).toEqual([
        ["packToken"],
        ["skillsAddress"],
        ["skillsAddress"],
        ["skillsAddress", "packToken"],
      ]);
    } finally {
      await patch(null);
    }
  });

  it("keeps no token tried or claimed for the repository the project named before the answer came", async () => {
    /** A step that waits where it is reached until it is opened. */
    const gate = () => {
      let open = (): void => undefined;
      let reached = (): void => undefined;
      const opened = new Promise<void>((resolve) => {
        open = resolve;
      });
      const arrived = new Promise<void>((resolve) => {
        reached = resolve;
      });
      return {
        arrived,
        open: () => open(),
        pass: async () => {
          reached();
          await opened;
        },
      };
    };
    const trying = gate();
    const claimed = gate();
    const nothing = async (): Promise<never> => {
      throw new PackError(404, "file.not_found", "Nothing at that path.");
    };
    const source: PackSource = {
      open(address, token): Pack {
        return {
          address,
          location: { kind: "deployment", url: "https://skillcdn.test" },
          mount: async () => {
            if (token === "scdn_repo_slow") {
              await trying.pass();
            }
            return mountOf(address);
          },
          skill: nothing,
          file: nothing,
          rows: nothing,
          code: nothing,
          browse: nothing,
          find: nothing,
        };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      skills: { address: "/gh/Acme/skills", source },
      packConnector: {
        connect: async () => started(),
        claim: async () => {
          await claimed.pass();
          return connected;
        },
      },
    });
    const on = apiOf(served);
    const owner = await served.signIn("alice");
    const patch = (skillsAddress: string | null) =>
      on.sendAs(restProjectSchema, owner, "PATCH", IN, { skillsAddress }, 200);
    const held = async () => (await on.readAs(restProjectSchema, owner, IN)).packToken;
    try {
      // A token tried at the deployment while the address changes to another repository.
      const put = on.send(owner, "PUT", `${IN}/pack-token`, { token: "scdn_repo_slow" });
      await trying.arrived;
      await patch("/gh/acme/other");
      trying.open();
      const refused = await put;
      expect(refused.status).toBe(400);
      expect(await errorOf(refused)).toBe("project.pack_token_refused");
      expect(await held()).toBeNull();
      // A claim waiting on the deployment while the address changes again: the connection the
      // change ended keeps no token when the person's approval comes.
      expect((await connecting(served, owner)).status).toBe(201);
      const claim = claiming(served, owner);
      await claimed.arrived;
      await patch("/gh/acme/third");
      claimed.open();
      expect(await stateOf(claim)).toEqual({
        status: "ended",
        reason: "refused",
      });
      expect(await held()).toBeNull();
    } finally {
      trying.open();
      claimed.open();
      await patch(null);
    }
  });
});

describe("the workspace's SkillCDN token (ADR-0036)", () => {
  const tokens: (string | undefined)[] = [];
  const source: PackSource = {
    open(address, token): Pack {
      tokens.push(token);
      const nothing = (): never => {
        throw new PackError(404, "skill.not_found", "Nothing is read here.");
      };
      return {
        address,
        location: { kind: "deployment", url: "https://skillcdn.test" },
        async mount() {
          if (token === "scdn_repo_bad") {
            throw new PackError(401, "auth.invalid_token", "The token is no good here.");
          }
          return mountOf(address);
        },
        browse: nothing,
        find: nothing,
        skill: nothing,
        file: nothing,
        rows: nothing,
        code: nothing,
      };
    },
  };
  const token = (h: Harness, cookie: string, method: "PUT" | "DELETE", body?: unknown) =>
    apiOf(h).send(cookie, method, REST_ROUTES.workspacePackToken, body);
  const connecting = (h: Harness, cookie: string, method: "POST" | "DELETE" = "POST") =>
    apiOf(h).send(cookie, method, `${REST_ROUTES.workspacePackToken}/connect`);
  const standing = (h: Harness, cookie: string) =>
    apiOf(h).get(cookie, `${REST_ROUTES.workspacePackToken}/connect`);
  const claiming = (h: Harness, cookie: string) =>
    apiOf(h).send(cookie, "POST", `${REST_ROUTES.workspacePackToken}/connect/claim`);
  /** Where the connection stands, as an answer of either says it. */
  const stateOf = async (answer: Promise<Response>) =>
    restWorkspacePackConnectSchema.parse(await (await answer).json());
  const soon = () => new Date(Date.now() + 600_000).toISOString();

  it("is set and taken away by an administrator, and reads the organization's pack for a project with no address and no token of its own", async () => {
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
      skills: { address: "/gh/Acme/skills", source },
    });
    const on = apiOf(served);
    const admin = await served.signIn("alice");
    const member = await served.signIn("bob");
    try {
      expect((await token(served, member, "PUT", { token: "scdn_repo_fine" })).status).toBe(403);
      expect((await token(served, member, "DELETE")).status).toBe(403);
      const bad = await token(served, admin, "PUT", { token: "scdn_repo_bad" });
      expect(bad.status).toBe(400);
      expect(await errorOf(bad)).toBe("workspace.pack_token_refused");
      const set = await token(served, admin, "PUT", { token: "scdn_repo_fine" });
      expect(set.status).toBe(200);
      const shown = await set.text();
      expect(shown).not.toContain("scdn_repo");
      expect(restWorkspaceSchema.parse(JSON.parse(shown)).skills.packToken?.setAt).toEqual(
        expect.any(String),
      );
      const me = await on.readAs(restMeSchema, member, REST_ROUTES.me);
      expect(me.workspace.skills.packToken).not.toBeNull();

      // A project that names no address reads the organization's pack with the workspace's
      // token; one with an address of its own reads with none; one with a token of its own, with that.
      await served.project(admin, { key: "ws-token-org", name: "On the organization's pack" });
      await served.project(admin, {
        key: "ws-token-own",
        name: "On a pack of its own",
        skillsAddress: "/gh/acme/other",
      });
      tokens.length = 0;
      await on.get(admin, projectPath("ws-token-org", "skills"));
      expect(tokens).toEqual(["scdn_repo_fine"]);
      tokens.length = 0;
      await on.get(admin, projectPath("ws-token-own", "skills"));
      expect(tokens).toEqual([undefined]);
      expect(
        (
          await on.send(admin, "PUT", `${projectPath("ws-token-org")}/pack-token`, {
            token: "scdn_repo_project",
          })
        ).status,
      ).toBe(200);
      tokens.length = 0;
      await on.get(admin, projectPath("ws-token-org", "skills"));
      expect(tokens).toEqual(["scdn_repo_project"]);

      const removed = await token(served, admin, "DELETE");
      expect(restWorkspaceSchema.parse(await removed.json()).skills.packToken).toBeNull();
      // Taking away what is not there writes nothing, and is no error.
      expect((await token(served, admin, "DELETE")).status).toBe(200);
    } finally {
      await token(served, admin, "DELETE");
    }
  });

  it("is connected with a code an administrator approves at the deployment, as a project's is", async () => {
    let claims = 0;
    const connector: PackConnector = {
      async connect(address, agent) {
        expect(formatAddress(address)).toBe("/gh/acme/skills");
        expect(agent).toBe("Acme Console");
        return {
          code: "WXYZ-1234",
          url: "https://skillcdn.test/connect/WXYZ-1234",
          secret: "scdn_cx_workspace",
          expiresAt: soon(),
          intervalSeconds: 1,
        };
      },
      async claim(secret) {
        expect(secret).toBe("scdn_cx_workspace");
        claims += 1;
        return claims < 2
          ? { status: "pending", expiresAt: soon() }
          : {
              status: "connected",
              token: "scdn_repo_connected",
              item: {
                id: "token-2",
                address: "/gh/acme/skills",
                label: "Acme Console",
                createdAt: soon(),
                expiresAt: soon(),
                lastUsedAt: null,
              },
            };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
      skills: { address: "/gh/Acme/skills", source },
      packConnector: connector,
    });
    const admin = await served.signIn("alice");
    const member = await served.signIn("bob");
    try {
      expect((await connecting(served, member)).status).toBe(403);
      expect((await standing(served, member)).status).toBe(403);
      expect((await claiming(served, member)).status).toBe(403);
      expect(await stateOf(standing(served, admin))).toEqual({ status: "none" });
      const begun = await connecting(served, admin);
      expect(begun.status).toBe(201);
      const shown = await begun.text();
      expect(shown).not.toContain("scdn_cx");
      expect(restPackConnectStartedSchema.parse(JSON.parse(shown))).toMatchObject({
        code: "WXYZ-1234",
        intervalSeconds: 1,
      });
      expect(await stateOf(standing(served, admin))).toMatchObject({
        status: "pending",
        code: "WXYZ-1234",
      });
      expect(await stateOf(claiming(served, admin))).toMatchObject({
        status: "pending",
        code: "WXYZ-1234",
      });
      const done = await claiming(served, admin);
      const body = await done.text();
      expect(body).not.toContain("scdn_repo");
      const state = restWorkspacePackConnectSchema.parse(JSON.parse(body));
      expect(state.status).toBe("connected");
      if (state.status === "connected") {
        expect(state.workspace.skills.packToken?.setAt).toEqual(expect.any(String));
      }
      expect(await stateOf(standing(served, admin))).toEqual({ status: "none" });
      // Given up before anyone approved: nothing stands.
      expect((await connecting(served, admin)).status).toBe(201);
      expect((await connecting(served, admin, "DELETE")).status).toBe(204);
      expect(await stateOf(standing(served, admin))).toEqual({ status: "none" });
    } finally {
      await token(served, admin, "DELETE");
    }
  });

  it("is connected to nothing where no pack is named, and nor is a project's", async () => {
    const unasked = () => Promise.reject(new Error("no deployment is asked"));
    const alone = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
      packConnector: { connect: unasked, claim: unasked },
    });
    const admin = await alone.signIn("alice");
    for (const [at, code] of [
      [REST_ROUTES.workspacePackToken, "workspace.pack_connect_refused"],
      [`${IN}/pack-token`, "project.pack_connect_refused"],
    ] as const) {
      const refused = await apiOf(alone).send(admin, "POST", `${at}/connect`);
      expect(`${refused.status} ${await errorOf(refused)}`).toBe(`400 ${code}`);
    }
  });
});
