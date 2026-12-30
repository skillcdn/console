import { describe, expect, it } from "vitest";
import {
  HELD,
  TOLD_APART,
  tablesKept,
  writersOfKept,
  writersUntold,
} from "../testing/kept-writers.js";

// A member who was erased keeps no row but their own (ADR-0352), and a request, a job or a
// plugin that was decided before may write one after. Each writer refuses it, and which ones
// there are is read out of the sources here: whoever adds one says how it is held.

describe("the writers of a row that is kept for a member", () => {
  it("each say how one for a member who was erased is held off", () => {
    expect(writersOfKept()).toEqual(Object.keys(HELD).sort());
  });

  it("are written so that the sources say which table: by its own name in the schema", () => {
    expect(writersUntold()).toEqual(Object.keys(TOLD_APART).sort());
  });

  it("are found in whichever form one is added", () => {
    const added = {
      "db/queries/added.ts": [
        "export async function twice(tx) {",
        "  await tx.insert(taskFollows).values(asked);",
        "  await tx",
        "    .insert(",
        "      taskFollows,",
        "    )",
        "    .values(notAsked);",
        "}",
        "async function byValue(tx) {",
        "  for (const table of [taskFollows]) await tx.insert(table).values({});",
        "  await tx.insert(chosen(taskFollows)).values({});",
        "}",
        "const inWords = (tx) => tx.execute(sql`INSERT INTO task_follows (id) values (1)`);",
        "class Follows {",
        "  async #through(tx) {",
        "    await tx.insert(schema.taskFollows).values({});",
        `    await tx.execute(sql\`insert into \${taskFollows} (id) values (1)\`);`,
        `    await tx.execute(sql\`insert into \${table} (id) values (1)\`);`,
        "  }",
        "}",
      ].join("\n"),
    };
    expect(writersOfKept(added)).toEqual([
      "db/queries/added.ts: through taskFollows",
      "db/queries/added.ts: twice taskFollows",
      "db/queries/added.ts: twice taskFollows (2)",
    ]);
    expect(writersUntold(added)).toEqual([
      "db/queries/added.ts: byValue chosen(taskFollows",
      "db/queries/added.ts: byValue table",
      'db/queries/added.ts: inWords "task_follows"',
      "db/queries/added.ts: through schema.taskFollows",
      "db/queries/added.ts: through table",
    ]);
  });

  it("are looked for in every table an erasure empties, each of which has one", () => {
    const written = new Set(writersOfKept().map((one) => one.split(" ").at(-1)));
    expect(tablesKept().filter((table) => !written.has(table))).toEqual([]);
    expect(tablesKept()).toEqual(
      expect.arrayContaining(["agentProductSignIns", "agentWriters", "notifications", "sessions"]),
    );
  });
});
