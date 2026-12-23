import {
  ADDED_RULES_HEADING,
  CONSOLE_RULES,
  fillRules,
  MAX_RULES_LENGTH,
  MAX_URL_LENGTH,
  projectPath,
  REST_ROUTES,
  restDecisionSchema,
  restDocumentSchema,
  restDocumentsSchema,
  restEventsSchema,
  restProjectRulesSchema,
  restRulesSchema,
  restTokenCreatedSchema,
  restVersionSchema,
  restVersionsSchema,
  rulesPath,
  rulesWith,
} from "@skillcdn/console/api";
import { beforeAll, describe, expect, it } from "vitest";
import type { PictureSource } from "./ports/picture-source.js";
import { apiOf, bearer, boardOf, errorOf, formOf, workIn } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { createHarness, type Harness } from "./testing/harness.js";

// The pages of a project, the rules, which are pages, and the pictures from elsewhere a page
// shows, over the REST API, every answer parsed with the package's schemas. The describes share
// one database and run in order. Needs PostgreSQL.

const h = boardOf(process.env.TEST_DATABASE_URL, { providers: [createFixtureProvider()] });
const { get, send, readAs, sendAs } = apiOf(h);
let alice: string;
let bob: string;

/** The project the board's tests work in, open to the workspace, under its key. */
const IN = projectPath("web");
const { createTask } = workIn(h, IN);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  await h.project(alice, { key: "web", name: "The web app", visibility: "workspace" });
  // And one of Alice's alone.
  await h.project(alice, { key: "docs", name: "The docs", visibility: "private" });
});

