import { describe, expect, it } from "vitest";
import {
  environmentAddress,
  environmentPasted,
  repositoryPasted,
  sessionPasted,
} from "./cloud-place.js";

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
    const id = "68f1".repeat(8);
    for (const text of [
      `https://chatgpt.com/settings/codex-cloud/environments/${id}`,
      `https://chatgpt.com/settings/codex-cloud/environments/${id}/edit?tab=setup`,
      `https://chatgpt.com/settings/codex-cloud/${id}`,
      `https://chatgpt.com/settings/codex-cloud?tab=environments&environment=${id}`,
      `https://chatgpt.com/settings/codex-cloud?environmentId=${id}#top`,
      `chatgpt.com/settings/codex-cloud#env_id=${id}`,
    ]) {
      expect(environmentPasted(text), text).toBe(id);
    }
    // The list of them, the form for a new one, and what else is under them name none.
    for (const text of [
      "https://chatgpt.com/codex/settings/environments",
      "https://chatgpt.com/codex/settings/environment/new",
      "https://chatgpt.com/settings/codex-cloud",
      "https://chatgpt.com/settings/codex-cloud?tab=environments",
      "https://chatgpt.com/settings/codex-cloud/environments",
      "https://chatgpt.com/settings/codex-cloud/environments/new",
      "https://chatgpt.com/settings/codex-cloud/personal-vault",
      `https://chatgpt.com/c/${id}`,
      // The chat an environment is made in has an address of its own, by the chat's id.
      "https://chatgpt.com/local/0190a000-0000-7000-8000-00000000c0de?hostId=local",
      `https://chatgpt.com/settings/codex-cloud?chat=${id}`,
      `https://chatgpt.com.example.com/settings/codex-cloud/${id}`,
    ]) {
      expect(environmentPasted(text), text).toBeUndefined();
    }
  });

  it("reads the whole name of an environment from the address of its page, as shown and as copied", () => {
    const set = `asenvcfg_${"0a".repeat(16)}`;
    const id = `0190a000-0000-7000-8000-00000000c0de~${set}`;
    for (const text of [
      `https://chatgpt.com/settings/codex-cloud?configId=${id.replace("~", "%7E")}`,
      `https://chatgpt.com/settings/codex-cloud?configId=${id.replace("~", "%7e")}&tab=setup`,
      `https://chatgpt.com/settings/codex-cloud?configId=${id}`,
      `chatgpt.com/settings/codex-cloud?tab=environments&configId=${id}#top`,
      id,
      ` ${id.replace("~", "%7E")}\n`,
    ]) {
      expect(environmentPasted(text), text).toBe(id);
    }
    expect(environmentAddress(id)).toBe(`https://chatgpt.com/settings/codex-cloud?configId=${id}`);
    expect(environmentPasted(environmentAddress(id) ?? "")).toBe(id);
    expect(environmentAddress("env-1")).toBeUndefined();
    expect(environmentAddress(undefined)).toBeUndefined();
    // Half of the name, and what the machine calls itself: the provider begins nothing in either.
    for (const text of [
      set,
      `https://chatgpt.com/settings/codex-cloud?configId=${set}`,
      `https://chatgpt.com/settings/codex-cloud/${set}`,
      `ccarenv_b64_${"Q2".repeat(12)}`,
      "https://chatgpt.com/settings/codex-cloud?configId=new",
      "https://chatgpt.com/settings/codex-cloud?configId=",
    ]) {
      expect(environmentPasted(text), text).toBeUndefined();
    }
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

  it("takes no full stop of the sentence they stood in for a part of the name", () => {
    const id = `0190a000-0000-7000-8000-00000000c0de~asenvcfg_${"0a".repeat(16)}`;
    for (const end of [".", ". ", "...", " ."]) {
      expect(repositoryPasted(`https://github.com/acme/desk-kai${end}`)).toBe("acme/desk-kai");
      expect(repositoryPasted(`https://github.com/acme/desk-kai.git${end}`)).toBe("acme/desk-kai");
      expect(repositoryPasted(`acme/desk.kai${end}`)).toBe("acme/desk.kai");
      const page = "https://chatgpt.com/settings/codex-cloud?configId=";
      expect(environmentPasted(`${page}${id}${end}`)).toBe(id);
      expect(environmentPasted(`${id}${end}`)).toBe(id);
      const session = "https://claude.ai/code/session_01Ab";
      expect(sessionPasted(`${session}${end}`)).toBe(session);
    }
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
      `${"a".repeat(201)}`,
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
