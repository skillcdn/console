import {
  agentPath,
  CLAIM_PATH,
  connectPath,
  INVITATION_DAYS,
  REST_ROUTES,
  restAgentInvitationMadeSchema,
  restAgentInvitationStateSchema,
  restAgentSettingsSchema,
  restAgentSetupSchema,
  restClaimSchema,
  restConnectionSchema,
  restEventsSchema,
  restSessionsSchema,
  restTokenCreatedSchema,
} from "@skillcdn/console/api";
import { type CliIo, EXIT, runCli } from "@skillcdn/console/cli";
import { eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { agentInvitations } from "./db/schema.js";
import { apiOf, bearer, boardOf, errorOf, fromPages } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { SIGN_IN_URL } from "./testing/harness.js";

// The invitation that leads a machine to an agent account (ADR-0088): a code a supervisor makes,
// makes again and takes away, which opens the account's setup to whoever holds it and gives
// nobody the account. On a database of its own, with a clock the test moves.

const h = boardOf(process.env.TEST_DATABASE_URL, {
  providers: [createFixtureProvider("gh"), createFixtureProvider("google")],
  admins: ["alice"],
  listed: ["alice", "bob"],
  clock: { now: () => now },
});
const { get, send, readAs, sendAs, idOf, makeAgent } = apiOf(h);

let alice: string;
let bob: string;
let bobId: string;
let now = new Date("2026-11-10T09:00:00.000Z");

const DAY_MS = 86_400_000;
const INVITATION = agentPath("mira", "invitation");
const invite = async (headers: Record<string, string> = fromPages(alice)) =>
  await sendAs(restAgentInvitationMadeSchema, headers, "POST", INVITATION);
const standing = async (cookie: string) =>
  (await readAs(restAgentInvitationStateSchema, cookie, INVITATION)).invitation;
const setup = (code: string, headers: Record<string, string> = {}) =>
  get(headers, `${REST_ROUTES.setup}/${code}`);

beforeAll(async () => {
  alice = await h.signIn("alice");
  bob = await h.signIn("bob");
  bobId = await idOf(bob);
  await h.project(alice, { key: "ops", name: "Operations", visibility: "workspace" });
  await send(alice, "PATCH", REST_ROUTES.workspace, {
    handle: "acme",
    domain: "acme.example",
    services: { identity: { kind: "github" }, git: { kind: "github", organization: "acme" } },
  });
  await send(alice, "POST", REST_ROUTES.agents, {
    host: "gh",
    login: "carol",
    handle: "mira",
    name: "Mira",
    title: "Release engineer",
  });
});

describe("the invitation that leads a machine to an agent account (ADR-0088)", () => {
  it("is made by a supervisor, its code shown once, and stands for seven days", async () => {
    expect(await standing(alice)).toBeNull();
    const first = await sendAs(
      restAgentInvitationMadeSchema,
      alice,
      "POST",
      INVITATION,
      undefined,
      201,
    );
    expect(first.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(first.command).toBe(`console agent setup --console ${SIGN_IN_URL} --code ${first.code}`);
    expect(first.invitation).toMatchObject({
      by: { login: "Alice" },
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + INVITATION_DAYS * DAY_MS).toISOString(),
    });
    // What stands says when and by whom, and never the code; the row holds its hash alone.
    const kept = await standing(alice);
    expect(kept).toEqual(first.invitation);
    expect(JSON.stringify(kept)).not.toContain(first.code);
    const [row] = await drizzleOf(h.database).select().from(agentInvitations);
    expect(row?.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain(first.code);

    // Made again, the code before opens nothing.
    const second = await invite();
    expect(second.code).not.toBe(first.code);
    expect((await setup(first.code)).status).toBe(404);
    expect((await setup(second.code)).status).toBe(200);
    // Nothing of it is on the board's feed.
    const feed = await (await get(alice, `${REST_ROUTES.events}?after=0`)).text();
    expect(restEventsSchema.safeParse(JSON.parse(feed)).success).toBe(true);
    expect(feed).not.toContain(second.code);
    expect(feed).not.toContain("invit");
  });

  it("is a supervisor's to make and to take away, on the pages or through their agent", async () => {
    // Bob sees the account and supervises nothing of it.
    for (const [method, expected] of [
      ["GET", 403],
      ["POST", 403],
      ["DELETE", 403],
    ] as const) {
      const refused = await send(bob, method, INVITATION);
      expect(refused.status, method).toBe(expected);
      expect(await errorOf(refused)).toBe("auth.forbidden");
    }
    expect((await send({ cookie: alice }, "POST", INVITATION)).status).toBe(403);
    // Nobody at all: asked from the pages it is nobody signed in, and from elsewhere it is not asked.
    expect((await send({ origin: SIGN_IN_URL }, "POST", INVITATION)).status).toBe(401);
    expect((await get({}, INVITATION)).status).toBe(401);
    expect((await send({}, "POST", INVITATION)).status).toBe(403);
    expect((await send(alice, "POST", agentPath("nobody", "invitation"))).status).toBe(404);
    // Its manager is a supervisor, and so is an agent of theirs (ADR-0021).
    const mira = (await (await get(alice, agentPath("mira"))).json()) as {
      person: { id: string };
    };
    await send(alice, "PATCH", `${REST_ROUTES.people}/${mira.person.id}`, {
      managerId: bobId,
    });
    const bobsAgent = (
      await sendAs(restTokenCreatedSchema, bob, "POST", REST_ROUTES.tokens, { name: "Claude Code" })
    ).secret;
    const through = await invite(bearer(bobsAgent));
    expect(through.invitation.by?.login).toBe("bob");
    // Taken away, its code opens nothing; taken away again, it is gone already.
    expect((await send(bob, "DELETE", INVITATION)).status).toBe(204);
    expect((await setup(through.code)).status).toBe(404);
    expect(await standing(bob)).toBeNull();
    expect((await send(bob, "DELETE", INVITATION)).status).toBe(204);
  });

  it("opens the account's setup to whoever holds the code, signed in or not, and says nothing secret", async () => {
    const { code } = await invite();
    const opened = await setup(code);
    expect(opened.status).toBe(200);
    expect(opened.headers.get("cache-control")).toBe("no-store");
    const text = await opened.text();
    expect(restAgentSetupSchema.parse(JSON.parse(text))).toEqual({
      account: {
        handle: "mira",
        name: "Mira",
        title: "Release engineer",
        login: "carol",
        host: "gh",
        avatarParts: expect.any(Object),
      },
      // None is kept yet: the setup says the product it finds.
      driver: null,
      workspace: {
        name: "Acme",
        handle: "acme",
        domain: "acme.example",
        services: {
          identity: { kind: "github" },
          git: { kind: "github", organization: "acme" },
          messengers: [],
        },
      },
      console: { url: SIGN_IN_URL },
      expiresAt: new Date(now.getTime() + INVITATION_DAYS * DAY_MS).toISOString(),
    });
    // Nothing by which the account or anyone is entered, and nobody else of the workspace.
    for (const word of ["secret", "token", "password", "session", "email", "Alice", "bob", 'id"']) {
      expect(text, word).not.toContain(word);
    }
    // As a person types one: any case, with or without the hyphen.
    expect((await setup(code.toLowerCase().replace("-", ""))).status).toBe(200);
    expect((await setup(code, { cookie: bob })).status).toBe(200);
    // The product a supervisor said beforehand is what the setup looks for on the machine.
    for (const driver of ["codex", null]) {
      const said = await send(bob, "PATCH", "/api/v1/agents/mira/settings", {
        settings: { driver },
      });
      expect(said.status).toBe(200);
      expect(restAgentSetupSchema.parse(await (await setup(code)).json()).driver).toBe(driver);
    }

    // A code nobody made, or no code at all, opens nothing, and says the same.
    for (const wrong of [
      "AAAA-AAAA",
      "ABCD",
      "not-a-code",
      "ABCD-EFG1",
      "%00%00%00%00-%00%00%00%00",
    ]) {
      const refused = await setup(wrong);
      expect(refused.status, wrong).toBe(404);
      expect(await errorOf(refused)).toBe("setup.not_found");
    }
  });

  it("ends with its day, with its account, and when the account's command has signed in", async () => {
    const { code } = await invite();
    now = new Date(now.getTime() + INVITATION_DAYS * DAY_MS - 1000);
    expect((await setup(code)).status).toBe(200);
    now = new Date(now.getTime() + 2000);
    expect((await setup(code)).status).toBe(404);
    expect(await standing(alice)).toBeNull();

    // An account that is out is led to by nothing.
    const fresh = await invite();
    const mira = (await (await get(alice, agentPath("mira"))).json()) as {
      person: { id: string };
    };
    const account = `${REST_ROUTES.people}/${mira.person.id}`;
    await send(alice, "PATCH", account, { status: "deactivated" });
    expect((await setup(fresh.code)).status).toBe(404);
    await send(alice, "PATCH", account, { status: "active" });
    expect((await setup(fresh.code)).status).toBe(200);

    // The account signs in as itself, and its command with it: the invitation has done its work.
    const carol = await h.signIn("carol");
    const connection = await sendAs(restConnectionSchema, {}, "POST", REST_ROUTES.connect, {
      agent: "console",
      as: "self",
    });
    // A browser signed in is not a command signed in: the code still stands.
    expect((await setup(fresh.code)).status).toBe(200);
    await send(carol, "POST", connectPath(connection.code, "approve"));
    const claim = await sendAs(restClaimSchema, {}, "POST", CLAIM_PATH, {
      secret: connection.secret,
    });
    expect(claim.status).toBe("signed_in");
    expect((await setup(fresh.code)).status).toBe(404);
    expect(await standing(alice)).toBeNull();
    expect(
      await drizzleOf(h.database)
        .select()
        .from(agentInvitations)
        .where(eq(agentInvitations.personId, mira.person.id)),
    ).toEqual([]);
  });

  it("sets a machine up from its line: the command signed in as the account, and as nobody else", async () => {
    /** The command on a machine that touches nothing: what it said, kept and wrote. */
    const onMachine = () => {
      const out: string[] = [];
      const err: string[] = [];
      const files = new Map<string, string>();
      let kept: Parameters<CliIo["store"]["save"]>[0] | undefined;
      const machine: NonNullable<CliIo["machine"]> = {
        // A platform the package has no service for yet: nothing is run here.
        platform: "freebsd",
        user: "mira",
        home: "/home/mira",
        uid: 1001,
        self: ["/usr/bin/node", "/opt/console/dist/cli/main.js"],
        searchPath: "/usr/bin:/bin",
        passing: ["/tmp"],
        real: (path) => path,
        path: (...parts) => {
          const [first = "", ...rest] = parts;
          const base =
            first === "." ? "/home/mira" : first.startsWith("/") ? first : `/home/mira/${first}`;
          return [base, ...rest].join("/");
        },
        // The machine has the agent's browser where the program that starts it with no window
        // looks for it (ADR-0151); `files` is what the command wrote, and nothing else.
        exists: async (path) => files.has(path) || path === "/opt/google/chrome/chrome",
        read: async (path) => files.get(path),
        holds: async () => false,
        list: async () => undefined,
        write: async (path, text) => {
          files.set(path, text);
        },
        // The machine has what a setup looks for (ADR-0140): a program asked for its version
        // answers, the product's command and the program that drives the browser among them.
        // Nothing else is run here.
        run: async (_command, args) =>
          args.join(" ") === "--version"
            ? { code: 0, out: "", err: "" }
            : { code: null, out: "", err: "nothing is run here" },
        open: async () => false,
      };
      const io: CliIo = {
        env: {},
        stdout: (text) => {
          out.push(text);
        },
        stderr: (text) => {
          err.push(text);
        },
        fetch: async (url, init) => h.app.fetch(new Request(url, init)),
        readStdin: async () => "",
        hostname: "mac-mini",
        readFile: async () => {
          throw new Error("no files here");
        },
        readBytes: async () => {
          throw new Error("no files here");
        },
        writeBytes: async () => {
          throw new Error("nowhere to write");
        },
        store: {
          load: async () => kept,
          save: async (credentials) => {
            kept = credentials;
            return "nowhere";
          },
          clear: async () => {
            kept = undefined;
          },
        },
        directory: { load: async () => undefined, save: async () => "nowhere" },
        sleep: () => new Promise((resolve) => setTimeout(resolve, 5)),
        now: () => now.getTime(),
        machine,
      };
      /** The code the command shows for the page, once it has. */
      const shown = async (): Promise<string> => {
        for (let tries = 0; tries < 400; tries += 1) {
          const code = out.join("").match(/shows the code ([A-Z2-9]{4}-[A-Z2-9]{4})/)?.[1];
          if (code !== undefined) {
            return code;
          }
          await new Promise((resolve) => setTimeout(resolve, 5));
        }
        throw new Error(`the command showed no code: ${err.join("")}`);
      };
      return { io, out, err, files, kept: () => kept, shown };
    };
    const commandsOf = async (cookie: string) =>
      (await readAs(restSessionsSchema, cookie, REST_ROUTES.sessions)).items.filter(
        (session) => session.kind === "command",
      );

    const { code } = await invite();
    const line = ["agent", "setup", "--console", SIGN_IN_URL, "--code", code];

    // Another account at the browser says that the command is it: the command gives that sign-in
    // up, sets nothing up, and the invitation stands for the account.
    await makeAgent(alice, { login: "dana", handle: "juno", name: "Juno" });
    const dana = await h.signIn("dana");
    const mistaken = onMachine();
    const refused = runCli(line, mistaken.io);
    await send(dana, "POST", connectPath(await mistaken.shown(), "approve"));
    expect(await refused).toBe(EXIT.failed);
    expect(mistaken.err.join("")).toContain(
      "The page said that this command is dana, who is not @mira.",
    );
    expect(mistaken.kept()).toBeUndefined();
    expect(mistaken.files.size).toBe(0);
    expect(await commandsOf(dana)).toEqual([]);
    expect((await setup(code)).status).toBe(200);

    // A person there is told that it is the account's to say, and the command waits on. The
    // account says so itself: the command is the account's from then on, the desk is written,
    // and the invitation has done its work.
    const carol = await h.signIn("carol");
    const own = onMachine();
    const done = runCli(line, own.io);
    const approving = connectPath(await own.shown(), "approve");
    expect(await errorOf(await send(bob, "POST", approving))).toBe("connect.agent_account_only");
    await send(carol, "POST", approving);
    expect(await done, own.err.join("")).toBe(EXIT.ok);
    expect(own.out.join("")).toContain("# Setting up @mira\n");
    expect(own.out.join("")).toContain("Signed in as @mira");
    expect(own.kept()).toMatchObject({
      default: SIGN_IN_URL,
      logins: [{ url: SIGN_IN_URL, account: "carol", self: true }],
    });
    expect([...own.files.keys()].sort()).toEqual(
      [".gitignore", "AGENTS.md", "CLAUDE.md", "README.md", "runner.json"].map(
        (name) => `/home/mira/desk/${name}`,
      ),
    );
    // What the look at the machine found is what the runner starts with: a browser with no
    // window, which nobody said another than (ADR-0151), in the desk's own file; and the
    // product at the console, with the account's settings, and not in the file (ADR-0385).
    const desk = JSON.parse(own.files.get("/home/mira/desk/runner.json") ?? "{}");
    expect(desk).toMatchObject({ browser: "headless" });
    expect(desk).not.toHaveProperty("driver");
    const { settings } = await readAs(
      restAgentSettingsSchema,
      alice,
      agentPath("mira", "settings"),
    );
    expect(settings).toEqual({ driver: "claude" });
    // The desk says the services as the workspace names them, for this account.
    expect(own.files.get("/home/mira/desk/AGENTS.md")).toContain("@mira");
    expect(own.files.get("/home/mira/desk/AGENTS.md")).toContain("acme-mira");
    expect(own.out.join("")).toContain("No service keeps a runner running on freebsd yet");
    expect((await setup(code)).status).toBe(404);
    expect(await standing(alice)).toBeNull();
    // The account's page shows the OS account and the machine beside the session.
    const names = (await commandsOf(carol)).map((session) => session.name);
    expect(names).toContain("console as mira on mac-mini");

    // The account's own command derives the machine again; a person's does not.
    const secret = own.kept()?.logins[0]?.token ?? "";
    const again = onMachine();
    expect(
      await runCli(["agent", "setup", "--refresh", "--desk", "/home/mira/desk"], {
        ...again.io,
        env: { CONSOLE_URL: SIGN_IN_URL, CONSOLE_TOKEN: secret },
      }),
      again.err.join(""),
    ).toBe(EXIT.ok);
    expect(again.out.join("")).toContain("The services Acme names now, with what @mira is called");
    expect(again.out.join("")).toContain("git: GitHub, as acme-mira");
  });
});
