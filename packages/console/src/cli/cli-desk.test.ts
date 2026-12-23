import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { type CliIo, EXIT, runCli } from "./cli.js";
import type { Listen, ServeHandler } from "./serve.js";
import type { SetupMachine } from "./setup-machine.js";
import { ME, PERSON, TASK } from "./testing/board.js";
import {
  fakeConsole,
  harness,
  IN,
  memoryDirectory,
  memoryStore,
  ORIGIN,
  one,
  SIGNED_IN,
} from "./testing/cli.js";

// A person's desk, the check of a desk's records, and a console served from a checkout.

describe("the console command", () => {
  it("serves a console of one's own: the API carried with the token, from the page's origin only", async () => {
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks`]: { body: { more: false, items: [TASK] } },
    });
    let close: () => void = () => undefined;
    let ready: (handler: ServeHandler) => void = () => undefined;
    const handler = new Promise<ServeHandler>((resolve) => {
      ready = resolve;
    });
    const listen: Listen = async (handlerFor, port) => {
      ready(handlerFor(port));
      return {
        url: `http://127.0.0.1:${port}/`,
        closed: new Promise<void>((done) => {
          close = done;
        }),
        close: async () => close(),
      };
    };
    const h = harness({ fetch, env: SIGNED_IN, listen });
    const running = runCli(["serve", "--port", "4100"], h.io);
    const serve = await handler;
    const at = `http://127.0.0.1:4100${IN}/tasks`;
    const tasks = await serve(
      new Request(at, {
        headers: { "sec-fetch-site": "same-origin", cookie: "console_session=x" },
      }),
    );
    expect(tasks.status).toBe(200);
    expect(await tasks.json()).toEqual({ more: false, items: [TASK], total: 1 });
    const carried = new Headers(
      calls.find((call) => call.key === `GET ${IN}/tasks`)?.init?.headers,
    );
    expect(carried.get("authorization")).toBe("Bearer cns_t_secret");
    expect(carried.get("cookie")).toBeNull();
    // Another site's page, with the person's standing: refused. Nothing but the API without a build.
    expect(
      (await serve(new Request(at, { headers: { "sec-fetch-site": "cross-site" } }))).status,
    ).toBe(403);
    expect((await serve(new Request("http://127.0.0.1:4100/"))).status).toBe(404);
    close();
    expect(await running).toBe(EXIT.ok);
    expect(h.out()).toContain("http://127.0.0.1:4100/api/");
    expect(h.out()).toContain("as alice");
    expect(h.out()).not.toContain("cns_t_");
    // Where the command cannot listen, it says so instead of serving.
    const nowhere = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["serve"], nowhere.io)).toBe(EXIT.failed);
    expect(nowhere.err()).toContain("not possible here");
    expect(await runCli(["serve", "--port", "x"], nowhere.io)).toBe(EXIT.usage);
  });

  it("serves the records of a desk beside the API with --records, a directory that is not there yet as one that holds nothing, and none from what is no directory (ADR-0117, ADR-0122)", async () => {
    const { fetch } = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const desk = mkdtempSync(join(tmpdir(), "console-cli-records-"));
    /** A serve that is run and held: its handler once it listens, and the way to stop it. */
    const held = () => {
      let close: () => void = () => undefined;
      let ready: (handler: ServeHandler) => void = () => undefined;
      const handler = new Promise<ServeHandler>((resolve) => {
        ready = resolve;
      });
      const listen: Listen = async (handlerFor, port) => {
        ready(handlerFor(port));
        return {
          url: `http://127.0.0.1:${port}/`,
          closed: new Promise<void>((done) => {
            close = done;
          }),
          close: async () => close(),
        };
      };
      return { handler, listen, stop: () => close() };
    };
    const ask = (serve: ServeHandler): Promise<Response> =>
      serve(
        new Request("http://127.0.0.1:4100/records/index.json", {
          headers: { "sec-fetch-site": "same-origin" },
        }),
      );
    try {
      writeFileSync(join(desk, "index.json"), '{"collections":[]}');
      const there = held();
      const h = harness({ fetch, env: SIGNED_IN, listen: there.listen });
      const running = runCli(["serve", "--port", "4100", "--records", desk], h.io);
      const index = await ask(await there.handler);
      expect(index.status).toBe(200);
      expect(await index.json()).toEqual({ collections: [] });
      there.stop();
      expect(await running).toBe(EXIT.ok);
      expect(h.out()).toContain(
        `The records in ${desk} are at http://127.0.0.1:4100/records/, read as they are when they are asked for. Stop with Ctrl+C.`,
      );

      // A directory that is not there yet is no error: a desk keeps nothing until its member
      // asks, and its pages are served all the same (ADR-0122). Nothing is under /records/
      // until the directory is there, the line says so, and what comes to be kept is served
      // with no restart.
      const later = join(desk, "records");
      const yet = held();
      const waiting = harness({ fetch, env: SIGNED_IN, listen: yet.listen });
      const served = runCli(["serve", "--port", "4100", "--records", later], waiting.io);
      const serve = await yet.handler;
      const none = await ask(serve);
      expect(none.status).toBe(404);
      expect(await none.json()).toMatchObject({ error: { code: "records.not_found" } });
      mkdirSync(later);
      writeFileSync(join(later, "index.json"), '{"collections":[{"key":"first"}]}');
      const first = await ask(serve);
      expect(first.status).toBe(200);
      expect(await first.json()).toEqual({ collections: [{ key: "first" }] });
      yet.stop();
      expect(await served).toBe(EXIT.ok);
      expect(waiting.out()).toContain(
        `Nothing is kept in ${later} yet: what comes to be kept there is at http://127.0.0.1:4100/records/ from then on, with no restart. Stop with Ctrl+C.`,
      );
      expect(waiting.err()).toBe("");

      // What is there and is no directory is said before anything listens.
      let listened = false;
      const file = harness({
        fetch,
        env: SIGNED_IN,
        listen: async (...args) => {
          listened = true;
          return held().listen(...args);
        },
      });
      expect(await runCli(["serve", "--records", join(desk, "index.json")], file.io)).toBe(
        EXIT.failed,
      );
      expect(file.err()).toContain("No records to serve:");
      expect(file.err()).toContain("is there and is not a directory");
      expect(file.err()).toContain("console serve <dir> --records <desk>/records");
      expect(listened).toBe(false);
    } finally {
      rmSync(desk, { recursive: true, force: true });
    }
  });
});

