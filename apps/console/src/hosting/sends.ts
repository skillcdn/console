import { randomBytes } from "node:crypto";
import { chmod, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import type { HostedDriver } from "@skillcdn/console/api";
import {
  type Child,
  cutShownEnd,
  type Redactor,
  redactorOf,
  type Scratch,
  type Spawn,
} from "@skillcdn/console/runner";
import type { SignInFiles } from "../db/queries/product-sign-ins.js";
import type { Logger } from "../logger.js";
import { markOf } from "./file-mark.js";
import type { Places } from "./places.js";
import { HOMES, signInAt, tokensOf } from "./sign-in-files.js";

// The calls of the products' commands at the console (ADR-0386), each on its own: a folder that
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

/** An account, as a process that runs several workspaces' tells it from every other. */
export type AccountOf = Pick<SendAccount, "workspace" | "personId">;

/**
 * What the process keeps of an account, it keeps under this: an id alone is a row's, and a
 * console taken in brings its rows as they were, so that two workspaces may hold one id.
 */
const keyOf = ({ workspace, personId }: AccountOf): string => JSON.stringify([workspace, personId]);

/** A sign-in opened for one call: the files of the product's home, and which writing of it they are. */
export interface OpenedSignIn {
  readonly version: number;
  readonly files: SignInFiles;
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

/** What whoever has a call made is asked, and told, before it is started. */
export interface BeforeCall {
  /** Asked as the last thing before a call is started: one it rejects is not. */
  readonly ready?: (() => Promise<void>) | undefined;
  /**
   * Told since when a call that hands a message over waits for its turn among everybody's, once
   * that takes longer than a moment, and `undefined` once it waits no more, however that ended.
   */
  readonly turn?: ((since: Date | undefined) => void) | undefined;
}

/** How long a call waits for its turn before that is said: most begin at once. */
const WAIT_SAID_AFTER_MS = 3000;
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
  readonly waitSaidAfterMs?: number | undefined;
}

/** A product's own command of signing in, started for a person who began it (ADR-0387). */
export interface SigningIn {
  readonly child: Child;
  /** What the command wrote into its home, once it said that the person is signed in; nothing where no sign-in is there. */
  files(): Promise<SignInFiles | undefined>;
  /** Ends the command where it still runs, and removes its folder. */
  remove(): Promise<void>;
}

export interface Sends {
  /**
   * What starts the product's command for one account, in the place of a machine's own.
   */
  spawnFor(account: SendAccount, keeper: SignInKeeper, before?: BeforeCall): Spawn;
  /**
   * Starts a product's own command of signing in, in a folder of its own and a home nobody is
   * signed in in. It takes no place among the calls: it waits for a person, for minutes.
   */
  signIn(command: string, args: readonly string[], driver: HostedDriver): Promise<SigningIn>;
  /** Folders for what a message carries, a picture say, each its call's own. */
  scratch(): Promise<Scratch>;
  /** Whether a call that hands something over is under way for the account, or waits for its place. */
  busy(account: AccountOf): boolean;
  /** Takes stock of what calls that were cut left behind: before the first call. */
  begin(): Promise<void>;
  /**
   * Of the calls whose sign-in could not be kept as they ended, for the process was cut or its
   * database away, those of one workspace: what the product wrote anew is kept, and the folder
   * goes. Fails where it cannot be kept now either, and may be asked again.
   */
  recover(workspace: string, keeper: SignInKeeper): Promise<void>;
  /** Removes what is left of calls whose workspace is none of those looked after here. */
  forget(isHere: (workspace: string) => boolean): Promise<void>;
  /** Ends every call at once: the process may work for no account any more. */
  cut(): void;
  /** Ends every call and waits until each is put away. */
  close(): Promise<void>;
}

type End = Awaited<Child["exited"]>;
const NOT_STARTED: End = { code: null, signal: null, error: "the call was not started" };

/**
 * A process that is still to be started, as whoever reads it sees one: what is said to it before
 * is said once it is there. One that is told to end before it began never does: `begin` looks at
 * its signal as the last thing before it starts anything.
 */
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
  const exited: Promise<End> = started.then(
    // Of one that began nothing says that it was not started, whatever went wrong with it since.
    (one) => one.exited.catch(() => ({ code: null, signal: null })),
    (error: unknown) => ({
      ...NOT_STARTED,
      ...(error instanceof Error ? { error: error.message } : {}),
    }),
  );
  void exited.then(() => over(child !== undefined));
  return {
    started: started.then(
      () => true,
      () => false,
    ),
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

/** Whose a call's folder is, as `whose.json` in it says: the account, and which writing of its sign-in is there. */
type Whose = SendAccount & { readonly version: number };

const readWhose = (text: string): Whose => {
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

/** What a product wrote on its standard error, without the sign-in: where its beginning was let go of, what it begins with now may be the end of one. */
const without = (redact: Redactor, text: string): string =>
  text.startsWith("\u2026") ? cutShownEnd(redact, text.slice(1), text.length, true) : redact(text);

const homeIn = (folder: string, driver: HostedDriver): string =>
  join(folder, "home", HOMES[driver].folder);

/** Whether two writings are one: what says who may work is the first file, and the others go with it and change with every call. */
const same = (a: SignInFiles, b: SignInFiles, driver: HostedDriver): boolean => {
  const [first] = HOMES[driver].files;
  return a[first] === b[first];
};

export function createSends(options: SendsOptions): Sends {
  const { dir, logger, places } = options;
  /** The calls under way, each with what ends it and when it is put away. */
  const calls = new Map<symbol, { readonly child: Child; readonly away: Promise<void> }>();
  /** For each account (`keyOf`), the end of every call so far that opens its sign-in. */
  const lanes = new Map<string, Promise<void>>();
  /** How many calls of each account are under way, or wait for their place. */
  const working = new Map<string, number>();
  const asked = new Map<string, Promise<{ lines: string[]; errors: string; end: End }>>();
  /** The folders of calls that ended before their sign-in could be kept: of a process that was cut, and of this one. */
  const left = new Map<string, Whose>();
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
    const home = homeIn(folder, driver);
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

  /** Keeps what a call left behind, over the writing it was handed, and removes its folder; a folder whose sign-in cannot be kept now stays. */
  const takeUp = async (folder: string, whose: Whose, keeper: SignInKeeper): Promise<void> => {
    const { version, ...account } = whose;
    const files = await signInAt(homeIn(folder, account.driver), account.driver);
    if (files !== undefined) {
      // Refused where another writing stands since; the same writing again changes nothing.
      await keeper.renewed(account, { version, files });
    }
    left.delete(folder);
    await removed(folder);
  };

  /**
   * Keeps what the product wrote anew over what it was handed: one look after another, each
   * against the writing before it. Answers what could not be kept, for want of the place it is
   * kept in: nothing where all is well. Where another writing stands since, nothing is kept any
   * more, and what the product writes is a secret still.
   */
  const keeperOf = (
    folder: string,
    account: SendAccount,
    keeper: SignInKeeper,
    from: OpenedSignIn,
    /** Called with every writing as it is found, before it is kept: what it holds is a secret from then on. */
    seen: (files: SignInFiles) => void,
  ) => {
    let last: OpenedSignIn | undefined = from;
    let looking: Promise<Whose | undefined> = Promise.resolve(undefined);
    return (): Promise<Whose | undefined> => {
      looking = looking.then(async () => {
        const read = await signInAt(homeIn(folder, account.driver), account.driver);
        if (read !== undefined) {
          seen(read);
        }
        if (last === undefined || read === undefined || same(read, last.files, account.driver)) {
          return undefined;
        }
        // One beside it that could not be read now stands as it was handed.
        const files = { ...last.files, ...read };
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
          return undefined;
        } catch (error) {
          // Looked at again, and at the call's end; then the folder stays for the account's next
          // call, or for the process after this one.
          logger.error({ err: error, account: account.personId }, "a sign-in could not be kept");
          return last === undefined ? undefined : { ...account, version: last.version };
        }
      });
      return looking;
    };
  };

  /** Does a step of a call, whose fault is the log's to say: whoever reads the account reads a few words. */
  const saying = async <T>(words: string, step: () => Promise<T>): Promise<T> => {
    try {
      return await step();
    } catch (error) {
      logger.error({ err: error }, words);
      throw new Error(words);
    }
  };

  /** A place for a call, with whoever has it made told while it stands in line for longer than a moment. */
  const inTurn = async (
    asked: Parameters<Places["take"]>[0],
    turn: BeforeCall["turn"],
  ): Promise<(() => void) | undefined> => {
    const since = new Date();
    let said = false;
    const late = setTimeout(() => {
      said = true;
      turn?.(since);
    }, options.waitSaidAfterMs ?? WAIT_SAID_AFTER_MS);
    try {
      return await places.take(asked);
    } finally {
      clearTimeout(late);
      if (said) {
        turn?.(undefined);
      }
    }
  };

  const signedIn = (
    command: string,
    args: readonly string[],
    account: SendAccount,
    keeper: SignInKeeper,
    long: boolean,
    { ready, turn }: BeforeCall,
  ): Child => {
    const id = Symbol(account.personId);
    const its = keyOf(account);
    const before = lanes.get(its) ?? Promise.resolve();
    let done = (): void => undefined;
    const away = new Promise<void>((resolve) => {
      done = resolve;
    });
    // Of this one and of all before it: one given up while it waited lets nobody past the one it waited for.
    const all = before.then(() => away);
    lanes.set(its, all);
    void all.then(() => {
      if (lanes.get(its) === all) {
        lanes.delete(its);
      }
    });
    working.set(its, (working.get(its) ?? 0) + 1);
    let release: (() => void) | undefined;
    let folder: string | undefined;
    /** What the product wrote anew that could not be kept as the call ended. */
    let unkept: Whose | undefined;
    const put = async (): Promise<void> => {
      if (folder !== undefined && unkept !== undefined) {
        left.set(folder, unkept);
      } else if (folder !== undefined) {
        await removed(folder);
      }
      release?.();
      const others = (working.get(its) ?? 1) - 1;
      if (others === 0) {
        working.delete(its);
      } else {
        working.set(its, others);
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
        release = await inTurn({ workspace: account.workspace, long, signal }, turn);
        go();
        const opened = await saying("the account's sign-in could not be read", async () => {
          for (const [path, whose] of left) {
            if (keyOf(whose) === its) {
              await takeUp(path, whose, keeper);
            }
          }
          return keeper.open(account);
        });
        if (opened === undefined) {
          throw new Error("no sign-in of the product stands for the account");
        }
        go();
        const at = await saying("the folder of the call could not be made", async () => {
          folder = await makeFolder();
          await writeFile(
            join(folder, WHOSE),
            JSON.stringify({ ...account, version: opened.version }),
            { mode: 0o600 },
          );
          await makeHome(folder, account.driver, opened.files);
          return folder;
        });
        await ready?.();
        go();
        // What the product prints goes into the account's transcript and the log: never with a
        // word of the sign-in it was handed, nor of one it wrote anew.
        const tokens = new Set(tokensOf(account.driver, opened.files));
        let redact: Redactor = redactorOf(tokens);
        const look = keeperOf(at, account, keeper, opened, (files) => {
          const held = tokensOf(account.driver, files);
          if (held.some((token) => !tokens.has(token))) {
            for (const token of held) {
              tokens.add(token);
            }
            redact = redactorOf(tokens);
          }
        });
        /**
         * What the call wrote on its standard error, as it stood when the sign-in was looked at
         * last: whoever reads it may do so before the call ended, of one that is given up and
         * does not go, and what the product printed by then may be a sign-in it wrote since.
         */
        let errors = "";
        const lookAndRead = async (): Promise<Whose | undefined> => {
          const written = one.errors();
          const notKept = await look();
          errors = without(redact, written);
          return notKept;
        };
        const signInFile = join(homeIn(at, account.driver), HOMES[account.driver].files[0]);
        let mark: string | undefined;
        /** Looks where the sign-in was written since it was looked at last: a product may print at once what it wrote. */
        const lookWhereWritten = async (): Promise<void> => {
          const now = await markOf(signInFile);
          if (now !== mark) {
            mark = now;
            await look();
          }
        };
        const one = started(command, args, at, account.driver);
        const looking = setInterval(() => void lookAndRead(), options.lookEveryMs ?? LOOK_EVERY_MS);
        looking.unref();
        return {
          write: (line) => one.write(line),
          end: () => one.end(),
          lines: (async function* () {
            for await (const line of one.lines) {
              await lookWhereWritten();
              yield redact(line);
            }
          })(),
          errors: () => errors,
          kill: (signal) => {
            one.kill(signal);
            void lookAndRead();
          },
          // Over once what the product wrote anew is kept: what is said of the sign-in after a
          // call is said of the writing the call left.
          exited: one.exited.then(async (end) => {
            clearInterval(looking);
            unkept = await lookAndRead();
            return end;
          }),
        };
      },
      () => {
        void put();
      },
    );
    calls.set(id, { child, away });
    return child;
  };

  return {
    spawnFor:
      (account, keeper, before = {}) =>
      (command, args) => {
        const kind = callOf(account.driver, args);
        return kind === "asks"
          ? asks(command, args, account.driver)
          : signedIn(command, args, account, keeper, kind === "long", {
              ready: before.ready,
              // One that asks until when the sign-in is good keeps nobody's message.
              turn: args[0] === "auth" ? undefined : before.turn,
            });
      },

    async signIn(command, args, driver) {
      if (closed) {
        throw new Error(NOT_STARTED.error);
      }
      const folder = await makeFolder();
      const id = Symbol(driver);
      let away = (): void => undefined;
      let child: Child;
      try {
        await makeHome(folder, driver, {});
        child = started(command, args, folder, driver);
      } catch (error) {
        await removed(folder);
        throw error;
      }
      calls.set(id, {
        child,
        away: new Promise<void>((resolve) => {
          away = resolve;
        }),
      });
      if (closed) {
        child.kill("SIGKILL");
      }
      let removing: Promise<void> | undefined;
      return {
        child,
        files: () => signInAt(homeIn(folder, driver), driver),
        remove() {
          removing ??= (async () => {
            child.kill("SIGKILL");
            await child.exited;
            await removed(folder);
            calls.delete(id);
            away();
          })();
          return removing;
        },
      };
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

    busy: (account) => working.has(keyOf(account)),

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
        if (whose.workspace === workspace) {
          await takeUp(folder, whose, keeper);
        }
      }
    },

    async forget(isHere) {
      for (const [folder, { workspace }] of left) {
        if (!isHere(workspace)) {
          left.delete(folder);
          await removed(folder);
        }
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
