import { describe, expect, it } from "vitest";
import { createRegistry } from "./registry.js";

describe("a registry of the runner's modules", () => {
  it("keeps modules by name, and refuses a name taken or one that is no name", () => {
    const registry = createRegistry<{ readonly name: string }>("driver");
    registry.register("claude", { name: "claude" });
    registry.register("another", { name: "another" });
    expect(registry.get("claude")).toEqual({ name: "claude" });
    expect(registry.get("../claude")).toBeUndefined();
    expect(registry.names()).toEqual(["another", "claude"]);
    expect(() => registry.register("claude", { name: "again" })).toThrow("registered already");
    expect(() => registry.register("../x", { name: "x" })).toThrow("small letters");
  });
});
