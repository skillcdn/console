import { createTestContext } from "@skillcdn/console/plugin/testing";
import { describe, expect, it } from "vitest";
import { greet, greetings, latest } from "./index.js";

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
    expect(record?.data).toEqual({
      to: "world",
      text: "Hi, world!",
      by: "Tester",
      personId: "person-1",
    });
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
    expect(record?.data).toEqual({ to: "world", text: "Hello, world!", by: "console" });
    expect(record?.owner).toBeNull();
  });

  it("refuses what does not fit the schema", async () => {
    const ctx = createTestContext({ collections: [greetings] });
    await expect(greet.run(ctx, { to: "x".repeat(81) })).rejects.toMatchObject({
      code: "plugin.invalid_args",
    });
  });
});

describe("latest", () => {
  it("answers the newest first, as many as asked", async () => {
    const ctx = createTestContext({ collections: [greetings] });
    await greet.run(ctx, { to: "first" });
    await greet.run(ctx, { to: "second" });
    await greet.run(ctx, { to: "third" });
    const items = (await latest.run(ctx, { limit: 2 })) as { data: { to: string } }[];
    expect(items.map((item) => item.data.to)).toEqual(["third", "second"]);
  });
});
