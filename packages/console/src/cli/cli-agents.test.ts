import { describe, expect, it } from "vitest";
import { EXIT, ownWakeMoment, runCli } from "./cli.js";
import { COMMAND_HELP } from "./help.js";
import { BOB, DECISION, ME, PERSON, RUN, TASK, WHEN } from "./testing/board.js";
import {
  accounts,
  fakeConsole,
  harness,
  IN,
  MISSING,
  NO_LISTENS,
  NO_TURNS,
  OPEN_RUNS,
  SIGNED_IN,
} from "./testing/cli.js";

// Agent accounts: made, read, told, woken and set, by whoever supervises them and by the account itself.

describe("configuring, as the person", () => {
  it("lists the agent accounts, reads one by its handle, and writes its avatar as a picture file (ADR-0084)", async () => {
    const parts = {
      set: 1,
      palette: 0,
      ground: 0,
      form: 1,
      material: 0,
      accent: 0,
      vein: 7,
    };
    const mira = {
      person: {
        ...BOB,
        id: "0199c4d8-0000-7000-8000-000000000009",
        login: "mira@acme.example",
        name: "Mira",
        kind: "agent",
        handle: "mira",
        title: "Release engineer",
        avatarParts: parts,
        invited: true,
      },
      manager: BOB,
      supervised: true,
      state: null,
      runner: null,
    };
    const { fetch } = fakeConsole({
      "GET /api/v1/agents": [
        { body: { items: [mira] } },
        { body: { items: [] } },
        { body: { items: [mira] } },
      ],
      "GET /api/v1/agents/mira": { body: mira },
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agents"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      "@mira  Mira, Release engineer  (signs in as mira@acme.example, reports to bob, not signed in yet)\n",
    );
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agents"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toContain("No agent accounts that you see.");
    // By its handle, with the @ people call it by or without.
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "@mira"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toBe(
      "@mira  Mira, Release engineer  (signs in as mira@acme.example, reports to bob, not signed in yet)\nstate: no runner has been heard from yet\nYou supervise it: an administrator, or above it in the reporting line.\n",
    );
    // Where it listens at a messenger by its own word (ADR-0190) is read with it, by its
    // supervisors and by the account: a line each, as its own command names a place.
    const listening = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira": { body: mira },
      "GET /api/v1/agents/mira/listens": {
        body: {
          items: [
            { source: "slack", place: "C0OPS", off: true, at: WHEN },
            { source: "slack", place: "C0OPS:1762800000.000100", off: false, at: WHEN },
          ],
          revision: 2,
        },
      },
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const heard = harness({ fetch: listening.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "mira"], heard.io)).toBe(EXIT.ok);
    expect(heard.out()).toBe(
      [
        "@mira  Mira, Release engineer  (signs in as mira@acme.example, reports to bob, not signed in yet)",
        "state: no runner has been heard from yet",
        "listens at a messenger, by its own word:",
        `  slack:C0OPS  left out of what is gathered, since ${WHEN}`,
        `  slack:C0OPS:1762800000.000100  the thread followed, since ${WHEN}`,
        "You supervise it: an administrator, or above it in the reporting line.",
        "",
      ].join("\n"),
    );
    const asJson = harness({ fetch: listening.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "mira", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out()).listens).toHaveLength(2);
    // The picture is drawn here, from the parts: a PNG of 1024 pixels a side.
    const written: { path: string; name: string; bytes: Uint8Array }[] = [];
    const drawn = harness({
      fetch,
      env: SIGNED_IN,
      writeBytes: async (path, bytes, name) => {
        written.push({ path, name, bytes });
        return `/home/mira/${path}`;
      },
    });
    expect(await runCli(["agent", "mira", "--avatar", "me.png"], drawn.io)).toBe(EXIT.ok);
    expect(drawn.out()).toBe(
      "The avatar of @mira is written to /home/mira/me.png: a PNG of 1024 pixels a side, for its profile elsewhere.\n",
    );
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ path: "me.png", name: "mira.png" });
    const png = written[0]?.bytes ?? new Uint8Array();
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(1024);
    expect(await runCli(["agent"], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.usage);
  });

  it("makes an agent account for an administrator, from flags, with what is left out proposed (ADR-0084)", async () => {
    const made = {
      person: {
        ...BOB,
        id: "0199c4d8-0000-7000-8000-000000000009",
        login: "acme-mira",
        name: "Mira",
        kind: "agent",
        handle: "mira",
        title: "Release engineer",
        invited: true,
      },
      manager: BOB,
      supervised: true,
      state: null,
      runner: null,
      firstSignIn: "login",
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      "POST /api/v1/agents": [
        { status: 201, body: made },
        { status: 201, body: { ...made, manager: null } },
        {
          status: 409,
          body: { error: { code: "agent.handle_taken", message: "Another has it." } },
        },
      ],
    });
    const full = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "agent",
          "new",
          "@mira",
          "--login",
          "acme-mira",
          "--title",
          "Release engineer",
          "--manager",
          "bob",
          "--seed",
          "s-1",
        ],
        full.io,
      ),
    ).toBe(EXIT.ok);
    // The host is read off the login and the name off the handle. No project is sent, the
    // directory's neither: an account is made in none (ADR-0181).
    expect(calls.find((call) => call.key === "POST /api/v1/agents")?.body).toEqual({
      host: "gh",
      login: "acme-mira",
      handle: "mira",
      name: "Mira",
      title: "Release engineer",
      avatarSeed: "s-1",
      managerId: BOB.id,
    });
    expect(full.out()).toContain(
      "@mira  Mira, Release engineer  (signs in as acme-mira, reports to bob, not signed in yet, its account not confirmed)",
    );
    // The account it signs in with is named, and when it has to be there; who makes it at the
    // provider is the organization's to say, and the command says nothing of it (ADR-0094). A
    // login at a git host goes to whoever registers it: there the account is held already.
    expect(full.out()).toContain(
      "It signs in as acme-mira: not confirmed, since this console reads no organization at the git host. That account has to be the organization's own at the git host already, since until its first sign-in binds it here the console lets in whoever holds that login.",
    );
    expect(full.out()).not.toContain("is made at the provider before its machine is set up");
    expect(full.out()).not.toMatch(/a person makes|person's to make|terms/i);
    // Where what setting it up takes is, how a private project lists it, by a line that runs
    // once the key is put in, and what comes next: a machine.
    expect(full.out()).toContain(
      "What setting it up takes waits on its record as the console's first message to it, which its runner hands it when it first starts. It is made in no project, and a private one lists it as any member: console member add acme-mira --project <key>",
    );
    expect(full.out()).not.toContain("Its first task");
    expect(full.out()).toContain("Next, a machine: console agent invite mira");
    // The least there is to say: the handle and the login; whoever makes it is its manager.
    const least = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "mira", "--login", "mira@acme.example"], least.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({
      host: "google",
      login: "mira@acme.example",
      handle: "mira",
      name: "Mira",
    });
    expect(least.out()).not.toContain("Its first task");
    // A Workspace makes its own addresses, so the account may be made on the way.
    expect(least.out()).toContain(
      "It signs in as acme-mira: that account is made at the provider before its machine is set up",
    );
    const taken = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "mira", "--login", "x"], taken.io)).toBe(EXIT.failed);
    const unsaid = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "mira"], unsaid.io)).toBe(EXIT.usage);
    expect(unsaid.err()).toContain("--login <login>");
    expect(unsaid.err()).not.toContain("--project");
  });

  it("says what the first sign-in of an account at a git host is held to (ADR-0126)", async () => {
    const waiting = (firstSignIn: string) => ({
      person: {
        ...BOB,
        id: "0199c4d8-0000-7000-8000-000000000009",
        login: "acme-mira",
        name: "Mira",
        kind: "agent",
        handle: "mira",
        invited: true,
      },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
      firstSignIn,
    });
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents": [
        { status: 201, body: waiting("account") },
        { status: 201, body: waiting("member") },
        { status: 201, body: waiting("login") },
      ],
      "GET /api/v1/agents/mira": { body: waiting("member") },
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const said = async () => {
      const run = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["agent", "new", "mira", "--login", "acme-mira"], run.io)).toBe(EXIT.ok);
      return run.out();
    };
    // The host said which account the login is: that account alone is let in as it.
    const confirmed = await said();
    expect(confirmed).toContain(
      "(signs in as acme-mira, not signed in yet, its account confirmed at the host)",
    );
    expect(confirmed).toContain(
      "It signs in as acme-mira: confirmed at the git host, so that account alone is let in as it, whatever it is called by then.",
    );
    expect(confirmed).not.toContain("whoever holds that login");
    // The organization had no member called so, or could not be asked: not confirmed, and the
    // organization's word at its sign-in is what lets it in.
    const member = await said();
    expect(member).toContain("not signed in yet, its account not confirmed)");
    expect(member).toContain(
      "It signs in as acme-mira: not confirmed, since the organization at the git host has no member called so, or could not be asked. It is let in once it is a member there, and nobody else is under that login.",
    );
    // A console that reads no organization there: not confirmed, and why the account has to be
    // the organization's already.
    const login = await said();
    expect(login).toContain("not signed in yet, its account not confirmed)");
    expect(login).toContain(
      "It signs in as acme-mira: not confirmed, since this console reads no organization at the git host. That account has to be the organization's own at the git host already, since until its first sign-in binds it here the console lets in whoever holds that login.",
    );
    // An account read later says it on its line.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "mira"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain(
      "(signs in as acme-mira, not signed in yet, its account not confirmed)",
    );
  });

  it("makes a member an agent account only where that is said (ADR-0104)", async () => {
    const converted = {
      person: { ...BOB, kind: "agent", handle: "bolt", name: "Bolt" },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
    };
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/agents": [
        {
          status: 409,
          body: {
            error: { code: "agent.login_is_member", message: "A member carries the login." },
          },
        },
        { status: 201, body: converted },
      ],
    });
    // Unsaid, the console refuses, and the command says the two ways on.
    const unsaid = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "bolt", "--login", "bob"], unsaid.io)).toBe(EXIT.failed);
    expect(calls.at(-1)?.body).not.toHaveProperty("convert");
    expect(unsaid.err()).toContain("agent.login_is_member");
    expect(unsaid.err()).toContain("nothing was changed");
    expect(unsaid.err()).toContain("--convert");
    // Said, it is sent, and the answer says what became of the member.
    const said = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "new", "bolt", "--login", "bob", "--convert"], said.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toMatchObject({ login: "bob", handle: "bolt", convert: true });
    expect(said.out()).toContain("bob is an agent account from now on, with everything it did.");
    // The flag is in the command's own help, with the refusal it answers.
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "agent", "new"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("[--seed <seed>] [--convert]");
    expect(help.out()).toContain("agent.login_is_member");
  });

  it("sends an agent account a signal for a supervisor, and reads the record of them (ADR-0085)", async () => {
    const sent = (over: Record<string, unknown>) => ({
      number: 7,
      kind: "tell",
      by: BOB,
      agent: "Claude Code",
      plugin: null,
      source: "person",
      key: null,
      text: "",
      set: null,
      attachments: [],
      at: WHEN,
      ...over,
    });
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/signals": [
        { status: 201, body: sent({ text: "Hold the release." }) },
        { status: 201, body: sent({ number: 8, kind: "interrupt", text: "From a file." }) },
        { status: 201, body: sent({ number: 8, kind: "interrupt" }) },
        { status: 201, body: sent({ number: 9, kind: "stop" }) },
        {
          status: 201,
          body: sent({ number: 10, kind: "set", set: { model: "opus", effort: null } }),
        },
        {
          status: 400,
          body: { error: { code: "signal.not_offered", message: "Its product offers no such." } },
        },
      ],
      "GET /api/v1/agents/mira/signals?before=9&limit=2": {
        body: {
          items: [
            sent({ number: 8, kind: "interrupt", text: "From a file,\n  on two lines." }),
            sent({ number: 7, by: null, agent: null, source: "board", key: "#412", kind: "wake" }),
          ],
          more: true,
          delivered: 7,
        },
      },
      "GET /api/v1/agents/me/signals": { body: { items: [], more: false, delivered: 0 } },
      "GET /api/v1/agents/me/wakes": { body: { items: [] } },
    });
    const told = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "tell", "@mira", "Hold the release."], told.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ kind: "tell", text: "Hold the release." });
    expect(told.out()).toBe(
      `Sent to @mira: #7  tell  bob through Claude Code  ${WHEN}  Hold the release.\n`,
    );
    // The words from a file, or from standard input, as a report's are.
    const filed = harness({ fetch, env: SIGNED_IN, readFile: async () => "From a file.\n" });
    expect(await runCli(["agent", "interrupt", "mira", "--file", "words.md"], filed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ kind: "interrupt", text: "From a file." });
    // An interrupt without words stops the turn so that what the agent was told is read now.
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "interrupt", "mira"], bare.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ kind: "interrupt" });
    // A stop needs no words, and sends none.
    const stopped = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "stop", "mira"], stopped.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ kind: "stop" });
    expect(stopped.out()).toBe(`Sent to @mira: #9  stop  bob through Claude Code  ${WHEN}\n`);
    // The model and the effort: what is named changes, `none` is the product's own again.
    const set = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "set", "mira", "--model", "opus", "--effort", "none"], set.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ kind: "set", set: { model: "opus", effort: null } });
    expect(set.out()).toContain("#10  set  bob through Claude Code");
    expect(set.out()).toContain("model opus, effort the product's own");
    const refused = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "set", "mira", "--model", "gpt"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain("Its product offers no such.");

    // What is not said is asked for, before the console is.
    const asked = calls.length;
    for (const args of [
      ["agent", "tell", "mira"],
      ["agent", "tell", "mira", "   "],
      ["agent", "interrupt"],
      ["agent", "stop"],
      ["agent", "stop", "mira", "words", "more"],
      ["agent", "set", "mira"],
      ["agent", "set"],
      ["agent", "signals"],
      ["agent", "signals", "mira", "--limit", "0"],
      ["agent", "signals", "mira", "--limit", "many"],
      ["agent", "signals", "mira", "--before", "-3"],
    ]) {
      const unsaid = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
    }
    expect(calls.length).toBe(asked);

    // The record, the newest first, a line each, and where it goes on. Each line says whether
    // its signal is delivered, by the number the record is delivered to (ADR-0131); a line of a
    // signal just sent, above, and of a console that does not say, says nothing of it.
    const record = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "signals", "@mira", "--limit", "2", "--before", "9"], record.io),
    ).toBe(EXIT.ok);
    expect(record.out()).toBe(
      [
        `#8  interrupt  waiting  bob through Claude Code  ${WHEN}  From a file, on two lines.`,
        `#7  wake  delivered  board: #412  ${WHEN}`,
        "More before: console agent signals mira --before 7",
        "",
      ].join("\n"),
    );
    // The account's own, as `me`.
    const mine = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "signals", "me"], mine.io)).toBe(EXIT.ok);
    expect(mine.out()).toBe("No signal yet.\n");
  });

  it("tells an account a word that waits, and marks a signal that waits in the record (ADR-0214)", async () => {
    const signal = (over: Record<string, unknown>) => ({
      number: 7,
      kind: "tell",
      by: BOB,
      agent: null,
      plugin: null,
      source: "person",
      key: null,
      text: "The release went out.",
      set: null,
      attachments: [],
      at: WHEN,
      ...over,
    });
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/signals": { status: 201, body: signal({ waits: true }) },
      "GET /api/v1/agents/mira/wakes": { body: { items: [] } },
      "GET /api/v1/agents/mira/signals": {
        body: {
          items: [
            signal({ number: 9, by: null, source: "board", key: "ops#4", kind: "wake", text: "" }),
            signal({
              number: 8,
              by: null,
              source: "board",
              key: "ops#3",
              kind: "wake",
              text: "",
              waits: true,
            }),
            signal({ waits: true }),
          ],
          more: false,
          delivered: 7,
        },
      },
    });
    const told = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "tell", "mira", "The release went out.", "--waits"], told.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({
      kind: "tell",
      text: "The release went out.",
      waits: true,
    });
    expect(told.out()).toBe(
      `Sent to @mira: #7  tell (waits)  bob  ${WHEN}  The release went out.\n`,
    );
    // A signal that wakes is said with nothing beside it.
    const record = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "signals", "mira"], record.io)).toBe(EXIT.ok);
    expect(record.out()).toBe(
      [
        `#9  wake  waiting  board: ops#4  ${WHEN}`,
        `#8  wake (waits)  waiting  board: ops#3  ${WHEN}`,
        `#7  tell (waits)  delivered  bob  ${WHEN}  The release went out.`,
        "",
      ].join("\n"),
    );
    // Only a tell may wait: the flag is no other signal's, and nothing is sent.
    const asked = calls.length;
    for (const kind of ["interrupt", "stop", "restart", "wake", "reset"]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["agent", kind, "mira", "--waits"], refused.io), kind).toBe(EXIT.usage);
    }
    expect(calls.length).toBe(asked);
  });

  it("reads where an account's turns went and what they cost in tokens, a day at a time, and says its conversation where the account is read (ADR-0233, ADR-0265)", async () => {
    const NOW = Date.parse("2031-03-03T01:00:00.000Z");
    const turn = (over: Record<string, unknown>) => ({
      session: "0199c4d8-0000-7000-8000-00000000a001",
      n: 2,
      begun: "2031-03-03T00:10:00.000Z",
      last: "2031-03-03T00:14:12.000Z",
      received: "2031-03-03T00:10:00.500Z",
      how: "completed",
      woke: [{ number: 812, source: "person", kind: "tell", key: null, waited: false }],
      tools: 9,
      subagentTools: 3,
      read: 512_331,
      cached: 498_002,
      written: 1_204,
      context: 43_093,
      ...over,
    });
    const conversation = {
      since: "2031-03-01T08:00:00.000Z",
      from: "compacted",
      sessions: 2,
      last: { at: "2031-03-03T00:14:12.000Z", read: 512_331, context: 43_093 },
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/turns?since=2031-03-02T00%3A00%3A00.000Z&limit=3": {
        body: {
          items: [
            turn({}),
            turn({
              n: 1,
              begun: "2031-03-03T00:02:00.000Z",
              last: "2031-03-03T00:02:12.000Z",
              woke: [],
              tools: 0,
              subagentTools: 0,
              read: null,
              cached: null,
              written: null,
              context: null,
            }),
            turn({
              begun: "2031-03-02T23:50:00.000Z",
              last: "2031-03-03T00:55:00.000Z",
              received: "2031-03-02T23:50:00.500Z",
              how: "failed",
              woke: [
                // A word of the runner's own came first (ADR-0237).
                { number: null, source: "runner", kind: "back", key: null, waited: false },
                { number: 811, source: "board", kind: "wake", key: "ops#4", waited: true },
              ],
              tools: 1,
              subagentTools: 0,
              // Counted by a runner that says what was read alone, as one before this line does.
              read: 9_000,
              cached: null,
              written: null,
              context: null,
            }),
          ],
          more: true,
          since: "2031-03-02T00:00:00.000Z",
          conversation,
        },
      },
      "GET /api/v1/agents/mira/turns?since=2031-03-03T01%3A00%3A00.000Z&limit=1": {
        body: { items: [], more: false, since: "2031-03-03T01:00:00.000Z", conversation },
      },
      "GET /api/v1/agents/mira/turns?since=2031-02-24T00%3A00%3A00.000Z": NO_TURNS,
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira": {
        body: {
          ...accounts("mira")["GET /api/v1/agents"].body.items[0],
          hours: { dayStart: "09:00", dayEnd: null },
        },
      },
    });
    const read = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "turns", "mira", "--limit", "3"], read.io)).toBe(EXIT.ok);
    const said =
      "context 43,093 tokens at its last counted turn, done 2031-03-03T00:14:12.000Z; compacted by the product 2031-03-01T08:00:00.000Z, through 2 sessions";
    expect(read.out()).toBe(
      [
        `conversation: ${said}`,
        "2031-03-03: 2 turns, 1 calling no tool; tokens: 512,331 in (498,002 cached), 1,204 out, by 1 turn the product counted",
        "  00:10:00  4m 12s  completed  woken by #812 tell (person)  9 tool calls, 3 more by sub-agents  tokens: 512,331 in (498,002 cached), 1,204 out, context 43,093",
        "  00:02:00  12s  completed  begun by the product itself  no tool",
        "2031-03-02: 1 turn; tokens: 9,000 in, by 1 turn the product counted",
        "  23:50:00  1h 05m  failed  woken by the runner (back from a usage limit), #811 wake (board: ops#4, waited)  1 tool call  tokens: 9,000 in",
        "More before: console agent turns mira --since 2031-03-02 --before 2031-03-02T23:50:00.500Z",
        "",
      ].join("\n"),
    );
    // No line says a size in bytes: what a conversation holds is said in tokens.
    expect(read.out()).not.toContain("bytes");
    // How large the conversation is, where the account is read.
    const one = harness({ fetch, env: SIGNED_IN, now: () => NOW });
    expect(await runCli(["agent", "mira"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain(`\nconversation: ${said}\n`);

    // A day is a date, today, yesterday or some days back; nothing else is sent.
    const asked = calls.length;
    for (const args of [
      ["agent", "turns"],
      ["agent", "turns", "mira", "--since", "tomorrow"],
      ["agent", "turns", "mira", "--since", "2031-02-30"],
      ["agent", "turns", "mira", "--limit", "0"],
      ["agent", "turns", "mira", "--limit", "201"],
      ["agent", "turns", "mira", "--before", "soon"],
    ]) {
      const unsaid = harness({ fetch, env: SIGNED_IN, now: () => NOW });
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
    }
    expect(calls.length).toBe(asked);
    // Some days back, as typed: a number below zero after the option is its value.
    for (const args of [
      ["agent", "turns", "mira", "--since", "-7"],
      ["agent", "turns", "mira", "--since=-7"],
    ]) {
      const back = harness({ fetch, env: SIGNED_IN, now: () => NOW });
      expect(await runCli(args, back.io), args.join(" ")).toBe(EXIT.ok);
      expect(calls.at(-1)?.key, args.join(" ")).toBe(
        "GET /api/v1/agents/mira/turns?since=2031-02-24T00%3A00%3A00.000Z",
      );
    }
  });

  it("tells an account that nobody supervises themselves, before anything is sent and where the console refuses (ADR-0180)", async () => {
    const mira = {
      ...ME,
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console as mira on mac-mini" },
    };
    const forbidden = {
      status: 403,
      body: {
        error: {
          code: "auth.forbidden",
          message: "Only a supervisor of the agent account may do this.",
        },
      },
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira", "otis"),
      "GET /api/v1/me": { body: mira },
      "POST /api/v1/agents/mira/signals": forbidden,
      "POST /api/v1/agents/otis/signals": forbidden,
      "POST /api/v1/agents/mira/invitation": forbidden,
      "DELETE /api/v1/agents/mira/invitation": forbidden,
    });
    // As `me` these are no form at all: what is true, and what to type, before the console is
    // asked, where the request would have reached the runner's own route and been answered
    // with a field's name.
    const before = calls.length;
    for (const args of [
      ["agent", "tell", "me", "Start again."],
      ["agent", "interrupt", "me"],
      ["agent", "stop", "me"],
      ["agent", "restart", "@me"],
      ["agent", "set", "me", "--effort", "low"],
      ["agent", "invite", "me"],
      ["agent", "invite", "me", "--revoke"],
    ]) {
      const own = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, own.io), args.join(" ")).toBe(EXIT.usage);
      expect(own.err(), args.join(" ")).toContain("Nobody supervises themselves");
      expect(own.err(), args.join(" ")).toContain("console agent wake me");
      expect(own.err(), args.join(" ")).toContain("console agent reset me");
    }
    expect(calls.length).toBe(before);
    // By its own handle the console refuses, and the command says why: not that the step is an
    // administrator's, which an account that administers is.
    for (const args of [
      ["agent", "stop", "mira"],
      ["agent", "tell", "@mira", "Go on."],
      ["agent", "set", "mira", "--model", "opus"],
      ["agent", "invite", "mira"],
      ["agent", "invite", "mira", "--revoke"],
    ]) {
      const own = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, own.io), args.join(" ")).toBe(EXIT.failed);
      expect(own.err(), args.join(" ")).toContain("Nobody supervises themselves");
      expect(own.err(), args.join(" ")).not.toContain("Hand the step to them");
    }
    // Another's, which it does not supervise: the refusal says whose the step is.
    const other = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "stop", "otis"], other.io)).toBe(EXIT.failed);
    expect(other.err()).toContain("auth.forbidden: Only a supervisor of the agent account");
    expect(other.err()).toContain("its manager's, whoever is above them");
    expect(other.err()).not.toContain("Nobody supervises themselves");
  });

  it("raises a wake for an agent account's own, now or for later, and takes one away (ADR-0145)", async () => {
    const NOW = Date.parse("2026-11-20T03:10:20.000Z");
    const kept = (over: Record<string, unknown> = {}) => ({
      key: "wake",
      at: "2026-11-20T03:40:20.000Z",
      text: "Look at the deploy again.",
      createdAt: "2026-11-20T03:10:20.000Z",
      ...over,
    });
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: { ...ME, workspace: { ...ME.workspace, timeZone: "Asia/Seoul" } } },
      "POST /api/v1/agents/me/wakes": [
        { status: 201, body: { signal: { number: 9 }, kept: null } },
        { status: 201, body: { signal: null, kept: kept() } },
        {
          status: 201,
          body: {
            signal: null,
            kept: kept({ key: "deploy", at: "2026-11-20T05:30:00.000Z", text: "" }),
          },
        },
        { status: 201, body: { signal: null, kept: kept() } },
        {
          status: 201,
          body: {
            signal: null,
            kept: kept({
              key: "morning",
              at: "2026-11-21T00:00:00.000Z",
              text: "Read the answer.",
            }),
          },
        },
        {
          status: 429,
          body: {
            error: { code: "signal.too_many", message: "As many within the hour as it may." },
          },
        },
      ],
      "DELETE /api/v1/agents/me/wakes/deploy": { body: { items: [] } },
      "DELETE /api/v1/agents/me/wakes/wake": {
        status: 404,
        body: {
          error: { code: "wake.not_found", message: "The account keeps no wake of that name." },
        },
      },
      "GET /api/v1/agents/me/signals": { body: { items: [], more: false, delivered: 0 } },
      "GET /api/v1/agents/me/wakes": { body: { items: [kept()] } },
    });
    const at = { fetch, env: SIGNED_IN, now: () => NOW };
    // Now: the words alone, and the signal it became.
    const now = harness(at);
    expect(
      await runCli(["agent", "wake", "me", "Chrome is installed; go on with #28."], now.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/wakes");
    expect(calls.at(-1)?.body).toEqual({ text: "Chrome is installed; go on with #28." });
    expect(now.out()).toBe(
      "Raised, as signal #9 of your record: your runner takes it as it takes any wake.\n",
    );
    // In so many minutes: a moment, and what takes it away.
    const later = harness(at);
    expect(
      await runCli(["agent", "wake", "me", "Look at the deploy again.", "--in", "30"], later.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({
      text: "Look at the deploy again.",
      at: "2026-11-20T03:40:20.000Z",
    });
    expect(later.out()).toContain(
      "Kept: to come  wake  2026-11-20T03:40:20.000Z  Look at the deploy again.",
    );
    expect(later.out()).toContain("Take it away: console agent wake me --cancel.");
    // At an hour of the workspace's clock, the next time it says so: 14:30 in Seoul is 05:30
    // of the same day, since it is 12:10 there; under a name of its own, with no words.
    const clock = harness(at);
    expect(
      await runCli(["agent", "wake", "me", "--at", "14:30", "--key", "deploy"], clock.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ at: "2026-11-20T05:30:00.000Z", key: "deploy" });
    expect(clock.out()).toContain("Take it away: console agent wake me --cancel --key deploy.");
    // `me` is the account wherever it stands among the flags.
    const flagged = harness(at);
    expect(await runCli(["agent", "wake", "--in", "30", "me"], flagged.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/wakes");
    expect(calls.at(-1)?.body).toEqual({ at: "2026-11-20T03:40:20.000Z" });
    // On a day (ADR-0218), by the workspace's clock as the hour is: nine tomorrow morning in
    // Seoul is midnight of the world's clock, and the console is asked for that moment.
    const morning = harness(at);
    expect(
      await runCli(
        [
          "agent",
          "wake",
          "me",
          "Read the answer.",
          "--on",
          "tomorrow",
          "--at",
          "09:00",
          "--key",
          "morning",
        ],
        morning.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({
      text: "Read the answer.",
      at: "2026-11-21T00:00:00.000Z",
      key: "morning",
    });
    expect(morning.out()).toContain("Take it away: console agent wake me --cancel --key morning.");
    const on = (day: string, hour: string, zone = "Asia/Seoul", now: string | number = NOW) =>
      ownWakeMoment({ on: day, at: hour }, zone, new Date(now))?.toISOString();
    // Today's hour to come, so many days on, and a date.
    expect(on("today", "14:30")).toBe("2026-11-20T05:30:00.000Z");
    expect(on("+3", "09:00")).toBe("2026-11-23T00:00:00.000Z");
    expect(on("2026-12-01", "08:15")).toBe("2026-11-30T23:15:00.000Z");
    // Today is the day the workspace's clock says: in New York it is still the nineteenth.
    expect(on("today", "23:00", "America/New_York")).toBe("2026-11-20T04:00:00.000Z");
    // The hour is the one the zone's clock says on that day, whichever way it was put since:
    // forward before the fourteenth of March 2027, back before the first of November 2026.
    expect(on("2027-03-14", "09:00", "America/New_York", "2027-03-01T12:00:00.000Z")).toBe(
      "2027-03-14T13:00:00.000Z",
    );
    expect(on("2026-11-01", "09:00", "America/New_York", "2026-10-20T12:00:00.000Z")).toBe(
      "2026-11-01T14:00:00.000Z",
    );
    // An hour the clock skips that day is no hour of it: the moment is just past it.
    expect(on("2027-03-14", "02:30", "America/New_York", "2027-03-13T12:00:00.000Z")).toBe(
      "2027-03-14T07:30:00.000Z",
    );
    // Within the days a kept wake may lie ahead, to the minute, and never a moment that passed.
    expect(on("+31", "12:10")).toBe("2026-12-21T03:10:00.000Z");
    expect(() => on("+31", "12:11")).toThrow(
      "A wake is kept for 31 days ahead at the most, and 2026-12-21 12:11 is further.",
    );
    expect(() => on("today", "09:00")).toThrow(
      "2026-11-20 09:00 has passed: the clock a wake goes by says 2026-11-20 12:10. Say a day and an hour to come; without --on, --at is the next time that clock says the hour.",
    );
    expect(() => on("2026-11-19", "23:00")).toThrow("2026-11-19 23:00 has passed");
    // A day is spelled as a task's --due is, and is a day of the calendar.
    expect(() => on("someday", "09:00")).toThrow(
      "Not a day: someday. Say it as 2026-10-24, today, tomorrow, or +7",
    );
    expect(() => on("2026-11-31", "09:00")).toThrow("Not a day of the calendar: 2026-11-31.");
    // An hour that has passed today is tomorrow's.
    expect(ownWakeMoment({ at: "09:00" }, "Asia/Seoul", new Date(NOW))?.toISOString()).toBe(
      "2026-11-21T00:00:00.000Z",
    );
    expect(ownWakeMoment({}, "Asia/Seoul", new Date(NOW))).toBeUndefined();
    // Across a night on which a zone's clock is put back, the hour asked for is the hour the
    // clock says then: 09:00 in New York on the first of November 2026, asked the evening
    // before, is fourteen hours of the world's clock on, not thirteen.
    expect(
      ownWakeMoment(
        { at: "09:00" },
        "America/New_York",
        new Date("2026-11-01T00:00:00.000Z"),
      )?.toISOString(),
    ).toBe("2026-11-01T14:00:00.000Z");
    // And across a night on which it is put forward: 09:00 on the fourteenth of March 2027,
    // asked the evening before, is twelve hours of the world's clock on, not thirteen.
    const forward = (at: string, now: string) =>
      ownWakeMoment({ at }, "America/New_York", new Date(now))?.toISOString();
    expect(forward("09:00", "2027-03-14T01:00:00.000Z")).toBe("2027-03-14T13:00:00.000Z");
    // An hour the clock skips that night is no hour of that day: asked at ten to two for ten
    // past two, the moment is twenty minutes on, when the clock says ten past three, and never
    // one that has passed.
    expect(forward("02:10", "2027-03-14T06:50:00.000Z")).toBe("2027-03-14T07:10:00.000Z");
    expect(forward("02:30", "2027-03-14T01:00:00.000Z")).toBe("2027-03-14T07:30:00.000Z");
    // What the console refuses is said as it says it.
    const many = harness(at);
    expect(await runCli(["agent", "wake", "me"], many.io)).toBe(EXIT.failed);
    expect(many.err()).toContain("As many within the hour as it may.");
    // Taken away by its name; one that is not kept is said so.
    const gone = harness(at);
    expect(await runCli(["agent", "wake", "me", "--cancel", "--key", "deploy"], gone.io)).toBe(
      EXIT.ok,
    );
    expect(gone.out()).toBe("The wake deploy is taken away.\n");
    const none = harness(at);
    expect(await runCli(["agent", "wake", "me", "--cancel"], none.io)).toBe(EXIT.failed);
    expect(none.err()).toContain("The account keeps no wake of that name.");
    // What is not said right is asked for before the console is.
    const asked = calls.length;
    for (const args of [
      ["agent", "wake", "me", "--in", "0"],
      ["agent", "wake", "me", "--in", "soon"],
      ["agent", "wake", "me", "--at", "25:00"],
      ["agent", "wake", "me", "--in", "5", "--at", "14:00"],
      ["agent", "wake", "me", "--key", "Not A Name"],
      ["agent", "wake", "me", "words", "more"],
      ["agent", "wake", "me", "--on", "someday", "--at", "09:00"],
      ["agent", "wake", "me", "--on", "today", "--at", "09:00"],
      ["agent", "wake", "me", "--on", "2027-01-15", "--at", "09:00"],
    ]) {
      const unsaid = harness(at);
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
    }
    // A day is the day of an hour: by itself, or with minutes, it is answered with what to type.
    for (const args of [
      ["agent", "wake", "me", "--on", "tomorrow"],
      ["agent", "wake", "me", "--on", "tomorrow", "--in", "5"],
    ]) {
      const dayAlone = harness(at);
      expect(await runCli(args, dayAlone.io), args.join(" ")).toBe(EXIT.usage);
      expect(dayAlone.err()).toBe(
        'A day is the day of an hour: --on goes with --at, never with --in or by itself: console agent wake me ["<words>"] --on <day> --at <HH:MM>\nIts forms and flags: console help agent wake\n',
      );
    }
    // --key is read before the console is asked who is asking; the rest before the wake is sent.
    expect(calls.slice(asked).map((call) => call.key)).not.toContain(
      "POST /api/v1/agents/me/wakes",
    );
    // What is kept for later stands over the record, which holds it once it is raised.
    const record = harness(at);
    expect(await runCli(["agent", "signals", "me"], record.io)).toBe(EXIT.ok);
    expect(record.out()).toBe(
      "to come  wake  2026-11-20T03:40:20.000Z  Look at the deploy again.\n",
    );
    // A person who asks is told what the console says, that this is an agent account's own.
    const person = harness({
      fetch: fakeConsole({
        "GET /api/v1/me": { body: ME },
        "POST /api/v1/agents/me/wakes": {
          status: 404,
          body: { error: { code: "agent.not_found", message: "No such agent account." } },
        },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["agent", "wake", "me"], person.io)).toBe(EXIT.failed);
    expect(person.err()).toContain("No such agent account.");
  });

  it("begins a new conversation for an agent account's own, with why, when its turn is over (ADR-0154)", async () => {
    const mira = { ...BOB, id: "0199c4d8-0000-7000-8000-000000000009", login: "acme-mira" };
    const sent = (text: string) => ({
      number: 12,
      kind: "reset",
      by: { ...mira, name: "Mira", kind: "agent", handle: "mira" },
      agent: null,
      plugin: null,
      source: "person",
      key: null,
      text,
      set: null,
      attachments: [],
      at: WHEN,
    });
    const { fetch, calls } = fakeConsole({
      "POST /api/v1/agents/me/reset": [
        { status: 201, body: sent("The release is out. Next: its notes.") },
        { status: 201, body: sent("From a file.") },
        {
          status: 409,
          body: { error: { code: "agent.stopped", message: "A supervisor stopped the agent." } },
        },
        {
          status: 429,
          body: { error: { code: "signal.too_many", message: "As many as an hour takes." } },
        },
      ],
    });
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "reset", "me", "The release is out. Next: its notes."], asked.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/reset");
    expect(calls.at(-1)?.body).toEqual({ text: "The release is out. Next: its notes." });
    // It says when the new conversation begins, and what goes with it: nothing but the words.
    expect(asked.out()).toBe(
      "Asked, as signal #12 of your record: when this turn is over, your session ends and a new conversation begins with these words. Nothing else of this one goes with it: put what must be kept on the board, in your desk or in your product's memory before the turn ends.\n",
    );
    // The words from a file, or from standard input, as a supervisor's are.
    const filed = harness({ fetch, env: SIGNED_IN, readFile: async () => "From a file.\n" });
    expect(await runCli(["agent", "reset", "me", "--file", "why.md"], filed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ text: "From a file." });
    // What the console refuses is said as it says it: a stop that stands, and the hour's bound.
    const stopped = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "reset", "me", "Again."], stopped.io)).toBe(EXIT.failed);
    expect(stopped.err()).toContain("A supervisor stopped the agent.");
    const full = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "reset", "me", "Again."], full.io)).toBe(EXIT.failed);
    expect(full.err()).toContain("As many as an hour takes.");
    // Why is needed, and asked for before the console is.
    const before = calls.length;
    for (const args of [
      ["agent", "reset", "me"],
      ["agent", "reset", "me", "   "],
      ["agent", "reset", "me", "words", "more"],
    ]) {
      const unsaid = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(args, unsaid.io), args.join(" ")).toBe(EXIT.usage);
      expect(unsaid.err()).toContain('console agent reset me "<why>"');
    }
    expect(calls.length).toBe(before);
    // A supervisor's reset of another account is the signal it was: sent at once, words or none.
    const theirs = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/signals": { status: 201, body: { ...sent(""), by: BOB } },
    });
    const supervisor = harness({ fetch: theirs.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "reset", "mira"], supervisor.io)).toBe(EXIT.ok);
    expect(theirs.calls.at(-1)?.body).toEqual({ kind: "reset" });
  });

  it("says how an agent account stands, and what its runner said, where the console answers it (ADR-0085)", async () => {
    const mira = {
      person: {
        ...BOB,
        id: "0199c4d8-0000-7000-8000-000000000009",
        login: "acme-mira",
        name: "Mira",
        kind: "agent",
        handle: "mira",
        title: null,
      },
      manager: BOB,
      supervised: true,
      state: null,
      runner: null,
    };
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
      "GET /api/v1/agents/mira/turns?since=2026-10-09T10%3A00%3A00.000Z&limit=1": NO_TURNS,
      "GET /api/v1/agents/mira": [
        // A console that answers neither: an older one, or an account no runner said anything of.
        { body: mira },
        {
          body: {
            ...mira,
            state: {
              state: "refused",
              reason: "model_refused",
              since: WHEN,
              reasonAt: null,
              heardAt: WHEN,
              until: null,
            },
            runner: {
              delivered: 8,
              latest: 10,
              session: null,
              machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
              runner: "0.5.0",
              product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: false },
              offers: { models: [], efforts: [], steer: true, images: true, resume: true },
              running: { model: "opus", effort: null },
              settings: { model: "sonnet", effort: "high" },
              signIn: { endsAt: "2026-12-27T09:28:00.000Z", by: "product" },
              // What keeps its runner, as the runner said (ADR-0292): a login of the account.
              kept: { by: "launchd", login: true },
            },
            // What its product last said of its allowance (ADR-0156): a share, a window the
            // product only calls near its limit, and one whose reset has passed.
            usage: [
              { name: "5-hour", used: 0.829, resetsAt: "2026-10-09T13:00:00.000Z", at: WHEN },
              { name: "weekly", used: null, resetsAt: null, near: true, at: WHEN },
              { name: "gone", used: 0.9, resetsAt: "2026-10-09T09:00:00.000Z", at: WHEN },
            ],
          },
        },
      ],
    });
    const unheard = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "mira"], unheard.io)).toBe(EXIT.ok);
    expect(unheard.out()).toContain("state: no runner has been heard from yet");
    expect(unheard.out()).not.toContain("runner:");
    expect(unheard.out()).not.toContain("usage:");
    const full = harness({ fetch, env: SIGNED_IN, now: () => Date.parse(WHEN) });
    expect(await runCli(["agent", "mira"], full.io)).toBe(EXIT.ok);
    expect(full.out()).toContain(
      [
        // The moment after `since` is the state's; the reason stands apart from it, and an
        // answer that names no moment for it, a console's of before, has it with none.
        `state: refused since ${WHEN}; why: model refused; its runner was last heard from ${WHEN}`,
        `usage: 5-hour 82% used, near its limit, resets 2026-10-09T13:00:00.000Z; weekly near its limit (as its product said ${WHEN})`,
        "runner: 0.5.0 on mac-mini (macOS 15.1), as mira",
        // Under where it runs, and only since a login session keeps it (ADR-0292).
        "kept by: launchd, in a login of mira: a logout, or a restart of what draws the screen, ends the runner until mira logs in again. To outlive a login, in its desk: console agent setup --refresh --service launchd-daemon, then the line it prints, run once by an administrator of the machine.",
        // A version the driver was not tried with stands as any other: said where something
        // went wrong, on the session's record, and never as a standing label (ADR-0182).
        "product: Claude Code 2.1.0",
        // When its product's sign-in ends, where its runner knows, and by whose word (ADR-0261).
        "sign-in: ends 2026-12-27T09:28:00.000Z (as its product says)",
        "set to: model sonnet, effort high",
        "runs with: model opus, effort the product's own",
        "signals: 8 of 10 delivered",
      ].join("\n"),
    );
  });

  it("prints the jobs an account's runner runs by itself, a line each, and none where it says none (ADR-0295)", async () => {
    const runner = {
      delivered: 8,
      latest: 10,
      session: null,
      machine: { name: "mac-mini", os: "macOS 15.1", user: "mira" },
      runner: "0.7.4",
      product: { driver: "claude", name: "Claude Code", version: "2.1.0", tried: true },
      offers: { models: [], efforts: [], steer: true, images: true, resume: true },
      running: null,
      settings: { model: null, effort: null },
    };
    const mira = {
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      manager: null,
      supervised: true,
      runner: null,
      state: {
        state: "running",
        reason: "started",
        since: WHEN,
        reasonAt: null,
        heardAt: WHEN,
        until: null,
      },
    };
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/turns?since=2026-10-09T10%3A00%3A00.000Z&limit=1": NO_TURNS,
      "GET /api/v1/agents/mira": [
        {
          body: {
            ...mira,
            runner: {
              ...runner,
              jobs: [
                {
                  name: "probe",
                  every: 5,
                  command: "curl -fsS https://service.example/health",
                  wake: "failure",
                  ranAt: WHEN,
                  ended: "failed",
                  code: 7,
                  since: WHEN,
                  skipped: 0,
                },
                {
                  name: "disk",
                  every: 60,
                  command: "node jobs/disk.mjs",
                  wake: "output",
                  ranAt: null,
                  ended: null,
                  since: null,
                  skipped: 2,
                },
              ],
            },
          },
        },
        { body: { ...mira, runner } },
      ],
    });
    const some = harness({ fetch, env: SIGNED_IN, now: () => Date.parse(WHEN) });
    expect(await runCli(["agent", "mira"], some.io)).toBe(EXIT.ok);
    expect(some.out()).toContain(
      [
        "signals: 8 of 10 delivered",
        "jobs its runner runs by itself:",
        `  probe: every 5 min, curl -fsS https://service.example/health; last ran ${WHEN}, failed (exit code 7); wakes for a failure, which holds since ${WHEN}`,
        "  disk: every 60 min, node jobs/disk.mjs; has not run yet; wakes for what it writes; 2 runs skipped",
      ].join("\n"),
    );
    const none = harness({ fetch, env: SIGNED_IN, now: () => Date.parse(WHEN) });
    expect(await runCli(["agent", "mira"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toContain("signals: 8 of 10 delivered");
    expect(none.out()).not.toContain("jobs");
  });

  it("records the accounts an agent holds elsewhere, and takes one away (ADR-0089)", async () => {
    const mira = {
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      manager: null,
      supervised: false,
      state: null,
      runner: null,
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "PATCH /api/v1/agents/mira": {
        body: { ...mira, accounts: { github: "acme-mira", slack: "U0123 (mira)" } },
      },
      "GET /api/v1/agents/mira": { body: { ...mira, accounts: { github: "acme-mira" } } },
    });
    const kept = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "agent",
          "@mira",
          "--account",
          "github=acme-mira",
          "--account",
          "slack = U0123 (mira)",
          "--account",
          "mail=none",
        ],
        kept.io,
      ),
    ).toBe(EXIT.ok);
    // One request with all of them, once the account is found: a name kept, and none for the
    // one taken away.
    expect(calls.map((call) => call.key)).toEqual([
      "GET /api/v1/agents",
      "PATCH /api/v1/agents/mira",
    ]);
    expect(calls[1]?.body).toEqual({
      accounts: { github: "acme-mira", slack: "U0123 (mira)", mail: null },
    });
    expect(kept.out()).toContain("accounts elsewhere: github acme-mira, slack U0123 (mira)");
    // Read back with the account's line; an account that records none says nothing of them.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "mira"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain("accounts elsewhere: github acme-mira");
    // What names no service or no name is a misuse, and asks nothing of the console.
    const before = calls.length;
    for (const word of ["github", "=acme-mira", "github=", "  =  "]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["agent", "mira", "--account", word], wrong.io), word).toBe(EXIT.usage);
      expect(wrong.err()).toContain("--account github=acme-mira");
    }
    expect(calls.length).toBe(before);
  });

  it("keeps the hours of an agent's day (ADR-0085)", async () => {
    const mira = {
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "PATCH /api/v1/agents/mira": [
        { body: { ...mira, hours: { dayStart: "08:30", dayEnd: "18:00" } } },
        { body: { ...mira, hours: { dayStart: "09:00", dayEnd: null } } },
      ],
    });
    const kept = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "mira", "--day-start", "08:30", "--day-end", "18:00"], kept.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ dayStart: "08:30", dayEnd: "18:00" });
    expect(kept.out()).toContain("day: starts 08:30, ends 18:00, in the workspace's time zone");
    // none takes an hour away: the usual start, and no end.
    const usual = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["agent", "mira", "--day-start", "none", "--day-end", "none"], usual.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ dayStart: null, dayEnd: null });
    expect(usual.out()).toContain("day: starts 09:00, with no end, in the workspace's time zone");
    // What is no hour never leaves the machine.
    const before = calls.length;
    for (const word of ["9", "9:00", "24:00", "18:60", "noon"]) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["agent", "mira", "--day-end", word], wrong.io), word).toBe(EXIT.usage);
      expect(wrong.err()).toContain("Say one as 09:00 or 18:30, or none.");
    }
    expect(calls.length).toBe(before);
  });
});

