// The comparison of scripts/check-rest-compat.mjs, held both ways (ADR-0043): what an older
// command reads and sends of a console of now, and what this command reads of a console of
// before. Run with Node's own runner, as part of `pnpm check`; needs no build.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { breaksOf, gainProblems, ofThePromise } from "./check-rest-compat.mjs";

/** An object as z.toJSONSchema writes one: its fields, and those always there. */
const object = (properties, required = Object.keys(properties)) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const text = { type: "string" };
const RUN = object({ id: text, status: { type: "string", enum: ["open", "finished"] } });

/** What a schema of now breaks of the snapshot's, as the check says it. */
function breaks(before, after, io = "output") {
  const found = [];
  breaksOf(before, after, io, "restRunSchema", found);
  return found;
}

describe("an answer as this command reads it of a console of before", () => {
  it("fails on a field added as required, which a console of before does not send", () => {
    const after = object({ ...RUN.properties, summary: text });
    assert.deepEqual(breaks(RUN, after), [
      "restRunSchema.summary: added as required, which a console of before does not send",
    ]);
  });

  it("fails on a field that was there and not always, required now", () => {
    const before = object({ ...RUN.properties, summary: text }, ["id", "status"]);
    const after = object({ ...RUN.properties, summary: text });
    assert.deepEqual(breaks(before, after), [
      "restRunSchema.summary: required now, which a console of before may leave out",
    ]);
  });

  it("fails on what a console of before may send and this command reads no longer", () => {
    const of = (value) => object({ value });
    const words = (...values) => of({ type: "string", enum: values });
    assert.deepEqual(breaks(words("a", "b"), words("a")), [
      'restRunSchema.value: value "b" read no longer, which a console of before may send',
    ]);
    const maybe = of({ anyOf: [text, { type: "null" }] });
    assert.deepEqual(breaks(maybe, of(text)), [
      "restRunSchema.value: read as null no longer, which a console of before may send",
    ]);
    assert.deepEqual(breaks(of(text), of({ ...text, maxLength: 9 })), [
      "restRunSchema.value: maxLength none became 9, which a console of before may not meet",
    ]);
    assert.deepEqual(breaks(of(text), of({ ...text, pattern: "^a$" })), [
      "restRunSchema.value: pattern asked for now, which a console of before may not meet",
    ]);
    const kind = (name) => object({ kind: { type: "string", const: name } });
    const choice = (...names) => of({ anyOf: names.map(kind) });
    assert.deepEqual(breaks(choice("a", "b"), choice("a")), [
      "restRunSchema.value: a member of the union was removed, which a console of before may send",
    ]);
  });

  it("passes a field added as optional, or with a default that fills it where it is not sent", () => {
    assert.deepEqual(
      breaks(RUN, object({ ...RUN.properties, summary: text }, ["id", "status"])),
      [],
    );
    const filled = object({
      ...RUN.properties,
      files: { default: [], type: "array", items: text },
    });
    assert.deepEqual(breaks(RUN, filled), []);
  });

  it("finds the field where it is, in a list, a field of a field and a record", () => {
    const runs = (run) => object({ items: { type: "array", items: run } });
    assert.deepEqual(breaks(runs(RUN), runs(object({ ...RUN.properties, summary: text }))), [
      "restRunSchema.items[].summary: added as required, which a console of before does not send",
    ]);
    // A field of an optional field: where a console of before sends the field, it sends it so.
    const holding = (task) => object({ id: text, task }, ["id"]);
    assert.deepEqual(breaks(holding(RUN), holding(object({ ...RUN.properties, title: text }))), [
      "restRunSchema.task.title: added as required, which a console of before does not send",
    ]);
    const record = (value) => ({
      type: "object",
      propertyNames: text,
      additionalProperties: value,
    });
    assert.deepEqual(breaks(record(RUN), record(object({ ...RUN.properties, title: text }))), [
      "restRunSchema[*].title: added as required, which a console of before does not send",
    ]);
    // A field added as optional holds nothing of what it carries: no console of before sends it.
    assert.deepEqual(breaks(RUN, object({ ...RUN.properties, task: RUN }, ["id", "status"])), []);
  });

  it("holds a member of a union to the member it was, and says the field, not a member added", () => {
    const member = (kind, more = {}) => object({ kind: { type: "string", const: kind }, ...more });
    const before = { anyOf: [member("task.created"), member("run.ended")] };
    const after = { anyOf: [member("task.created"), member("run.ended", { status: text })] };
    assert.deepEqual(breaks(before, after), [
      "restRunSchema.status: added as required, which a console of before does not send",
    ]);
    // An optional field more, as before: the member it was, and nothing to say.
    const optional = {
      anyOf: [
        member("task.created"),
        object({ ...member("run.ended").properties, status: text }, ["kind"]),
      ],
    };
    assert.deepEqual(breaks(before, optional), []);
    // A member of another kind is still a member added, which a reader of before refuses.
    const added = { anyOf: [...before.anyOf, member("run.taken_over")] };
    assert.deepEqual(breaks(before, added), [
      "restRunSchema: a member of the union was added, which a reader of before refuses",
    ]);
  });
});

