import { describe, expect, it } from "vitest";
import { MAX_SECRET_HOST_LENGTH } from "./limits.js";
import { restAgentSecretHostInputSchema } from "./schemas.js";
import { isSecretHost, secretHostOf } from "./secret-host.js";

// The host a secret belongs to (ADR-0208), as it is read from what an account types, from what
// a page says of itself and from what a request carries: each of them somebody else's words.

describe("the host a secret belongs to", () => {
  it("is a host as a browser says a page's, in lowercase, with the port an address names", () => {
    for (const [given, host] of [
      ["github.com", "github.com"],
      ["Accounts.Example.COM", "accounts.example.com"],
      ["  localhost:8080  ", "localhost:8080"],
      ["127.0.0.1:11230", "127.0.0.1:11230"],
      ["[::1]:8080", "[::1]:8080"],
      ["[2001:db8::1]", "[2001:db8::1]"],
      ["xn--mnchen-3ya.example", "xn--mnchen-3ya.example"],
      ["intranet", "intranet"],
      // A name with its last dot is another word for a browser, and is kept as it is said.
      ["example.com.", "example.com."],
    ] as const) {
      expect(secretHostOf(given), given).toBe(host);
      expect(isSecretHost(host), host).toBe(true);
    }
  });

  it("is the host of an address where an address is given, as a browser would say it there", () => {
    for (const [given, host] of [
      ["https://github.com/login?return_to=%2F", "github.com"],
      ["HTTPS://GitHub.com:443/", "github.com"],
      ["http://localhost:8080/sign-in#top", "localhost:8080"],
      ["https://user:word@accounts.example.com/", "accounts.example.com"],
      ["https://münchen.example/", "xn--mnchen-3ya.example"],
      ["http://[::1]:3000/", "[::1]:3000"],
    ] as const) {
      expect(secretHostOf(given), given).toBe(host);
    }
    // An address is no host as the console keeps one: only what it was read to.
    expect(isSecretHost("https://github.com")).toBe(false);
    expect(isSecretHost("GitHub.com")).toBe(false);
    expect(isSecretHost(" github.com")).toBe(false);
  });

  it("is nothing for what is no host, whatever it was made to look like", () => {
    const deep = `${"a.".repeat(200)}example`;
    for (const given of [
      "",
      "   ",
      "two words",
      "a/b",
      "github.com/login",
      "github.com?x=1",
      "github.com#x",
      "user@github.com",
      "github.com:",
      "github.com:123456",
      "github.com:80:80",
      ".github.com",
      "github..com",
      "-github.com",
      "github-.com",
      "münchen.example",
      `github.com${String.fromCodePoint(0)}`,
      `github.com${String.fromCodePoint(10)}evil.example`,
      `github.com${String.fromCodePoint(0x202e)}`,
      "https://",
      "file:///etc/hosts",
      "about:blank",
      "javascript://%0aalert(1)",
      "[::1",
      "[not an address]",
      "*",
      "*.example.com",
      "<script>",
      '"github.com"',
      deep,
      "a".repeat(5000),
    ]) {
      expect(secretHostOf(given), JSON.stringify(given.slice(0, 40))).toBeUndefined();
      expect(isSecretHost(given)).toBe(false);
    }
    expect(deep.length).toBeGreaterThan(MAX_SECRET_HOST_LENGTH);
  });

  it("is taken from a request as a host alone or as nothing, and as nothing else", () => {
    const parse = (host: unknown): boolean =>
      restAgentSecretHostInputSchema.safeParse({ host }).success;
    expect(parse("github.com")).toBe(true);
    expect(parse("localhost:8080")).toBe(true);
    expect(parse(null)).toBe(true);
    for (const refused of [
      undefined,
      "",
      "GitHub.com",
      "https://github.com",
      "github.com/login",
      "two words",
      7,
      true,
      ["github.com"],
      { host: "github.com" },
      `${"a".repeat(MAX_SECRET_HOST_LENGTH)}.example`,
    ]) {
      expect(parse(refused), JSON.stringify(refused)?.slice(0, 40)).toBe(false);
    }
    expect(restAgentSecretHostInputSchema.safeParse({}).success).toBe(false);
    expect(restAgentSecretHostInputSchema.safeParse("github.com").success).toBe(false);
  });
});
