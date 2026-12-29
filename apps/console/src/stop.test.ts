import { EventEmitter } from "node:events";
import process from "node:process";
import { describe, expect, it } from "vitest";
import { shutdownSignal, untilStopped } from "./stop.js";

/** How many timers hold the process just now: one that was let go of holds nothing. */
const holding = (): number =>
  process.getActiveResourcesInfo().filter((one) => one === "Timeout").length;

describe("the signal a role is stopped with", () => {
  it("is the first of the two a platform stops a container with", async () => {
    const one = new EventEmitter();
    const first = shutdownSignal(one);
    one.emit("SIGTERM");
    one.emit("SIGINT");
    expect(await first).toBe("SIGTERM");
    const other = new EventEmitter();
    const second = shutdownSignal(other);
    other.emit("SIGINT");
    expect(await second).toBe("SIGINT");
  });

  it("holds the process while a role waits for it, and lets go when it came", async () => {
    // A worker's jobs run by timers that hold nothing, and a database that is away has no
    // connection open: a worker started before its database ended by itself, with nothing said.
    const source = new EventEmitter();
    const before = holding();
    const waited = untilStopped(shutdownSignal(source));
    expect(holding()).toBe(before + 1);
    source.emit("SIGTERM");
    expect(await waited).toBe("SIGTERM");
    expect(holding()).toBe(before);
  });

  it("holds nothing by being listened for, so that a role that could not start ends", () => {
    const before = holding();
    void shutdownSignal(new EventEmitter());
    expect(holding()).toBe(before);
  });
});
