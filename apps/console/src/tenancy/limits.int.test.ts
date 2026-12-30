import process from "node:process";
import { describe, expect, it } from "vitest";
import { listOperatorActs } from "../db/control/audit.js";
import {
  findWorkspaceRow,
  setWorkspaceLimits,
  type WorkspaceRow,
} from "../db/control/workspaces.js";
import { DEFAULT_QUOTAS, quotasOf } from "../quotas.js";
import { workspacesOf } from "../testing/workspaces.js";
import { runWorkspaceAdmin } from "./admin.js";
import { limitsMark } from "./limits.js";
import { workspaceConfigOf } from "./unit-config.js";

// What a workspace is held to (ADR-0365), against a real control database: the operator's word
// writes the set and the bounds of its own on the workspace's row, and the configuration a unit
// is built from reads them, the set's first and the row's own over them while they hold.

const SETS = {
  default: { people: 5, projectsPerWorkspace: 10 },
  large: {
    people: 50,
    storedBytes: 1_000_000,
    protect: { pointsPerMinute: 600, atOnce: 8, busyMsPerMinute: 30_000 },
  },
};

const deployment = workspacesOf(process.env.TEST_DATABASE_URL, ["acme", "globex"], {
  environment: { WORKSPACE_LIMIT_SETS: JSON.stringify(SETS) },
});

const NOW = new Date("2031-03-01T12:00:00.000Z");
const clock = { now: () => NOW };

const limits = (...words: string[]) =>
  runWorkspaceAdmin(deployment.config, ["workspace", "limits", ...words], {
    control: deployment.control,
    clock,
  });

const rowOf = async (slug: string): Promise<WorkspaceRow> => {
  const row = await findWorkspaceRow(deployment.control, { slug });
  if (row === undefined) {
    throw new Error(`no workspace is called ${slug}`);
  }
  return row;
};

/** The quotas a unit of the workspace holds its board to, at a moment. */
const quotasAt = async (slug: string, at: Date) => {
  const unit = workspaceConfigOf(deployment.config, await rowOf(slug));
  if (unit === undefined) {
    throw new Error("the workspace's keys do not open");
  }
  return { ...quotasOf(unit.quotas, unit.limits.own, { now: () => at }) };
};

