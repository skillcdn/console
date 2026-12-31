import { describe, expect, it } from "vitest";
import type { RestPerson } from "../schemas.js";
import { agentAccount, CAROL, costMember, idOf, person } from "../testing/fixtures.js";
import { EXIT, ownWakeMoment } from "./cli.js";
import type { RunnerHost } from "./runner-host.js";
import { BOB, DECISION, ME, PERSON, RUN, TASK, WHEN, WHEN_SAID } from "./testing/board.js";
import {
  type Answer,
  accounts,
  fakeConsole,
  IN,
  MISSING,
  memoryFiles,
  NO_LISTENS,
  NO_TURNS,
  NO_WAKES,
  OPEN_RUNS,
  pageOf,
  peopleOf,
  refusalOf,
  SIGNED_IN,
} from "./testing/cli.js";

/** When everything here was made as the command prints it in that same year, where it knows no time zone. */
const SAME_YEAR = WHEN_SAID.slice(5);

// Agent accounts: made, read, told, woken and set, by whoever supervises them and by the account itself.

const SEOUL = "Asia/Seoul";
const NEW_YORK = "America/New_York";
/** Twelve minutes past twelve in Seoul, on the twentieth. */
const ASKED = "2026-11-20T03:10:20.000Z";

describe("when a wake of an account's own is raised (ADR-0145, ADR-0218)", () => {
  type Given = Parameters<typeof ownWakeMoment>[0];
  it.each<[name: string, given: Given, zone: string, now: string, raised: string | undefined]>([
    ["so many minutes on", { in: "30" }, SEOUL, ASKED, "2026-11-20T03:40:20.000Z"],
    [
      "the next time the clock says an hour",
      { at: "14:30" },
      SEOUL,
      ASKED,
      "2026-11-20T05:30:00.000Z",
    ],
    [
      "tomorrow, for an hour that passed today",
      { at: "09:00" },
      SEOUL,
      ASKED,
      "2026-11-21T00:00:00.000Z",
    ],
    [
      "today's hour to come",
      { on: "today", at: "14:30" },
      SEOUL,
      ASKED,
      "2026-11-20T05:30:00.000Z",
    ],
    ["so many days on", { on: "+3", at: "09:00" }, SEOUL, ASKED, "2026-11-23T00:00:00.000Z"],
    ["on a date", { on: "2026-12-01", at: "08:15" }, SEOUL, ASKED, "2026-11-30T23:15:00.000Z"],
    // In New York it is still the nineteenth.
    [
      "on the day the zone's clock says it is",
      { on: "today", at: "23:00" },
      NEW_YORK,
      ASKED,
      "2026-11-20T04:00:00.000Z",
    ],
    // The clock is put back on the first of November 2026, and forward on the fourteenth of March
    // 2027. The hour is the one it says on that day, whichever way it was put since: asked the
    // evening before, 09:00 is fourteen hours of the world's clock on, then twelve, and not thirteen.
    [
      "on a day, once the clock was put back",
      { on: "2026-11-01", at: "09:00" },
      NEW_YORK,
      "2026-10-20T12:00:00.000Z",
      "2026-11-01T14:00:00.000Z",
    ],
    [
      "on a day, once it was put forward",
      { on: "2027-03-14", at: "09:00" },
      NEW_YORK,
      "2027-03-01T12:00:00.000Z",
      "2027-03-14T13:00:00.000Z",
    ],
    [
      "across the night it is put back",
      { at: "09:00" },
      NEW_YORK,
      "2026-11-01T00:00:00.000Z",
      "2026-11-01T14:00:00.000Z",
    ],
    [
      "across the night it is put forward",
      { at: "09:00" },
      NEW_YORK,
      "2027-03-14T01:00:00.000Z",
      "2027-03-14T13:00:00.000Z",
    ],
    // An hour the clock skips that night is no hour of that day: the moment is just past it, and
    // never one that has passed.
    [
      "just past an hour the clock skips, on a day",
      { on: "2027-03-14", at: "02:30" },
      NEW_YORK,
      "2027-03-13T12:00:00.000Z",
      "2027-03-14T07:30:00.000Z",
    ],
    [
      "just past it, asked the evening before",
      { at: "02:30" },
      NEW_YORK,
      "2027-03-14T01:00:00.000Z",
      "2027-03-14T07:30:00.000Z",
    ],
    [
      "just past it, asked at ten to two",
      { at: "02:10" },
      NEW_YORK,
      "2027-03-14T06:50:00.000Z",
      "2027-03-14T07:10:00.000Z",
    ],
    [
      "at the last minute a wake is kept for",
      { on: "+31", at: "12:10" },
      SEOUL,
      ASKED,
      "2026-12-21T03:10:00.000Z",
    ],
    ["now, where nothing is said", {}, SEOUL, ASKED, undefined],
  ])("is %s", (_name, given, zone, now, raised) => {
    expect(ownWakeMoment(given, zone, new Date(now))?.toISOString()).toBe(raised);
  });

  it.each<[given: Given, says: string]>([
    [{ in: "0" }, "Not a number of minutes, from 1 to 44640: 0"],
    [{ in: "44641" }, "Not a number of minutes, from 1 to 44640: 44641"],
    [{ at: "25:00" }, "Not an hour and a minute, as 14:30: 25:00"],
    [{ in: "5", at: "14:00" }, "Say when, or nothing for now: console agent wake me"],
    [
      { on: "+31", at: "12:11" },
      "A wake is kept for 31 days ahead at the most, and 2026-12-21 12:11 is further.",
    ],
    [
      { on: "today", at: "09:00" },
      "2026-11-20 09:00 has passed: the clock a wake goes by says 2026-11-20 12:10. Say a day and an hour to come; without --on, --at is the next time that clock says the hour.",
    ],
    [{ on: "2026-11-19", at: "23:00" }, "2026-11-19 23:00 has passed"],
    // A day is spelled as a task's --due is, and is a day of the calendar.
    [
      { on: "someday", at: "09:00" },
      "Not a day: someday. Say it as 2026-10-24, today, tomorrow, or +7",
    ],
    [{ on: "2026-11-31", at: "09:00" }, "Not a day of the calendar: 2026-11-31."],
  ])("is refused as said by %j", (given, says) => {
    expect(() => ownWakeMoment(given, SEOUL, new Date(ASKED))).toThrow(says);
  });
});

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
    const { cli, refuses } = fakeConsole({
      "GET /api/v1/agents": [
        { body: { items: [mira] } },
        { body: { items: [] } },
        { body: { items: [mira] } },
      ],
      "GET /api/v1/agents/mira": { body: mira },
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const listed = await cli("agents");
    expect(listed.out()).toBe(
      "@mira  Mira, Release engineer  (signs in as mira@acme.example, reports to bob, not signed in yet)\n",
    );
    const none = await cli("agents");
    expect(none.out()).toContain("No agent accounts that you see.");
    // By its handle, with the @ people call it by or without.
    const one = await cli("agent @mira");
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
            { source: "slack", place: "C0TEAM", off: false, at: WHEN },
            { source: "slack", place: "C0TEAM:1762800000.000200", off: true, at: WHEN },
          ],
          revision: 4,
        },
      },
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const heard = await listening.cli("agent mira");
    expect(heard.out()).toBe(
      [
        "@mira  Mira, Release engineer  (signs in as mira@acme.example, reports to bob, not signed in yet)",
        "state: no runner has been heard from yet",
        "listens, by its own word (a thread let go is followed again once the account writes there or is named there, which is not said here):",
        `  slack:C0OPS  left out of what is gathered, since ${WHEN_SAID}`,
        `  slack:C0OPS:1762800000.000100  the thread followed, since ${WHEN_SAID}`,
        `  slack:C0TEAM  the conversation followed, since ${WHEN_SAID}`,
        `  slack:C0TEAM:1762800000.000200  the thread let go, since ${WHEN_SAID}`,
        "You supervise it: an administrator, or above it in the reporting line.",
        "",
      ].join("\n"),
    );
    const asJson = await listening.cli("agent mira --json");
    expect(JSON.parse(asJson.out()).listens).toHaveLength(4);
    // A row of Discord's that may be a thread let go carries the same note, and one that is none does not.
    for (const [row, note] of [
      [{ source: "discord", place: "700000000000000001", off: true, at: WHEN }, true],
      [{ source: "slack", place: "C0OPS", off: true, at: WHEN }, false],
    ] as const) {
      const one = fakeConsole({
        ...accounts("mira"),
        "GET /api/v1/agents/mira": { body: mira },
        "GET /api/v1/agents/mira/listens": { body: { items: [row], revision: 1 } },
        "GET /api/v1/agents/mira/wakes": NO_WAKES,
        "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
      });
      expect((await one.cli("agent mira")).out().includes("is followed again once")).toBe(note);
    }
    // The picture is drawn here, from the parts: a PNG of 1024 pixels a side.
    const { written, writeBytes } = memoryFiles("/home/mira");
    const drawn = await cli("agent mira --avatar me.png", { writeBytes });
    expect(drawn.out()).toBe(
      "The avatar of @mira is written to /home/mira/me.png: a PNG of 1024 pixels a side, for its profile elsewhere.\n",
    );
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ path: "me.png", name: "mira.png" });
    const png = written[0]?.bytes ?? new Uint8Array();
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    expect(new DataView(png.buffer, png.byteOffset).getUint32(16)).toBe(1024);
    await refuses("agent", "Say which agent account, or what to do: console agent");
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
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/people?login=bob": peopleOf(BOB),
      "POST /api/v1/agents": [
        { status: 201, body: made },
        { status: 201, body: { ...made, manager: null } },
        refusalOf(409, "agent.handle_taken", "Another has it."),
      ],
    });
    const full = await cli(
      'agent new @mira --login acme-mira --title "Release engineer" --manager bob --seed s-1',
    );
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
    const least = await cli("agent new mira --login mira@acme.example");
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
    await refuses("agent new mira --login x", "agent.handle_taken: Another has it", {
      exit: EXIT.failed,
    });
    const unsaid = await cli("agent new mira", { exit: EXIT.usage });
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
    const { cli } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents": [
        { status: 201, body: waiting("account") },
        { status: 201, body: waiting("member") },
        { status: 201, body: waiting("login") },
      ],
      "GET /api/v1/agents/mira": { body: waiting("member") },
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
    });
    const said = async () => {
      const run = await cli("agent new mira --login acme-mira");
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
    const read = await cli("agent mira");
    expect(read.out()).toContain(
      "(signs in as acme-mira, not signed in yet, its account not confirmed)",
    );
  });

  it("makes one for its product's cloud with no login, and says where to go on (ADR-0393)", async () => {
    const made = {
      person: {
        ...BOB,
        id: "0199c4d8-0000-7000-8000-000000000009",
        login: "@kai",
        name: "Kai",
        kind: "agent",
        handle: "kai",
      },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
    };
    const { calls, cli } = fakeConsole({
      ...accounts("kai"),
      "GET /api/v1/me": { body: ME },
      "POST /api/v1/agents": { status: 201, body: made },
      "PATCH /api/v1/agents/kai": {
        body: { ...made, person: { ...made.person, login: "acme-kai", invited: true } },
      },
    });
    const { out } = await cli("agent new kai --to cloud --driver codex-cloud");
    // No login is made up from the workspace's names either: one would be nobody's yet.
    expect(calls.filter((call) => call.key === "POST /api/v1/agents")).toMatchObject([
      { body: { handle: "kai", name: "Kai", settings: { runs: "hosted", driver: "codex-cloud" } } },
    ]);
    expect(calls.find((call) => call.key === "POST /api/v1/agents")?.body).not.toHaveProperty(
      "login",
    );
    expect(out()).toContain("@kai  Kai  (has no login for a machine)");
    expect(out()).toContain("/agents/kai/cloud");
    expect(out()).toContain("console member add @kai --project <key>");
    expect(out()).not.toContain("agent invite");
    // Which product, or a product with no word of where, is asked for before anything is sent.
    for (const line of [
      "agent new kai --to cloud",
      "agent new kai --to cloud --driver codex",
      "agent new kai --login acme-kai --driver codex-cloud",
      "agent new kai --to elsewhere",
    ]) {
      const { err } = await cli(line, { exit: EXIT.usage });
      expect(err()).toContain("--to cloud with --driver codex-cloud or claude-cloud");
    }
    // The login of one made with none, once a machine is to be its place.
    await cli("agent kai --login acme-kai");
    expect(calls.at(-1)).toMatchObject({
      key: "PATCH /api/v1/agents/kai",
      body: { host: "gh", login: "acme-kai" },
    });
    await cli("agent kai --host gh", { exit: EXIT.usage });
  });

  it("makes a member an agent account only where that is said (ADR-0104)", async () => {
    const converted = {
      person: { ...BOB, kind: "agent", handle: "bolt", name: "Bolt" },
      manager: null,
      supervised: true,
      state: null,
      runner: null,
    };
    const { calls, cli } = fakeConsole({
      "POST /api/v1/agents": [
        refusalOf(409, "agent.login_is_member", "A member carries the login."),
        { status: 201, body: converted },
      ],
    });
    // Unsaid, the console refuses, and the command says the two ways on.
    const unsaid = await cli("agent new bolt --login bob", { exit: EXIT.failed });
    expect(calls.at(-1)?.body).not.toHaveProperty("convert");
    expect(unsaid.err()).toContain("agent.login_is_member");
    expect(unsaid.err()).toContain("nothing was changed");
    expect(unsaid.err()).toContain("--convert");
    // Said, it is sent, and the answer says what became of the member.
    const said = await cli("agent new bolt --login bob --convert");
    expect(calls.at(-1)?.body).toMatchObject({ login: "bob", handle: "bolt", convert: true });
    expect(said.out()).toContain("bob is an agent account from now on, with everything it did.");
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
    const { calls, cli, refuses } = fakeConsole({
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
        refusalOf(400, "signal.not_offered", "Its product offers no such."),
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
    const told = await cli('agent tell @mira "Hold the release."');
    expect(calls.at(-1)?.body).toEqual({ kind: "tell", text: "Hold the release." });
    expect(told.out()).toBe(
      `Sent to @mira: #7  tell  bob through Claude Code  ${WHEN_SAID}  Hold the release.\n`,
    );
    // The words from a file, or from standard input, as a report's are.
    await cli("agent interrupt mira --file words.md", {
      readFile: async () => "From a file.\n",
    });
    expect(calls.at(-1)?.body).toEqual({ kind: "interrupt", text: "From a file." });
    // An interrupt without words stops the turn so that what the agent was told is read now.
    await cli("agent interrupt mira");
    expect(calls.at(-1)?.body).toEqual({ kind: "interrupt" });
    // A stop needs no words, and sends none.
    const stopped = await cli("agent stop mira");
    expect(calls.at(-1)?.body).toEqual({ kind: "stop" });
    expect(stopped.out()).toBe(`Sent to @mira: #9  stop  bob through Claude Code  ${WHEN_SAID}\n`);
    // The model and the effort: what is named changes, `none` is the product's own again.
    const set = await cli("agent set mira --model opus --effort none");
    expect(calls.at(-1)?.body).toEqual({ kind: "set", set: { model: "opus", effort: null } });
    expect(set.out()).toContain("#10  set  bob through Claude Code");
    expect(set.out()).toContain("model opus, effort the product's own");
    await refuses("agent set mira --model gpt", "Its product offers no such.", {
      exit: EXIT.failed,
    });

    // What is not said is asked for, before the console is.
    const asked = calls.length;
    await refuses("agent tell mira", "Say whom and what: console agent tell");
    await refuses('agent tell mira "   "', "Say whom and what: console agent tell");
    await refuses("agent interrupt", "Say whom: console agent interrupt");
    await refuses("agent stop", "Say whom: console agent stop");
    await refuses("agent stop mira words more", "Say whom: console agent stop");
    await refuses("agent set mira", "Say whom and what: console agent set");
    await refuses("agent set", "Say whom and what: console agent set");
    await refuses("agent signals", "Say whose: console agent signals");
    await refuses("agent signals mira --limit 0", "Not a number of signals, 1 to 200: 0");
    await refuses("agent signals mira --limit many", "Not a number of signals, 1 to 200: many");
    await refuses("agent signals mira --before -3", "Not a signal's number: -3");
    expect(calls.length).toBe(asked);

    // The record, the newest first, a line each, and where it goes on. Each line says whether
    // its signal is delivered, by the number the record is delivered to (ADR-0131); a line of a
    // signal just sent, above, and of a console that does not say, says nothing of it.
    const record = await cli("agent signals @mira --limit 2 --before 9");
    expect(record.out()).toBe(
      [
        `#8  interrupt  waiting  bob through Claude Code  ${WHEN_SAID}  From a file, on two lines.`,
        `#7  wake  delivered  board: #412  ${WHEN_SAID}`,
        "More before: console agent signals mira --before 7",
        "",
      ].join("\n"),
    );
    // The account's own, as `me`.
    const mine = await cli("agent signals me");
    expect(mine.out()).toBe("No signal yet.\n");
  });

  it("writes the files of a signal of the account's own where it runs (ADR-0381)", async () => {
    const file = (id: string, name: string, size: number) => ({
      id: `0199c4d8-0000-7000-8000-0000000000${id}`,
      name,
      size,
      contentType: "text/markdown",
    });
    const signal = (number: number, attachments: unknown[]) => ({
      number,
      kind: "tell",
      by: BOB,
      agent: null,
      plugin: null,
      source: "person",
      key: null,
      text: "Read these.",
      set: null,
      attachments,
      at: WHEN,
    });
    // Two files of one name, and one whose name says a path: each under a name of its own, inside.
    const sent = [file("a1", "notes.md", 5), file("a2", "Notes.md", 6), file("a3", "../../x", 2)];
    const bytes = (text: string) => ({
      file: new TextEncoder().encode(text),
      headers: { "content-type": "text/markdown; charset=utf-8" },
    });
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/agents/me/signals?before=13&limit=1": {
        body: { items: [signal(12, sent)], more: true, delivered: 12 },
      },
      "GET /api/v1/agents/me/signals?before=10&limit=1": {
        body: { items: [signal(9, [])], more: true, delivered: 12 },
      },
      // The record's newest is older than the number asked for: no such signal of the account's.
      "GET /api/v1/agents/me/signals?before=41&limit=1": {
        body: { items: [signal(12, sent)], more: true, delivered: 12 },
      },
      [`GET /api/v1/agents/me/signals/12/files/${sent[0]?.id}`]: bytes("first"),
      [`GET /api/v1/agents/me/signals/12/files/${sent[1]?.id}`]: bytes("second"),
      [`GET /api/v1/agents/me/signals/12/files/${sent[2]?.id}`]: bytes("up"),
    });
    const written: { path: string; text: string }[] = [];
    const runner = {
      writePrivate: async (path: string, value: string | Uint8Array) => {
        written.push({ path, text: new TextDecoder().decode(value as Uint8Array) });
      },
    } as unknown as RunnerHost;
    const fetched = await cli("agent signals me --files 12", { runner });
    expect(written).toEqual([
      { path: "work/inbox/12/notes.md", text: "first" },
      { path: "work/inbox/12/Notes-2.md", text: "second" },
      { path: "work/inbox/12/.._.._x", text: "up" },
    ]);
    expect(fetched.out()).toBe(
      [
        "work/inbox/12/notes.md  text/markdown  5 B",
        "work/inbox/12/Notes-2.md  text/markdown  6 B",
        "work/inbox/12/.._.._x  text/markdown  2 B",
        "",
      ].join("\n"),
    );
    const whole = await cli("agent signals me --files 12 --json", { runner });
    expect(JSON.parse(whole.out())).toEqual({
      signal: 12,
      files: sent.map((one, index) => ({
        id: one.id,
        name: one.name,
        contentType: "text/markdown",
        size: [5, 6, 2][index],
        path: written[index]?.path,
      })),
    });
    // A signal that carries none says so, and writes nothing.
    const before = written.length;
    expect((await cli("agent signals me --files 9", { runner })).out()).toBe(
      "Signal #9 has no file.\n",
    );
    expect(written).toHaveLength(before);
    await refuses("agent signals me --files 40", "No signal #40 of yours", {
      runner,
      exit: EXIT.failed,
    });
    // Another account's files are nobody's to read: refused before the console is asked.
    const asked = calls.length;
    const own = "--files writes the files of one signal of your own: console agent signals me";
    await refuses("agent signals mira --files 12", own, { runner });
    await refuses("agent signals me --files 12 --limit 2", own, { runner });
    await refuses("agent signals me --files 12 --before 20", own, { runner });
    await refuses("agent signals me --files 0", "Not a signal's number: 0", { runner });
    await refuses("agent signals me --files twelve", "Not a signal's number: twelve", { runner });
    expect(calls.length).toBe(asked);
    // Where the command touches no machine, it says so.
    await refuses("agent signals me --files 12", "No file is written here.", {
      exit: EXIT.failed,
    });
    expect(written).toHaveLength(before);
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
    const { calls, cli, refuses } = fakeConsole({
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
    const told = await cli('agent tell mira "The release went out." --waits');
    expect(calls.at(-1)?.body).toEqual({
      kind: "tell",
      text: "The release went out.",
      waits: true,
    });
    expect(told.out()).toBe(
      `Sent to @mira: #7  tell (waits)  bob  ${WHEN_SAID}  The release went out.\n`,
    );
    // A signal that wakes is said with nothing beside it.
    const record = await cli("agent signals mira");
    expect(record.out()).toBe(
      [
        `#9  wake  waiting  board: ops#4  ${WHEN_SAID}`,
        `#8  wake (waits)  waiting  board: ops#3  ${WHEN_SAID}`,
        `#7  tell (waits)  delivered  bob  ${WHEN_SAID}  The release went out.`,
        "",
      ].join("\n"),
    );
    // Only a tell may wait: the flag is no other signal's, and nothing is sent.
    const asked = calls.length;
    await refuses("agent interrupt mira --waits", "Not an option of this command: --waits");
    await refuses("agent stop mira --waits", "Not an option of this command: --waits");
    await refuses("agent restart mira --waits", "Not an option of this command: --waits");
    await refuses("agent wake mira --waits", "Not an option of this command: --waits");
    await refuses("agent reset mira --waits", "Not an option of this command: --waits");
    expect(calls.length).toBe(asked);
  });

  describe("an account's turns (ADR-0233)", () => {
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
    const said =
      "context 43,093 tokens at its last counted turn, done 03-03 00:14Z; compacted by the product 03-01 08:00Z, through 2 sessions";
    const turning = () =>
      fakeConsole({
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
                  {
                    number: 811,
                    source: "board",
                    kind: "wake",
                    key: "ops#4",
                    waited: true,
                    // Whoever commented there, say.
                    sender: { is: "agent", name: "@nova" },
                  },
                  {
                    number: 812,
                    source: "person",
                    kind: "tell",
                    key: null,
                    waited: true,
                    sender: { is: "agent", name: "@nova" },
                  },
                  {
                    number: 813,
                    source: "person",
                    kind: "wake",
                    key: "deploy",
                    waited: false,
                    sender: { is: "own", name: "@mira" },
                  },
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
        "GET /api/v1/agents/mira/wakes": NO_WAKES,
        "GET /api/v1/agents/mira/turns?since=2031-02-24T00%3A00%3A00.000Z": NO_TURNS,
        "GET /api/v1/agents/mira/listens": NO_LISTENS,
        "GET /api/v1/agents/mira": {
          body: {
            ...accounts("mira")["GET /api/v1/agents"].body.items[0],
            hours: { dayStart: "09:00", dayEnd: null },
          },
        },
      });

    it("are read a day at a time: where they went, and what they cost in tokens", async () => {
      const { cli } = turning();
      const read = await cli("agent turns mira --limit 3", { now: () => NOW });
      expect(read.out()).toBe(
        [
          `conversation: ${said}`,
          "2031-03-03: 2 turns, 1 calling no tool; tokens: 512,331 in (498,002 cached), 1,204 out, by 1 turn the product counted",
          "  00:10  4m 12s  completed  woken by #812 tell (person)  9 tool calls, 3 more by sub-agents  tokens: 512,331 in (498,002 cached), 1,204 out, context 43,093",
          "  00:02  12s  completed  begun by the product itself  no tool  tokens not known",
          "2031-03-02: 1 turn; tokens: 9,000 in, by 1 turn the product counted",
          "  23:50  1h 05m  failed  woken by the runner (back from a usage limit), #811 wake (board: ops#4, by @nova, waited), #812 tell (agent account @nova, waited), #813 wake (its own: deploy)  1 tool call  tokens: 9,000 in",
          "More before: console agent turns mira --since 2031-03-02 --before 2031-03-02T23:50:00.500Z",
          "",
        ].join("\n"),
      );
      // No line says a size in bytes: what a conversation holds is said in tokens.
      expect(read.out()).not.toContain("bytes");
    });

    it("say what is not known of a turn as that, and never as no tool or as a time (ADR-0391)", async () => {
      const uncounted = { read: null, cached: null, written: null, context: null };
      const silent = { tools: 0, subagentTools: 0, unknown: ["tools", "subagentTools"] };
      const { cli } = fakeConsole({
        ...accounts("mira"),
        "GET /api/v1/agents/mira/turns?since=2031-03-02T00%3A00%3A00.000Z": {
          body: {
            items: [
              turn({ n: 9, how: "under_way", ...silent, ...uncounted }),
              turn({
                n: 6,
                how: "ended",
                ...silent,
                unknown: [...silent.unknown, "end"],
                ...uncounted,
              }),
              turn({ n: 4, tools: 2, subagentTools: 0, unknown: ["subagentTools"], ...uncounted }),
              turn({ n: 2, tools: 0, subagentTools: 0 }),
            ],
            more: false,
            since: "2031-03-02T00:00:00.000Z",
            conversation: null,
          },
        },
      });
      const read = await cli("agent turns mira", { now: () => NOW });
      const woken = "woken by #812 tell (person)";
      expect(read.out().trimEnd().split("\n")).toEqual([
        "2031-03-03: 4 turns, 1 calling no tool, tool calls not known for 2; tokens: 512,331 in (498,002 cached), 1,204 out, by 1 turn the product counted",
        `  00:10  4m 12s  under way  ${woken}  tool calls not known`,
        `  00:10  how long not known  end not known  ${woken}  tool calls not known  tokens not known`,
        `  00:10  4m 12s  completed  ${woken}  2 tool calls, its sub-agents' not known  tokens not known`,
        `  00:10  4m 12s  completed  ${woken}  no tool  tokens: 512,331 in (498,002 cached), 1,204 out, context 43,093`,
      ]);
    });

    it("leave a conversation, whose size is said where the account is read (ADR-0265)", async () => {
      const { cli } = turning();
      // How large the conversation is, where the account is read.
      const one = await cli("agent mira", { now: () => NOW });
      expect(one.out()).toContain(`\nconversation: ${said}\n`);
    });

    it("are read since a date, today, yesterday or some days back, and nothing else is sent", async () => {
      const { calls, cli, refuses } = turning();
      // A day is a date, today, yesterday or some days back; nothing else is sent.
      await refuses("agent turns", "Say whose: console agent turns");
      await refuses("agent turns mira --since tomorrow", "Not a day: tomorrow", { now: () => NOW });
      await refuses("agent turns mira --since 2031-02-30", "Not a day: 2031-02-30", {
        now: () => NOW,
      });
      await refuses("agent turns mira --limit 0", "Not a number of turns, 1 to 200: 0");
      await refuses("agent turns mira --limit 201", "Not a number of turns, 1 to 200: 201");
      await refuses("agent turns mira --before soon", "Not a moment: soon");
      expect(calls).toEqual([]);
      // Some days back, as typed: a number below zero after the option is its value.
      for (const args of [
        ["agent", "turns", "mira", "--since", "-7"],
        ["agent", "turns", "mira", "--since=-7"],
      ]) {
        await cli(args, { now: () => NOW });
        expect(calls.at(-1)?.key, args.join(" ")).toBe(
          "GET /api/v1/agents/mira/turns?since=2031-02-24T00%3A00%3A00.000Z",
        );
      }
    });
  });

  it("tells an account that nobody supervises themselves, before anything is sent and where the console refuses (ADR-0180)", async () => {
    const mira = {
      ...ME,
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console as mira on mac-mini" },
    };
    const forbidden = refusalOf(
      403,
      "auth.forbidden",
      "Only a supervisor of the agent account may do this.",
    );
    const { calls, cli } = fakeConsole({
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
      const own = await cli(args, { exit: EXIT.usage });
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
      const own = await cli(args, { exit: EXIT.failed });
      expect(own.err(), args.join(" ")).toContain("Nobody supervises themselves");
      expect(own.err(), args.join(" ")).not.toContain("Hand the step to them");
    }
    // Another's, which it does not supervise: the refusal says whose the step is.
    const other = await cli("agent stop otis", { exit: EXIT.failed });
    expect(other.err()).toContain("auth.forbidden: Only a supervisor of the agent account");
    expect(other.err()).toContain("its manager's, whoever is above them");
    expect(other.err()).not.toContain("Nobody supervises themselves");
  });

  it("tells an administrator of what is not theirs to do of themselves who does it, and a member whose that is", async () => {
    const mira = { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" };
    const refusal =
      "An agent account does not name its own manager: another administrator does. Where there is none, a member is made one first.";
    const asked = async (role: "admin" | "member", message: string) => {
      const { cli } = fakeConsole({
        "GET /api/v1/me": { body: { ...ME, person: { ...mira, role }, agent: null } },
        "GET /api/v1/people?login=acme-mira": peopleOf({ ...mira, role }),
        "GET /api/v1/people?login=bob": peopleOf(BOB),
        [`PATCH /api/v1/people/${mira.id}`]: refusalOf(403, "auth.forbidden", message),
        [`POST /api/v1/people/${BOB.id}/erase`]: refusalOf(403, "auth.forbidden", message),
      });
      const said = await cli("person manager acme-mira bob", { exit: EXIT.failed });
      const erased = await cli("person erase bob --for-good", { exit: EXIT.failed });
      expect(erased.err()).toBe(said.err());
      return said.err();
    };
    // The hint of every such refusal would say that it does not administer, which it does.
    const own = await asked("admin", refusal);
    expect(own).toContain(`auth.forbidden: ${refusal}`);
    expect(own).toContain("console person role <member> <admin|member>");
    expect(own).not.toContain("Hand the step to them");
    const plain = await asked("member", "Only an administrator may do this.");
    expect(plain).toContain("Hand the step to them");
    expect(plain).not.toContain("console person role");
  });

  describe("a wake of an agent account's own (ADR-0145)", () => {
    const NOW = Date.parse("2026-11-20T03:10:20.000Z");
    const kept = (over: Record<string, unknown> = {}) => ({
      key: "wake",
      at: "2026-11-20T03:40:20.000Z",
      text: "Look at the deploy again.",
      createdAt: "2026-11-20T03:10:20.000Z",
      ...over,
    });
    /** The console, which says to each wake raised what `answers` holds in its turn. */
    const waking = (...answers: Answer[]) =>
      fakeConsole({
        "GET /api/v1/me": {
          body: { ...ME, workspace: { ...ME.workspace, timeZone: "Asia/Seoul" } },
        },
        "POST /api/v1/agents/me/wakes": answers,
        "DELETE /api/v1/agents/me/wakes/deploy": { body: { items: [] } },
        "DELETE /api/v1/agents/me/wakes/wake": refusalOf(
          404,
          "wake.not_found",
          "The account keeps no wake of that name.",
        ),
        "GET /api/v1/agents/me/signals": { body: { items: [], more: false, delivered: 0 } },
        "GET /api/v1/agents/me/wakes": { body: { items: [kept()] } },
      });
    const at = { now: () => NOW };

    it("is raised now with the words alone, and said by the signal it became", async () => {
      const { calls, cli } = waking({ status: 201, body: { signal: { number: 9 }, kept: null } });
      // Now: the words alone, and the signal it became.
      const now = await cli('agent wake me "Chrome is installed; go on with #28."', at);
      expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/wakes");
      expect(calls.at(-1)?.body).toEqual({ text: "Chrome is installed; go on with #28." });
      expect(now.out()).toBe(
        "Raised, as signal #9 of your record: your runner takes it as it takes any wake.\n",
      );
    });

    it("is kept for later: in so many minutes, at an hour of the workspace's clock, or on a day (ADR-0218)", async () => {
      const { calls, cli } = waking(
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
      );
      // In so many minutes: a moment, and what takes it away.
      const later = await cli('agent wake me "Look at the deploy again." --in 30', at);
      expect(calls.at(-1)?.body).toEqual({
        text: "Look at the deploy again.",
        at: "2026-11-20T03:40:20.000Z",
      });
      expect(later.out()).toContain("Kept: to come  wake  11-20 03:40Z  Look at the deploy again.");
      // That it is raised once, and what keeps one that comes again (ADR-0397): here, where an
      // account that keeps the next one at each raising reads it.
      expect(later.out()).toContain(
        "Take it away: console agent wake me --cancel\nIt is raised once, and a second under its name takes its place. Work that comes again is kept once: --every day --at 09:00 --key <name>",
      );
      // At an hour of the workspace's clock, the next time it says so: 14:30 in Seoul is 05:30
      // of the same day, since it is 12:10 there; under a name of its own, with no words.
      const clock = await cli("agent wake me --at 14:30 --key deploy", at);
      expect(calls.at(-1)?.body).toEqual({ at: "2026-11-20T05:30:00.000Z", key: "deploy" });
      expect(clock.out()).toContain("Take it away: console agent wake me --cancel --key deploy\n");
      // `me` is the account wherever it stands among the flags.
      await cli("agent wake --in 30 me", at);
      expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/wakes");
      expect(calls.at(-1)?.body).toEqual({ at: "2026-11-20T03:40:20.000Z" });
      // On a day (ADR-0218), by the workspace's clock as the hour is: nine tomorrow morning in
      // Seoul is midnight of the world's clock, and the console is asked for that moment.
      const morning = await cli(
        'agent wake me "Read the answer." --on tomorrow --at 09:00 --key morning',
        at,
      );
      expect(calls.at(-1)?.body).toEqual({
        text: "Read the answer.",
        at: "2026-11-21T00:00:00.000Z",
        key: "morning",
      });
      expect(morning.out()).toContain(
        "Take it away: console agent wake me --cancel --key morning\n",
      );
    });

    it("is refused in the console's words, to a person who asks for one too", async () => {
      const { refuses } = waking(
        refusalOf(429, "signal.too_many", "As many within the hour as it may."),
      );
      // What the console refuses is said as it says it.
      await refuses("agent wake me", "As many within the hour as it may.", {
        exit: EXIT.failed,
        ...at,
      });
      await fakeConsole({
        "GET /api/v1/me": { body: ME },
        "POST /api/v1/agents/me/wakes": refusalOf(404, "agent.not_found", "No such agent account."),
      }).refuses("agent wake me", "No such agent account.", { exit: EXIT.failed });
    });

    it("is taken away by its name, and one that is not kept is said so", async () => {
      const { cli, refuses } = waking();
      // Taken away by its name; one that is not kept is said so.
      const gone = await cli("agent wake me --cancel --key deploy", at);
      expect(gone.out()).toBe("The wake deploy is taken away.\n");
      await refuses("agent wake me --cancel", "The account keeps no wake of that name.", {
        exit: EXIT.failed,
        ...at,
      });
    });

    it("is listed with the others kept for later, once or again", async () => {
      const kept = {
        key: "deploy",
        text: "Look at the deploy.",
        at: "2026-11-20T03:40:00.000Z",
        createdAt: "2026-11-20T03:10:00.000Z",
      };
      const { cli, refuses } = fakeConsole({
        "GET /api/v1/me": { body: ME },
        "GET /api/v1/agents/me/wakes": { body: { items: [kept] } },
      });
      const listed = await cli("agent wake me --list", at);
      expect(listed.out()).toBe("to come  deploy  11-20 03:40Z  Look at the deploy.\n");
      const json = await cli("agent wake me --list --json", at);
      expect(JSON.parse(json.out())).toEqual({ items: [kept] });
      await refuses("agent wake me --list --in 30", "Say when, or nothing for now", at);
      await refuses("agent wake me words --list", "Say when, or nothing for now", at);
      const none = fakeConsole({
        "GET /api/v1/me": { body: ME },
        "GET /api/v1/agents/me/wakes": { body: { items: [] } },
      });
      expect((await none.cli("agent wake me --list", at)).out()).toBe(
        "No wake is kept for later.\n",
      );
    });

    it("is asked for as it is said before the console is asked for it", async () => {
      const { calls, cli, refuses } = waking();
      // What is not said right is asked for before the console is.
      await refuses(
        "agent wake me --in soon",
        "Not a number of minutes, from 1 to 44640: soon",
        at,
      );
      await refuses('agent wake me --key "Not A Name"', "Not a name for a wake", at);
      // A name is of a wake that is kept: with no time said it was dropped, and the words raised.
      for (const words of [[], ["Write the weekly."]]) {
        await refuses(
          ["agent", "wake", "me", ...words, "--key", "weekly"],
          "--key names a wake that is kept for later. Say when, with --in <minutes>, --at <HH:MM> or --every <rhythm>, or leave --key out to be woken now.\n",
          at,
        );
      }
      await refuses(
        "agent wake me words more",
        "Say when, or nothing for now: console agent wake me",
        at,
      );
      // A day is the day of an hour: by itself, or with minutes, it is answered with what to type.
      for (const args of [
        ["agent", "wake", "me", "--on", "tomorrow"],
        ["agent", "wake", "me", "--on", "tomorrow", "--in", "5"],
      ]) {
        const dayAlone = await cli(args, { ...at, exit: EXIT.usage });
        expect(dayAlone.err()).toBe(
          'A day is the day of an hour: --on goes with --at, never with --in or by itself: console agent wake me ["<words>"] --on <day> --at <HH:MM>\n',
        );
      }
      // --key is read before the console is asked who is asking; the rest before the wake is sent.
      expect(calls.map((call) => call.key)).not.toContain("POST /api/v1/agents/me/wakes");
    });

    it("comes again where it is said how often, the times left to the console to count (ADR-0397)", async () => {
      const every = { days: ["monday"], at: "09:00" };
      const report = kept({
        key: "week-report",
        at: "2026-11-23T00:00:00.000Z",
        text: "Write the week's report.",
        every,
      });
      const { calls, cli, refuses } = waking(
        { status: 201, body: { signal: null, kept: report } },
        {
          status: 201,
          body: { signal: null, kept: { ...report, every: { at: "10:00" } }, replaced: report },
        },
        { status: 201, body: { signal: null, kept: { ...report, every: { hours: 4 } } } },
      );
      const said = await cli(
        'agent wake me "Write the week\'s report." --every monday --at 9:00 --key week-report',
        at,
      );
      expect(calls.at(-1)?.body).toEqual({
        text: "Write the week's report.",
        key: "week-report",
        every,
      });
      expect(said.out()).toBe(
        [
          "Kept: comes again  week-report  every Monday at 09:00, next 11-23 00:00Z; not raised yet; kept since 11-20 03:10Z  Write the week's report.",
          "It comes by itself until it is taken away: keep nothing for its next time. The session it reaches may know nothing but its words: what to do, where the answer goes, and on whose word.",
          "Change it: the same command under --key week-report; said without words, its words stay. Take it away: console agent wake me --cancel --key week-report\n",
        ].join("\n"),
      );
      // Moved without words, which stay: what it took the place of is said.
      const moved = await cli("agent wake me --every day --at 10:00 --key week-report", at);
      expect(calls.at(-1)?.body).toEqual({ key: "week-report", every: { at: "10:00" } });
      expect(moved.out()).toContain(
        "It took the place of: comes again  week-report  every Monday at 09:00, next",
      );
      // Every so many hours, the first at an hour of the workspace's clock where one is said.
      await cli('agent wake me "Look." --every 4h --at 14:30 --key week-report', at);
      expect(calls.at(-1)?.body).toEqual({
        text: "Look.",
        key: "week-report",
        every: { hours: 4 },
        at: "2026-11-20T05:30:00.000Z",
      });
      // What is said otherwise is answered with the form to type, before the console is asked.
      const before = calls.length;
      await refuses("agent wake me look --every 10m --key look", "a job of your runner looks", at);
      await refuses("agent wake me look --every day --key look", "--every day --at 09:00", at);
      for (const key of ["", " --key wake"]) {
        await refuses(
          `agent wake me look --every day --at 09:00${key}`,
          "A wake that comes again has a name of its own",
          at,
        );
      }
      expect(calls).toHaveLength(before);
    });

    it("is taken away by a supervisor of the account, who keeps none for it", async () => {
      const { calls, cli, refuses } = fakeConsole({
        ...accounts("mira"),
        "DELETE /api/v1/agents/mira/wakes/week-report": [
          { body: { items: [] } },
          { body: { items: [], waiting: 12 } },
        ],
      });
      const gone = await cli("agent wake mira --cancel --key week-report");
      expect(calls.at(-1)?.key).toBe("DELETE /api/v1/agents/mira/wakes/week-report");
      expect(gone.out()).toBe(
        "The wake week-report of @mira is taken away, and it is told so with what wakes it next.\n",
      );
      // The last one it raised, which waits for the account yet, is not to be done either.
      const waits = await cli("agent wake mira --cancel --key week-report");
      expect(waits.out()).toContain(
        "wakes it next. The last one it raised, #12, still waits for it: it is told not to do that one either.",
      );
      const before = calls.length;
      for (const args of [
        "agent wake mira --cancel",
        "agent wake mira --key week-report",
        "agent wake mira words --cancel --key week-report",
      ]) {
        await refuses(args, "console agent wake <handle> --cancel --key <name>");
      }
      expect(calls).toHaveLength(before);
    });

    it("stands over the record while it is kept, which holds it once it is raised", async () => {
      const { cli } = waking();
      // What is kept for later stands over the record, which holds it once it is raised.
      const record = await cli("agent signals me", at);
      expect(record.out()).toBe("to come  wake  11-20 03:40Z  Look at the deploy again.\n");
    });

    it("is read whole where it comes again, by whoever is to change its words (ADR-0397)", async () => {
      const words = (length: number) => "x".repeat(length);
      const every = { at: "09:00" };
      const duty = (key: string, text: string) => kept({ key, text, every });
      const { cli } = fakeConsole({
        "GET /api/v1/me": { body: ME },
        "GET /api/v1/agents/me/signals": { body: { items: [], more: false, delivered: 0 } },
        "GET /api/v1/agents/me/wakes": {
          body: {
            items: [
              kept({ text: words(300) }),
              duty("lines", words(600)),
              duty("report", words(601)),
            ],
          },
        },
        "POST /api/v1/agents/me/wakes": {
          status: 201,
          body: { signal: null, kept: kept(), replaced: kept({ text: words(700) }), waiting: 12 },
        },
      });
      // One raised once is told by its first words; a duty is read whole, up to a length at which
      // it is cut and said to be, with the command that prints the rest.
      const record = await cli("agent signals me", at);
      const lines = record.out().trimEnd().split("\n");
      expect(lines).toHaveLength(4);
      expect(lines[0]).toContain(`${words(300).slice(0, 119)}…`);
      expect(lines[1]?.endsWith(`  ${words(600)}`)).toBe(true);
      expect(lines[2]?.endsWith("…")).toBe(true);
      expect(lines[3]).toBe("  Its words whole: console agent signals me --json");
      // What a new one took the place of stands nowhere else: whole, however long.
      const moved = await cli("agent wake me look --in 30", at);
      expect(moved.out()).toContain(words(700));
      // The last one it raised may come with the old words, from a runner that has it already.
      expect(moved.out()).toContain(
        "The last one it raised, #12, still waits for you, and may come with the old words: go by the new ones.",
      );
    });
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
    const { calls, cli, refuses } = fakeConsole({
      "POST /api/v1/agents/me/reset": [
        { status: 201, body: sent("The release is out. Next: its notes.") },
        { status: 201, body: sent("From a file.") },
        refusalOf(409, "agent.stopped", "A supervisor stopped the agent."),
        refusalOf(429, "signal.too_many", "As many as an hour takes."),
      ],
    });
    const asked = await cli('agent reset me "The release is out. Next: its notes."');
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/me/reset");
    expect(calls.at(-1)?.body).toEqual({ text: "The release is out. Next: its notes." });
    // It says when the new conversation begins, and what goes with it: nothing but the words.
    expect(asked.out()).toBe(
      "Asked, as signal #12 of your record: when this turn is over, your session ends and a new conversation begins with these words. Nothing else of this one goes with it: put what must be kept on the board, in your desk or in your product's memory before the turn ends.\n",
    );
    // The words from a file, or from standard input, as a supervisor's are.
    await cli("agent reset me --file why.md", {
      readFile: async () => "From a file.\n",
    });
    expect(calls.at(-1)?.body).toEqual({ text: "From a file." });
    // What the console refuses is said as it says it: a stop that stands, and the hour's bound.
    await refuses("agent reset me Again.", "A supervisor stopped the agent.", {
      exit: EXIT.failed,
    });
    await refuses("agent reset me Again.", "As many as an hour takes.", { exit: EXIT.failed });
    // Why is needed, and asked for before the console is.
    const before = calls.length;
    for (const args of [
      ["agent", "reset", "me"],
      ["agent", "reset", "me", "   "],
      ["agent", "reset", "me", "words", "more"],
    ]) {
      await refuses(args, 'console agent reset me "<why>"');
    }
    expect(calls.length).toBe(before);
    // A supervisor's reset of another account is the signal it was: sent at once, words or none.
    const theirs = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/signals": { status: 201, body: { ...sent(""), by: BOB } },
    });
    await theirs.cli("agent reset mira");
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
    const { cli } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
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
    const unheard = await cli("agent mira");
    expect(unheard.out()).toContain("state: no runner has been heard from yet");
    expect(unheard.out()).not.toContain("runner:");
    expect(unheard.out()).not.toContain("usage:");
    const full = await cli("agent mira", { now: () => Date.parse(WHEN) });
    expect(full.out()).toContain(
      [
        // The moment after `since` is the state's; the reason stands apart from it, and an
        // answer that names no moment for it, a console's of before, has it with none.
        `state: refused since ${SAME_YEAR}; why: model refused; its runner was last heard from ${SAME_YEAR}`,
        `usage: 5-hour 82% used, near its limit, resets 10-09 13:00Z; weekly near its limit (as its product said ${SAME_YEAR})`,
        "runner: 0.5.0 on mac-mini (macOS 15.1), as mira",
        // Under where it runs, and only since a login session keeps it (ADR-0292).
        "kept by: launchd, in a login of mira: a logout, or a restart of what draws the screen, ends the runner until mira logs in again. To outlive a login, in its desk: console agent setup --refresh --service launchd-daemon, then the line it prints, run once by an administrator of the machine.",
        // A version the driver was not tried with stands as any other: said where something
        // went wrong, on the session's record, and never as a standing label (ADR-0182).
        "product: Claude Code 2.1.0",
        // When its product's sign-in ends, where its runner knows, and by whose word (ADR-0261).
        "sign-in: ends 12-27 09:28Z (as its product says)",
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
    const { cli } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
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
        {
          body: {
            ...mira,
            runner: {
              ...runner,
              signIn: { endsAt: WHEN, by: "product" },
              sources: [
                { name: "slack", state: "failing", since: WHEN, why: "token_revoked" },
                { name: "discord", state: "connected", since: WHEN },
              ],
            },
          },
        },
      ],
    });
    const some = await cli("agent mira", { now: () => Date.parse(WHEN) });
    // What does not work stands under the state, before how the account runs, and not again below.
    expect(some.out()).toContain(
      [
        `state: running since ${SAME_YEAR}; why: started; its runner was last heard from ${SAME_YEAR}`,
        "does not work:",
        `  job probe: every 5 min, curl -fsS https://service.example/health; last ran ${SAME_YEAR}, failed (exit code 7); wakes for a failure, which holds since ${SAME_YEAR}`,
        "runner: 0.7.4 on mac-mini (macOS 15.1), as mira",
      ].join("\n"),
    );
    expect(some.out().match(/probe/g)).toHaveLength(1);
    expect(some.out()).toContain(
      [
        "signals: 8 of 10 delivered",
        "jobs its runner runs by itself:",
        "  disk: every 60 min, node jobs/disk.mjs; has not run yet; wakes for what it writes; 2 runs skipped",
      ].join("\n"),
    );
    const none = await cli("agent mira", { now: () => Date.parse(WHEN) });
    expect(none.out()).toContain("signals: 8 of 10 delivered");
    expect(none.out()).not.toContain("jobs");
    expect(none.out()).not.toContain("does not work");
    const cut = await cli("agent mira", { now: () => Date.parse(WHEN) });
    expect(cut.out()).toContain(
      [
        "does not work:",
        `  slack failing (token_revoked) since ${SAME_YEAR}`,
        `  its product's sign-in ended ${SAME_YEAR}`,
        "",
      ].join("\n"),
    );
    expect(cut.out()).toContain(
      `wake sources beside the console: discord connected since ${SAME_YEAR}\n`,
    );
    expect(cut.out()).not.toContain("sign-in: ends");
  });

  it("records the accounts an agent holds elsewhere, and takes one away (ADR-0089)", async () => {
    const mira = {
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      manager: null,
      supervised: false,
      state: null,
      runner: null,
    };
    const { calls, cli, refuses } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "PATCH /api/v1/agents/mira": {
        body: { ...mira, accounts: { github: "acme-mira", slack: "U0123 (mira)" } },
      },
      "GET /api/v1/agents/mira": { body: { ...mira, accounts: { github: "acme-mira" } } },
    });
    const kept = await cli(
      'agent @mira --account github=acme-mira --account "slack = U0123 (mira)" --account mail=none',
    );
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
    const read = await cli("agent mira");
    expect(read.out()).toContain("accounts elsewhere: github acme-mira");
    expect(read.out()).toContain("You do not supervise it.");
    // Who reads itself, and is answered its hours, is told no such thing.
    const itself = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/listens": NO_LISTENS,
      "GET /api/v1/agents/mira": { body: { ...mira, hours: { dayStart: "09:00", dayEnd: null } } },
      "GET /api/v1/agents/mira/turns?since=1970-01-01T00%3A00%3A00.000Z&limit=1": NO_TURNS,
      "GET /api/v1/agents/mira/wakes": NO_WAKES,
    });
    expect((await itself.cli("agent mira")).out()).not.toContain("supervise");
    // What names no service or no name is a misuse, and asks nothing of the console.
    const before = calls.length;
    for (const word of ["github", "=acme-mira", "github=", "  =  "]) {
      await refuses(`agent mira --account "${word}"`, "--account github=acme-mira");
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
    const { calls, cli, refuses } = fakeConsole({
      ...accounts("mira"),
      "PATCH /api/v1/agents/mira": [
        { body: { ...mira, hours: { dayStart: "08:30", dayEnd: "18:00" } } },
        { body: { ...mira, hours: { dayStart: "09:00", dayEnd: null } } },
      ],
    });
    const kept = await cli("agent mira --day-start 08:30 --day-end 18:00");
    expect(calls.at(-1)?.body).toEqual({ dayStart: "08:30", dayEnd: "18:00" });
    expect(kept.out()).toContain("day: starts 08:30, ends 18:00, in the workspace's time zone");
    // none takes an hour away: the usual start, and no end.
    const usual = await cli("agent mira --day-start none --day-end none");
    expect(calls.at(-1)?.body).toEqual({ dayStart: null, dayEnd: null });
    expect(usual.out()).toContain("day: starts 09:00, with no end, in the workspace's time zone");
    // What is no hour never leaves the machine.
    const before = calls.length;
    for (const word of ["9", "9:00", "24:00", "18:60", "noon"]) {
      await refuses(`agent mira --day-end "${word}"`, "Say one as 09:00 or 18:30, or none.");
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
      [OPEN_RUNS]: pageOf(RUN),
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
        const { calls, cli } = fakeConsole(table, { unlisted: true });
        const run = await cli(args(who), { exit: EXIT.failed });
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
    const { calls, cli } = fakeConsole({
      ...Object.fromEntries(
        [person, MIRA, JUNO].map((one) => [`GET /api/v1/people/${one.id}/work`, work]),
      ),
      "GET /api/v1/people?login=mira": people(person),
      "GET /api/v1/people?login=%40mira": people(MIRA),
      "GET /api/v1/people?login=Mira%40Acme.Example": people(JUNO),
    });
    await cli("work --person mira");
    expect(calls.at(-1)?.key).toBe(`GET /api/v1/people/${person.id}/work`);
    // The handle was not asked for: the login named someone.
    expect(calls.map((call) => call.key)).not.toContain("GET /api/v1/people?login=%40mira");
    await cli("work --person @mira");
    expect(calls.at(-1)?.key).toBe(`GET /api/v1/people/${MIRA.id}/work`);
    // A word that is spelled as no handle is asked as a login alone: an address, say.
    const before = calls.length;
    await cli("work --person Mira@Acme.Example");
    expect(calls.slice(before).map((call) => call.key)).toEqual([
      "GET /api/v1/people?login=Mira%40Acme.Example",
      `GET /api/v1/people/${JUNO.id}/work`,
    ]);
  });

  it("says the forms where a word names nobody, with the names near it among whom the asker sees", async () => {
    const CARLA = { ...BOB, id: "0199c4d8-0000-7000-8000-00000000000c", login: "carla" };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/people": people(PERSON, BOB, CARLA, MIRA, JUNO),
      [OPEN_RUNS]: pageOf(RUN),
      "GET /api/v1/people?login=carl": people(),
      "GET /api/v1/people?login=%40carl": people(),
      "GET /api/v1/people?login=mirra": people(),
      "GET /api/v1/people?login=%40mirra": people(),
      "GET /api/v1/people?login=zed": people(),
      "GET /api/v1/people?login=%40zed": people(),
      "GET /api/v1/people?login=%40bob": people(),
    });
    const near = await cli("member add carl", { exit: EXIT.usage });
    expect(near.err()).toBe(
      "Nobody of the workspace is called carl by login, by @handle or by a handle alone, or they are not yours to see: console people lists whom you see.\nNear it: carla\n",
    );
    // An agent account is offered by its handle, a letter away as at a common start.
    const account = await cli("ask Which? --option a --option b --to mirra", { exit: EXIT.usage });
    expect(account.err()).toContain("is called mirra by login");
    expect(account.err()).toContain("\nNear it: @mira\n");
    // Nothing near: the sentence alone.
    const far = await cli("team add platform zed", { exit: EXIT.usage });
    expect(far.err()).toContain("Nobody of the workspace is called zed");
    expect(far.err()).not.toContain("Near it");
    // The @ names a handle and never a login: a person has none, and their login is offered.
    const before = calls.length;
    const person = await cli("person role @bob admin", { exit: EXIT.usage });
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
    const bare = await unlisted.cli("work --person carl", { exit: EXIT.usage });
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
      [
        (who) => ["agent", "secrets", who, "--approved"],
        "GET /api/v1/agents/mira/secret-approvals",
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
        const { calls, refuses } = fakeConsole(
          { "GET /api/v1/agents": { body: { items: [account(JUNO), account(MIRA)] } } },
          { unlisted: true },
        );
        await refuses(args(who), "not_found: Nothing here", { exit: EXIT.failed });
        // The listing, then the account by its handle, whatever it was named by.
        expect(
          calls.map((call) => call.key.split("?")[0]),
          `${args(who).join(" ")}`,
        ).toEqual(["GET /api/v1/agents", asked]);
      }
    }
    // An address is a login, and the account's own word asks the listing nothing.
    const { calls, refuses } = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(JUNO), account(MIRA)] } },
      "GET /api/v1/agents/juno": MISSING,
      "GET /api/v1/agents/me/signals": MISSING,
    });
    await refuses("agent juno@acme.example", "not_found: Nothing here", { exit: EXIT.failed });
    expect(calls.at(-1)?.key).toBe("GET /api/v1/agents/juno");
    const before = calls.length;
    await refuses("agent signals me", "not_found: Nothing here", { exit: EXIT.failed });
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
        [`GET /api/v1/agents/${who}`]: refusalOf(
          404,
          "agent.not_found",
          "The agent account was not found.",
        ),
      });
    for (const who of ["me", "@me"]) {
      const read = asked(who);
      const view = await read.cli(`agent "${who}"`);
      expect(view.out()).toContain("@mira  Mira");
      // Who it is, then the account by its handle, and where it listens by the handle too.
      expect(read.calls.map((call) => call.key.split("?")[0])).toEqual([
        "GET /api/v1/me",
        "GET /api/v1/agents/mira",
        "GET /api/v1/agents/mira/listens",
      ]);
      // What an account keeps of itself, the hours of its day, is kept by the same word.
      const kept = asked(who);
      await kept.cli(`agent "${who}" --day-end 18:00`);
      expect(kept.calls.map((call) => call.key)).toEqual([
        "GET /api/v1/me",
        "PATCH /api/v1/agents/mira",
      ]);
    }
    // A person has no account of that kind: told so with the form to type, and nothing read.
    const person = fakeConsole({ "GET /api/v1/me": { body: ME } });
    const refused = await person.cli("agent me", { exit: EXIT.usage });
    expect(refused.err()).toContain("console agent <handle>");
    expect(refused.err()).not.toContain("agent.not_found");
    expect(person.calls.map((call) => call.key)).toEqual(["GET /api/v1/me"]);
    // A token the console does not know is said as that.
    const nobody = fakeConsole({ "GET /api/v1/me": { body: { ...ME, person: null } } });
    await nobody.refuses("agent me", "console login", { exit: EXIT.failed });
  });

  it("refuses an agent command whose word names no account it lists, a login under the @, or two accounts", async () => {
    // A handle comes first, as an agent command always read its word: the account that signs
    // in as juno is named by its own handle.
    const signsInAsJuno = { ...MIRA, login: "juno" };
    const listed = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(JUNO), account(signsInAsJuno)] } },
      "GET /api/v1/agents/juno": MISSING,
    });
    await listed.refuses("agent juno", "not_found: Nothing here", { exit: EXIT.failed });
    expect(listed.calls.at(-1)?.key).toBe("GET /api/v1/agents/juno");
    // Nobody of the listing: said with the forms, and the names near, before anything is sent.
    const before = listed.calls.length;
    const none = await listed.cli("agent tell mirra Hold.", { exit: EXIT.failed });
    expect(none.err()).toBe(
      "agent.not_found: no agent account is called mirra by handle, with or without the @, or by login, or it is not yours to see: console agents lists those you see.\nNear it: @mira\n",
    );
    expect(listed.calls.slice(before).map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
    // A login is no handle: under the @ it names nobody.
    const { calls, cli } = fakeConsole({
      "GET /api/v1/agents": { body: { items: [account(MIRA)] } },
    });
    const login = await cli("agent @acme-mira", { exit: EXIT.failed });
    expect(login.err()).toContain("agent.not_found: no agent account is called @acme-mira");
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
    const at = await listed.cli("agent zed", { exit: EXIT.failed });
    expect(at.err()).toContain("agent.not_found: no agent account is called zed");
    expect(at.err()).not.toContain("Near it");
    // Two accounts whose rows carry one login: which was meant is not guessed.
    const twice = fakeConsole({
      "GET /api/v1/agents": {
        body: { items: [account({ ...JUNO, login: "acme-mira" }), account(MIRA)] },
      },
    });
    const two = await twice.cli("agent stop acme-mira", { exit: EXIT.failed });
    expect(two.err()).toBe(
      "Several agent accounts sign in as acme-mira: @juno, @mira. Say which by its handle.\n",
    );
    expect(twice.calls.map((call) => call.key)).toEqual(["GET /api/v1/agents"]);
  });
});

