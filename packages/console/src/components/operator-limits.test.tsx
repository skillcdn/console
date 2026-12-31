import { describe, expect, it } from "vitest";
import type { OperatorWorkspace } from "../front-door.js";
import { frontEn } from "../i18n/front-en.js";
import { drawn, nothing } from "../testing/drawing.js";
import { LimitsForm, limitsAsked, limitsTyped } from "./operator-limits.js";

// What an operator holds a workspace to (ADR-0365, ADR-0367): what stands in the form of the
// limits that were read, and what it asks for of what was changed in it.

type Limits = OperatorWorkspace["limits"];

const words = frontEn.one.limits;
const limitsOf = (over: Partial<Limits> = {}): Limits => ({
  mark: "as-it-was",
  set: "default",
  known: true,
  held: {},
  own: null,
  ...over,
});
const ownOf = (over: Partial<NonNullable<Limits["own"]>>): NonNullable<Limits["own"]> => ({
  bounds: {},
  until: null,
  ended: false,
  unread: [],
  ...over,
});
const form = (limits: Limits): string =>
  drawn(
    <LimitsForm
      workspace={{
        id: "0193f2a0-0000-7000-8000-0000000000aa",
        slug: "acme",
        name: "Acme Orchards",
        host: "acme.console.example.com",
        url: "https://acme.console.example.com",
        state: "active",
        making: null,
        takingIn: null,
        closed: null,
        removing: null,
        limits,
        schema: { version: "0001", current: true },
        createdAt: "2031-01-01T00:00:00.000Z",
        lastActiveAt: null,
      }}
      sets={[
        { name: "default", bounds: {} },
        { name: "large", bounds: { people: 80 } },
      ]}
      busy={false}
      saved={false}
      onSubmit={nothing}
    />,
  );

describe("the form of a workspace's limits", () => {
  it("offers the sets the deployment names, and says of one it names no more that it is none", () => {
    const html = form(limitsOf({ set: "vast", known: false }));
    expect(html).toContain('<option value="large"');
    expect(html).toContain(words.unknownSet("vast"));
  });

  it("asks for what was read where nobody touched it, to the byte and to the moment", () => {
    // What five billion bytes are in GB, and four hundred thousand, is written in fewer digits.
    for (const [storedBytes, written] of [
      [5_000_000_000, "4.657"],
      [400_000, "0.0003725"],
      [1, "0.0000000009313"],
      [0, "0"],
      [5 * 1024 ** 3, "5"],
    ] as const) {
      const read = limitsOf({
        own: ownOf({ bounds: { storedBytes }, until: "2031-03-31T09:30:00.000Z" }),
      });
      const typed = limitsTyped(read);
      expect(typed.bounds.storedBytes).toBe(written);
      expect(typed.until).toBe("2031-03-31");
      expect(limitsAsked(read, { ...typed, set: "large" })).toEqual({
        asked: {
          from: "as-it-was",
          set: "large",
          bounds: { storedBytes },
          until: "2031-03-31T09:30:00.000Z",
        },
      });
    }
  });

  it("asks for what was typed over it", () => {
    const read = limitsOf({ own: ownOf({ bounds: { storedBytes: 400_000, people: 7 } }) });
    const { bounds } = limitsTyped(read);
    expect(
      limitsAsked(read, {
        set: "default",
        bounds: { ...bounds, storedBytes: "0.5", people: "", plugins: "3" },
        until: "2031-03-31",
      }),
    ).toEqual({
      asked: {
        from: "as-it-was",
        set: "default",
        bounds: { storedBytes: 512 * 1024 ** 2, plugins: 3 },
        until: "2031-03-31",
      },
    });
    for (const wrong of ["-1", "many", "1.5"]) {
      expect(
        limitsAsked(read, { set: "default", bounds: { ...bounds, people: wrong }, until: "" }),
      ).toEqual({ wrong: ["people"], endsNothing: false });
    }
  });

  it("says the bounds it has no field for, sends them as they are, and an end is theirs too", () => {
    const read = limitsOf({
      own: ownOf({ bounds: { tasksPerProject: 9 }, until: "2031-01-02T00:00:00.000Z" }),
    });
    expect(form(read)).toContain(words.others("tasksPerProject 9"));
    expect(form(read)).not.toContain(words.untilNeedsBound);
    expect(limitsAsked(read, { ...limitsTyped(read), set: "large" })).toEqual({
      asked: {
        from: "as-it-was",
        set: "large",
        bounds: { tasksPerProject: 9 },
        until: "2031-01-02T00:00:00.000Z",
      },
    });
    // Neither does the page have one for those of a later version, which it names and never sends.
    const later = limitsOf({
      own: ownOf({ unread: ["laterBound"], until: "2031-01-02T00:00:00.000Z" }),
    });
    expect(form(later)).toContain(words.unread("laterBound"));
    expect(limitsAsked(later, limitsTyped(later))).toMatchObject({
      asked: { bounds: {}, until: "2031-01-02T00:00:00.000Z" },
    });
    // An end of nothing is said where it is typed.
    const none = limitsOf();
    expect(limitsAsked(none, { ...limitsTyped(none), until: "2031-01-01" })).toEqual({
      wrong: [],
      endsNothing: true,
    });
  });

  it("holds nothing of what is over in its fields, says what that was, and leaves it behind", () => {
    const read = limitsOf({
      own: ownOf({
        bounds: { people: 40, tasksPerProject: 9 },
        until: "2030-01-01T00:00:00.000Z",
        ended: true,
        unread: ["laterBound"],
      }),
    });
    const html = form(read);
    expect(html).toContain(words.ended.replace("'", "&#x27;"));
    expect(html).toContain(words.endedWere("People 40, tasksPerProject 9"));
    expect(html).not.toContain('value="40"');
    expect(html).not.toContain('value="2029-12-31"');
    expect(limitsAsked(read, { ...limitsTyped(read), set: "large" })).toEqual({
      asked: { from: "as-it-was", set: "large", bounds: {}, until: null },
    });
  });
});
