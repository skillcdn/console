import { describe, expect, it } from "vitest";
import {
  cloudDriverOf,
  leftBehind,
  machineDriverOf,
  machineNeeds,
  moveChange,
  moveNeeds,
} from "./agent-move.js";
import { restAgentSettingsInputSchema } from "./agent-settings.js";
import { noLoginOf } from "./schemas.js";

// The move of an account between a machine and its product's cloud (ADR-0392): the settings
// that say it, all in one change, and what it needs first.

describe("the change that moves an account", () => {
  it("keeps the product, and says driver, place and runner together", () => {
    expect(moveChange({}, "cloud", { cloud: { session: "session_01" } })).toEqual({
      runs: "hosted",
      driver: "claude-cloud",
      cloud: { session: "session_01" },
    });
    expect(
      moveChange({ driver: "codex", cloud: { repository: "acme/desk-mira" } }, "cloud", {
        cloud: { environment: "env_1" },
      }),
    ).toEqual({
      runs: "hosted",
      driver: "codex-cloud",
      cloud: { repository: "acme/desk-mira", environment: "env_1" },
    });
    expect(moveChange({ driver: "codex-cloud", runs: "hosted" }, "machine")).toEqual({
      runs: "machine",
      driver: "codex",
    });
    for (const change of [
      moveChange({ driver: "codex" }, "cloud"),
      moveChange({ driver: "claude-cloud" }, "machine"),
    ]) {
      expect(restAgentSettingsInputSchema.safeParse({ settings: change }).success).toBe(true);
    }
  });

  it("takes what the account had there along, but for a conversation of another product's", () => {
    const cloud = { repository: "acme/desk-mira", session: "session_01", environment: "env_1" };
    const { session, ...others } = cloud;
    expect(moveChange({ driver: "claude", cloud }, "cloud")?.cloud).toEqual(cloud);
    expect(
      moveChange({ driver: "claude", cloud }, "cloud", { driver: "codex-cloud" })?.cloud,
    ).toEqual(others);
    expect(
      moveChange({ driver: "codex-cloud", runs: "hosted", cloud }, "cloud", {
        driver: "claude-cloud",
        cloud: { session: "session_02" },
      })?.cloud,
    ).toEqual({ ...others, session: "session_02" });
    // Nothing is left of it, and it is taken out: a key that is not said would stay as it is.
    const gone = moveChange({ driver: "claude-cloud", cloud: { session } }, "cloud", {
      driver: "codex-cloud",
    });
    expect(gone).toEqual({ runs: "hosted", driver: "codex-cloud", cloud: null });
    expect(restAgentSettingsInputSchema.safeParse({ settings: gone }).success).toBe(true);
  });

  it("takes another product by name, and none that works on a machine alone", () => {
    expect(moveChange({ driver: "acp" }, "cloud")).toBeUndefined();
    expect(moveChange({ driver: "claude" }, "cloud", { driver: "codex" })).toBeUndefined();
    expect(moveChange({ driver: "acp" }, "cloud", { driver: "codex-cloud" })?.driver).toBe(
      "codex-cloud",
    );
    expect(cloudDriverOf("codex-cloud")).toBe("codex-cloud");
    expect(machineDriverOf(undefined)).toBe("claude");
    expect(machineDriverOf("acp")).toBe("acp");
  });

  it("needs the console to run accounts, a sign-in that is good and a place", () => {
    const signIn = (driver: string, standing: "good" | "out" | "left") => ({
      driver,
      standing,
    });
    const ready = (...items: ReturnType<typeof signIn>[]) =>
      moveNeeds(
        { driver: "claude-cloud", cloud: { environment: "env_1" } },
        { up: true, signIns: { items } },
      ).map((one) => [one.need, one.ready]);
    expect(ready(signIn("claude-cloud", "good"))).toEqual([
      ["hosting", true],
      ["sign_in", true],
      // An environment names no place for this one: its session is made at the product's page.
      ["place", false],
    ]);
    expect(ready(signIn("claude-cloud", "out"), signIn("codex-cloud", "good"))[1]).toEqual([
      "sign_in",
      false,
    ]);
  });

  it("needs a login on a machine, which an account made for the cloud may have none of", () => {
    expect(machineNeeds("acme-mira")).toEqual([{ need: "login", ready: true }]);
    expect(machineNeeds(noLoginOf("mira"))).toEqual([{ need: "login", ready: false }]);
  });

  it("leaves the conversation behind either way, and a machine's things only where one is left", () => {
    expect(leftBehind("cloud")).toContain("jobs");
    expect(leftBehind("machine")).not.toContain("jobs");
    for (const to of ["cloud", "machine"] as const) {
      expect(leftBehind(to).at(-1)).toBe("conversation");
    }
  });
});
