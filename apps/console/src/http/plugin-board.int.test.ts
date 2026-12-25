import process from "node:process";
import {
  decisionPath,
  pluginPath,
  projectPath,
  REST_ROUTES,
  restCommentSchema,
  restDecisionSchema,
  restDocumentSchema,
  restErrorSchema,
  restEventsSchema,
  restMyDecisionsSchema,
  restPeopleSchema,
  restPluginEventsSchema,
  restPluginInvocationSchema,
  restPluginRecordSchema,
  restProjectSchema,
  restReachedDecisionSchema,
  restRunSchema,
  restTasksSchema,
  restWorkSchema,
} from "@skillcdn/console/api";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { drizzleOf } from "../db/client.js";
import { pluginInstalls } from "../db/schema.js";
import { pictureSizeOf } from "../picture-size.js";
import { Previews } from "../previews/previews.js";
import { apiOf, errorOf } from "../testing/api.js";
import { SIGN_IN_URL } from "../testing/harness.js";
import { BOARD, leaveBoard } from "../testing/leave-board.js";
import { jpegOf, quarters } from "../testing/picture-pixels.js";
import { pluginApiOf } from "../testing/plugin-console.js";

// A plugin on the board, end to end (ADR-0052, docs/specs/plugins/board.md, "The board"): a leave
// request kept as a record, its approval a decision raised in the board project, a person's answer
// reaching the plugin through a hook, the record updated and an event of the plugin's own emitted,
// which a second plugin on the same board hears and leaves a task for; what each plugin may read
// and change of the other's; the pages under its folder; the files of a decision; what an archived
// board refuses. Beside it: `plugin-people.int.test.ts` for what a plugin reads of the people,
// `plugin-calls.int.test.ts` for what it asks elsewhere and is called for. Needs PostgreSQL and
// the compiled host.

const { h, who, dispatcher } = leaveBoard(process.env);
const { get, send, readAs, sendAs } = apiOf(h);
const { detailOf, invoke, invoked } = pluginApiOf(h);
let admin: string;
let member: string;
let aliceId: string;
let aliceLogin: string;
let bobId: string;

beforeAll(() => {
  ({ admin, member, aliceId, aliceLogin, bobId } = who());
});

describe("the mark of a plugin's board project (ADR-0155)", () => {
  it("answers the mark the manifest names, and makes the project with the one it was sent", async () => {
    const detail = await detailOf(admin, "leave");
    expect(detail.boardDefaults).toMatchObject({ key: BOARD, glyph: "leave", color: "green" });
    // The project the enabling made carries it, an icon of the pack on its colour, and no
    // symbol or image, which are the administrator's to give it.
    const project = await readAs(restProjectSchema, admin, projectPath(BOARD));
    expect(project).toMatchObject({ glyph: "leave", color: "green", symbol: null, icon: null });
  });
});

