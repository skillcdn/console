import { describe, expect, it } from "vitest";
import { DEFAULT_QUOTAS } from "../quotas.js";
import {
  boundTyped,
  eachOf,
  LIMIT_SETS_AT_MOST,
  LIMIT_SETS_CHARACTERS_AT_MOST,
  limitsOf,
  ownBoundsRead,
  parseLimitSets,
} from "./limit-sets.js";

const setsOf = (value: unknown) => {
  const parsed = parseLimitSets(typeof value === "string" ? value : JSON.stringify(value));
  if ("problems" in parsed) {
    throw new Error(`not read: ${parsed.problems.join("; ")}`);
  }
  return parsed.sets;
};

const problemsOf = (value: unknown): string[] => {
  const parsed = parseLimitSets(typeof value === "string" ? value : JSON.stringify(value));
  if ("sets" in parsed) {
    throw new Error("expected the setting to be refused");
  }
  return parsed.problems;
};

describe("parseLimitSets", () => {
  it("holds no set where the setting is unset or blank", () => {
    expect(setsOf("").size).toBe(0);
    expect(setsOf("  \n").size).toBe(0);
    const unset = parseLimitSets(undefined);
    expect("sets" in unset && unset.sets.size).toBe(0);
  });

  it("reads named sets of the console's bounds, and what a set lets a workspace take", () => {
    const sets = setsOf({
      default: { people: 5, agentAccounts: 2 },
      large: {
        people: 50,
        storedBytes: 1_000_000,
        plugins: 3,
        projectsPerWorkspace: 20,
        protect: { pointsPerMinute: 600, atOnce: 8, busyMsPerMinute: 30_000 },
      },
    });
    expect([...sets.keys()]).toEqual(["default", "large"]);
    expect(sets.get("default")).toEqual({
      quotas: { people: 5, agentAccounts: 2 },
      protect: undefined,
    });
    expect(sets.get("large")).toEqual({
      quotas: { people: 50, storedBytes: 1_000_000, plugins: 3, projectsPerWorkspace: 20 },
      // A burst left out is a minute's points.
      protect: { pointsPerMinute: 600, burst: 600, atOnce: 8, busyMsPerMinute: 30_000 },
    });
    expect(
      setsOf({
        small: { protect: { pointsPerMinute: 60, burst: 10, atOnce: 2, busyMsPerMinute: 5000 } },
      }).get("small")?.protect?.burst,
    ).toBe(10);
  });

  it("reads what each credential may take beside the workspace's, or halves the workspace's", () => {
    const said = setsOf({
      small: {
        protect: {
          pointsPerMinute: 60,
          atOnce: 3,
          busyMsPerMinute: 5001,
          credential: { pointsPerMinute: 20, atOnce: 1, busyMsPerMinute: 900 },
        },
      },
      large: { protect: { pointsPerMinute: 3, burst: 9, atOnce: 2, busyMsPerMinute: 30_000 } },
    });
    const small = said.get("small")?.protect;
    const large = said.get("large")?.protect;
    if (small === undefined || large === undefined) {
      throw new Error("a set lost its protect");
    }
    expect(small).toEqual({
      pointsPerMinute: 60,
      burst: 60,
      atOnce: 3,
      busyMsPerMinute: 5001,
      // Its burst left out is its own minute's points, not the workspace's.
      credential: { pointsPerMinute: 20, burst: 20, atOnce: 1, busyMsPerMinute: 900 },
    });
    expect(eachOf(small)).toEqual(small.credential);
    // Half, rounded up, and always less than the whole.
    expect(large.credential).toBeUndefined();
    expect(eachOf(large)).toEqual({
      pointsPerMinute: 2,
      burst: 5,
      atOnce: 1,
      busyMsPerMinute: 15_000,
    });
  });

  it("takes a name that an object would answer of itself as a name and nothing else", () => {
    const sets = setsOf('{"constructor": {"people": 3}}');
    expect(sets.get("constructor")).toEqual({ quotas: { people: 3 }, protect: undefined });
    expect(sets.get("toString")).toBeUndefined();
    // `__proto__` is no name a set may have: it does not begin with a letter.
    expect(problemsOf('{"__proto__": {"people": 9}}')).toEqual([
      "a set's name is lowercase letters, digits and hyphens, a letter first, forty at most",
    ]);
  });

  it("refuses what is not a JSON object of named sets", () => {
    for (const text of ["{", "[]", "null", "3", '"default"', "people=3", "{'default':{}}"]) {
      expect(problemsOf(text), text).toEqual(["must be a JSON object of named sets"]);
    }
  });

  it("refuses a setting longer than its bound before reading it, and more sets than it names", () => {
    const long = JSON.stringify({ default: { people: 1 } }).padEnd(
      LIMIT_SETS_CHARACTERS_AT_MOST + 1,
      " ",
    );
    expect(problemsOf(long)).toEqual([
      `is longer than ${LIMIT_SETS_CHARACTERS_AT_MOST} characters`,
    ]);
    const many = Object.fromEntries(
      Array.from({ length: LIMIT_SETS_AT_MOST + 1 }, (_, at) => [`s${at}`, {}]),
    );
    expect(problemsOf(many)).toEqual([`names more than ${LIMIT_SETS_AT_MOST} sets`]);
  });

  it("refuses a name that is not a set's, without repeating it", () => {
    for (const name of ["Large", "1st", "", "a b", "a".repeat(41), "sm_all", "<script>"]) {
      expect(problemsOf({ [name]: {} }), name).toEqual([
        "a set's name is lowercase letters, digits and hyphens, a letter first, forty at most",
      ]);
    }
  });

  it("refuses a set that is no object, a bound the console does not know and a value that is no count", () => {
    expect(problemsOf({ small: 3 })).toEqual(["small: must be an object of bounds"]);
    expect(problemsOf({ small: [1] })).toEqual(["small: must be an object of bounds"]);
    expect(problemsOf({ small: null })).toEqual(["small: must be an object of bounds"]);
    expect(problemsOf({ small: { seats: 3 } })).toEqual([
      "small: seats is no bound the console knows",
    ]);
    for (const value of [-1, 1.5, "3", null, true, [3], { n: 3 }, 2 ** 53]) {
      expect(problemsOf({ small: { people: value } }), String(value)).toEqual([
        "small: people must be a whole number, 0 or more",
      ]);
    }
    // Zero is a bound: nothing more of it.
    expect(setsOf({ small: { plugins: 0 } }).get("small")?.quotas).toEqual({ plugins: 0 });
  });

  it("never repeats a value, nor a key that is not a short word, in what it says", () => {
    const secret = "not-a-real-secret-value";
    const said = problemsOf({
      small: { people: secret, [`${secret} and more that is no word`]: 1 },
    });
    expect(said).toEqual([
      "small: people must be a whole number, 0 or more",
      "small: one is no bound the console knows",
    ]);
    expect(said.join(" ")).not.toContain(secret);
  });

  it("lets a set narrow what the package publishes and never widen it", () => {
    const published = DEFAULT_QUOTAS.projectsPerWorkspace;
    expect(setsOf({ small: { projectsPerWorkspace: published } }).get("small")?.quotas).toEqual({
      projectsPerWorkspace: published,
    });
    expect(problemsOf({ small: { projectsPerWorkspace: published + 1 } })).toEqual([
      `small: projectsPerWorkspace is more than the console holds anywhere (${published})`,
    ]);
  });

  it("refuses a protect that does not say all it must, or says more", () => {
    const told =
      "small: protect must say pointsPerMinute, atOnce and busyMsPerMinute as whole numbers of 2 or more, and may say burst, and the same under credential, of 1 or more";
    for (const protect of [
      { pointsPerMinute: 60, atOnce: 2, busyMsPerMinute: 1000, credential: {} },
      { pointsPerMinute: 60, atOnce: 2, busyMsPerMinute: 1000, credential: { pointsPerMinute: 6 } },
      {
        pointsPerMinute: 60,
        atOnce: 2,
        busyMsPerMinute: 1000,
        credential: { pointsPerMinute: 6, atOnce: 1, busyMsPerMinute: 100, credential: {} },
      },
      {},
      3,
      null,
      { pointsPerMinute: 60, atOnce: 2 },
      { pointsPerMinute: 0, atOnce: 2, busyMsPerMinute: 1000 },
      // One of anything leaves no less of it for a credential.
      { pointsPerMinute: 60, atOnce: 1, busyMsPerMinute: 1000 },
      {
        pointsPerMinute: 60,
        atOnce: 2,
        busyMsPerMinute: 1000,
        credential: { pointsPerMinute: 6, atOnce: 0, busyMsPerMinute: 100 },
      },
      { pointsPerMinute: 60, atOnce: 2, busyMsPerMinute: 1000, burst: 0 },
      { pointsPerMinute: 60, atOnce: 2, busyMsPerMinute: 1000, perSecond: 3 },
      { pointsPerMinute: "60", atOnce: 2, busyMsPerMinute: 1000 },
    ]) {
      expect(problemsOf({ small: { protect } }), JSON.stringify(protect)).toEqual([told]);
    }
  });

  it("refuses a protect that gives one credential as much as the whole workspace, and names the figures", () => {
    const workspace = { pointsPerMinute: 60, burst: 30, atOnce: 4, busyMsPerMinute: 1000 };
    const less = { pointsPerMinute: 59, burst: 29, atOnce: 3, busyMsPerMinute: 999 };
    const saying = (credential: object) =>
      JSON.stringify({ small: { protect: { ...workspace, credential } } });
    expect(setsOf(saying(less)).get("small")?.protect?.credential).toEqual(less);
    for (const figure of ["pointsPerMinute", "burst", "atOnce", "busyMsPerMinute"] as const) {
      for (const more of [0, 1]) {
        const credential = { ...less, [figure]: workspace[figure] + more };
        expect(problemsOf(saying(credential)), `${figure} and ${more}`).toEqual([
          `small: protect gives one credential as much as the whole workspace (${figure}): say less under credential, or leave it out for half`,
        ]);
      }
    }
  });

  it("holds a credential whose burst is not said to half of the workspace's at most", () => {
    const protect = {
      pointsPerMinute: 60,
      burst: 9,
      atOnce: 4,
      busyMsPerMinute: 1000,
      credential: { pointsPerMinute: 40, atOnce: 2, busyMsPerMinute: 500 },
    };
    const burstOf = (credential: object) =>
      setsOf({ small: { protect: { ...protect, credential } } }).get("small")?.protect?.credential
        ?.burst;
    expect(burstOf(protect.credential)).toBe(5);
    // And to a minute's points, where that is less.
    expect(burstOf({ ...protect.credential, pointsPerMinute: 3 })).toBe(3);
  });

  it("says every set's problem at once", () => {
    expect(problemsOf({ small: { seats: 1 }, large: { people: -1 } })).toEqual([
      "small: seats is no bound the console knows",
      "large: people must be a whole number, 0 or more",
    ]);
  });
});