describe("what an older command reads and sends, as before", () => {
  it("fails on a field of an answer removed or no longer always there", () => {
    assert.deepEqual(breaks(RUN, object({ id: text })), ["restRunSchema.status: removed"]);
    assert.deepEqual(breaks(RUN, object(RUN.properties, ["id"])), [
      "restRunSchema.status: no longer always there, which a reader of before expects",
    ]);
  });

  it("fails on what is sent becoming required, and holds nothing of an input's answer side", () => {
    const input = object({ title: text, summary: text }, ["title"]);
    assert.deepEqual(breaks(input, object(input.properties), "input"), [
      "restRunSchema.summary: required now, which a sender of before leaves out",
    ]);
    assert.deepEqual(
      breaks(input, object({ ...input.properties, plan: text }, ["title", "plan"]), "input"),
      ["restRunSchema.plan: added as required, which a sender of before leaves out"],
    );
    // A field the console takes now and need not be sent passes, as an addition.
    assert.deepEqual(
      breaks(input, object({ ...input.properties, plan: text }, ["title"]), "input"),
      [],
    );
  });

  it("takes a whole number's bound for the same however it is written", () => {
    const whole = (bound) => object({ version: { type: "integer", ...bound } });
    const above = whole({ exclusiveMinimum: 0 });
    // From one on, and from nought on: a sender may send more, and an answer may hold more.
    assert.deepEqual(breaks(above, whole({ minimum: 0 }), "input"), []);
    assert.deepEqual(breaks(above, whole({ minimum: 0 })), [
      "restRunSchema.version: minimum 1 became 0",
    ]);
    assert.deepEqual(breaks(whole({ minimum: 0 }), above, "input"), [
      "restRunSchema.version: minimum 0 became 1",
    ]);
    assert.deepEqual(breaks(above, whole({ minimum: 1 }), "input"), []);
    assert.deepEqual(breaks(whole({ maximum: 9 }), whole({ exclusiveMaximum: 10 }), "input"), []);
  });
});