describe("admin workspace limits", () => {
  it("says what a workspace that names no set is held to: the deployment's default", async () => {
    expect(await limits("acme")).toEqual({
      refused: false,
      said: ["acme is held to the set default", "  projectsPerWorkspace: 10", "  people: 5"].join(
        "\n",
      ),
    });
    expect(await quotasAt("acme", NOW)).toEqual({
      ...DEFAULT_QUOTAS,
      people: 5,
      projectsPerWorkspace: 10,
    });
    expect((await listOperatorActs(deployment.control))[0]).toMatchObject({
      act: "workspace limits",
      outcome: "done",
      detail: { slug: "acme", read: true },
    });
  });

  it("puts a workspace in a named set, which its units are then built from", async () => {
    expect(await limits("acme", "--set", "large")).toEqual({
      refused: false,
      said: [
        "acme is held to the set large",
        "  people: 50",
        "  storedBytes: 1000000",
        "  of one process in a minute: 600 points (600 at once after a pause), 8 requests in flight, 30000 ms of answering",
        "  and each credential of it: 300 points (300 at once after a pause), 4 requests in flight, 15000 ms of answering",
      ].join("\n"),
    });
    expect(await rowOf("acme")).toMatchObject({
      limitSet: "large",
      limits: null,
      limitsUntil: null,
    });
    const unit = workspaceConfigOf(deployment.config, await rowOf("acme"));
    expect(unit?.limits.protect).toEqual({
      pointsPerMinute: 600,
      burst: 600,
      atOnce: 8,
      busyMsPerMinute: 30_000,
    });
    // The set whole: what `default` says is not laid under another set.
    expect(await quotasAt("acme", NOW)).toEqual({
      ...DEFAULT_QUOTAS,
      people: 50,
      storedBytes: 1_000_000,
    });
    // The other workspace is as it was.
    expect(await quotasAt("globex", NOW)).toEqual({
      ...DEFAULT_QUOTAS,
      people: 5,
      projectsPerWorkspace: 10,
    });
    expect((await listOperatorActs(deployment.control))[0]).toMatchObject({
      act: "workspace limits",
      outcome: "done",
      detail: { slug: "acme", set: "large" },
    });
  });

  it("refuses a set the setting does not hold, and names those it holds", async () => {
    expect(await limits("acme", "--set", "huge")).toEqual({
      refused: true,
      said: "WORKSPACE_LIMIT_SETS names no set called huge: it names default, large",
    });
    expect((await rowOf("acme")).limitSet).toBe("large");
    expect(await limits("nobody", "--set", "large")).toEqual({
      refused: true,
      said: "no workspace is called nobody: admin workspace list says which there are",
    });
  });

  it("gives a workspace bounds of its own until a day, which end by themselves", async () => {
    expect(
      await limits("acme", "--limit", "people=80", "--limit", "plugins=2", "--until", "2031-03-31"),
    ).toEqual({
      refused: false,
      said: [
        "acme is held to the set large",
        "  people: 50",
        "  storedBytes: 1000000",
        "  of one process in a minute: 600 points (600 at once after a pause), 8 requests in flight, 30000 ms of answering",
        "  and each credential of it: 300 points (300 at once after a pause), 4 requests in flight, 15000 ms of answering",
        "bounds of its own, until 2031-04-01T00:00:00.000Z:",
        "  people: 80",
        "  plugins: 2",
      ].join("\n"),
    });
    expect(await rowOf("acme")).toMatchObject({
      limitSet: "large",
      limits: { people: 80, plugins: 2 },
      limitsUntil: new Date("2031-04-01T00:00:00.000Z"),
    });
    expect(await quotasAt("acme", new Date("2031-03-31T23:59:59.000Z"))).toEqual({
      ...DEFAULT_QUOTAS,
      people: 80,
      storedBytes: 1_000_000,
      plugins: 2,
    });
    expect(await quotasAt("acme", new Date("2031-04-01T00:00:00.000Z"))).toEqual({
      ...DEFAULT_QUOTAS,
      people: 50,
      storedBytes: 1_000_000,
    });
    // The record says what it was held to before, and what after (ADR-0367).
    const act = (await listOperatorActs(deployment.control))[0];
    expect(act).toMatchObject({
      act: "workspace limits",
      outcome: "done",
      detail: {
        slug: "acme",
        bounds: ["people", "plugins"],
        until: "2031-04-01T00:00:00.000Z",
        before: "large",
        after: "large people=80 plugins=2 until 2031-04-01T00:00:00.000Z",
      },
    });
  });

  it("adds a bound to those a workspace has, and holds them without end where told", async () => {
    await limits("acme", "--limit", "agentAccounts=3", "--until", "none");
    expect(await rowOf("acme")).toMatchObject({
      limits: { people: 80, plugins: 2, agentAccounts: 3 },
      limitsUntil: null,
    });
    expect((await quotasAt("acme", new Date("2040-01-01T00:00:00.000Z"))).agentAccounts).toBe(3);
  });

  it("refuses an end that is past, and an end with nothing to end", async () => {
    expect(await limits("acme", "--until", "2031-02-28")).toEqual({
      refused: true,
      said: "that end is past already: say a day to come, or none for without end",
    });
    expect(await limits("globex", "--until", "2031-03-31")).toEqual({
      refused: true,
      said: "an end needs bounds of its own to end: say them with --limit <bound>=<number>",
    });
    expect((await listOperatorActs(deployment.control))[0]).toMatchObject({
      act: "workspace limits",
      outcome: "refused",
      detail: { slug: "globex" },
    });
    expect(await rowOf("globex")).toMatchObject({ limits: null, limitsUntil: null });
  });

  it("takes a workspace's own bounds away, and puts it back in the default", async () => {
    expect(await limits("acme", "--clear", "--set", "none")).toEqual({
      refused: false,
      said: ["acme is held to the set default", "  projectsPerWorkspace: 10", "  people: 5"].join(
        "\n",
      ),
    });
    expect(await rowOf("acme")).toMatchObject({ limitSet: null, limits: null, limitsUntil: null });
    // Cleared and given anew in one word: what it had is gone, what was said is all it has.
    await limits("acme", "--limit", "people=7");
    await limits("acme", "--clear", "--limit", "plugins=1");
    expect((await rowOf("acme")).limits).toEqual({ plugins: 1 });
    // Its end is cleared with what it ended: what is said after it is for good, unless it says.
    await limits("acme", "--until", "2031-03-31");
    await limits("acme", "--clear", "--limit", "plugins=2");
    expect(await rowOf("acme")).toMatchObject({ limits: { plugins: 2 }, limitsUntil: null });
    await limits("acme", "--clear");
  });

  it("writes down of changes that come together what each found and what it left", async () => {
    await Promise.all([20, 30, 10].map((people) => limits("acme", "--limit", `people=${people}`)));
    const acts = (await listOperatorActs(deployment.control)).slice(0, 3);
    const [last, middle, first] = acts.map(({ detail }) => detail);
    expect(first?.before).toBe("default");
    expect(middle?.before).toBe(first?.after);
    expect(last?.before).toBe(middle?.after);
    expect(last?.after).toBe(`default people=${(await rowOf("acme")).limits?.people}`);
    await limits("acme", "--clear");
  });
});

