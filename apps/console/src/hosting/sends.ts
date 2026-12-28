import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { HostedDriver } from "@skillcdn/console/api";
import type { Child, Scratch, Spawn } from "@skillcdn/console/runner";
import type { Logger } from "../logger.js";
import type { Places } from "./places.js";

// The calls of the products' commands at the console (ADR-0380), each on its own: a folder that
// is made for it, for the console's own user alone, and removed after it; a home in that folder
// that holds the account's own sign-in and nothing else; and an environment built from nothing,
// which names that home. No call is handed a path of another's, and the folder the calls' folders
// stand in cannot be listed. What a call that hands over no message needs of the product, its
// version and what it offers, is asked once for the process, in a home with nobody signed in.

/** Whose a call is: the account, its workspace, and what its product is run by. */
export interface SendAccount {
  readonly personId: string;
  readonly workspace: string;
  readonly driver: HostedDriver;
}

/** A sign-in opened for one call: the files of the product's home, and which writing of it they are. */
export interface OpenedSignIn {
  readonly version: number;
  readonly files: Readonly<Record<string, string>>;
}

/** Where the sign-ins of one workspace's accounts are kept. */
export interface SignInKeeper {
  /**
   * The account's sign-in, for one call of this process; nothing where none is linked, where it
   * is out, or where the account is another process's by now.
   */
  open(account: SendAccount): Promise<OpenedSignIn | undefined>;
  /**
   * Keeps what the product wrote anew over the writing it was handed; answers which writing that
   * is from now on, or nothing where another stands since, which is then left as it is.
   */
  renewed(account: SendAccount, from: OpenedSignIn): Promise<number | undefined>;
}

/** The home each product reads, by the variable that names it, and the files its sign-in is. */
export const HOMES: Readonly<
  Record<
    HostedDriver,
    {
      readonly variable: string;
      readonly folder: string;
      /** The files of a sign-in: the first is the one without which there is none. */
      readonly files: readonly string[];
      /** What else the home begins with: the product's own settings, and never a secret. */
      readonly begins: Readonly<Record<string, string>>;
    }
  >
> = {
  "codex-cloud": {
    variable: "CODEX_HOME",
    folder: ".codex",
    files: ["auth.json"],
    // In a file of its home and in no keyring of the machine, whatever the product finds there.
    begins: { "config.toml": 'cli_auth_credentials_store = "file"\n' },
  },
  "claude-cloud": {
    variable: "CLAUDE_CONFIG_DIR",
    folder: ".claude",
    files: [".credentials.json", ".claude.json"],
    begins: {},
  },
};

/** The most a file of a sign-in holds. */
export const MAX_SIGN_IN_FILE_BYTES = 64 * 1024;
/** How often the home of a call under way is looked at for a sign-in the product wrote anew. */
const LOOK_EVERY_MS = 15_000;
/** Where a system keeps its programs: all a product is told of the machine. */
const PROGRAMS = "/usr/local/bin:/usr/bin:/bin";
const WHOSE = "whose.json";

/** The names of what a call's environment holds, whichever product it is: nothing else reaches one. */
export const CALL_ENVIRONMENT = [
  "PATH",
  "HOME",
  "TMPDIR",
  "LANG",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "DISABLE_AUTOUPDATER",
  "SSL_CERT_FILE",
] as const;

const callEnvironment = (
  driver: HostedDriver,
  folder: string,
  certificates: string | undefined,
): Record<string, string> => ({
  PATH: PROGRAMS,
  HOME: join(folder, "home"),
  TMPDIR: join(folder, "tmp"),
  LANG: "C.UTF-8",
  [HOMES[driver].variable]: join(folder, "home", HOMES[driver].folder),
  ...(driver === "claude-cloud" ? { DISABLE_AUTOUPDATER: "1" } : {}),
  ...(certificates === undefined ? {} : { SSL_CERT_FILE: certificates }),
});

/** What a call is, by the words the driver starts the command with. */
const callOf = (driver: HostedDriver, args: readonly string[]): "asks" | "short" | "long" => {
  if (driver === "codex-cloud") {
    // A turn at the product's cloud is one call, as long as the turn.
    return args[0] === "exec" ? "long" : "asks";
  }
  return args[0] === "-p" || args[0] === "auth" ? "short" : "asks";
};

