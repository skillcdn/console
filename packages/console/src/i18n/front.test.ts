import { describe, expect, it } from "vitest";
import { WORKSPACE_BOUNDS } from "../api.js";
import {
  INVITATION_STANDINGS,
  MAKING_STEPS,
  WORKSPACE_SERVED,
  WORKSPACE_TROUBLES,
} from "../front-door.js";
import { frontEn } from "./front-en.js";
import { frontKo } from "./front-ko.js";

// The front door's own words (ADR-0367) are looked up by names the server sends, which no type
// holds: each has its words in both languages, and the packs say the same things.

/** Every word of a pack by the path to it, a function's as the text it writes. */
function pathsOf(words: object, at = ""): string[] {
  return Object.entries(words).flatMap(([name, value]) =>
    typeof value === "object" && value !== null
      ? pathsOf(value, `${at}${name}.`)
      : [`${at}${name}`],
  );
}

describe("the front door's words", () => {
  it("are the same words in both languages", () => {
    expect(pathsOf(frontKo).sort()).toEqual(pathsOf(frontEn).sort());
  });

  it("hold every step of a making, every bound, every kind of trouble, every state of serving and every standing of an invitation", () => {
    for (const pack of [frontEn, frontKo]) {
      expect(Object.keys(pack.one.making.steps)).toEqual([...MAKING_STEPS]);
      expect(Object.keys(pack.one.limits.bounds)).toEqual([...WORKSPACE_BOUNDS]);
      expect(Object.keys(pack.one.troubles.kinds)).toEqual([...WORKSPACE_TROUBLES]);
      expect(Object.keys(pack.one.served)).toEqual([...WORKSPACE_SERVED]);
      expect(Object.keys(pack.invite.standing)).toEqual([...INVITATION_STANDINGS]);
    }
  });

  it("have no act of the record in one language alone", () => {
    expect(Object.keys(frontKo.record.acts)).toEqual(Object.keys(frontEn.record.acts));
    expect(Object.keys(frontKo.record.details)).toEqual(Object.keys(frontEn.record.details));
  });
});
