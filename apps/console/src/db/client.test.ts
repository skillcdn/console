import { type AddressInfo, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import { sslOf } from "./client.js";
import { holdMakingLock } from "./control/making.js";
import { migrateControlDatabase } from "./control/migrate.js";
import { migrateDatabase } from "./migrate.js";

const PEM = "-----BEGIN CERTIFICATE-----\nMIIBAAAA\n-----END CERTIFICATE-----\n";

describe("sslOf", () => {
  it("checks the chain and the host name against the authority handed in", () => {
    expect(sslOf(PEM)).toEqual({ ca: PEM, rejectUnauthorized: true });
  });

  it("says nothing without one, so that the URL's own parameters decide", () => {
    expect(sslOf(undefined)).toBeUndefined();
  });
});

describe("a connection beside the pools", () => {
  it("is given up where the other side takes it and never says a word, and it is said so", async () => {
    // What stands in front of a database that is gone, or a port of something else.
    const taken: Socket[] = [];
    const mute = createServer((socket) => void taken.push(socket));
    await new Promise<void>((resolve) => mute.listen(0, "127.0.0.1", resolve));
    const at = `postgres://console@127.0.0.1:${(mute.address() as AddressInfo).port}/console`;
    try {
      const asked: Promise<unknown>[] = [
        migrateDatabase(at),
        migrateControlDatabase(at),
        holdMakingLock(at, { waitMs: 0 }),
      ];
      const said = await Promise.race([
        Promise.all(
          asked.map((one) =>
            one.then(
              () => "connected",
              (error: Error) => error.message,
            ),
          ),
        ),
        sleep(60_000, "still waiting", { ref: false }),
      ]);
      expect(said).toEqual(asked.map(() => "the database did not take a connection within 15 s"));
      expect(taken).toHaveLength(3);
    } finally {
      for (const socket of taken) {
        socket.destroy();
      }
      await new Promise((resolve) => mute.close(resolve));
    }
  });
});
