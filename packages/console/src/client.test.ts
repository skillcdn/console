import { describe, expect, it } from "vitest";
import { rollAvatar } from "./avatar.js";
import { ApiError, createClient, type FetchLike } from "./client.js";
import { PERSON_HEADER } from "./routes.js";
import { restRunBriefSchema } from "./schemas.js";
import { aDecision, aProject, aRun, aTask, person, WHEN } from "./testing/fixtures.js";

const PERSON = person();
const PROJECT = aProject();

/** A fetch that answers from a table of routes and remembers what it was sent. */
function fakeFetch(answers: Record<string, { status?: number; body?: unknown }>) {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const send: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const key = `${init?.method ?? "GET"} ${url}`;
    const answer = answers[key];
    if (answer === undefined) {
      return new Response(JSON.stringify({ error: { code: "not_found", message: "Nothing." } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
      status: answer.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  };
  return { send, calls };
}

/** A client whose every read is answered the same two bytes, under the headers given. */
function answering(headers: Record<string, string>) {
  const asked: string[] = [];
  const send: FetchLike = async (url) => {
    asked.push(url);
    return new Response(new Uint8Array([1, 2]), { headers });
  };
  return { client: createClient({ baseUrl: "https://console.test", fetch: send }), asked };
}

describe("createClient", () => {
  it("asks under the base URL, parses the answer, and sends the cookie along", async () => {
    const { send, calls } = fakeFetch({
      "GET https://console.test/api/v1/me": {
        body: {
          workspace: {
            name: "Acme",
            tokenDaysAtMost: null,
            skills: { source: "https://skillcdn.ai", address: null },
            language: null,
          },
          language: null,
          person: PERSON,
          agent: null,
          session: null,
          home: null,
          decisions: { waiting: 0 },
          notifications: { unread: 0 },
          signIn: [],
          console: { version: "0.1.18", clientRange: ">=0.1.18 <0.2.0" },
        },
      },
    });
    const client = createClient({ baseUrl: "https://console.test/", fetch: send });
    const me = await client.me();
    expect(me.person?.login).toBe("alice");
    expect(calls[0]?.init?.credentials).toBe("same-origin");
  });

  it("sends what changes as JSON, and names the project and the task in the path", async () => {
    const task = aTask();
    const plate = { tasks: [], closed: [], reviews: [] };
    const { send, calls } = fakeFetch({
      [`PATCH /api/v1/projects/web/tasks/${task.id}`]: { body: { ...task, state: "done" } },
      "GET /api/v1/projects/web/tasks?archived=false&open=true&category=engineering&worker=p&dueBy=2026-10-20&q=parser":
        {
          body: { more: false, items: [task], total: 1 },
        },
      "GET /api/v1/categories": { body: { more: false, items: [] } },
      "GET /api/v1/work": { body: { ...plate, decisions: [] } },
      [`GET /api/v1/people/${PERSON.id}/work`]: { body: plate },
      "DELETE /api/v1/categories/research": { status: 204 },
    });
    const client = createClient({ fetch: send });
    const updated = await client.project("web").updateTask(task.id, { state: "done" });
    expect(updated.state).toBe("done");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ state: "done" }));
    expect(new Headers(calls[0]?.init?.headers).get("content-type")).toBe("application/json");
    // The board narrowed: each filter a parameter, left out when not given.
    const narrowed = await client.project("web").tasks({
      open: true,
      category: "engineering",
      worker: "p",
      dueBy: "2026-10-20",
      archived: false,
      q: "parser",
    });
    expect(narrowed.items).toHaveLength(1);
    expect((await client.categories()).items).toEqual([]);
    expect(await client.work()).toEqual({ ...plate, decisions: [] });
    expect(await client.personWork(PERSON.id)).toEqual(plate);
    await client.removeCategory("research");
    expect(calls.at(-1)?.init?.method).toBe("DELETE");
  });

  it("asks for the lists in the brief form where it is asked to, and whole else", async () => {
    const { body, ...task } = aTask({ openRuns: 1 });
    const { reports, ...run } = aRun({ person: PERSON });
    const TASKS = "GET https://console.test/api/v1/projects/web/tasks?open=true&limit=5&brief=true";
    const RUNS = `GET https://console.test/api/v1/projects/web/runs?open=true&person=${PERSON.id}&brief=true`;
    // The brief form: no body, no report, the reports counted.
    const now = fakeFetch({
      [TASKS]: { body: { items: [task], more: false, total: 1 } },
      [RUNS]: { body: { items: [{ ...run, reportCount: 7 }], more: true } },
    });
    const brief = createClient({ baseUrl: "https://console.test", fetch: now.send }).project("web");
    expect(await brief.taskBriefs({ open: true, limit: 5 })).toEqual({
      items: [task],
      more: false,
      total: 1,
    });
    const counted = await brief.runBriefs({ open: true, person: PERSON.id });
    expect(counted.more).toBe(true);
    expect(counted.items.map((one) => one.reportCount)).toEqual([7]);
    expect(now.calls.map((call) => `GET ${call.url}`)).toEqual([TASKS, RUNS]);
    // A hostile count is refused as any answer out of shape.
    for (const reportCount of [-1, 1.5, "7", null]) {
      expect(restRunBriefSchema.safeParse({ ...run, reportCount }).success).toBe(false);
    }
    // The whole forms are asked for without the word.
    const plain = fakeFetch({
      "GET https://console.test/api/v1/projects/web/tasks?open=true": {
        body: { items: [{ ...task, body }], more: false, total: 1 },
      },
      "GET https://console.test/api/v1/projects/web/runs?open=true": {
        body: { items: [{ ...run, reports }], more: false },
      },
    });
    const full = createClient({ baseUrl: "https://console.test", fetch: plain.send }).project(
      "web",
    );
    expect((await full.tasks({ open: true })).items[0]?.body).toBe("");
    expect((await full.runs({ open: true })).items[0]?.reports).toEqual([]);
  });

  it("archives a project and restores it, and lists the archived (ADR-0193)", async () => {
    const archived = { ...PROJECT, archivedAt: "2026-12-01T09:00:00.000Z" };
    const { send, calls } = fakeFetch({
      "POST https://console.test/api/v1/projects/web/archive": { body: archived },
      "POST https://console.test/api/v1/projects/web/restore": { body: PROJECT },
      "GET https://console.test/api/v1/projects?archived=true": { body: { items: [archived] } },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    expect((await client.project("web").archive()).archivedAt).toBe("2026-12-01T09:00:00.000Z");
    expect(calls.at(-1)?.init?.method).toBe("POST");
    expect(calls.at(-1)?.init?.body).toBeUndefined();
    expect((await client.project("web").restore()).archivedAt).toBeNull();
    expect((await client.archivedProjects()).items).toEqual([archived]);
  });

  it("gives its own token up", async () => {
    const { send, calls } = fakeFetch({
      "DELETE https://console.test/api/v1/me/token": { status: 204 },
    });
    const client = createClient({ baseUrl: "https://console.test", token: "cns_t_x", fetch: send });
    await client.giveUpToken();
    expect(calls.at(-1)?.init?.method).toBe("DELETE");
    expect(calls.at(-1)?.url).toBe("https://console.test/api/v1/me/token");
  });

  it("carries why a plugin was ended with the error of the call that ended with it", async () => {
    const ended = { why: "memory", memoryMb: 256 };
    const { send } = fakeFetch({
      "GET /api/v1/projects/web/tasks?state=done": {
        status: 503,
        body: { error: { code: "plugin.unavailable", message: "the plugin was ended", ended } },
      },
    });
    await expect(
      createClient({ fetch: send }).project("web").tasks({ state: "done" }),
    ).rejects.toMatchObject({ code: "plugin.unavailable", ended });
  });

  it("carries a decision as it asks now with the refusal of an answer to what it asked before", async () => {
    const decision = aDecision({ body: "Ten seats.", revision: 2 });
    const { send } = fakeFetch({
      [`POST /api/v1/decisions/${decision.id}/answer`]: {
        status: 409,
        body: { error: { code: "decision.changed_meanwhile", message: "changed", decision } },
      },
    });
    await expect(
      createClient({ fetch: send }).answerDecision(decision.id, { option: "1", revision: 1 }),
    ).rejects.toMatchObject({ code: "decision.changed_meanwhile", decision });
  });

  it("turns an error body into an ApiError with its code", async () => {
    const { send } = fakeFetch({
      "GET /api/v1/projects/web/tasks?state=done": {
        status: 401,
        body: { error: { code: "auth.required", message: "Sign in to continue." } },
      },
    });
    const client = createClient({ fetch: send });
    await expect(client.project("web").tasks({ state: "done" })).rejects.toMatchObject({
      name: "ApiError",
      status: 401,
      code: "auth.required",
    });
  });

  it("carries when to ask again, where the console refused a request as one too many (ADR-0366)", async () => {
    const limited = (retryAfter: string | undefined, status = 429): FetchLike => {
      return async () =>
        new Response(
          JSON.stringify({ error: { code: "request.limited", message: "Too many requests." } }),
          {
            status,
            headers: {
              "content-type": "application/json",
              ...(retryAfter === undefined ? {} : { "retry-after": retryAfter }),
            },
          },
        );
    };
    const asked = (send: FetchLike) =>
      createClient({ baseUrl: "https://console.test", fetch: send }).me();
    await expect(asked(limited("7"))).rejects.toMatchObject({
      status: 429,
      code: "request.limited",
      retryAfter: 7,
    });
    // An hour at most, digits and nothing else, and of no other answer than this refusal.
    await expect(asked(limited("86400"))).rejects.toMatchObject({ retryAfter: 3600 });
    for (const said of [undefined, "soon", "-1", "1.5", "Wed, 21 Oct 2026 07:28:00 GMT"]) {
      await expect(asked(limited(said)), String(said)).rejects.toMatchObject({
        status: 429,
        retryAfter: undefined,
      });
    }
    await expect(asked(limited("7", 503))).rejects.toMatchObject({ retryAfter: undefined });
    // A file read and a stream of names say it as any other request does.
    const web = createClient({ baseUrl: "https://console.test", fetch: limited("9") }).project(
      "web",
    );
    await expect(web.readFile("f1")).rejects.toMatchObject({ status: 429, retryAfter: 9 });
  });

  it("says when the server could not be reached, and when it answered nonsense", async () => {
    const down = createClient({
      fetch: async () => {
        throw new TypeError("fetch failed");
      },
    });
    await expect(down.me()).rejects.toMatchObject({ status: 0, code: "network" });

    const odd = createClient({ fetch: async () => new Response("<html>", { status: 200 }) });
    await expect(odd.me()).rejects.toMatchObject({ code: "invalid_response" });
    const wrong = createClient({
      fetch: async () => new Response(JSON.stringify({ person: 1 }), { status: 200 }),
    });
    await expect(wrong.me()).rejects.toBeInstanceOf(ApiError);
  });

  it("sends nothing for a name an address reads as a step along its path", async () => {
    const asked: string[] = [];
    const client = createClient({
      baseUrl: "https://console.test",
      fetch: async (url, init) => {
        // As whatever sends the request reads the address: the document `..` of a project,
        // archived, is the project archived.
        asked.push(`${init?.method} ${new URL(url).pathname}`);
        return new Response("{}", { status: 500 });
      },
    });
    const heard: string[] = [];
    client.onWrite?.((write) => heard.push(write.path));
    const web = client.project("web");
    for (const ask of [
      () => web.archiveDocument(".."),
      () => web.document("."),
      () => web.readFile(".."),
      () => client.project("..").tasks(),
      () => client.plugin("leave").removeSecret(".."),
      () => client.removeSecret(".."),
      () => client.agent(".."),
    ]) {
      await expect(ask()).rejects.toMatchObject({ status: 400, code: "request.invalid" });
    }
    expect({ asked, heard }).toEqual({ asked: [], heard: [] });
    // A name with more to it is one, whatever it begins with.
    await expect(web.document("...")).rejects.toMatchObject({ status: 500 });
    await expect(web.document("../x")).rejects.toMatchObject({ status: 500 });
    expect(asked).toEqual([
      "GET /api/v1/projects/web/docs/...",
      "GET /api/v1/projects/web/docs/..%2Fx",
    ]);
  });

  it("hands on the character a text was refused for, where the console names one", async () => {
    const character = { codePoint: "U+200B", line: 2, at: 4 };
    const answers = [
      { error: { code: "request.invalid", message: "body: holds one", character } },
      { error: { code: "request.invalid", message: "body: is too long" } },
    ];
    const client = createClient({
      baseUrl: "https://console.test",
      fetch: async () => new Response(JSON.stringify(answers.shift()), { status: 400 }),
    });
    const ask = () => client.project("web").comment("1", { body: "x" });
    const [first, second] = [
      await ask().catch((error) => error),
      await ask().catch((error) => error),
    ];
    expect(first).toMatchObject({ status: 400, code: "request.invalid", character });
    expect(second).toMatchObject({ code: "request.invalid", message: "body: is too long" });
    expect(second.character).toBeUndefined();
  });

  it("names where the window hears what changes, and narrows a read of the feed and of the board", async () => {
    const { send, calls } = fakeFetch({
      "GET https://console.test/api/v1/projects/web/events?after=0&task=0199c4d8-0000-7000-8000-000000000010":
        { body: { items: [], more: false } },
      "GET https://console.test/api/v1/events?after=7": {
        body: { items: [], more: false },
      },
      "GET https://console.test/api/v1/projects/web/events?after=7&tasks=true": {
        body: { items: [], more: false, tasks: [] },
      },
      "GET https://console.test/api/v1/projects/web/tasks?before=40&through=true&limit=100": {
        body: { items: [], more: false, total: 0, through: 7 },
      },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    expect(client.changesUrl()).toBe("https://console.test/api/v1/changes");
    expect(client.changesUrl(90)).toBe("https://console.test/api/v1/changes?away=90");
    // An `EventSource` carries no header, so a page of a client with a token opens none.
    expect([client.streams, createClient({ token: "example" }).streams]).toEqual([true, false]);
    await client.project("web").events(0, { task: "0199c4d8-0000-7000-8000-000000000010" });
    await client.events(7);
    expect((await client.project("web").events(7, { tasks: true })).tasks).toEqual([]);
    expect(
      (await client.project("web").tasks({ before: 40, through: true, limit: 100 })).through,
    ).toBe(7);
    expect(calls.map((call) => call.url)).toEqual([
      "https://console.test/api/v1/projects/web/events?after=0&task=0199c4d8-0000-7000-8000-000000000010",
      "https://console.test/api/v1/events?after=7",
      "https://console.test/api/v1/projects/web/events?after=7&tasks=true",
      "https://console.test/api/v1/projects/web/tasks?before=40&through=true&limit=100",
    ]);
  });

  it("names a document by its path as one segment of the URL, with the ways to its versions and files", async () => {
    const document = {
      id: "0199c4d8-0000-7000-8000-000000000060",
      path: "guides/onboarding",
      title: "Onboarding",
      version: 1,
      updatedBy: PERSON,
      plugin: null,
      agent: null,
      archivedAt: "2026-10-10T10:00:00.000Z",
      createdAt: "2026-10-10T10:00:00.000Z",
      updatedAt: "2026-10-10T10:00:00.000Z",
      body: "",
      createdBy: PERSON,
      links: [],
      backlinks: [],
      files: [],
    };
    const { send, calls } = fakeFetch({
      "GET /api/v1/projects/web/docs?folder=guides": {
        body: { folder: "guides", folders: [], items: [] },
      },
      "GET /api/v1/projects/web/docs?q=onboarding&archived=true": {
        body: { folder: "", folders: [], items: [] },
      },
      "GET /api/v1/projects/web/docs/guides%2Fonboarding/versions/2": {
        body: {
          number: 2,
          title: "Onboarding",
          author: PERSON,
          agent: null,
          createdAt: "2026-10-10T10:00:00.000Z",
          body: "# Hi",
        },
      },
      "POST /api/v1/projects/web/docs/guides%2Fonboarding/archive": { body: document },
      "PUT /api/v1/projects/web/docs/plan": { status: 201, body: { ...document, path: "plan" } },
    });
    const project = createClient({ fetch: send }).project("web");
    await project.documents({ folder: "guides" });
    // Words given, the folder is not looked at.
    await project.documents({ q: "onboarding", archived: true, folder: "guides" });
    expect((await project.documentVersion("guides/onboarding", 2)).body).toBe("# Hi");
    expect((await project.archiveDocument("guides/onboarding")).archivedAt).not.toBeNull();
    await project.writeDocument("plan", { title: "The plan", body: "" });
    expect(calls.map((call) => call.url)).toEqual([
      "/api/v1/projects/web/docs?folder=guides",
      "/api/v1/projects/web/docs?q=onboarding&archived=true",
      "/api/v1/projects/web/docs/guides%2Fonboarding/versions/2",
      "/api/v1/projects/web/docs/guides%2Fonboarding/archive",
      "/api/v1/projects/web/docs/plan",
    ]);
    expect(calls[4]?.init?.method).toBe("PUT");
    expect(project.documentFileUrl("guides/onboarding", "f1")).toBe(
      "/api/v1/projects/web/docs/guides%2Fonboarding/files/f1",
    );
  });

  it("lets an abort through as it is", async () => {
    const controller = new AbortController();
    const client = createClient({
      fetch: async (_url, init) => {
        controller.abort();
        throw init?.signal?.reason ?? new Error("aborted without a reason");
      },
    });
    await expect(client.me(controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });

  it("gives up the handing in of a transcript's picture where it is told to (ADR-0252)", async () => {
    const controller = new AbortController();
    const client = createClient({
      baseUrl: "https://console.test",
      token: "cns_t_x",
      fetch: async (_url, init) => {
        controller.abort();
        throw init?.signal?.reason ?? new Error("aborted without a reason");
      },
    });
    await expect(
      client.uploadTranscriptFile(
        "0199c4d8-0000-7000-8000-000000000001",
        { name: "screen.png", contentType: "image/png", bytes: Uint8Array.from([9, 8, 7]) },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
  });

  it("presents a token as a bearer, leaves the cookies at home, and manages tokens", async () => {
    const token = {
      id: "0199c4d8-0000-7000-8000-000000000030",
      name: "ci",
      createdAt: "2026-10-09T10:00:00.000Z",
      expiresAt: "2027-01-07T10:00:00.000Z",
      lastUsedAt: null,
      client: null,
    };
    const { send, calls } = fakeFetch({
      "GET https://console.test/api/v1/tokens": { body: { more: false, items: [token] } },
      "POST https://console.test/api/v1/tokens": {
        status: 201,
        body: { token, secret: "cns_t_secret" },
      },
      [`DELETE https://console.test/api/v1/tokens/${token.id}`]: { status: 204 },
    });
    const client = createClient({
      baseUrl: "https://console.test",
      fetch: send,
      token: "cns_t_mine",
    });
    expect((await client.tokens()).items[0]?.name).toBe("ci");
    expect((await client.createToken({ name: "ci", expiresInDays: 90 })).secret).toBe(
      "cns_t_secret",
    );
    await client.revokeToken(token.id);
    for (const call of calls) {
      expect(new Headers(call.init?.headers).get("authorization")).toBe("Bearer cns_t_mine");
      expect(call.init?.credentials).toBe("omit");
    }
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ name: "ci", expiresInDays: 90 }));
    expect(calls[2]?.init?.method).toBe("DELETE");
  });

  it("connects an agent: begins as nobody, shows and settles a code, claims with the secret, and sees another's tokens", async () => {
    const connection = {
      code: "ABCD-EFGH",
      url: "https://console.test/connect/ABCD-EFGH",
      secret: "cns_c_secret",
      expiresAt: "2026-10-10T10:10:00.000Z",
      interval: 3,
    };
    const request = {
      code: "ABCD-EFGH",
      agent: "Claude Code on laptop",
      createdAt: "2026-10-10T10:00:00.000Z",
      expiresAt: connection.expiresAt,
      approved: false,
      as: "agent",
      from: { address: null, country: null, region: null, city: null },
      command: null,
      sameAddress: null,
    };
    const tokenId = "0199c4d8-0000-7000-8000-000000000030";
    const { send, calls } = fakeFetch({
      "POST https://console.test/api/v1/connect": { status: 201, body: connection },
      "GET https://console.test/api/v1/connect/ABCD-EFGH": { body: request },
      "POST https://console.test/api/v1/connect/ABCD-EFGH/approve": {
        body: { ...request, approved: true },
      },
      "POST https://console.test/api/v1/connect/ABCD-EFGH/deny": { status: 204 },
      "POST https://console.test/api/v1/connect/claim": {
        status: 202,
        body: { status: "pending", expiresAt: connection.expiresAt },
      },
      [`GET https://console.test/api/v1/people/${PERSON.id}/tokens`]: {
        body: { more: false, items: [] },
      },
      [`DELETE https://console.test/api/v1/people/${PERSON.id}/tokens/${tokenId}`]: { status: 204 },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    expect((await client.connect({ agent: "Claude Code on laptop" })).secret).toBe("cns_c_secret");
    expect((await client.connectRequest("ABCD-EFGH")).approved).toBe(false);
    expect(
      (await client.approveConnection("ABCD-EFGH", { name: "Claude Code", expiresInDays: 30 }))
        .approved,
    ).toBe(true);
    await client.denyConnection("ABCD-EFGH");
    expect(await client.claimConnection("cns_c_secret")).toEqual({
      status: "pending",
      expiresAt: connection.expiresAt,
    });
    expect(calls[4]?.init?.body).toBe(JSON.stringify({ secret: "cns_c_secret" }));
    expect((await client.personTokens(PERSON.id)).items).toEqual([]);
    await client.revokePersonToken(PERSON.id, tokenId);
    expect(calls).toHaveLength(7);
  });

  it("hands in a file as a form, named and typed, and says where its bytes are read", async () => {
    const run = {
      id: "0199c4d8-0000-7000-8000-000000000040",
      taskId: "0199c4d8-0000-7000-8000-000000000010",
      taskNumber: 1,
      person: PERSON,
      agent: "Claude Code",
      status: "running",
      startedAt: "2026-10-09T10:00:00.000Z",
      endedAt: null,
      lastHeardAt: "2026-10-09T10:00:00.000Z",
      summary: null,
      reports: [],
      artifacts: [
        {
          id: "0199c4d8-0000-7000-8000-000000000041",
          kind: "file",
          url: null,
          label: null,
          file: {
            name: "report.md",
            size: 5,
            contentType: "text/markdown",
            sha256: "ab".repeat(32),
          },
          createdAt: "2026-10-09T10:01:00.000Z",
        },
      ],
      waitingFor: null,
      sessionId: null,
    };
    const { send, calls } = fakeFetch({
      [`POST https://console.test/api/v1/projects/web/runs/${run.id}/files`]: {
        status: 201,
        body: run,
      },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send, token: "cns_t_x" });
    const project = client.project("web");
    const handed = await project.handInFile(run.id, {
      name: "report.md",
      bytes: new TextEncoder().encode("hello"),
      contentType: "text/markdown",
      label: "the report",
    });
    expect(handed.artifacts[0]?.file?.name).toBe("report.md");
    const body = calls[0]?.init?.body;
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    const part = form.get("file");
    expect(part).toBeInstanceOf(File);
    expect((part as File).name).toBe("report.md");
    expect((part as File).type).toBe("text/markdown");
    expect(await (part as File).text()).toBe("hello");
    expect(form.get("label")).toBe("the report");
    // The form names its own type, with the boundary in it; nothing else is said.
    expect(new Headers(calls[0]?.init?.headers).get("content-type")).toBeNull();
    expect(project.fileUrl(run.artifacts[0]?.id ?? "")).toBe(
      "https://console.test/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000041",
    );
  });

  it.each([
    [
      "an exact name",
      `attachment; filename="r.md"; filename*=UTF-8''r%C3%A9sum%C3%A9.md`,
      "résumé.md",
    ],
    ["a plain name", 'attachment; filename="report.md"', "report.md"],
    // A percent that is no code: the plain name is what there is, and else the file's own id.
    [
      "a name that does not decode",
      `attachment; filename="r.md"; filename*=UTF-8''r%E9.md`,
      "r.md",
    ],
    ["nothing that decodes", "attachment; filename*=UTF-8''r%ZZ.md", "f1"],
    ["empty names", `attachment; filename=""; filename*=UTF-8''`, "f1"],
    ["no name", "attachment", "f1"],
  ])("names a file by %s in what the console says of it", async (_, disposition, name) => {
    const { client } = answering({ "content-disposition": disposition });
    expect((await client.project("web").readFile("f1")).name).toBe(name);
  });

  it("reads a picture's preview at its size, and the file itself where the console draws none (ADR-0287)", async () => {
    const drawn = answering({ "content-type": "image/webp", "x-preview": "1024" });
    expect(await drawn.client.project("web").readFilePreview("f1", 1024)).toEqual({
      name: "f1",
      contentType: "image/webp",
      bytes: new Uint8Array([1, 2]),
      preview: 1024,
    });
    expect(drawn.asked).toEqual(["https://console.test/api/v1/projects/web/files/f1?preview=1024"]);
    // The file whole, with why, or for want of a word of it that its kind is not drawn.
    for (const [headers, reason] of [
      [{ "x-preview": "none", "x-preview-reason": "too_large" }, "too_large"],
      [{ "x-preview": "none" }, "unsupported"],
      [{}, "unsupported"],
      [{ "x-preview": "512" }, "unsupported"],
    ] as const) {
      const { client } = answering({ "content-type": "image/svg+xml; charset=utf-8", ...headers });
      expect(await client.project("web").readFilePreview("f1", 1024)).toMatchObject({
        contentType: "image/svg+xml",
        preview: "none",
        reason,
      });
    }
  });

  it("reads a member's picture for a frame as bytes, or as the parts an agent account's is drawn from (ADR-0063)", async () => {
    const at = "https://console.test/api/v1/plugins/leave/people/p1/picture";
    const person = answering({ "content-type": "image/png" });
    expect(await person.client.plugin("leave").personPicture("p1")).toEqual({
      name: "p1",
      contentType: "image/png",
      bytes: new Uint8Array([1, 2]),
    });
    expect(person.asked).toEqual([at]);
    const reading = (body: unknown) => {
      const { send, calls } = fakeFetch({ [`GET ${at}`]: { body } });
      const client = createClient({ baseUrl: "https://console.test", fetch: send });
      return { read: client.plugin("leave").personPicture("p1"), calls };
    };
    const avatarParts = rollAvatar("mira");
    const drawn = reading({ avatarParts });
    expect(await drawn.read).toEqual({ avatarParts });
    // The parts are answered only to who names their type: a client that says nothing of it gets none.
    expect(new Headers(drawn.calls[0]?.init?.headers).get("accept")).toBe(
      "image/*, application/json",
    );
    await expect(reading({ avatarParts: { ...avatarParts, set: "1" } }).read).rejects.toThrow();
  });

  it("says where a file put on a decision is read at the decision's own address, wherever the decision is (ADR-0068)", () => {
    const { send, calls } = fakeFetch({});
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    expect(
      client.decisionFileUrl(
        "0199c4d8-0000-7000-8000-000000000030",
        "0199c4d8-0000-7000-8000-000000000041",
      ),
    ).toBe(
      "https://console.test/api/v1/decisions/0199c4d8-0000-7000-8000-000000000030/files/0199c4d8-0000-7000-8000-000000000041",
    );
    // What is not an id stays one segment of the path.
    expect(createClient({ fetch: send }).decisionFileUrl("a/b", "c?d")).toBe(
      "/api/v1/decisions/a%2Fb/files/c%3Fd",
    );
    expect(calls).toEqual([]);
  });

  it("names the person whose role changes", async () => {
    const { send, calls } = fakeFetch({
      [`PATCH /api/v1/people/${PERSON.id}`]: { body: { ...PERSON, role: "admin" } },
    });
    const client = createClient({ fetch: send });
    expect((await client.updatePerson(PERSON.id, { role: "admin" })).role).toBe("admin");
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ role: "admin" }));
  });

  it("lets a login in, and takes a listing away", async () => {
    const listing = {
      id: "0199c4d8-0000-7000-8000-000000000077",
      host: "gh",
      login: "dana",
      createdAt: "2026-10-09T10:00:00.000Z",
    };
    const { send, calls } = fakeFetch({
      "POST /api/v1/listings": { status: 201, body: listing },
      [`DELETE /api/v1/listings/${listing.id}`]: { status: 204 },
    });
    const client = createClient({ fetch: send });
    expect(await client.createListing({ host: "gh", login: "dana" })).toEqual(listing);
    expect(calls[0]?.init?.body).toBe(JSON.stringify({ host: "gh", login: "dana" }));
    await client.removeListing(listing.id);
    expect(calls[1]?.init?.method).toBe("DELETE");
  });

  it("lists the projects, makes one, and manages one's settings and members", async () => {
    const member = {
      person: PERSON,
      role: "member",
      addedAt: "2026-10-09T10:00:00.000Z",
      listed: true,
    };
    const { send, calls } = fakeFetch({
      "GET /api/v1/projects": { body: { more: false, items: [PROJECT] } },
      "POST /api/v1/projects": { status: 201, body: PROJECT },
      "GET /api/v1/projects/web": { body: PROJECT },
      "PATCH /api/v1/projects/web": { body: { ...PROJECT, name: "Web" } },
      "GET /api/v1/projects/web/members": { body: { more: false, items: [member] } },
      "POST /api/v1/projects/web/members": { status: 201, body: member },
      [`PATCH /api/v1/projects/web/members/${PERSON.id}`]: { body: { ...member, role: "owner" } },
      [`DELETE /api/v1/projects/web/members/${PERSON.id}`]: { status: 204 },
    });
    const client = createClient({ fetch: send });
    expect((await client.projects()).items[0]?.key).toBe("web");
    expect((await client.createProject({ key: "web", name: "The web app" })).id).toBe(PROJECT.id);
    const project = client.project("web");
    expect(project.key).toBe("web");
    expect((await project.get()).role).toBe("owner");
    expect((await project.update({ name: "Web" })).name).toBe("Web");
    expect((await project.members()).items[0]?.person.login).toBe("alice");
    expect((await project.addMember({ personId: PERSON.id, role: "member" })).role).toBe("member");
    expect((await project.updateMember(PERSON.id, { role: "owner" })).role).toBe("owner");
    await project.removeMember(PERSON.id);
    expect(calls[1]?.init?.body).toBe(JSON.stringify({ key: "web", name: "The web app" }));
    expect(calls[5]?.init?.body).toBe(JSON.stringify({ personId: PERSON.id, role: "member" }));
    expect(calls[7]?.init?.method).toBe("DELETE");
  });
});

describe("a project's image for its mark", () => {
  it("is sent as a form and taken away with a delete, each answered with the project", async () => {
    const { send, calls } = fakeFetch({
      "POST https://console.test/api/v1/projects/web/icon": { body: PROJECT },
      "DELETE https://console.test/api/v1/projects/web/icon": { body: PROJECT },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    const project = client.project("web");
    expect(
      await project.setIcon({
        name: "mark.png",
        bytes: new Uint8Array([1, 2, 3]),
        contentType: "image/png",
      }),
    ).toEqual(PROJECT);
    expect(await project.removeIcon()).toEqual(PROJECT);
    expect(calls.map((call) => `${call.init?.method} ${call.url}`)).toEqual([
      "POST https://console.test/api/v1/projects/web/icon",
      "DELETE https://console.test/api/v1/projects/web/icon",
    ]);
    const form = calls[0]?.init?.body;
    expect(form).toBeInstanceOf(FormData);
    const file = (form as FormData).get("file");
    expect(file).toBeInstanceOf(File);
    expect((file as File).name).toBe("mark.png");
    expect((file as File).type).toBe("image/png");
  });
});

describe("what a member is told of (ADR-0157)", () => {
  it("asks every one of its addresses under the base URL, as the command does from a machine with no page", async () => {
    const settings = {
      kinds: { agent: true },
      defaults: { agent: true },
      projectsOff: [],
      ownAgents: false,
    };
    const AT = "2026-11-24T03:00:00.000Z";
    const { send, calls } = fakeFetch({
      "GET https://console.test/api/v1/notifications?unread=true&limit=5": {
        body: { items: [], more: false, total: 0, unread: 0 },
      },
      "POST https://console.test/api/v1/notifications/read": {
        body: { read: 2, unread: 1, at: AT },
      },
      "GET https://console.test/api/v1/notifications/settings": { body: settings },
      "PUT https://console.test/api/v1/notifications/settings": { body: settings },
      "GET https://console.test/api/v1/projects/web/tasks/7/follow": {
        body: { on: true, usual: true, all: false },
      },
      "PUT https://console.test/api/v1/projects/web/tasks/7/follow": {
        body: { on: false, usual: true, all: false },
      },
    });
    const client = createClient({ baseUrl: "https://console.test", token: "t", fetch: send });
    expect(await client.notifications({ unread: true, limit: 5 })).toEqual({
      items: [],
      more: false,
      total: 0,
      unread: 0,
    });
    expect(await client.readNotifications({ all: true })).toEqual({ read: 2, unread: 1, at: AT });
    expect(await client.notificationSettings()).toEqual(settings);
    expect(await client.updateNotificationSettings({ kinds: { agent: false } })).toEqual(settings);
    const web = client.project("web");
    expect(await web.taskFollow("7")).toEqual({ on: true, usual: true, all: false });
    expect(await web.followTask("7", false)).toEqual({ on: false, usual: true, all: false });
    // None of them is left to an address of the page the code happens to run on.
    expect(
      calls.map((call) => call.url).every((url) => url.startsWith("https://console.test/")),
    ).toBe(true);
    expect(JSON.parse(String(calls[3]?.init?.body))).toEqual({ kinds: { agent: false } });
    expect(JSON.parse(String(calls[5]?.init?.body))).toEqual({ on: false });
  });
});

describe("a verdict in one act (ADR-0215)", () => {
  it("asks for it at the task's address, and reads the task and the comment it wrote, or none", async () => {
    const task = aTask({ state: "done", reviewer: PERSON, doneAt: WHEN });
    const VERDICT = `POST /api/v1/projects/web/tasks/${task.id}/verdict`;
    const { send, calls } = fakeFetch({ [VERDICT]: { body: { task, comment: null } } });
    const web = createClient({ fetch: send }).project("web");
    const given = await web.giveVerdict(task.id, { verdict: "pass" });
    expect(given.comment).toBeNull();
    expect(given.task.state).toBe("done");
    expect(given.task.reviewer?.login).toBe("alice");
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({ verdict: "pass" });
    await web.giveVerdict(task.id, { verdict: "back", words: "The edge case." });
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      verdict: "back",
      words: "The edge case.",
    });
  });
});

describe("whom a client says its requests are made for (ADR-0334)", () => {
  /** What each request said of it, by its method and path, on a console that refuses the ones named. */
  const speaking = (token?: string, refused: Readonly<Record<string, number>> = {}) => {
    const said: [string, string | null][] = [];
    const client = createClient({
      baseUrl: "https://console.test",
      ...(token === undefined ? {} : { token }),
      fetch: async (url, init) => {
        const asked = `${init?.method} ${new URL(url).pathname}`;
        said.push([asked, new Headers(init?.headers).get(PERSON_HEADER)]);
        return new Response("{}", { status: refused[asked] ?? 200 });
      },
    });
    /** Asks, whatever the answer is read as. */
    const ask = (...requests: readonly (() => Promise<unknown>)[]) =>
      Promise.allSettled(requests.map((request) => request()));
    return { client, said, ask };
  };

  it("names them on every read and write once the pages are shown to somebody, but to ask who is signed in", async () => {
    const { client, said, ask } = speaking();
    const each = [
      () => client.me(),
      () => client.projects(),
      () => client.updateMe({ language: "ko" }),
      () => client.project("web").readFile("a-file"),
      () => client.signOut(),
    ];
    await ask(...each);
    expect(said.map(([, whom]) => whom)).toEqual([null, null, null, null, null]);
    said.length = 0;
    client.shownTo?.("ana");
    await ask(...each);
    expect(said).toEqual([
      ["GET /api/v1/me", null],
      ["GET /api/v1/projects", "ana"],
      ["PATCH /api/v1/me", "ana"],
      ["GET /api/v1/projects/web/files/a-file", "ana"],
      ["POST /auth/logout", "ana"],
    ]);
    said.length = 0;
    client.shownTo?.(undefined);
    await ask(() => client.projects());
    expect(said).toEqual([["GET /api/v1/projects", null]]);
  });

  it("names nobody with a token, which is one person's for good", async () => {
    const { client, said, ask } = speaking("cns_of_the_test");
    client.shownTo?.("ana");
    await ask(() => client.projects());
    expect(said).toEqual([["GET /api/v1/projects", null]]);
  });

  it("tells whoever hears of it that a request was refused for whoever is signed in, and of no other refusal", async () => {
    const { client, ask } = speaking(undefined, {
      // What answers in front of a console, a sign-in of its own: it is the answer to who is
      // signed in, and no reason to ask that again.
      "GET /api/v1/me": 401,
      "PATCH /api/v1/me": 401,
      "GET /api/v1/projects": 401,
      "GET /api/v1/people": 403,
      "GET /api/v1/projects/web/files/a-file": 401,
    });
    let heard = 0;
    const leave = client.onSignedOut?.(() => {
      heard += 1;
    });
    await ask(
      () => client.people(),
      () => client.me(),
    );
    expect(heard).toBe(0);
    await ask(
      () => client.projects(),
      () => client.project("web").readFile("a-file"),
      () => client.updateMe({ language: "ko" }),
    );
    expect(heard).toBe(3);
    leave?.();
    await ask(() => client.projects());
    expect(heard).toBe(3);
  });

  it("hands nobody what was asked for a person the pages are shown to no more, by when it comes", async () => {
    let answer = Promise.withResolvers<void>();
    const written: string[] = [];
    /** A client whose answers are held until the test lets them go: whole, or from their body on. */
    const slow = (held: "whole" | "the body") => {
      const client = createClient({
        fetch: async (_, init) => {
          const { promise } = answer;
          if (held === "whole") {
            await promise;
          }
          if (init?.method === "DELETE") {
            return new Response(null, { status: 204 });
          }
          const body = new ReadableStream<Uint8Array>({
            async start(controller) {
              await promise;
              controller.enqueue(new TextEncoder().encode("{}"));
              controller.close();
            },
          });
          return new Response(body);
        },
      });
      client.onWrite?.(({ path }) => written.push(path));
      return client;
    };
    const late = { status: 401, code: "auth.another_person" };
    for (const held of ["whole", "the body"] as const) {
      const client = slow(held);
      const project = client.project("web");
      const each = [
        () => client.updateMe({ language: "ko" }),
        () => project.readFile("a-file"),
        ...(held === "whole" ? [() => project.removeMember("ana")] : []),
      ];
      for (const [next, refused] of [
        ["ben", true],
        [undefined, true],
        // Ana still, or back: what she asked for is hers.
        ["ana", false],
      ] as const) {
        answer = Promise.withResolvers<void>();
        client.shownTo?.("ana");
        const asked = each.map((ask) =>
          ask().then(
            () => "answered",
            (failure: unknown) => failure,
          ),
        );
        // The heads of the answers are in, where the bodies alone are held.
        await new Promise((resolve) => setTimeout(resolve, 0));
        client.shownTo?.(next);
        answer.resolve();
        for (const [at, said] of (await Promise.all(asked)).entries()) {
          if (refused) {
            expect(said, `${held}, ${next}, ${at}`).toMatchObject(late);
          } else {
            expect(said, `${held}, ${next}, ${at}`).not.toMatchObject(late);
          }
        }
      }
    }
    // What was written was written, whoever hears of it.
    expect(written.filter((path) => path.includes("members"))).toHaveLength(3);
    // Before the pages were shown to anybody, what the console opens with is asked for nobody.
    answer = Promise.withResolvers<void>();
    const client = slow("whole");
    const opening = client.project("web").readFile("a-file");
    client.shownTo?.("ana");
    answer.resolve();
    await expect(opening).resolves.toMatchObject({ name: "a-file" });
  });
});

describe("what a client says of its writes (ADR-0304)", () => {
  it("tells whoever hears of each request that changed something, answered or not, and of no read", async () => {
    const { send } = fakeFetch({
      "GET https://console.test/api/v1/projects/web": { body: PROJECT },
      "POST https://console.test/api/v1/projects/web/archive": { body: PROJECT },
      "DELETE https://console.test/api/v1/tokens/t1": { status: 204 },
    });
    const client = createClient({ baseUrl: "https://console.test/", fetch: send });
    const heard: string[] = [];
    const leave = client.onWrite?.((write) => heard.push(write.path));
    await client.project("web").get();
    expect(heard).toEqual([]);
    await client.project("web").archive();
    await client.revokeToken("t1");
    // One the console refused is told of too: a write that failed may have been taken.
    await expect(client.project("gone").archive()).rejects.toBeInstanceOf(ApiError);
    expect(heard).toEqual([
      "/api/v1/projects/web/archive",
      "/api/v1/tokens/t1",
      "/api/v1/projects/gone/archive",
    ]);
    // And one that never reached the console.
    const lost = createClient({
      baseUrl: "https://console.test",
      fetch: async () => {
        throw new TypeError("offline");
      },
    });
    const unreached: string[] = [];
    lost.onWrite?.((write) => unreached.push(write.path));
    await expect(lost.me()).rejects.toMatchObject({ code: "network" });
    await expect(lost.updateMe({ language: "ko" })).rejects.toMatchObject({ code: "network" });
    expect(unreached).toEqual(["/api/v1/me"]);
    // Nobody hears once they left.
    leave?.();
    await client.revokeToken("t1");
    expect(heard).toHaveLength(3);
  });

  it("says nothing of a claim that still waits, asked again and again, and tells of it once it waits no more", async () => {
    const CLAIM = "POST https://console.test/api/v1/projects/web/pack-token/connect/claim";
    const WORKSPACES = "POST https://console.test/api/v1/workspace/pack-token/connect/claim";
    const AGENTS = "POST https://console.test/api/v1/connect/claim";
    const at = "2026-10-09T10:00:00.000Z";
    const pending = {
      status: "pending",
      code: "ABCD-EFGH",
      url: "https://skillcdn.example/connect",
      expiresAt: at,
      intervalSeconds: 5,
    };
    const answers: Record<string, { status?: number; body?: unknown }> = {
      [CLAIM]: { body: pending },
      [WORKSPACES]: { body: pending },
      [AGENTS]: { body: { status: "pending", expiresAt: at } },
    };
    const { send } = fakeFetch(answers);
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    const heard: string[] = [];
    client.onWrite?.((write) => heard.push(write.path));
    // A page asks every few seconds while the person approves elsewhere, and nothing a page
    // shows has changed: read after each, everything would be read every few seconds.
    await client.project("web").claimPackTokenConnection();
    await client.project("web").claimPackTokenConnection();
    await client.claimWorkspacePackTokenConnection();
    await client.claimConnection("the secret of the test");
    expect(heard).toEqual([]);
    // Nor has it where the console refuses the asking, which the page repeats.
    answers[CLAIM] = { status: 503, body: { error: { code: "internal", message: "Later." } } };
    await expect(client.project("web").claimPackTokenConnection()).rejects.toBeInstanceOf(ApiError);
    expect(heard).toEqual([]);
    // The token is kept: what the pages show of the project is read again.
    answers[CLAIM] = { body: { status: "connected", project: PROJECT } };
    await client.project("web").claimPackTokenConnection();
    expect(heard).toEqual(["/api/v1/projects/web/pack-token/connect/claim"]);
    // A request that ended, or one the console no longer has, waits no more either.
    answers[WORKSPACES] = { body: { status: "ended", reason: "expired" } };
    await client.claimWorkspacePackTokenConnection();
    answers[CLAIM] = { body: { status: "none" } };
    await client.project("web").claimPackTokenConnection();
    expect(heard).toEqual([
      "/api/v1/projects/web/pack-token/connect/claim",
      "/api/v1/workspace/pack-token/connect/claim",
      "/api/v1/projects/web/pack-token/connect/claim",
    ]);
  });

  it("answers a write as the console did where whoever hears of it throws, and tells the others", async () => {
    const { send, calls } = fakeFetch({
      "POST https://console.test/api/v1/projects/web/archive": { body: PROJECT },
    });
    const client = createClient({ baseUrl: "https://console.test", fetch: send });
    const heard: string[] = [];
    client.onWrite?.(() => {
      throw new Error("a listener of another's making");
    });
    client.onWrite?.((write) => heard.push(write.path));
    // The console took it: refused to the page, it would be sent a second time.
    await expect(client.project("web").archive()).resolves.toMatchObject({ key: PROJECT.key });
    expect(calls).toHaveLength(1);
    expect(heard).toEqual(["/api/v1/projects/web/archive"]);
  });
});

describe("an agent account's settings (ADR-0385)", () => {
  it("are read and changed at the account's address, and a desk's file is handed in under it", async () => {
    const kept = {
      settings: { driver: "codex" },
      revision: 2,
      moved: true,
      updatedAt: WHEN,
      notRead: [],
      costMembers: [],
    };
    const { send, calls } = fakeFetch({
      "GET https://console.test/api/v1/agents/mira/settings": { body: kept },
      "PATCH https://console.test/api/v1/agents/me/settings": { body: kept },
      "POST https://console.test/api/v1/agents/me/settings/moved": { body: kept },
    });
    const client = createClient({ baseUrl: "https://console.test", token: "t", fetch: send });
    expect(await client.agentSettings("mira")).toEqual(kept);
    expect(
      await client.setAgentSettings("me", { settings: { driver: null }, revision: 2 }),
    ).toEqual(kept);
    // The step under the settings is a step of the path, and no part of a name.
    expect(await client.moveAgentSettings({ settings: { wake: ["slack"] } })).toEqual(kept);
    expect(
      calls.map((call) => `${call.init?.method ?? "GET"} ${new URL(call.url).pathname}`),
    ).toEqual([
      "GET /api/v1/agents/mira/settings",
      "PATCH /api/v1/agents/me/settings",
      "POST /api/v1/agents/me/settings/moved",
    ]);
    expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({
      settings: { driver: null },
      revision: 2,
    });
    expect(JSON.parse(String(calls[2]?.init?.body))).toEqual({ settings: { wake: ["slack"] } });
  });
});
