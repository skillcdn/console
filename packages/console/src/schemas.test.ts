import { describe, expect, it } from "vitest";
import {
  MAX_BODY_LENGTH,
  MAX_DOCUMENT_LENGTH,
  MAX_LINKS,
  MAX_OPTION_LABEL_LENGTH,
  MAX_OPTIONS,
  MAX_PROJECT_KEY_LENGTH,
  MAX_SIGNAL_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_TOKEN_DAYS,
  MAX_TOKEN_NAME_LENGTH,
  MAX_WORKERS,
} from "./limits.js";
import { projectGlyphOf } from "./marks.js";
import { restPluginEnableInputSchema } from "./plugin/rest-schemas.js";
import {
  hostOfLogin,
  isLoginAt,
  restAgentElsewhereSchema,
  restAgentPatchSchema,
  restAgentSessionEndInputSchema,
  restAnswerInputSchema,
  restArchivedTasksSchema,
  restArchiveTasksInputSchema,
  restArtifactInputSchema,
  restCategoryInputSchema,
  restCommentInputSchema,
  restConnectInputSchema,
  restDecisionInputSchema,
  restDecisionPatchSchema,
  restDecisionSchema,
  restDocumentInputSchema,
  restDocumentSchema,
  restDocumentsSchema,
  restEventSchema,
  restFileInputSchema,
  restGoalInputSchema,
  restGoalSchema,
  restListingInputSchema,
  restMemberInputSchema,
  restMeSchema,
  restOwnResetInputSchema,
  restPackNoteInputSchema,
  restPersonPatchSchema,
  restPersonSchema,
  restProjectIconSchema,
  restProjectInputSchema,
  restProjectPatchSchema,
  restProjectSchema,
  restReportInputSchema,
  restRulesInputSchema,
  restRunEndInputSchema,
  restRunnerWakeSchema,
  restSignalInputSchema,
  restSignalSchema,
  restTaskInputSchema,
  restTaskPatchSchema,
  restTaskSchema,
  restTokenCreatedSchema,
  restTokenInputSchema,
  restTokenSchema,
  restTokensSchema,
  restTranscriptBatchInputSchema,
  restVerdictInputSchema,
  restWorkSchema,
} from "./schemas.js";

const PERSON = {
  id: "0199c4d8-0000-7000-8000-000000000001",
  login: "alice",
  name: "Alice Example",
  avatar: "https://avatars.example/alice.png",
  role: "member" as const,
  status: "active" as const,
  source: "listed" as const,
  deactivatedAt: null,
  managerId: null,
  language: null,
  kind: "person" as const,
  handle: null,
  title: null,
  avatarParts: null,
};

describe("task input", () => {
  it("takes a title alone, trimmed, and the rest with defaults", () => {
    const parsed = restTaskInputSchema.parse({ title: "  Write the release notes  " });
    expect(parsed).toEqual({ title: "Write the release notes" });
  });

  it("takes everything a task has", () => {
    const parsed = restTaskInputSchema.parse({
      title: "Ship",
      body: "# Plan\n\n- step one\n- step two\n",
      state: "ready",
      priority: "high",
      workerIds: [PERSON.id],
      parentId: null,
      links: [{ url: "https://github.com/acme/app/pull/1", label: "the pull request" }],
    });
    expect(parsed.links).toEqual([
      { url: "https://github.com/acme/app/pull/1", label: "the pull request" },
    ]);
    expect(parsed.parentId).toBeNull();
  });

  it.each([
    ["an empty title", { title: "   " }],
    ["a title over the limit", { title: "t".repeat(MAX_TITLE_LENGTH + 1) }],
    ["a title with a line break", { title: "one\ntwo" }],
    ["a title with a hidden character", { title: `one${String.fromCodePoint(0x200b)}two` }],
    ["a title with a direction override", { title: `one${String.fromCodePoint(0x202e)}two` }],
    ["a body over the limit", { title: "t", body: "b".repeat(MAX_BODY_LENGTH + 1) }],
    ["a body with a NUL", { title: "t", body: `a${String.fromCodePoint(0)}b` }],
    ["a state that is not one", { title: "t", state: "started" }],
    ["a priority that is not one", { title: "t", priority: "p0" }],
    ["a worker that is not an id", { title: "t", workerIds: ["alice"] }],
    ["a worker alone, not in a list", { title: "t", workerIds: PERSON.id }],
    ["too many workers", { title: "t", workerIds: Array(MAX_WORKERS + 1).fill(PERSON.id) }],
    ["a link that is not https", { title: "t", links: [{ url: "http://example.com/" }] }],
    ["a link that runs", { title: "t", links: [{ url: "javascript:alert(1)" }] }],
    [
      "a link with an escape for a terminal",
      { title: "t", links: [{ url: `https://example.com/${String.fromCodePoint(0x1b)}[2J` }] },
    ],
    [
      "a link with a direction override",
      {
        title: "t",
        links: [{ url: `https://example.com/${String.fromCodePoint(0x202e)}fdp.exe` }],
      },
    ],
    [
      "a link with a hidden character in its host",
      { title: "t", links: [{ url: `https://exam${String.fromCodePoint(0x200b)}ple.com/` }] },
    ],
    ["too many links", { title: "t", links: Array(MAX_LINKS + 1).fill({ url: "https://a.b/" }) }],
    ["a number for a title", { title: 42 }],
    ["an array for a body", { title: "t", body: ["x"] }],
    ["a day that is not one", { title: "t", dueOn: "next week" }],
    ["an instant for a day", { title: "t", startsOn: "2026-10-20T00:00:00Z" }],
    ["a month for a day", { title: "t", dueOn: "2026-10" }],
    ["a category that is not a key", { title: "t", category: "Not A Key" }],
    ["a goal that is not an id", { title: "t", goalId: "ship" }],
    ["nothing", undefined],
  ])("refuses %s", (_, input) => {
    expect(restTaskInputSchema.safeParse(input).success).toBe(false);
  });

  it("takes the plan in days, a category by its key, and a goal by its id, each or null", () => {
    expect(
      restTaskInputSchema.parse({
        title: "Plan",
        startsOn: "2026-10-20",
        dueOn: "2026-10-24",
        category: "engineering",
        goalId: PERSON.id,
      }),
    ).toMatchObject({
      startsOn: "2026-10-20",
      dueOn: "2026-10-24",
      category: "engineering",
      goalId: PERSON.id,
    });
    expect(restTaskPatchSchema.parse({ dueOn: null, category: null, goalId: null })).toEqual({
      dueOn: null,
      category: null,
      goalId: null,
    });
  });

  it("takes a link handed in over https or http, trimmed, and none with what hides in it", () => {
    expect(
      restArtifactInputSchema.parse({ url: "  https://example.com/docs/guide?x=1#part\n" }),
    ).toEqual({ url: "https://example.com/docs/guide?x=1#part" });
    expect(restArtifactInputSchema.parse({ url: "http://127.0.0.1:11199/projects/web" })).toEqual({
      url: "http://127.0.0.1:11199/projects/web",
    });
    // What a terminal would run, what a reader does not see, and what a parser drops unsaid.
    for (const hidden of [0x00, 0x07, 0x09, 0x0a, 0x0d, 0x1b, 0x7f, 0x9b, 0x200b, 0x202e, 0xfeff]) {
      const url = `https://example.com/a${String.fromCodePoint(hidden)}b`;
      expect(restArtifactInputSchema.safeParse({ url }).success, hidden.toString(16)).toBe(false);
    }
    expect(restArtifactInputSchema.safeParse({ url: "ftp://example.com/x" }).success).toBe(false);
  });

  it("keeps a body's line breaks and tabs", () => {
    const parsed = restTaskInputSchema.parse({ title: "t", body: "a\n\tb\r\nc" });
    expect(parsed.body).toBe("a\n\tb\r\nc");
  });

  it("takes a patch of nothing, and of one field", () => {
    expect(restTaskPatchSchema.parse({})).toEqual({});
    expect(restTaskPatchSchema.parse({ state: "done" })).toEqual({ state: "done" });
    expect(restTaskPatchSchema.safeParse({ title: "" }).success).toBe(false);
  });

  it("takes who judges a task by their id, or null for its owner (ADR-0215)", () => {
    expect(restTaskInputSchema.parse({ title: "t", reviewerId: PERSON.id })).toEqual({
      title: "t",
      reviewerId: PERSON.id,
    });
    expect(restTaskPatchSchema.parse({ reviewerId: null })).toEqual({ reviewerId: null });
    for (const reviewerId of ["alice", "", 7, {}, [PERSON.id]]) {
      expect(restTaskInputSchema.safeParse({ title: "t", reviewerId }).success).toBe(false);
      expect(restTaskPatchSchema.safeParse({ reviewerId }).success).toBe(false);
    }
  });
});