describe("a plugin on the board", () => {
  it("raises a decision for a request, hears the answer through a hook, updates its record and tells the other plugin", async () => {
    const requested = await invoked(member, "leave", [
      "request",
      "--from",
      "2026-11-03",
      "--to",
      "2026-11-04",
      "--approver",
      "alice",
    ]);
    expect(requested.text).toContain("requested");
    const decisionId = requested.waiting;
    expect(decisionId).not.toBeNull();
    const { record } = requested.data as { record: { id: string; data: { state: string } } };
    expect(record.data.state).toBe("requested");
    // The decision is one of the board project's, for alice, raised through the plugin.
    const raised = await readAs(
      restDecisionSchema,
      admin,
      projectPath(BOARD, "decisions", decisionId ?? ""),
    );
    expect(raised.decider.id).toBe(aliceId);
    expect(raised.raisedBy.id).toBe(bobId);
    expect(raised.plugin).toBe("leave");
    // The options carry the keys the plugin gave them, by which it reads the answer.
    expect(raised.options.map((option) => [option.label, option.key])).toEqual([
      ["Approve", "approve"],
      ["Reject", "reject"],
    ]);
    // A plugin's decision stays as the plugin addressed it (ADR-0096): nobody passes it on.
    const passed = await send(
      admin,
      "PUT",
      `${projectPath(BOARD, "decisions", decisionId ?? "")}/deciders`,
      { deciderIds: [bobId] },
    );
    expect(passed.status).toBe(409);
    expect(((await passed.json()) as { error: { code: string } }).error.code).toBe(
      "decision.plugin_addressed",
    );
    // Alice approves, on the board as any decision is answered.
    const answered = await send(
      admin,
      "POST",
      `${projectPath(BOARD, "decisions", decisionId ?? "")}/answer`,
      { option: "1" },
    );
    expect(answered.status, await answered.clone().text()).toBe(200);
    // The dispatcher delivers the console's event to leave's hook, and leave's event to audit's.
    await dispatcher.dispatch();
    await dispatcher.dispatch();
    const approved = await readAs(
      restPluginRecordSchema,
      member,
      pluginPath("leave", "records", "requests", record.id),
    );
    expect(approved.data.state).toBe("approved");
    expect(approved.data.decisionId).toBe(decisionId);
    const emitted = await readAs(
      restPluginEventsSchema,
      member,
      pluginPath("leave", "plugin-events"),
    );
    expect(emitted.items.map((event) => event.kind)).toEqual(["decided"]);
    // Where the stream stands, for a frame that reads it from now.
    expect(emitted.newest).toBe(emitted.items[0]?.id);
    // The hook was told the event's id and that this was its first delivery, by which a plugin
    // keeps from acting twice on a delivery repeated.
    expect(emitted.items[0]?.data).toMatchObject({
      requestId: record.id,
      state: "approved",
      by: { login: aliceLogin },
      eventId: expect.stringMatching(/^console:\d+$/),
      attempt: 1,
    });
    const tasks = await readAs(restTasksSchema, admin, projectPath(BOARD, "tasks"));
    const audited = tasks.items.find((task) => task.title.startsWith("Audit "));
    expect(audited).toMatchObject({ title: `Audit ${record.id}: approved`, plugin: "audit" });
    // The feed names the plugins beside the people.
    const feed = await readAs(restEventsSchema, admin, `${projectPath(BOARD, "events")}?after=0`);
    expect(feed.items.map((event) => [event.kind, event.plugin])).toEqual(
      expect.arrayContaining([
        ["decision.raised", "leave"],
        ["decision.answered", null],
        ["task.created", "audit"],
      ]),
    );
    // The answered event names the option by its label and by the key the plugin gave it.
    expect(feed.items.find((event) => event.kind === "decision.answered")?.data).toMatchObject({
      option: "Approve",
      optionKey: "approve",
    });
    // A second pass delivers nothing twice: the cursor moved on.
    await dispatcher.dispatch();
    const again = await readAs(restTasksSchema, admin, projectPath(BOARD, "tasks"));
    expect(again.items.filter((task) => task.title.startsWith("Audit ")).length).toBe(1);
  });

  it("addresses a decision to someone outside its project, who reaches and answers it there, and whoever manages them too (ADR-0068)", async () => {
    // Carol is of the workspace and not in the board project; the plugin may still name her.
    const carol = await h.signIn("carol");
    const people = await readAs(restPeopleSchema, admin, REST_ROUTES.people);
    const carolId = people.items.find((person) => person.login === "carol")?.id ?? "";
    expect(carolId).not.toBe("");
    const outside = await get(carol, projectPath(BOARD));
    expect(outside.status).toBe(404);
    const requested = await invoked(member, "leave", [
      "request",
      "--from",
      "2026-12-01",
      "--to",
      "2026-12-02",
      "--approver",
      "carol",
    ]);
    const decisionId = requested.waiting ?? "";
    expect(decisionId).not.toBe("");
    // The command is told where the decision waits, so that an agent names the project.
    expect(requested.project).toBe(BOARD);
    // Carol finds it among her decisions and on her plate, with the project named, though she
    // may not see the project; and reads it at its own address, which says she may answer.
    const mine = await readAs(restMyDecisionsSchema, carol, `${REST_ROUTES.decisions}?open=true`);
    expect(mine.items.find((item) => item.decision.id === decisionId)?.project.key).toBe(BOARD);
    const plate = await readAs(restWorkSchema, carol, REST_ROUTES.work);
    expect(plate.decisions.some((item) => item.decision.id === decisionId)).toBe(true);
    const reached = await readAs(restReachedDecisionSchema, carol, decisionPath(decisionId));
    expect(reached.project.key).toBe(BOARD);
    expect(reached.decision.plugin).toBe("leave");
    expect(reached.mayAnswer).toBe(true);
    // Bob, who requested, reads it too and may not answer it from outside; he is in the project, so he may.
    const bobs = await readAs(restReachedDecisionSchema, member, decisionPath(decisionId));
    expect(bobs.mayAnswer).toBe(true);
    // Carol answers at the decision's own address; the project's route is still closed to her.
    const closed = await send(
      carol,
      "POST",
      `${projectPath(BOARD, "decisions", decisionId)}/answer`,
      { option: "1" },
    );
    expect(closed.status).toBe(404);
    expect(
      (
        await sendAs(
          restDecisionSchema,
          carol,
          "POST",
          `${decisionPath(decisionId)}/answer`,
          { option: "1" },
          200,
        )
      ).answer?.by.id,
    ).toBe(carolId);

    // Whoever manages a decider of a plugin's decision reaches it and answers it too: Carol
    // manages Bob, and a decision addressed to Bob is hers to answer from outside the project.
    const managed = await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, {
      managerId: carolId,
    });
    expect(managed.status, await managed.clone().text()).toBe(200);
    const forBob = await invoked(member, "leave", [
      "request",
      "--from",
      "2026-12-03",
      "--to",
      "2026-12-03",
      "--approver",
      "bob",
    ]);
    const above = await readAs(
      restReachedDecisionSchema,
      carol,
      decisionPath(forBob.waiting ?? ""),
    );
    expect(above.mayAnswer).toBe(true);
    const byManager = await send(carol, "POST", `${decisionPath(forBob.waiting ?? "")}/answer`, {
      option: "2",
    });
    expect(byManager.status, await byManager.clone().text()).toBe(200);
    // A person's own decision in the project, addressed to Bob, reaches Carol through no line:
    // the climb is a plugin's decision's alone.
    const plain = await sendAs(restDecisionSchema, admin, "POST", projectPath(BOARD, "decisions"), {
      question: "Plain?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderId: bobId,
    });
    const unreached = await get(carol, decisionPath(plain.id));
    expect(unreached.status).toBe(404);
    // And a person raising a decision names only who may work in the project, as before.
    const refused = await send(admin, "POST", projectPath(BOARD, "decisions"), {
      question: "Carol?",
      options: [{ label: "Yes" }, { label: "No" }],
      deciderId: carolId,
    });
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("decision.invalid_decider");
    await send(admin, "PATCH", `${REST_ROUTES.people}/${bobId}`, { managerId: null });
  });

  it("raises a decision for a person who may not see its board project, who reads it as its raiser and nothing else of the project (ADR-0080)", async () => {
    // Carol is of the workspace and not in the board project: a requester there, through the
    // plugin's command, which she may use as everyone may.
    const carol = await h.signIn("carol");
    expect((await get(carol, projectPath(BOARD))).status).toBe(404);
    const requested = await invoked(carol, "leave", [
      "request",
      "--from",
      "2026-12-10",
      "--to",
      "2026-12-11",
      "--approver",
      aliceLogin,
    ]);
    const decisionId = requested.waiting ?? "";
    expect(decisionId).not.toBe("");
    expect(requested.project).toBe(BOARD);
    // She reads it at its own address, as its raiser, and may not answer it; it is among the
    // decisions she raised.
    const reached = await readAs(restReachedDecisionSchema, carol, decisionPath(decisionId));
    expect(reached.decision.plugin).toBe("leave");
    expect(reached.decision.raisedBy.login).toBe("carol");
    expect(reached.mayAnswer).toBe(false);
    const herself = await send(carol, "POST", `${decisionPath(decisionId)}/answer`, {
      option: "1",
    });
    expect([herself.status, await errorOf(herself)]).toEqual([403, "auth.forbidden"]);
    const raised = await readAs(
      restMyDecisionsSchema,
      carol,
      `${REST_ROUTES.decisions}?raised=true`,
    );
    expect(raised.items.some((item) => item.decision.id === decisionId)).toBe(true);
    // Nothing else of the project opens to her: not the project, not the decision through it.
    expect((await get(carol, projectPath(BOARD))).status).toBe(404);
    expect((await get(carol, projectPath(BOARD, "decisions", decisionId))).status).toBe(404);
    // A task there is refused as before: nothing of it would reach her.
    const task = await invoke(carol, "leave", ["task", "A task by a requester"]);
    expect(task.status, await task.clone().text()).toBe(404);
    expect(restErrorSchema.parse(await task.json()).error.code).toBe("plugin.not_found");
    // Alice, the approver, answers it at its address as before.
    const answered = await send(admin, "POST", `${decisionPath(decisionId)}/answer`, {
      option: "1",
    });
    expect(answered.status, await answered.clone().text()).toBe(200);
  });

  it("says the project a decision its command raised waits in, which may not be its board, and acts in no project it is not placed on (ADR-0080)", async () => {
    // The call is on another project the plugin is placed on, and the command asks there: the
    // decision waits there.
    const elsewhere = await sendAs(
      restPluginInvocationSchema,
      member,
      "POST",
      pluginPath("leave", "invoke"),
      { argv: ["ask-here", "--approver", aliceLogin], project: "leave-elsewhere" },
      200,
    );
    expect(elsewhere.text).toBe("asked in leave-elsewhere");
    expect(elsewhere.project).toBe("leave-elsewhere");
    const raised = await readAs(
      restDecisionSchema,
      member,
      projectPath("leave-elsewhere", "decisions", elsewhere.waiting ?? ""),
    );
    expect(raised.plugin).toBe("leave");
    // A call on no project asks in the board, and says the board.
    const atBoard = await invoked(member, "leave", ["ask-here", "--approver", aliceLogin]);
    expect(atBoard.text).toBe(`asked in ${BOARD}`);
    expect(atBoard.project).toBe(BOARD);
    // On a project the plugin is not placed on, a call takes the plugin nowhere: the ask there is
    // refused, though the person may work in the project.
    const made = await send(admin, "POST", REST_ROUTES.projects, {
      key: "leave-nowhere",
      name: "Nowhere",
      visibility: "workspace",
    });
    expect(made.status, await made.clone().text()).toBe(201);
    const refused = await send(member, "POST", pluginPath("leave", "invoke"), {
      argv: ["ask-here", "--approver", aliceLogin],
      project: "leave-nowhere",
    });
    expect(refused.status, await refused.clone().text()).toBe(403);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.forbidden");
  });

  it("changes, comments on and reads its own items; another plugin reads them and may not change them", async () => {
    const made = await invoked(member, "leave", ["task", "Fix the leave form"]);
    const { task } = made.data as { task: { number: number; plugin: string; priority: string } };
    expect(task.plugin).toBe("leave");
    expect(task.priority).toBe("high");
    const read = await invoked(member, "audit", ["read", "--number", String(task.number)]);
    expect(read.text).toBe("Fix the leave form");
    const meddled = await invoke(member, "audit", ["meddle", "--number", String(task.number)]);
    expect(meddled.status).toBe(403);
    expect(restErrorSchema.parse(await meddled.json()).error).toMatchObject({
      code: "plugin.forbidden",
      message: expect.stringContaining("not the plugin's own"),
    });
    const events = await readAs(restEventsSchema, admin, pluginPath("leave", "events"));
    expect(events.items.map((event) => event.kind)).toEqual(
      expect.arrayContaining(["task.created", "task.commented", "task.updated"]),
    );
    expect(events.items.find((event) => event.kind === "task.created")?.actor?.login).toBe("bob");
  });

  it("names members in a comment as a person's does, and never whom it comments as (ADR-0338)", async () => {
    const made = await invoked(member, "leave", [
      "task",
      "Say who looks",
      "--say",
      `@${aliceLogin} looks, and @bob waits.`,
    ]);
    const { comment } = made.data as { comment: unknown };
    expect(restCommentSchema.parse(comment).mentions?.map((one) => one.login)).toEqual([
      aliceLogin,
    ]);
    const events = await readAs(restEventsSchema, admin, pluginPath("leave", "events"));
    const said = events.items.find((event) => event.kind === "task.commented");
    expect(said?.data.mentioned).toHaveLength(1);
  });

  it("writes pages under its folder alone, and reads the people, the workspace and not the projects", async () => {
    const paged = await invoked(member, "leave", ["page"]);
    const { own, elsewhere } = paged.data as {
      own: { path: string; plugin: string };
      elsewhere: string;
    };
    expect(own.path).toBe("plugins/leave/notes");
    expect(own.plugin).toBe("leave");
    expect(elsewhere).toBe("plugin.forbidden");
    const page = await readAs(
      restDocumentSchema,
      admin,
      projectPath(BOARD, "docs", "plugins/leave/notes"),
    );
    expect(page.plugin).toBe("leave");
    expect(page.updatedBy.login).toBe("bob");
    // A team of the workspace (ADR-0073), with bob in it, read by the plugin with the people, who
    // name their teams by key (ADR-0074).
    const crew = await send(admin, "POST", REST_ROUTES.teams, { key: "crew", name: "Crew" });
    expect(crew.status, await crew.clone().text()).toBe(201);
    const crewId = "crew";
    expect(
      (await send(admin, "POST", `${REST_ROUTES.teams}/${crewId}/members`, { personId: bobId }))
        .status,
    ).toBe(200);
    const seen = await invoked(member, "leave", ["people"]);
    const data = seen.data as {
      people: string[];
      teams: string[];
      teamsOf: Record<string, string[]>;
      projects: string;
      workspace: { name: string; timeZone: string; languages: string[] };
      endpoint: string;
    };
    expect(data.people).toEqual(expect.arrayContaining([aliceLogin, "bob"]));
    expect(data.teams).toEqual(["Crew"]);
    expect(data.teamsOf.bob).toEqual(["crew"]);
    expect(data.projects).toBe("plugin.forbidden");
    // UTC because nobody set a zone, and said so; the console's public address, for a link elsewhere.
    expect(data.workspace).toMatchObject({
      name: "Acme",
      timeZone: "UTC",
      timeZoneSet: false,
      weekStart: "auto",
      // English because nobody set a language, and said so (ADR-0081).
      language: "en",
      languageSet: false,
      languages: ["en", "ko"],
      url: SIGN_IN_URL,
    });
    // An endpoint's address is of one the plugin defines; this plugin defines none.
    expect(data.endpoint).toBe("plugin.not_found");
  });

  it("reads the one comment an event names, whole and with its author, and none out of its projects or its caller's sight", async () => {
    const taskOn = async (project: string) =>
      (await (
        await send(admin, "POST", projectPath(project, "tasks"), { title: "Draw the page" })
      ).json()) as { id: string; number: number };
    const said = async (project: string, id: string, body: string) => {
      return await sendAs(
        restCommentSchema,
        member,
        "POST",
        `${projectPath(project, "tasks", id)}/comments`,
        { body },
        201,
      );
    };
    const named = async (project: string, id: string) =>
      (
        await readAs(restEventsSchema, admin, `${projectPath(project, "events")}?task=${id}`)
      ).items.find((event) => event.kind === "task.commented")?.data.commentId;
    const read = async (cookie: string, id: string) =>
      (await invoked(cookie, "audit", ["comment", "--id", id])).data;
    // More than a feed's line holds: paragraphs, a list and marks, which the excerpt leaves out.
    const body =
      "Three things before this passes:\n\n1. the empty state\n2. a phone's width\n\n**Then** ask again.";
    const task = await taskOn(BOARD);
    const comment = await said(BOARD, task.id, body);
    // The event names the comment, and the plugin reads that one by the name.
    expect(await named(BOARD, task.id)).toBe(comment.id);
    expect(restCommentSchema.parse(await read(member, comment.id))).toMatchObject({
      id: comment.id,
      taskId: task.id,
      body,
      author: { login: "bob" },
      files: [],
    });
    // A comment of a project the plugin is not placed on is none to it, whoever asks.
    const elsewhere = await taskOn("leave-elsewhere");
    const outside = await said("leave-elsewhere", elsewhere.id, "Said where audit is not.");
    expect(await named("leave-elsewhere", elsewhere.id)).toBe(outside.id);
    expect(await read(admin, outside.id)).toBeNull();
    // One of the plugin's project is none to a person the project is closed to.
    const carol = await h.signIn("carol");
    expect(await read(carol, comment.id)).toBeNull();
    // What is no id, and an id of nothing, are none too, before and after the database is asked.
    expect(await read(member, "the latest")).toBeNull();
    expect(await read(member, "01900000-0000-7000-8000-000000000000")).toBeNull();
  });

  it("reads a file put on a decision it may read, bytes and all, and none of a decision out of reach or of another decision (ADR-0259)", async () => {
    const raise = async (project: string, name: string, bytes: Uint8Array) => {
      const form = new FormData();
      form.set(
        "decision",
        JSON.stringify({
          question: "Which picture goes on the notice?",
          body: `![the picture](${name})`,
          options: [{ label: "This one" }, { label: "Another" }],
        }),
      );
      form.append("file", new File([bytes], name, { type: "image/png" }), name);
      const response = await h.request(projectPath(project, "decisions"), {
        method: "POST",
        headers: { cookie: admin, origin: SIGN_IN_URL },
        body: form,
      });
      expect(response.status, await response.clone().text()).toBe(201);
      return restDecisionSchema.parse(await response.json());
    };
    const read = async (cookie: string, decision: string, file: string) =>
      (await invoked(cookie, "audit", ["decisionFile", "--decision", decision, "--file", file]))
        .data as { name: string; contentType: string; size: number; bytes: number[] } | null;
    // Every byte there is, so that none is lost on the way to the plugin's thread.
    const bytes = Uint8Array.from({ length: 1024 }, (_, at) => at % 256);
    const decision = await raise(BOARD, "notice.png", bytes);
    const file = decision.files?.[0];
    expect(file).toBeDefined();
    const got = await read(member, decision.id, file?.id ?? "");
    expect(got).toMatchObject({
      id: file?.id,
      name: "notice.png",
      contentType: "image/png",
      size: 1024,
      sha256: file?.file.sha256,
    });
    expect(got?.bytes).toEqual(Array.from(bytes));
    // The id in capitals is the same file, as the decision's own address reads it.
    expect((await read(member, decision.id, (file?.id ?? "").toUpperCase()))?.name).toBe(
      "notice.png",
    );
    // A file of another decision is none of this one's, and what is no id is none.
    const other = await raise(BOARD, "other.png", Uint8Array.from([1, 2, 3]));
    expect(await read(member, decision.id, other.files?.[0]?.id ?? "")).toBeNull();
    expect(await read(member, decision.id, "notice.png")).toBeNull();
    expect(await read(member, "the latest", file?.id ?? "")).toBeNull();
    // A decision of a project the plugin is not placed on, and one of its project asked for
    // by a person the project is closed to and the decision does not reach: none, file and all.
    const elsewhere = await raise("leave-elsewhere", "elsewhere.png", Uint8Array.from([4, 5]));
    expect(await read(admin, elsewhere.id, elsewhere.files?.[0]?.id ?? "")).toBeNull();
    const carol = await h.signIn("carol");
    expect(await read(carol, decision.id, file?.id ?? "")).toBeNull();
  });

  it("reads a picture's preview through its host, drawn as the console draws one, and none of a file no preview is drawn of (ADR-0287)", async () => {
    const raise = async (name: string, type: string, bytes: Uint8Array) => {
      const form = new FormData();
      form.set(
        "decision",
        JSON.stringify({
          question: "Which photograph goes on the notice?",
          options: [{ label: "This one" }, { label: "Another" }],
        }),
      );
      form.append("file", new File([bytes], name, { type }), name);
      const response = await h.request(projectPath(BOARD, "decisions"), {
        method: "POST",
        headers: { cookie: admin, origin: SIGN_IN_URL },
        body: form,
      });
      expect(response.status, await response.clone().text()).toBe(201);
      const decision = restDecisionSchema.parse(await response.json());
      return { decision: decision.id, file: decision.files?.[0]?.id ?? "" };
    };
    const preview = async (cookie: string, at: { decision: string; file: string }, edge: number) =>
      invoke(cookie, "audit", [
        "decisionPreview",
        "--decision",
        at.decision,
        "--file",
        at.file,
        "--edge",
        String(edge),
      ]);
    // A photograph its camera turned a quarter, larger than the size.
    const photo = await raise(
      "photo.jpg",
      "image/jpeg",
      jpegOf(1200, 800, quarters(1200, 800), { orientation: 6 }),
    );
    const read = await preview(member, photo, 512);
    expect(read.status, await read.clone().text()).toBe(200);
    const got = restPluginInvocationSchema.parse(await read.json()).data as {
      contentType: string;
      width: number;
      height: number;
      bytes: number[];
    };
    expect(got).toMatchObject({ contentType: "image/jpeg", width: 341, height: 512 });
    expect(pictureSizeOf(Uint8Array.from(got.bytes))).toMatchObject({
      type: "image/jpeg",
      width: 341,
      height: 512,
      turn: 1,
    });
    // A file that is no picture has none, and neither has a person the decision does not reach.
    const notes = await raise("notes.txt", "text/plain", Uint8Array.from(Buffer.from("a\n")));
    expect(
      restPluginInvocationSchema.parse(await (await preview(member, notes, 512)).json()).data,
    ).toBeNull();
    const carol = await h.signIn("carol");
    expect(
      restPluginInvocationSchema.parse(await (await preview(carol, photo, 512)).json()).data,
    ).toBeNull();
    // A size outside the list is the plugin's mistake.
    const refused = await preview(member, photo, 700);
    expect(refused.status).toBe(400);
    expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.invalid_args");
  });

  describe("the pictures in what a plugin reads beside a decision (ADR-0259)", () => {
    const EDGE = 512;
    /** What is sent as a form, by whoever the cookie is of. */
    const formOf = async (cookie: string, path: string, form: FormData) => {
      const response = await h.request(path, {
        method: "POST",
        headers: { cookie, origin: SIGN_IN_URL },
        body: form,
      });
      expect(response.status, await response.clone().text()).toBe(201);
      return response.json();
    };
    const photo = () => jpegOf(1200, 800, quarters(1200, 800), { orientation: 6 });
    const attach = (form: FormData, name: string, bytes: Uint8Array, type = "image/jpeg") =>
      form.append("file", new File([bytes], name, { type }), name);
    const taskOn = async (project: string) =>
      (
        (await (
          await send(admin, "POST", projectPath(project, "tasks"), { title: "Draw the page" })
        ).json()) as { id: string }
      ).id;
    /** A comment of bob's with files, as the pages send one. */
    const commented = async (
      project: string,
      files: readonly (readonly [string, Uint8Array, string?])[],
    ) => {
      const form = new FormData();
      form.set("body", "See what I drew.");
      for (const [name, bytes, type] of files) {
        attach(form, name, bytes, type);
      }
      const comment = restCommentSchema.parse(
        await formOf(
          member,
          `${projectPath(project, "tasks", await taskOn(project))}/comments`,
          form,
        ),
      );
      return { id: comment.id, files: comment.files.map((file) => file.id) };
    };
    /** A run of bob's that handed files in and ended with the words given. */
    const ended = async (project: string, names: readonly string[], summary: string) => {
      const begun = await sendAs(
        restRunSchema,
        member,
        "POST",
        projectPath(project, "runs"),
        { taskId: await taskOn(project) },
        201,
      );
      const at = projectPath(project, "runs", begun.id);
      for (const name of names) {
        const form = new FormData();
        attach(form, name, photo());
        await formOf(member, `${at}/files`, form);
      }
      const run = await sendAs(
        restRunSchema,
        member,
        "POST",
        `${at}/end`,
        { status: "finished", summary },
        200,
      );
      return { id: run.id, files: run.artifacts.map((artifact) => artifact.id) };
    };
    const asked = (
      cookie: string,
      of: "comments" | "runs",
      id: string,
      file: string,
      edge: number | null = EDGE,
    ) =>
      invoke(cookie, "audit", [
        "picture",
        "--of",
        of,
        "--id",
        id,
        "--file",
        file,
        ...(edge === null ? [] : ["--edge", String(edge)]),
      ]);
    const read = async (...args: Parameters<typeof asked>) => {
      const response = await asked(...args);
      expect(response.status, await response.clone().text()).toBe(200);
      return restPluginInvocationSchema.parse(await response.json()).data as {
        contentType: string;
        width: number;
        height: number;
        bytes: number[];
      } | null;
    };
    const refused = async (response: Response) => ({
      status: response.status,
      code: restErrorSchema.parse(await response.json()).error.code,
    });
    /** One item of each kind on the board, each with a picture its words or its files name. */
    const both = async () => {
      const comment = await commented(BOARD, [["drawn.jpg", photo()]]);
      const run = await ended(BOARD, ["done.jpg"], "Drawn: ![the page](done.jpg)");
      return [
        ["comments", comment],
        ["runs", run],
      ] as const;
    };

    it("answers the preview of a picture in a comment and in a run's closing words, drawn as the console draws one", async () => {
      for (const [of, item] of await both()) {
        const got = await read(member, of, item.id, item.files[0] ?? "");
        expect(got, of).toMatchObject({ contentType: "image/jpeg", width: 341, height: 512 });
        // Drawn again and upright: none of what the camera wrote beside the picture is left.
        expect(pictureSizeOf(Uint8Array.from(got?.bytes ?? [])), of).toMatchObject({
          type: "image/jpeg",
          width: 341,
          height: 512,
          turn: 1,
        });
        // The id in capitals is the same file, as at a decision.
        expect(await read(member, of, item.id, (item.files[0] ?? "").toUpperCase())).not.toBeNull();
      }
    });

    it("asks for the preview as the plugin, whose share of what waits to be drawn is its own", async () => {
      const [[of, item]] = await both();
      const drawing = vi.spyOn(Previews.prototype, "of");
      try {
        await read(member, of, item.id, item.files[0] ?? "");
        expect(drawing.mock.calls.map(([, , edge, asker]) => [edge, asker])).toEqual([
          [EDGE, "plugin:audit"],
        ]);
      } finally {
        drawing.mockRestore();
      }
    });

    it("answers none where the project is closed to the person who asks", async () => {
      const carol = await h.signIn("carol");
      for (const [of, item] of await both()) {
        expect(await read(carol, of, item.id, item.files[0] ?? ""), of).toBeNull();
      }
    });

    it("answers none of a project the plugin is not placed on, an administrator asking", async () => {
      const comment = await commented("leave-elsewhere", [["drawn.jpg", photo()]]);
      expect(await read(admin, "comments", comment.id, comment.files[0] ?? "")).toBeNull();
      const run = await ended("leave-elsewhere", ["done.jpg"], "![the page](done.jpg)");
      expect(await read(admin, "runs", run.id, run.files[0] ?? "")).toBeNull();
    });

    it("answers none of a file that is not that item's own, whatever else of the board it is", async () => {
      const [[, comment], [, run]] = await both();
      const other = await commented(BOARD, [["other.jpg", photo()]]);
      const another = await ended(BOARD, ["done.jpg"], "![the page](done.jpg)");
      const form = new FormData();
      form.set(
        "decision",
        JSON.stringify({ question: "This one?", options: [{ label: "Yes" }, { label: "No" }] }),
      );
      attach(form, "asked.jpg", photo());
      const decision = restDecisionSchema.parse(
        await formOf(admin, projectPath(BOARD, "decisions"), form),
      );
      const decided = decision.files?.[0]?.id ?? "";
      for (const file of [other.files[0], run.files[0], decided]) {
        expect(await read(member, "comments", comment.id, file ?? "")).toBeNull();
      }
      for (const file of [another.files[0], comment.files[0], decided]) {
        expect(await read(member, "runs", run.id, file ?? "")).toBeNull();
      }
    });

    it("answers none of a file a run handed in that its closing words do not place", async () => {
      const run = await ended(
        BOARD,
        ["done.jpg", "draft.jpg"],
        'Drawn: ![the page](./done.jpg "The page, drawn"). The first try is draft.jpg.',
      );
      expect(await read(member, "runs", run.id, run.files[0] ?? "")).not.toBeNull();
      expect(await read(member, "runs", run.id, run.files[1] ?? "")).toBeNull();
      // One still at work has no closing words, whatever it handed in.
      const begun = await sendAs(
        restRunSchema,
        member,
        "POST",
        projectPath(BOARD, "runs"),
        { taskId: await taskOn(BOARD) },
        201,
      );
      const form = new FormData();
      attach(form, "done.jpg", photo());
      const open = restRunSchema.parse(
        await formOf(member, `${projectPath(BOARD, "runs", begun.id)}/files`, form),
      );
      expect(open.artifacts).toHaveLength(1);
      expect(await read(member, "runs", open.id, open.artifacts[0]?.id ?? "")).toBeNull();
    });

    it("answers none of a file no preview is drawn of, and of what is no id or an id of nothing", async () => {
      const notes = await commented(BOARD, [
        ["notes.txt", Uint8Array.from(Buffer.from("a\n")), "text/plain"],
        ["said.png", Uint8Array.from(Buffer.from("<svg/>")), "text/plain"],
      ]);
      for (const file of notes.files) {
        expect(await read(member, "comments", notes.id, file)).toBeNull();
      }
      for (const [of, item] of await both()) {
        const file = item.files[0] ?? "";
        expect(await read(member, of, "the latest", file), of).toBeNull();
        expect(await read(member, of, "01900000-0000-7000-8000-000000000000", file)).toBeNull();
        expect(await read(member, of, item.id, "drawn.jpg"), of).toBeNull();
        expect(await read(member, of, item.id, "01900000-0000-7000-8000-000000000000")).toBeNull();
      }
    });

    it("refuses the file whole, and a size outside the list", async () => {
      for (const [of, item] of await both()) {
        const file = item.files[0] ?? "";
        for (const edge of [null, 700]) {
          expect(await refused(await asked(member, of, item.id, file, edge)), of).toEqual({
            status: 400,
            code: "plugin.invalid_args",
          });
        }
      }
    });

    it("refuses a plugin that does not hold board:read", async () => {
      const items = await both();
      const installs = drizzleOf(h.database);
      const [install] = await installs
        .select({ consent: pluginInstalls.consent })
        .from(pluginInstalls)
        .where(eq(pluginInstalls.key, "audit"));
      const held = install?.consent ?? [];
      const consented = (consent: readonly string[]) =>
        installs
          .update(pluginInstalls)
          .set({ consent: [...consent] })
          .where(eq(pluginInstalls.key, "audit"));
      await consented(held.filter((name) => name !== "board:read"));
      try {
        for (const [of, item] of items) {
          expect(await refused(await asked(member, of, item.id, item.files[0] ?? "")), of).toEqual({
            status: 403,
            code: "plugin.forbidden",
          });
        }
      } finally {
        await consented(held);
      }
    });
  });

  it("takes no control character in what a plugin writes, and line breaks in a body", async () => {
    for (const command of ["control-title", "control-question"]) {
      const refused = await invoke(member, "leave", [command]);
      expect(refused.status, await refused.clone().text()).toBe(400);
      expect(restErrorSchema.parse(await refused.json()).error.code).toBe("plugin.invalid_args");
    }
    expect((await invoked(member, "leave", ["lines"])).text).toBe("written");
  });

  it("reads the refusal of an archived project by the console's own code, and what else the board refuses as an invalid argument (ADR-0193)", async () => {
    type Refusal = { name: string; code: string; message: string } | null;
    const tried = async () =>
      (await invoked(member, "leave", ["writes"])).data as Record<
        "ask" | "task" | "page" | "category",
        Refusal
      >;
    // In use, the board takes the writes. What it refuses of what the plugin asked for, a
    // category nobody has, is the plugin's invalid argument, the board's code first in the words.
    const taken = await tried();
    expect(taken).toMatchObject({ ask: null, task: null, page: null });
    expect(taken.category).toMatchObject({ name: "PluginRefusal", code: "plugin.invalid_args" });
    expect(taken.category?.message).toMatch(/^task\.invalid_category: /);

    // Archived, it takes none of them, and the plugin's code reads the refusal as the contract
    // names it: a `PluginRefusal` whose code is the console's own, as anyone's write is refused.
    const archived = await send(admin, "POST", `${projectPath(BOARD)}/archive`, {});
    expect(archived.status, await archived.clone().text()).toBe(200);
    const refused = await tried();
    for (const write of ["ask", "task", "page"] as const) {
      expect(refused[write], write).toEqual({
        name: "PluginRefusal",
        code: "project.archived",
        message: "the project is archived, and nothing is written in it",
      });
    }
    // Let through by the plugin, it is answered as every route answers a write there.
    const through = await invoke(member, "leave", [
      "request",
      "--from",
      "2026-12-21",
      "--to",
      "2026-12-22",
      "--approver",
      "alice",
    ]);
    expect(through.status, await through.clone().text()).toBe(409);
    expect(restErrorSchema.parse(await through.json()).error.code).toBe("project.archived");

    const restored = await send(admin, "POST", `${projectPath(BOARD)}/restore`, {});
    expect(restored.status, await restored.clone().text()).toBe(200);
    expect((await tried()).ask).toBeNull();
  });

  it("is kept by an administrator while its board project is archived, and is given no archived board (ADR-0193)", async () => {
    const board = await readAs(restProjectSchema, admin, projectPath(BOARD));
    const archived = await send(admin, "POST", `${projectPath(BOARD)}/archive`, {});
    expect(archived.status, await archived.clone().text()).toBe(200);
    // No plugin is given the archived project as its board.
    const given = await send(admin, "POST", pluginPath("audit", "enable"), {
      consent: ["board:read", "board:tasks", "events:plugins", "plugins:leave", "people:act"],
      board: { project: BOARD },
      projects: [BOARD],
    });
    expect(given.status).toBe(409);
    expect(restErrorSchema.parse(await given.json()).error.code).toBe("project.archived");
    // What the scheduler and the dispatcher say of a job or a hook that failed is kept, so the
    // one goes on to the next job and the other past the event.
    await h.plugins.recordFailure("leave", board.id, "the job sweep failed");
    // And an administrator turns the plugins off: the one that requires the other first.
    for (const key of ["audit", "leave"]) {
      const off = await send(admin, "POST", pluginPath(key, "disable"), {});
      expect(off.status, await off.clone().text()).toBe(200);
    }
  });
});
