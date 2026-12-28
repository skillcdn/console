import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { HostRoom, type Lodger } from "./host-room.js";

// The places a process has for the plugins' hosts of its workspaces (ADR-0372): who is ended for
// whom, and that no workspace takes what another needs.

/** A host of `holder`'s that is idle unless told, and whose end is written down. */
const hostOf = (holder: string, name: string, ended: string[]) => {
  let atWork = false;
  let finish: (() => void) | undefined;
  const lodger: Lodger & { work(on: boolean): void; hold(): void; finish(): void } = {
    holder,
    idle: () => !atWork,
    end: () => {
      ended.push(name);
      return finish === undefined
        ? Promise.resolve()
        : new Promise<void>((resolve) => {
            finish = resolve;
          });
    },
    work: (on) => {
      atWork = on;
    },
    /** From here on its process takes until `finish` to go. */
    hold: () => {
      finish = () => undefined;
    },
    finish: () => finish?.(),
  };
  return lodger;
};

describe("the places of the plugins' hosts", () => {
  it("are as many as named, and never fewer than two, which one workspace has half of, and two at least", () => {
    expect(new HostRoom(8)).toMatchObject({ atMost: 8, share: 4 });
    expect(new HostRoom(5)).toMatchObject({ atMost: 5, share: 2 });
    expect(new HostRoom(1)).toMatchObject({ atMost: 2, share: 2 });
  });

  it("go to the next by ending the one used longest ago, whosever it is, and one at work never", async () => {
    const ended: string[] = [];
    const room = new HostRoom(4);
    const hosts = [
      hostOf("a", "a1", ended),
      hostOf("a", "a2", ended),
      hostOf("b", "b1", ended),
      hostOf("c", "c1", ended),
    ];
    for (const host of hosts) {
      expect(await room.enter(host, 50)).toBe(true);
    }
    // The first is called again, and the second is at work: the third is the one to end.
    const [a1, a2] = hosts;
    if (a1 === undefined || a2 === undefined) {
      throw new Error("the hosts are not there");
    }
    room.used(a1);
    a2.work(true);
    expect(await room.enter(hostOf("d", "d1", ended), 50)).toBe(true);
    expect(ended).toEqual(["b1"]);
    expect(room.taken).toBe(4);
  });

  it("are counted taken until the process that had one is gone", async () => {
    const ended: string[] = [];
    const room = new HostRoom(2);
    const slow = hostOf("a", "slow", ended);
    slow.hold();
    await room.enter(slow);
    await room.enter(hostOf("b", "b1", ended));
    let entered = false;
    const next = room.enter(hostOf("c", "c1", ended), 5_000).then((got) => {
      entered = got;
    });
    await delay(20);
    expect(ended).toEqual(["slow"]);
    expect(entered).toBe(false);
    expect(room.taken).toBe(2);
    slow.finish();
    await next;
    expect(entered).toBe(true);
    // One host was ended for one that waited, and no more.
    expect(ended).toEqual(["slow"]);
    expect(room.taken).toBe(2);
  });

  it("are refused past a workspace's share where its own are all at work, and given to another beside it", async () => {
    const ended: string[] = [];
    const room = new HostRoom(4);
    const own = [hostOf("a", "a1", ended), hostOf("a", "a2", ended)];
    for (const host of own) {
      host.work(true);
      expect(await room.enter(host, 50)).toBe(true);
    }
    // The first in the line waits for its own share; whoever comes after it does not wait behind it.
    const third = room.enter(hostOf("a", "a3", ended), 200);
    expect(await room.enter(hostOf("b", "b1", ended), 50)).toBe(true);
    expect(await room.enter(hostOf("c", "c1", ended), 50)).toBe(true);
    expect(await third).toBe(false);
    expect(ended).toEqual([]);
    // Its own that rests makes room for its next, and nobody else's does.
    own[1]?.work(false);
    expect(await room.enter(hostOf("a", "a4", ended), 50)).toBe(true);
    expect(ended).toEqual(["a2"]);
  });

  it("are given as one rests or goes, to whoever waited first", async () => {
    const ended: string[] = [];
    const room = new HostRoom(2);
    const first = hostOf("a", "a1", ended);
    const second = hostOf("b", "b1", ended);
    for (const host of [first, second]) {
      host.work(true);
      await room.enter(host);
    }
    const order: string[] = [];
    const waits = ["c", "d"].map((holder) => {
      const host = hostOf(holder, `${holder}1`, ended);
      // At work from the moment it is there, as one that was started for a call is.
      host.work(true);
      return room.enter(host, 5_000).then(() => order.push(holder));
    });
    await delay(10);
    expect(order).toEqual([]);
    first.work(false);
    room.rested();
    await delay(10);
    expect(order).toEqual(["c"]);
    // Gone by itself, a crash say: its place is free with nobody ended.
    room.leave(second);
    await Promise.all(waits);
    expect(order).toEqual(["c", "d"]);
    expect(ended).toEqual(["a1"]);
    // Given back twice is given back once.
    room.leave(second);
    expect(room.taken).toBe(2);
  });
});