describe("a verdict (ADR-0215)", () => {
  it("takes a pass with words or without, and a return with what is wanted alone", () => {
    expect(restVerdictInputSchema.parse({ verdict: "pass" })).toEqual({ verdict: "pass" });
    expect(restVerdictInputSchema.parse({ verdict: "pass", words: "Good." })).toEqual({
      verdict: "pass",
      words: "Good.",
    });
    expect(restVerdictInputSchema.parse({ verdict: "back", words: "The edge case." })).toEqual({
      verdict: "back",
      words: "The edge case.",
    });
    // A task sent back says what is wanted: no words, or blank ones, is no return.
    expect(restVerdictInputSchema.safeParse({ verdict: "back" }).success).toBe(false);
    expect(restVerdictInputSchema.safeParse({ verdict: "back", words: " \n\t" }).success).toBe(
      false,
    );
  });

  it.each([
    ["a verdict that is none", { verdict: "approve" }],
    ["no verdict", { words: "Good." }],
    ["words too long", { verdict: "pass", words: "x".repeat(MAX_BODY_LENGTH + 1) }],
    ["words that are no text", { verdict: "pass", words: ["Good."] }],
    ["a state in place of a verdict", { verdict: "done" }],
    ["an array", [{ verdict: "pass" }]],
    ["nothing", undefined],
  ])("refuses %s", (_, input) => {
    expect(restVerdictInputSchema.safeParse(input).success).toBe(false);
  });
});

describe("decision input", () => {
  it("wants a question and at least two options", () => {
    expect(
      restDecisionInputSchema.parse({
        question: "Ship on Friday?",
        options: [{ label: "Yes" }, { label: "Monday" }],
      }),
    ).toEqual({ question: "Ship on Friday?", options: [{ label: "Yes" }, { label: "Monday" }] });
    expect(
      restDecisionInputSchema.safeParse({ question: "Ship?", options: [{ label: "Yes" }] }).success,
    ).toBe(false);
    expect(
      restDecisionInputSchema.safeParse({
        question: "Ship?",
        options: Array(MAX_OPTIONS + 1).fill({ label: "x" }),
      }).success,
    ).toBe(false);
    expect(
      restDecisionInputSchema.safeParse({ question: "Ship?", options: [{ label: "" }, {}] })
        .success,
    ).toBe(false);
  });

  it("takes an answer as an option or as the person's own line, one of the two, with or without a note", () => {
    expect(restAnswerInputSchema.parse({ option: "a" })).toEqual({ option: "a" });
    expect(restAnswerInputSchema.parse({ option: "a", note: "because" })).toEqual({
      option: "a",
      note: "because",
    });
    expect(restAnswerInputSchema.parse({ own: " Neither: both ", note: "because" })).toEqual({
      own: "Neither: both",
      note: "because",
    });
    expect(restAnswerInputSchema.safeParse({ option: "" }).success).toBe(false);
    expect(restAnswerInputSchema.safeParse({ option: "a", note: 1 }).success).toBe(false);
    // One of the two, never both and never neither; the own line is worded as an option is.
    expect(restAnswerInputSchema.safeParse({}).success).toBe(false);
    expect(restAnswerInputSchema.safeParse({ note: "because" }).success).toBe(false);
    expect(restAnswerInputSchema.safeParse({ option: "a", own: "b" }).success).toBe(false);
    expect(restAnswerInputSchema.safeParse({ own: "  " }).success).toBe(false);
    expect(restAnswerInputSchema.safeParse({ own: "two\nlines" }).success).toBe(false);
    expect(
      restAnswerInputSchema.safeParse({ own: "x".repeat(MAX_OPTION_LABEL_LENGTH + 1) }).success,
    ).toBe(false);
  });
});

