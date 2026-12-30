import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { access, chmod, constants, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { HostedDriver, HostedWait } from "@skillcdn/console/api";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { markOf } from "./file-mark.js";

// The commands of the products an account at the console works with (ADR-0388). The image ships
// neither: each is its maker's, under its maker's terms, and several times the image's size. The
// role fetches the one an account needs into a folder of its own volume: the version its driver
// was tried with and no other, by the digest of what was published under it, which is written
// here and not asked of whoever answers. Nothing of a package runs as it is put there: it is
// unpacked, its command's own digest is held to the one written here, and only then does the
// folder have its name. A command that is not what was fetched is not run: its digest is read
// once for the process, and before every call of it after that its size and when it was written
// are held to what they were then.

/** What a product's command is for one system: the package's file, its digest, and the command in it with its own. */
export interface ProductBuild {
  /** The path under a registry of packages. */
  readonly file: string;
  /** SHA-512 of the file, in base64, as the registry itself says it. */
  readonly sha512: string;
  /** The command's path in the package. */
  readonly command: string;
  /** SHA-256 of the command, in hexadecimal. */
  readonly sha256: string;
}

export interface ProductPin {
  readonly name: string;
  readonly version: string;
  /** By the system and the processor, as the runtime names them. */
  readonly builds: Readonly<Record<string, ProductBuild>>;
}

/** The products' commands by the driver that runs each, held to the version the driver says it was tried with. */
export const PRODUCTS: Readonly<Record<HostedDriver, ProductPin>> = {
  "codex-cloud": {
    name: "codex",
    version: "0.180.0-alpha.5.1",
    builds: {
      "linux-x64": {
        file: "@openai/codex/-/codex-0.180.0-alpha.5.1-linux-x64.tgz",
        sha512:
          "RGTXHim36ObcUaJ/f/DQdER2dOrQN33z5sD7cDX8iLYWxozLGdDLfrjwNteX/YlUcWP6MVGyaMCiw5dr+fogIQ==",
        command: "vendor/x86_64-unknown-linux-musl/bin/codex",
        sha256: "80b151d2cfd5870be61ffc168c2b001fa34cd10ed6421e3416f9bb70e82e2ceb",
      },
      "linux-arm64": {
        file: "@openai/codex/-/codex-0.180.0-alpha.5.1-linux-arm64.tgz",
        sha512:
          "1/CiLC0Ri4OhoKEXrESEzZv8x2nGDNvlBAqHdqqV0TD4kvoYZ6BTelP4voRpiuvuKqpsj6H+YLxZ21waKDd9Zw==",
        command: "vendor/aarch64-unknown-linux-musl/bin/codex",
        sha256: "2cfd2b33d90a85f06ed96bb2de8cb4f8132adca8fb120c0b13c26cef367eaeae",
      },
    },
  },
  "claude-cloud": {
    name: "claude",
    version: "2.1.358",
    builds: {
      "linux-x64": {
        file: "@anthropic-ai/claude-code-linux-x64/-/claude-code-linux-x64-2.1.358.tgz",
        sha512:
          "hJzq7K+oWwLZAe6VlpCAvk2WE3ZQKybzSveBE3a+9VD5ICQHkoc+J5wu1aiabJuTafMImHES9i9CQYI6LfF1KA==",
        command: "claude",
        sha256: "b4867406bbf4053e627d466a46dde08b509962e4f0cd240deefc08ed440617d5",
      },
      "linux-arm64": {
        file: "@anthropic-ai/claude-code-linux-arm64/-/claude-code-linux-arm64-2.1.358.tgz",
        sha512:
          "Ygp6cwBQruDgABJMGuNqU9vzBke06TY2XnS6TWr+7LgQfiKSBwqrrTFmKCICdVQRZIw1+Z8OToxAMqvUq+caEg==",
        command: "claude",
        sha256: "8e28298e689f84b8fbe66f09ecf9acade601a50383a2bf4631bb33dd1c21c401",
      },
    },
  },
};

/** The most a package's file is, several times what the ones above are: past it, what answers is no such file. */
const MAX_FILE_BYTES = 1024 * 1024 * 1024;
/** How long fetching one is given. */
const FETCH_MS = 15 * 60_000;
const UNPACK_MS = 5 * 60_000;
/** Where a system keeps its programs: all that `tar` is told. */
const PROGRAMS = { PATH: "/usr/local/bin:/usr/bin:/bin" };
/** How long what could not be had is believed to be so. */
const FAILED_FOR_MS = 60_000;

/** A product's command, or why there is none, in the word its account's page says. */
export type ProductFound =
  | { readonly ok: true; readonly command: string; readonly version: string }
  | {
      readonly ok: false;
      readonly why: Extract<HostedWait, "volume" | "network" | "platform" | "changed">;
    };

export interface Products {
  /** The command a driver runs, fetched where it is not there yet; one fetch however many ask. */
  find(driver: HostedDriver): Promise<ProductFound>;
  /**
   * Whether the command that was found is there as it was then, by its size and when it was
   * written: asked before each call. Where it is not, `find` looks at it whole again.
   */
  still(driver: HostedDriver): Promise<boolean>;
  /** Stops what is under way. */
  close(): void;
}

/**
 * A product's command, waited for no longer than until `signal`: a fetch takes minutes, and goes
 * on for whoever else needs it. Nothing once the signal came, whatever was found by then.
 */
export async function findUntil(
  products: Pick<Products, "find">,
  driver: HostedDriver,
  signal: AbortSignal,
): Promise<ProductFound | undefined> {
  if (signal.aborted) {
    return undefined;
  }
  const waiting = new AbortController();
  const ended = new Promise<undefined>((resolve) => {
    signal.addEventListener("abort", () => resolve(undefined), {
      once: true,
      signal: waiting.signal,
    });
  });
  try {
    const found = await Promise.race([products.find(driver), ended]);
    return signal.aborted ? undefined : found;
  } finally {
    waiting.abort();
  }
}

export interface ProductsOptions {
  /** The folder of the role's volume, or nothing where it was given none. */
  readonly dir: string | undefined;
  /** The registry of packages the files are fetched from. */
  readonly registry: string;
  readonly logger: Logger;
  readonly clock: Clock;
  readonly fetch?: typeof fetch | undefined;
  /** The system and the processor, as the runtime names them; this process's own where left out. */
  readonly system?: string | undefined;
  /** The environment `tar` is run with; where the system keeps its programs and nothing else, where left out. */
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly pins?: Readonly<Record<HostedDriver, ProductPin>> | undefined;
  readonly failedForMs?: number | undefined;
}

/** A command looked at whole and found good, with what tells the file from another. */
interface Held {
  readonly here: Extract<ProductFound, { readonly ok: true }>;
  readonly mark: string | undefined;
}

class Unfound extends Error {
  readonly why: Extract<ProductFound, { ok: false }>["why"];
  constructor(why: Unfound["why"], message: string, cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause });
    this.why = why;
  }
}