describe("a member named by login, by @handle or by a handle alone", () => {
  const MIRA = {
    ...PERSON,
    id: "0199c4d8-0000-7000-8000-000000000009",
    login: "acme-mira",
    name: "Mira",
    kind: "agent",
    handle: "mira",
  };
  const JUNO = {
    ...MIRA,
    id: "0199c4d8-0000-7000-8000-00000000000a",
    login: "juno@acme.example",
    name: "Juno",
    handle: "juno",
  };
  const people = (...items: unknown[]) => ({ body: { items, listed: [], organization: null } });
  const account = (person: unknown) => ({
    person,
    manager: null,
    supervised: true,
    state: null,
    runner: null,
  });
  /** Whether a request of the console, by its address or by what it carried, names the member. */
  const names = (call: { key: string; body: unknown }, id: string): boolean =>
    `${call.key} ${JSON.stringify(call.body)}`.includes(id);
  const lookedUp = (call: { key: string }): boolean =>
    call.key.startsWith("GET /api/v1/people?login=");

  it("takes the three forms in every place that names a member, and sends who was named", async () => {
    // A console that answers the lookups and what a place reads before it sends, and nothing
    // of what it sends: what is asked of it next says whom the word named.
    const table = {
      "GET /api/v1/people?login=acme-mira": people(MIRA),
      "GET /api/v1/people?login=%40mira": people(MIRA),
      "GET /api/v1/people?login=mira": people(),
      "GET /api/v1/people?login=bob": people(BOB),
      "GET /api/v1/me": { body: ME },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      [`GET ${IN}/tasks/7`]: { body: TASK },
    };
    const places: readonly (readonly [string, (who: string) => string[]])[] = [
      ["ask --to", (who) => ["ask", "Which?", "--option", "a", "--option", "b", "--to", who]],
      ["decision --to", (who) => ["decision", DECISION.id, "--to", who]],
      ["task new --worker", (who) => ["task", "new", "A task", "--worker", who]],
      ["task edit --worker", (who) => ["task", "edit", "7", "--worker", `bob,${who}`]],
      [
        "agent new --manager",
        (who) => ["agent", "new", "otis", "--login", "acme-otis", "--manager", who],
      ],
      ["work --person", (who) => ["work", "--person", who]],
      ["plugin grant --person", (who) => ["plugin", "leave", "grant", "approver", "--person", who]],
      ["workspace pack-keeper", (who) => ["workspace", "pack-keeper", who]],
      ["person role", (who) => ["person", "role", who, "admin"]],
      ["person manager", (who) => ["person", "manager", who, "bob"]],
      ["person manager, the manager", (who) => ["person", "manager", "bob", who]],
      ["person email", (who) => ["person", "email", who, "mira@acme.example"]],
      ["person title", (who) => ["person", "title", who, "Release engineer"]],
      ["person deactivate", (who) => ["person", "deactivate", who]],
      ["person reactivate", (who) => ["person", "reactivate", who]],
      ["member add", (who) => ["member", "add", who]],
      ["member role", (who) => ["member", "role", who, "owner"]],
      ["member remove", (who) => ["member", "remove", who]],
      ["team add", (who) => ["team", "add", "platform", who]],
      ["team drop", (who) => ["team", "drop", "platform", who]],
    ];
    for (const [place, args] of places) {
      for (const who of ["acme-mira", "@mira", "mira"]) {
        const { fetch, calls } = fakeConsole(table, { unlisted: true });
        const run = harness({ fetch, env: SIGNED_IN });
        await runCli(args(who), run.io);
        const sent = calls.filter((call) => !lookedUp(call));
        expect(
          sent.some((call) => names(call, MIRA.id)),
          `${place} ${who}: ${run.err()}`,
        ).toBe(true);
        // A login is asked first, as a bare word always was; the @ asks for the handle alone.
        expect(
          calls.filter(lookedUp).map((call) => call.key),
          `${place} ${who}`,
        ).toEqual([
          ...(place === "person manager, the manager" ? ["GET /api/v1/people?login=bob"] : []),
          ...(place === "task edit --worker" ? ["GET /api/v1/people?login=bob"] : []),
          ...(who === "acme-mira" ? ["GET /api/v1/people?login=acme-mira"] : []),
          ...(who === "mira" ? ["GET /api/v1/people?login=mira"] : []),
          ...(who === "acme-mira" ? [] : ["GET /api/v1/people?login=%40mira"]),
          ...(place === "person manager" ? ["GET /api/v1/people?login=bob"] : []),
        ]);
      }
    }
  });

  it("reads a bare word as a login first, so that the @ alone names the account where a login is spelled as its handle", async () => {
    // A person who signs in as mira, and the agent account @mira: two members, one word.
    const person = { ...BOB, id: "0199c4d8-0000-7000-8000-00000000000b", login: "mira" };
    const work = { body: { person, tasks: [], closed: [], reviews: [] } };
    const { fetch, calls } = fakeConsole({
      ...Object.fromEntries(
        [person, MIRA, JUNO].map((one) => [`GET /api/v1/people/${one.id}/work`, work]),
      ),
      "GET /api/v1/people?login=mira": people(person),
      "GET /api/v1/people?login=%40mira": people(MIRA),
      "GET /api/v1/people?login=Mira%40Acme.Example": people(JUNO),
    });
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["work", "--person", "mira"], bare.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`GET /api/v1/people/${person.id}/work`);
    // The handle was not asked for: the login named someone.
    expect(calls.map((call) => call.key)).not.toContain("GET /api/v1/people?login=%40mira");
    const at = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["work", "--person", "@mira"], at.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`GET /api/v1/people/${MIRA.id}/work`);
    // A word that is spelled as no handle is asked as a login alone: an address, say.
    const before = calls.length;
    const address = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["work", "--person", "Mira@Acme.Example"], address.io)).toBe(EXIT.ok);
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      "GET /api/v1/people?login=Mira%40Acme.Example",
      `GET /api/v1/people/${JUNO.id}/work`,
    ]);
  });

  it("says the forms where a word names nobody, with the names near it among whom the asker sees", async () => {
    const CARLA = { ...BOB, id: "0199c4d8-0000-7000-8000-00000000000c", login: "carla" };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/people": people(PERSON, BOB, CARLA, MIRA, JUNO),
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "GET /api/v1/people?login=carl": people(),
      "GET /api/v1/people?login=%40carl": people(),
      "GET /api/v1/people?login=mirra": people(),
      "GET /api/v1/people?login=%40mirra": people(),
      "GET /api/v1/people?login=zed": people(),
      "GET /api/v1/people?login=%40zed": people(),
      "GET /api/v1/people?login=%40bob": people(),
    });
    const near = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["member", "add", "carl"], near.io)).toBe(EXIT.usage);
    expect(near.err()).toBe(
      "Nobody of the workspace is called carl by login, by @handle or by a handle alone, or they are not yours to see: console people lists whom you see.\nNear it: carla\nIts forms and flags: console help member\n",
    );
    // An agent account is offered by its handle, a letter away as at a common start.
    const account = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["ask", "Which?", "--option", "a", "--option", "b", "--to", "mirra"],
        account.io,
      ),
    ).toBe(EXIT.usage);
    expect(account.err()).toContain("is called mirra by login");
    expect(account.err()).toContain("\nNear it: @mira\n");
    // Nothing near: the sentence alone.
    const far = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["team", "add", "platform", "zed"], far.io)).toBe(EXIT.usage);
    expect(far.err()).toContain("Nobody of the workspace is called zed");
    expect(far.err()).not.toContain("Near it");
    // The @ names a handle and never a login: a person has none, and their login is offered.
    const before = calls.length;
    const person = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["person", "role", "@bob", "admin"], person.io)).toBe(EXIT.usage);
    expect(person.err()).toContain("Nobody of the workspace is called @bob");
    expect(person.err()).toContain("\nNear it: bob\n");
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      "GET /api/v1/people?login=%40bob",
      "GET /api/v1/people",
    ]);
    // A console whose listing cannot be read still says who was not found.
    const unlisted = fakeConsole({
      "GET /api/v1/people": MISSING,
      "GET /api/v1/people?login=carl": people(),
      "GET /api/v1/people?login=%40carl": people(),
    });
    const bare = harness({ fetch: unlisted.fetch, env: SIGNED_IN });
    expect(await runCli(["work", "--person", "carl"], bare.io)).toBe(EXIT.usage);
    expect(bare.err()).toContain("Nobody of the workspace is called carl");
    expect(bare.err()).not.toContain("Near it");
  });

  it("finds the account of an agent command by its handle, with the @ or without, or by its login", async () => {
    const forms: readonly (readonly [(who: string) => string[], string])[] = [
      [(who) => ["agent", who], "GET /api/v1/agents/mira"],
      [(who) => ["agent", who, "--day-end", "18:00"], "PATCH /api/v1/agents/mira"],
      [(who) => ["agent", "secrets", who], "GET /api/v1/agents/mira/secrets"],
      [(who) => ["agent", "secrets", who, "--offered"], "GET /api/v1/agents/mira/secret-offers"],
      [
        (who) => ["agent", "secret", who, "mail.password", "--remove"],
        "DELETE /api/v1/agents/mira/secrets/mail.password",
      ],
      [(who) => ["agent", "tell", who, "Hold."], "POST /api/v1/agents/mira/signals"],
      [(who) => ["agent", "stop", who], "POST /api/v1/agents/mira/signals"],
      [(who) => ["agent", "set", who, "--model", "opus"], "POST /api/v1/agents/mira/signals"],
      [(who) => ["agent", "signals", who], "GET /api/v1/agents/mira/signals"],
      [(who) => ["agent", "invite", who, "--revoke"], "DELETE /api/v1/agents/mira/invitation"],
    ];
    for (const [args, asked] of forms) {
      for (const who of ["mira", "@mira", "@Mira", "acme-mira", "Acme-Mira"]) {
        // What the account's own address is asked says enough of whom the word named.
        const { fetch, calls } = fakeConsole(
          { "GET /api/v1/agents": { body: { items: [account(JUNO), account(MIRA)] } } },
          { unlisted: true },
        );
        const run = harness({ fetch, env: SIGNED_IN });
        await runCli(args(who), run.io);
        // The listing, then the account by its handle, whatever it was named by.
        expect(
          calls.map((call) => call.key.split("?")[0]),
          `${args(who).join(" ")}`,
        ).toEqual(["GET /api/v1/agents", asked]);
      }
    }
    // An address is a login, and the account's own word asks the listing nothing.
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(JUNO), account(MIRA)] } },
      "GET /api/v1/agents/juno": MISSING,
      "GET /api/v1/agents/me/signals": MISSING,
    });
    await runCli(["agent", "juno@acme.example"], harness({ fetch, env: SIGNED_IN }).io);
    expect(calls.at(-1)?.key).toBe("GET /api/v1/agents/juno");
    const before = calls.length;
    await runCli(["agent", "signals", "me"], harness({ fetch, env: SIGNED_IN }).io);
    expect(calls.slice(before).map((call) => call.key.split("?")[0])).toEqual([
      "GET /api/v1/agents/me/signals",
    ]);
  });

  it("reads an agent account its own by the word me, asking the console who is signed in", async () => {
    // The console's address of one account takes a handle and never `me`, which 0.7.4 sent it
    // and was refused for: the command asks who is signed in and reads that account.
    const asked = (who: string) =>
      fakeConsole({
        "GET /api/v1/me": { body: { ...ME, person: MIRA } },
        "GET /api/v1/agents/mira/listens": NO_LISTENS,
        "GET /api/v1/agents/mira": { body: { ...account(MIRA), supervised: false } },
        "PATCH /api/v1/agents/mira": { body: { ...account(MIRA), supervised: false } },
        [`GET /api/v1/agents/${who}`]: {
          status: 404,
          body: { error: { code: "agent.not_found", message: "The agent account was not found." } },
        },
      });
    for (const who of ["me", "@me"]) {
      const read = asked(who);
      const view = harness({ fetch: read.fetch, env: SIGNED_IN });
      expect(await runCli(["agent", who], view.io), view.err()).toBe(EXIT.ok);
      expect(view.out()).toContain("@mira  Mira");
      // Who it is, then the account by its handle, and where it listens by the handle too.
      expect(read.calls.map((call) => call.key.split("?")[0])).toEqual([
        "GET /api/v1/me",
        "GET /api/v1/agents/mira",
        "GET /api/v1/agents/mira/listens",
      ]);
      // What an account keeps of itself, the hours of its day, is kept by the same word.
      const kept = asked(who);
      const hours = harness({ fetch: kept.fetch, env: SIGNED_IN });
      expect(await runCli(["agent", who, "--day-end", "18:00"], hours.io), hours.err()).toBe(
        EXIT.ok,
      );
      expect(kept.calls.map((call) => call.key)).toEqual([
        "GET /api/v1/me",
        "PATCH /api/v1/agents/mira",
      ]);
    }
    // A person has no account of that kind: told so with the form to type, and nothing read.
    const person = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const refused = harness({ fetch: person.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "me"], refused.io)).toBe(EXIT.usage);
    expect(refused.err()).toContain("console agent <handle>");
    expect(refused.err()).not.toContain("agent.not_found");
    expect(person.calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    // A token the console does not know is said as that.
    const nobody = fakeConsole({ "GET /api/v1/me": { body: { ...ME, person: null } } });
    const unknown = harness({ fetch: nobody.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "me"], unknown.io)).toBe(EXIT.failed);
    expect(unknown.err()).toContain("console login");
  });

  it("refuses an agent command whose word names no account it lists, a login under the @, or two accounts", async () => {
    // A handle comes first, as an agent command always read its word: the account that signs
    // in as juno is named by its own handle.
    const signsInAsJuno = { ...MIRA, login: "juno" };
    const listed = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(JUNO), account(signsInAsJuno)] } },
      "GET /api/v1/agents/juno": MISSING,
    });
    const first = harness({ fetch: listed.fetch, env: SIGNED_IN });
    await runCli(["agent", "juno"], first.io);
    expect(listed.calls.at(-1)?.key).toBe("GET /api/v1/agents/juno");
    // Nobody of the listing: said with the forms, and the names near, before anything is sent.
    const none = harness({ fetch: listed.fetch, env: SIGNED_IN });
    const before = listed.calls.length;
    expect(await runCli(["agent", "tell", "mirra", "Hold."], none.io)).toBe(EXIT.failed);
    expect(none.err()).toBe(
      "agent.not_found: no agent account is called mirra by handle, with or without the @, or by login, or it is not yours to see: console agents lists those you see.\nNear it: @mira\n",
    );
    expect(listed.calls.slice(before).map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
    // A login is no handle: under the @ it names nobody.
    const at = harness({ fetch: listed.fetch, env: SIGNED_IN });
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(MIRA)] } },
    });
    const login = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "@acme-mira"], login.io)).toBe(EXIT.failed);
    expect(login.err()).toContain("agent.not_found: no agent account is called @acme-mira");
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
    expect(await runCli(["agent", "zed"], at.io)).toBe(EXIT.failed);
    expect(at.err()).toContain("agent.not_found: no agent account is called zed");
    expect(at.err()).not.toContain("Near it");
    // Two accounts whose rows carry one login: which was meant is not guessed.
    const twice = fakeConsole({
      "GET /api/v1/agents": {
        body: { items: [account({ ...JUNO, login: "acme-mira" }), account(MIRA)] },
      },
    });
    const two = harness({ fetch: twice.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "stop", "acme-mira"], two.io)).toBe(EXIT.failed);
    expect(two.err()).toBe(
      "Several agent accounts sign in as acme-mira: @juno, @mira. Say which by its handle.\n",
    );
    expect(twice.calls.map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
  });

  it("says the forms once, in what holds for every command, and names a member in a word on the pages", async () => {
    const { fetch } = fakeConsole({});
    const everywhere = harness({ fetch });
    expect(await runCli(["help", "everywhere"], everywhere.io)).toBe(EXIT.ok);
    expect(everywhere.out()).toContain(
      "A member, a person or an agent account, is named (<member>) by login, by @handle, an agent\naccount's, or by the handle alone where no login is spelled so",
    );
    expect(everywhere.out()).toContain(
      "An agent command takes its account by handle, with\nor without the @, else by login.",
    );
    // No page asks for a login where it takes a member: a login is what is let in, what an
    // account signs in with, and what a sign-in is kept under on this machine.
    for (const [name, help] of Object.entries(COMMAND_HELP)) {
      for (const page of [help, ...Object.values(help.forms ?? {})]) {
        const kept = page.usage
          .replaceAll("--account <login>", "")
          .replaceAll("--login <login>", "")
          .replaceAll("person add <login>", "")
          .replaceAll("person remove <login>", "");
        expect(kept, name).not.toContain("<login");
      }
    }
  });
});
