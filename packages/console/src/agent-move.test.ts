import { describe, expect, it } from "vitest";
import {
  type AgentMoveTo,
  cloudDriverOf,
  LEFT_BEHIND,
  MAX_MOVE_LINES,
  machineDriverOf,
  machineNeeds,
  moveChange,
  moveNeeds,
  restAgentMovePreparedInputSchema,
  staysBehind,
} from "./agent-move.js";
import { type AgentSettings, restAgentSettingsInputSchema } from "./agent-settings.js";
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
    // Named on a machine for the product it is to move to, while its settings say another still.
    expect(
      moveChange({ driver: "codex", cloud }, "cloud", { driver: "claude-cloud" })?.cloud,
    ).toEqual(cloud);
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

  it("leaves behind what is where its product leaves, the jobs where its runner does, and nothing where neither moves", () => {
    const of = (
      settings: AgentSettings,
      to: AgentMoveTo,
      said?: Parameters<typeof moveChange>[2],
    ) => {
      const change = moveChange(settings, to, said);
      return change === undefined ? undefined : staysBehind(settings, change);
    };
    const hosted = { runs: "hosted", driver: "codex-cloud" } as const;
    expect(of({}, "cloud")).toEqual(LEFT_BEHIND.machine);
    expect(of(hosted, "machine")).toEqual(LEFT_BEHIND.cloud);
    // The runner of a machine may speak to a product in the cloud: what is there stays in reach.
    expect(of({ driver: "codex-cloud" }, "cloud")).toEqual(["jobs"]);
    expect(of(hosted, "machine", { driver: "codex-cloud" })).toEqual([]);
    expect(of({ driver: "codex" }, "machine", { driver: "codex-cloud" })).toEqual(
      LEFT_BEHIND.machine.filter((what) => what !== "jobs"),
    );
    // There already: another place, and another product, whose conversation is another one.
    expect(of(hosted, "cloud", { cloud: { environment: "env_2" } })).toEqual([]);
    expect(of(hosted, "cloud", { driver: "claude-cloud" })).toEqual(["conversation"]);
  });
});

describe("what an account says of its move", () => {
  it("is as many lines as an account says, and beside what it brought and what stays the four its command adds", () => {
    const lines = (many: number) => Array.from({ length: many }, (_, at) => `Thing ${at}`);
    const takes = (needs: number, brought: number, stays: number) =>
      restAgentMovePreparedInputSchema.safeParse({
        needs: lines(needs),
        brought: lines(brought),
        stays: lines(stays),
      }).success;
    const most = MAX_MOVE_LINES;
    expect(takes(most, most + 4, most + 4)).toBe(true);
    expect(takes(most + 1, 0, 0)).toBe(false);
    expect(takes(0, most + 5, 0)).toBe(false);
    expect(takes(0, 0, most + 5)).toBe(false);
  });
});
