import type { PluginConsole } from "@skillcdn/console/plugin";
import { createTestContext } from "@skillcdn/console/plugin/testing";
import { describe, expect, it } from "vitest";
import { greet, greetings, latest } from "./index.js";

/** The console's people as the test gives them: a name by id, which a test may change. */
function people(names: Map<string, string>): Partial<PluginConsole["people"]> {
  return {
    get: async (id) => {
      const name = names.get(id);
      return name === undefined
        ? null
        : {
            id,
            login: id,
            name,
            avatar: null,
            role: "member",
            status: "active",
            source: "organization",
            deactivatedAt: null,
            managerId: null,
            language: null,
            kind: "person",
            handle: null,
            title: null,
            avatarParts: null,
          };
    },
  };
}

describe("greet", () => {
  it("keeps the greeting as a record of the person who greeted, and says so", async () => {
    const ctx = createTestContext({
      collections: [greetings],
      plugin: { settings: { greeting: "Hi" } },
    });
    const result = await greet.run(ctx, { to: "world" });
    expect(result.text).toContain("Hi, world!");
    expect(ctx.all("greetings")).toHaveLength(1);
    const [record] = ctx.all("greetings");
    // The greeter is kept by their id alone: a name changes, and is read when shown.
    expect(record?.data).toEqual({ to: "world", text: "Hi, world!", personId: "person-1" });
    // The owner is the person's id, never a login: a login there names nobody.
    expect(record?.owner).toBe("person-1");
    // The event says which record, and no more.
    expect(ctx.emitted).toEqual([{ kind: "greeted", data: { id: record?.id } }]);
  });

  it("keeps what the console itself greets with no owner", async () => {
    const ctx = createTestContext({
      collections: [greetings],
      caller: { kind: "console", roles: ["greeter"], project: null },
    });
    await greet.run(ctx, { to: "world" });
    const [record] = ctx.all("greetings");
    expect(record?.data).toEqual({ to: "world", text: "Hello, world!" });
    expect(record?.owner).toBeNull();
  });

  it.each([
    ["nobody", { to: "" }],
    ["a name longer than 80 characters", { to: "x".repeat(81) }],
    ["no words", { to: "world", text: "" }],
    ["words longer than 200 characters", { to: "world", text: "x".repeat(201) }],
  ])("refuses %s, and leaves neither a record nor an event of it", async (_, args) => {
    const ctx = createTestContext({ collections: [greetings] });
    await expect(greet.run(ctx, args)).rejects.toMatchObject({ code: "plugin.invalid_args" });
    expect(ctx.all("greetings")).toEqual([]);
    expect(ctx.emitted).toEqual([]);
  });
});

describe("latest", () => {
  it("answers the newest first, as many as asked", async () => {
    const ctx = createTestContext({
      collections: [greetings],
      console: { people: people(new Map([["person-1", "Tester"]])) },
    });
    await greet.run(ctx, { to: "first" });
    await greet.run(ctx, { to: "second" });
    await greet.run(ctx, { to: "third" });
    const items = (await latest.run(ctx, { limit: 2 })) as { data: { to: string } }[];
    expect(items.map((item) => item.data.to)).toEqual(["third", "second"]);
  });

  it("names the greeter as they are called now, so that a greeting follows a new name", async () => {
    const names = new Map([["person-1", "Tester"]]);
    const ctx = createTestContext({
      collections: [greetings],
      console: { people: people(names) },
    });
    await greet.run(ctx, { to: "world" });
    names.set("person-1", "Renamed");
    const [item] = (await latest.run(ctx, {})) as { by: string }[];
    expect(item?.by).toBe("Renamed");
  });

  it("names what it cannot read a name for in words of its own", async () => {
    const ctx = createTestContext({
      collections: [greetings],
      console: { people: people(new Map()) },
    });
    // One kept by an older template, which kept a name and no id.
    await ctx.records(greetings).create({ to: "old", text: "Hello, old!", by: "alice" });
    // One whose greeter the caller may not see, or who is gone.
    await greet.run(ctx, { to: "hidden" });
    // One the console greeted itself: the same store, as another caller.
    const itself = ctx.as({ kind: "console", roles: ["greeter"], project: null });
    await greet.run(itself, { to: "itself" });
    const items = (await latest.run(ctx, {})) as { data: { to: string }; by: string }[];
    expect(items.map((item) => [item.data.to, item.by])).toEqual([
      ["itself", "the console"],
      ["hidden", "someone"],
      ["old", "alice"],
    ]);
  });
});