/** The digest of a file, read a piece at a time. */
async function digestOf(path: string): Promise<string> {
  const hash = createHash("sha256");
  await pipeline(createReadStream(path), hash);
  return hash.digest("hex");
}

/** Unpacks `package.tgz` of a folder into `package` beside it, by the system's own `tar`, with none of this process's environment. */
const unpack = (
  folder: string,
  env: Readonly<Record<string, string>>,
  signal: AbortSignal,
): Promise<void> =>
  new Promise((resolve, reject) => {
    execFile(
      "tar",
      // Names under the folder it runs in: an address with a drive's letter is a host's to some.
      ["-xzf", "package.tgz", "-C", "package", "--strip-components=1"],
      {
        cwd: folder,
        env: { ...env },
        timeout: UNPACK_MS,
        windowsHide: true,
        signal,
      },
      (error) => (error === null ? resolve() : reject(error)),
    );
  });

export function createProducts(options: ProductsOptions): Products {
  const { logger, clock } = options;
  const pins = options.pins ?? PRODUCTS;
  const send = options.fetch ?? fetch;
  const system = options.system ?? `${process.platform}-${process.arch}`;
  const failedForMs = options.failedForMs ?? FAILED_FOR_MS;
  const stopping = new AbortController();
  /** The commands found good by this process, each with what told it from another as it was looked at whole. */
  const found = new Map<HostedDriver, Held>();
  const failed = new Map<HostedDriver, { readonly found: ProductFound; readonly at: number }>();
  const under = new Map<HostedDriver, Promise<ProductFound>>();

  /** Takes away what a version before kept there, and what a fetch that was cut left: once, before anything is fetched. */
  let tidied: Promise<void> | undefined;
  const tidy = async (products: string): Promise<void> => {
    const kept = new Set(Object.values(pins).map((pin) => `${pin.name}-${pin.version}`));
    for (const name of await readdir(products).catch(() => [])) {
      if (!kept.has(name)) {
        await rm(join(products, name), { recursive: true, force: true }).catch(() => undefined);
      }
    }
  };

  const fetched = async (pin: ProductPin, build: ProductBuild, to: string): Promise<void> => {
    const signal = AbortSignal.any([stopping.signal, AbortSignal.timeout(FETCH_MS)]);
    const hash = createHash("sha512");
    let bytes = 0;
    try {
      const response = await send(`${options.registry}/${build.file}`, {
        signal,
        headers: { accept: "application/octet-stream" },
      });
      if (!response.ok || response.body === null) {
        await response.body?.cancel();
        throw new Error(`the registry answered ${response.status}`);
      }
      await pipeline(
        Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
        new Transform({
          transform(chunk: Buffer, _encoding, done) {
            bytes += chunk.byteLength;
            hash.update(chunk);
            done(
              bytes > MAX_FILE_BYTES ? new Error("the file is larger than any of these") : null,
              chunk,
            );
          },
        }),
        createWriteStream(to, { mode: 0o600 }),
        { signal },
      );
    } catch (error) {
      throw new Unfound("network", `${pin.name} ${pin.version} could not be fetched`, error);
    }
    if (hash.digest("base64") !== build.sha512) {
      throw new Unfound(
        "changed",
        `what was fetched for ${pin.name} ${pin.version} is not what was published`,
      );
    }
  };

  const look = async (driver: HostedDriver): Promise<Held> => {
    const pin = pins[driver];
    const build = pin.builds[system];
    if (build === undefined) {
      throw new Unfound("platform", `${pin.name} ships no command for ${system}`);
    }
    if (options.dir === undefined) {
      throw new Unfound("volume", "RUNNER_DATA_DIR names no folder to keep a product's command in");
    }
    const products = join(options.dir, "products");
    const folder = join(products, `${pin.name}-${pin.version}`);
    const command = join(folder, ...build.command.split("/"));
    try {
      await mkdir(products, { recursive: true, mode: 0o700 });
      await access(products, constants.W_OK);
    } catch (error) {
      throw new Unfound("volume", "the folder of RUNNER_DATA_DIR cannot be written to", error);
    }
    tidied ??= tidy(products);
    await tidied;
    const held = async (path: string): Promise<boolean> => {
      if ((await digestOf(path)) !== build.sha256) {
        throw new Unfound(
          "changed",
          `the command of ${pin.name} ${pin.version} is not the one published: it is not run. Remove its folder under products/ to have it fetched again`,
        );
      }
      return true;
    };
    if (
      !(await access(command).then(
        () => true,
        () => false,
      ))
    ) {
      logger.info({ product: pin.name, version: pin.version }, "fetching a product's command");
      const beside = await mkdtemp(join(products, ".fetching-")).catch((error: unknown) => {
        throw new Unfound("volume", "the folder of RUNNER_DATA_DIR cannot be written to", error);
      });
      try {
        await fetched(pin, build, join(beside, "package.tgz"));
        await mkdir(join(beside, "package"));
        await unpack(beside, options.env ?? PROGRAMS, stopping.signal).catch((error: unknown) => {
          throw new Unfound("volume", `${pin.name} could not be unpacked`, error);
        });
        const unpacked = join(beside, "package", ...build.command.split("/"));
        await held(unpacked);
        await chmod(unpacked, 0o755);
        // What was there under this name held no command: a folder somebody made by hand.
        await rm(folder, { recursive: true, force: true });
        await rename(join(beside, "package"), folder);
      } finally {
        await rm(beside, { recursive: true, force: true }).catch(() => undefined);
      }
      logger.info({ product: pin.name, version: pin.version }, "a product's command is there");
      return { here: { ok: true, command, version: pin.version }, mark: await markOf(command) };
    }
    // Before it is read: one that is written while it is read is another by its mark.
    const mark = await markOf(command);
    await held(command);
    return { here: { ok: true, command, version: pin.version }, mark };
  };

  const still = async (driver: HostedDriver): Promise<boolean> => {
    const known = found.get(driver);
    return known?.mark !== undefined && (await markOf(known.here.command)) === known.mark;
  };

  return {
    still,
    async find(driver) {
      const known = found.get(driver);
      if (known !== undefined) {
        if (await still(driver)) {
          return known.here;
        }
        if (found.get(driver) === known) {
          found.delete(driver);
          logger.warn({ driver }, "a product's command is not there as it was found");
        }
      }
      const last = failed.get(driver);
      if (last !== undefined && clock.now().getTime() - last.at < failedForMs) {
        return last.found;
      }
      const already = under.get(driver);
      if (already !== undefined) {
        return already;
      }
      const looking = look(driver)
        .then((one): ProductFound => {
          found.set(driver, one);
          failed.delete(driver);
          return one.here;
        })
        .catch((error: unknown): ProductFound => {
          const why = error instanceof Unfound ? error.why : "volume";
          logger.warn({ err: error, driver, why }, "a product's command is not there");
          const missing: ProductFound = { ok: false, why };
          failed.set(driver, { found: missing, at: clock.now().getTime() });
          return missing;
        })
        .finally(() => under.delete(driver));
      under.set(driver, looking);
      return looking;
    },
    close() {
      stopping.abort();
    },
  };
}
