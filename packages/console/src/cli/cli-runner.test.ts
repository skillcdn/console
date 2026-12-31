import { PassThrough } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import type { FetchLike } from "../client.js";
import { MAX_RUNNER_LINE_LENGTH } from "../limits.js";
import { matchRoute } from "../router.js";
import { linesOf } from "../runner/lines.js";
import { fakeChild } from "../runner/testing/child.js";
import { claudeCloud } from "../runner/testing/claude-cloud.js";
import { codexCloud } from "../runner/testing/codex-cloud.js";
import { restRunnerHeartbeatInputSchema } from "../schemas.js";
import { idOf } from "../testing/fixtures.js";
import { type CliIo, deskGit, EXIT, keepRunning, machineLine, oneInstall, runCli } from "./cli.js";
import type { RunnerHost } from "./runner-host.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import {
  type Answer,
  cliAt,
  fakeConsole,
  harness,
  MISSING,
  memoryDirectory,
  memoryStore,
  NO_LISTENS,
  ORIGIN,
  OTHER,
  one,
  refusalOf,
  SIGNED_IN,
} from "./testing/cli.js";

/** What the console's own runner left to this one (ADR-0392): nothing, as where it never ran the account. */
const NOTHING_LEFT: Record<string, Answer> = {
  "GET /api/v1/agents/me/runner/left": {
    body: { held: false, state: null, kept: {}, behind: null },
  },
};
/** The settings of the account at the console (ADR-0385), as said there, its desk's file handed over. */
const settingsOf = (settings: Record<string, unknown> = {}): Record<string, Answer> => ({
  "GET /api/v1/agents/me/settings": {
    body: { settings, revision: 0, moved: true, updatedAt: null },
  },
  ...NOTHING_LEFT,
});

/** Who the console says is signed in, where it is the agent account itself. */
const MIRAS = { ...ME, person: { ...PERSON, login: "acme-mira", kind: "agent", handle: "mira" } };

// The runner of an account, as the command starts it, and the browser it relays.

