import { describe, expect } from "vitest";
import { createClaudeCloudDriver } from "./claude-cloud.js";
import { createCodexCloudDriver } from "./codex-cloud.js";
import { it, ownClock, until } from "./testing/runner.js";

// What a driver says of the tool calls its product tells (ADR-0391): the console is told it with
// the runner's product and with each session, so that no turn is read as one that called none.

ownClock();

const host = {
  spawn: () => {
    throw new Error("nothing is started here");
  },
  cwd: "/home/mira/desk",
};

describe("a product that does not say each tool call as it is made", () => {
  it("is said to the console, in the runner's heartbeat and with the session it begins", async ({
    setup,
  }) => {
    const { console, begun } = setup({ driver: { tools: "unsaid" } });
    await begun();
    await until("the session", () => console.begun.length === 1);
    expect(console.begun[0]?.product.tools).toBe("unsaid");
    expect(console.beats[0]?.product.tools).toBe("unsaid");
  });

  it("is of the two that work in their provider's cloud, each as it is", () => {
    expect(createCodexCloudDriver(host).tools).toBe("unsaid");
    expect(createClaudeCloudDriver(host).tools).toBe("reported");
  });

  it("is left out of a product that says each", async ({ setup }) => {
    const { console, begun } = setup();
    await begun();
    await until("the session", () => console.begun.length === 1);
    expect(console.begun[0]?.product).not.toHaveProperty("tools");
  });
});
