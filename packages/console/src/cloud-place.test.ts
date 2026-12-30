import { describe, expect, it } from "vitest";
import { environmentPasted, repositoryPasted, sessionPasted } from "./cloud-place.js";

// What a person pastes as they set an account up in the cloud (ADR-0393), read or refused.

describe("what is pasted from a provider's page", () => {
  it("reads a repository from its address, from what it is cloned by, and by its names", () => {
    for (const text of [
      "acme/desk-kai",
      " acme/desk-kai\n",
      "https://github.com/acme/desk-kai",
      "https://github.com/acme/desk-kai/",
      "https://github.com/acme/desk-kai/tree/main?tab=readme-ov-file#desk",
      "github.com/acme/desk-kai",
      "https://github.com/acme/desk-kai.git",
      "git@github.com:acme/desk-kai.git",
      "ssh://git@github.com/acme/desk-kai.git",
    ]) {
      expect(repositoryPasted(text), text).toBe("acme/desk-kai");
    }
  });

  it("reads an environment by its name, and from the address of its own page", () => {
    expect(environmentPasted(" 68f1a2b3c4d5 ")).toBe("68f1a2b3c4d5");
    expect(
      environmentPasted("https://chatgpt.com/codex/settings/environment/68f1a2b3c4d5/edit?x=1"),
    ).toBe("68f1a2b3c4d5");
    // The list of them, and the form for a new one, name none.
    expect(environmentPasted("https://chatgpt.com/codex/settings/environments")).toBeUndefined();
    expect(environmentPasted("https://chatgpt.com/codex/settings/environment/new")).toBeUndefined();
  });

  it("reads a session by its address, and by the name such an address ends with", () => {
    expect(sessionPasted("https://claude.ai/code/session_01Ab?from=cli&m=0")).toBe(
      "https://claude.ai/code/session_01Ab?from=cli&m=0",
    );
    expect(sessionPasted("claude.ai/code/session_01Ab")).toBe(
      "https://claude.ai/code/session_01Ab",
    );
    expect(sessionPasted("session_01Ab")).toBe("session_01Ab");
  });

  it("refuses what is none of them", () => {
    for (const text of [
      "",
      "   ",
      "hello there",
      "https://example.com/acme/desk-kai",
      "https://github.com/acme",
      "javascript:alert(1)",
      "<b>acme/desk</b>",
      "--env",
      `${"a".repeat(101)}`,
    ]) {
      expect(repositoryPasted(text), text).toBeUndefined();
      expect(environmentPasted(text), text).toBeUndefined();
      expect(sessionPasted(text), text).toBeUndefined();
    }
    // The product's own page, with no session named, and a word that is no session's.
    expect(sessionPasted("https://claude.ai/code")).toBeUndefined();
    expect(sessionPasted("hello")).toBeUndefined();
    expect(sessionPasted("https://claude.ai.example.com/code/session_01Ab")).toBeUndefined();
  });
});
