// Test support: what has the shape of a secret and is none, drawn when the test runs so that no
// file holds one, and the same every time. Not compiled.

import { drawn } from "./drawn.js";

export const HEX = "0123456789abcdef";
export const LETTERS_AND_DIGITS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

/** So many characters of an alphabet, by a seed: digits and letters among each other, as a key has them. */
export function charsDrawn(length: number, alphabet: string, seed: number): string {
  const next = drawn(seed);
  return Array.from({ length }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
}

/** An invented credential of each maker's form, by the name the form has (`secret-forms.ts`). */
export const credentialsDrawn = (): ReadonlyMap<string, string> => {
  const some = (length: number, seed: number, alphabet = LETTERS_AND_DIGITS): string =>
    charsDrawn(length, alphabet, seed);
  const application = Buffer.from("600000000000000001").toString("base64url");
  return new Map([
    ["console-token", `${"cns"}_t_${some(43, 101)}`],
    ["github-token", `${"ghp"}_${some(36, 102)}`],
    ["gitlab-token", `${"glpat"}-${some(20, 103)}`],
    ["slack-token", `${"xoxp"}-1762800600000-1762800600001-${some(32, 104, HEX)}`],
    ["discord-token", `${application}.${some(6, 105)}.${some(38, 106)}`],
    ["cloudflare-token", `${"cfut"}_${some(48, 107)}`],
    ["digitalocean-token", `${"dop"}_v1_${some(64, 108, HEX)}`],
    ["claude-key", `${"sk"}-ant-api03-${some(93, 109)}AA`],
    ["openai-key", `${"sk"}-proj-${some(120, 110)}`],
  ]);
};
