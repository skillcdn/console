import { describe, expect, it } from "vitest";
import { namesWithhold, validateWithhold, withholdAnswer } from "./withhold.js";

// What a plugin names of an answer to withhold
// (docs/specs/plugins/outbound-requests-and-secrets.md, "Outbound requests and secrets",
// `ctx.fetch`; ADR-0264): the paths as they are read at the edge, and an answer as withholding
// leaves it.

const encode = (value: unknown) =>
  new TextEncoder().encode(typeof value === "string" ? value : JSON.stringify(value));
const parse = (bytes: Uint8Array) => JSON.parse(new TextDecoder().decode(bytes)) as unknown;
/** How long a string may be that is looked for in the rest of an answer: a secret's bound. */
const MOST = 4096;

function codeOf(work: () => unknown): string | undefined {
  try {
    work();
    return "taken";
  } catch (error) {
    return (error as { readonly code?: string }).code;
  }
}

describe("code that names withhold", () => {
  it("is told by the key, however the build spells it, and by the property", () => {
    for (const source of [
      'ctx.fetch(url, { method: "POST", withhold: ["$.a"] });',
      'ctx.fetch(url,{method:"POST",withhold:a});',
      'ctx.fetch(url, {\n  method: "POST",\n  withhold\n});',
      'ctx.fetch(url, { "withhold": ["$.a"] });',
      "init.withhold = paths;",
      'init["withhold"] = paths;',
    ]) {
      expect(namesWithhold(source), source).toBe(true);
    }
  });

  it("is not told by the word in words, or by a name that holds it", () => {
    for (const source of [
      'throw new Error("a path is named to seal and to withhold: a value is one or the other");',
      "const withheld = answer.withheld;",
      "validateWithhold(init.withholdPaths);",
      "if (init.withhold === undefined) {}",
      "export default {};",
    ]) {
      expect(namesWithhold(source), source).toBe(false);
    }
  });
});

describe("the paths a request names to withhold", () => {
  it("are five at most, each spelled as $.a.b spells one, a path named twice taken once", () => {
    expect(validateWithhold(undefined)).toEqual([]);
    expect(validateWithhold([])).toEqual([]);
    expect(validateWithhold(["$.a.b", "$.items.0.token", "$.a.b"])).toEqual([
      "$.a.b",
      "$.items.0.token",
    ]);
    expect(validateWithhold(["$.a", "$.b", "$.c", "$.d", "$.e"])).toHaveLength(5);
    for (const refused of [
      "$.a",
      { 0: "$.a" },
      ["a.b"],
      ["$"],
      ["$.a..b"],
      ["$.a b"],
      ["$.a[0]"],
      [7],
      ["$.a", "$.b", "$.c", "$.d", "$.e", "$.f"],
    ]) {
      expect(codeOf(() => validateWithhold(refused))).toBe("plugin.invalid_args");
    }
  });

  it("name no value the same request seals: a value is sealed or withheld, never both", () => {
    expect(codeOf(() => validateWithhold(["$.access_token"], { token: "$.access_token" }))).toBe(
      "plugin.invalid_args",
    );
    expect(
      codeOf(() =>
        validateWithhold(["$.ok", "$.access_token"], {
          token: { path: "$.access_token", expiresIn: 60 },
        }),
      ),
    ).toBe("plugin.invalid_args");
    // What a seal reads beside its value, its key or how long it lasts, is read first.
    expect(
      validateWithhold(["$.team.id"], { token: { path: "$.access_token", key: "$.team.id" } }),
    ).toEqual(["$.team.id"]);
  });
});

describe("an answer as withholding leaves it", () => {
  it("says [withheld] where each value stood, and hands back the strings to take out of the rest", () => {
    const { bytes, outcomes, taken } = withholdAnswer(
      encode({
        credentials: { verification_token: "v3r1fy", pin: 4711 },
        items: [{ token: "t0k3n" }],
        kept: "as it was",
      }),
      ["$.credentials.verification_token", "$.credentials.pin", "$.items.0.token", "$.none.here"],
      MOST,
    );
    expect(parse(bytes)).toEqual({
      credentials: { verification_token: "[withheld]", pin: "[withheld]" },
      items: [{ token: "[withheld]" }],
      kept: "as it was",
    });
    expect(outcomes).toEqual({
      "$.credentials.verification_token": "withheld",
      "$.credentials.pin": "not_a_string",
      "$.items.0.token": "withheld",
      "$.none.here": "absent",
    });
    expect(taken).toEqual(["v3r1fy", "t0k3n"]);
  });

  it("leaves an answer as it came where each path leads to nothing, null or an empty string", () => {
    const bytes = encode({ a: null, b: "", c: { d: 1 } });
    const left = withholdAnswer(bytes, ["$.a", "$.b", "$.c.e", "$.c.d.f", "$.constructor"], MOST);
    expect(left.bytes).toBe(bytes);
    expect(left.outcomes).toEqual({
      "$.a": "absent",
      "$.b": "absent",
      "$.c.e": "absent",
      "$.c.d.f": "absent",
      "$.constructor": "absent",
    });
    expect(left.taken).toEqual([]);
    expect(withholdAnswer(bytes, [], MOST)).toEqual({ bytes, outcomes: {}, taken: [] });
  });

  it("withholds the body whole of an answer that is no JSON object or array", () => {
    for (const body of ["token=v3r1fy&ok=1", '"v3r1fy"', "4711", "", "{"]) {
      const left = withholdAnswer(encode(body), ["$.token", "$.other"], MOST);
      expect(left.bytes.byteLength).toBe(0);
      expect(left.outcomes).toEqual({ "$.token": "not_json", "$.other": "not_json" });
      expect(left.taken).toEqual([]);
    }
  });

  it("reads every value before it replaces any, a value inside another withheld with it", () => {
    for (const paths of [
      ["$.a", "$.a.b"],
      ["$.a.b", "$.a"],
    ]) {
      const left = withholdAnswer(encode({ a: { b: "inner" }, again: "inner" }), paths, MOST);
      expect(parse(left.bytes)).toEqual({ a: "[withheld]", again: "inner" });
      expect(left.outcomes).toEqual({ "$.a": "not_a_string", "$.a.b": "withheld" });
      // The caller takes the string out of the rest: `again` is its to scrub.
      expect(left.taken).toEqual(["inner"]);
    }
  });

  it("replaces a string longer than a secret may be where it stood, and hands it to nobody to look for", () => {
    const long = "v".repeat(11);
    const within = "w".repeat(10);
    const { bytes, outcomes, taken } = withholdAnswer(
      encode({ blob: long, token: within, again: long }),
      ["$.blob", "$.token"],
      10,
    );
    // Where it stood it is gone; where the answer holds it again, it stays.
    expect(parse(bytes)).toEqual({ blob: "[withheld]", token: "[withheld]", again: long });
    expect(outcomes).toEqual({ "$.blob": "too_long", "$.token": "withheld" });
    expect(taken).toEqual([within]);
  });
});