export interface SendsOptions {
  /** The folder the calls' folders are made in. */
  readonly dir: string;
  readonly places: Places;
  readonly spawn: Spawn;
  readonly logger: Logger;
  /**
   * The file of the authorities a product trusts, for a system that keeps none of its own, as
   * the image does not; the product's own way where left out.
   */
  readonly certificates?: string | undefined;
  /** What the environment of a call begins with where the system starts nothing without it; nothing where left out. */
  readonly env?: Readonly<Record<string, string>> | undefined;
  readonly lookEveryMs?: number | undefined;
}

export interface Sends {
  /** What starts the product's command for one account, in the place of a machine's own. */
  spawnFor(account: SendAccount, keeper: SignInKeeper): Spawn;
  /** Folders for what a message carries, a picture say, each its call's own. */
  scratch(): Promise<Scratch>;
  /** Whether a call that hands something over is under way for the account, or waits for its place. */
  busy(personId: string): boolean;
  /** Takes stock of what calls that were cut left behind: before the first call. */
  begin(): Promise<void>;
  /**
   * Of the calls a process before this one was cut in, those of one workspace: a sign-in the
   * product wrote anew meanwhile is kept, and the folder goes.
   */
  recover(workspace: string, keeper: SignInKeeper): Promise<void>;
  /** Removes what is left of calls whose workspace nobody asked for. */
  forget(): Promise<void>;
  /** Ends every call at once: the process may work for no account any more. */
  cut(): void;
  /** Ends every call and waits until each is put away. */
  close(): Promise<void>;
}

type End = Awaited<Child["exited"]>;
const NOT_STARTED: End = { code: null, signal: null, error: "the call was not started" };

/** A process that is still to be started, as whoever reads it sees one: what is said to it before is said once it is there. */
function childToBe(
  begin: (signal: AbortSignal) => Promise<Child>,
  over: (started: boolean) => void,
): Child {
  const givenUp = new AbortController();
  let child: Child | undefined;
  let killed: Parameters<Child["kill"]>[0] | undefined;
  const started = begin(givenUp.signal).then((one) => {
    child = one;
    if (killed !== undefined) {
      one.kill(killed);
    }
    return one;
  });
  const exited: Promise<End> = started
    .then((one) => one.exited)
    .catch((error: unknown) => ({
      ...NOT_STARTED,
      ...(error instanceof Error ? { error: error.message } : {}),
    }));
  void exited.then(() => over(child !== undefined));
  return {
    write: async (line) => (await started).write(line),
    end: () => {
      void started.then(
        (one) => one.end(),
        () => undefined,
      );
    },
    lines: (async function* () {
      const one = await started.catch(() => undefined);
      if (one !== undefined) {
        yield* one.lines;
      }
    })(),
    errors: () => child?.errors() ?? "",
    kill: (signal) => {
      killed = signal;
      if (child === undefined) {
        givenUp.abort();
      } else {
        child.kill(signal);
      }
    },
    exited,
  };
}

const readWhose = (text: string): SendAccount & { readonly version: number } => {
  const json: unknown = JSON.parse(text);
  const { personId, workspace, driver, version } = Object(json) as Record<string, unknown>;
  if (
    typeof personId !== "string" ||
    typeof workspace !== "string" ||
    typeof version !== "number" ||
    (driver !== "codex-cloud" && driver !== "claude-cloud")
  ) {
    throw new Error("not a call's own");
  }
  return { personId, workspace, driver, version };
};

/** The files of a sign-in as they stand in a home; nothing where the first is not there, or one is cut short or none. */
async function filesIn(
  folder: string,
  driver: HostedDriver,
): Promise<Readonly<Record<string, string>> | undefined> {
  const { folder: home, files } = HOMES[driver];
  const read: Record<string, string> = {};
  for (const [index, name] of files.entries()) {
    const text = await readFile(join(folder, "home", home, name), "utf8").catch(() => undefined);
    if (text === undefined) {
      if (index === 0) {
        return undefined;
      }
      continue;
    }
    if (Buffer.byteLength(text) > MAX_SIGN_IN_FILE_BYTES) {
      if (index === 0) {
        return undefined;
      }
      continue;
    }
    try {
      // The product may be in the middle of writing it: read again at the next look.
      if (typeof JSON.parse(text) !== "object") {
        return undefined;
      }
    } catch {
      return undefined;
    }
    read[name] = text;
  }
  return read;
}

const same = (
  a: Readonly<Record<string, string>>,
  b: Readonly<Record<string, string>>,
  driver: HostedDriver,
): boolean => {
  // What says who may work is the first file; the others go with it and change with every call.
  const [first] = HOMES[driver].files;
  return first !== undefined && a[first] === b[first];
};