describe("what the server answers", () => {
  it("reads how many decisions wait for the person", () => {
    const field = restMeSchema.shape.decisions;
    expect(field.safeParse(null).success).toBe(true);
    expect(field.parse({ waiting: 3 })).toEqual({ waiting: 3 });
    expect(field.safeParse({ waiting: -1 }).success).toBe(false);
    expect(field.safeParse({ waiting: 1.5 }).success).toBe(false);
    expect(field.safeParse({}).success).toBe(false);
  });

  it("takes a key on an option, spelled as a plugin's key is and each once", () => {
    const options = restDecisionInputSchema.shape.options;
    expect(
      options.safeParse([
        { label: "Approve", key: "approve" },
        { label: "Reject", key: "reject-it" },
        { label: "Later" },
      ]).success,
    ).toBe(true);
    expect(options.safeParse([{ label: "a", key: "Approve" }, { label: "b" }]).success).toBe(false);
    expect(options.safeParse([{ label: "a", key: "1st" }, { label: "b" }]).success).toBe(false);
    expect(options.safeParse([{ label: "a", key: "a" }, { label: "b" }]).success).toBe(false);
    expect(
      options.safeParse([
        { label: "a", key: "same" },
        { label: "b", key: "same" },
      ]).success,
    ).toBe(false);
  });

  it("reads the files put on a decision, and no decision that says nothing of them (ADR-0055)", () => {
    const field = restDecisionSchema.shape.files;
    const file = { name: "look.png", size: 12, contentType: "image/png", sha256: "ab" };
    expect(field.safeParse(undefined).success).toBe(false);
    expect(field.parse([{ id: "0199c4d8-0000-7000-8000-000000000041", file }])).toEqual([
      { id: "0199c4d8-0000-7000-8000-000000000041", file },
    ]);
    expect(field.safeParse([{ id: "41", file }]).success).toBe(false);
    expect(field.safeParse([{ id: "0199c4d8-0000-7000-8000-000000000041" }]).success).toBe(false);
    expect(field.safeParse(null).success).toBe(false);
  });

  it("parses a task as the server writes one", () => {
    const task = restTaskSchema.parse({
      id: "0199c4d8-0000-7000-8000-000000000010",
      number: 7,
      title: "Ship",
      body: "",
      state: "in_progress",
      priority: "normal",
      owner: PERSON,
      workers: [PERSON],
      parentId: null,
      category: { key: "engineering", name: "Engineering", color: "blue" },
      goalId: null,
      startsOn: "2026-10-20",
      dueOn: null,
      startedAt: "2026-10-21T09:00:00.000Z",
      doneAt: null,
      plugin: null,
      agent: null,
      reviewer: null,
      lastRunEndedAt: null,
      archivedAt: null,
      links: [],
      openDecisions: 0,
      openRuns: 0,
      createdAt: "2026-10-09T10:00:00.000Z",
      updatedAt: "2026-10-09T10:00:00.000Z",
    });
    expect(task.number).toBe(7);
    expect(task.category?.color).toBe("blue");
  });

  it("parses a goal with its tasks counted, and a person's work with its projects", () => {
    const goal = restGoalSchema.parse({
      id: "0199c4d8-0000-7000-8000-000000000030",
      title: "Ship",
      body: "",
      state: "active",
      category: { key: "product", name: "Product", color: "purple" },
      startsOn: "2026-10-01",
      dueOn: "2026-11-15",
      createdBy: PERSON,
      taskCounts: { idea: 0, ready: 1, in_progress: 0, in_review: 0, done: 2, dropped: 0 },
      agent: null,
      createdAt: "2026-10-09T10:00:00.000Z",
      updatedAt: "2026-10-09T10:00:00.000Z",
    });
    expect(goal.taskCounts.done).toBe(2);
    expect(
      restWorkSchema.safeParse({
        tasks: [{ project: { key: "Web", name: "x" }, task: {} }],
        decisions: [],
        closed: [],
        reviews: [],
      }).success,
    ).toBe(false);
  });

  it("refuses an answer that is missing a key: absent values are null, never missing", () => {
    const event = {
      id: 1,
      kind: "task.created",
      actor: PERSON,
      agent: null,
      projectId: "0199c4d8-0000-7000-8000-000000000050",
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      via: null,
      goalId: null,
      plugin: null,
      data: { number: 1, title: "Ship" },
      createdAt: "2026-10-09T10:00:00.000Z",
    };
    expect(restEventSchema.safeParse(event).success).toBe(true);
    const { agent: _agent, ...withoutAgent } = event;
    expect(restEventSchema.safeParse(withoutAgent).success).toBe(false);
    const { projectId: _projectId, ...withoutProject } = event;
    expect(restEventSchema.safeParse(withoutProject).success).toBe(false);
  });
});

