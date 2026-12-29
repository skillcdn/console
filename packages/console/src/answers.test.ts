import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import * as api from "./api.js";
import { MAX_DOCUMENT_LENGTH } from "./limits.js";

// What a text may hold is asked where it is taken in (ADR-0358), and never of an answer: a rule
// that grows stricter would have a command or a page refuse the whole answer for one character
// that was kept before. Every schema the package exports is walked down to its texts here.

/** What takes something in under a name that does not say so, or reads what is no answer of the console's, each with why. */
const TAKES_IN: Readonly<Record<string, string>> = {
  agentSettingsSchema: "the settings as somebody says them",
  restRunnerWakeSchema: "what a runner raises",
  recordsCollectionSchema: "a desk's file, whose page leaves the entry out and says so",
  recordsFieldSchema: "a desk's file",
  recordsIndexSchema: "a desk's file",
  recordsItemSchema: "a desk's file",
  recordsItemsSchema: "a desk's file",
  recordsMetricSchema: "a desk's file",
  recordsRatioSchema: "a desk's file",
  recordsStatusSchema: "a desk's file",
  recordsUseSchema: "a desk's file",
  recordsUsesSchema: "a desk's file",
};
const isRequest = (name: string): boolean =>
  /Input|Patch/.test(name) || Object.hasOwn(TAKES_IN, name);

type Schema = z.core.$ZodType;

const isSchema = (value: unknown): value is Schema =>
  value !== null && typeof value === "object" && "_zod" in value;

/** The texts of a schema, each with the path to it. */
function* textsOf(
  schema: Schema,
  path = "",
  above: readonly Schema[] = [],
): Generator<readonly [path: string, text: Schema]> {
  if (above.includes(schema)) {
    return;
  }
  const { def } = (schema as z.core.$ZodTypes)._zod;
  const under = function* (inner: Schema, name = "") {
    yield* textsOf(inner, `${path}${name}`, [...above, schema]);
  };
  switch (def.type) {
    case "string":
      yield [path, schema];
      return;
    case "object":
      for (const [name, inner] of Object.entries(def.shape)) {
        yield* under(inner, `.${name}`);
      }
      return;
    case "array":
      yield* under(def.element, "[]");
      return;
    case "union":
      for (const option of def.options) {
        yield* under(option);
      }
      return;
    case "record":
      yield* under(def.keyType, "{name}");
      yield* under(def.valueType, "{}");
      return;
    case "pipe":
      yield* under(def.in);
      yield* under(def.out);
      return;
    default:
      if ("innerType" in def && isSchema(def.innerType)) {
        yield* under(def.innerType);
      }
  }
}

/** Texts in no alphabet a key is held to, with room for a character that hides after the first. */
const SAMPLES = ["\u00E9\u4E00", "https://a.example/\u00E9\u4E00", "\u00E9\u4E00 {time}"];
/** Whether a text is refused for a character that hides in it, where it takes one that shows there. */
const asksTheRule = (text: Schema): boolean =>
  SAMPLES.some(
    (one) =>
      z.safeParse(text, one.replace("\u4E00", "\u4E01\u4E00")).success &&
      !z.safeParse(text, one.replace("\u4E00", "\u061C\u4E00")).success,
  );

const texts = Object.entries(api).flatMap(([name, value]) =>
  isSchema(value) ? [...textsOf(value)].map(([path, text]) => ({ name, path, text })) : [],
);
const asking = texts.filter(({ text }) => asksTheRule(text));

describe("what a text may hold", () => {
  it("is asked of no answer of the console, which is read by its bounds", () => {
    expect(
      asking.filter(({ name }) => !isRequest(name)).map(({ name, path }) => `${name}${path}`),
    ).toEqual([]);
  });

  it("is asked of what is sent, so that this would see it of an answer", () => {
    const found = new Set(asking.map(({ name, path }) => `${name}${path}`));
    for (const one of [
      "restTaskInputSchema.title",
      "restCommentInputSchema.body",
      "restAgentSettingsInputSchema.settings.status.thinking.text",
      "restAgentSettingsInputSchema.settings.status.limited.back",
      "restRunnerWakeSchema.text",
      "recordsItemsSchema[].title",
    ]) {
      expect(found, one).toContain(one);
    }
    // The answers are there to be asked: the settings' own words among them.
    expect(texts.map(({ name, path }) => `${name}${path}`)).toEqual(
      expect.arrayContaining([
        "restAgentSettingsSchema.settings.status.thinking.text",
        "restTaskSchema.title",
      ]),
    );
    expect(texts.length).toBeGreaterThan(1000);
    // Each name that is left out above is one that asks.
    for (const name of Object.keys(TAKES_IN)) {
      expect(
        asking.some((one) => one.name === name),
        name,
      ).toBe(true);
    }
  });

  /** A joiner after every letter, as a text of Persian may have one: what takes the rule longest to tell. */
  const joined = (length: number): string => `${"\u06CC\u200C".repeat(length / 2 - 1)}\u06CC\u06CC`;

  it("is asked of no text past its bound, whatever it is made of", () => {
    // Four times the longest field, and more than a request may carry.
    const long = `\u061C${joined(4 * MAX_DOCUMENT_LENGTH)}`;
    const began = performance.now();
    const read = new Set(asking.map(({ text }) => text));
    for (const text of read) {
      const { name, path } = asking.find((one) => one.text === text) ?? {};
      const refused = z.safeParse(text, long).error?.issues ?? [];
      expect(refused.length, `${name}${path}`).toBeGreaterThan(0);
      // Said of its length, and nothing of the character it begins with.
      expect(refused.map(({ message }) => message).join(), `${name}${path}`).not.toMatch(
        /does not show|that hides/,
      );
    }
    // A thousandth of a second each; the bound is for a machine under load.
    expect((performance.now() - began) / read.size).toBeLessThan(250);
  });

  it("is told of the longest text a field takes in a time that grows with the text, not with its square", () => {
    const read = (body: string) =>
      api.restDocumentInputSchema.safeParse({ title: "Long", body }).success;
    // The best of several, side by side: a machine under load is slow for the short one too.
    const best = (length: number): number => {
      const taken = joined(length);
      // Refused for the last of its characters, whose place is counted.
      const refused = `${joined(length - 2)}\u06CC\u200B`;
      return Math.min(
        ...Array.from({ length: 7 }, () => {
          const began = performance.now();
          expect([read(taken), read(refused)]).toEqual([true, false]);
          return performance.now() - began;
        }),
      );
    };
    const short = best(MAX_DOCUMENT_LENGTH / 16);
    expect(best(MAX_DOCUMENT_LENGTH) / short).toBeLessThan(100);
  });
});
