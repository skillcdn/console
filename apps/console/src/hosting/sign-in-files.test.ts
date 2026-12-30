import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_SIGN_IN_FILE_BYTES, signInAt, signInOfText, tokensOf } from "./sign-in-files.js";

// The file a machine keeps a product's sign-in in, as a person brings it (ADR-0387): of it the
// sign-in is kept and nothing that stands beside it, and what is none is told apart by why.

const codex = (over: Record<string, unknown> = {}) => ({
  auth_mode: "chatgpt",
  OPENAI_API_KEY: null,
  tokens: {
    id_token: "who it is",
    access_token: "an access",
    refresh_token: "a refresh",
    account_id: "an account",
  },
  last_refresh: "2026-12-28T10:00:00.000Z",
  ...over,
});
const claude = {
  accessToken: "an access",
  refreshToken: "a refresh",
  expiresAt: 1_798_500_000_000,
  scopes: ["user:inference"],
};

describe("the file of a product's sign-in", () => {
  it("is taken as the product writes it, without what else stands in it", () => {
    expect(signInOfText("codex-cloud", JSON.stringify(codex(), null, 2))).toEqual({
      files: { "auth.json": JSON.stringify(codex()) },
    });
    // A key kept beside the sign-in, and the sign-ins to other services' servers.
    const beside = signInOfText("codex-cloud", JSON.stringify(codex({ OPENAI_API_KEY: "a key" })));
    expect(JSON.stringify(beside)).not.toContain("a key");
    expect(beside).toHaveProperty("files");
    expect(
      signInOfText(
        "claude-cloud",
        JSON.stringify({ claudeAiOauth: claude, mcpOAuth: { "a server": "of another service" } }),
      ),
    ).toEqual({ files: { ".credentials.json": JSON.stringify({ claudeAiOauth: claude }) } });
    // What a file holds that no sign-in of the product has is left out, wherever it stands.
    const more = signInOfText(
      "codex-cloud",
      JSON.stringify({
        ...codex({ another_key: "a second key", bedrock: { key: "a third" } }),
        tokens: { ...codex().tokens, of_another: "a fourth" },
      }),
    );
    expect(more).toEqual({ files: { "auth.json": JSON.stringify(codex()) } });
    const nested = { ...claude, beside: { deep: "a fifth" } };
    expect(signInOfText("claude-cloud", JSON.stringify({ claudeAiOauth: nested }))).toEqual({
      files: { ".credentials.json": JSON.stringify({ claudeAiOauth: claude }) },
    });
  });

  it("is read however deep its text goes, with nothing of the depth kept", () => {
    const depth = 30_000;
    const deep = `${"[".repeat(depth)}${"]".repeat(depth)}`;
    const with_ = (json: string) => `${json.slice(0, -1)},"deep":${deep}}`;
    expect(signInOfText("codex-cloud", with_(JSON.stringify(codex())))).toEqual({
      files: { "auth.json": JSON.stringify(codex()) },
    });
    expect(
      signInOfText("claude-cloud", `{"claudeAiOauth":${with_(JSON.stringify(claude))}}`),
    ).toEqual({ files: { ".credentials.json": JSON.stringify({ claudeAiOauth: claude }) } });
    expect(signInOfText("codex-cloud", deep)).toEqual({ problem: "unread" });
  });

  it("names the words in it that nobody is to read", () => {
    const files = { "auth.json": JSON.stringify(codex()) };
    expect(tokensOf("codex-cloud", files)).toEqual(["who it is", "an access", "a refresh"]);
    expect(
      tokensOf("claude-cloud", { ".credentials.json": JSON.stringify({ claudeAiOauth: claude }) }),
    ).toEqual(["an access", "a refresh"]);
    expect(tokensOf("claude-cloud", files)).toEqual([]);
    expect(tokensOf("codex-cloud", { "auth.json": "{" })).toEqual([]);
  });

  it("is refused where it is no such file, is the other product's, or holds a key alone", () => {
    for (const text of ["", "not json", "[]", "null", '"a word"', "{"]) {
      expect(signInOfText("codex-cloud", text), text).toEqual({ problem: "unread" });
    }
    expect(signInOfText("claude-cloud", JSON.stringify(codex()))).toEqual({ problem: "not_it" });
    expect(signInOfText("codex-cloud", JSON.stringify({ claudeAiOauth: claude }))).toEqual({
      problem: "not_it",
    });
    expect(
      signInOfText("codex-cloud", JSON.stringify({ OPENAI_API_KEY: "a key", tokens: null })),
    ).toEqual({ problem: "key" });
    for (const tokens of [
      null,
      "two words",
      [],
      {},
      { access_token: "one alone" },
      { id_token: 1, access_token: 2, refresh_token: 3 },
      // The product cannot read a file without this one, and says so: it is no whole sign-in.
      { ...codex().tokens, id_token: undefined },
    ]) {
      expect(signInOfText("codex-cloud", JSON.stringify({ tokens }))).toEqual({
        problem: "not_it",
      });
    }
    // Nor is one without what it was granted for: the product says that nobody is signed in.
    for (const scopes of [undefined, [], "user:inference", [1]]) {
      const claudeAiOauth = { ...claude, scopes };
      expect(signInOfText("claude-cloud", JSON.stringify({ claudeAiOauth }))).toEqual({
        problem: "not_it",
      });
    }
  });
});