describe("projects", () => {
  it("take a key and a name, with the rest by default, and change everything but the key", () => {
    expect(restProjectInputSchema.parse({ key: "web-2", name: "  The web app  " })).toEqual({
      key: "web-2",
      name: "The web app",
    });
    expect(
      restProjectInputSchema.parse({
        key: "ops",
        name: "Ops",
        description: "What we run.\nAnd keep.",
        visibility: "workspace",
        skillsAddress: "/gh/acme/skills",
      }).visibility,
    ).toBe("workspace");
    expect(restProjectPatchSchema.parse({ skillsAddress: null })).toEqual({ skillsAddress: null });
    expect(restProjectPatchSchema.safeParse({ key: "other" }).success).toBe(true);
    expect(restProjectPatchSchema.parse({ key: "other" })).toEqual({});
    expect(restMemberInputSchema.parse({ personId: PERSON.id })).toEqual({ personId: PERSON.id });
  });

  it.each([
    ["an empty key", { key: "", name: "x" }],
    ["a key with capitals", { key: "Web", name: "x" }],
    ["a key with a space", { key: "the web", name: "x" }],
    ["a key that ends in a hyphen", { key: "web-", name: "x" }],
    ["a key that begins with a hyphen", { key: "-web", name: "x" }],
    ["a key over the limit", { key: "k".repeat(MAX_PROJECT_KEY_LENGTH + 1), name: "x" }],
    ["a key with a slash", { key: "a/b", name: "x" }],
    ["a key the pages reserve", { key: "new", name: "x" }],
    ["no name", { key: "web" }],
    ["a visibility that is not one", { key: "web", name: "x", visibility: "public" }],
    [
      "an address that hides a character",
      { key: "web", name: "x", skillsAddress: `/gh/a${String.fromCodePoint(0x200b)}b/c` },
    ],
    ["a member role that is not one", { key: "web", name: "x", role: "viewer" }],
  ])("refuse %s", (_, input) => {
    expect(restProjectInputSchema.safeParse(input).success).toBe("role" in input);
    if ("role" in input) {
      expect(
        restMemberInputSchema.safeParse({ personId: PERSON.id, role: input.role }).success,
      ).toBe(false);
    }
  });

  it("take an icon of the pack for the mark by its name, and nothing that is none (ADR-0142)", () => {
    expect(restProjectInputSchema.parse({ key: "web", name: "x", glyph: "calendar" }).glyph).toBe(
      "calendar",
    );
    expect(restProjectPatchSchema.parse({ glyph: "arrow-right" })).toEqual({
      glyph: "arrow-right",
    });
    expect(restProjectPatchSchema.parse({ glyph: null })).toEqual({ glyph: null });
    for (const glyph of ["no-such-icon", "Calendar", "", "constructor", "__proto__", 7, ["flag"]]) {
      expect(restProjectPatchSchema.safeParse({ glyph }).success, JSON.stringify(glyph)).toBe(
        false,
      );
      expect(
        restProjectInputSchema.safeParse({ key: "web", name: "x", glyph }).success,
        JSON.stringify(glyph),
      ).toBe(false);
    }
    // What is read is read wider than what is sent: a newer console may name a glyph this pack
    // does not hold yet.
    const answer = {
      color: null,
      symbol: null,
      icon: null,
      id: "0199c4d8-0000-7000-8000-000000000050",
      key: "web",
      name: "The web app",
      description: "",
      visibility: "private",
      skillsAddress: null,
      packToken: null,
      glyph: null,
      archivedAt: null,
      role: "owner",
      openDecisions: 0,
      openRuns: 0,
      createdAt: "2026-10-09T10:00:00.000Z",
      updatedAt: "2026-10-09T10:00:00.000Z",
    };
    expect(restProjectSchema.parse(answer).glyph).toBeNull();
    expect(restProjectSchema.parse({ ...answer, glyph: "a-glyph-of-a-newer-pack" }).glyph).toBe(
      "a-glyph-of-a-newer-pack",
    );
    expect(projectGlyphOf({ glyph: "a-glyph-of-a-newer-pack" })).toBeUndefined();
    expect(projectGlyphOf({ glyph: "calendar" })).toBe("calendar");
    expect(projectGlyphOf({})).toBeUndefined();
  });

  it("are read as the server answers them, with what the asker is in each", () => {
    const project = restProjectSchema.parse({
      color: "teal",
      symbol: "W",
      icon: null,
      id: "0199c4d8-0000-7000-8000-000000000050",
      key: "web",
      name: "The web app",
      description: "",
      visibility: "private",
      skillsAddress: null,
      packToken: null,
      glyph: null,
      archivedAt: null,
      role: "owner",
      openDecisions: 0,
      openRuns: 1,
      createdAt: "2026-10-09T10:00:00.000Z",
      updatedAt: "2026-10-09T10:00:00.000Z",
    });
    expect(project.role).toBe("owner");
    expect(restProjectSchema.safeParse({ ...project, role: "admin" }).success).toBe(false);
  });
});