describe("agent record: what a hook of the product reports of a turn (ADR-0383)", () => {
  // Lines shaped as Claude Code wrote them into its record of a conversation; every id is invented.
  const line = (value: unknown): string => JSON.stringify(value);
  const LAST = "0199c4d8-0000-7000-8000-0000000000f4";
  const RECORD = [
    line({
      type: "user",
      uuid: "0199c4d8-0000-7000-8000-0000000000e1",
      message: { content: "Earlier." },
    }),
    line({ type: "system", subtype: "stop_hook_summary" }),
    line({
      type: "user",
      uuid: "0199c4d8-0000-7000-8000-0000000000f0",
      message: { content: "Run it." },
    }),
    line({
      type: "assistant",
      uuid: LAST,
      version: "2.1.358",
      message: {
        id: "msg_a",
        model: "claude-opus-5-6",
        content: [{ type: "text", text: "done" }],
        usage: { input_tokens: 3, cache_read_input_tokens: 1200, output_tokens: 8 },
      },
    }),
    "",
  ].join("\n");
  const HOOK = line({
    session_id: "0199c4d8-0000-7000-8000-0000000000c1",
    transcript_path: "/home/mira/.claude/projects/desk/s.jsonl",
    hook_event_name: "Stop",
    effort: { level: "xhigh" },
  });
  const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
  /** What the product tells a session on its provider's machines of itself, in the environment of its hooks. */
  const SESSION = "cse_01ABCDEFGHJKLMNPQRSTUVW2";
  const THERE = {
    ...SIGNED_IN,
    CLAUDE_CODE_REMOTE: "true",
    CLAUDE_CODE_REMOTE_SESSION_ID: SESSION,
  };

  it("sends nothing of a session that is none at the provider's, says nothing and fails nothing", async () => {
    for (const env of [SIGNED_IN, { ...SIGNED_IN, CLAUDE_CODE_REMOTE_SESSION_ID: "" }]) {
      const { calls, cli } = fakeConsole({});
      const read: string[] = [];
      const ran = await cli("agent record", {
        env,
        readStdin: async () => {
          read.push("standard input");
          return HOOK;
        },
        readBytes: async (path) => {
          read.push(path);
          return bytes(RECORD);
        },
      });
      expect(calls).toEqual([]);
      expect(read).toEqual([]);
      expect(ran.out()).toBe("");
      expect(ran.err()).toBe("");
    }
  });

  it("says in one line, ending with 1, that the session's name does not read, and writes no more of the name than a line holds", async () => {
    const signIn = `cns_a_${"Ab3-_xYz9".repeat(5).slice(0, 43)}`;
    for (const [name, shown] of [
      ["sess_01AB", "sess_01AB"],
      ["cse_01AB-cd", "cse_01AB-cd"],
      ["0199c4d8-0000-7000-8000-0000000000c1", "0199c4d8-0000-7000-8000-0000000000c1"],
      // From outside, and nothing of it is a line, a colour or a sign-in of the console's.
      ["cse_01\n\u001b[31mAll is well.\u202e", "cse_01___31mAll_is_well._"],
      ["x".repeat(5000), `${"x".repeat(40)}\u2026`],
      [signIn, "_withheld_"],
    ] as const) {
      const { calls, cli } = fakeConsole({});
      const ran = await cli("agent record", {
        env: { ...SIGNED_IN, CLAUDE_CODE_REMOTE_SESSION_ID: name },
        readStdin: async () => HOOK,
        readBytes: async () => bytes(RECORD),
        exit: EXIT.failed,
      });
      expect(calls).toEqual([]);
      expect(ran.out()).toBe("");
      expect(ran.err()).toBe(
        `console agent record: CLAUDE_CODE_REMOTE_SESSION_ID names no session this command can read (${shown}): the turn is not reported.\n`,
      );
    }
  });

  it("reads what the hook hands it, makes the report of the turn the record ends with, and sends it as the account", async () => {
    const { calls, cli } = fakeConsole({
      "POST /api/v1/agents/me/reports": { status: 201, body: { known: false } },
    });
    const read: string[] = [];
    const ran = await cli("agent record", {
      env: THERE,
      readStdin: async () => HOOK,
      readBytes: async (path) => {
        read.push(path);
        return bytes(RECORD);
      },
    });
    expect(read).toEqual(["/home/mira/.claude/projects/desk/s.jsonl"]);
    expect(calls.map((call) => call.key)).toEqual(["POST /api/v1/agents/me/reports"]);
    expect(calls[0]?.body).toEqual({
      session: SESSION,
      key: LAST,
      over: true,
      model: "claude-opus-5-6",
      effort: "xhigh",
      version: "2.1.358",
      tokens: { read: 1203, cached: 1200, written: 8, context: 1203 },
      // No signal of the runner's stands in it: a person's own turn.
      read: { said: [], named: [] },
      events: [{ kind: "assistant", text: "done" }],
    });
    // A hook's caller reads what it prints: it prints nothing.
    expect(ran.out()).toBe("");
    expect(ran.err()).toBe("");
  });

  it("reads the end of a long record alone, and says that the turn may begin before it", async () => {
    const { calls, cli } = fakeConsole({
      "POST /api/v1/agents/me/reports": { status: 200, body: { known: true } },
    });
    const asked: [string, number][] = [];
    await cli("agent record", {
      env: THERE,
      readStdin: async () => HOOK,
      readTail: async (path, most) => {
        asked.push([path, most]);
        // The end of a record, from the middle of a line on.
        const whole = RECORD.split("\n").slice(2).join("\n");
        return { bytes: bytes(`f-a-line","x":1}\n${whole}`), partial: true };
      },
    });
    expect(asked).toEqual([["/home/mira/.claude/projects/desk/s.jsonl", 16 * 1024 * 1024]]);
    expect(calls[0]?.body).toMatchObject({
      key: LAST,
      events: [{ kind: "assistant", text: "done" }],
      left: 1,
    });
  });

  it("never ends with what the product reads of a hook as a word not to stop: whatever fails is one line and the end 1", async () => {
    const { calls, cli } = fakeConsole({
      "POST /api/v1/agents/me/reports": [
        refusalOf(429, "agent.too_many_reports", "As many as an hour takes."),
        refusalOf(403, "agent.own_command", "Asked by the account itself."),
      ],
    });
    const hooked = { readStdin: async () => HOOK, readBytes: async () => bytes(RECORD) };
    for (const [args, over, says] of [
      [
        ["agent", "record"],
        hooked,
        "console agent record: agent.too_many_reports: As many as an hour takes.\n",
      ],
      [
        ["agent", "record"],
        hooked,
        "console agent record: agent.own_command: Asked by the account itself.\n",
      ],
      // What is no flag and no word of it is a failure, not a misuse.
      [["agent", "record", "--no-such-flag"], hooked, /^console agent record: .+\n$/],
      [
        ["agent", "record", "a-word"],
        hooked,
        /^console agent record: console agent record takes no word/,
      ],
      // What a hook did not hand over: nothing, or words that name no record.
      [
        ["agent", "record"],
        { readStdin: async () => "" },
        /^console agent record: Standard input names no record/,
      ],
      [
        ["agent", "record"],
        { readStdin: async () => line({ hook_event_name: "Stop" }) },
        /names no record/,
      ],
      // A record that is not there.
      [
        ["agent", "record"],
        {
          readStdin: async () => HOOK,
          readBytes: async () => {
            throw new Error("ENOENT: no such file\nat somewhere");
          },
        },
        "console agent record: ENOENT: no such file\n",
      ],
      // Nobody signed in.
      [
        ["agent", "record"],
        { ...hooked, env: { CLAUDE_CODE_REMOTE_SESSION_ID: SESSION } },
        /^console agent record: .+\n$/,
      ],
    ] as const) {
      const ran = await cli(args, { env: THERE, ...over, exit: EXIT.failed });
      expect(ran.out()).toBe("");
      expect(ran.err()).toMatch(
        typeof says === "string"
          ? new RegExp(`^${says.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`)
          : says,
      );
      expect(ran.err().trimEnd().split("\n").length).toBeLessThanOrEqual(2);
    }
    expect(calls).toHaveLength(2);
  });

  it("sends nothing where the record holds no line of a turn, and that is no failure", async () => {
    const { calls, cli } = fakeConsole({});
    const ran = await cli("agent record", {
      env: THERE,
      readStdin: async () => HOOK,
      readBytes: async () => bytes(`${line({ type: "system", subtype: "stop_hook_summary" })}\n`),
    });
    expect(calls).toEqual([]);
    expect(ran.err()).toBe("");
  });
});

