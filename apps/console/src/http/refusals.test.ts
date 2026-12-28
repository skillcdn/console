import { describe, expect, it } from "vitest";
import { FRONT_DOOR_REFUSALS, REFUSALS } from "../refusals.js";
import { callsOf, nodesOf, sourcesIn } from "../testing/sources.js";

// A program goes by a refusal's code and by its status, so a code has one status wherever it is
// answered: the one of `REFUSALS`, which the record of what a release keeps is printed from
// (ADR-0340). Whoever answers an error that was thrown asks `statusOf`; a route that answers a
// refusal of its own writes the number beside the code, for whoever reads the route. What is
// held here is that the two say the same.

/** Where a body of the refusal's form is written by hand: the function itself, and a refusal in a plugin's own words, whose code no table has. */
const BY_HAND = ["http/error-body.ts", "http/plugins-rest.ts"];

const sources = [...sourcesIn("http"), ...sourcesIn("operator"), ...sourcesIn("tenancy")];
/** Each refusal a route answers: the code as it is written, and the status beside it. */
const answered = sources.flatMap((source) =>
  callsOf(source, source.nodes, /^c\.json$/).flatMap((call) => {
    const [body, status] = call.arguments ?? [];
    return callsOf(source, nodesOf(body), /^errorBody$/).map((one) => ({
      at: `${source.path}:${source.lineOf(one)}`,
      code: source.said(one.arguments?.[0]),
      status: source.said(status),
    }));
  }),
);

describe("a refusal", () => {
  it("is answered with the status its code has, wherever it is answered", () => {
    // Fewer, and the sources are not read as they are written.
    expect(answered.length).toBeGreaterThan(80);
    const statuses: Readonly<Record<string, number>> = { ...REFUSALS, ...FRONT_DOOR_REFUSALS };
    const wrong = answered.filter(({ code, status }) => {
      const literal = /^"(.+)"$/.exec(code)?.[1];
      const told = `statusOf(${code})`;
      return status !== told && (literal === undefined || status !== String(statuses[literal]));
    });
    expect(wrong).toEqual([]);
  });

  it("has its code in one table alone, the one a release keeps or the front door's own", () => {
    const kept = new Set(Object.keys(REFUSALS));
    expect(Object.keys(FRONT_DOOR_REFUSALS).filter((code) => kept.has(code))).toEqual([]);
  });

  it("is made by errorBody where it is answered, and by hand nowhere else", () => {
    const made = sources.reduce(
      (total, source) => total + callsOf(source, source.nodes, /^errorBody$/).length,
      0,
    );
    // One more is `refused` of the front, which stands before every workspace and has the status
    // from its code; any other kept or handed on before it is answered would go unseen above.
    expect(answered.length).toBe(made - 1);
    const byHand = sources
      .filter(({ text }) => /\berror: \{\s*code\b/.test(text))
      .map(({ path }) => path);
    expect(byHand.sort()).toEqual(BY_HAND);
  });
});
