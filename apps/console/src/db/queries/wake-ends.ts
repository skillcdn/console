import type { WakeEnd } from "@skillcdn/console/api";
import type { Database } from "../client.js";
import { findRunner } from "./agent-runners.js";
import type { OwnWakeRecord } from "./agent-wakes.js";
import { howTurnWent } from "./transcript-turns.js";

// How it went with the last time a wake that comes again was raised (ADR-0397): what the console
// knows by itself, from what the account's runner said it delivered and from the transcript.
// Whether a turn that completed did the work is not known, and nothing here says it.

/** The last time a wake that comes again was raised, and how it went as far as the console knows. */
export interface WakeLast {
  readonly signal: number;
  readonly at: Date;
  readonly how: WakeEnd | undefined;
}

/** How the last time went of each of an account's wakes, in their order: none of one that was not raised yet. */
export async function lastOf(
  database: Database,
  personId: string,
  wakes: readonly OwnWakeRecord[],
): Promise<(WakeLast | undefined)[]> {
  const waits = wakes.some((wake) => wake.raised !== undefined && wake.raised.taken === undefined);
  const delivered = waits ? ((await findRunner(database, personId))?.delivered ?? 0) : 0;
  return Promise.all(
    wakes.map(async ({ raised }) =>
      raised === undefined
        ? undefined
        : {
            signal: raised.signal,
            at: raised.at,
            how:
              raised.taken === undefined
                ? raised.signal > delivered
                  ? ("waiting" as const)
                  : undefined
                : await howTurnWent(database, personId, {
                    signal: raised.signal,
                    ...raised.taken,
                  }),
          },
    ),
  );
}
