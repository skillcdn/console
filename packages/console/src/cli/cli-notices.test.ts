import { describe, expect, it } from "vitest";
import { EXIT } from "./cli.js";
import { BOB, DECISION, PERSON, PROJECT, TASK, WHEN, WHEN_SAID } from "./testing/board.js";
import { fakeConsole, IN, pageOf, refusalOf, UNBOUND } from "./testing/cli.js";

// What the board told a member, and which of it reaches them.

describe("what the board told a member, on the command line (ADR-0157)", () => {
  const WEB = {
    key: "web",
    name: "The web app",
    color: null,
    symbol: null,
    glyph: null,
    icon: null,
  };
  const happened = (over: Record<string, unknown>) => ({
    id: 41,
    kind: "task.commented",
    actor: BOB,
    agent: "Codex on the laptop",
    projectId: PROJECT.id,
    taskId: TASK.id,
    decisionId: null,
    runId: null,
    documentId: null,
    via: null,
    goalId: null,
    plugin: null,
    data: { number: 7, title: TASK.title, excerpt: "Which screen did you mean?" },
    createdAt: WHEN,
    ...over,
  });
  const COMMENTED = {
    id: "0199c4d8-0000-7000-8000-000000000091",
    kind: "commented",
    followed: false,
    readAt: null,
    createdAt: WHEN,
    event: happened({}),
    project: WEB,
  };
  const MOVED = {
    id: "0199c4d8-0000-7000-8000-000000000092",
    kind: "moved",
    followed: true,
    readAt: "2026-10-09T11:00:00.000Z",
    createdAt: WHEN,
    event: happened({
      id: 40,
      kind: "task.moved",
      actor: PERSON,
      agent: null,
      data: { number: 7, title: TASK.title, from: "ready", to: "in_progress" },
    }),
    project: WEB,
  };
  // What the console says of an agent account is of no project, and nobody did it.
  const UNHEARD = {
    id: "0199c4d8-0000-7000-8000-000000000093",
    kind: "agent",
    followed: false,
    readAt: null,
    createdAt: WHEN,
    event: happened({
      id: 39,
      kind: "agent.state_changed",
      actor: null,
      agent: null,
      projectId: null,
      taskId: null,
      data: { login: "acme-mira", handle: "mira", state: "unheard" },
    }),
    project: null,
  };
  // A decision that waits for the member: its event names no number, so the line says its id.
  const ASKED = {
    id: "0199c4d8-0000-7000-8000-000000000094",
    kind: "decision",
    followed: false,
    readAt: null,
    createdAt: WHEN,
    event: happened({
      id: 38,
      kind: "decision.raised",
      taskId: null,
      decisionId: DECISION.id,
      data: { question: DECISION.question },
    }),
    project: WEB,
  };
  const SETTINGS = {
    kinds: {
      assigned: false,
      ready: true,
      moved: false,
      changed: false,
      commented: false,
      archived: false,
      decision: false,
      answered: false,
      agent: true,
    },
    defaults: {
      assigned: false,
      ready: false,
      moved: false,
      changed: false,
      commented: false,
      archived: false,
      decision: false,
      answered: false,
      agent: true,
    },
    projectsOff: [{ key: "ops", name: "Operations" }],
    ownAgents: false,
  };
  const ALL = "GET /api/v1/notifications?limit=50&offset=0";
  const READ = "POST /api/v1/notifications/read";
  const SETTINGS_AT = "/api/v1/notifications/settings";
  /** What is broken for the member (ADR-0404), which the first page of the listing says over it. */
  const NOTHING_STANDS = { "GET /api/v1/notices": { body: { items: [], more: 0 } } };

  it("lists what one was told, newest first, each with why and what happened as the feed says it", async () => {
    const { calls, cli } = fakeConsole({
      ...NOTHING_STANDS,
      [ALL]: { body: { items: [COMMENTED, MOVED, UNHEARD, ASKED], more: false, unread: 3 } },
      "GET /api/v1/notifications?unread=true&limit=2&offset=4": {
        body: { items: [COMMENTED], more: true, unread: 7 },
      },
      "GET /api/v1/notifications?unread=true&limit=50&offset=0": {
        body: { items: [], more: false, unread: 0 },
      },
      "GET /api/v1/notifications?limit=50&offset=50": {
        body: { items: [MOVED], more: false, unread: 0 },
      },
      "GET /api/v1/notifications?limit=50&offset=100": {
        body: { items: [], more: false, unread: 0 },
      },
    });
    const listed = await cli("notifications");
    expect(listed.out()).toBe(
      [
        // Who did it, as which agent, and the feed's own sentence.
        `${COMMENTED.id}  unread  ${WHEN_SAID}  commented  web  bob as Codex on the laptop commented on #7 Fix the parser: Which screen did you mean?`,
        // Told because the task is followed, whatever the kinds say; and read already.
        `${MOVED.id}  read  ${WHEN_SAID}  moved (followed)  web  alice moved #7 Fix the parser from Ready to In progress`,
        // Of no project, and the console's own word.
        `${UNHEARD.id}  unread  ${WHEN_SAID}  agent  the console has not heard from @mira`,
        // A decision by its id, which the commands that read and answer it take.
        `${ASKED.id}  unread  ${WHEN_SAID}  decision  web  bob as Codex on the laptop asked: Keep the old behaviour?  (decision ${DECISION.id})`,
        "3 unread. Mark read: console notifications --read <id> [<id>...], or --read-all.",
        "",
      ].join("\n"),
    );
    // The member's own, across the projects: nothing of a project is asked for.
    expect(calls.map((call) => call.key)).toEqual([ALL, "GET /api/v1/notices"]);
    // Those not read yet, a page of them, and how the next is asked for.
    const paged = await cli("notifications --unread --limit 2 --offset 4");
    expect(paged.out()).toMatch(
      /\n7 unread\. Mark read: console notifications --read <id> \[<id>\.\.\.\], or --read-all\.\n\.\.\. more: --offset 6\n$/,
    );
    // Nothing to list is one plain line, and none unread is said so.
    const none = await cli("notifications --unread");
    expect(none.out()).toBe("No unread notifications.\n");
    const all = await fakeConsole({
      ...NOTHING_STANDS,
      [ALL]: { body: { items: [], more: false, unread: 0 } },
    }).cli("notifications");
    expect(all.out()).toBe("No notifications.\n");
    const read = await cli("notifications --offset 50");
    expect(read.out()).toMatch(/\nNone unread\.\n$/);
    const past = await cli("notifications --offset 100");
    expect(past.out()).toBe("No notifications that far back.\n");
    // --json is the console's own answer.
    const asJson = await cli("notifications --json");
    expect(JSON.parse(asJson.out())).toEqual({
      items: [COMMENTED, MOVED, UNHEARD, ASKED],
      more: false,
      total: 4,
      unread: 3,
    });
  });

  it("says what stands and is not mended over the first page of it, and nothing where the console has no such list (ADR-0404)", async () => {
    const standing = (item: string, more = {}) => ({
      key: "account",
      item,
      state: "stands",
      what: "unheard",
      tone: "warning",
      place: "machine",
      since: WHEN,
      occasion: "unheard",
      account: item,
      closes: true,
      ...more,
    });
    const listed = { body: { items: [COMMENTED], more: true, unread: 1 } };
    const answers = {
      [ALL]: listed,
      "GET /api/v1/notifications?limit=50&offset=50": listed,
      "GET /api/v1/notices": {
        body: {
          items: [
            standing("mira"),
            standing("otis", { key: "sign_in", what: "ended", since: undefined }),
            // Of a console newer than the command, which has no words for it.
            standing("nobody", { key: "weather" }),
          ],
          more: 0,
        },
      },
    };
    const { cli } = fakeConsole(answers);
    const first = (await cli("notifications")).out().split("\n");
    expect(first.slice(0, 4)).toEqual([
      "To look at, until it is mended:",
      `- @mira is not heard from. See whether its machine is on and its runner runs there. Since ${WHEN_SAID}.`,
      "- @otis: its product is not signed in. Sign it in again on its machine.",
      "",
    ]);
    expect(first[4]).toContain(COMMENTED.id);
    expect((await cli("notifications --offset 50")).out()).not.toContain("To look at");
    // More than a few are said by their number.
    const many = fakeConsole({
      ...answers,
      "GET /api/v1/notices": {
        body: { items: Array.from({ length: 7 }, (_, n) => standing(`one-${n}`)), more: 30 },
      },
    });
    expect((await many.cli("notifications")).out()).toMatch(/@one-4 .*\nand 32 more\n\n/);
  });

  it("keeps a notification a line, whatever someone wrote in what it carries", async () => {
    const broken = {
      ...COMMENTED,
      event: happened({ data: { number: 7, title: TASK.title, excerpt: "One.\n\nTwo.\tThree." } }),
    };
    // A console of before 0.9 answers no notices, and its listing is as it was.
    const h = await fakeConsole(
      { [ALL]: { body: { items: [broken], more: false, unread: 1 } } },
      { unlisted: true },
    ).cli("notifications");
    expect(h.out().split("\n")).toHaveLength(3);
    expect(h.out()).toContain("commented on #7 Fix the parser: One. Two. Three.\n");
  });

  it("marks the notifications named read, or every one, and says how many are still unread", async () => {
    const { calls, cli } = fakeConsole({
      [READ]: [
        { body: { read: 2, unread: 3, at: "2026-11-24T03:00:00.000Z" } },
        { body: { read: 3, unread: 0, at: "2026-11-24T03:00:05.000Z" } },
      ],
    });
    const some = await cli(`notifications --read ${COMMENTED.id} ${UNHEARD.id} ${COMMENTED.id}`);
    // Each id once, as given.
    expect(calls.at(-1)?.key).toBe(READ);
    expect(calls.at(-1)?.body).toEqual({ ids: [COMMENTED.id, UNHEARD.id] });
    expect(some.out()).toBe("Marked 2 read; 3 still unread.\n");
    const all = await cli("notifications --read-all");
    expect(calls.at(-1)?.body).toEqual({ all: true });
    expect(all.out()).toBe("Marked 3 read; 0 still unread.\n");
  });

  it("refuses a reading without an id, a listing's flags beside a reading, and a word it does not take", async () => {
    const { calls, cli } = fakeConsole({});
    for (const [args, says] of [
      [["notifications", "--read"], "Say which, by the ids the listing prints"],
      [["notifications", "--read", COMMENTED.id, "--read-all"], "Say one: --read <id>"],
      [["notifications", "--read-all", COMMENTED.id], "Say one: --read <id>"],
      [["notifications", "--read", COMMENTED.id, "--unread"], "are a listing's"],
      [["notifications", "--read-all", "--limit", "5"], "are a listing's"],
      [["notifications", "--read-all", "--offset", "5"], "are a listing's"],
      [["notifications", COMMENTED.id], "an id goes with --read"],
      [["notifications", "--limit", "0"], "--limit takes an integer between 1 and 200"],
      [["notifications", "--limit", "201"], "--limit takes an integer between 1 and 200"],
      [["notifications", "--offset", "-1"], "offset"],
      [["notifications", "--since", "today"], "--since"],
    ] as const) {
      const h = await cli([...args], { exit: EXIT.usage });
      expect(h.err(), args.join(" ")).toContain(says);
      expect(h.out()).toBe("");
    }
    // Nothing was asked of the console.
    expect(calls).toHaveLength(0);
  });

  it("says what one is told of: each kind, the projects turned off and one's own agents, and names no plugin", async () => {
    const { calls, cli } = fakeConsole({
      [`GET ${SETTINGS_AT}`]: {
        // A kind a newer console has is read, and said by its name alone.
        body: {
          ...SETTINGS,
          kinds: { ...SETTINGS.kinds, praised: true },
          defaults: { ...SETTINGS.defaults, praised: true },
        },
      },
    });
    const h = await cli("notify");
    expect(h.out()).toBe(
      [
        "assigned  off  a task was given to you, as its owner or to work on",
        // Chosen otherwise than a member who chose nothing has it.
        "ready  on  a task you work on is ready to begin  (default: off)",
        "moved  off  a task you own went from one state to another",
        "changed  off  the title, the body or the days of a task of yours changed",
        "commented  off  someone wrote on a task of yours",
        "archived  off  a task of yours was put away",
        "decision  off  a decision waits for you",
        "answered  off  a decision you raised was answered",
        "agent  on  an agent account that reports to you, or a sign-in or a connection of it, broke, is about to end or is mended, or it raised a decision for you; and a token of yours ends",
        "praised  on",
        "projects off: ops (Operations)",
        "own agents: off  (what an agent of your own did as you is not told to you)",
        "",
      ].join("\n"),
    );
    expect(calls.map((call) => call.key)).toEqual([`GET ${SETTINGS_AT}`]);
  });

  it("takes no plugin's setting: what a plugin sends on is the plugin's own", async () => {
    const { calls, refuses } = fakeConsole({});
    // A flag that named a plugin is none of the command's, and nothing is asked of the console.
    await refuses("notify --via messenger --off ready", "Not an option of this command: --via");
    expect(calls).toHaveLength(0);
  });

  it("turns kinds on and off, and one's own agents, in one change, and prints the settings as they are now", async () => {
    const now = {
      ...SETTINGS,
      kinds: { ...SETTINGS.kinds, commented: true, decision: true, ready: false },
      projectsOff: [],
      ownAgents: true,
    };
    const { calls, cli } = fakeConsole({ [`PUT ${SETTINGS_AT}`]: { body: now } });
    const h = await cli("notify --on commented --on decision --off ready --own-agents on");
    // Only what the flags say, the other kinds staying as they are; nothing is read first.
    expect(calls.map((call) => call.key)).toEqual([`PUT ${SETTINGS_AT}`]);
    expect(calls[0]?.body).toEqual({
      kinds: { commented: true, decision: true, ready: false },
      ownAgents: true,
    });
    expect(h.out()).toContain("commented  on  someone wrote on a task of yours  (default: off)\n");
    expect(h.out()).toContain("ready  off  a task you work on is ready to begin\n");
    expect(h.out()).toContain("projects off: none\n");
    expect(h.out()).toContain(
      "own agents: on  (what an agent of your own did as you is told to you too)\n",
    );
  });

  it("turns a project off or on again by sending the whole list, read as it stands", async () => {
    const now = { ...SETTINGS, projectsOff: [{ key: "web", name: "The web app" }] };
    const { calls, cli } = fakeConsole({
      [`GET ${SETTINGS_AT}`]: { body: SETTINGS },
      [`PUT ${SETTINGS_AT}`]: [
        { body: now },
        refusalOf(404, "project.not_found", "The project was not found."),
      ],
    });
    const h = await cli("notify --project-off web --project-on ops --off agent");
    expect(calls.map((call) => call.key)).toEqual([`GET ${SETTINGS_AT}`, `PUT ${SETTINGS_AT}`]);
    // Those that were, less the one turned on again, and the one turned off now.
    expect(calls[1]?.body).toEqual({ kinds: { agent: false }, projectsOff: ["web"] });
    expect(h.out()).toContain("projects off: web (The web app)\n");
    // One that is off already is sent once; a key the console does not know is its to refuse.
    const again = await cli("notify --project-off ops --project-off nowhere", {
      exit: EXIT.failed,
    });
    expect(calls.at(-1)?.body).toEqual({ projectsOff: ["ops", "nowhere"] });
    expect(again.err()).toContain("project.not_found: The project was not found.");
  });

  it("puts everything back with --reset, alone", async () => {
    const { calls, cli } = fakeConsole({
      [`PUT ${SETTINGS_AT}`]: { body: { ...SETTINGS, kinds: SETTINGS.defaults, projectsOff: [] } },
    });
    const h = await cli("notify --reset");
    expect(calls.map((call) => call.key)).toEqual([`PUT ${SETTINGS_AT}`]);
    expect(calls[0]?.body).toEqual({ reset: true });
    expect(h.out()).toContain("ready  off  a task you work on is ready to begin\n");
    expect(h.out()).not.toContain("(default:");
  });

  it("refuses a kind that is none, before any request, and what says two things at once", async () => {
    const { calls, cli } = fakeConsole({});
    const KINDS =
      "One of assigned, ready, review, moved, changed, mentioned, commented, archived, decision, answered, agent";
    for (const [args, says] of [
      [["notify", "--on", "mentions"], `Not a kind of notification: mentions. ${KINDS}`],
      [
        ["notify", "--off", "ready", "--off", "Ready"],
        `Not a kind of notification: Ready. ${KINDS}`,
      ],
      [["notify", "--on", "ready", "--off", "ready"], "ready is said both on and off"],
      [["notify", "--project-off", "web", "--project-on", "web"], "web is said both on and off"],
      [["notify", "--own-agents", "yes"], "Not what --own-agents takes: yes. One of on, off"],
      [["notify", "--reset", "--on", "ready"], "--reset stands alone"],
      [["notify", "--reset", "--project-off", "web"], "--reset stands alone"],
      [["notify", "--reset", "--own-agents", "off"], "--reset stands alone"],
      [["notify", "ready"], "ready"],
      [["notify", "--on"], "--on"],
    ] as const) {
      const h = await cli([...args], { exit: EXIT.usage });
      expect(h.err(), args.join(" ")).toContain(says);
    }
    expect(calls).toHaveLength(0);
  });

  it("turns a task's notifications on with follow and off with mute, saying what holds now", async () => {
    const FOLLOW = `PUT ${IN}/tasks/${TASK.id}/follow`;
    const { calls, cli } = fakeConsole({
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET /api/v1/projects/ops/tasks/${TASK.id}`]: { body: TASK },
      [FOLLOW]: [
        // Turned on where the settings would be silent of it, then off again, as they have it.
        { body: { on: true, usual: false, all: true } },
        { body: { on: false, usual: false, all: false } },
        // Turned off where the settings tell of it, then on again, as they have it.
        { body: { on: false, usual: true, all: false } },
        { body: { on: true, usual: true, all: false } },
      ],
      [`PUT /api/v1/projects/ops/tasks/${TASK.id}/follow`]: {
        body: { on: true, usual: false, all: true },
      },
    });
    const followed = await cli("task follow 7");
    // The task is read for what it is called, then the choice is kept by its id.
    expect(calls.map((call) => call.key)).toEqual([`GET ${IN}/tasks/7`, FOLLOW]);
    expect(calls.at(-1)?.body).toEqual({ on: true });
    expect(followed.out()).toBe(
      "Notifications of #7 Fix the parser are on: you are told of everything that happens on it. Turn them off: console task mute 7\n",
    );
    const back = await cli("task mute 7");
    expect(calls.at(-1)?.body).toEqual({ on: false });
    expect(back.out()).toBe(
      "Notifications of #7 Fix the parser are off, as your settings have it. Turn them on: console task follow 7\n",
    );
    const muted = await cli("task mute 7");
    expect(muted.out()).toBe(
      "Notifications of #7 Fix the parser are off: you are told of it only where a comment names you. Turn them on: console task follow 7\n",
    );
    const again = await cli("task follow 7");
    expect(again.out()).toBe(
      "Notifications of #7 Fix the parser are on, as your settings have it: you are told of it by the kinds you have on (console notify). Turn them off: console task mute 7\n",
    );
    // By its id, in the project the flag names; --json is the console's own answer.
    const elsewhere = await cli(`task follow ${TASK.id} --project ops --json`);
    expect(calls.at(-1)?.key).toBe(`PUT /api/v1/projects/ops/tasks/${TASK.id}/follow`);
    expect(JSON.parse(elsewhere.out())).toEqual({ on: true, usual: false, all: true });
  });

  it("asks which task to follow or to mute, and says a task that is not there as the console does", async () => {
    const { calls, cli, refuses } = fakeConsole({
      [`GET ${IN}/tasks/99`]: refusalOf(404, "task.not_found", "The task was not found."),
      "GET /api/v1/projects": refusalOf(503, "http.unavailable", "Not now."),
    });
    for (const word of ["follow", "mute"]) {
      for (const args of [
        ["task", word],
        ["task", word, "7", "8"],
      ]) {
        const h = await cli(args, { exit: EXIT.usage });
        expect(h.err()).toBe(`Say which task: console task ${word} <number|id>\n`);
      }
      // The word with no task before it is no command, and the answer names the form.
      const bare = await cli(`"${word}" 7`, { exit: EXIT.usage });
      expect(bare.err()).toBe(`Not a command: ${word}. It is a form: task ${word}.\n`);
      // Turning one back is the other word: there is no flag for it.
      await refuses(`task "${word}" 7 --off`, "Not an option of this command: --off");
    }
    expect(calls).toHaveLength(0);
    await refuses("task mute 99", "task.not_found: The task was not found.", { exit: EXIT.failed });
  });

  it("says in its own words and code what kept it from asking which projects there are (ADR-0112)", async () => {
    // A project named at the next try would be refused as this one is: that none was named is
    // not what is in the way.
    for (const [answer, said, exit] of [
      [refusalOf(503, "http.unavailable", "Not now."), "http.unavailable: Not now.", EXIT.failed],
      [
        refusalOf(426, "client.outdated", "This command is too old."),
        "client.outdated: This command is too old.",
        EXIT.incompatible,
      ],
    ] as const) {
      const { refuses } = fakeConsole({ "GET /api/v1/projects": answer });
      for (const args of ["task follow 7", "goal new Beta"]) {
        await refuses(args, said, { exit, env: UNBOUND });
      }
    }
  });

  it("says on a task that its notifications were turned on or off by hand, and nothing where they are as the settings have them", async () => {
    const routes = {
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: pageOf(),
      [`GET ${IN}/runs?task=${TASK.id}`]: pageOf(),
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
    };
    const AT = `GET ${IN}/tasks/${TASK.id}/follow`;
    for (const [follow, line] of [
      [
        { on: true, usual: false, all: true },
        "notifications: on, turned on by you: you are told of everything that happens on it",
      ],
      // Turned on by hand before the settings came to say on too: everything still.
      [
        { on: true, usual: true, all: true },
        "notifications: on, turned on by you: you are told of everything that happens on it",
      ],
      [
        { on: false, usual: true, all: false },
        "notifications: off, turned off by you: you are told of it only where a comment names you",
      ],
      [{ on: true, usual: true, all: false }, undefined],
      [{ on: false, usual: false, all: false }, undefined],
    ] as const) {
      const h = await fakeConsole({ ...routes, [AT]: { body: follow } }).cli("task 7");
      if (line === undefined) {
        expect(h.out()).not.toContain("notifications");
      } else {
        expect(h.out()).toContain(`\n${line}\n`);
      }
    }
    // --json carries it beside the task.
    const asJson = await fakeConsole({
      ...routes,
      [AT]: { body: { on: false, usual: true, all: false } },
    }).cli("task 7 --json");
    expect(JSON.parse(asJson.out())).toMatchObject({
      task: { number: 7 },
      follow: { on: false, usual: true, all: false },
    });
    // Anything else the console refuses the read with ends the command, as its other reads do.
    await fakeConsole({
      ...routes,
      [AT]: refusalOf(403, "auth.forbidden", "Not yours to read."),
    }).refuses("task 7", "auth.forbidden: Not yours to read.", { exit: EXIT.failed });
  });
});
