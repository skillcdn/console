import { networksOf } from "../http/client-address.js";

// Which connections make way for one that begins (ADR-0047). Beginning one is open to anybody,
// so the room is shared by where they come from: whoever begins is let in, and where the room is
// full, what goes is the oldest one nobody approved of the network that holds most. While there is
// room no network is asked how many it holds, for an office of thirty is one. An approved one is no
// part of it, and is never let go. Pure: the rows are read, and taken away, by
// `db/queries/connect.ts`.

/** A connection nobody approved yet, and the address it was begun from, where the console could tell. */
export interface Waiting {
  readonly id: string;
  readonly address: string | undefined;
}

/** How many networks an address is weighed by, one within another, as `networksOf` says them: the last is what one client is handed. */
const NETWORKS_DEEP = 4;

/** A connection with the networks it comes from, the widest first, looked up once. */
interface Placed {
  readonly id: string;
  readonly networks: readonly string[];
}
const placed = ({ id, address }: Waiting): Placed => ({
  id,
  networks: address === undefined ? [] : networksOf(address),
});

/** The network `depth` steps from the widest; those with no address are one network's. */
const networkAt = ({ networks }: Placed, depth: number): string =>
  networks[depth] ?? networks.at(-1) ?? "";

/**
 * The oldest of the network that holds most: of the widest networks the one with the most, in it
 * the narrower one with the most, and so on, so that somebody who begins from many networks of a
 * wide one is counted as one and not as many. Of two with as many, the one whose oldest is older.
 */
function oldestOfTheMost(waiting: readonly Placed[]): Placed | undefined {
  let among = waiting;
  for (let depth = 0; depth < NETWORKS_DEEP; depth += 1) {
    let most: readonly Placed[] = [];
    // In the order of their oldest, since they stand so.
    for (const group of Map.groupBy(among, (one) => networkAt(one, depth)).values()) {
      most = group.length > most.length ? group : most;
    }
    among = most;
  }
  return among[0];
}

/**
 * The ids of those that make way for one that begins from `address`. `waiting` is every one
 * nobody approved yet, the oldest first, and `atMost` how many are held at once.
 */
export function makingWay(
  waiting: readonly Waiting[],
  address: string | undefined,
  atMost: number,
): readonly string[] {
  const begins = placed({ id: "", address });
  const held = waiting.map(placed);
  const goes = new Set<Placed>();
  while (held.length - goes.size >= atMost) {
    // The one that begins is counted with its network, the youngest of all: it never goes itself.
    const oldest = oldestOfTheMost([...held.filter((one) => !goes.has(one)), begins]);
    if (oldest === undefined || oldest === begins) {
      break;
    }
    goes.add(oldest);
  }
  return [...goes].map((one) => one.id);
}