describe("the mark of what a workspace is held to", () => {
  it("is another where the set, a bound or the end alone is, and the same in whatever order they are kept", () => {
    type Held = Parameters<typeof limitsMark>[0];
    const markOf = (over: Partial<Held> = {}) =>
      limitsMark({
        limitSet: "large",
        limits: { people: 40, projectsPerWorkspace: 3 },
        limitsUntil: new Date("2031-05-01T00:00:00.000Z"),
        ...over,
      });
    const marks = [
      markOf(),
      markOf({ limitSet: null }),
      markOf({ limits: { people: 41, projectsPerWorkspace: 3 } }),
      markOf({ limits: { people: 40 } }),
      // One this image does not read counts as those it does.
      markOf({ limits: { people: 40, projectsPerWorkspace: 3, ofALaterVersion: 1 } }),
      markOf({ limitsUntil: new Date("2031-06-01T00:00:00.000Z") }),
      markOf({ limitsUntil: null }),
    ];
    expect(new Set(marks).size).toBe(marks.length);
    expect(markOf({ limits: { projectsPerWorkspace: 3, people: 40 } })).toBe(markOf());
  });
});

describe("a workspace whose own bounds ended", () => {
  const later = new Date("2031-06-01T12:00:00.000Z");
  const then = (...words: string[]) =>
    runWorkspaceAdmin(deployment.config, ["workspace", "limits", "acme", ...words], {
      control: deployment.control,
      clock: { now: () => later },
    });

  it("is held to one given after that, without an end where none is said, and to none of those that ended", async () => {
    await limits("acme", "--limit", "people=80", "--until", "2031-03-31");
    expect(await then("--limit", "plugins=4")).toEqual({
      refused: false,
      said: [
        "acme is held to the set default",
        "  projectsPerWorkspace: 10",
        "  people: 5",
        "bounds of its own, without end:",
        "  plugins: 4",
      ].join("\n"),
    });
    expect(await rowOf("acme")).toMatchObject({ limits: { plugins: 4 }, limitsUntil: null });
    expect(await quotasAt("acme", later)).toMatchObject({ people: 5, plugins: 4 });
  });

  it("is given another until a day, and what ended before stays ended", async () => {
    await limits("acme", "--clear", "--limit", "people=80", "--until", "2031-03-31");
    await then("--limit", "plugins=4", "--until", "2031-06-30");
    expect(await rowOf("acme")).toMatchObject({
      limits: { plugins: 4 },
      limitsUntil: new Date("2031-07-01T00:00:00.000Z"),
    });
    expect(await quotasAt("acme", later)).toMatchObject({ people: 5, plugins: 4 });
  });

  it("is told that they ended where only another end is said: which it is to have again is the operator's to say", async () => {
    await limits("acme", "--clear", "--limit", "people=80", "--until", "2031-03-31");
    for (const end of ["2031-06-30", "none"]) {
      expect(await then("--until", end), end).toEqual({
        refused: true,
        said: "its own bounds ended 2031-04-01T00:00:00.000Z: say those it is to have again with --limit <bound>=<number>",
      });
    }
    expect(await rowOf("acme")).toMatchObject({ limits: { people: 80 } });
    // Put in a set, it is held to that set, and what ended does not come back without an end.
    await then("--set", "large");
    expect(await quotasAt("acme", later)).toMatchObject({ people: 50 });
    expect(await rowOf("acme")).toMatchObject({ limits: null, limitsUntil: null });
    await then("--set", "none");
  });
});