describe("documents", () => {
  const DOC = `${IN}/docs`;
  const at = (path: string) => `${DOC}/${encodeURIComponent(path)}`;
  const write = async (cookie: string, path: string, body: unknown, status = 201) => {
    const response = await send(cookie, "PUT", at(path), body);
    expect(response.status, await response.clone().text()).toBe(status);
    return restDocumentSchema.parse(await response.json());
  };
  const read = async (cookie: string, path: string) =>
    await readAs(restDocumentSchema, cookie, at(path));
  const listing = async (cookie: string, query = "") =>
    await readAs(restDocumentsSchema, cookie, `${DOC}${query}`);

  it("are written at a path, versioned on every write, listed by folder, found by words, and read as the schema says", async () => {
    const first = await write(alice, "guides/onboarding", {
      title: "  Onboarding  ",
      body: "# Welcome\n\nSee [the setup](guides/setup) and [the plan](plan).",
    });
    expect(first).toMatchObject({
      path: "guides/onboarding",
      title: "Onboarding",
      version: 1,
      agent: null,
      archivedAt: null,
      links: [
        { path: "guides/setup", title: null },
        { path: "plan", title: null },
      ],
      backlinks: [],
      files: [],
    });
    expect(first.updatedBy.login).toBe("Alice");
    expect(first.createdBy.login).toBe("Alice");
    // The same page written again is no version.
    const same = await write(
      alice,
      "guides/onboarding",
      { title: "Onboarding", body: first.body },
      200,
    );
    expect(same.version).toBe(1);
    // A member of the workspace writes the next version; the links follow the text.
    const second = await write(
      bob,
      "guides/onboarding",
      { title: "Onboarding", body: "# Welcome\n\nSee [the plan](plan) only.", baseVersion: 1 },
      200,
    );
    expect(second.version).toBe(2);
    expect(second.updatedBy.login).toBe("bob");
    expect(second.links).toEqual([{ path: "plan", title: null }]);
    // A write from a version the page has moved on from is refused.
    const stale = await send(alice, "PUT", at("guides/onboarding"), {
      title: "Onboarding",
      body: "older",
      baseVersion: 1,
    });
    expect(stale.status).toBe(409);
    expect(await errorOf(stale)).toBe("document.conflict");
    // Written from no page, a page that stands there is left as it is, whatever is sent; and
    // one is written where none does. The plan links back: both pages say so.
    const over = await send(alice, "PUT", at("guides/onboarding"), {
      title: "Onboarding",
      body: second.body,
      baseVersion: 0,
    });
    expect(over.status).toBe(409);
    expect(await errorOf(over)).toBe("document.conflict");
    expect(await read(alice, "guides/onboarding")).toMatchObject({ version: 2 });
    const plan = await write(alice, "plan", {
      title: "The plan",
      body: "Start with [onboarding](guides/onboarding).",
      baseVersion: 0,
    });
    expect(plan.backlinks).toEqual([
      {
        kind: "document",
        id: first.id,
        path: "guides/onboarding",
        number: null,
        title: "Onboarding",
      },
    ]);
    const onboarding = await read(bob, "guides/onboarding");
    expect(onboarding.links).toEqual([{ path: "plan", title: "The plan" }]);
    expect(onboarding.backlinks).toEqual([
      { kind: "document", id: plan.id, path: "plan", number: null, title: "The plan" },
    ]);
    // The folders: the root has the plan and the guides; the guides hold the onboarding.
    const root = await listing(bob);
    expect(root.folder).toBe("");
    expect(root.folders).toEqual(["guides"]);
    expect(root.items.map((item) => item.path)).toEqual(["plan"]);
    expect(root.items[0]).toMatchObject({ title: "The plan", version: 1 });
    expect(JSON.stringify(root)).not.toContain("Start with");
    const guides = await listing(bob, "?folder=guides");
    expect(guides.folders).toEqual([]);
    expect(guides.items.map((item) => item.path)).toEqual(["guides/onboarding"]);
    expect((await listing(bob, "?folder=nowhere")).items).toEqual([]);
    expect((await get(bob, `${DOC}?folder=/bad`)).status).toBe(400);
    // The words find the page; the folder is not looked at then.
    const found = await listing(bob, "?q=welcome&folder=nowhere");
    expect(found.items.map((item) => item.path)).toEqual(["guides/onboarding"]);
    expect((await listing(bob, "?q=onboard")).items.map((item) => item.path)).toEqual([
      "guides/onboarding",
    ]);
    expect((await listing(bob, "?q=nothing-of-the-sort")).items).toEqual([]);
    // The versions, newest first, each as it was.
    const versions = await readAs(restVersionsSchema, bob, `${at("guides/onboarding")}/versions`);
    expect(versions.items.map((version) => version.number)).toEqual([2, 1]);
    expect(versions.items[1]?.author.login).toBe("Alice");
    const original = await readAs(restVersionSchema, bob, `${at("guides/onboarding")}/versions/1`);
    expect(original.body).toContain("guides/setup");
    const missing = await get(bob, `${at("guides/onboarding")}/versions/9`);
    expect(missing.status).toBe(404);
    expect(await errorOf(missing)).toBe("document.version_not_found");
    const nowhere = await get(bob, `${at("nowhere/here")}/versions`);
    expect(await errorOf(nowhere)).toBe("document.not_found");
    // Everything that happened to the page.
    const history = await readAs(restEventsSchema, bob, `${IN}/events?document=${first.id}`);
    expect(history.items.map((event) => event.kind)).toEqual([
      "document.written",
      "document.written",
    ]);
    expect(history.items[1]).toMatchObject({
      documentId: first.id,
      data: { path: "guides/onboarding", title: "Onboarding", version: 2 },
    });
    expect(history.items[1]?.actor?.login).toBe("bob");
  });

  it("link both ways from tasks and decisions, and grow a decision into a record", async () => {
    const task = await createTask(alice, {
      title: "Read the guide",
      body: "Start with [onboarding](guides/onboarding).",
    });
    expect((await read(alice, "guides/onboarding")).backlinks).toContainEqual({
      kind: "task",
      id: task.id,
      path: null,
      number: task.number,
      title: "Read the guide",
    });
    const decision = await sendAs(
      restDecisionSchema,
      alice,
      "POST",
      `${IN}/decisions`,
      {
        question: "Keep the guide?",
        body: "It is at [onboarding](guides/onboarding).",
        options: [{ label: "Keep it" }, { label: "Drop it" }],
      },
      201,
    );
    expect(decision.outcome).toBeNull();
    expect((await read(alice, "guides/onboarding")).backlinks).toContainEqual({
      kind: "decision",
      id: decision.id,
      path: null,
      number: null,
      title: "Keep the guide?",
    });
    // The record grows: what followed, by anyone who works in the project, with its links.
    expect(
      (
        await sendAs(
          restDecisionSchema,
          bob,
          "PATCH",
          `${IN}/decisions/${decision.id}`,
          {
            outcome: "We kept it and wrote [the plan](plan) down.",
          },
          200,
        )
      ).outcome,
    ).toBe("We kept it and wrote [the plan](plan) down.");
    expect((await read(alice, "plan")).backlinks).toContainEqual({
      kind: "decision",
      id: decision.id,
      path: null,
      number: null,
      title: "Keep the guide?",
    });
    const nothing = await send(bob, "PATCH", `${IN}/decisions/${decision.id}`, {});
    expect(nothing.status).toBe(200);
    const record = await readAs(restEventsSchema, bob, `${IN}/events?decision=${decision.id}`);
    expect(record.items.map((event) => event.kind)).toEqual([
      "decision.raised",
      "decision.updated",
    ]);
    expect(record.items[1]?.data).toMatchObject({
      question: "Keep the guide?",
      fields: ["outcome"],
    });
    // A link taken out of a task's body is gone from the page.
    const changed = await send(alice, "PATCH", `${IN}/tasks/${task.id}`, { body: "No links now." });
    expect(changed.status).toBe(200);
    expect(
      (await read(alice, "guides/onboarding")).backlinks.some(
        (backlink) => backlink.kind === "task",
      ),
    ).toBe(false);
  });

  it("are archived rather than deleted, kept out of the folders and the search, readable, and restored", async () => {
    const archived = await sendAs(
      restDocumentSchema,
      alice,
      "POST",
      `${at("plan")}/archive`,
      undefined,
      200,
    );
    expect(archived.archivedAt).not.toBeNull();
    expect((await listing(bob)).items.map((item) => item.path)).toEqual([]);
    expect((await listing(bob, "?archived=true")).items.map((item) => item.path)).toEqual(["plan"]);
    expect((await listing(bob, "?q=onboarding")).items.map((item) => item.path)).toEqual([
      "guides/onboarding",
    ]);
    expect((await read(bob, "plan")).archivedAt).not.toBeNull();
    const refused = await send(alice, "PUT", at("plan"), { title: "The plan", body: "changed" });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toBe("document.archived");
    // The link to an archived page still says where it leads.
    expect((await read(bob, "guides/onboarding")).links).toEqual([
      { path: "plan", title: "The plan" },
    ]);
    expect(
      (await sendAs(restDocumentSchema, alice, "POST", `${at("plan")}/archive`)).archivedAt,
    ).toEqual(archived.archivedAt);
    expect(
      (await sendAs(restDocumentSchema, bob, "POST", `${at("plan")}/restore`)).archivedAt,
    ).toBeNull();
    expect((await listing(bob)).items.map((item) => item.path)).toEqual(["plan"]);
    const history = await readAs(restEventsSchema, bob, `${IN}/events?document=${archived.id}`);
    expect(history.items.map((event) => event.kind)).toEqual([
      "document.written",
      "document.archived",
      "document.restored",
    ]);
  });

  it("take files, kept under their hash and read back under a policy that runs nothing", async () => {
    const form = formOf({ label: "the notes" }, [
      { name: "notes.md", type: "text/markdown", bytes: "# Notes\n" },
    ]);
    const document = await sendAs(
      restDocumentSchema,
      alice,
      "POST",
      `${at("plan")}/files`,
      form,
      201,
    );
    expect(document.files).toHaveLength(1);
    const [file] = document.files;
    expect(file).toMatchObject({
      label: "the notes",
      file: { name: "notes.md", size: 8, contentType: "text/markdown" },
      agent: null,
    });
    expect(file?.addedBy.login).toBe("Alice");
    const bytes = await get(bob, `${at("plan")}/files/${file?.id}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(bytes.headers.get("content-disposition")).toContain("inline");
    expect(bytes.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(await bytes.text()).toBe("# Notes\n");
    const wrong = await get(bob, `${at("guides/onboarding")}/files/${file?.id}`);
    expect(wrong.status).toBe(404);
    expect(await errorOf(wrong)).toBe("file.not_found");
    const nowhere = await send(alice, "POST", `${at("nowhere")}/files`, form);
    expect(nowhere.status).toBe(404);
    const history = await readAs(restEventsSchema, bob, `${IN}/events?document=${document.id}`);
    expect(history.items.at(-1)).toMatchObject({
      kind: "document.file_attached",
      data: { path: "plan", title: "The plan", label: "the notes" },
    });
  });

  it("refuse a path that is not one, are not found where the project is not, and name the agent that wrote", async () => {
    const odd = await send(alice, "PUT", `${DOC}/Bad%20Path`, { title: "Odd", body: "" });
    expect(odd.status).toBe(400);
    expect(await errorOf(odd)).toBe("document.invalid_path");
    expect((await get(alice, `${DOC}/Bad`)).status).toBe(404);
    expect((await get(alice, at("nowhere/at/all"))).status).toBe(404);
    expect((await h.request(at("plan"))).status).toBe(401);
    // Bob may not see Alice's private project: its pages are not found, whatever is asked.
    expect((await get(bob, `${projectPath("docs")}/docs`)).status).toBe(404);
    expect(await errorOf(await get(bob, `${projectPath("docs")}/docs`))).toBe("project.not_found");
    // An agent writes as its person, and the page and the feed name it.
    const { token, secret } = await sendAs(
      restTokenCreatedSchema,
      alice,
      "POST",
      REST_ROUTES.tokens,
      { name: "the writer" },
    );
    const page = await sendAs(
      restDocumentSchema,
      bearer(secret),
      "PUT",
      at("notes/from-the-agent"),
      { title: "From the agent", body: "Written mid-run." },
      201,
    );
    expect(page.agent).toBe("the writer");
    expect(page.updatedBy.login).toBe("Alice");
    const history = await readAs(restEventsSchema, alice, `${IN}/events?document=${page.id}`);
    expect(history.items[0]).toMatchObject({ kind: "document.written", agent: "the writer" });
    // The token goes, so that the tokens' own tests find what they expect.
    const gone = await send(alice, "DELETE", `${REST_ROUTES.tokens}/${token.id}`);
    expect(gone.status).toBe(204);
  });
});

describe("pictures from elsewhere (ADR-0048)", () => {
  const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  it("are fetched by the console for whoever is signed in, kept, and refused where the console never fetches from", async () => {
    const fetched: string[] = [];
    const source: PictureSource = {
      async fetch(request) {
        fetched.push(request.url);
        if (request.url.endsWith("inside.png")) {
          return { kind: "refused", reason: "private_address" };
        }
        if (request.url.endsWith("gone.png")) {
          return { kind: "refused", reason: "upstream" };
        }
        return {
          kind: "picture",
          bytes: PNG,
          contentType: "image/png",
          etag: '"v1"',
          lastModified: undefined,
        };
      },
    };
    const served = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      pictures: source,
    });
    const on = apiOf(served);
    const at = (src: string) => `${REST_ROUTES.pictures}?src=${encodeURIComponent(src)}`;
    expect((await on.get({}, at("https://img.example/x.png"))).status).toBe(401);
    for (const bad of [
      "http://img.example/x.png",
      "https://u:p@img.example/x.png",
      "https://img.example:8443/x.png",
      "",
      `https://img.example/${"x".repeat(MAX_URL_LENGTH)}`,
    ]) {
      const refused = await on.get(alice, at(bad));
      expect(refused.status, bad).toBe(400);
      expect(await errorOf(refused)).toBe("request.invalid");
    }
    const shown = await on.get(alice, at("https://img.example/x.png"));
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-type")).toBe("image/png");
    expect(shown.headers.get("cache-control")).toBe("private, max-age=86400");
    expect(shown.headers.get("content-security-policy")).toContain("sandbox");
    expect(shown.headers.get("x-content-type-options")).toBe("nosniff");
    const etag = shown.headers.get("etag") ?? "";
    expect(etag).toMatch(/^"[0-9a-f]{64}"$/);
    expect(new Uint8Array(await shown.arrayBuffer())).toEqual(PNG);
    // Kept: a second look fetches nothing, and a browser that holds the picture is told so.
    const again = await on.get(
      { cookie: alice, "if-none-match": etag },
      at("https://img.example/x.png"),
    );
    expect(again.status).toBe(304);
    expect(fetched).toEqual(["https://img.example/x.png"]);
    const inside = await on.get(alice, at("https://inside.example/inside.png"));
    expect(inside.status).toBe(403);
    expect(await errorOf(inside)).toBe("picture.refused");
    const gone = await on.get(alice, at("https://img.example/gone.png"));
    expect(gone.status).toBe(502);
    expect(await errorOf(gone)).toBe("picture.unavailable");
    expect(gone.headers.get("cache-control")).toBe("no-store");
  });
});