describe("a runner kept going across its runner.json (ADR-0144)", () => {
  /** Runners that end as told, in order, each noting the file it was begun with. */
  const runnersOf = (ends: readonly ("stopped" | "updated" | "changed")[]) => {
    const begun: string[] = [];
    const stops: number[] = [];
    let at = 0;
    return {
      begun,
      stops,
      start: (config: string) => {
        const mine = at;
        at += 1;
        begun.push(config);
        let stop: (() => void) | undefined;
        let asked = false;
        return {
          run: () =>
            new Promise<"stopped" | "updated" | "changed">((resolve) => {
              const how = asked ? "stopped" : ends[mine];
              if (how !== undefined) {
                resolve(how);
              }
              stop = () => resolve("stopped");
            }),
          stop: () => {
            stops.push(mine);
            asked = true;
            stop?.();
          },
        };
      },
    };
  };
  const never = new Promise<void>(() => undefined);

  it("begins the next runner with what the one before found, and ends when one ends for anything else", async () => {
    const runners = runnersOf(["changed", "changed", "updated"]);
    const found = ["second", "third"];
    const how = await keepRunning({
      first: "first",
      next: () => found.shift() ?? "none",
      start: runners.start,
      stopped: never,
    });
    expect(how).toBe("updated");
    expect(runners.begun).toEqual(["first", "second", "third"]);
  });

  it("stops the runner that runs when it is asked to, and begins none after that", async () => {
    let ask: () => void = () => undefined;
    const stopped = new Promise<void>((resolve) => {
      ask = resolve;
    });
    // The second runner runs until it is stopped.
    const runners = runnersOf(["changed"]);
    const kept = keepRunning({
      first: "first",
      next: () => "second",
      start: runners.start,
      stopped,
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(runners.begun).toEqual(["first", "second"]);
    ask();
    expect(await kept).toBe("stopped");
    expect(runners.stops).toEqual([1]);
    // Asked as the first one ends for its change: no other is begun after it.
    const late = runnersOf(["changed"]);
    const ended = await keepRunning({
      first: "first",
      next: () => "second",
      start: late.start,
      stopped: Promise.resolve(),
    });
    expect(ended).toBe("changed");
    expect(late.begun).toEqual(["first"]);
  });

  it("begins none where it was asked to stop while the account ran at the console", async () => {
    const runners = runnersOf(["changed"]);
    const how = await keepRunning({
      first: "first",
      next: async () => "stopped",
      start: runners.start,
      stopped: never,
    });
    expect(how).toBe("stopped");
    expect(runners.begun).toEqual(["first"]);
  });
});

describe("the install of a newer command by the runners of one command (ADR-0220)", () => {
  /** A package manager that ends an install when the test says so, and how many it was at at once. */
  const manager = () => {
    const begun: string[] = [];
    const ends: ((ended: { ok: true } | { ok: false; why: string }) => void)[] = [];
    let at = 0;
    let most = 0;
    return {
      begun,
      ends,
      most: () => most,
      install: (version: string) => {
        begun.push(version);
        at += 1;
        most = Math.max(most, at);
        return new Promise<{ ok: true } | { ok: false; why: string }>((resolve) => {
          ends.push((ended) => {
            at -= 1;
            resolve(ended);
          });
        });
      },
    };
  };

  it("is one for a version that the runner after asks for again while it is under way, and begins another once that ended", async () => {
    const npm = manager();
    const installs = oneInstall(npm.install);
    expect(installs.underWay()).toBeUndefined();
    const first = installs.install("0.8.1");
    // The runner ended for its runner.json, and the next one reads that the console is newer.
    const same = installs.install("0.8.1");
    const newer = installs.install("0.8.2");
    await wait(0);
    expect(npm.begun).toEqual(["0.8.1"]);
    expect(installs.underWay()?.version).toBe("0.8.2");
    npm.ends[0]?.({ ok: false, why: "npm ended in 1" });
    expect(await first).toEqual({ ok: false, why: "npm ended in 1" });
    expect(await same).toEqual({ ok: false, why: "npm ended in 1" });
    await wait(0);
    expect(npm.begun).toEqual(["0.8.1", "0.8.2"]);
    expect(installs.underWay()?.version).toBe("0.8.2");
    npm.ends[1]?.({ ok: true });
    expect(await newer).toEqual({ ok: true });
    await wait(0);
    expect(installs.underWay()).toBeUndefined();
    expect(npm.most()).toBe(1);
    // Asked for once more, a day later say, it is tried anew.
    void installs.install("0.8.1");
    await wait(0);
    expect(npm.begun).toEqual(["0.8.1", "0.8.2", "0.8.1"]);
  });

  it("goes on after one that could not be begun", async () => {
    let tries = 0;
    const installs = oneInstall(async () => {
      tries += 1;
      if (tries === 1) {
        throw new Error("no such program");
      }
      return { ok: true };
    });
    const first = installs.install("0.8.1");
    const next = installs.install("0.8.2");
    await expect(first).rejects.toThrow("no such program");
    expect(await next).toEqual({ ok: true });
    await wait(0);
    expect(installs.underWay()).toBeUndefined();
  });
});

describe("the git a runner saves the desk with (ADR-0088)", () => {
  /** A machine that keeps what it was asked to start, and ends each as it is told to. */
  const machine = (code = 0) => {
    const started: Parameters<RunnerHost["spawn"]>[] = [];
    const host: Pick<RunnerHost, "cwd" | "spawn"> = {
      cwd: "/home/mira/desk",
      spawn: (...asked) => {
        started.push(asked);
        return {
          write: async () => undefined,
          end: () => undefined,
          lines: (async function* () {
            yield "what git prints";
          })(),
          errors: () => "",
          kill: () => undefined,
          exited: Promise.resolve({ code, signal: null }),
        };
      },
    };
    return { host, started };
  };
  const token = ["not", "a", "real", "token"].join("-");
  const plain = { cwd: "/home/mira/desk", env: { GIT_TERMINAL_PROMPT: "0" } };

  it("hands the account's token to the step that asks for it, for the desks' own host alone and in no argument", async () => {
    const { host, started } = machine();
    const git = deskGit(host, "https://github.com/acme/desk-mira.git");
    expect(await git(["push", "--quiet"], { token })).toBe(0);
    expect(await git(["commit", "--quiet", "--message", "Saved"])).toBe(0);
    // A store that keeps no token for the host hands none.
    expect(await git(["push", "--quiet"], { token: undefined })).toBe(0);
    expect(started).toEqual([
      [
        "git",
        ["push", "--quiet"],
        {
          cwd: "/home/mira/desk",
          env: {
            GIT_TERMINAL_PROMPT: "0",
            GIT_CONFIG_COUNT: "2",
            GIT_CONFIG_KEY_0: "credential.https://github.com.helper",
            GIT_CONFIG_VALUE_0: "",
            GIT_CONFIG_KEY_1: "credential.https://github.com.helper",
            GIT_CONFIG_VALUE_1: expect.not.stringContaining(token),
            CONSOLE_DESK_TOKEN: token,
          },
        },
      ],
      ["git", ["commit", "--quiet", "--message", "Saved"], plain],
      ["git", ["push", "--quiet"], plain],
    ]);
  });

  it("hands it to nothing where the workspace keeps its desks at no host, or at one no token is asked for by its address", async () => {
    for (const remote of [undefined, "git@github.com:acme/desk-mira.git", "/srv/desks/mira.git"]) {
      const { host, started } = machine();
      await deskGit(host, remote)(["push", "--quiet"], { token });
      expect(started, remote).toEqual([["git", ["push", "--quiet"], plain]]);
    }
  });

  it("runs a step that has a time to end in as a job is run, to be ended with whatever it started", async () => {
    const { host, started } = machine();
    const ran: Parameters<NonNullable<RunnerHost["run"]>>[] = [];
    const ending = (how: { code: number | null; timedOut?: boolean }) =>
      deskGit(
        {
          ...host,
          run: async (...asked) => {
            ran.push(asked);
            return { signal: null, timedOut: false, output: "", cut: false, wrote: false, ...how };
          },
        },
        "https://github.com/acme/desk-mira.git",
      );
    const { signal } = new AbortController();
    const handed = { token, timeoutMs: 1000, signal };
    expect(await ending({ code: 0 })(["push", "--quiet"], handed)).toBe(0);
    expect(await ending({ code: 128 })(["push", "--quiet"], handed)).toBe(128);
    // One that was ended says nothing of how it ended, though a system that ends it gives a number.
    expect(await ending({ code: 1, timedOut: true })(["push", "--quiet"], handed)).toBeNull();
    expect(started).toEqual([]);
    expect(ran[0]).toEqual([
      "git",
      ["push", "--quiet"],
      {
        cwd: "/home/mira/desk",
        env: expect.objectContaining({ GIT_TERMINAL_PROMPT: "0", CONSOLE_DESK_TOKEN: token }),
        timeoutMs: 1000,
        signal,
        keep: 0,
      },
    ]);
    // A step of the desk alone is given no time: one cut short may leave the repository locked.
    await ending({ code: 0 })(["commit", "--quiet", "--message", "Saved"]);
    expect(ran).toHaveLength(3);
    expect(started).toHaveLength(1);
  });

  it("answers with how git ended", async () => {
    const { host } = machine(1);
    expect(await deskGit(host, undefined)(["diff", "--cached", "--quiet"])).toBe(1);
  });
});

describe("the runner on the command line (ADR-0085)", () => {
  const MIRA = {
    ...ME,
    person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
    agent: null,
    session: { kind: "command", name: "console on mac-mini" },
  };
  /** The machine the command is on, as a test hands it: nothing is started and nothing is written. */
  const host = (over: Partial<RunnerHost> = {}): RunnerHost => ({
    cwd: "/home/mira/desk",
    spawn: () => {
      throw new Error("nothing is started here");
    },
    os: "Darwin 24.1.0",
    user: "mira",
    readText: async () => undefined,
    writePrivate: async () => undefined,
    replacePrivate: async () => undefined,
    remove: async () => undefined,
    socket: () => {
      throw new Error("no socket is opened here");
    },
    untilStopped: () => new Promise(() => undefined),
    random: () => 0.5,
    ...over,
  });

  it("is an agent account's own, on the command signed in as the account, and nothing else's", async () => {
    const { calls, refuses } = fakeConsole({
      "GET /api/v1/me": [
        { body: ME },
        { body: { ...ME, agent: null, session: MIRA.session } },
        { body: { ...MIRA, session: null, agent: "a helper" } },
        { body: { ...ME, person: null } },
      ],
    });
    // A person's agent, a person signed in by the command itself, a token an agent account made,
    // and nobody.
    const own =
      "A runner is an agent account's own, on the command signed in as the account itself";
    for (const word of [own, own, own, "does not know"]) {
      await refuses("runner", word, { exit: EXIT.failed, runner: host() });
    }
    expect(calls.every((call) => call.key === "GET /api/v1/me")).toBe(true);
    await refuses("runner", "cannot be started here", { exit: EXIT.failed });
    await refuses("runner now", "console runner takes nothing: it is started in the agent's desk", {
      runner: host(),
    });
  });

  /** Lines a test pushes and one reader reads, until they are closed. */
  const feed = () => {
    const held: string[] = [];
    let closed = false;
    let wake: (() => void) | undefined;
    const turn = (): void => {
      wake?.();
      wake = undefined;
    };
    return {
      push(line: string) {
        held.push(line);
        turn();
      },
      close() {
        closed = true;
        turn();
      },
      lines: (async function* () {
        for (;;) {
          const next = held.shift();
          if (next !== undefined) {
            yield next;
          } else if (closed) {
            return;
          } else {
            await new Promise<void>((resolve) => {
              wake = resolve;
            });
          }
        }
      })(),
    };
  };

  /**
   * The program that drives a browser, played: it lists its tools, runs a script in a page of
   * one host, about an element that shows some words, fills a field, and shows what the field
   * holds to whoever takes a snapshot.
   */
  const browser = (
    pageHost: string,
    ends?: { code: number; error?: string },
    shows = "",
    /**
     * How the page came, and the origins of the pages around its frame; and whether the program
     * asks for its client's working folders once a client that names some began.
     */
    page: {
      readonly protocol?: string;
      readonly above?: readonly string[];
      readonly asksFolders?: boolean;
    } = {},
  ) => {
    const said = feed();
    const sent: string[] = [];
    const started: { command: string; args: readonly string[]; cwd: string; env: object }[] = [];
    let field = "";
    let exit: (how: { code: number | null; signal: string | null; error?: string }) => void = () =>
      undefined;
    const exited = new Promise<{ code: number | null; signal: string | null; error?: string }>(
      (resolve) => {
        exit = resolve;
      },
    );
    const words = (text: string) => ({ content: [{ type: "text", text }] });
    const spawn: RunnerHost["spawn"] = (command, args, options) => {
      started.push({ command, args, cwd: options.cwd, env: options.env });
      if (ends !== undefined) {
        said.close();
        exit({ code: ends.code, signal: null, ...(ends.error ? { error: ends.error } : {}) });
      }
      return {
        write: async (line) => {
          sent.push(line);
          const message = JSON.parse(line) as {
            id?: unknown;
            method?: string;
            params?: { name?: string; arguments?: Record<string, unknown> };
          };
          // What waits for no answer, and an answer to a question of the program's own.
          if (message.id === undefined || message.method === undefined) {
            return;
          }
          const say = (result: unknown): void =>
            said.push(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
          if (
            message.method === "initialize" &&
            page.asksFolders === true &&
            (message.params as { capabilities?: { roots?: unknown } } | undefined)?.capabilities
              ?.roots !== undefined
          ) {
            said.push(JSON.stringify({ jsonrpc: "2.0", id: "folders", method: "roots/list" }));
          }
          const tool = message.params?.name;
          const given = message.params?.arguments ?? {};
          if (message.method === "tools/list") {
            say({
              tools: ["fill", "evaluate_script", "take_snapshot"].map((name) => ({
                name,
                inputSchema: { type: "object", properties: {} },
              })),
            });
          } else if (message.method !== "tools/call") {
            say({ heard: message.method });
          } else if (tool === "evaluate_script") {
            const made: unknown = runInNewContext(`(${String(given.function)})`, {
              location: {
                host: pageHost,
                href: `${page.protocol ?? "https:"}//${pageHost}/sign-in`,
                protocol: page.protocol ?? "https:",
                ancestorOrigins: page.above ?? [],
              },
              Array,
              URL,
              TextEncoder,
            });
            // The element as a page has it: with a height, and within nothing that is hidden.
            const element = {
              textContent: shows,
              getBoundingClientRect: () => ({ height: 20 }),
              closest: () => null,
            };
            const answered = typeof made === "function" ? JSON.stringify(made(element)) : "null";
            say(words(`Script ran on page and returned:\n\`\`\`json\n${answered}\n\`\`\``));
          } else if (tool === "fill") {
            field = String(given.value);
            say(words("Successfully filled out the element"));
          } else {
            say(words(`uid=1_2 textbox "Token" value="${field}"`));
          }
        },
        end: () => {
          said.close();
          exit({ code: 0, signal: null });
        },
        lines: said.lines,
        errors: () => "",
        kill: () => undefined,
        exited,
      };
    };
    return { spawn, sent, started, field: () => field };
  };

  /** The relay run through the command, on what a product would write to it; what it printed, a line a message. */
  const relayed = async (
    over: Partial<CliIo> & { readonly fetch: CliIo["fetch"] },
    program: ReturnType<typeof browser>,
    asked: readonly unknown[],
    words: readonly string[] = [],
  ) => {
    const product = feed();
    let closed = false;
    // Each word the relay makes for one question is another than the one before.
    let drawn = 0;
    const random = () => {
      drawn = (drawn + 1) % 1000;
      return drawn / 1000;
    };
    for (const message of asked) {
      product.push(JSON.stringify(message));
    }
    product.close();
    const run = harness({
      env: SIGNED_IN,
      runner: host({ spawn: program.spawn, platform: "linux", random }),
      lines: () => ({
        lines: product.lines,
        close: () => {
          closed = true;
        },
      }),
      // What the relay waits on after the product went is a moment here, and a real one.
      sleep: () => new Promise((resolve) => setTimeout(resolve, 20)),
      ...over,
    });
    const exit = await runCli(["runner", "browser", ...words], run.io);
    const answers = run
      .out()
      .split("\n")
      .filter((line) => line.length > 0)
      .map(
        (line) =>
          JSON.parse(line) as {
            id?: unknown;
            result?: {
              content?: { text: string }[];
              isError?: boolean;
              tools?: { name: string }[];
            };
          },
      );
    const answer = (id: number) => answers.find((message) => message.id === id)?.result;
    return { exit, run, answer, closed: () => closed };
  };
  const call = (id: number, name: string, given: object) => ({
    jsonrpc: "2.0",
    id,
    method: "tools/call",
    params: { name, arguments: given },
  });

  it("stands before the browser's program for the agent's product, and types a secret of the account's store into a field with the value in nothing it prints (ADR-0207)", async () => {
    const value = ["typed", "never", "printed", "9"].join("-");
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/site.password": { body: { ...kept, value, host: null } },
      "PUT /api/v1/agents/me/secrets/site.password/host": {
        body: { ...kept, host: "accounts.example.com" },
      },
    });
    const program = browser("accounts.example.com");
    const done = await relayed({ fetch }, program, [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      { jsonrpc: "2.0", id: 2, method: "tools/list" },
      call(3, "fill_secret", { uid: "1_2", name: "site.password" }),
      call(4, "take_snapshot", {}),
    ]);
    expect(done.exit).toBe(EXIT.ok);
    expect(done.closed()).toBe(true);
    // The program is the one the runner names, started in the desk with a place for its browser.
    expect(program.started).toHaveLength(1);
    expect(program.started[0]).toMatchObject({ cwd: "/home/mira/desk" });
    expect(program.started[0]?.args.join(" ")).toContain("--headless");
    expect(done.answer(1)).toEqual({ heard: "initialize" });
    expect(done.answer(2)?.tools?.map((tool) => tool.name)).toEqual([
      "fill",
      "evaluate_script",
      "take_snapshot",
      "fill_secret",
      "keep_secret",
    ]);
    expect(done.answer(3)).toEqual({
      content: [
        {
          type: "text",
          text: "The secret site.password was typed into the field, at accounts.example.com. It belongs to accounts.example.com from now on, and is typed at no other host.",
        },
      ],
    });
    // The field holds it, the console was told its host first, and what the page shows of it
    // afterwards reaches the product by its name alone.
    expect(program.field()).toBe(value);
    expect(calls.map((made) => made.key)).toEqual([
      "GET /api/v1/agents/me/secrets/site.password",
      "PUT /api/v1/agents/me/secrets/site.password/host",
    ]);
    // Said as a first use, which the console takes only where no other was said before it.
    expect(calls.at(-1)?.body).toEqual({ host: "accounts.example.com", first: true });
    expect(done.answer(4)?.content?.[0]?.text).toBe(
      'uid=1_2 textbox "Token" value="[secret site.password]"',
    );
    expect(`${done.run.out()}${done.run.err()}`).not.toContain(value);
    expect(done.run.err()).toBe("");

    // With a window, the program is started with one.
    const windowed = browser("accounts.example.com");
    const shown = await relayed({ fetch }, windowed, [], ["--window"]);
    expect(shown.exit).toBe(EXIT.ok);
    expect(windowed.started[0]?.args.join(" ")).not.toContain("--headless");
    const worded = await relayed({ fetch }, browser("accounts.example.com"), [], ["now"]);
    expect(worded.exit).toBe(EXIT.usage);
    expect(worded.run.out()).toBe("");
  });

  it("gives the browser a home of its own on a Mac, made ready before it starts with downloads going to the desk's, and tells the agent where (ADR-0283, ADR-0288)", async () => {
    const { fetch } = fakeConsole({});
    const own = "/Users/mira/.cache/chrome-devtools-mcp/home";
    const downloads = "/Users/mira/desk/work/downloads";
    const begin = { jsonrpc: "2.0", id: 9, method: "initialize", params: {} };
    /** Files that hold nothing yet, what was looked at, and what was done to them. */
    const files = (refused?: string) => {
      const done: string[] = [];
      const looked: string[] = [];
      const homeFiles: NonNullable<RunnerHost["homeFiles"]> = {
        look: async (path) => {
          looked.push(path);
          return { kind: "none" };
        },
        makeFolder: async (path) => {
          if (refused !== undefined) {
            throw Object.assign(new Error(refused), { code: refused });
          }
          done.push(`folder ${path}`);
        },
        removeEmptyFolder: async (path) => {
          done.push(`remove ${path}`);
        },
        link: async (to, path) => {
          done.push(`link ${path} -> ${to}`);
        },
        relink: async (to, path) => {
          done.push(`relink ${path} -> ${to}`);
        },
      };
      return { homeFiles, done, looked };
    };
    for (const words of [[], ["--window"]]) {
      const program = browser("accounts.example.com");
      const made = files();
      const ran = await relayed(
        {
          fetch,
          runner: host({
            spawn: program.spawn,
            platform: "darwin",
            cwd: "/Users/mira/desk",
            home: "/Users/mira",
            homeFiles: made.homeFiles,
          }),
        },
        program,
        [begin],
        words,
      );
      expect(ran.exit).toBe(EXIT.ok);
      // The folders and the link are there before the browser starts, the account's own folders
      // looked at not at all, and the program alone is told the home: the product's
      // environment, and with it every other tool's, is not.
      expect(made.done).toEqual([
        `folder ${own}`,
        `folder ${downloads}`,
        `link ${own}/Downloads -> ${downloads}`,
      ]);
      expect(made.looked).toEqual([`${own}/Downloads`]);
      expect(program.started[0]?.env).toEqual({
        CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1",
        CFFIXED_USER_HOME: own,
      });
      // The agent is told where what it downloads lands, in the server's instructions.
      expect(ran.answer(9)).toEqual({
        heard: "initialize",
        instructions: `Files this browser downloads are saved in ${downloads}.`,
      });
      expect(ran.run.err()).toBe("");
    }
    // Where the system refuses the folder, that is said on standard error, never on the
    // protocol's output, the browser is started all the same, and no place of downloads is
    // named to the agent.
    const program = browser("accounts.example.com");
    const ran = await relayed(
      {
        fetch,
        runner: host({
          spawn: program.spawn,
          platform: "darwin",
          home: "/Users/mira",
          homeFiles: files("EACCES").homeFiles,
        }),
      },
      program,
      [begin],
    );
    expect(ran.exit).toBe(EXIT.ok);
    expect(program.started).toHaveLength(1);
    expect(ran.run.out()).toBe('{"jsonrpc":"2.0","id":9,"result":{"heard":"initialize"}}\n');
    expect(ran.run.err()).toBe(
      `The browser's home ${own} could not be made ready (EACCES): the browser is started all the same.\n`,
    );
    // On another system nothing is made and the program is started as it was.
    const elsewhere = browser("accounts.example.com");
    const linux = files();
    await relayed(
      {
        fetch,
        runner: host({
          spawn: elsewhere.spawn,
          platform: "linux",
          home: "/home/mira",
          homeFiles: linux.homeFiles,
        }),
      },
      elsewhere,
      [],
    );
    expect(linux.done).toEqual([]);
    expect(elsewhere.started[0]?.env).toEqual({ CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS: "1" });
  });

  it("answers the browser's program for the working folders with the desk it was started in, for a product that names none (ADR-0296)", async () => {
    const { fetch } = fakeConsole({});
    const asking = { asksFolders: true };
    const begin = { jsonrpc: "2.0", id: 1, method: "initialize", params: { capabilities: {} } };
    const told = { ...begin, params: { capabilities: { roots: {} } } };
    const program = browser("accounts.example.com", undefined, "", asking);
    const done = await relayed({ fetch }, program, [begin]);
    expect(done.exit).toBe(EXIT.ok);
    expect(program.started[0]).toMatchObject({ cwd: "/home/mira/desk" });
    expect(program.sent.map((line) => JSON.parse(line) as unknown)).toEqual([
      told,
      {
        jsonrpc: "2.0",
        id: "folders",
        result: { roots: [{ uri: "file:///home/mira/desk", name: "desk" }] },
      },
    ]);
    // The product reads what the program answered to its beginning, and nothing of the question.
    expect(done.answer(1)).toEqual({ heard: "initialize" });
    expect(done.run.out()).not.toContain("roots/list");
    // On Windows the desk's address is a drive's.
    const windows = browser("accounts.example.com", undefined, "", asking);
    await relayed(
      {
        fetch,
        runner: host({ spawn: windows.spawn, platform: "win32", cwd: "C:\\Users\\mira\\desk" }),
      },
      windows,
      [begin],
    );
    expect(windows.sent.map((line) => JSON.parse(line) as unknown)).toEqual([
      told,
      {
        jsonrpc: "2.0",
        id: "folders",
        result: { roots: [{ uri: "file:///C:/Users/mira/desk", name: "desk" }] },
      },
    ]);
    // A product that names its own folders is asked itself: the question reaches it.
    const own = browser("accounts.example.com", undefined, "", asking);
    const named = { ...begin, params: { capabilities: { roots: { listChanged: true } } } };
    const through = await relayed({ fetch }, own, [named]);
    expect(own.sent.map((line) => JSON.parse(line) as unknown)).toEqual([named]);
    expect(through.run.out()).toContain('{"jsonrpc":"2.0","id":"folders","method":"roots/list"}');
  });

  it("passes on the first line its product writes at once, which comes while the browser's home is made ready", async () => {
    const { cli } = fakeConsole({});
    const program = browser("accounts.example.com");
    // Standard input as the command reads it, which the product writes to as it starts it.
    const input = new PassThrough();
    const begin = { jsonrpc: "2.0", id: 0, method: "initialize", params: {} };
    let written = false;
    /** Files that hold nothing yet and take a moment of real time each, as a machine's do. */
    const homeFiles: NonNullable<RunnerHost["homeFiles"]> = {
      look: async () => ({ kind: "none" }),
      makeFolder: async () => {
        if (!written) {
          written = true;
          // The product asks before the relay reads, and says nothing more.
          input.end(`${JSON.stringify(begin)}\n`);
        }
        await wait(20);
      },
      removeEmptyFolder: () => wait(20),
      link: () => wait(20),
      relink: () => wait(20),
    };
    const run = await cli("runner browser", {
      runner: host({
        spawn: program.spawn,
        platform: "darwin",
        cwd: "/Users/mira/desk",
        home: "/Users/mira",
        homeFiles,
      }),
      lines: () => linesOf(input),
      sleep: () => wait(20),
    });
    expect(written).toBe(true);
    // The product named no working folders: the program is told that some are named, which
    // the relay answers for (ADR-0296), and nothing else of the line is another.
    expect(program.sent.map((line) => JSON.parse(line) as unknown)).toEqual([
      { ...begin, params: { capabilities: { roots: {} } } },
    ]);
    expect(run.out()).toBe(
      `${JSON.stringify({
        jsonrpc: "2.0",
        id: 0,
        result: {
          heard: "initialize",
          instructions:
            "Files this browser downloads are saved in /Users/mira/desk/work/downloads.",
        },
      })}\n`,
    );
  });

  it("types a secret at no other host than its own, and says what the console says where it cannot be asked (ADR-0208)", async () => {
    const value = ["held", "to", "its", "host", "4"].join("-");
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/site.password": {
        body: { ...kept, value, host: "accounts.example.com" },
      },
      "GET /api/v1/agents/me/secrets/missing": refusalOf(
        404,
        "secret.not_found",
        "No such secret.",
      ),
    });
    const elsewhere = browser("accounts.example.com.sign-in.example");
    const refused = await relayed({ fetch }, elsewhere, [
      call(1, "fill_secret", { uid: "1_2", name: "site.password" }),
      call(2, "fill_secret", { uid: "1_2", name: "missing" }),
      call(3, "take_snapshot", {}),
    ]);
    expect(refused.exit).toBe(EXIT.ok);
    expect(refused.answer(1)).toEqual({
      content: [
        {
          type: "text",
          text: "Nothing was typed: the secret site.password belongs to accounts.example.com, and this field is in a page of accounts.example.com.sign-in.example. A page that asks for it at another host is not its service's, whatever it says, and is given it by no other way. Only accounts.example.com itself says that its sign-in moved: open accounts.example.com by its address in a page of its own, and only where it sends you on to accounts.example.com.sign-in.example, or its own pages say so, run console secret site.password --host accounts.example.com.sign-in.example and fill again.",
        },
      ],
      isError: true,
    });
    expect(refused.answer(2)?.content?.[0]?.text).toBe(
      "You keep no secret named missing: console secrets lists the names. Nothing was done.",
    );
    // Nothing was typed, the program was handed no value, and no host was said to the console.
    expect(elsewhere.field()).toBe("");
    expect(elsewhere.sent.join("\n")).not.toContain(value);
    expect(calls.some((made) => made.key.startsWith("PUT"))).toBe(false);
    expect(`${refused.run.out()}${refused.run.err()}`).not.toContain(value);

    // With no sign-in the browser is there all the same, and the tool says what the command says.
    const unsigned = browser("accounts.example.com");
    const alone = await relayed({ fetch, env: {} }, unsigned, [
      call(1, "take_snapshot", {}),
      call(2, "fill_secret", { uid: "1_2", name: "site.password" }),
    ]);
    expect(alone.exit).toBe(EXIT.ok);
    expect(alone.answer(1)?.content?.[0]?.text).toContain("uid=1_2");
    expect(alone.answer(2)?.isError).toBe(true);
    expect(alone.answer(2)?.content?.[0]?.text).toContain("Nothing was done.");
    expect(unsigned.field()).toBe("");
  });

  it("types into no frame within a page by plain http, and into no page by plain http off this machine, telling the console nothing (ADR-0226)", async () => {
    const value = ["kept", "from", "the", "frame", "2"].join("-");
    const kept = { name: "pay.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/pay.password": { body: { ...kept, value, host: null } },
    });
    for (const [program, words] of [
      [
        browser("pay.example", undefined, "", { above: ["http://shop.example"] }),
        "Nothing was typed: the field is in a frame of pay.example within a page at http://shop.example, which could take the keys while they are typed.",
      ],
      [
        browser("pay.example", undefined, "", { protocol: "http:" }),
        "Nothing was typed: this page of pay.example came by plain http,",
      ],
    ] as const) {
      const refused = await relayed({ fetch }, program, [
        call(1, "fill_secret", { uid: "1_2", name: "pay.password" }),
      ]);
      expect(refused.exit).toBe(EXIT.ok);
      expect(refused.answer(1)?.isError).toBe(true);
      expect(refused.answer(1)?.content?.[0]?.text).toContain(words);
      expect(program.field()).toBe("");
      expect(program.sent.join("\n")).not.toContain(value);
      expect(`${refused.run.out()}${refused.run.err()}`).not.toContain(value);
    }
    // Refused before the store was read: no value was asked for, and no host was said.
    expect(calls).toEqual([]);
  });

  it("types into a frame that a page beside its host holds where the frame's own service, asked from this machine, names that page (ADR-0331)", async () => {
    const value = ["let", "in", "by", "the", "service"].join("-");
    const kept = { name: "id.password", setAt: WHEN, seeded: false, expiresOn: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: MIRAS },
      "GET /api/v1/agents/me/secrets": { body: { items: [{ ...kept, host: "id.example.com" }] } },
      "GET /api/v1/agents/me/secret-approvals": { body: { items: [] } },
      "GET /api/v1/agents/me/secrets/id.password": {
        body: { ...kept, value, host: "id.example.com" },
      },
    });
    const asked: string[] = [];
    // Nothing is approved for the account: what follows is by the service's word alone.
    for (const [names, typed] of [
      ["https://store.example.com", true],
      ["https://help.example.com", false],
    ] as const) {
      const program = browser("id.example.com", undefined, "", {
        above: ["https://store.example.com"],
      });
      let drawn = 0;
      const done = await relayed(
        {
          fetch,
          runner: host({
            spawn: program.spawn,
            platform: "linux",
            random: () => {
              drawn += 0.37;
              return drawn % 1;
            },
            framing: async (address, around) => {
              asked.push(`${address} from ${around}`);
              // It names its page to that page alone.
              return [
                `frame-ancestors ${around === "https://store.example.com" ? names : "'self'"}`,
              ];
            },
          }),
        },
        program,
        [call(1, "fill_secret", { uid: "1_2", name: "id.password" })],
      );
      expect(done.answer(1)?.content?.[0]?.text).toContain(
        typed
          ? "typed into the field, at id.example.com, in its frame within store.example.com."
          : "Nothing was typed:",
      );
      expect(program.field()).toBe(typed ? value : "");
      expect(`${done.run.out()}${done.run.err()}`).not.toContain(value);
    }
    // Where it names the page it is asked once more, as from a page that is not there.
    expect(asked).toEqual([
      "https://id.example.com/sign-in from https://store.example.com",
      expect.stringMatching(
        /^https:\/\/id\.example\.com\/sign-in from https:\/\/(?!store|(.)\1)[a-z]{5}\.example\.com$/,
      ),
      "https://id.example.com/sign-in from https://store.example.com",
    ]);
    // The names are read before the service is asked, and the value once it answered so.
    expect(calls.map((made) => made.key)).toEqual([
      "GET /api/v1/agents/me/secrets",
      "GET /api/v1/agents/me/secret-approvals",
      "GET /api/v1/agents/me/secrets/id.password",
      "GET /api/v1/agents/me/secrets",
      "GET /api/v1/agents/me/secret-approvals",
      // Whose link it is, for the refusal alone.
      "GET /api/v1/me",
    ]);
  });

  it("types into a sign-in a supervisor approved, and hands on the link and the command that ask for one that is not (ADR-0331)", async () => {
    const value = ["let", "in", "by", "a", "supervisor"].join("-");
    const kept = {
      name: "pay.password",
      setAt: WHEN,
      seeded: false,
      expiresOn: null,
      host: "pay.example",
    };
    const approved = { host: "pay.example", within: "shop.example", id: idOf(9) };
    const { fetch } = fakeConsole({
      "GET /api/v1/me": { body: MIRAS },
      "GET /api/v1/agents/me/secrets": { body: { items: [kept] } },
      // Another secret's approval first, which is none of this one's.
      "GET /api/v1/agents/me/secret-approvals": [
        { body: { items: [{ ...approved, name: "other", by: PERSON, agent: null, at: WHEN }] } },
        {
          body: {
            items: [{ ...approved, name: "pay.password", by: PERSON, agent: null, at: WHEN }],
          },
        },
      ],
      "GET /api/v1/agents/me/secrets/pay.password": { body: { ...kept, value } },
    });
    const above = { above: ["https://shop.example"] };
    const program = browser("pay.example", undefined, "", above);
    const done = await relayed({ fetch }, program, [
      call(1, "fill_secret", { uid: "1_2", name: "pay.password" }),
      call(2, "fill_secret", { uid: "1_2", name: "pay.password" }),
    ]);
    const refused = done.answer(1)?.content?.[0]?.text ?? "";
    expect(done.answer(1)?.isError).toBe(true);
    const link = `${ORIGIN}/agents/mira/settings?approve=pay.password&host=pay.example&within=shop.example`;
    expect(refused).toContain(`\n${link}\n`);
    expect(refused).toContain(
      `\nconsole agent secret mira pay.password --approve --host pay.example --within shop.example --url ${ORIGIN}\n`,
    );
    // What the link asks is what the page reads of it.
    expect(matchRoute("/agents/mira/settings", new URL(link).search)).toMatchObject({
      approval: { name: "pay.password", host: "pay.example", within: "shop.example" },
    });
    expect(done.answer(2)?.content?.[0]?.text).toContain(
      "typed into the field, at pay.example, in its frame within shop.example.",
    );
    expect(program.field()).toBe(value);
    expect(`${done.run.out()}${done.run.err()}`).not.toContain(value);
  });

  it("keeps a value a page shows with the day it ends on, sent to the console with the value (ADR-0258)", async () => {
    const value = ["kept", "with", "its", "day"].join("-");
    const kept = {
      name: "site.token",
      setAt: WHEN,
      seeded: false,
      expiresOn: "2027-03-01",
      host: null,
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "PUT /api/v1/agents/me/secrets/site.token": { body: kept },
      "PUT /api/v1/agents/me/secrets/site.token/host": { body: { ...kept, host: "git.example" } },
    });
    const done = await relayed({ fetch }, browser("git.example", undefined, value), [
      call(1, "keep_secret", { uid: "1_2", name: "site.token", expires: "2027-03-01" }),
      call(2, "keep_secret", { uid: "1_2", name: "site.token", expires: "the first of March" }),
    ]);
    expect(done.exit).toBe(EXIT.ok);
    expect(done.answer(1)?.content?.[0]?.text).toBe(
      `Kept as site.token: ${value.length} characters, from git.example, where it belongs, to end on 2027-03-01.`,
    );
    expect(calls.map((made) => [made.key, made.body])).toEqual([
      ["GET /api/v1/agents/me/secrets", undefined],
      ["PUT /api/v1/agents/me/secrets/site.token", { value, expiresOn: "2027-03-01" }],
      ["PUT /api/v1/agents/me/secrets/site.token/host", { host: "git.example", first: true }],
    ]);
    expect(done.answer(2)?.isError).toBe(true);
    expect(`${done.run.out()}${done.run.err()}`).not.toContain(value);
  });

  it("says why a value a page shows was not kept, and never the value", async () => {
    const value = ["not", "kept", "nor", "said"].join("-");
    const asked = call(1, "keep_secret", { uid: "1_2", name: "site.token" });
    const refusing = fakeConsole({
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "PUT /api/v1/agents/me/secrets/site.token": refusalOf(
        409,
        "secret.too_many",
        "The account keeps as many secrets as one may.",
      ),
    });
    const reached: string[] = [];
    const away: FetchLike = async (url, init) => {
      reached.push(`${init?.method ?? "GET"} ${new URL(url).pathname}`);
      throw new TypeError(`fetch failed: ${String(init?.body)} ${value}`);
    };
    for (const [fetch, words] of [
      [
        refusing.fetch,
        "The console refused it (secret.too_many: The account keeps as many secrets as one may.): nothing was done.",
      ],
      [
        away,
        "The console refused it (network: The server could not be reached.): nothing was done.",
      ],
    ] as const) {
      const done = await relayed({ fetch }, browser("git.example", undefined, value), [asked]);
      expect(done.exit).toBe(EXIT.ok);
      expect(done.answer(1)).toEqual({ content: [{ type: "text", text: words }], isError: true });
      expect(`${done.run.out()}${done.run.err()}`).not.toContain(value);
    }
    expect(refusing.calls.map((made) => made.key)).toEqual([
      "GET /api/v1/agents/me/secrets",
      "PUT /api/v1/agents/me/secrets/site.token",
    ]);
    // Where the console is out of reach the value is sent nowhere.
    expect(reached).toEqual(["GET /api/v1/agents/me/secrets"]);
  });

  it("says what installs the browser's program where it is not there to start, on standard error alone", async () => {
    const { fetch, refuses } = fakeConsole({});
    const missing = browser("accounts.example.com", { code: 1, error: "spawn ENOENT" });
    const failed = await relayed({ fetch }, missing, [
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
    ]);
    expect(failed.exit).toBe(EXIT.failed);
    expect(failed.run.out()).toBe("");
    expect(failed.run.err()).toContain("chrome-devtools-mcp ended before the browser was let go");
    expect(failed.run.err()).toContain("npm install -g chrome-devtools-mcp");
    // Where the command has no machine or no input to read, it says so and starts nothing.
    await refuses("runner browser", "cannot be started here", {
      exit: EXIT.failed,
      runner: host(),
    });
  });

  it("uses nothing of a runner.json that does not read, and names no module it does not have", async () => {
    const calls: string[] = [];
    for (const [written, settings, word] of [
      ["{", {}, "runner.json is not readable JSON. Nothing of it is used"],
      [
        JSON.stringify({ secrets: { files: { "../.ssh/id": "ssh.key" } } }),
        {},
        "runner.json: secrets.files",
      ],
      // The two modules an account's settings name, which this command may not have.
      ["{}", { driver: "another" }, "the account's settings name the driver another"],
      ["{}", { wake: ["pager"] }, "the account's settings name the wake source pager"],
    ] as const) {
      const at = fakeConsole({ "GET /api/v1/me": { body: MIRA }, ...settingsOf(settings) });
      const refused = await at.cli("runner", {
        runner: host({
          readText: async (path) => {
            expect(path).toBe("runner.json");
            return written;
          },
        }),
        exit: EXIT.failed,
      });
      expect(refused.err(), written).toContain(word);
      calls.push(...at.calls.map((call) => call.key));
    }
    // Nothing was said to the console but who is asking and, once the file read, what the
    // account's settings are: a file that does not read is refused before that.
    expect(calls).toEqual([
      "GET /api/v1/me",
      "GET /api/v1/me",
      "GET /api/v1/me",
      "GET /api/v1/agents/me/settings",
      "GET /api/v1/me",
      "GET /api/v1/agents/me/settings",
    ]);
  });

  it("says it is there with what this machine is, and stops when it is told to", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": {
        body: { ...MIRA, workspace: { ...ME.workspace, timeZone: "Asia/Seoul" } },
      },
      ...settingsOf(),
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "GET /api/v1/agents/me/listens": NO_LISTENS,
      "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
      "PUT /api/v1/agents/me/runner": {
        body: {
          latest: 4,
          delivered: 4,
          settings: { model: null, effort: null },
          state: "running",
          listens: 0,
        },
      },
    });
    const read: string[] = [];
    const left: string[] = [];
    const run = await cli("runner", {
      hostname: "mac-mini",
      version: "0.5.0",
      runner: host({
        leave: () => left.push("left"),
        readText: async (path) => {
          read.push(path);
          return path === "runner.json" ? "{}" : undefined;
        },
        // Told to stop as soon as it listens for it.
        untilStopped: async () => undefined,
        keepAwake: async () => ({ by: "caffeinate" }),
      }),
    });
    expect(run.out()).toContain(
      "The runner of @mira at Acme (https://console.test) starts in /home/mira/desk.",
    );
    // The machine is held awake while it runs, and its own lines say by what (ADR-0140).
    expect(run.out()).toContain(
      "the machine is kept from sleeping while the runner runs (caffeinate)",
    );
    expect(run.out()).toContain(
      "the runner is there: Claude Code of a version it did not say, signals after #4",
    );
    expect(run.out()).toContain("the runner stopped");
    // The process is left with the runner, whatever still goes on in it.
    expect(left).toEqual(["left"]);
    expect(read.map((path) => path.replaceAll("\\", "/"))).toEqual([
      "runner.json",
      "work/runner-state.json",
      // Up to where it was told what its other consoles have for it (ADR-0394).
      "work/runner-kept-consoles.json",
    ]);
    const beat = calls.find((call) => call.key === "PUT /api/v1/agents/me/runner")?.body;
    expect(beat).toMatchObject({
      state: "running",
      reason: "started",
      delivered: 0,
      session: null,
      machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
      runner: "0.5.0",
      product: { driver: "claude", name: "Claude Code", version: null, tried: false },
      offers: { models: ["opus", "sonnet", "haiku", "fable"], steer: true, resume: true },
    });
  });

  it("says at a messenger until when a usage limit holds by the workspace's clock, with its day", async () => {
    const PROFILE = "https://slack.com/api/users.profile.set";
    const at = Date.UTC(2031, 0, 1);
    const kept = {
      name: "slack.user_token",
      setBy: PERSON,
      setAt: WHEN,
      seeded: false,
      expiresOn: null,
      host: null,
    };
    const { fetch } = fakeConsole(
      {
        // Fourteen hours ahead: another day there than the machine's or the world's clock says.
        "GET /api/v1/me": {
          body: { ...MIRA, workspace: { ...ME.workspace, timeZone: "Pacific/Kiritimati" } },
        },
        ...settingsOf({ wake: ["slack"] }),
        "GET /api/v1/agents/me/secrets": { body: { items: [kept] } },
        "GET /api/v1/agents/me/secrets/slack.user_token": { body: { ...kept, value: "a-token" } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        "PUT /api/v1/agents/me/runner": {
          body: {
            latest: 4,
            delivered: 4,
            settings: { model: null, effort: null },
            state: "running",
            listens: 0,
          },
        },
      },
      // What else a runner asks as it goes on is not this test's.
      { unlisted: true },
    );
    const shown: string[] = [];
    const stop = Promise.withResolvers<void>();
    await cliAt(
      async (url, init) => {
        if (url !== PROFILE) {
          return fetch(url, init);
        }
        shown.push(String(init?.body));
        stop.resolve();
        return new Response(JSON.stringify({ ok: true }));
      },
      "runner",
      {
        now: () => at,
        runner: host({
          untilStopped: () => stop.promise,
          // A runner before this one met the limit, and left word of it.
          readText: async (path) =>
            path.replaceAll("\\", "/") === "work/runner-state.json"
              ? JSON.stringify({
                  delivered: 4,
                  limited: { since: at - 60_000, until: Date.UTC(2031, 0, 5, 10, 30) },
                })
              : undefined,
        }),
      },
    );
    expect(shown[0]).toContain("01-06 00:30");
  });

  it("asks the console nothing until the seconds it named are over, where it refused a request as one too many (ADR-0366)", async () => {
    const beat = "PUT /api/v1/agents/me/runner";
    const { fetch } = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        "GET /api/v1/agents/me/secrets": { body: { items: [] } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        ...settingsOf(),
        [beat]: {
          ...refusalOf(429, "request.limited", "Too many requests in a short time."),
          headers: { "retry-after": "120", "console-version": "0.9.0" },
        },
      },
      // What else a runner asks as it goes on is not this test's.
      { unlisted: true },
    );
    // A clock of the test's: every pause of the runner's passes at once, and moves it.
    let at = Date.UTC(2031, 0, 1);
    const asked: { readonly key: string; readonly at: number }[] = [];
    const stop = Promise.withResolvers<void>();
    const run = await cliAt(
      async (url, init) => {
        asked.push({ key: `${init?.method ?? "GET"} ${url.replace(ORIGIN, "")}`, at });
        if (asked.some((one) => one.key.startsWith("GET /api/v1/agents/me/signals/stream"))) {
          stop.resolve();
        }
        return fetch(url, init);
      },
      "runner",
      {
        now: () => at,
        sleep: async (ms) => {
          at += ms;
        },
        runner: host({ untilStopped: () => stop.promise }),
      },
    );
    expect(run.out()).toContain(
      "the console did not take the first heartbeat (request.limited); the runner goes on",
    );
    const refused = asked.findIndex((one) => one.key === beat);
    const after = asked.slice(refused + 1);
    // It went on: the stream of its signals was asked for, and no sooner than the console said.
    expect(after.map((one) => one.key)).toContain("GET /api/v1/agents/me/signals/stream?after=0");
    expect(Math.min(...after.map((one) => one.at)) - (asked[refused]?.at ?? 0)).toBe(120_000);
  });

  /**
   * The runner of an account at `ORIGIN`, on a machine whose default is another console, woken by
   * a comment: each product it started to speak to, and the logins of the machine.
   */
  const woken = (
    settings: Record<string, unknown> = {},
    machine: Partial<RunnerHost> = {},
    answers: (message: { readonly [key: string]: unknown }) => unknown = () => undefined,
  ) => {
    const logins = [
      ...one(OTHER, "cns_t_other", "carol").logins,
      ...one(ORIGIN, "cns_s_mira", "acme-mira").logins.map((kept) => ({ ...kept, self: true })),
    ];
    const { store } = memoryStore({ default: OTHER, logins });
    const wake = {
      number: 5,
      kind: "wake",
      by: PERSON,
      agent: null,
      plugin: null,
      source: "board",
      key: "#7",
      text: 'A comment on #7 in web. Read it: console task 7 --project web. To answer there, naming them with @: console comment 7 --project web "<words>"',
      set: null,
      attachments: [],
      at: WHEN,
    };
    const { fetch } = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        ...settingsOf(settings),
        "GET /api/v1/agents/me/secrets": { body: { items: [] } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        "GET /api/v1/agents/me/signals/stream?after=4": {
          file: new TextEncoder().encode(`event: signal\ndata: ${JSON.stringify(wake)}\n\n`),
        },
        "PUT /api/v1/agents/me/runner": {
          body: {
            latest: 5,
            delivered: 4,
            settings: { model: null, effort: null },
            state: "running",
            listens: 0,
          },
        },
        "POST /api/v1/agents/me/sessions": {
          body: {
            id: idOf(41),
            month: "2026-12",
            startedAt: WHEN,
            endedAt: null,
            ended: null,
            product: { driver: "claude", name: "Claude Code", version: null, tried: true },
            model: null,
            effort: null,
            resumed: false,
            machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
            events: 0,
            lastEventAt: null,
            away: false,
            older: null,
          },
        },
      },
      { unlisted: true },
    );
    const stop = Promise.withResolvers<void>();
    const products: { env: Readonly<Record<string, string>>; sent: string[] }[] = [];
    const run = cliAt(fetch, ["runner", "--url", ORIGIN, "--account", "acme-mira"], {
      env: {},
      store,
      directory: memoryDirectory().store,
      hostname: "mac-mini",
      now: () => Date.now(),
      sleep: () => wait(20),
      runner: host({
        ...machine,
        spawn: (_command, args, options) => {
          const product = fakeChild({
            written: (line) => {
              const message = JSON.parse(line);
              const result = answers(message);
              if (result !== undefined) {
                product.says({ jsonrpc: "2.0", id: message.id, result });
              }
            },
            closed: () => product.exits(0),
            signalled: () => product.exits(0),
          });
          if (args.includes("--version")) {
            product.exits(0);
          } else {
            products.push({ env: options.env, sent: product.sent });
          }
          return product.child;
        },
        untilStopped: () => stop.promise,
      }),
    });
    const ended = async () => {
      stop.resolve();
      await run;
    };
    return { products, store, ended };
  };

  it("hands its session its own console as the default, so that what the server's wake says is typed as it stands", async () => {
    const { products, store, ended } = woken();
    await expect
      .poll(() => products.flatMap((one) => one.sent).join("\n"), { timeout: 10_000 })
      .toContain("console task 7 --project web");
    const [session] = products.filter((one) => one.sent.join("\n").includes("console task 7"));
    // Where its commands go, and never a token.
    expect(session?.env).toEqual({
      CONSOLE_DEFAULT_URL: ORIGIN,
      CONSOLE_DEFAULT_ACCOUNT: "acme-mira",
    });
    // The runner's own words beside the wake say no more than the server's: they go there too.
    expect(session?.sent.join("\n")).not.toContain("--url");
    // Typed there as it is written, the wake's command reaches the runner's console as the account.
    const asked: string[] = [];
    const typed = harness({
      env: session?.env ?? {},
      store,
      directory: memoryDirectory().store,
      fetch: async (url, init) => {
        asked.push(`${new URL(url).origin} ${new Headers(init?.headers).get("authorization")}`);
        return new Response("{}", { status: 404 });
      },
    });
    await runCli(["task", "7", "--project", "web"], typed.io);
    expect([...new Set(asked)]).toEqual([`${ORIGIN} Bearer cns_s_mira`]);
    await ended();
  });

  it("names the two to a product that may start the browser's relay without them, and no token", async () => {
    const { products, ended } = woken(
      { driver: "acp" },
      {
        self: { command: "/opt/node/bin/node", args: ["/opt/console/cli.js"] },
        readText: async (path) =>
          path.endsWith("runner.json")
            ? '{"driver":"acp","product":{"command":"lathe","args":["--acp"]}}'
            : undefined,
      },
      ({ method }) =>
        method === "initialize"
          ? { protocolVersion: 1, agentCapabilities: {}, authMethods: [] }
          : method === "session/new"
            ? { sessionId: "sess-1" }
            : undefined,
    );
    const servers = () =>
      products
        .flatMap((one) => one.sent.map((line) => JSON.parse(line)))
        .filter((message) => message.method === "session/new")
        .flatMap((message) => message.params.mcpServers);
    await expect.poll(() => servers().length, { timeout: 10_000 }).toBeGreaterThan(0);
    for (const server of servers()) {
      expect(server.env).toEqual([
        { name: "CONSOLE_DEFAULT_URL", value: ORIGIN },
        { name: "CONSOLE_DEFAULT_ACCOUNT", value: "acme-mira" },
      ]);
    }
    await ended();
  });

  it("hands a driver whose product works elsewhere the session the account's settings name, and a folder of its own for its calls (ADR-0383)", async () => {
    const world = claudeCloud();
    const there = world.session();
    const tell = {
      number: 5,
      kind: "tell",
      by: PERSON,
      agent: null,
      plugin: null,
      source: "person",
      key: null,
      text: "Deploy it.",
      set: null,
      attachments: [],
      at: WHEN,
    };
    const { cli } = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        // The session by its address at the product's page, as a person pastes it.
        ...settingsOf({
          driver: "claude-cloud",
          cloud: { session: `https://claude.ai/code/${there.id}?from=the-page` },
        }),
        "GET /api/v1/agents/me/secrets": { body: { items: [] } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        "GET /api/v1/agents/me/signals/stream?after=4": {
          file: new TextEncoder().encode(`event: signal\ndata: ${JSON.stringify(tell)}\n\n`),
        },
        "PUT /api/v1/agents/me/runner": {
          body: {
            latest: 5,
            delivered: 4,
            settings: { model: null, effort: null },
            state: "running",
            listens: 0,
          },
        },
        "POST /api/v1/agents/me/sessions": {
          body: {
            id: idOf(41),
            month: "2026-12",
            startedAt: WHEN,
            endedAt: null,
            ended: null,
            product: { driver: "claude-cloud", name: "Claude Code", version: null, tried: true },
            model: null,
            effort: null,
            resumed: false,
            machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
            events: 0,
            lastEventAt: null,
            away: false,
            older: null,
          },
        },
      },
      // What the runner writes of the session is not this test's.
      { unlisted: true },
    );
    const stop = Promise.withResolvers<void>();
    const folders: string[] = [];
    const run = cli("runner", {
      hostname: "mac-mini",
      // A clock that goes: the runner hands nothing over at one that stands still.
      now: () => Date.now(),
      sleep: () => wait(20),
      runner: host({
        spawn: world.spawn,
        untilStopped: () => stop.promise,
        scratch: async () => {
          folders.push("made");
          return {
            path: "/tmp/console-runner-a1",
            write: async (name) => `/tmp/console-runner-a1/${name}`,
            remove: async () => {
              folders.push("removed");
            },
          };
        },
      }),
    });
    const calls = () => world.calls.filter((call) => call.args.includes("--cloud"));
    await expect.poll(() => calls().length, { timeout: 5000 }).toBe(1);
    // The id alone is a word of the command line, the call runs in the driver's own folder and
    // never in the desk, and it is handed no variable.
    expect(calls()[0]?.args).toEqual(["-p", "--cloud", there.id, "--output-format", "json"]);
    expect(calls()[0]?.cwd).toBe("/tmp/console-runner-a1");
    expect(calls()[0]?.env).toEqual({});
    expect(calls()[0]?.input).toContain("Deploy it.");
    await expect.poll(() => there.messages.length).toBe(1);
    stop.resolve();
    await run;
    expect(folders).toEqual(["made", "removed"]);
  });

  it("hands such a driver the environment the account's settings name, beside that folder (ADR-0382)", async () => {
    const world = codexCloud({ environments: ["env-desk-1"], exists: () => true });
    const tell = {
      number: 5,
      kind: "tell",
      by: PERSON,
      agent: null,
      plugin: null,
      source: "person",
      key: null,
      text: "Deploy it.",
      set: null,
      attachments: [],
      at: WHEN,
    };
    const { cli } = fakeConsole(
      {
        "GET /api/v1/me": { body: MIRA },
        ...settingsOf({ driver: "codex-cloud", cloud: { environment: "env-desk-1" } }),
        "GET /api/v1/agents/me/secrets": { body: { items: [] } },
        "GET /api/v1/agents/me/listens": NO_LISTENS,
        "GET /api/v1/agents/me/signals/stream?after=4": {
          file: new TextEncoder().encode(`event: signal\ndata: ${JSON.stringify(tell)}\n\n`),
        },
        "PUT /api/v1/agents/me/runner": {
          body: {
            latest: 5,
            delivered: 4,
            settings: { model: null, effort: null },
            state: "running",
            listens: 0,
          },
        },
        "POST /api/v1/agents/me/sessions": {
          body: {
            id: idOf(42),
            month: "2026-12",
            startedAt: WHEN,
            endedAt: null,
            ended: null,
            product: { driver: "codex-cloud", name: "Codex", version: null, tried: true },
            model: null,
            effort: null,
            resumed: false,
            machine: { name: "mac-mini", os: "Darwin 24.1.0", user: "mira" },
            events: 0,
            lastEventAt: null,
            away: false,
            older: null,
          },
        },
      },
      // What the runner writes of the session is not this test's.
      { unlisted: true },
    );
    const stop = Promise.withResolvers<void>();
    const folders: string[] = [];
    const run = cli("runner", {
      hostname: "mac-mini",
      now: () => Date.now(),
      sleep: () => wait(20),
      runner: host({
        spawn: world.spawn,
        untilStopped: () => stop.promise,
        scratch: async () => {
          folders.push("made");
          return {
            path: "/tmp/console-runner-a2",
            write: async (name) => `/tmp/console-runner-a2/${name}`,
            remove: async () => {
              folders.push("removed");
            },
          };
        },
      }),
    });
    const calls = () => world.calls.filter((call) => call.args[0] === "exec");
    await expect.poll(() => calls().length, { timeout: 5000 }).toBe(1);
    // The environment is two words of the command line, and the call runs in the driver's own
    // folder, never in the desk, with no variable handed to it.
    expect(calls()[0]?.args.slice(0, 4)).toEqual(["exec", "--cloud", "--env", "env-desk-1"]);
    expect(calls()[0]?.cwd).toBe("/tmp/console-runner-a2");
    expect(calls()[0]?.env).toEqual({});
    expect(calls()[0]?.input).toContain("Deploy it.");
    await expect.poll(() => [...world.threads.values()][0]?.turns.length).toBe(1);
    stop.resolve();
    await run;
    expect(folders).toEqual(["made", "removed"]);
  });

  it("runs by the account's settings at the console, hands its file over once and keeps what it read (ADR-0385)", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": { body: MIRA },
      ...NOTHING_LEFT,
      // The console holds a driver of its own and was handed no desk's file yet.
      "GET /api/v1/agents/me/settings": {
        body: { settings: { driver: "codex" }, revision: 2, moved: false, updatedAt: WHEN },
      },
      "POST /api/v1/agents/me/settings/moved": {
        body: {
          settings: { driver: "codex", gather: { every: 30 } },
          revision: 3,
          moved: true,
          updatedAt: WHEN,
        },
      },
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "GET /api/v1/agents/me/listens": NO_LISTENS,
      "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
      "PUT /api/v1/agents/me/runner": {
        body: {
          latest: 4,
          delivered: 4,
          settings: { model: null, effort: null },
          state: "running",
          listens: 0,
          settingsRevision: 3,
        },
      },
    });
    const kept: Record<string, string> = {};
    const run = await cli("runner", {
      hostname: "mac-mini",
      version: "0.9.0",
      runner: host({
        readText: async (path) =>
          path === "runner.json"
            ? JSON.stringify({ driver: "claude", gather: { every: 30 }, autosave: false })
            : undefined,
        replacePrivate: async (path, text) => {
          kept[path.replaceAll("\\", "/")] = text;
        },
        untilStopped: async () => undefined,
      }),
    });
    // What the file's text names is handed over, once, and nothing it left to the default.
    expect(calls.find((call) => call.key.endsWith("/settings/moved"))?.body).toEqual({
      settings: { driver: "claude", gather: { every: 30 } },
    });
    expect(calls.filter((call) => call.key.endsWith("/settings/moved"))).toHaveLength(1);
    // The console's word of the driver stands over the file's: the product is the console's.
    const beat = calls.find((call) => call.key === "PUT /api/v1/agents/me/runner")?.body;
    expect(beat).toMatchObject({ product: { driver: "codex", name: "Codex" } });
    expect(run.out()).toContain(
      "the console keeps the account's settings from now on: it took what runner.json said of driver, gather where it held no word of its own",
    );
    expect(run.out()).toContain(
      "runner.json names driver, gather, which the console keeps as the account's settings since 0.9: the file's are not read",
    );
    // What it read is kept beside its state, for a start at which the console cannot be asked.
    expect(JSON.parse(kept["work/runner-settings.json"] ?? "")).toEqual({
      revision: 3,
      settings: { driver: "codex", gather: { every: 30 } },
    });
  });

  it("stands back while the account runs at the console, says so, and leaves what it keeps to the console's own (ADR-0380, ADR-0392)", async () => {
    const { calls, cli } = fakeConsole({
      "PUT /api/v1/agents/me/runner/left": { body: { taken: true } },
      "GET /api/v1/me": { body: MIRA },
      "GET /api/v1/agents/me/settings": {
        body: {
          settings: { runs: "hosted", driver: "codex-cloud" },
          revision: 2,
          moved: true,
          updatedAt: WHEN,
        },
      },
    });
    const run = await cli("runner", {
      version: "0.9.0",
      runner: host({
        readText: async (path) =>
          path === "runner.json"
            ? "{}"
            : path.replaceAll("\\", "/") === "work/runner-state.json"
              ? JSON.stringify({ delivered: 12, driver: "codex", conversation: "0193", kept: [11] })
              : undefined,
        untilStopped: async () => undefined,
      }),
    });
    expect(run.out()).toContain(
      "the account's settings say it runs at the console (runs: hosted): this runner hands its agent nothing and waits",
    );
    expect(calls.find((call) => call.key.startsWith("PUT "))).toMatchObject({
      key: "PUT /api/v1/agents/me/runner/left",
      body: {
        machine: { name: expect.any(String), os: "Darwin 24.1.0", user: "mira" },
        state: { delivered: 12, driver: "codex", conversation: "0193", kept: [[11, 11]] },
        kept: {},
      },
    });
    // It says nothing of itself to the console, which would take it for a runner at work.
    expect(calls.map((call) => call.key)).not.toContain("PUT /api/v1/agents/me/runner");
    expect(calls.some((call) => call.key.includes("/signals"))).toBe(false);
  });

  it("runs by the settings it last read where the console cannot be asked for them, and says so (ADR-0385)", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": { body: MIRA },
      "GET /api/v1/agents/me/settings": refusalOf(503, "unavailable", "Try again."),
      ...NOTHING_LEFT,
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "GET /api/v1/agents/me/listens": NO_LISTENS,
      "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
      "PUT /api/v1/agents/me/runner": {
        body: {
          latest: 4,
          delivered: 4,
          settings: { model: null, effort: null },
          state: "running",
          listens: 0,
        },
      },
    });
    const run = await cli("runner", {
      version: "0.9.0",
      runner: host({
        readText: async (path) =>
          path === "runner.json"
            ? JSON.stringify({ driver: "claude" })
            : path.replaceAll("\\", "/") === "work/runner-settings.json"
              ? JSON.stringify({ revision: 3, settings: { driver: "codex" } })
              : undefined,
        untilStopped: async () => undefined,
      }),
    });
    expect(run.out()).toContain(
      "the console could not be asked for the account's settings: the runner runs with those it last read until the console answers",
    );
    const beat = calls.find((call) => call.key === "PUT /api/v1/agents/me/runner")?.body;
    expect(beat).toMatchObject({ product: { driver: "codex" } });
    expect(calls.some((call) => call.key.endsWith("/settings/moved"))).toBe(false);
  });

  it.each([
    [
      "ended well",
      { code: 0, signal: null },
      "the runner installed 0.8.1 of its command as it ended",
    ],
    [
      "failed",
      { code: 243, signal: null },
      "the runner could not install 0.8.1 of its command as it ended: npm ended in 243",
    ],
  ])(
    "lets its own install of a newer command end before the process is left, and says how it %s (ADR-0220)",
    async (_, ended, line) => {
      const stopped = {
        number: 5,
        kind: "stop",
        by: PERSON,
        agent: null,
        plugin: null,
        source: "person",
        key: null,
        text: "",
        set: null,
        attachments: [],
        at: WHEN,
      };
      const { cli } = fakeConsole(
        {
          "GET /api/v1/me": { body: MIRA },
          ...settingsOf(),
          "GET /api/v1/agents/me/secrets": { body: { items: [] } },
          "GET /api/v1/agents/me/listens": NO_LISTENS,
          // A stop of a supervisor's, which has the runner say at once how it stands: with that
          // heartbeat it looks for a newer command, and not half a minute later.
          "GET /api/v1/agents/me/signals/stream?after=4": {
            file: new TextEncoder().encode(`event: signal\ndata: ${JSON.stringify(stopped)}\n\n`),
          },
          "PUT /api/v1/agents/me/runner": {
            body: {
              latest: 5,
              delivered: 4,
              settings: { model: null, effort: null },
              state: "running",
              listens: 0,
            },
          },
        },
        { version: "0.8.1" },
      );
      const happened: string[] = [];
      const npm = Promise.withResolvers<{ code: number | null; signal: null }>();
      const stop = Promise.withResolvers<void>();
      const out: string[] = [];
      const run = cli("runner", {
        version: "0.8.0",
        installedVersion: async () => "0.8.0",
        install: { kind: "global", manager: "npm", root: "/usr/lib" },
        stdout: (text) => {
          out.push(text);
        },
        runner: host({
          leave: () => happened.push("left"),
          untilStopped: () => stop.promise,
          spawn: (command, args) => {
            if (command !== "npm") {
              throw new Error("nothing else is started here");
            }
            happened.push(`${command} ${args.join(" ")}`);
            // Told to stop once the package was half put down.
            stop.resolve();
            return {
              write: async () => undefined,
              end: () => undefined,
              lines: (async function* () {
                yield "what npm prints";
                await npm.promise;
              })(),
              errors: () => "",
              kill: () => happened.push("killed"),
              exited: npm.promise,
            };
          },
        }),
      });
      await expect.poll(() => out.join("")).toContain("the runner stopped");
      await wait(50);
      expect(happened).toEqual(["npm install -g @skillcdn/console@0.8.1"]);
      expect(out.join("")).toContain(
        "the install of 0.8.1 the runner began goes on: the command ends once it did",
      );
      npm.resolve(ended);
      await run;
      expect(happened).toEqual(["npm install -g @skillcdn/console@0.8.1", "left"]);
      expect(out.join("")).toContain(line);
    },
  );

  it("reads what each wake source kept under the runner before, from a file of its own, whatever that file holds (ADR-0166)", async () => {
    const { cli } = fakeConsole({
      "GET /api/v1/me": { body: MIRA },
      ...settingsOf({ wake: ["slack"] }),
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "GET /api/v1/agents/me/listens": NO_LISTENS,
      "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
      "PUT /api/v1/agents/me/runner": {
        body: {
          latest: 4,
          delivered: 4,
          settings: { model: null, effort: null },
          state: "running",
          listens: 0,
        },
      },
    });
    // What a file of the desk may hold: what the runner wrote, and anything else at all.
    for (const [state, kept] of [
      [
        JSON.stringify({
          delivered: 4,
          conversation: "c-1",
          driver: "claude",
          began: 1_762_800_000_000,
        }),
        JSON.stringify([
          ["brought:D0123ABCD:", "1762800600.000100"],
          ["carried:D0123ABCD:1762800600.000100", "woke"],
        ]),
      ],
      [
        JSON.stringify({ delivered: 4, began: 1e300 }),
        JSON.stringify([["a"], ["a", 1], "odd", null, ["n".repeat(5000), "v"], [["x"], "v"]]),
      ],
    ] as const) {
      const read: string[] = [];
      const run = await cli("runner", {
        version: "0.5.0",
        runner: host({
          readText: async (path) => {
            const file = path.replaceAll("\\", "/");
            read.push(file);
            return file === "work/runner-state.json"
              ? state
              : file === "work/runner-kept-slack.json"
                ? kept
                : undefined;
          },
          untilStopped: async () => undefined,
        }),
      });
      expect(run.out(), kept).toContain("the runner is there:");
      expect(run.out(), kept).toContain("the runner stopped");
      // Each source has a file of its own beside the runner's state, named for the source.
      expect(read).toEqual(
        expect.arrayContaining([
          "runner.json",
          "work/runner-state.json",
          "work/runner-kept-slack.json",
        ]),
      );
    }
  });

  it("runs the jobs the desk names with what the machine runs a command with, and reads what the runner before kept of them (ADR-0295)", async () => {
    const { calls, cli } = fakeConsole({
      "GET /api/v1/me": { body: MIRA },
      ...settingsOf(),
      "GET /api/v1/agents/me/secrets": { body: { items: [] } },
      "GET /api/v1/agents/me/listens": NO_LISTENS,
      "GET /api/v1/agents/me/signals/stream?after=4": MISSING,
      "PUT /api/v1/agents/me/runner": {
        body: {
          latest: 4,
          delivered: 4,
          settings: { model: null, effort: null },
          state: "running",
          listens: 0,
        },
      },
    });
    const job = { name: "probe", run: ["probe", "--once"], every: 5 };
    const ran = Date.parse("2026-03-02T09:00:00.000Z");
    // What a file of the desk may hold: what the runner wrote, and anything else at all.
    for (const [kept, said] of [
      [
        JSON.stringify({
          jobs: {
            probe: {
              of: JSON.stringify([job.run, "failure"]),
              startedAt: ran,
              ranAt: ran,
              ended: "failed",
              code: 7,
              since: ran,
              runs: 2,
              wokeAt: ran,
              skipped: 1,
            },
          },
        }),
        {
          ranAt: "2026-03-02T09:00:00.000Z",
          ended: "failed",
          code: 7,
          since: "2026-03-02T09:00:00.000Z",
          skipped: 1,
        },
      ],
      ["{", { ranAt: null, ended: null, code: null, since: null, skipped: 0 }],
      [undefined, { ranAt: null, ended: null, code: null, since: null, skipped: 0 }],
    ] as const) {
      calls.length = 0;
      const read: string[] = [];
      const run = await cli("runner", {
        version: "0.5.0",
        now: () => ran + 86_400_000,
        runner: host({
          readText: async (path) => {
            const file = path.replaceAll("\\", "/");
            read.push(file);
            return file === "runner.json"
              ? JSON.stringify({ jobs: [job] })
              : file === "work/runner-jobs.json"
                ? kept
                : undefined;
          },
          run: async () => ({
            code: 0,
            signal: null,
            timedOut: false,
            output: "",
            cut: false,
            wrote: false,
          }),
          untilStopped: async () => undefined,
        }),
      });
      expect(run.out(), kept).toContain(
        "the runner runs the jobs of runner.json by itself: probe every 5 min",
      );
      expect(read, kept).toEqual(expect.arrayContaining(["runner.json", "work/runner-jobs.json"]));
      const beat = calls.find((call) => call.key === "PUT /api/v1/agents/me/runner")?.body;
      expect(beat, kept).toMatchObject({
        jobs: [{ name: "probe", every: 5, command: "probe --once", wake: "failure", ...said }],
      });
    }
    // A machine with nothing to run a command with runs none, and says nothing of them.
    calls.length = 0;
    const unable = await cli("runner", {
      version: "0.5.0",
      runner: host({
        readText: async (path) =>
          path === "runner.json" ? JSON.stringify({ jobs: [job] }) : undefined,
        untilStopped: async () => undefined,
      }),
    });
    expect(unable.out()).not.toContain("the jobs of runner.json");
    expect(
      calls.find((call) => call.key === "PUT /api/v1/agents/me/runner")?.body,
    ).not.toHaveProperty("jobs");
  });

  describe("beside another runner of its desk (ADR-0321)", () => {
    const takeDesk = async () => ({ pid: 4711 });

    it("starts nothing and ends, begun by hand", async () => {
      const { calls, cli } = fakeConsole({ "GET /api/v1/me": { body: MIRA } });
      const keeper = {
        env: {},
        parent: 1,
        user: "mira",
        home: "/home/mira",
        exists: async () => false,
      };
      const run = await cli("runner", {
        exit: EXIT.failed,
        runner: host({ takeDesk, platform: "linux", keeper }),
      });
      expect(run.err()).toContain("Another runner works at this desk (process 4711)");
      expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    });

    it("starts nothing and waits for that one to end, where a service would start it again", async () => {
      const { calls, cli } = fakeConsole({ "GET /api/v1/me": { body: MIRA } });
      // What keeps this one is not known: it waits, until it is asked to stop here.
      const run = await cli("runner", {
        runner: host({ takeDesk, untilStopped: async () => undefined }),
      });
      expect(run.out()).toContain("this one waits until that one ends");
      expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    });
  });
});

describe("what a runner says of its machine", () => {
  const taken = (user: string) =>
    restRunnerHeartbeatInputSchema.shape.machine.safeParse({ name: "desk", os: "linux", user })
      .success;

  it("is what the console takes, whatever an account of the machine is called", () => {
    // Persian: a name spelled with a joiner, which stays as it is written.
    const persian = "\u0639\u0644\u06CC\u200C\u0631\u0636\u0627";
    expect(machineLine(persian)).toBe(persian);
    for (const [name, said] of [
      [`bob\u{E0061}\u200B`, "bob"],
      ["bob\tbaker\n", "bob baker"],
      ["\u200E", "unknown"],
      ["", "unknown"],
      ["bob\uD83D", "bob\uFFFD"],
    ] as const) {
      expect(machineLine(name), JSON.stringify(name)).toBe(said);
      expect(taken(said)).toBe(true);
    }
    const long = machineLine(`${"a".repeat(MAX_RUNNER_LINE_LENGTH - 1)}\u{1F600}`);
    expect(long).toBe("a".repeat(MAX_RUNNER_LINE_LENGTH - 1));
    expect(taken(persian)).toBe(true);
  });
});
