import { readdirSync, readFileSync } from "node:fs";
import { type AddressInfo, createServer, type Socket } from "node:net";
import { join, relative, sep } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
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

describe("how long a pool waits for a connection", () => {
  it("is what an operator's word waits, but for the pools the api, the worker and the runner serve with", () => {
    const sources = fileURLToPath(new URL("..", import.meta.url));
    const shorter = readdirSync(sources, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && /(?<!\.test)\.ts$/.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name))
      .filter((path) => /\bconnectTimeoutMs: (?!CONNECT_MS\b)/.test(readFileSync(path, "utf8")))
      .map((path) => relative(sources, path).split(sep).join("/"))
      .filter((file) => !file.startsWith("testing/") && file !== "db/testing.ts");
    // One that is new here answers requests or runs jobs: an operator's word names no time.
    expect(shorter.sort()).toEqual([
      "roles/api.ts",
      "roles/runner.ts",
      "roles/worker.ts",
      "tenancy/figures.ts",
      "tenancy/runner.ts",
      "tenancy/serve.ts",
      "tenancy/unserved.ts",
      "tenancy/worker.ts",
    ]);
    // Each pool these make is one of those.
    for (const file of shorter) {
      const source = readFileSync(join(sources, file), "utf8");
      const made = source.match(/\bcreate(?:Control)?Database\(\{/g) ?? [];
      expect(source.match(/\bconnectTimeoutMs: SERVING_CONNECT_MS\b/g), file).toHaveLength(
        made.length,
      );
    }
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
