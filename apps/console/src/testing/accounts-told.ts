import type { EventKind, RestEventData } from "@skillcdn/console/api";
import { Client } from "pg";
import { expect } from "vitest";
import { EVENTS_CHANNEL } from "../db/queries/events.js";
import { nudgeOf, wordsOf } from "../http/changes.js";

/** An event as the windows are told of it. */
interface Told {
  readonly id: string;
  readonly kind: EventKind;
  readonly data: RestEventData;
}

/** What every process of a deployment hears while something is done: each nudge, as it is sent, and the events written. Not compiled. */
export async function heardWhile(
  url: string,
  does: () => Promise<unknown>,
): Promise<{ readonly heard: readonly string[]; readonly written: readonly Told[] }> {
  const heard: string[] = [];
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const lastOf = async () =>
      (await client.query<{ last: string }>("select coalesce(max(id), 0) as last from events"))
        .rows[0]?.last;
    const before = await lastOf();
    client.on("notification", ({ payload }) => heard.push(payload ?? ""));
    await client.query(`listen ${EVENTS_CHANNEL}`);
    await does();
    // A word of the test's own, behind whatever was told before it.
    await client.query(`select pg_notify('${EVENTS_CHANNEL}', 'the end')`);
    await expect.poll(() => heard.at(-1)).toBe("the end");
    const { rows: written } = await client.query<Told>(
      "select id, kind, data from events where id > $1 order by id",
      [before],
    );
    return { heard: heard.slice(0, -1), written };
  } finally {
    await client.end();
  }
}

/**
 * The agent accounts whose own pages are told that something of them changed while something is
 * done, by id: once for each event that says so, and once for each word told without one. The
 * words are those the windows are told, read from the two places they come from. Not compiled.
 */
export async function accountsTold(url: string, does: () => Promise<unknown>): Promise<string[]> {
  const { heard, written } = await heardWhile(url, does);
  const words = [
    ...written.flatMap(({ id, kind, data }) =>
      wordsOf({ id: Number(id), kind, projectId: undefined, decisionId: undefined, data }),
    ),
    ...heard.flatMap(nudgeOf),
  ];
  return words.flatMap(({ to }) => (typeof to === "object" && "account" in to ? [to.account] : []));
}