describe("a person's desk on the command line (ADR-0115)", () => {
  const ALICE = { ...ME, person: { ...PERSON, login: "alice@acme.example", name: "Alice Kim" } };
  // The least (ADR-0122): no form of a thing to keep, and nothing under records/, web/ or work/.
  const FILES = ["README.md", "AGENTS.md", "CLAUDE.md", ".gitignore"];
  const SENTENCE =
    'Set this desk up as a repository of mine, with the skill for it in the organization\'s pack where it has one: console skills --search "desk setup" --limit 5';
  const WITH_PAGES =
    'Set this desk up as a repository of mine and bring its pages up, with the skill for it in the organization\'s pack where it has one: console skills --search "desk setup" --limit 5';
  /** Where the command's own skills are, as an installed package has them. */
  const SKILLS = "/usr/lib/node_modules/@skillcdn/console/skills/";
  const SHAPE =
    "Ask me what I want to keep and to see here, and shape the desk to it, as the skill keeping-a-desk says, shipped with the console command";
  /** What is next, as the command says it last: the two things in order, the second with the skill's place. */
  const NEXT = (first: string, place = `: ${SKILLS}keeping-a-desk/SKILL.md`) => [
    "Next, in that folder, say these to your agent in order; an agent that ran this command goes on with them there:",
    "",
    `1. ${first}`,
    `2. ${SHAPE}${place}`,
    "",
  ];
  /** The shell of a desk's pages as a package would carry it: the two words the command fills in, and a folder. */
  const SHELL = new Map([
    ["README.md", "# __TITLE__\n\nBuilt on @skillcdn/console __VERSION__.\n"],
    ["package.json", '{ "dependencies": { "@skillcdn/console": "__VERSION__" } }\n'],
    ["index.html", "<title>__TITLE__</title>\n"],
    ["src/main.tsx", 'export const title = "__TITLE__";\n'],
  ]);

  /** The files of a machine in memory, with the directory the command is run in. */
  function fakeFiles(cwd: string, initial: Readonly<Record<string, string>> = {}) {
    const files = new Map(Object.entries(initial));
    const written: { path: string; mode: number }[] = [];
    const under = (path: string) => [...files.keys()].some((file) => file.startsWith(`${path}/`));
    const machine: SetupMachine = {
      platform: "linux",
      user: "alice",
      home: "/home/alice",
      uid: 1000,
      self: undefined,
      searchPath: undefined,
      path: (...parts) => {
        const [first = "", ...rest] = parts;
        const base = first === "." ? cwd : first.startsWith("/") ? first : `${cwd}/${first}`;
        return [base, ...rest].join("/");
      },
      exists: async (path) => files.has(path) || under(path),
      read: async (path) => files.get(path),
      holds: async (path) => under(path),
      write: async (path, text, mode) => {
        files.set(path, text);
        written.push({ path, mode });
      },
      run: async () => {
        throw new Error("a desk runs nothing");
      },
      open: async () => {
        throw new Error("a desk opens nothing");
      },
    };
    return { machine, files, written };
  }

  const consoleFor = (me: unknown) => fakeConsole({ "GET /api/v1/me": { body: me } });
  const signedIn = () => memoryStore(one(ORIGIN, "cns_a_token", "alice@acme.example")).store;

  it("writes the desk's files into desk here, as an agent account's is called, asks the console who it is and nothing else, and ends with the sentence for the agent", async () => {
    const { fetch, calls } = consoleFor(ALICE);
    const at = fakeFiles("/work");
    const run = harness({ fetch, store: signedIn(), machine: at.machine, skillsDir: SKILLS });
    expect(await runCli(["desk"], run.io)).toBe(EXIT.ok);
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    expect(at.written).toEqual(FILES.map((name) => ({ path: `/work/desk/${name}`, mode: 0o644 })));
    // What it writes is the package's template for the person the command is signed in as.
    const instructions = at.files.get("/work/desk/AGENTS.md") ?? "";
    expect(instructions).toContain(
      "I am Alice Kim (`alice@acme.example`), a member of Acme (https://console.test).",
    );
    expect(instructions).toContain("This desk is bound to no project");
    expect(at.files.get("/work/desk/CLAUDE.md")).toBe("@AGENTS.md\n");
    expect([...at.files.keys()].some((path) => path.endsWith("runner.json"))).toBe(false);
    expect(run.out()).toBe(
      [
        "A new desk is written at /work/desk (README.md, AGENTS.md, CLAUDE.md, .gitignore), for alice@acme.example. It is yours from now on: to edit, and to make a repository of.",
        ...NEXT(SENTENCE),
      ].join("\n"),
    );
    expect(run.err()).toBe("");
    // Nothing is written under the three places: each is there once it is used.
    expect(
      [...at.files.keys()].filter((path) => /^\/work\/desk\/(records|web|work)\//.test(path)),
    ).toEqual([]);
    // A person the provider gave no name is called by their login, and the folder by what
    // stands before an @.
    const plain = fakeFiles("/work");
    const unnamed = harness({
      fetch: consoleFor(ME).fetch,
      store: signedIn(),
      machine: plain.machine,
    });
    expect(await runCli(["desk"], unnamed.io)).toBe(EXIT.ok);
    expect(plain.files.get("/work/desk/AGENTS.md")).toContain("I am alice (`alice`)");
    // The desk says which language to write to them in, from what the console knows: the
    // person's own, else the workspace's, and nothing where neither is known.
    expect(plain.files.get("/work/desk/AGENTS.md")).not.toContain("Write to me in");
    const korean = fakeFiles("/work");
    const own = harness({
      fetch: consoleFor({ ...ALICE, language: "ko" }).fetch,
      store: signedIn(),
      machine: korean.machine,
    });
    expect(await runCli(["desk"], own.io)).toBe(EXIT.ok);
    expect(korean.files.get("/work/desk/AGENTS.md")).toContain("Write to me in Korean.");
    const japanese = fakeFiles("/work");
    const fromWorkspace = harness({
      fetch: consoleFor({ ...ALICE, workspace: { ...ME.workspace, language: "ja" } }).fetch,
      store: signedIn(),
      machine: japanese.machine,
    });
    expect(await runCli(["desk"], fromWorkspace.io)).toBe(EXIT.ok);
    expect(japanese.files.get("/work/desk/AGENTS.md")).toContain("Write to me in Japanese.");
  });

  it("writes into the directory named, this one as a full stop, and takes at most one", async () => {
    const here = fakeFiles("/work/mine");
    const dot = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: here.machine,
    });
    expect(await runCli(["desk", "."], dot.io)).toBe(EXIT.ok);
    expect(here.written.map((file) => file.path)).toEqual(
      FILES.map((name) => `/work/mine/${name}`),
    );
    expect(dot.out()).toContain("A new desk is written at /work/mine (");

    const there = fakeFiles("/work");
    const named = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: there.machine,
    });
    expect(await runCli(["desk", "/srv/desks/alice"], named.io)).toBe(EXIT.ok);
    expect(there.written.map((file) => file.path)).toEqual(
      FILES.map((name) => `/srv/desks/alice/${name}`),
    );

    const two = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: there.machine,
    });
    expect(await runCli(["desk", "one", "two"], two.io)).toBe(EXIT.usage);
    expect(two.err()).toContain("Say at most one directory: console desk [<directory>] [--web]");
  });

  it("writes over no file that is there, and says which it wrote and which it left", async () => {
    const half = fakeFiles("/work", {
      "/work/desk/AGENTS.md": "# My own words\n",
      "/work/desk/notes/today.md": "mine\n",
    });
    const run = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: half.machine,
    });
    expect(await runCli(["desk"], run.io)).toBe(EXIT.ok);
    expect(half.files.get("/work/desk/AGENTS.md")).toBe("# My own words\n");
    expect(half.written.map((file) => file.path)).toEqual(
      ["README.md", "CLAUDE.md", ".gitignore"].map((name) => `/work/desk/${name}`),
    );
    expect(run.out()).toContain(
      "The desk at /work/desk gains README.md, CLAUDE.md, .gitignore; AGENTS.md was there and is left as it is.",
    );
    // A second run finds everything there, changes nothing, and still says what comes next.
    const again = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: half.machine,
    });
    const before = half.written.length;
    expect(await runCli(["desk"], again.io)).toBe(EXIT.ok);
    expect(half.written).toHaveLength(before);
    expect(again.out()).toBe(
      [
        "The desk at /work/desk is there already, and is left as it is.",
        // A command with no skills beside it says where their place is asked.
        ...NEXT(
          SENTENCE,
          " (in the skills folder of the package @skillcdn/console, which this build has none of beside it)",
        ),
      ].join("\n"),
    );
    // The shell asked for in a desk that is there: its member is shaping the desk already, so
    // nothing is next. A fresh run was sent back to the repository's setup in the middle of
    // building its page by the two lines printed again.
    const pages = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: half.machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
    });
    expect(await runCli(["desk", "desk", "--web"], pages.io)).toBe(EXIT.ok);
    expect(pages.out()).toContain("The shell of its pages is written in /work/desk/web");
    expect(pages.out()).not.toContain("Next, in that folder");
    expect(pages.out()).not.toContain("Set this desk up as a repository");
  });

  it("writes none of a desk's own files for an agent account, whose desk is setup's, and the shell of its pages into the desk it names (ADR-0122)", async () => {
    const mira = {
      ...ME,
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console as mira on mac-mini" },
    };
    const at = fakeFiles("/home/mira");
    const run = harness({ fetch: consoleFor(mira).fetch, store: signedIn(), machine: at.machine });
    expect(await runCli(["desk"], run.io)).toBe(EXIT.failed);
    expect(run.err()).toContain(
      "@mira (acme-mira, member) is an agent account: its desk is settled by console agent setup, on its own machine, and nothing is written here. In that desk, console agent setup --refresh derives it again, and console desk . --web writes the shell of its pages.",
    );
    expect(at.written).toEqual([]);
    expect(run.out()).toBe("");

    // In its desk, with --web: the shell alone, titled by the account's name, and nothing of
    // the desk's own files, which are setup's and the agent's.
    const KEPT = {
      "/home/mira/desk/AGENTS.md": "# My own words\n",
      "/home/mira/desk/runner.json": "{}\n",
    };
    const desk = fakeFiles("/home/mira/desk", KEPT);
    const web = harness({
      fetch: consoleFor(mira).fetch,
      store: signedIn(),
      machine: desk.machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
      skillsDir: SKILLS,
    });
    expect(await runCli(["desk", ".", "--web"], web.io)).toBe(EXIT.ok);
    expect(desk.written.map((file) => file.path)).toEqual(
      ["README.md", "package.json", "index.html", "src/main.tsx"].map(
        (name) => `/home/mira/desk/web/${name}`,
      ),
    );
    expect(desk.files.get("/home/mira/desk/web/index.html")).toBe(
      `<title>Mira${String.fromCodePoint(0x2019)}s desk</title>\n`,
    );
    expect(desk.files.get("/home/mira/desk/AGENTS.md")).toBe("# My own words\n");
    expect(desk.files.has("/home/mira/desk/README.md")).toBe(false);
    // Nothing is next: an agent account that asked for the shell is shaping its desk already.
    expect(web.out()).toBe(
      "The shell of its pages is written in /home/mira/desk/web (README.md, package.json, index.html, src/main.tsx), on @skillcdn/console 0.5.1: one empty page of your own until you say what you want to see, served from this machine by console serve once it is built; its README.md says how.\n",
    );
    const json = harness({
      fetch: consoleFor(mira).fetch,
      store: signedIn(),
      machine: fakeFiles("/home/mira/desk", KEPT).machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
    });
    expect(await runCli(["desk", ".", "--web", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toEqual({
      directory: "/home/mira/desk",
      written: [],
      kept: [],
      web: {
        directory: "/home/mira/desk/web",
        written: ["README.md", "package.json", "index.html", "src/main.tsx"],
        version: "0.5.1",
      },
      next: [],
    });
    // A web/ that holds something is the agent's, and is left as it is.
    const held = fakeFiles("/home/mira/desk", {
      ...KEPT,
      "/home/mira/desk/web/package.json": "{}\n",
    });
    const again = harness({
      fetch: consoleFor(mira).fetch,
      store: signedIn(),
      machine: held.machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
    });
    expect(await runCli(["desk", ".", "--web"], again.io)).toBe(EXIT.ok);
    expect(held.written).toEqual([]);
    expect(again.out()).toBe(
      "/home/mira/desk/web holds something already, and is left as it is.\n",
    );

    // A directory that is no desk gets nothing: not the folder a person's desk is made in by
    // default, and not a directory named.
    for (const line of [
      ["desk", "--web"],
      ["desk", "/srv/elsewhere", "--web"],
    ]) {
      const none = fakeFiles("/home/mira/desk", KEPT);
      const refused = harness({
        fetch: consoleFor(mira).fetch,
        store: signedIn(),
        machine: none.machine,
        version: "0.5.1",
        deskWebTemplate: async () => SHELL,
      });
      expect(await runCli(line, refused.io)).toBe(EXIT.failed);
      expect(refused.err()).toContain(
        "holds no AGENTS.md, so it is no desk, and nothing is written. An agent account's desk is settled by console agent setup; in it: console desk . --web",
      );
      expect(none.written).toEqual([]);
      expect(refused.out()).toBe("");
    }
    // A package with no shell says so, and nothing of a desk that would be written without it.
    const bare = harness({
      fetch: consoleFor(mira).fetch,
      store: signedIn(),
      machine: fakeFiles("/home/mira/desk", KEPT).machine,
      version: "0.5.1",
    });
    expect(await runCli(["desk", ".", "--web"], bare.io)).toBe(EXIT.failed);
    expect(bare.err()).toContain(
      "carries no shell of a desk's pages (template/desk-web): nothing is written.",
    );
    expect(bare.err()).not.toContain("the desk alone is written");
  });

  it("makes no desk inside a directory that works in a project, which the desk would work in too", async () => {
    const at = fakeFiles("/work/app");
    const bound = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: at.machine,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(await runCli(["desk"], bound.io)).toBe(EXIT.failed);
    expect(bound.err()).toContain(
      "This directory works in the project web (.skillcdn-console.json here or in a directory above), and a desk made inside it would work there too.",
    );
    expect(at.written).toEqual([]);
    // A directory named in full is elsewhere, and is the person's to choose.
    const elsewhere = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: at.machine,
      directory: memoryDirectory({ project: "web" }).store,
    });
    expect(await runCli(["desk", "/home/alice/desk"], elsewhere.io)).toBe(EXIT.ok);
    expect(at.written).toHaveLength(FILES.length);
  });

  it("writes the shell of the desk's pages into web/ with --web, the version and the title filled in", async () => {
    const at = fakeFiles("/work");
    const run = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: at.machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
      skillsDir: SKILLS,
    });
    expect(await runCli(["desk", "--web"], run.io)).toBe(EXIT.ok);
    const title = `Alice Kim${String.fromCodePoint(0x2019)}s desk`;
    expect(at.files.get("/work/desk/web/package.json")).toBe(
      '{ "dependencies": { "@skillcdn/console": "0.5.1" } }\n',
    );
    expect(at.files.get("/work/desk/web/index.html")).toBe(`<title>${title}</title>\n`);
    expect(at.files.get("/work/desk/web/src/main.tsx")).toBe(`export const title = "${title}";\n`);
    expect(at.files.get("/work/desk/web/README.md")).toContain("@skillcdn/console 0.5.1");
    expect(at.written.every((file) => file.mode === 0o644)).toBe(true);
    expect(run.out()).toBe(
      [
        "A new desk is written at /work/desk (README.md, AGENTS.md, CLAUDE.md, .gitignore), for alice@acme.example. It is yours from now on: to edit, and to make a repository of.",
        // The pages are one empty page of the person's own (ADR-0122), and the command says so.
        "The shell of its pages is written in /work/desk/web (README.md, package.json, index.html, src/main.tsx), on @skillcdn/console 0.5.1: one empty page of your own until you say what you want to see, served from this machine by console serve once it is built; its README.md says how.",
        ...NEXT(WITH_PAGES),
      ].join("\n"),
    );

    // A web/ that holds something is the person's: left as it is, and the sentence still asks for the pages.
    const held = fakeFiles("/work", { "/work/desk/web/package.json": "{}\n" });
    const kept = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: held.machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
    });
    expect(await runCli(["desk", "--web"], kept.io)).toBe(EXIT.ok);
    expect(held.files.get("/work/desk/web/package.json")).toBe("{}\n");
    expect(held.written.some((file) => file.path.includes("/web/"))).toBe(false);
    expect(kept.out()).toContain("/work/desk/web holds something already, and is left as it is.");
    expect(kept.out()).toContain("and bring its pages up");

    // --json says what was written and the sentence, for a script.
    const json = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: fakeFiles("/work").machine,
      version: "0.5.1",
      deskWebTemplate: async () => SHELL,
      skillsDir: SKILLS,
    });
    expect(await runCli(["desk", "--web", "--json"], json.io)).toBe(EXIT.ok);
    expect(JSON.parse(json.out())).toEqual({
      directory: "/work/desk",
      written: FILES,
      kept: [],
      web: {
        directory: "/work/desk/web",
        written: ["README.md", "package.json", "index.html", "src/main.tsx"],
        version: "0.5.1",
      },
      next: [WITH_PAGES, `${SHAPE}: ${SKILLS}keeping-a-desk/SKILL.md`],
    });
  });

  it("writes nothing at all with --web where the package carries no shell, or the command does not know its version", async () => {
    for (const io of [
      { version: "0.5.1" },
      { version: "0.5.1", deskWebTemplate: async () => undefined },
      { version: "0.5.1", deskWebTemplate: async () => new Map<string, string>() },
    ]) {
      const at = fakeFiles("/work");
      const run = harness({
        fetch: consoleFor(ALICE).fetch,
        store: signedIn(),
        machine: at.machine,
        ...io,
      });
      expect(await runCli(["desk", "--web"], run.io)).toBe(EXIT.failed);
      expect(run.err()).toContain(
        "This command's package carries no shell of a desk's pages (template/desk-web): nothing is written. Without --web, the desk alone is written.",
      );
      expect(at.written).toEqual([]);
      expect(run.out()).toBe("");
    }
    const at = fakeFiles("/work");
    const unversioned = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: at.machine,
      deskWebTemplate: async () => SHELL,
    });
    expect(await runCli(["desk", "--web"], unversioned.io)).toBe(EXIT.failed);
    expect(unversioned.err()).toContain("This command does not know its version");
    expect(at.written).toEqual([]);
    // A path of the template that would leave web/ is written nowhere.
    const sly = fakeFiles("/work");
    const guarded = harness({
      fetch: consoleFor(ALICE).fetch,
      store: signedIn(),
      machine: sly.machine,
      version: "0.5.1",
      deskWebTemplate: async () =>
        new Map([
          ["../AGENTS.md", "mine now\n"],
          ["index.html", "ok\n"],
        ]),
    });
    expect(await runCli(["desk", "--web"], guarded.io)).toBe(EXIT.ok);
    expect(sly.files.get("/work/desk/AGENTS.md")).toContain("# AGENTS.md");
    expect([...sly.files.keys()].filter((path) => path.includes("/web/"))).toEqual([
      "/work/desk/web/index.html",
    ]);
  });

  it("says itself in full in its own help, and stays off the map, as what a person runs for themselves does", async () => {
    const { fetch } = fakeConsole({});
    const own = harness({ fetch });
    expect(await runCli(["help", "desk"], own.io)).toBe(EXIT.ok);
    expect(own.out()).toContain("console desk [<directory>] [--web]");
    expect(own.out()).toContain("A desk is bound to no project");
    expect(own.out()).toContain(
      "In an agent account's desk, which console agent setup settles, desk . --web writes that shell and nothing else.",
    );
    expect(own.out()).toContain("\n  check: Says whether the records a desk keeps read right.\n");
    // What it writes is the least, and what a desk keeps is its member's to say (ADR-0122).
    expect(own.out()).toContain(
      "It writes the least: README.md; AGENTS.md, the instructions of an agent that works for you there; CLAUDE.md, which points a product to them; and .gitignore.",
    );
    expect(own.out()).not.toContain("records/README.md");
    // The skill that shapes a desk is named with its place, as whoami names the board's.
    expect(own.out()).toContain(
      "How a desk is shaped to what its member asks to keep and to see is the skill keeping-a-desk, shipped with this command (in the skills folder of the package @skillcdn/console, which this build has none of beside it).\n",
    );
    const placed = harness({
      fetch,
      skillsDir: "C:\\npm\\node_modules\\@skillcdn\\console\\skills\\",
    });
    expect(await runCli(["help", "desk"], placed.io)).toBe(EXIT.ok);
    expect(placed.out()).toContain(
      "is the skill keeping-a-desk, shipped with this command: C:\\npm\\node_modules\\@skillcdn\\console\\skills\\keeping-a-desk\\SKILL.md\n",
    );
    // No other command's help names a skill of its own.
    const other = harness({ fetch, skillsDir: SKILLS });
    expect(await runCli(["help", "serve"], other.io)).toBe(EXIT.ok);
    expect(other.out()).not.toContain("shipped with this command");
    // The table names what a machine runs for itself in one row, last.
    const map = harness({ fetch });
    expect(await runCli([], map.io)).toBe(EXIT.ok);
    expect(map.out()).toContain("\nA machine's own\n  serve  desk  runner  ");
  });
});