describe("a sign-in in the home a product wrote to", () => {
  const root = mkdtempSync(join(tmpdir(), "console-homes-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  let made = 0;
  const homeWith = (files: Readonly<Record<string, string>>): string => {
    made += 1;
    const home = join(root, `home-${made}`);
    mkdirSync(home);
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(home, name), text);
    }
    return home;
  };
  const credentials = JSON.stringify({ claudeAiOauth: claude });

  it("is read by the rule of a file a person brings, with what the product keeps beside it", async () => {
    expect(
      await signInAt(homeWith({ "auth.json": JSON.stringify(codex(), null, 2) }), "codex-cloud"),
    ).toEqual({ "auth.json": JSON.stringify(codex()) });
    const beside = { ".credentials.json": credentials, ".claude.json": '{"numStartups":1}' };
    expect(await signInAt(homeWith(beside), "claude-cloud")).toEqual(beside);
    // One beside it that is not whole, or is too large, is left out: the sign-in is there.
    for (const text of ["{", "[]", JSON.stringify({ a: "a".repeat(MAX_SIGN_IN_FILE_BYTES) })]) {
      const home = homeWith({ ...beside, ".claude.json": text });
      expect(await signInAt(home, "claude-cloud")).toEqual({ ".credentials.json": credentials });
    }
  });

  it("is none where the file is not there, is emptied, is another's, is too large, or is no file", async () => {
    for (const text of [
      "",
      "{}",
      "null",
      '{"tokens":',
      credentials,
      JSON.stringify({ OPENAI_API_KEY: "a key" }),
      JSON.stringify({ ...codex(), more: "a".repeat(MAX_SIGN_IN_FILE_BYTES) }),
    ]) {
      expect(
        await signInAt(homeWith({ "auth.json": text }), "codex-cloud"),
        text.slice(0, 40),
      ).toBeUndefined();
    }
    expect(await signInAt(join(root, "nowhere"), "codex-cloud")).toBeUndefined();
    const folder = homeWith({});
    mkdirSync(join(folder, "auth.json"));
    expect(await signInAt(folder, "codex-cloud")).toBeUndefined();
  });

  it.skipIf(process.platform === "win32")(
    "is none behind a link, which is not followed",
    async () => {
      const there = homeWith({ "auth.json": JSON.stringify(codex()) });
      const home = homeWith({});
      symlinkSync(join(there, "auth.json"), join(home, "auth.json"));
      expect(await signInAt(home, "codex-cloud")).toBeUndefined();
    },
  );
});