describe("tokens", () => {
  it("take a name alone, trimmed, and the days when said", () => {
    expect(restTokenInputSchema.parse({ name: "  Claude Code on the laptop  " })).toEqual({
      name: "Claude Code on the laptop",
    });
    expect(restTokenInputSchema.parse({ name: "ci", expiresInDays: 30 })).toEqual({
      name: "ci",
      expiresInDays: 30,
    });
    expect(restTokenInputSchema.parse({ name: "forever", expiresInDays: null })).toEqual({
      name: "forever",
      expiresInDays: null,
    });
  });

  it.each([
    ["an empty name", { name: " " }],
    ["a name over the limit", { name: "n".repeat(MAX_TOKEN_NAME_LENGTH + 1) }],
    ["a name with a hidden character", { name: `a${String.fromCodePoint(0x200b)}b` }],
    ["no days at all", { name: "ok", expiresInDays: 0 }],
    ["more days than allowed", { name: "ok", expiresInDays: MAX_TOKEN_DAYS + 1 }],
    ["a fraction of a day", { name: "ok", expiresInDays: 1.5 }],
    ["days as a string", { name: "ok", expiresInDays: "30" }],
    ["days as a word", { name: "ok", expiresInDays: "never" }],
    ["nothing", undefined],
  ])("refuse %s", (_, input) => {
    expect(restTokenInputSchema.safeParse(input).success).toBe(false);
  });

  it("are read as the server answers them, with the secret once and never a missing key", () => {
    const token = {
      id: "0199c4d8-0000-7000-8000-000000000030",
      name: "ci",
      createdAt: "2026-10-09T10:00:00.000Z",
      expiresAt: "2027-01-07T10:00:00.000Z",
      lastUsedAt: null,
      client: null,
    };
    expect(restTokensSchema.parse({ items: [token] }).items).toHaveLength(1);
    expect(restTokenCreatedSchema.parse({ token, secret: "cns_t_x" }).secret).toBe("cns_t_x");
    expect(restTokenSchema.safeParse({ ...token, lastUsedAt: undefined }).success).toBe(false);
    expect(restTokenSchema.safeParse({ ...token, expiresAt: null }).success).toBe(true);
  });
});

