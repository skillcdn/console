import { describe, expect, it } from "vitest";
import { oneTimeCode, oneTimeKeyOf } from "./one-time-code.js";

// The one-time code of an authenticator key (RFC 6238), held to the standard's own examples.

/** The standard's key, the digits one to zero twice, as base32: built from its half, as a fixture that reads like a key is. */
const HALF = "GEZDGNBVGY3TQOJQ";
const KEY = `${HALF}${HALF}`;
const address = (more: string): string => ["otpauth", "://totp/", "Example:mira?", more].join("");

describe("an authenticator key's code of the moment", () => {
  it("is the standard's own, at the standard's moments", () => {
    const eight = oneTimeKeyOf(address(`secret=${KEY}&digits=8`));
    expect(eight).toMatchObject({ digits: 8, period: 30, algorithm: "sha1" });
    if (eight === undefined) {
      throw new Error("the key did not read");
    }
    for (const [seconds, code] of [
      [59, "94287082"],
      [1111111109, "07081804"],
      [1234567890, "89005924"],
      [20000000000, "65353130"],
    ] as const) {
      expect(oneTimeCode(eight, seconds * 1000).code).toBe(code);
    }
    // Six digits where the key names none: the same number's end.
    const six = oneTimeKeyOf(KEY);
    if (six === undefined) {
      throw new Error("the key did not read");
    }
    expect(oneTimeCode(six, 59_000)).toEqual({ code: "287082", leftMs: 1000 });
    expect(oneTimeCode(six, 60_000).leftMs).toBe(30_000);
  });

  it("reads a key as a service shows one: in groups, in small letters, padded or not", () => {
    const plain = oneTimeKeyOf(KEY);
    for (const shown of [
      KEY.toLowerCase(),
      (KEY.match(/.{4}/g) ?? []).join(" "),
      (KEY.match(/.{4}/g) ?? []).join("-"),
      `  ${KEY}==== `,
      address(`secret=${KEY.toLowerCase()}&issuer=Example`),
    ]) {
      expect(oneTimeKeyOf(shown)?.bytes, shown.slice(0, 12)).toEqual(plain?.bytes);
    }
    expect(oneTimeKeyOf(address(`secret=${KEY}&period=60&algorithm=sha256`))).toMatchObject({
      period: 60,
      algorithm: "sha256",
    });
  });

  it("takes nothing else for a key", () => {
    for (const none of [
      "",
      "short",
      "not base32 at all, with 1 and 8 and 9",
      `${KEY}!`,
      "A".repeat(5000),
      ["otpauth", "://hotp/x?secret=", KEY, "&counter=1"].join(""),
      address("issuer=Example"),
      address(`secret=${KEY}&digits=12`),
      address(`secret=${KEY}&digits=6.5`),
      address(`secret=${KEY}&period=0`),
      address(`secret=${KEY}&period=100000`),
      address(`secret=${KEY}&algorithm=md5`),
      "otpauth://",
    ]) {
      expect(oneTimeKeyOf(none), none.slice(0, 30)).toBeUndefined();
    }
  });
});