describe("what a request gains that a console of before refuses", () => {
  /** What a schema of now takes that the snapshot's did not, as the check says it; it breaks nothing. */
  function gains(before, after) {
    const found = [];
    const gained = [];
    breaksOf(before, after, "input", "restRunnerHeartbeatInputSchema", found, true, gained);
    assert.deepEqual(found, []);
    return gained;
  }
  const words = (...values) => ({ type: "string", enum: values });

  it("is a word more in a closed list, which breaks no answer's reader and no sender of before", () => {
    const before = object({ state: words("idle", "running") });
    const after = object({ state: words("idle", "running", "parked") });
    assert.deepEqual(gains(before, after), [
      'restRunnerHeartbeatInputSchema.state: value "parked" added',
    ]);
    // An answer that says a word more is a break, as before.
    assert.deepEqual(breaks(before, after), [
      'restRunSchema.state: value "parked" added, which a reader of before refuses',
    ]);
  });

  it("is a null, a wider bound, a bound no longer set and a field that may be left out now", () => {
    const orNull = (schema) => ({ anyOf: [schema, { type: "null" }] });
    const name = (maxLength) => ({ type: "string", maxLength });
    const list = (maxItems, items) => ({ type: "array", maxItems, items });
    assert.deepEqual(
      gains(
        object({ at: text, name: name(60), files: list(5, name(10)), note: name(9), run: text }),
        object(
          { at: orNull(text), name: name(80), files: list(8, name(20)), note: text, run: text },
          ["at", "name", "files", "note"],
        ),
      ),
      [
        "restRunnerHeartbeatInputSchema.at: null taken",
        "restRunnerHeartbeatInputSchema.name: maxLength 60 became 80",
        "restRunnerHeartbeatInputSchema.files[]: maxLength 10 became 20",
        "restRunnerHeartbeatInputSchema.files: maxItems 5 became 8",
        "restRunnerHeartbeatInputSchema.note: maxLength 9 became none",
        "restRunnerHeartbeatInputSchema.run: may be left out",
      ],
    );
  });

  it("is a member more of a union, or one that takes more, and never one that is what it was", () => {
    const one = (kind, more = {}, required) =>
      object({ kind: { type: "string", const: kind }, ...more }, required);
    const state = (...values) => ({ state: words(...values) });
    const before = { anyOf: [one("a"), one("b", state("x"))] };
    assert.deepEqual(gains(before, { anyOf: [one("b", state("x")), one("a")] }), []);
    assert.deepEqual(gains(before, { anyOf: [...before.anyOf, one("c")] }), [
      "restRunnerHeartbeatInputSchema: a member of the union added",
    ]);
    assert.deepEqual(gains(before, { anyOf: [one("a"), one("b", state("x", "y"))] }), [
      'restRunnerHeartbeatInputSchema.state: value "y" added',
    ]);
  });

  it("is a key more in an object that refuses the keys it does not know, however far in", () => {
    const strict = (properties) => object(properties, []);
    const settings = (more = {}, status = {}) =>
      object({ settings: strict({ status: strict({ after: text, ...status }), ...more }) });
    assert.deepEqual(gains(settings(), settings({ quietHours: text })), [
      "restRunnerHeartbeatInputSchema.settings.quietHours: a key more, where a console of before refuses the keys it does not know",
    ]);
    assert.deepEqual(gains(settings(), settings({}, { quiet: { type: "boolean" } })), [
      "restRunnerHeartbeatInputSchema.settings.status.quiet: a key more, where a console of before refuses the keys it does not know",
    ]);
    const list = (item) => object({ jobs: { type: "array", items: item } });
    assert.equal(gains(list(strict({ a: text })), list(strict({ a: text, b: text }))).length, 1);
    // One that passes over what it does not know now, where it refused it.
    const { additionalProperties: _, ...loose } = strict({ a: text });
    assert.deepEqual(gains(strict({ a: text }), loose), [
      "restRunnerHeartbeatInputSchema: keys it does not know passed over, which a console of before refuses",
    ]);
  });

  it("is a kind that takes all the one of before took, and more", () => {
    const of = (value) => object({ value });
    for (const [before, after] of [
      [{ type: "integer" }, { type: "number" }],
      [words("a", "b"), text],
      [text, {}],
      [{ type: "string", const: "a" }, words("a", "b")],
      [text, { anyOf: [text, { type: "number" }] }],
    ]) {
      assert.equal(gains(of(before), of(after)).length, 1, JSON.stringify(after));
    }
  });

  it("is no new field that may be left out, which a console of before passes over", () => {
    const loose = (properties) => {
      const { additionalProperties: _, ...rest } = object(properties, ["state"]);
      return rest;
    };
    const before = loose({ state: words("idle") });
    assert.deepEqual(gains(before, loose({ state: words("idle"), mood: text })), []);
  });

  it("is written down with who sends it, and taken out again where it is none", () => {
    const line = 'restRunnerHeartbeatInputSchema.state: value "parked" added';
    assert.deepEqual(gainProblems([line], {}), [line]);
    const why = "The runner sends it to a console from 0.9.4 on.";
    assert.deepEqual(gainProblems([line, line], { [line]: why }), []);
    assert.match(gainProblems([line], { [line]: "" })[0], /does not say who sends it/);
    assert.match(gainProblems([], { [line]: why })[0], /no request gained it: take the entry out/);
  });
});

