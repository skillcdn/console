import { createHmac } from "node:crypto";

// The one-time code of an authenticator key (RFC 6238), for a second step an agent account
// answers itself (ADR-0207): the key stays in the account's store and in the relay that types
// the code, and what reaches a page is the code of the moment, good for half a minute.

/** A key as an authenticator holds one: its bytes, and how its codes are made. */
export interface OneTimeKey {
  readonly bytes: Uint8Array;
  readonly digits: number;
  /** How long one code is good for, in seconds. */
  readonly period: number;
  readonly algorithm: "sha1" | "sha256" | "sha512";
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/** The longest key that is read: far above what a service hands out. */
const MAX_KEY_LENGTH = 1024;

/** The bytes a base32 text holds, written as a service shows a key: in groups, in either case, padded or not. */
function base32Of(text: string): Uint8Array | undefined {
  const letters = text.replaceAll(/[\s-]/g, "").replace(/=+$/, "").toUpperCase();
  if (letters.length < 8 || letters.length > MAX_KEY_LENGTH) {
    return undefined;
  }
  const bytes: number[] = [];
  let bits = 0;
  let held = 0;
  for (const letter of letters) {
    const value = BASE32.indexOf(letter);
    if (value < 0) {
      return undefined;
    }
    held = (held << 5) | value;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((held >> bits) & 0xff);
      held &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(bytes);
}

const ALGORITHMS = { SHA1: "sha1", SHA256: "sha256", SHA512: "sha512" } as const;

/**
 * The key a secret's value holds: the base32 text a service shows beside its picture, or the
 * `otpauth://totp/` address the picture carries, with the digits, the period and the algorithm
 * it names. `undefined` for anything else, a counter's key (`hotp`) among it.
 */
export function oneTimeKeyOf(value: string): OneTimeKey | undefined {
  const text = value.trim();
  if (text.length > 4 * MAX_KEY_LENGTH) {
    return undefined;
  }
  if (!/^otpauth:\/\//i.test(text)) {
    const bytes = base32Of(text);
    return bytes === undefined ? undefined : { bytes, digits: 6, period: 30, algorithm: "sha1" };
  }
  let address: URL;
  try {
    address = new URL(text);
  } catch {
    return undefined;
  }
  if (address.host.toLowerCase() !== "totp") {
    return undefined;
  }
  const bytes = base32Of(address.searchParams.get("secret") ?? "");
  const digits = Number(address.searchParams.get("digits") ?? "6");
  const period = Number(address.searchParams.get("period") ?? "30");
  const named = (address.searchParams.get("algorithm") ?? "SHA1").toUpperCase();
  const algorithm = named in ALGORITHMS ? ALGORITHMS[named as keyof typeof ALGORITHMS] : undefined;
  if (
    bytes === undefined ||
    algorithm === undefined ||
    !Number.isInteger(digits) ||
    digits < 6 ||
    digits > 8 ||
    !Number.isInteger(period) ||
    period < 5 ||
    period > 300
  ) {
    return undefined;
  }
  return { bytes, digits, period, algorithm };
}

/** The code a key gives at a moment, and how long it is still good for. */
export function oneTimeCode(
  key: OneTimeKey,
  nowMs: number,
): { readonly code: string; readonly leftMs: number } {
  const periodMs = key.period * 1000;
  const counter = Math.floor(nowMs / periodMs);
  const moving = Buffer.alloc(8);
  moving.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac(key.algorithm, key.bytes).update(moving).digest();
  const offset = (mac.at(-1) ?? 0) & 0x0f;
  const number = mac.readUInt32BE(offset) & 0x7fffffff;
  return {
    code: String(number % 10 ** key.digits).padStart(key.digits, "0"),
    leftMs: periodMs - (nowMs % periodMs),
  };
}