describe("the rules", () => {
  const RULES = REST_ROUTES.rules;
  const as = (
    cookie: string,
    method: "PUT" | "POST",
    path: string,
    body?: unknown,
    harness: Harness = h,
  ) => apiOf(harness).send(cookie, method, path, body);
  const rulesOf = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(200);
    return restRulesSchema.parse(await response.json());
  };

  it("are the console's, which always hold, with what an administrator adds for the organization: written, versioned, put away and written again (ADR-0120)", async () => {
    const named = createHarness(h.testDatabase, {
      providers: [createFixtureProvider()],
      admins: ["alice"],
    });
    const on = apiOf(named);
    const admin = await named.signIn("alice");
    // Bob was taken out and back in above, which ended his session: a new one.
    const bob = await h.signIn("bob");
    expect((await h.request(RULES)).status).toBe(401);
    // Nothing added: the console's rules, whole in `body` and apart in `own`. With the rules,
    // the plugins the person may use: none, since this console has none.
    expect(await rulesOf(await get(bob, RULES))).toEqual({
      source: "reference",
      body: CONSOLE_RULES,
      page: null,
      plugins: [],
      own: CONSOLE_RULES,
      added: null,
    });
    expect(await readAs(restVersionsSchema, bob, rulesPath("versions"))).toEqual({
      items: [],
    });
    // A member may not add to them, nor put what is added away.
    const refused = await as(bob, "PUT", RULES, { body: "Ours." });
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toBe("auth.forbidden");
    expect((await as(bob, "POST", rulesPath("archive"))).status).toBe(403);
    // The console's rules sent back as they are add nothing, and write nothing.
    const same = await rulesOf(
      await as(admin, "PUT", RULES, { body: `${CONSOLE_RULES}\n` }, named),
    );
    expect(same).toMatchObject({ source: "reference", page: null, added: null });
    // An administrator writes what the organization adds, and the workspace's own feed says so.
    const written = await rulesOf(
      await as(admin, "PUT", RULES, { body: "Ask first.", baseVersion: 0 }, named),
    );
    expect(written).toMatchObject({
      source: "written",
      page: { path: "rules", title: "Rules", version: 1, agent: null, archivedAt: null },
      own: CONSOLE_RULES,
      added: { body: "Ask first.", page: { path: "rules", version: 1 } },
    });
    // The whole: the console's rules, then the addition under a heading of its own.
    expect(written.body).toBe(
      `${CONSOLE_RULES.trimEnd()}\n\n${ADDED_RULES_HEADING}\n\nAsk first.\n`,
    );
    const feed = await on.readAs(restEventsSchema, admin, `${REST_ROUTES.events}?after=0`);
    expect(feed.items.at(-1)).toMatchObject({
      kind: "document.written",
      projectId: null,
      data: { path: "rules", title: "Rules", version: 1 },
    });
    // Everyone reads both.
    expect(await rulesOf(await get(bob, RULES))).toMatchObject({
      source: "written",
      body: rulesWith("Ask first."),
      page: { path: "rules", version: 1 },
    });
    // A write from a version the additions have moved on from is refused.
    const stale = await as(admin, "PUT", RULES, { body: "Older.", baseVersion: 3 }, named);
    expect(await errorOf(stale)).toBe("document.conflict");
    const over = await as(admin, "PUT", RULES, { body: "Another's first.", baseVersion: 0 }, named);
    expect(await errorOf(over)).toBe("document.conflict");
    // Someone sends the whole back, changed: what follows the console's rules is what is
    // added, and the console's rules are copied nowhere.
    const next = await rulesOf(
      await as(
        admin,
        "PUT",
        RULES,
        { body: rulesWith("Ask first, always."), baseVersion: 1 },
        named,
      ),
    );
    expect(next.page?.version).toBe(2);
    expect(next.added?.body).toBe("Ask first, always.");
    expect(next.body).toBe(rulesWith("Ask first, always."));
    const versions = await readAs(restVersionsSchema, bob, rulesPath("versions"));
    expect(versions.items.map((version) => version.number)).toEqual([2, 1]);
    // Put away, the console's rules stand alone, and again changes nothing; added again, the page comes back.
    expect(
      await rulesOf(await as(admin, "POST", rulesPath("archive"), undefined, named)),
    ).toMatchObject({ source: "reference", body: CONSOLE_RULES, page: null, added: null });
    expect(
      await rulesOf(await as(admin, "POST", rulesPath("archive"), undefined, named)),
    ).toMatchObject({ source: "reference" });
    // What was put away stands for nothing: the first addition is written from none.
    const back = await rulesOf(
      await as(admin, "PUT", RULES, { body: "# Ours again", baseVersion: 0 }, named),
    );
    expect(back.page).toMatchObject({ version: 3, archivedAt: null });
    // The console's rules alone, sent as the whole, add nothing: what was added is put away,
    // where it is what the writer read, as any write is.
    for (const baseVersion of [2, 0]) {
      const unread = await as(admin, "PUT", RULES, { body: CONSOLE_RULES, baseVersion }, named);
      expect(await errorOf(unread)).toBe("document.conflict");
    }
    expect((await rulesOf(await get(bob, RULES))).added?.body).toBe("# Ours again");
    const reset = await rulesOf(
      await as(admin, "PUT", RULES, { body: CONSOLE_RULES, baseVersion: 3 }, named),
    );
    expect(reset).toMatchObject({ source: "reference", page: null, added: null });
    const after = await on.readAs(restEventsSchema, admin, `${REST_ROUTES.events}?after=0`);
    expect(after.items.at(-1)).toMatchObject({ kind: "document.archived", projectId: null });
    // Added once more, for what follows, as the whole sent back: as `console rules` printed it
    // for a person who reads Korean, from a file that ends its lines with a carriage return.
    // The page comes back again, with what was added alone on it.
    const printed = fillRules(rulesWith("# Ours again"), "ko").split("\n").join("\r\n");
    expect(printed).not.toContain(CONSOLE_RULES.trim());
    const once = await rulesOf(await as(admin, "PUT", RULES, { body: printed }, named));
    expect(once.page).toMatchObject({ version: 4, archivedAt: null });
    expect(once.added?.body).toBe("# Ours again");
    // Kept short.
    const long = await as(admin, "PUT", RULES, { body: "x".repeat(MAX_RULES_LENGTH + 1) }, named);
    expect(long.status).toBe(400);
    expect(await errorOf(long)).toBe("request.invalid");
  });

  it("add a project's own, written as the page rules by an owner, read with the workspace's by whoever may see the project, and kept out of the folders", async () => {
    const at = `${IN}/rules`;
    const page = `${IN}/docs/rules`;
    const bob = await h.signIn("bob");
    const alice = await h.signIn("alice");
    const start = await readAs(restProjectRulesSchema, bob, at);
    expect(start.project).toEqual({ source: "none", body: null, page: null });
    // The workspace's half is the whole, with its parts apart, as the workspace's own answer is.
    expect(start.workspace.body).toBe(rulesWith("# Ours again"));
    expect(start.workspace).toMatchObject({ own: CONSOLE_RULES, added: { body: "# Ours again" } });
    // A member of the project may not write them.
    const refused = await as(bob, "PUT", page, { title: "Whatever", body: "# No" });
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toBe("auth.forbidden");
    // The owner writes them, under the one title whatever was said, with the links the page makes.
    const written = restDocumentSchema.parse(
      await (
        await as(alice, "PUT", page, {
          title: "Whatever",
          body: "# Rules of web\n\nSee [the setup](guides/setup) first.",
        })
      ).json(),
    );
    expect(written).toMatchObject({
      path: "rules",
      title: "Rules",
      version: 1,
      links: [{ path: "guides/setup", title: null }],
    });
    const both = await readAs(restProjectRulesSchema, bob, at);
    expect(both.project).toMatchObject({
      source: "written",
      body: written.body,
      page: { path: "rules", version: 1 },
    });
    // The project's configuration, not its knowledge: in no folder, found by no words, readable at its path.
    const root = await readAs(restDocumentsSchema, bob, `${IN}/docs`);
    expect(root.items.map((item) => item.path)).not.toContain("rules");
    const found = await readAs(restDocumentsSchema, bob, `${IN}/docs?q=setup`);
    expect(found.items.map((item) => item.path)).not.toContain("rules");
    expect((await get(bob, page)).status).toBe(200);
    // Kept short; put away by the owner alone, and the project adds none again; written again, the page comes back.
    const long = await as(alice, "PUT", page, {
      title: "Rules",
      body: "x".repeat(MAX_RULES_LENGTH + 1),
    });
    expect(long.status).toBe(400);
    expect((await as(bob, "POST", `${page}/archive`)).status).toBe(403);
    expect((await as(alice, "POST", `${page}/archive`)).status).toBe(200);
    expect((await readAs(restProjectRulesSchema, bob, at)).project.source).toBe("none");
    const back = restDocumentSchema.parse(
      await (await as(alice, "PUT", page, { title: "Rules", body: "# Back" })).json(),
    );
    expect(back).toMatchObject({ version: 2, archivedAt: null });
    // A project the asker may not see has no rules to show.
    expect((await get(bob, `${projectPath("docs")}/rules`)).status).toBe(404);
  });
});