describe("an agent account's settings (ADR-0385)", () => {
  const KEPT = {
    settings: {
      driver: "codex",
      wake: ["console", "slack"],
      gather: { every: 30, outsiders: { day: 40 } },
      secrets: { env: { GH_TOKEN: "github.token" } },
    },
    revision: 3,
    moved: true,
    updatedAt: WHEN,
    notRead: [],
    costMembers: [],
  };

  it("reads its own, a line a word under the path that changes it, and a supervisor's by the handle", async () => {
    const { calls, cli } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/me/settings": { body: KEPT },
      "GET /api/v1/agents/mira/settings": {
        body: { settings: {}, revision: 0, moved: false, updatedAt: null },
      },
    });
    const own = await cli("agent settings");
    expect(own.out()).toBe(
      [
        "driver: codex",
        "wake: console, slack",
        "gather.every: 30",
        "gather.outsiders.day: 40",
        "secrets.env.GH_TOKEN: github.token",
        "at the default: runs, cloud, conversation, costs, status",
        "",
      ].join("\n"),
    );
    // Its own needs no listing; a handle is found as every agent command finds one.
    expect(calls.map((call) => call.key)).toEqual(["GET /api/v1/agents/me/settings"]);
    const named = await cli("agent settings @mira");
    // No runner took its desk's file into them yet: what stands here is not all it runs by.
    expect(named.out()).toBe(
      "at the default: runs, driver, cloud, wake, conversation, costs, gather, status, secrets\nnot handed over yet: until the account's runner starts on 0.9, the runner.json on its desk counts. What is said here by then stands, and the rest is taken over from the file\n",
    );
    expect(calls.slice(1).map((call) => call.key)).toEqual([
      "GET /api/v1/agents",
      "GET /api/v1/agents/mira/settings",
    ]);
    const asJson = await cli("agent settings --json");
    expect(JSON.parse(asJson.out())).toEqual(KEPT);
  });

  it("changes keys and words under them in one request, each key sent whole, with the revision it read", async () => {
    const after = { ...KEPT, revision: 4 };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/agents/me/settings": { body: KEPT },
      "PATCH /api/v1/agents/me/settings": [{ body: after }, { body: KEPT }],
    });
    const changed = await cli([
      "agent",
      "settings",
      "--set",
      "driver=claude",
      "--set",
      "wake=console, discord",
      "--set",
      "gather.outsiders.hour=5",
      "--set",
      "secrets.files.keys/deploy.json=deploy.key",
      "--set",
      "status=false",
      "--set",
      'cloud={"environment":"env_1"}',
      "--default",
      "gather.every",
      "--default",
      "conversation",
    ]);
    expect(calls.at(-1)?.key).toBe("PATCH /api/v1/agents/me/settings");
    expect(calls.at(-1)?.body).toEqual({
      settings: {
        driver: "claude",
        wake: ["console", "discord"],
        // A word under a key is put into the whole of it, beside what stood there.
        gather: { outsiders: { day: 40, hour: 5 } },
        secrets: {
          env: { GH_TOKEN: "github.token" },
          files: { "keys/deploy.json": "deploy.key" },
        },
        status: false,
        cloud: { environment: "env_1" },
        conversation: null,
      },
      revision: 3,
    });
    expect(changed.out()).toContain(
      "Changed. The account's runner takes them with its next heartbeat",
    );
    expect(changed.out()).toContain("only where that product answers on its machine");
    // The same again is said so, by the count the console answers.
    const same = await cli("agent settings --set driver=codex");
    expect(same.out()).toContain("Nothing changed: they were so already.");
    // The last word under a key taken away empties the key, and the key itself is put back whole.
    await cli("agent settings --default secrets.env.GH_TOKEN");
    expect(calls.at(-1)?.body).toEqual({ settings: { secrets: {} }, revision: 3 });
    await cli("agent settings --default secrets");
    expect(calls.at(-1)?.body).toEqual({ settings: { secrets: null }, revision: 3 });
  });

  // Dana is named, and seen by no other rule: nothing here answers a list of the members.
  const DANA = person({ id: "0199c4d8-0000-7000-8000-000000000077", login: "dana" });
  const naming = (ids: readonly string[], over: object = {}) => ({
    ...KEPT,
    settings: { costs: ids },
    costMembers: [BOB, DANA].filter(({ id }) => ids.includes(id)).map((one) => costMember(one)),
    ...over,
  });

  it("says who can answer what costs money by what members are called, whoever reads it, and sends their ids (ADR-0374)", async () => {
    const named = naming([BOB.id, DANA.id]);
    const { calls, cli, refuses } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/settings": { body: named },
      "PATCH /api/v1/agents/mira/settings": { body: { ...named, revision: 4 } },
      "GET /api/v1/people": peopleOf(PERSON, BOB),
      "GET /api/v1/people?login=carol": peopleOf(CAROL),
      "GET /api/v1/people?login=nobody": peopleOf(),
      "GET /api/v1/people?login=%40nobody": peopleOf(),
    });
    const sent = () => calls.at(-1)?.body;
    const read = await cli("agent settings mira");
    expect(read.out()).toContain("costs: bob, dana, beside its supervisors\n");
    // One put on it, one taken off, and both in one: each beside whoever else is on it.
    await cli("agent settings mira --set costs=+carol");
    expect(sent()).toEqual({ settings: { costs: [BOB.id, DANA.id, CAROL.id] }, revision: 3 });
    await cli("agent settings mira --set costs=-dana");
    expect(sent()).toEqual({ settings: { costs: [BOB.id] }, revision: 3 });
    await cli(["agent", "settings", "mira", "--set", "costs=+carol, -bob"]);
    expect(sent()).toEqual({ settings: { costs: [DANA.id, CAROL.id] }, revision: 3 });
    // Said whole it is that and no more.
    await cli("agent settings mira --set costs=bob,bob");
    expect(sent()).toEqual({ settings: { costs: [BOB.id] }, revision: 3 });
    await cli("agent settings mira --set costs=itself");
    expect(sent()).toEqual({ settings: { costs: "itself" }, revision: 3 });
    await cli("agent settings mira --default costs");
    expect(sent()).toEqual({ settings: { costs: null }, revision: 3 });
    // Each is refused as it was typed.
    await refuses("agent settings mira --set costs=+nobody", "Nobody of the workspace is called");
    await refuses("agent settings mira --set costs=bob,,", "costs does not take bob,,");
    await refuses(
      "agent settings mira --set costs=bob,+dana",
      "costs does not take bob,+dana: is said whole, as a,b, or one by one, as +a,-b.",
    );
    // One who left, or reports to it by now, stands with why their answer counts for nothing.
    const out = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/settings": {
        body: naming([DANA.id], { costMembers: [costMember(DANA, false)] }),
      },
    });
    expect((await out.cli("agent settings mira")).out()).toContain(
      "costs: dana (answers nothing now: left, or reports to it), beside its supervisors\n",
    );
  });

  it("reads a bare name as a login first, whoever is listed under that handle (ADR-0418)", async () => {
    // The account @kim is named, and another member signs in as kim.
    const account = person({ id: idOf(41), login: "acme-kim", kind: "agent", handle: "kim" });
    const kim = person({ id: idOf(42), login: "kim" });
    const listed = { body: { ...naming([]), settings: { costs: [account.id, kim.id] } } };
    const console_ = (members: readonly RestPerson[], found: ReturnType<typeof peopleOf>) =>
      fakeConsole({
        ...accounts("mira"),
        "GET /api/v1/agents/mira/settings": {
          body: {
            ...naming([]),
            settings: { costs: members.map(({ id }) => id) },
            costMembers: members.map((one) => costMember(one)),
          },
        },
        "PATCH /api/v1/agents/mira/settings": listed,
        "GET /api/v1/people?login=kim": found,
      });
    const costsSaid = async (said: string, members = [account], found = peopleOf(kim)) => {
      const { calls, cli } = console_(members, found);
      await cli(`agent settings mira --set costs=${said}`);
      return (calls.at(-1)?.body as { settings: { costs: unknown } } | undefined)?.settings.costs;
    };
    expect(await costsSaid("+kim")).toEqual([account.id, kim.id]);
    expect(await costsSaid("kim")).toEqual([kim.id]);
    expect(await costsSaid("-kim")).toEqual([account.id]);
    expect(await costsSaid("-kim", [account, kim])).toEqual([account.id]);
    expect(await costsSaid("-KIM", [account, kim])).toEqual([account.id]);
    // The @ says the account, and so does the bare name where nobody signs in as that.
    expect(await costsSaid("-@kim", [account, kim])).toEqual([kim.id]);
    expect(await costsSaid("-kim", [account], peopleOf())).toBeNull();
  });

  it("lays one put on a list, or taken off, on what somebody else made of it meanwhile, and nothing else", async () => {
    const changed = refusalOf(409, "agent.settings_changed", "They were changed since.");
    const routes = () => ({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/settings": [
        { body: naming([BOB.id]) },
        { body: naming([BOB.id, DANA.id], { revision: 4 }) },
      ],
      "PATCH /api/v1/agents/mira/settings": [
        changed,
        { body: naming([BOB.id, DANA.id], { revision: 5 }) },
      ],
      "GET /api/v1/people?login=carol": peopleOf(CAROL),
    });
    const { calls, cli } = fakeConsole(routes());
    const added = await cli("agent settings mira --set costs=+carol");
    expect(added.out()).toContain("Changed.");
    expect(calls.filter(({ key }) => key.startsWith("PATCH")).map(({ body }) => body)).toEqual([
      { settings: { costs: [BOB.id, CAROL.id] }, revision: 3 },
      { settings: { costs: [BOB.id, DANA.id, CAROL.id] }, revision: 4 },
    ]);
    // Said whole it was meant for what was read: that is not laid over another's change.
    for (const said of ["--set costs=carol", "--set costs=+carol --set runs=hosted"]) {
      const whole = fakeConsole(routes());
      const refused = await whole.cli(`agent settings mira ${said}`, { exit: EXIT.failed });
      expect(refused.err()).toContain("agent.settings_changed");
      expect(whole.calls.filter(({ key }) => key.startsWith("PATCH"))).toHaveLength(1);
    }
    // And a list that never stands still is left after the third try.
    const busy = fakeConsole({ ...routes(), "PATCH /api/v1/agents/mira/settings": changed });
    await busy.cli("agent settings mira --set costs=+carol", { exit: EXIT.failed });
    expect(busy.calls.filter(({ key }) => key.startsWith("PATCH"))).toHaveLength(3);
  });

  it("answers the account that changes what is its supervisors' with its own page, the change filled in (ADR-0418)", async () => {
    const supervised = refusalOf(403, "agent.setting_supervised", "A supervisor's to say.");
    const asked = (me: object = { ...ME, person: agentAccount() }) =>
      fakeConsole({
        "GET /api/v1/agents/me/settings": { body: naming([BOB.id]) },
        "PATCH /api/v1/agents/me/settings": supervised,
        "GET /api/v1/people?login=carol": peopleOf(CAROL),
        "GET /api/v1/me": { body: me },
      });
    const { calls, cli } = asked();
    const added = await cli("agent settings --set costs=+carol", { exit: EXIT.failed });
    expect(added.out()).toBe("");
    expect(added.err()).toBe(
      `Nothing was changed. A supervisor's to say: costs. Send one of yours this address, whoever asked you: it opens your settings with the change filled in, and saving it there makes it.\nhttps://console.test/agents/mira/settings?set=costs=%2B${CAROL.id}\n`,
    );
    // Who it is it asks only here, and it sends the console nothing more.
    expect(calls.map(({ key }) => key).slice(-2)).toEqual([
      "PATCH /api/v1/agents/me/settings",
      "GET /api/v1/me",
    ]);
    // The same for every setting that is theirs; what is its own stays out of the address.
    const mixed = await asked().cli(
      "agent settings --default costs --set gather.outsiders.hour=30 --set runs=hosted --set driver=codex --set conversation=daily",
      { exit: EXIT.failed },
    );
    expect(mixed.err()).toContain("A supervisor's to say: costs, gather, runs.");
    expect(mixed.err()).toContain(
      "What is yours of it, driver, conversation, say again by itself.\nhttps://console.test/agents/mira/settings?default=costs&set=gather.outsiders.hour=30&set=runs=hosted\n",
    );
    // What holds already needs nobody, a default said in so many words among it.
    for (const said of ["--set costs=+bob", "--set gather.every=60 --set runs=machine"]) {
      const so = await asked().cli(`agent settings ${said}`);
      expect(so.out()).toContain("Nothing changed: they were so already.");
      expect(so.out()).not.toContain("https://");
    }
    const partly = await asked().cli(
      "agent settings --set costs=+bob --set runs=hosted --set driver=codex",
      { exit: EXIT.failed },
    );
    expect(partly.err()).toContain("A supervisor's to say: runs. Send");
    expect(partly.err()).toContain("/settings?set=runs=hosted\n");
    const own = await asked().cli("agent settings --set costs=+bob --set driver=codex", {
      exit: EXIT.failed,
    });
    expect(own.err()).toBe(
      "Nothing was changed. A supervisor's to say, and so already: costs. What is yours of it, driver, say again by itself.\n",
    );
    // What the settings do not take is said before anybody is sent anywhere.
    const wrong = asked();
    await wrong.refuses("agent settings --set gather.every=5", "is 15 minutes at the least");
    expect(wrong.calls.map(({ key }) => key)).toEqual(["GET /api/v1/agents/me/settings"]);
    // Of a word of a later release under one nothing is known to be so: the refusal stands.
    for (const said of ["--set runs=machine", "--default runs"]) {
      const later = await fakeConsole({
        "GET /api/v1/agents/me/settings": {
          body: { ...KEPT, settings: { ...KEPT.settings, runs: "elsewhere" } },
        },
        "PATCH /api/v1/agents/me/settings": supervised,
      }).cli(`agent settings ${said}`, { exit: EXIT.failed });
      expect(later.err()).toContain("agent.setting_supervised");
      expect(later.out()).toBe("");
    }
    // Whoever has no page of settings is told the refusal as it stands.
    const other = await asked({ ...ME, person: PERSON }).cli("agent settings --set runs=hosted", {
      exit: EXIT.failed,
    });
    expect(other.err()).toContain("agent.setting_supervised");
  });

  it("names what a later version wrote, and never writes over it for one word beside it", async () => {
    // What the console itself does not read it names, and the command adds what it does not.
    const held = {
      ...KEPT,
      settings: { ...KEPT.settings, gather: { every: 30, quiet: true }, status: { tone: "calm" } },
      notRead: ["later"],
    };
    const { calls, cli } = fakeConsole({
      "GET /api/v1/agents/me/settings": { body: held },
      "PATCH /api/v1/agents/me/settings": { body: { ...KEPT, revision: 4 } },
    });
    const read = await cli("agent settings");
    expect(read.out()).toContain(
      "written by a later version, not read here and kept as it stands: later, gather.quiet, status.tone\n",
    );
    expect(read.out()).not.toContain("calm");
    // The key would be sent whole, without the word this command never read.
    const refused = await cli("agent settings --set gather.every=60", { exit: EXIT.failed });
    expect(refused.err()).toContain(
      "gather.quiet in the settings is written by a later version and not read here, and a change of gather.every alone would write over it.",
    );
    expect(calls.map((call) => call.key)).not.toContain("PATCH /api/v1/agents/me/settings");
    // Another key is changed all the same, and so is the key said whole or put back.
    await cli("agent settings --set secrets.env.OTHER=other.token");
    await cli(["agent", "settings", "--set", 'gather={"every":60}']);
    expect(calls.at(-1)?.body).toEqual({ settings: { gather: { every: 60 } }, revision: 3 });
    await cli("agent settings --default gather --set gather.every=60");
    expect(calls.at(-1)?.body).toEqual({ settings: { gather: { every: 60 } }, revision: 3 });
  });

  it("says what is no setting or no value of one before anything is sent", async () => {
    const { calls, refuses } = fakeConsole({
      "GET /api/v1/agents/me/settings": { body: KEPT },
    });
    await refuses("agent settings --set driver", "Not a setting: driver.");
    await refuses("agent settings --set =codex", "Not a setting: =codex.");
    await refuses("agent settings --set model=opus", "No setting is called model.");
    await refuses("agent settings --default gather..every", "No setting is called gather..every.");
    await refuses("agent settings mira juno", "Say whose, and what to change");
    expect(calls).toEqual([]);
    // What the schema does not take is said with the key, once the settings were read.
    await refuses(
      "agent settings --set gather.every=5",
      "gather.every does not take 5: is 15 minutes at the least.",
    );
    await refuses("agent settings --set conversation=hourly", "conversation does not take hourly");
    await refuses("agent settings --set runs=cloud", "runs does not take cloud");
    await refuses(
      ["agent", "settings", "--set", "secrets.env.node options=x"],
      "secrets.env.node options does not take x",
    );
    expect(calls.map((call) => call.key)).toEqual(
      new Array(4).fill("GET /api/v1/agents/me/settings"),
    );
  });
});
