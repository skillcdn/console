import { afterEach, describe, expect, it, vi } from "vitest";
import { EXIT } from "./cli.js";
import { COMMENT, ME, PERSON, RULES, RUN, TASK, WHEN } from "./testing/board.js";
import { accounts, fakeConsole, harness, IN, OPEN_RUNS, SIGNED_IN } from "./testing/cli.js";

// The command where the library of a pack's reads does not load.

describe("the command where the library of a pack's reads does not load (ADR-0179, ADR-0186)", () => {
  afterEach(() => {
    vi.doUnmock("./pack.js");
    vi.resetModules();
  });

  it("spells its lines all the same, since a take and an invitation read no pack", async () => {
    vi.resetModules();
    vi.doMock("./pack.js", () => {
      throw new Error("The library is not there.");
    });
    const { runCli: withoutTheLibrary } = await import("./cli.js");
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "POST /api/v1/agents/mira/invitation": {
        status: 201,
        body: {
          invitation: {
            createdAt: WHEN,
            expiresAt: "2026-10-16T10:00:00.000Z",
            by: { ...PERSON, id: "0199c4d8-0000-7000-8000-000000000002", login: "bob" },
          },
          code: "ABCD-EFGH",
          command: "console agent setup --console https://console.test --code ABCD-EFGH",
        },
      },
    });
    // The take began its run: it says so, and the job's skill by two lines to run, with where
    // the pack is read as it was given. The words are spelled by the line's own entry point of
    // the skillcdn command, which a take loads where it begins, and the reads of a pack are not
    // asked for: they are mocked away here, and the line is whole.
    const took = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--project", "web"], took.io)).toBe(EXIT.ok);
    expect(took.out()).toContain(`Run ${RUN.id} began on #7 Fix the parser`);
    expect(took.out()).toContain(
      "\nFirst, the job's skill: console skill <path> --project web for the one the task names; else console skills --kinds --project web says whether the pack has skills for a job of this kind, and how one is found. Of another kind, or where none fits, go on.\n",
    );
    expect(took.err()).toBe("");
    // Where a word of it has no spelling every shell takes, the two commands are named in a
    // sentence and no line is printed.
    const unspelled = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--account", "it's $me"], unspelled.io)).toBe(
      EXIT.ok,
    );
    expect(unspelled.out()).toContain(
      "\nFirst, the job's skill: console skill <path> for the one the task names; else console skills --kinds says whether the pack has skills for a job of this kind, and how one is found; each asked with --account as this take was, quoted for your shell. Of another kind, or where none fits, go on.\n",
    );
    // The invitation is made and its line written: said, with the file as a word of a line.
    const invited = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async (path) => (path.startsWith("/") ? path : `/home/bob/${path}`),
    });
    expect(
      await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], invited.io),
    ).toBe(EXIT.ok);
    expect(invited.out()).toContain("Its line is written to /home/bob/line.md");
    expect(invited.out()).toContain("--file /home/bob/line.md --to <member>");
    expect(invited.err()).toBe("");
    // A path with no spelling every shell takes is named in words.
    const odd = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async () => "/home/bob/it's $HOME/line.md",
    });
    expect(await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], odd.io)).toBe(
      EXIT.ok,
    );
    expect(odd.out()).toContain("--file <the file's path, quoted for your shell> --to <member>");
  });
});
