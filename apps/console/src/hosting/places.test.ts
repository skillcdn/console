import { describe, expect, it } from "vitest";
import { createPlaces, createRoom } from "./places.js";

// How many calls run at once at the console (ADR-0380): in the order they came, a workspace so
// many, and a place left to those that only hand a message over.

const never = new AbortController().signal;

/** Asks for places by name, and says who has one. */
function asking(bounds: Parameters<typeof createPlaces>[0]) {
  const places = createPlaces(bounds);
  const has: string[] = [];
  const releases = new Map<string, () => void>();
  return {
    places,
    has,
    ask: async (name: string, workspace: string, long = false, signal = never) => {
      const release = await places.take({ workspace, long, signal });
      if (release !== undefined) {
        has.push(name);
        releases.set(name, release);
      }
      return release;
    },
    leave: (name: string) => {
      has.splice(has.indexOf(name), 1);
      releases.get(name)?.();
    },
  };
}
const settled = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("the places of the calls", () => {
  it("are given in the order they were asked for, so many at once", async () => {
    const at = asking({ atOnce: 2, aWorkspace: 2 });
    for (const name of ["a", "b", "c", "d"]) {
      void at.ask(name, name);
    }
    await settled();
    expect(at.has).toEqual(["a", "b"]);
    at.leave("b");
    await settled();
    expect(at.has).toEqual(["a", "c"]);
    at.leave("a");
    at.leave("c");
    await settled();
    expect(at.has).toEqual(["d"]);
  });

  it("are so many a workspace, and the next workspace is let past one that has them", async () => {
    const at = asking({ atOnce: 3, aWorkspace: 1 });
    void at.ask("a1", "a");
    void at.ask("a2", "a");
    void at.ask("b1", "b");
    await settled();
    expect(at.has).toEqual(["a1", "b1"]);
    at.leave("a1");
    await settled();
    expect(at.has).toEqual(["b1", "a2"]);
  });

  it("leave one to the calls that hand a message over, however many turns wait", async () => {
    const at = asking({ atOnce: 2, aWorkspace: 2 });
    void at.ask("turn1", "a", true);
    void at.ask("turn2", "b", true);
    await settled();
    expect(at.has).toEqual(["turn1"]);
    void at.ask("message", "c");
    await settled();
    expect(at.has).toEqual(["turn1", "message"]);
    // With one place in all a turn has it: it would never run otherwise.
    const one = asking({ atOnce: 1, aWorkspace: 1 });
    void one.ask("turn", "a", true);
    await settled();
    expect(one.has).toEqual(["turn"]);
  });

  it("leave one of a workspace's own to them too, whatever room there is beside", async () => {
    const at = asking({ atOnce: 8, aWorkspace: 3 });
    for (const name of ["turn1", "turn2", "turn3"]) {
      void at.ask(name, "a", true);
    }
    void at.ask("other", "b", true);
    await settled();
    expect(at.has).toEqual(["turn1", "turn2", "other"]);
    void at.ask("message", "a");
    await settled();
    expect(at.has).toEqual(["turn1", "turn2", "other", "message"]);
    // The place it gave up is a message's still, and that of a turn the next turn's.
    at.leave("message");
    await settled();
    expect(at.has).toEqual(["turn1", "turn2", "other"]);
    at.leave("turn1");
    await settled();
    expect(at.has).toEqual(["turn2", "other", "turn3"]);
  });

  it("are not kept for whoever gave the wait up, and a place given up twice is one place", async () => {
    const at = asking({ atOnce: 1, aWorkspace: 1 });
    await at.ask("a", "a");
    const gaveUp = new AbortController();
    const waiting = at.ask("b", "b", false, gaveUp.signal);
    void at.ask("c", "c");
    void at.ask("d", "d");
    gaveUp.abort();
    expect(await waiting).toBeUndefined();
    at.leave("a");
    at.leave("a");
    await settled();
    expect(at.has).toEqual(["c"]);
    expect(await at.ask("late", "x", false, AbortSignal.abort())).toBeUndefined();
  });
});

describe("the room of what waits for a person", () => {
  it("is there or is not, so much in all and so much a workspace, and is given up once", () => {
    const room = createRoom({ atOnce: 3, aWorkspace: 2 });
    const first = room.take("a");
    expect([first, room.take("a")].every((leave) => leave !== undefined)).toBe(true);
    expect(room.take("a")).toBeUndefined();
    const other = room.take("b");
    expect(other).toBeDefined();
    // All of it is taken, by whichever workspace.
    expect(room.take("c")).toBeUndefined();
    first?.();
    first?.();
    expect(room.take("c")).toBeDefined();
    expect(room.take("a")).toBeUndefined();
    other?.();
    expect(room.take("a")).toBeDefined();
    expect(room.take("a")).toBeUndefined();
  });
});
