import { describe, expect, it } from "vitest";
import { makingWay, type Waiting } from "./connect-room.js";

// Who makes way for a connection that begins (ADR-0047): a list of those nobody approved, the
// oldest first, and what goes of it. Whoever is alone at their network stays, however many
// networks of a wide one somebody else begins from.

const ROOM = { inAll: 100, ofOneNetwork: 10 };

/** Begins connections one after another, each letting go of what makes way for it. */
function room(limits = ROOM) {
  let waiting: Waiting[] = [];
  let made = 0;
  return {
    /** Begins one from the address, and answers its name. */
    begin: (address: string | undefined): string => {
      const goes = new Set(makingWay(waiting, address, limits));
      made += 1;
      const id = `${made}`;
      waiting = [...waiting.filter((one) => !goes.has(one.id)), { id, address }];
      expect(waiting.length).toBeLessThanOrEqual(limits.inAll);
      return id;
    },
    holds: (id: string) => waiting.some((one) => one.id === id),
    count: () => waiting.length,
  };
}

/** The nth address of its kind, each in a network of 64 bits of its own. */
const ofA48 = (n: number) => `2001:db8:77:${(n % 65_536).toString(16)}::1`;
const ofA32 = (n: number) =>
  `2001:db9:${(n % 65_536).toString(16)}:${((n * 7) % 65_536).toString(16)}::1`;
const ofA24 = (n: number) => `198.51.100.${n % 256}`;
const ofA16 = (n: number) => `198.18.${(n * 13) % 256}.${n % 256}`;

describe("the room for connections nobody approved yet", () => {
  it("is a network's share first: one past it, and its own oldest makes way", () => {
    const { begin, holds, count } = room();
    const elsewhere = begin("203.0.113.8");
    const first = begin("203.0.113.7");
    const second = begin("203.0.113.7");
    for (let n = 2; n < 10; n += 1) {
      begin("203.0.113.7");
    }
    expect(holds(first)).toBe(true);
    begin("203.0.113.7");
    expect([holds(first), holds(second), holds(elsewhere)]).toEqual([false, true, true]);
    expect(count()).toBe(11);
  });

  it("counts the addresses of one network of 64 bits as one, since one client holds them all", () => {
    const { begin, count } = room();
    for (let n = 0; n < 100; n += 1) {
      begin(`2001:db8:77:1::${n.toString(16)}`);
    }
    expect(count()).toBe(10);
  });

  it.each([
    { what: "a network of 48 bits", from: ofA48 },
    { what: "a network of 32 bits", from: ofA32 },
    { what: "256 addresses side by side", from: ofA24 },
    { what: "addresses all over a network of 16 bits", from: ofA16 },
  ])(
    "lets people in, and keeps what they began, beside somebody who begins from $what",
    ({ from }) => {
      const { begin, holds, count } = room();
      for (let n = 0; n < 150; n += 1) {
        begin(from(n));
      }
      expect(count()).toBe(100);
      const people = ["203.0.113.200", "2001:db8:78:1::5", "192.0.2.17", undefined].map(begin);
      for (let n = 150; n < 600; n += 1) {
        begin(from(n));
        expect(people.map(holds), `after ${n}`).toEqual([true, true, true, true]);
      }
      // And whoever comes in the middle of it.
      const late = begin("192.0.2.200");
      for (let n = 600; n < 800; n += 1) {
        begin(from(n));
      }
      expect(holds(late)).toBe(true);
    },
  );

  it("keeps a neighbour's beside somebody who holds a home's network of the same provider", () => {
    const { begin, holds } = room();
    const neighbour = begin("2001:db8:77:ff01::1");
    // The 256 networks of 64 bits of one of 56, in the same one of 48.
    for (let n = 0; n < 400; n += 1) {
      begin(`2001:db8:77:${(n % 256).toString(16)}::1`);
    }
    expect(holds(neighbour)).toBe(true);
  });

  it("where each holds as many as any other, the oldest of all makes way", () => {
    const { begin, holds, count } = room({ inAll: 3, ofOneNetwork: 10 });
    const [one, two] = ["203.0.113.1", "198.51.100.1"].map(begin);
    begin("192.0.2.1");
    begin("10.0.0.1");
    expect([holds(one ?? ""), holds(two ?? ""), count()]).toEqual([false, true, 3]);
  });

  it("counts the one that begins with its network, which gives way before another that holds as many", () => {
    const { begin, holds } = room({ inAll: 4, ofOneNetwork: 10 });
    const theirs = [begin("203.0.113.1"), begin("203.0.113.1")];
    const own = begin("198.51.100.1");
    begin("198.51.100.1");
    begin("198.51.100.1");
    expect(theirs.map(holds)).toEqual([true, true]);
    expect(holds(own)).toBe(false);
  });

  it("counts those whose address nobody could tell as one network's", () => {
    const { begin, count } = room();
    for (let n = 0; n < 50; n += 1) {
      begin(undefined);
    }
    expect(count()).toBe(10);
  });

  it("makes room at once where a build before held more than there is room for", () => {
    const many: Waiting[] = Array.from({ length: 130 }, (_, n) => ({
      id: `${n}`,
      address: ofA48(n),
    }));
    expect(makingWay(many, "203.0.113.200", ROOM)).toEqual(
      Array.from({ length: 31 }, (_, n) => `${n}`),
    );
  });
});
