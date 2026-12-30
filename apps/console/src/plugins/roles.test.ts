import { describe, expect, it } from "vitest";
import { operationsOf, settingProblem } from "./registry.js";
import { mayUse, namesAnyone, rolesHeld } from "./roles.js";

describe("rolesHeld", () => {
  it("gives an administrator every role, a member the granted and the default ones, in the manifest's order", () => {
    const declared = ["employee", "approver", "auditor"];
    expect(rolesHeld({ admin: true, declared, defaultRole: undefined, granted: [] })).toEqual(
      declared,
    );
    expect(rolesHeld({ admin: false, declared, defaultRole: "employee", granted: [] })).toEqual([
      "employee",
    ]);
    expect(
      rolesHeld({
        admin: false,
        declared,
        defaultRole: "employee",
        granted: ["auditor", "approver"],
      }),
    ).toEqual(["employee", "approver", "auditor"]);
    expect(
      rolesHeld({ admin: false, declared, defaultRole: undefined, granted: ["stranger"] }),
    ).toEqual([]);
  });

  it("gives a member the roles that follow what they are, where the directory says they are it (ADR-0068)", () => {
    const declared = ["employee", "manager"];
    expect(
      rolesHeld({
        admin: false,
        declared,
        defaultRole: "employee",
        granted: [],
        followed: ["manager"],
      }),
    ).toEqual(["employee", "manager"]);
    expect(
      rolesHeld({ admin: false, declared, defaultRole: "employee", granted: [], followed: [] }),
    ).toEqual(["employee"]);
    expect(
      rolesHeld({
        admin: false,
        declared,
        defaultRole: undefined,
        granted: [],
        followed: ["boss"],
      }),
    ).toEqual([]);
  });
});

describe("mayUse", () => {
  it("lets any of the named roles through, every member where none is named, and nobody without a role", () => {
    expect(mayUse(["approver"], ["employee"], ["employee", "approver"])).toBe(false);
    expect(mayUse(["approver", "employee"], ["employee"], ["employee", "approver"])).toBe(true);
    expect(mayUse(null, ["employee"], ["employee", "approver"])).toBe(true);
    expect(mayUse(null, [], ["employee", "approver"])).toBe(false);
    expect(mayUse(null, [], [])).toBe(true);
    expect(mayUse(["employee"], [], [])).toBe(false);
  });
});

describe("namesAnyone (ADR-0185)", () => {
  const WHOLE = ["people:read", "people:read:all"];
  const asked = (over: Partial<Parameters<typeof namesAnyone>[0]>) =>
    namesAnyone({ consent: WHOLE, required: ["hr"], apart: ["hr"], admin: false, ...over });

  it("opens the directory to whoever holds a role the operation names apart from every member", () => {
    expect(asked({})).toBe(true);
    // Any one of the roles it names.
    expect(asked({ required: ["employee", "hr"], apart: ["hr"] })).toBe(true);
    expect(asked({ required: ["manager"], apart: ["manager"] })).toBe(true);
  });

  it("opens nothing to a caller who holds the operation's role as every member does", () => {
    // By the default role, or by a grant to everyone: nothing of theirs apart.
    expect(asked({ required: ["employee", "hr"], apart: [] })).toBe(false);
    // A role of their own that the operation does not name opens nothing either.
    expect(asked({ required: ["hr"], apart: ["manager"] })).toBe(false);
  });

  it("opens nothing on an operation every member may use, whoever calls", () => {
    expect(asked({ required: null })).toBe(false);
    expect(asked({ required: null, admin: true })).toBe(false);
    expect(asked({ required: [], apart: ["hr"] })).toBe(false);
  });

  it("opens nothing in a plugin that does not hold the whole directory now", () => {
    expect(asked({ consent: ["people:read"] })).toBe(false);
    expect(asked({ consent: [] })).toBe(false);
    expect(asked({ consent: ["people:read"], admin: true })).toBe(false);
  });

  it("answers an administrator as a holder of the role, where the operation names roles", () => {
    expect(asked({ apart: [], admin: true })).toBe(true);
  });
});

describe("settingProblem", () => {
  const setting = (type: string, extra: Record<string, unknown> = {}) =>
    ({ key: "s", type, name: { en: "S" }, ...extra }) as never;
  it("holds a value to its setting's type and bounds", () => {
    expect(settingProblem(setting("text", { max: 3 }), "abcd")).toBe("s is over 3 characters");
    expect(settingProblem(setting("text"), "a\nb")).toBe("s is one line");
    expect(settingProblem(setting("markdown"), "a\nb")).toBeUndefined();
    expect(settingProblem(setting("text"), "a\u0000")).toEqual({
      message: "s holds a character that does not show, U+0000, at character 2",
      character: { codePoint: "U+0000", line: 1, at: 2, field: "s" },
    });
    expect(settingProblem(setting("markdown"), "a\n\u{E0061}b")).toEqual({
      message: "s holds a character that does not show, U+E0061, at character 1 of line 2",
      character: { codePoint: "U+E0061", line: 2, at: 1, field: "s" },
    });
    expect(settingProblem(setting("text"), "\u{1F469}\u200D\u{1F4BB}\tday")).toBeUndefined();
    expect(settingProblem(setting("number", { min: 1, max: 5 }), 7)).toBe("s is above 5");
    expect(settingProblem(setting("number"), "7")).toBe("s is a number");
    expect(settingProblem(setting("boolean"), "yes")).toBe("s is true or false");
    expect(
      settingProblem(setting("enum", { options: [{ value: "a", name: { en: "A" } }] }), "b"),
    ).toBe("s is one of a");
    expect(settingProblem(setting("day"), "2026-13-01")).toBe("s is a day as YYYY-MM-DD");
    expect(settingProblem(setting("time"), "25:00")).toBe("s is a time of day as HH:MM");
    expect(settingProblem(setting("time"), "18:00")).toBeUndefined();
    expect(settingProblem(setting("secret"), "x")).toBe("s is a secret, set with its own route");
    expect(settingProblem(setting("list", { of: "number", max: 1 }), [1, 2])).toBe(
      "s has more than 1 items",
    );
    expect(settingProblem(setting("list", { of: "number" }), [1, "2"])).toBe("s is a number");
    expect(settingProblem(setting("list", { of: "number" }), [1, 2])).toBeUndefined();
    expect(settingProblem(setting("text"), null)).toBeUndefined();
  });
});

describe("what a plugin says of its commands as it runs", () => {
  it("is shown and answered without what does not show", () => {
    const about = "Asks for days off.\u{E0061}\u{E0062}";
    const [command] = operationsOf({
      commands: {
        ask: {
          about,
          roles: null,
          args: {
            why: { type: "text", optional: false, positional: true, about: "Why\u200B." },
            days: { type: "number", optional: true, positional: false },
          },
        },
      },
      queries: {},
    });
    expect(command).toEqual({
      name: "ask",
      kind: "command",
      about: "Asks for days off.",
      roles: null,
      args: {
        why: { type: "text", optional: false, positional: true, about: "Why." },
        days: { type: "number", optional: true, positional: false },
      },
    });
  });
});
