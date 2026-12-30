import { createHash } from "node:crypto";
import { REMOVED_WRITER_DAYS } from "@skillcdn/console/api";
import type { OutsiderRemoved } from "../schema.js";

// Who stands removed (ADR-0354): a writer outside the workspace whose words an administrator
// removed is still counted by their id on each agent's machine, and a runner names the three who
// wrote most in a day with every heartbeat. So that the console does not take the id back, each
// runner's row keeps a digest that stands for them, and what a runner says is kept without them
// until the day has turned everywhere. Apart from the removal itself, which the heartbeat's
// queries do not read.

/** How long a removed writer is kept out of the counts a runner says: past the turn of the day they wrote on, by two days' margin. */
export const REMOVED_FOR_MS = REMOVED_WRITER_DAYS * 24 * 60 * 60 * 1000;

/** How many stand removed with one runner's row; the oldest go first. */
export const REMOVED_AT_MOST = 100;

/** What stands for a writer at a wake source where the id itself is not kept. */
export const removedDigest = (source: string, writer: string): string =>
  createHash("sha256").update(`${source}\n${writer}`).digest("hex");

/** The wake sources as a runner said them, without whoever stands removed among who wrote most. */
export function withoutRemoved<
  S extends {
    readonly name: string;
    readonly outside?: { readonly most: readonly { readonly writer: string }[] } | undefined;
  },
>(sources: readonly S[], removed: readonly OutsiderRemoved[] | null, now: Date): S[] {
  const standing = new Set(
    (removed ?? []).filter((one) => Date.parse(one.until) > now.getTime()).map((one) => one.digest),
  );
  if (standing.size === 0) {
    return [...sources];
  }
  return sources.map((source) => {
    if (source.outside === undefined) {
      return source;
    }
    const most = source.outside.most.filter(
      (one) => !standing.has(removedDigest(source.name, one.writer)),
    );
    return most.length === source.outside.most.length
      ? source
      : { ...source, outside: { ...source.outside, most } };
  });
}