describe("what the comparison reads", () => {
  const one = (...members) => ({ oneOf: members });
  const kind = (name, more = {}) => object({ kind: { type: "string", const: name }, ...more });

  it("is a choice between objects told apart by a word, as any other choice", () => {
    const before = one(kind("file", { text }), kind("folder"));
    assert.deepEqual(breaks(before, one(kind("file"), kind("folder"))), [
      "restRunSchema.text: removed",
    ]);
    assert.deepEqual(breaks(before, one(kind("folder"))), [
      "restRunSchema: a member of the union was removed, which a console of before may send",
    ]);
    assert.deepEqual(breaks(before, one(kind("file", { text })), "input"), [
      "restRunSchema: a member of the union was removed, which a sender of before may send",
    ]);
    assert.deepEqual(breaks(before, before), []);
    const status = (...values) => ({ type: "string", enum: values });
    assert.deepEqual(
      breaks(one(kind("a", { s: status("x") })), one(kind("a", { s: status("x", "y") }))),
      ['restRunSchema.s: value "y" added, which a reader of before refuses'],
    );
    // Written the other way, it is the same choice; and one that may be null is held without it.
    assert.deepEqual(breaks(before, { anyOf: before.oneOf }), []);
    assert.deepEqual(
      breaks(one(kind("a", { text }), { type: "null" }), one(kind("a"), { type: "null" })),
      ["restRunSchema.text: removed"],
    );
  });

  it("is the names of a map, by their bounds, their pattern and their words", () => {
    const map = (names) => ({ type: "object", propertyNames: names, additionalProperties: text });
    const names = (bound) => ({ type: "string", ...bound });
    assert.deepEqual(breaks(map(names({ maxLength: 40 })), map(names({ maxLength: 4 })), "input"), [
      "restRunSchema.<name>: maxLength 40 became 4",
    ]);
    assert.deepEqual(
      breaks(map(names({ pattern: "^a$" })), map(names({ pattern: "^b$" })), "input"),
      ["restRunSchema.<name>: pattern changed"],
    );
    // Bounded where they were not, in a request; and in an answer no longer bounded.
    assert.equal(breaks(map(undefined), map(names({ maxLength: 4 })), "input").length, 1);
    assert.equal(breaks(map(names({ maxLength: 4 })), map(undefined)).length, 1);
    assert.deepEqual(breaks(map(names({})), map(undefined), "input"), []);
  });

  it("is a map that became something else, and an object that was one", () => {
    const map = { type: "object", additionalProperties: text };
    const { additionalProperties: _, ...loose } = object({ id: text }, []);
    assert.equal(breaks(map, loose, "input").length, 1);
    assert.equal(breaks(map, object({}, [])).length, 1);
    // What a request passed over and refuses now.
    assert.deepEqual(breaks(loose, object({ id: text }, []), "input"), [
      "restRunSchema: refuses the keys it does not know, which a sender of before may send",
    ]);
  });

  it("is what a schema names and says once, itself within itself as well", () => {
    const tree = (more, name = "__schema0") => ({
      type: "object",
      properties: { root: { $ref: `#/$defs/${name}` } },
      required: ["root"],
      $defs: {
        [name]: object({
          id: text,
          ...more,
          of: { type: "array", items: { $ref: `#/$defs/${name}` } },
        }),
      },
    });
    assert.deepEqual(breaks(tree({ title: text }), tree({})), [
      "restRunSchema.root.title: removed",
    ]);
    // The name is the writer's, and says nothing.
    assert.deepEqual(breaks(tree({}), tree({}, "__schema1")), []);
  });

  it("is no word it does not know, which is said where it comes or changes", () => {
    const step = (multipleOf) => object({ value: { type: "number", multipleOf } });
    assert.deepEqual(breaks(step(1), step(5), "input"), [
      "restRunSchema.value: multipleOf changed, which this check does not read further",
    ]);
    assert.deepEqual(breaks(step(5), step(5), "input"), []);
    const said = (description) => object({ value: { type: "string", description } });
    assert.deepEqual(breaks(said("a"), said("b")), []);
  });

  it("is anything at all that is held to a kind now, and what stands where a field is left out", () => {
    const of = (value) => object({ value });
    assert.equal(breaks(of({}), of(text), "input").length, 1);
    assert.equal(breaks(of({}), of(text)).length, 1);
    assert.deepEqual(breaks(of(text), of(text), "input"), []);
    const left = (value) => object({ value: { type: "string", default: value } }, []);
    assert.deepEqual(breaks(left("a"), left("b"), "input"), [
      'restRunSchema.value: left out it was "a" and is "b", which a sender of before does not know',
    ]);
  });
});

describe("what a sender of before is asked", () => {
  it("fails on a pattern where there was none", () => {
    const after = object({ id: { type: "string", pattern: "^[a-z]+$" } });
    assert.deepEqual(breaks(object({ id: text }), after, "input"), [
      "restRunSchema.id: pattern asked for now, which a sender of before may not meet",
    ]);
  });
});

describe("what stands outside the promise", () => {
  it("is what a key of a young driver's settings takes, and never the key itself or another setting", () => {
    const settings = (cloud, driver = text) => object({ settings: object({ driver, cloud }, []) });
    const found = (before, after) => {
      const [broken, gained] = [[], []];
      const name = "restAgentSettingsInputSchema";
      breaksOf(before, after, "input", name, broken, true, gained);
      return ofThePromise([...broken, ...gained]);
    };
    const session = { type: "string", maxLength: 100 };
    const before = settings(object({ session }, []));
    const taken = { type: "string", maxLength: 40 };
    const more = { type: "string", maxLength: 400 };
    assert.deepEqual(found(before, settings(object({ session: taken }, []))), []);
    assert.deepEqual(found(before, settings(object({ session: more }, []))), []);
    assert.deepEqual(found(before, settings(object({}, []))), [
      "restAgentSettingsInputSchema.settings.cloud.session: removed",
    ]);
    assert.match(found(before, settings(object({ session })))[0], /cloud\.session: required now/);
    assert.match(
      found(before, settings(object({ session, region: text }, ["region"])))[0],
      /cloud\.region: added as required/,
    );
    assert.deepEqual(found(before, settings(object({ session }, []), taken)), [
      "restAgentSettingsInputSchema.settings.driver: maxLength none became 40",
    ]);
  });
});