describe("ownBoundsRead", () => {
  it("reads what a row keeps, and gives nothing where it keeps none", () => {
    expect(ownBoundsRead({ people: 12, storedBytes: 5 })).toEqual({
      quotas: { people: 12, storedBytes: 5 },
      unread: [],
    });
    for (const kept of [null, undefined, {}]) {
      expect(ownBoundsRead(kept), JSON.stringify(kept)).toEqual({ quotas: undefined, unread: [] });
    }
  });

  it("names what does not read, which takes nothing of the others away", () => {
    // Written by a later image, or while the package let more of it be.
    const over = DEFAULT_QUOTAS.projectsPerWorkspace + 1;
    expect(
      ownBoundsRead({ people: 80, laterBound: 3, projectsPerWorkspace: over, plugins: "many" }),
    ).toEqual({
      quotas: { people: 80 },
      unread: ["laterBound", "projectsPerWorkspace", "plugins"],
    });
    expect(ownBoundsRead({ seats: 3 })).toEqual({ quotas: undefined, unread: ["seats"] });
    // A name that is no short word is not repeated, nor what is no object at all.
    expect(ownBoundsRead({ "<script>": 3 })).toEqual({ quotas: undefined, unread: ["one"] });
    for (const kept of [[], "people=3", 3]) {
      expect(ownBoundsRead(kept), JSON.stringify(kept)).toEqual({
        quotas: undefined,
        unread: ["one"],
      });
    }
  });
});