export function createSends(options: SendsOptions): Sends {
  const { dir, logger, places } = options;
  /** The calls under way, each with what ends it and when it is put away. */
  const calls = new Map<symbol, { readonly child: Child; readonly away: Promise<void> }>();
  /** For each account, the end of every call so far that opens its sign-in. */
  const lanes = new Map<string, Promise<void>>();
  const working = new Map<string, number>();
  const asked = new Map<string, Promise<{ lines: string[]; errors: string; end: End }>>();
  const left = new Map<string, SendAccount & { readonly version: number }>();
  let closed = false;

  const removed = (path: string): Promise<void> =>
    rm(path, { recursive: true, force: true, maxRetries: 3 }).catch((error: unknown) => {
      logger.error({ err: error }, "the folder of a call could not be removed");
    });

  const makeFolder = async (): Promise<string> => {
    const folder = join(dir, randomBytes(18).toString("hex"));
    await mkdir(folder, { mode: 0o700 });
    return folder;
  };

  /** A home for one call, with the files it begins with. */
  const makeHome = async (
    folder: string,
    driver: HostedDriver,
    files: Readonly<Record<string, string>>,
  ): Promise<void> => {
    const home = join(folder, "home", HOMES[driver].folder);
    await mkdir(home, { recursive: true, mode: 0o700 });
    await mkdir(join(folder, "tmp"), { mode: 0o700 });
    await mkdir(join(folder, "work"), { mode: 0o700 });
    for (const [name, text] of Object.entries({ ...HOMES[driver].begins, ...files })) {
      await writeFile(join(home, basename(name)), text, { mode: 0o600, flag: "wx" });
    }
  };

  const started = (
    command: string,
    args: readonly string[],
    folder: string,
    driver: HostedDriver,
  ): Child =>
    options.spawn(command, args, {
      cwd: join(folder, "work"),
      env: { ...options.env, ...callEnvironment(driver, folder, options.certificates) },
    });

  /** What the product says of itself to whoever asks, asked once: nobody's sign-in is in the home it is asked in. */
  const asks = (command: string, args: readonly string[], driver: HostedDriver): Child => {
    const key = JSON.stringify([command, ...args]);
    let answer = asked.get(key);
    let child: Child | undefined;
    if (answer === undefined) {
      const mine = (async () => {
        const folder = await makeFolder();
        try {
          await makeHome(folder, driver, {});
          child = started(command, args, folder, driver);
          child.end();
          const lines: string[] = [];
          for await (const line of child.lines) {
            lines.push(line);
          }
          return { lines, errors: child.errors(), end: await child.exited };
        } finally {
          await removed(folder);
        }
      })();
      answer = mine;
      asked.set(key, mine);
      const forget = (): void => {
        if (asked.get(key) === mine) {
          asked.delete(key);
        }
      };
      // An answer that is none is asked again by whoever asks next.
      mine.then((one) => one.end.code !== 0 && forget(), forget);
    }
    const said = answer;
    return childToBe(
      async (signal) => {
        const one = await Promise.race([
          said,
          new Promise<never>((_resolve, reject) => {
            signal.addEventListener("abort", () => reject(new Error(NOT_STARTED.error)), {
              once: true,
            });
          }),
        ]);
        return {
          write: () => Promise.resolve(),
          end: () => undefined,
          lines: (async function* () {
            yield* one.lines;
          })(),
          errors: () => one.errors,
          kill: () => undefined,
          exited: Promise.resolve(one.end),
        };
      },
      () => undefined,
    );
  };

  /** Keeps what the product wrote anew over what it was handed: one look after another, each against the writing before it. */
  const keeperOf = (
    folder: string,
    account: SendAccount,
    keeper: SignInKeeper,
    from: OpenedSignIn,
  ) => {
    let last: OpenedSignIn | undefined = from;
    let looking: Promise<void> = Promise.resolve();
    return (): Promise<void> => {
      looking = looking.then(async () => {
        if (last === undefined) {
          return;
        }
        const files = await filesIn(folder, account.driver);
        if (files === undefined || same(files, last.files, account.driver)) {
          return;
        }
        try {
          const version = await keeper.renewed(account, { version: last.version, files });
          if (version === undefined) {
            logger.warn(
              { account: account.personId },
              "a sign-in a product wrote anew was not kept: another stands since",
            );
          }
          last = version === undefined ? undefined : { version, files };
          if (version !== undefined) {
            await writeFile(join(folder, WHOSE), JSON.stringify({ ...account, version }), {
              mode: 0o600,
            });
          }
        } catch (error) {
          // Looked at again, and at the call's end; and found by the process after this one.
          logger.error({ err: error, account: account.personId }, "a sign-in could not be kept");
        }
      });
      return looking;
    };
  };

  const signedIn = (
    command: string,
    args: readonly string[],
    account: SendAccount,
    keeper: SignInKeeper,
    long: boolean,
  ): Child => {
    const id = Symbol(account.personId);
    const before = lanes.get(account.personId) ?? Promise.resolve();
    let done = (): void => undefined;
    const away = new Promise<void>((resolve) => {
      done = resolve;
    });
    // Of this one and of all before it: one given up while it waited lets nobody past the one it waited for.
    const all = before.then(() => away);
    lanes.set(account.personId, all);
    void all.then(() => {
      if (lanes.get(account.personId) === all) {
        lanes.delete(account.personId);
      }
    });
    working.set(account.personId, (working.get(account.personId) ?? 0) + 1);
    let release: (() => void) | undefined;
    let folder: string | undefined;
    let look: (() => Promise<void>) | undefined;
    let looking: ReturnType<typeof setInterval> | undefined;
    const put = async (): Promise<void> => {
      clearInterval(looking);
      await look?.();
      if (folder !== undefined) {
        await removed(folder);
      }
      release?.();
      const others = (working.get(account.personId) ?? 1) - 1;
      if (others === 0) {
        working.delete(account.personId);
      } else {
        working.set(account.personId, others);
      }
      calls.delete(id);
      done();
    };
    const child = childToBe(
      async (signal) => {
        const go = (): void => {
          if (signal.aborted || closed) {
            throw new Error(NOT_STARTED.error);
          }
        };
        // One call of an account at a time holds its sign-in: a product may write it anew, and
        // the next is handed what the one before left.
        await Promise.race([
          before,
          new Promise<void>((resolve) => {
            signal.addEventListener("abort", () => resolve(), { once: true });
          }),
        ]);
        go();
        release = await places.take({ workspace: account.workspace, long, signal });
        go();
        const opened = await keeper.open(account);
        if (opened === undefined) {
          throw new Error("no sign-in of the product stands for the account");
        }
        go();
        folder = await makeFolder();
        await writeFile(
          join(folder, WHOSE),
          JSON.stringify({ ...account, version: opened.version }),
          { mode: 0o600 },
        );
        await makeHome(folder, account.driver, opened.files);
        go();
        look = keeperOf(folder, account, keeper, opened);
        const one = started(command, args, folder, account.driver);
        looking = setInterval(() => void look?.(), options.lookEveryMs ?? LOOK_EVERY_MS);
        looking.unref();
        return one;
      },
      () => {
        void put();
      },
    );
    calls.set(id, { child, away });
    return child;
  };

  return {
    spawnFor: (account, keeper) => (command, args) => {
      const kind = callOf(account.driver, args);
      return kind === "asks"
        ? asks(command, args, account.driver)
        : signedIn(command, args, account, keeper, kind === "long");
    },

    async scratch() {
      const path = await makeFolder();
      return {
        path,
        async write(name, bytes) {
          const full = join(path, basename(name));
          await writeFile(full, bytes, { mode: 0o600 });
          return full;
        },
        remove: () => removed(path),
      };
    },

    busy: (personId) => working.has(personId),

    async begin() {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await chmod(dir, 0o700);
      for (const name of await readdir(dir)) {
        const folder = join(dir, name);
        try {
          left.set(folder, readWhose(await readFile(join(folder, WHOSE), "utf8")));
        } catch {
          await removed(folder);
        }
      }
      // From here on a name in it is known to whoever made it, and cannot be looked for.
      await chmod(dir, 0o300);
    },

    async recover(workspace, keeper) {
      for (const [folder, whose] of left) {
        if (whose.workspace !== workspace) {
          continue;
        }
        const { version, ...account } = whose;
        const files = await filesIn(folder, account.driver);
        if (files !== undefined) {
          // Refused where another writing stands since; the same writing again changes nothing.
          await keeper.renewed(account, { version, files });
        }
        left.delete(folder);
        await removed(folder);
      }
    },

    async forget() {
      for (const folder of [...left.keys()]) {
        left.delete(folder);
        await removed(folder);
      }
    },

    cut() {
      for (const { child } of calls.values()) {
        child.kill("SIGKILL");
      }
    },

    async close() {
      closed = true;
      for (const { child } of calls.values()) {
        child.kill("SIGTERM");
      }
      const hard = setTimeout(() => {
        for (const { child } of calls.values()) {
          child.kill("SIGKILL");
        }
      }, 3000);
      await Promise.all([...calls.values()].map((call) => call.away));
      clearTimeout(hard);
    },
  };
}
