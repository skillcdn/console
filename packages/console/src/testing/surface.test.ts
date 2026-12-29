import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { type Declared, declaredIn, keysOf } from "./surface.js";

// What a record says of the keys a schema takes (ADR-0340): a change to one that would refuse
// what somebody wrote before must change a line of the record, or the check of what was released
// (scripts/check-version-line.mjs) has nothing to refuse.

const keys = (schema: z.ZodMiniType, free?: (path: string) => boolean): string[] =>
  keysOf(z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }), free);

describe("the keys of a schema as a record says them", () => {
  it("says the kind of each key, of a list's items and of a map's values", () => {
    expect(
      keys(
        z.object({
          name: z.string(),
          after: z.optional(z.number()),
          times: z.optional(z.int()),
          on: z.optional(z.boolean()),
          channels: z.optional(z.array(z.string())),
          env: z.optional(z.record(z.string(), z.string())),
          status: z.optional(z.object({ text: z.nullable(z.string()) })),
        }),
      ),
    ).toEqual([
      "after",
      "after is a number",
      "channels",
      "channels is a list",
      "channels[] is a text",
      "env",
      "env is a map",
      "env.* is a text",
      "name (required)",
      "name is a text",
      "on",
      "on is true or false",
      "status",
      "status is an object",
      "status.text (required)",
      "status.text = null",
      "status.text is a text",
      "times",
      "times is a whole number",
    ]);
  });

  it("changes a line where a key changes its kind, whatever bounds go with it", () => {
    const channels = (schema: z.ZodMiniType) => keys(z.object({ channels: z.optional(schema) }));
    const before = channels(z.array(z.string()).check(z.maxLength(50)));
    const after = channels(z.string());
    expect(before.filter((line) => !after.includes(line))).toContain("channels is a list");
  });

  it("says each kind of a choice, the words of a closed list by themselves, and none of what may be anything", () => {
    expect(
      keys(
        z.object({
          status: z.union([z.literal(false), z.object({ after: z.number() })]),
          answer: z.discriminatedUnion("ok", [
            z.object({ ok: z.literal(true), at: z.string() }),
            z.object({ ok: z.literal(false) }),
          ]),
          tone: z.enum(["info", "todo"]),
          extra: z.unknown(),
        }),
      ),
    ).toEqual([
      "answer (required)",
      "answer is an object",
      "answer.at (required)",
      "answer.at is a text",
      "answer.ok (required)",
      "answer.ok = false",
      "answer.ok = true",
      "extra (required)",
      "status (required)",
      "status = false",
      "status is an object",
      "status.after (required)",
      "status.after is a number",
      "tone (required)",
      'tone = "info"',
      'tone = "todo"',
    ]);
  });

  it("says of a free key that it is there, and of a map's names what bounds them", () => {
    const schema = z.object({
      cloud: z.object({ place: z.optional(z.string().check(z.maxLength(9))) }),
      env: z.record(z.string().check(z.regex(/^[A-Z]+$/)), z.string()),
    });
    expect(keys(schema, (path) => path.startsWith("cloud."))).toEqual([
      "cloud (required)",
      "cloud is an object",
      "cloud.place",
      "env (required)",
      "env is a map",
      "env.* is a text",
      "env.<name> matches ^[A-Z]+$",
    ]);
  });
});

describe("what a module declares by a type alone as a record says it", () => {
  const MODULE = `
/** A comment that says { readonly gone: string; } and is no member. */
export interface Sent<T extends object = object> {
  // Neither is this; nor this.
  readonly t: "sent";
  readonly name: string;
  /** With a brace } in it. */
  readonly after?: number;
  readonly on: boolean | null;
  readonly kinds: readonly ("a" | "b")[];
  readonly person: Person | null;
  readonly keep?: { readonly days: number; readonly by?: string };
  readonly look: Readonly<Record<string, T>>;
  readonly tone?: Tone;
  readonly of?: Sent;
  run(ctx: object, args: T): Promise<{ readonly text: string }>;
}

interface Person {
  readonly id: string;
}

type Tone = "info" | "todo";

export interface Ended {
  readonly t: "ended";
}

export type Message =
  | Sent
  | Ended;
`;
  const declared = async (text: string): Promise<Declared> => {
    const folder = await mkdtemp(join(tmpdir(), "console-declared-"));
    try {
      await writeFile(join(folder, "module.ts"), text);
      return await declaredIn(pathToFileURL(join(folder, "module.ts")));
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  };

  it("says the members of an interface, those within one by their path, and which must be there", async () => {
    const module = await declared(MODULE);
    expect(module.of("Message")).toEqual(["Sent", "Ended"]);
    expect(module.members("Sent", "message.", "console")).toEqual([
      "message.after",
      "message.after is a number",
      "message.keep",
      "message.keep is an object",
      "message.keep.by",
      "message.keep.by is a text",
      "message.keep.days (required)",
      "message.keep.days is a number",
      "message.kinds (required)",
      "message.kinds is a list",
      "message.look (required)",
      "message.name (required)",
      "message.name is a text",
      "message.of",
      "message.of is an object",
      "message.on (required)",
      "message.on = null",
      "message.on is true or false",
      "message.person (required)",
      "message.person = null",
      "message.person is an object",
      "message.person.id (required)",
      "message.person.id is a text",
      "message.run() (required)",
      "message.t (required)",
      'message.t = "sent"',
      "message.tone",
      'message.tone = "info"',
      'message.tone = "todo"',
    ]);
  });

  it("says of what the console wrote which member may be left out", async () => {
    const said = (await declared(MODULE)).members("Sent", "", "other");
    expect(said).toContain("after (may be left out)");
    expect(said).toContain("name");
    expect(said.filter((line) => line.includes("(required)"))).toEqual([]);
  });

  it("refuses what it cannot read, and a name that is not there", async () => {
    const module = await declared(`export interface Any {
  readonly [name: string]: string;
}

export interface More extends Any {
  readonly one: string;
}
`);
    expect(() => module.members("Any", "", "console")).toThrow("is no member");
    // What an interface extends is members too, which a record would leave out unsaid.
    expect(() => module.members("More", "", "console")).toThrow("no interface More");
    expect(() => module.of("Message")).toThrow("no type Message");
  });
});