describe("the check of a desk's records on the command line (ADR-0117)", () => {
  /** The records of a desk in memory, as the command is handed them: JSON as what it holds, any other file as its bytes. */
  function recordsOf(files: Readonly<Record<string, unknown>>, pointers: readonly string[] = []) {
    const text = (value: unknown): string =>
      typeof value === "string" ? value : JSON.stringify(value);
    const asked: string[] = [];
    const recordsAt: NonNullable<CliIo["recordsAt"]> = (directory) => {
      asked.push(directory);
      return {
        directory: directory === "." ? "/work/desk" : directory,
        files: {
          read: async (path) =>
            path in files && typeof files[path] !== "number" ? text(files[path]) : undefined,
          size: async (path) =>
            !(path in files)
              ? undefined
              : typeof files[path] === "number"
                ? (files[path] as number)
                : text(files[path]).length,
          pointer: async (path) => pointers.includes(path),
        },
      };
    };
    return { recordsAt, asked };
  }
  const RECORDS = {
    "index.json": { collections: [{ key: "ad-creatives", title: "Ad creatives" }] },
    "ad-creatives/collection.json": {
      title: "Ad creatives",
      statuses: [{ key: "used", label: "Used" }],
      metrics: [{ key: "clicks", label: "Clicks", unit: "count" }],
    },
    "ad-creatives/items.json": [
      {
        id: "c-001",
        title: "Morning commute",
        madeOn: "2026-11-03",
        status: "used",
        files: [{ label: "The video", path: "files/c-001.mp4" }],
      },
    ],
    "ad-creatives/uses.json": [{ item: "c-001", on: "2026-11-06", where: "Feed" }],
    "ad-creatives/metrics.json": [{ item: "c-001", on: "2026-11-06", values: { clicks: 36 } }],
    "ad-creatives/files/c-001.mp4": 480_000_000,
  };
  /** A console that must not be asked: the check reads files and nothing else. */
  const silent: CliIo["fetch"] = async () => {
    throw new Error("the check asks nothing of a console");
  };

  it("says that records read right, with how much each collection keeps, and asks nothing of a console", async () => {
    const at = recordsOf(RECORDS);
    const run = harness({ fetch: silent, recordsAt: at.recordsAt });
    expect(await runCli(["desk", "check"], run.io)).toBe(EXIT.ok);
    expect(at.asked).toEqual(["."]);
    expect(run.out()).toBe(
      [
        "The records in /work/desk read right: 1 collection.",
        "  ad-creatives: 1 item, 1 use, 1 row of figures",
        "",
      ].join("\n"),
    );
    expect(run.err()).toBe("");
    // Another desk is named, and at most one.
    const there = recordsOf(RECORDS);
    const named = harness({ fetch: silent, recordsAt: there.recordsAt });
    expect(await runCli(["desk", "check", "/srv/desks/alice"], named.io)).toBe(EXIT.ok);
    expect(there.asked).toEqual(["/srv/desks/alice"]);
    expect(named.out()).toContain("The records in /srv/desks/alice read right");
    const two = harness({ fetch: silent, recordsAt: there.recordsAt });
    expect(await runCli(["desk", "check", "one", "two"], two.io)).toBe(EXIT.usage);
    expect(two.err()).toContain("Say at most one directory: console desk check [<directory>]");
  });

  it("says that there are no records yet where the desk has no index, and that is no failure", async () => {
    const run = harness({
      fetch: silent,
      recordsAt: recordsOf({ "README.md": "# The records of this desk\n" }).recordsAt,
    });
    expect(await runCli(["desk", "check"], run.io)).toBe(EXIT.ok);
    expect(run.out()).toBe(
      "No collection is kept in /work/desk: records/index.json is not there. What else is under records/ is the desk's own shape, and not this check's to read. Where a collection is wanted, the skill keeping-a-desk says how one is kept (collections.md).\n",
    );
  });

  it("says each problem with its file and ends in 1, with what still reads", async () => {
    const run = harness({
      fetch: silent,
      recordsAt: recordsOf({
        ...RECORDS,
        "ad-creatives/items.json": [
          { id: "c-001", title: "Morning commute", madeOn: "3 November", status: "paused" },
        ],
        "ad-creatives/uses.json": "[ not json",
      }).recordsAt,
    });
    expect(await runCli(["desk", "check"], run.io)).toBe(EXIT.failed);
    expect(run.out()).toBe(
      [
        "records/ad-creatives/items.json: [0].madeOn is a day, written as 2026-11-15",
        "records/ad-creatives/uses.json: is not JSON",
        "",
      ].join("\n"),
    );
    expect(run.err()).toContain(
      "2 problems in the records of /work/desk. Mend the files and run this again.",
    );
    // One file wrong, and the collection that still reads is said with it.
    const partly = harness({
      fetch: silent,
      recordsAt: recordsOf({
        ...RECORDS,
        "ad-creatives/uses.json": [{ item: "c-404", on: "2026-11-06", where: "Feed" }],
      }).recordsAt,
    });
    expect(await runCli(["desk", "check"], partly.io)).toBe(EXIT.failed);
    expect(partly.out()).toBe(
      [
        "records/ad-creatives/uses.json: [0] names the item c-404, which is not there",
        "What reads:",
        "  ad-creatives: 1 item, 1 use, 1 row of figures",
        "",
      ].join("\n"),
    );
    expect(partly.err()).toContain("1 problem in the records of /work/desk.");
  });

  it("notes a file that git LFS has not fetched here, which is nothing wrong with the record", async () => {
    const run = harness({
      fetch: silent,
      recordsAt: recordsOf({ ...RECORDS, "ad-creatives/files/c-001.mp4": 133 }, [
        "ad-creatives/files/c-001.mp4",
      ]).recordsAt,
    });
    expect(await runCli(["desk", "check"], run.io)).toBe(EXIT.ok);
    expect(run.out()).toBe(
      [
        "note: records/ad-creatives/items.json: [0] (c-001) file files/c-001.mp4 is a git LFS pointer, not fetched on this machine: git lfs pull fetches it",
        "The records in /work/desk read right: 1 collection.",
        "  ad-creatives: 1 item, 1 use, 1 row of figures",
        "",
      ].join("\n"),
    );
  });

  it("notes a use dated before its item was made, and ends in 0: only the member knows which day is wrong", async () => {
    const run = harness({
      fetch: silent,
      recordsAt: recordsOf({
        ...RECORDS,
        "ad-creatives/uses.json": [{ item: "c-001", on: "2026-11-02", where: "The teaser" }],
        "ad-creatives/metrics.json": [{ item: "c-001", on: "2026-11-01", values: { clicks: 3 } }],
      }).recordsAt,
    });
    expect(await runCli(["desk", "check"], run.io)).toBe(EXIT.ok);
    expect(run.out()).toBe(
      [
        "note: records/ad-creatives/uses.json: [0] is dated 2026-11-02, before its item c-001 was made (2026-11-03)",
        "note: records/ad-creatives/metrics.json: [0] is dated 2026-11-01, before its item c-001 was made (2026-11-03)",
        "The records in /work/desk read right: 1 collection.",
        "  ad-creatives: 1 item, 1 use, 1 row of figures",
        "",
      ].join("\n"),
    );
    expect(run.err()).toBe("");
  });

  it("answers what it found as JSON with --json, and still ends in 1 where there is a problem", async () => {
    const run = harness({ fetch: silent, recordsAt: recordsOf(RECORDS).recordsAt });
    expect(await runCli(["desk", "check", "--json"], run.io)).toBe(EXIT.ok);
    expect(JSON.parse(run.out())).toEqual({
      directory: "/work/desk",
      found: true,
      problems: [],
      notes: [],
      collections: [{ key: "ad-creatives", items: 1, uses: 1, metricRows: 1 }],
    });
    const wrong = harness({
      fetch: silent,
      recordsAt: recordsOf({ ...RECORDS, "index.json": "nothing" }).recordsAt,
    });
    expect(await runCli(["desk", "check", "--json"], wrong.io)).toBe(EXIT.failed);
    expect(JSON.parse(wrong.out())).toMatchObject({
      found: true,
      problems: [{ file: "records/index.json", problem: "is not JSON" }],
    });
    // Where the command has no files to read, it says so.
    const nowhere = harness({ fetch: silent });
    expect(await runCli(["desk", "check"], nowhere.io)).toBe(EXIT.failed);
    expect(nowhere.err()).toContain("A desk's records cannot be read from here.");
  });
});