describe("boundTyped", () => {
  it("reads a bound as an operator types it", () => {
    expect(boundTyped("people=25")).toEqual({ bound: "people", value: 25 });
    expect(boundTyped("storedBytes=0")).toEqual({ bound: "storedBytes", value: 0 });
  });

  it("says why a word is no bound", () => {
    expect(boundTyped("seats=3")).toEqual({ said: "--limit: seats is no bound the console knows" });
    expect(boundTyped("people")).toEqual({
      said: "--limit: people must be a whole number, 0 or more",
    });
    for (const word of ["people=", "people=-1", "people=1.5", "people=1e3", "people= 3"]) {
      expect(boundTyped(word), word).toEqual({
        said: "--limit: people must be a whole number, 0 or more",
      });
    }
    expect(boundTyped(`people=${"9".repeat(17)}`)).toEqual({
      said: "--limit: people must be a whole number, 0 or more",
    });
    expect(boundTyped("=3")).toEqual({ said: "--limit: one is no bound the console knows" });
    expect(boundTyped(`projectsPerWorkspace=${DEFAULT_QUOTAS.projectsPerWorkspace + 1}`)).toEqual({
      said: `--limit: projectsPerWorkspace is more than the console holds anywhere (${DEFAULT_QUOTAS.projectsPerWorkspace})`,
    });
  });
});

