import { describe, expect, it } from "vitest";
import { keptConsoleName, keptConsoles } from "./consoles-kept.js";

describe("an account's sign-in at another console, kept in its secret store (ADR-0394)", () => {
  it("is kept by its host, and by no address that is good on one machine or spells no name", () => {
    expect(keptConsoleName("https://other.example")).toBe("console.other.example");
    expect(keptConsoleName("https://Other.example:8443/")).toBe("console.other.example_8443");
    expect(keptConsoleName("http://localhost:3000")).toBeUndefined();
    expect(keptConsoleName("https://[::1]:3000")).toBeUndefined();
    expect(keptConsoleName(`https://${"a".repeat(60)}.example`)).toBeUndefined();
  });

  it("is told from every other secret by its name and its host together, and is the account's own word", () => {
    const one = {
      name: "console.other.example_8443",
      host: "other.example:8443",
      seeded: false,
      setAt: "2030-12-01T08:00:00.000Z",
    };
    expect(keptConsoles([one])).toEqual([
      { name: one.name, url: "https://other.example:8443", since: one.setAt },
    ]);
    expect(
      keptConsoles([
        // A supervisor's, one that belongs to another host, one that belongs to none, and a word of its own.
        { ...one, seeded: true },
        { ...one, host: "third.example" },
        { ...one, host: null },
        { ...one, name: "gh-token" },
        { ...one, host: "other.example:8443/x" },
      ]),
    ).toEqual([]);
  });
});
