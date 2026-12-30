import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { ownRunnerModules } from "@skillcdn/console/runner";
import { pino } from "pino";
import { afterAll, describe, expect, it } from "vitest";
import { createProducts, PRODUCTS, type ProductPin, type ProductsOptions } from "./products.js";

// The products' commands at the console (ADR-0388): the version the drivers were tried with, by
// the digest written here, and nothing that is anything else. The package here is a small one
// made by the test, and its registry a function: nothing is fetched from anywhere.

const root = mkdtempSync(join(tmpdir(), "console-products-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** What the system needs of a machine to find `tar` and to start it. */
const env = Object.fromEntries(
  ["PATH", "Path", "SystemRoot"].flatMap((name) => {
    const value = process.env[name];
    return value === undefined ? [] : [[name, value]];
  }),
);

/** A package as a registry keeps one: a folder `package` in a compressed archive. */
function packed(name: string, command: string): { bytes: Buffer; pin: ProductPin } {
  const folder = join(root, `make-${name}`);
  mkdirSync(join(folder, "package", "bin"), { recursive: true });
  writeFileSync(join(folder, "package", "bin", "run"), command);
  writeFileSync(
    join(folder, "package", "package.json"),
    JSON.stringify({ name, scripts: { postinstall: "exit 1" } }),
  );
  execFileSync("tar", ["-czf", "package.tgz", "package"], { cwd: folder });
  const bytes = readFileSync(join(folder, "package.tgz"));
  return {
    bytes,
    pin: {
      name,
      version: "1.2.3",
      builds: {
        "linux-x64": {
          file: `@invented/${name}/-/${name}-1.2.3.tgz`,
          sha512: createHash("sha512").update(bytes).digest("base64"),
          command: "bin/run",
          sha256: createHash("sha256").update(command).digest("hex"),
        },
      },
    },
  };
}
const good = packed("invented-codex", "the command as it was published");
const claude = packed("invented-claude", "another command");

let made = 0;
const folderOf = (): string => {
  made += 1;
  const folder = join(root, `volume-${made}`);
  mkdirSync(folder);
  return folder;
};

/** Products over a folder, with what the registry was asked and what it answers. */
function productsAt(dir: string | undefined, over: Partial<ProductsOptions> = {}) {
  const asked: string[] = [];
  let now = Date.parse("2026-12-29T09:00:00Z");
  const products = createProducts({
    dir,
    registry: "https://registry.test",
    logger: pino({ level: "silent" }),
    clock: { now: () => new Date(now) },
    system: "linux-x64",
    env,
    pins: { "codex-cloud": good.pin, "claude-cloud": claude.pin },
    fetch: (async (address: string) => {
      asked.push(address);
      return new Response(new Uint8Array(good.bytes));
    }) as unknown as typeof fetch,
    ...over,
  });
  return {
    products,
    asked,
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe("a product's command", () => {
  it("is fetched once into the volume, held to what was published, and found there after", async () => {
    const dir = folderOf();
    const at = productsAt(dir);
    const [one, two] = await Promise.all([
      at.products.find("codex-cloud"),
      at.products.find("codex-cloud"),
    ]);
    const command = join(dir, "products", "invented-codex-1.2.3", "bin", "run");
    expect(one).toEqual({ ok: true, command, version: "1.2.3" });
    expect(two).toEqual(one);
    expect(at.asked).toEqual([
      "https://registry.test/@invented/invented-codex/-/invented-codex-1.2.3.tgz",
    ]);
    // Nothing beside it is left, and nothing of the package ran.
    expect(readdirSync(join(dir, "products"))).toEqual(["invented-codex-1.2.3"]);
    // The process after this one fetches nothing.
    const next = productsAt(dir);
    expect(await next.products.find("codex-cloud")).toEqual(one);
    expect(next.asked).toEqual([]);
  });

  it("is refused where what was fetched is another file, and nothing of it is kept", async () => {
    const dir = folderOf();
    const at = productsAt(dir, {
      fetch: (async () => new Response(new Uint8Array(claude.bytes))) as unknown as typeof fetch,
    });
    expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "changed" });
    expect(readdirSync(join(dir, "products"))).toEqual([]);
  });

  it("is refused where the command on the volume was changed since", async () => {
    const dir = folderOf();
    await productsAt(dir).products.find("codex-cloud");
    const command = join(dir, "products", "invented-codex-1.2.3", "bin", "run");
    writeFileSync(command, "another command in its place");
    const at = productsAt(dir);
    expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "changed" });
    expect(at.asked).toEqual([]);
    // Removed by whoever operates the console, it is fetched again, after the minute.
    rmSync(join(dir, "products", "invented-codex-1.2.3"), { recursive: true });
    expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "changed" });
    at.later(60_000);
    expect(await at.products.find("codex-cloud")).toMatchObject({ ok: true });
  });

  it("is looked at again where it is gone or changed while the process runs, and fetched or refused", async () => {
    const dir = folderOf();
    const at = productsAt(dir);
    const first = await at.products.find("codex-cloud");
    expect(await at.products.still("codex-cloud")).toBe(true);
    expect(await at.products.still("claude-cloud")).toBe(false);
    // Nothing is read or asked anew for as long as it is as it was.
    expect(await at.products.find("codex-cloud")).toEqual(first);
    expect(at.asked).toHaveLength(1);
    rmSync(join(dir, "products"), { recursive: true });
    expect(await at.products.still("codex-cloud")).toBe(false);
    const again = await Promise.all([
      at.products.find("codex-cloud"),
      at.products.find("codex-cloud"),
    ]);
    expect(again).toEqual([first, first]);
    expect(at.asked).toHaveLength(2);
    expect(await at.products.still("codex-cloud")).toBe(true);
    const command = join(dir, "products", "invented-codex-1.2.3", "bin", "run");
    expect(existsSync(command)).toBe(true);
    // As long as the one it stands for, so that its time alone tells it.
    writeFileSync(command, "x".repeat(statSync(command).size));
    expect(await at.products.still("codex-cloud")).toBe(false);
    expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "changed" });
    expect(await at.products.still("codex-cloud")).toBe(false);
    expect(at.asked).toHaveLength(2);
  });

  it("is refused where the archive holds another command than its digest says", async () => {
    const dir = folderOf();
    const pin = structuredClone(good.pin) as { builds: Record<string, { sha256: string }> };
    (pin.builds["linux-x64"] as { sha256: string }).sha256 = "0".repeat(64);
    const at = productsAt(dir, {
      pins: { "codex-cloud": pin as unknown as ProductPin, "claude-cloud": claude.pin },
    });
    expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "changed" });
    expect(existsSync(join(dir, "products", "invented-codex-1.2.3"))).toBe(false);
  });

  it("says what is missing: a volume, the network, a system it ships for", async () => {
    expect(await productsAt(undefined).products.find("codex-cloud")).toEqual({
      ok: false,
      why: "volume",
    });
    // A file where the folder should be: nothing can be written there.
    const file = join(root, "a-file");
    writeFileSync(file, "");
    expect(await productsAt(file).products.find("codex-cloud")).toEqual({
      ok: false,
      why: "volume",
    });
    expect(
      await productsAt(folderOf(), { system: "plan9-mips" }).products.find("codex-cloud"),
    ).toEqual({ ok: false, why: "platform" });
    for (const answer of [
      async () => new Response("gone", { status: 404 }),
      async () => {
        throw new TypeError("fetch failed");
      },
    ]) {
      const dir = folderOf();
      const at = productsAt(dir, { fetch: answer as unknown as typeof fetch });
      expect(await at.products.find("codex-cloud")).toEqual({ ok: false, why: "network" });
      expect(readdirSync(join(dir, "products"))).toEqual([]);
    }
  });

  it("takes away a version before and what a cut fetch left, and nothing it still runs", async () => {
    const dir = folderOf();
    for (const name of ["invented-codex-1.2.2", ".fetching-abc", "invented-claude-1.2.3"]) {
      mkdirSync(join(dir, "products", name), { recursive: true });
    }
    await productsAt(dir).products.find("codex-cloud");
    expect(readdirSync(join(dir, "products")).sort()).toEqual([
      "invented-claude-1.2.3",
      "invented-codex-1.2.3",
    ]);
  });
});

describe("the products written here", () => {
  it("are the versions the drivers were tried with, for both processors, by whole digests", () => {
    const { drivers } = ownRunnerModules({ user: "runner" });
    for (const [name, pin] of Object.entries(PRODUCTS)) {
      const driver = drivers.get(name)?.({
        spawn: () => {
          throw new Error("nothing is started here");
        },
        cwd: "/",
      });
      expect(driver?.product.tried, name).toContain(pin.version);
      expect(Object.keys(pin.builds).sort()).toEqual(["linux-arm64", "linux-x64"]);
      for (const build of Object.values(pin.builds)) {
        expect(build.file).toContain(pin.version);
        expect(Buffer.from(build.sha512, "base64")).toHaveLength(64);
        expect(build.sha256).toMatch(/^[0-9a-f]{64}$/);
      }
    }
  });
});