describe("limitsOf", () => {
  const sets = setsOf({
    default: { people: 5 },
    large: {
      people: 50,
      plugins: 3,
      protect: { pointsPerMinute: 600, atOnce: 8, busyMsPerMinute: 30_000 },
    },
  });
  const row = { limitSet: null, limits: null, limitsUntil: null };

  it("holds a workspace that names no set to `default`", () => {
    expect(limitsOf(sets, row)).toEqual({
      quotas: { people: 5 },
      own: undefined,
      protect: undefined,
      unknownSet: undefined,
      unread: [],
    });
  });

  it("holds a workspace to the set its row names, the set's protection with it", () => {
    expect(limitsOf(sets, { ...row, limitSet: "large" })).toEqual({
      quotas: { people: 50, plugins: 3 },
      own: undefined,
      protect: { pointsPerMinute: 600, burst: 600, atOnce: 8, busyMsPerMinute: 30_000 },
      unknownSet: undefined,
      unread: [],
    });
  });

  it("gives the row's own bounds beside the set's, with the moment that ends them", () => {
    const until = new Date("2031-03-01T00:00:00.000Z");
    expect(
      limitsOf(sets, { limitSet: "large", limits: { people: 80 }, limitsUntil: until }),
    ).toEqual({
      quotas: { people: 50, plugins: 3 },
      own: { quotas: { people: 80 }, until },
      protect: { pointsPerMinute: 600, burst: 600, atOnce: 8, busyMsPerMinute: 30_000 },
      unknownSet: undefined,
      unread: [],
    });
    expect(limitsOf(sets, { ...row, limits: { people: 80 } }).own).toEqual({
      quotas: { people: 80 },
      until: undefined,
    });
  });

  it("serves a workspace whose row names a set the deployment does not hold by `default`, and says so", () => {
    expect(limitsOf(sets, { ...row, limitSet: "gone" })).toEqual({
      quotas: { people: 5 },
      own: undefined,
      protect: undefined,
      unknownSet: "gone",
      unread: [],
    });
  });

  it("holds nobody to anything where the deployment wrote no set", () => {
    expect(limitsOf(new Map(), row)).toEqual({
      quotas: {},
      own: undefined,
      protect: undefined,
      unknownSet: undefined,
      unread: [],
    });
    expect(limitsOf(new Map(), { ...row, limitSet: "large" }).unknownSet).toBe("large");
  });
});
