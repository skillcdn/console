import { describe, expect, it } from "vitest";
import { boundOf, boundsNear, DEFAULT_QUOTAS, nearBound, quotasOf } from "./quotas.js";

describe("quotasOf", () => {
  it("keeps the package's bounds where nothing is said, and a bound left undefined", () => {
    expect(quotasOf(undefined)).toEqual(DEFAULT_QUOTAS);
    expect(quotasOf({ people: undefined, tasksPerProject: 3 })).toEqual({
      ...DEFAULT_QUOTAS,
      tasksPerProject: 3,
    });
  });

  it("lays a workspace's own bounds over its set's, without end where no moment is named", () => {
    const quotas = quotasOf(
      { people: 5, plugins: 2 },
      { quotas: { people: 9, storedBytes: 100 }, until: undefined },
    );
    expect(quotas.people).toBe(9);
    expect(quotas.storedBytes).toBe(100);
    expect(quotas.plugins).toBe(2);
    expect(quotas.agentAccounts).toBe(Number.POSITIVE_INFINITY);
  });

  it("ends a workspace's own bounds at their moment, by the clock as each is asked", () => {
    let now = new Date("2031-02-28T23:59:59.000Z");
    const quotas = quotasOf(
      { people: 5 },
      { quotas: { people: 9, plugins: 4 }, until: new Date("2031-03-01T00:00:00.000Z") },
      { now: () => now },
    );
    expect(quotas.people).toBe(9);
    expect(quotas.plugins).toBe(4);
    expect(quotas.tasksPerProject).toBe(DEFAULT_QUOTAS.tasksPerProject);
    // The very object, asked a second later: nothing read the row again.
    now = new Date("2031-03-01T00:00:00.000Z");
    expect(quotas.people).toBe(5);
    expect(quotas.plugins).toBe(Number.POSITIVE_INFINITY);
    // What is spread from it is what holds at that moment.
    expect({ ...quotas }).toEqual({ ...DEFAULT_QUOTAS, people: 5 });
  });

  it("gives the set's bounds where the row's own say nothing", () => {
    expect(quotasOf({ people: 5 }, { quotas: {}, until: new Date(0) })).toEqual({
      ...DEFAULT_QUOTAS,
      people: 5,
    });
  });
});

describe("what stands near a bound", () => {
  it("is from four fifths of it, and never where no bound is set", () => {
    expect(nearBound(7, 10)).toBe(false);
    expect(nearBound(8, 10)).toBe(true);
    expect(nearBound(12, 10)).toBe(true);
    expect(nearBound(1_000_000, Number.POSITIVE_INFINITY)).toBe(false);
    // A bound of nothing is always met.
    expect(nearBound(0, 0)).toBe(true);
  });

  it("reads the workspace's bounds by the names the usage page calls them", () => {
    const quotas = quotasOf({ projectsPerWorkspace: 10, people: 5, storedBytes: 1000 });
    expect(boundOf(quotas, "projects")).toBe(10);
    expect(boundOf(quotas, "people")).toBe(5);
    expect(
      boundsNear(quotas, {
        projects: 8,
        people: 3,
        agentAccounts: 400,
        storedBytes: 1000,
        plugins: 9,
      }),
    ).toEqual(["projects", "storedBytes"]);
  });

  it("tells nobody of a bound on what the workspace holds nothing of", () => {
    const none = { projects: 0, people: 1, agentAccounts: 0, storedBytes: 0, plugins: 0 };
    const quotas = quotasOf({ agentAccounts: 0, plugins: 0 });
    expect(boundsNear(quotas, none)).toEqual([]);
    // One that was on before the bound came is over it, and said.
    expect(boundsNear(quotas, { ...none, plugins: 1 })).toEqual(["plugins"]);
  });
});