describe("a workspace whose row keeps a bound this image does not read", () => {
  it("is held to those it reads, and every word of the operator's names the others", async () => {
    // As a later image writes it, one that knows a bound this one does not.
    const row = await rowOf("acme");
    const kept = { people: 80, laterBound: 3 };
    await setWorkspaceLimits(deployment.control, row.id, { limits: kept, limitsUntil: null });
    expect(await quotasAt("acme", NOW)).toMatchObject({ people: 80 });
    const named =
      "acme keeps bounds of its own that this image does not read, and is not held to them: laterBound";
    expect(await limits("acme")).toEqual({
      refused: false,
      said: [
        "acme is held to the set default",
        "  projectsPerWorkspace: 10",
        "  people: 5",
        "bounds of its own, without end:",
        "  people: 80",
        named,
      ].join("\n"),
    });
    const options = { control: deployment.control, clock };
    const listed = await runWorkspaceAdmin(deployment.config, ["workspace", "list"], options);
    expect("said" in listed ? listed.said : "").toContain(
      ", bounds of its own, bounds of its own that do not read",
    );
    const checked = await runWorkspaceAdmin(deployment.config, ["workspace", "check"], options);
    expect("said" in checked ? checked.said.split("\n") : []).toContain(`  ${named}`);
    expect(checked).toMatchObject({ refused: false });
    // Another bound given leaves it as it is, for the image that reads it; cleared, it is gone.
    await limits("acme", "--limit", "plugins=2");
    expect((await rowOf("acme")).limits).toEqual({ ...kept, plugins: 2 });
    await limits("acme", "--clear");
    expect((await rowOf("acme")).limits).toBeNull();
  });
});

describe("a workspace whose row names a set the deployment holds no more", () => {
  it("is served by the default, and the operator's words say so", async () => {
    await limits("globex", "--set", "large");
    // The setting is written again without that set, and the processes started again.
    const without = deployment.configWith({
      WORKSPACE_LIMIT_SETS: JSON.stringify({ default: SETS.default }),
    });
    const unit = workspaceConfigOf(without, await rowOf("globex"));
    expect(unit?.quotas).toMatchObject({ people: 5, projectsPerWorkspace: 10 });
    expect(unit?.limits.protect).toBeUndefined();
    const options = { control: deployment.control, clock };
    expect(await runWorkspaceAdmin(without, ["workspace", "limits", "globex"], options)).toEqual({
      refused: false,
      said: [
        "globex names the set large, which WORKSPACE_LIMIT_SETS does not hold: it is held to default until the setting names it again, or admin workspace limits globex --set says another",
        "  projectsPerWorkspace: 10",
        "  people: 5",
      ].join("\n"),
    });
    const listed = await runWorkspaceAdmin(without, ["workspace", "list"], options);
    expect("said" in listed ? listed.said.split("\n")[2] : "").toMatch(
      /^ {2}globex \(globex\), globex\.console\.example\.com, active, schema \S+, database \S+, set large$/,
    );
    const checked = await runWorkspaceAdmin(without, ["workspace", "check"], options);
    const said = "said" in checked ? checked.said.split("\n") : [];
    expect(said).toContain("to know:");
    expect(said).toContain(
      "  globex names the set large, which WORKSPACE_LIMIT_SETS does not hold: it is held to default",
    );
    // Something to know, and nothing amiss: the check holds as it held.
    expect(checked).toMatchObject({ refused: false });
    // Where the deployment writes no set at all, the workspace is held to the console's own bounds.
    const none = deployment.configWith({ WORKSPACE_LIMIT_SETS: "" });
    expect(workspaceConfigOf(none, await rowOf("globex"))?.quotas).toEqual({
      fileBytesPerProject: undefined,
    });
    await limits("globex", "--set", "none");
  });
});