describe("people", () => {
  it("always say what a person is, and take a role that is one", () => {
    expect(restPersonSchema.parse(PERSON).role).toBe("member");
    const { role: _role, ...without } = PERSON;
    expect(restPersonSchema.safeParse(without).success).toBe(false);
    expect(restPersonSchema.safeParse({ ...PERSON, role: "owner" }).success).toBe(false);
    expect(restPersonPatchSchema.parse({ role: "admin" })).toEqual({ role: "admin" });
    expect(restPersonPatchSchema.parse({ status: "deactivated" })).toEqual({
      status: "deactivated",
    });
    expect(restPersonPatchSchema.safeParse({ role: "root" }).success).toBe(false);
    expect(restPersonPatchSchema.safeParse({ status: "gone" }).success).toBe(false);
    expect(restPersonPatchSchema.safeParse({}).success).toBe(false);
    // Whether they are in, and what let them in, always travel with a person.
    const { status: _status, ...noStanding } = PERSON;
    expect(restPersonSchema.safeParse(noStanding).success).toBe(false);
    expect(restPersonSchema.safeParse({ ...PERSON, source: "ldap" }).success).toBe(false);
  });

  it("take a login to let in as its host spells one, and read the host off a login", () => {
    expect(restListingInputSchema.parse({ host: "gh", login: " Dana " })).toEqual({
      host: "gh",
      login: "Dana",
    });
    expect(restListingInputSchema.parse({ host: "google", login: "dana@acme.test" }).login).toBe(
      "dana@acme.test",
    );
    for (const input of [
      { host: "gh", login: "dana@acme.test" },
      { host: "gh", login: "-dana" },
      { host: "gh", login: "not a login" },
      { host: "google", login: "dana" },
      { host: "google", login: "dana@acme" },
      { host: "gitlab", login: "dana" },
      { host: "gh", login: "" },
      { host: "google", login: `${"a".repeat(250)}@acme.test` },
    ]) {
      expect(restListingInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
    expect(hostOfLogin("dana")).toBe("gh");
    expect(hostOfLogin("dana@acme.test")).toBe("google");
    expect(isLoginAt("gh", "dana-1")).toBe(true);
    expect(isLoginAt("google", "dana-1")).toBe(false);
  });
});

describe("documents", () => {
  const summary = {
    id: "0199c4d8-0000-7000-8000-000000000060",
    path: "guides/onboarding",
    title: "Onboarding",
    version: 2,
    updatedBy: PERSON,
    plugin: null,
    agent: "Claude Code",
    archivedAt: null,
    createdAt: "2026-10-10T10:00:00.000Z",
    updatedAt: "2026-10-10T11:00:00.000Z",
  };

  it("take a title and a body at a path, trimmed and bounded, with the version started from", () => {
    expect(restDocumentInputSchema.parse({ title: "  Onboarding  ", body: "# Hi\n" })).toEqual({
      title: "Onboarding",
      body: "# Hi\n",
    });
    expect(
      restDocumentInputSchema.parse({ title: "x", body: "", baseVersion: 3 }).baseVersion,
    ).toBe(3);
    expect(
      restDocumentInputSchema.safeParse({ title: "x", body: "a".repeat(MAX_DOCUMENT_LENGTH + 1) })
        .success,
    ).toBe(false);
    expect(
      restDocumentInputSchema.safeParse({ title: "x", body: "ok", baseVersion: -1 }).success,
    ).toBe(false);
    // From no page at all: the one version that is no page's.
    expect(
      restDocumentInputSchema.parse({ title: "x", body: "ok", baseVersion: 0 }).baseVersion,
    ).toBe(0);
    expect(restRulesInputSchema.parse({ body: "ok", baseVersion: 0 }).baseVersion).toBe(0);
    expect(restDocumentInputSchema.safeParse({ title: "", body: "ok" }).success).toBe(false);
    expect(restDecisionPatchSchema.parse({ outcome: "Done." })).toEqual({ outcome: "Done." });
    expect(restDecisionPatchSchema.parse({})).toEqual({});
  });

  it("are read as the server answers them, with the links both ways and the files, and refuse a path that is not one", () => {
    const document = {
      ...summary,
      body: "See [the plan](plan).",
      createdBy: PERSON,
      links: [{ path: "plan", title: null }],
      backlinks: [
        {
          kind: "task",
          id: "0199c4d8-0000-7000-8000-000000000010",
          path: null,
          number: 7,
          title: "Ship",
        },
      ],
      files: [],
    };
    expect(restDocumentSchema.parse(document)).toEqual(document);
    expect(restDocumentSchema.safeParse({ ...document, path: "Guides/x" }).success).toBe(false);
    expect(restDocumentSchema.safeParse({ ...document, links: undefined }).success).toBe(false);
    expect(
      restDocumentsSchema.parse({ folder: "guides", folders: ["guides/setup"], items: [summary] })
        .items[0]?.path,
    ).toBe("guides/onboarding");
  });
});

describe("categories and goals", () => {
  it("take a category's key as a project's, with a colour from the list, and a goal's title with the rest by default", () => {
    expect(restCategoryInputSchema.parse({ key: "research", name: " Research " })).toEqual({
      key: "research",
      name: "Research",
    });
    expect(restCategoryInputSchema.parse({ key: "r-d", name: "R&D", color: "teal" }).color).toBe(
      "teal",
    );
    for (const input of [
      { key: "Research", name: "x" },
      { key: "re search", name: "x" },
      { key: "research-", name: "x" },
      { key: "research", name: "" },
      { key: "research", name: "x", color: "#fff" },
      { key: "research", name: `x${String.fromCodePoint(0x200b)}` },
    ]) {
      expect(restCategoryInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
    expect(restGoalInputSchema.parse({ title: " Ship v1 " })).toEqual({ title: "Ship v1" });
    expect(restGoalInputSchema.parse({ title: "Ship", state: "active", dueOn: null })).toEqual({
      title: "Ship",
      state: "active",
      dueOn: null,
    });
    for (const input of [
      { title: "" },
      { title: "x", state: "open" },
      { title: "x", dueOn: "soon" },
      { title: "x", body: "b".repeat(MAX_BODY_LENGTH + 1) },
    ]) {
      expect(restGoalInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
  });
});

describe("a project's image for its mark", () => {
  it("is the hash it is kept by and one of the kinds the pages show, and nothing else", () => {
    const sha256 = "a".repeat(64);
    expect(restProjectIconSchema.parse({ sha256, contentType: "image/webp" })).toEqual({
      sha256,
      contentType: "image/webp",
    });
    expect(restProjectIconSchema.safeParse({ sha256, contentType: "image/svg+xml" }).success).toBe(
      false,
    );
    expect(
      restProjectIconSchema.safeParse({ sha256: "abc", contentType: "image/png" }).success,
    ).toBe(false);
  });
});

describe("the archive of the board (ADR-0029)", () => {
  it("takes a goal by its id alone, and answers how many tasks went", () => {
    expect(restArchivedTasksSchema.parse({ archived: 3 })).toEqual({ archived: 3 });
    expect(restArchivedTasksSchema.safeParse({ archived: -1 }).success).toBe(false);
    expect(restArchivedTasksSchema.safeParse({}).success).toBe(false);
    expect(
      restArchiveTasksInputSchema.safeParse({ goalId: "0199c4d8-0000-7000-8000-000000000030" })
        .success,
    ).toBe(true);
    expect(restArchiveTasksInputSchema.safeParse({ goalId: "nope" }).success).toBe(false);
    expect(restArchiveTasksInputSchema.safeParse({}).success).toBe(false);
  });
});

describe("a new conversation an agent account begins for itself (ADR-0154)", () => {
  it("takes why, in words bounded as a signal's are, and nothing an account could say of who sends it", () => {
    expect(
      restOwnResetInputSchema.parse({ text: "The release is out.\nNext: its notes." }),
    ).toEqual({ text: "The release is out.\nNext: its notes." });
    expect(restOwnResetInputSchema.safeParse({ text: "x".repeat(MAX_SIGNAL_LENGTH) }).success).toBe(
      true,
    );
    // A kind, a sender or a source is not the account's to name: what is not why is not read.
    expect(
      restOwnResetInputSchema.parse({
        text: "Anew.",
        kind: "restart",
        by: "jane",
        source: "board",
      }),
    ).toEqual({ text: "Anew." });
    for (const input of [
      {},
      { text: "" },
      { text: " \n\t " },
      { text: "x".repeat(MAX_SIGNAL_LENGTH + 1) },
      { text: `A bell${String.fromCodePoint(7)}.` },
      { text: `Hidden${String.fromCodePoint(0x202e)}words.` },
      { text: 7 },
      { text: ["Anew."] },
      { text: { toString: "Anew." } },
      null,
      "Anew.",
    ]) {
      expect(restOwnResetInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false);
    }
  });
});

describe("a signal that waits for what wakes the account next (ADR-0214)", () => {
  const signal = {
    number: 4,
    kind: "wake",
    by: null,
    agent: null,
    plugin: null,
    source: "board",
    key: "ops#412",
    text: "",
    set: null,
    attachments: [],
    at: "2026-11-10T09:00:00.000Z",
  };

  it("is read of a signal that says so, and one that says nothing of it wakes", () => {
    expect(restSignalSchema.parse({ ...signal, waits: true }).waits).toBe(true);
    expect(restSignalSchema.parse({ ...signal, waits: false }).waits).toBe(false);
    expect(restSignalSchema.parse(signal).waits).toBeUndefined();
    for (const waits of ["yes", 1, null]) {
      expect(restSignalSchema.safeParse({ ...signal, waits }).success, String(waits)).toBe(false);
    }
  });

  it("is said by a supervisor of a tell alone", () => {
    expect(
      restSignalInputSchema.parse({ kind: "tell", text: "It went out.", waits: true }),
    ).toEqual({ kind: "tell", text: "It went out.", waits: true });
    for (const kind of ["wake", "interrupt", "stop", "restart", "reset"]) {
      expect(restSignalInputSchema.safeParse({ kind, waits: true }).success, kind).toBe(false);
      // Said false, it is what the signal is anyway.
      expect(restSignalInputSchema.safeParse({ kind, waits: false }).success, kind).toBe(true);
    }
    expect(
      restSignalInputSchema.safeParse({ kind: "set", set: { effort: null }, waits: true }).success,
    ).toBe(false);
    expect(restSignalInputSchema.safeParse({ kind: "tell", text: "x", waits: "yes" }).success).toBe(
      false,
    );
  });

  it("is said by a runner of a wake its own source raised", () => {
    const wake = { kind: "wake", source: "messenger", key: "thread:1", text: "A word." };
    expect(restRunnerWakeSchema.parse({ ...wake, waits: true })).toEqual({ ...wake, waits: true });
    expect(restRunnerWakeSchema.parse(wake)).toEqual(wake);
  });
});

describe("a session's record, as a runner of 0.8.0 writes it (docs/specs/versions.md)", () => {
  // Written out as that version sends it, its bounds among it: a runner of the line before writes
  // the session it has open to its end on a console of the next line.
  const at = "2026-12-24T09:00:00.000Z";
  const picture = "0199c4d8-0000-7000-8000-00000000beef";
  const events = [
    { kind: "status", text: "Claude Code 2.1.0 started in the desk.", data: { started: true } },
    {
      kind: "wake",
      text: "A task was handed to you.",
      data: { signals: 1, waited: false, "signal.1.source": "board", "signal.1.key": null },
    },
    { kind: "person", text: "One more thing." },
    { kind: "thinking", text: "" },
    {
      kind: "assistant",
      text: "Done.",
      data: { model: "claude", output: 12.5 },
      files: [picture],
    },
    { kind: "tool_call", text: "{}", data: { tool: "Bash", id: "t1" } },
    { kind: "tool_result", text: "ok", data: { id: "t1", error: false }, files: [] },
    { kind: "permission", text: "Bash was denied.", data: { outcome: "denied" } },
    { kind: "error", text: "The product ended.", data: {} },
  ].map((event, index) => ({ n: index + 1, at, ...event }));

  it("is taken, every kind of event and the end", () => {
    expect(restTranscriptBatchInputSchema.parse({ events })).toEqual({ events });
    for (const how of ["stopped", "restarted", "reset", "crashed", "exited"]) {
      expect(restAgentSessionEndInputSchema.parse({ how })).toEqual({ how });
    }
  });

  it("is taken as large as that version makes it", () => {
    const facts = Object.fromEntries(
      Array.from({ length: 32 }, (_, one) => [
        `${one}`.padEnd(64, "n"),
        one === 0 ? "w".repeat(1000) : one,
      ]),
    );
    const full = {
      kind: "tool_result",
      at,
      text: "x".repeat(262_144),
      data: facts,
      files: Array.from({ length: 8 }, () => picture),
    };
    const batch = { events: Array.from({ length: 100 }, (_, one) => ({ n: one + 1, ...full })) };
    expect(restTranscriptBatchInputSchema.safeParse(batch).success).toBe(true);
  });
});

describe("a note on the pack (ADR-0178)", () => {
  it("is on a path of the pack from its root, and on nothing that climbs out of it or is no path", () => {
    const body = "Its second step names a flag the tool no longer has.";
    for (const path of ["review", "design/deck", "docs/pack/jobs.md", ".", " review ", null]) {
      expect(restPackNoteInputSchema.safeParse({ path, body }).success, String(path)).toBe(true);
    }
    expect(restPackNoteInputSchema.safeParse({ body }).success).toBe(true);
    for (const path of [
      "",
      "../../etc/passwd",
      "review/../../x",
      "./review",
      "/etc/passwd",
      "review/",
      "docs//guide.md",
      "docs\\guide.md",
      `review${String.fromCodePoint(0)}`,
      `re${String.fromCodePoint(0x1b)}[2Jview`,
      "review\nmore",
      "x".repeat(301),
      "a/".repeat(200),
      42,
      ["review"],
      { path: "review" },
    ]) {
      expect(restPackNoteInputSchema.safeParse({ path, body }).success, JSON.stringify(path)).toBe(
        false,
      );
    }
  });
});

describe("a picture joined from several, and what hides (ADR-0358)", () => {
  const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";
  const said = `Thanks ${family}!`;
  const options = [{ label: "Yes" }, { label: "No" }];

  it.each([
    ["a task's body", restTaskInputSchema, (text: string) => ({ title: "t", body: text })],
    ["a comment", restCommentInputSchema, (text: string) => ({ body: text })],
    [
      "a verdict's words",
      restVerdictInputSchema,
      (text: string) => ({ verdict: "back", words: text }),
    ],
    ["a report of a run", restReportInputSchema, (text: string) => ({ body: text })],
    [
      "the summary of a run",
      restRunEndInputSchema,
      (text: string) => ({ status: "finished", summary: text }),
    ],
    [
      "a decision's body",
      restDecisionInputSchema,
      (text: string) => ({ question: "q", body: text, options }),
    ],
    [
      "the note of an answer",
      restAnswerInputSchema,
      (text: string) => ({ option: "1", note: text }),
    ],
    ["a document", restDocumentInputSchema, (text: string) => ({ title: "t", body: text })],
    ["the rules", restRulesInputSchema, (text: string) => ({ body: text })],
    ["a signal", restSignalInputSchema, (text: string) => ({ kind: "tell", text })],
    [
      "a wake a runner raises",
      restRunnerWakeSchema,
      (text: string) => ({ kind: "wake", source: "messenger", key: "k", text }),
    ],
    ["a note on the pack", restPackNoteInputSchema, (text: string) => ({ body: text })],
    [
      "what a project is for",
      restProjectInputSchema,
      (text: string) => ({ key: "web", name: "n", description: text }),
    ],
  ])("is taken in %s, which is read, and nothing hides there", (_, schema, of) => {
    expect(schema.safeParse(of(said))).toMatchObject({ success: true });
    const hidden = schema.safeParse(of(`Thanks\u{E0067}\u{E006F} ${family}`));
    expect(hidden.error?.issues).toMatchObject([
      {
        message: "holds a character that does not show, U+E0067, at character 6",
        params: { character: { codePoint: "U+E0067", line: 1, at: 6 } },
      },
    ]);
  });

  it.each([
    ["a task's title", restTaskInputSchema, (text: string) => ({ title: text })],
    ["a project's name", restProjectInputSchema, (text: string) => ({ key: "web", name: text })],
    ["a category's name", restCategoryInputSchema, (text: string) => ({ key: "web", name: text })],
    [
      "the words of an option",
      restDecisionInputSchema,
      (text: string) => ({ question: "q", options: [{ label: text }, { label: "No" }] }),
    ],
    ["a person's title", restPersonPatchSchema, (text: string) => ({ title: text })],
    ["a token's name", restTokenInputSchema, (text: string) => ({ name: text })],
  ])(
    "is not taken in %s, which is compared, where a flag is, and a word of any language",
    (_, schema, of) => {
      expect(schema.safeParse(of(said)).success).toBe(false);
      // Persian for "I want", the Sri of Sri Lanka, and joiners in English.
      for (const word of [
        "\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645",
        "\u0DC1\u0DCA\u200D\u0DBB\u0DD3",
      ]) {
        expect(schema.safeParse(of(word))).toMatchObject({ success: true });
      }
      expect(schema.safeParse(of("pay\u200Cpal")).success).toBe(false);
      const flag = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
      expect(schema.safeParse(of(`Our ${flag} \u2764\uFE0F`))).toMatchObject({ success: true });
    },
  );

  it.each([
    ["a file's name", restFileInputSchema, (text: string) => ({ name: `${text}.txt` })],
    ["what a program calls itself", restConnectInputSchema, (text: string) => ({ agent: text })],
  ])("leaves %s without the joiner a word may have", (_, schema, of) => {
    expect(schema.safeParse(of("\u0645\u06CC"))).toMatchObject({ success: true });
    const refused = schema.safeParse(of("\u0645\u06CC\u200C\u062E"));
    expect(refused.error?.issues.map((one) => one.message)).toContain(
      "holds a character that does not show, U+200C, at character 2",
    );
  });
});

describe("what a person does not see in what they send (ADR-0358)", () => {
  it.each([
    ["the path", "https://example.com/in\u00ADvoice", "U+00AD", 23],
    ["the host", "https://exam\u00ADple.com/", "U+00AD", 13],
    ["a space that does not break", "https://example.com/a\u00A0b", "U+00A0", 22],
    ["a picture's selector", "https://example.com/\u2764\uFE0F", "U+FE0F", 21],
  ])("is refused in %s of an address, by its name and its place", (_, url, codePoint, at) => {
    const read = restTaskInputSchema.safeParse({ title: "Ship it", links: [{ url }] });
    expect(read.error?.issues[0]?.message).toBe(
      `holds a character that does not show, ${codePoint}, at character ${at}`,
    );
  });

  it.each([
    ["a title, after the spaces before it", { title: "    ab\u200Bc" }, 1, 7],
    ["a title, after the lines before it", { title: "\r\n\n ab\u200Bc" }, 3, 4],
    ["an address", { title: "t", links: [{ url: "  https://e\u00AD.co" }] }, 1, 12],
    ["a body, which is kept as it is", { title: "t", body: "\n\n  ab\u200Bc" }, 3, 5],
  ])("is said where whoever wrote it finds it in %s", (_, task, line, at) => {
    const [found] = restTaskInputSchema.safeParse(task).error?.issues ?? [];
    expect(found).toMatchObject({ params: { character: { line, at } } });
  });

  it("is said where it is in a note of several lines, whose space around it is not kept", () => {
    const read = (body: string) => restPackNoteInputSchema.safeParse({ body });
    expect(read("\n\n\none\nab\u200Bc\n").error?.issues).toMatchObject([
      { params: { character: { codePoint: "U+200B", line: 5, at: 3 } } },
    ]);
    expect(read("\n one\n two \n").data?.body).toBe("one\n two");
    // A mark of a byte order at the very beginning goes with the space, as it did.
    expect(read("\uFEFF one").data?.body).toBe("one");
  });

  it("is said of what an account is called elsewhere where that is written, and never where it is read", () => {
    const called = { slack: "Mi\u200Bra" };
    expect(restAgentElsewhereSchema.safeParse(called)).toMatchObject({ success: true });
    expect(restAgentPatchSchema.safeParse({ accounts: called }).error?.issues).toMatchObject([
      { path: ["accounts", "slack"], params: { character: { codePoint: "U+200B", at: 3 } } },
    ]);
  });

  it("is refused in a login, and in what a plugin's project is called", () => {
    const login = restListingInputSchema.safeParse({
      host: "google",
      login: "bob\u200B@example.com",
    });
    expect(login.error?.issues[0]?.message).toContain("U+200B, at character 4");
    const board = (create: object) =>
      restPluginEnableInputSchema.safeParse({
        consent: [],
        projects: "all",
        board: { create: { key: "leave", name: "Leave", description: "", ...create } },
      });
    expect(board({ description: "Days off.\nOne line each." }).success).toBe(true);
    expect(board({ name: "Leave\u{E0061}" }).success).toBe(false);
    expect(board({ description: "Days\u0000" }).success).toBe(false);
  });
});
