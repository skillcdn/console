import { describe, expect, it } from "vitest";
import {
  restAgentRunnerSchema,
  restAgentSessionSchema,
  restAgentStateSchema,
  restCategorySchema,
  restCommentSchema,
  restDecisionSchema,
  restDocumentSchema,
  restEventSchema,
  restGoalSchema,
  restPersonSchema,
  restProjectSchema,
  restRunBriefSchema,
  restRunSchema,
  restSignalSchema,
  restTaskSchema,
  restTranscriptEventSchema,
} from "../schemas.js";
import { neverClient, neverProject } from "./fakes.js";
import {
  ALICE,
  aComment,
  aDecision,
  aDocument,
  aFile,
  aGoal,
  agentAccount,
  anAnswer,
  anEvent,
  aProject,
  aRun,
  aRunBrief,
  aRunner,
  aSession,
  aSignal,
  aStanding,
  aTask,
  aTranscriptEvent,
  BOB,
  CAROL,
  ENGINEERING,
  JUDGED,
  person,
  RHEA,
  UNPLANNED,
} from "./fixtures.js";

describe("what the tests are given of a board", () => {
  // A field a schema gains is added in `fixtures.ts`, once, and this says that it is missing there.
  it.each([
    ["a person", restPersonSchema, person()],
    ["Alice", restPersonSchema, ALICE],
    ["Bob", restPersonSchema, BOB],
    ["Carol", restPersonSchema, CAROL],
    ["Rhea", restPersonSchema, RHEA],
    ["an agent account", restPersonSchema, agentAccount()],
    ["a category", restCategorySchema, ENGINEERING],
    ["a task", restTaskSchema, aTask()],
    ["a goal", restGoalSchema, aGoal()],
    ["a decision", restDecisionSchema, aDecision()],
    [
      "a decision with its answer and a file",
      restDecisionSchema,
      aDecision({ answer: anAnswer(), files: [aFile(41, "first.png")] }),
    ],
    ["a run", restRunSchema, aRun()],
    ["a run in brief", restRunBriefSchema, aRunBrief()],
    ["an event", restEventSchema, anEvent()],
    ["a project", restProjectSchema, aProject()],
    ["a comment", restCommentSchema, aComment()],
    ["a page", restDocumentSchema, aDocument()],
    ["how an account stands", restAgentStateSchema, aStanding("running", "started")],
    ["what a runner says of itself", restAgentRunnerSchema, aRunner()],
    ["a session", restAgentSessionSchema, aSession()],
    ["a word said to an account", restSignalSchema, aSignal(1)],
    ["an event of a session", restTranscriptEventSchema, aTranscriptEvent(1)],
  ])("is %s as the console answers one, with nothing beside it", (_, schema, made) => {
    expect(schema.parse(made)).toEqual(made);
  });

  it.each([...Object.values(JUDGED), ...Object.values(UNPLANNED)])(
    "is the task $title as the console answers one, with nothing beside it",
    (task) => {
      expect(restTaskSchema.parse(task)).toEqual(task);
    },
  );

  it("is a client that fails the test for whatever is asked of it, but for what the test answers", async () => {
    expect(() => neverClient().me()).toThrow("client.me");
    expect(() => neverClient().project("web").tasks()).toThrow("project.tasks");
    const client = neverClient({
      project: () => neverProject({ fileUrl: (id) => `/files/${id}` }),
    });
    expect(client.project("web").fileUrl("a")).toBe("/files/a");
    expect(() => client.project("web").goals()).toThrow("project.goals");
    // Handed on by an `await`, it is not taken for a promise.
    expect(await Promise.resolve(client)).toBe(client);
  });
});
