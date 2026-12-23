import { describe, expect, it } from "vitest";
import { EXIT, runCli } from "./cli.js";
import { BOB, DECISION, PERSON, PROJECT, TASK, WHEN } from "./testing/board.js";
import { fakeConsole, harness, IN, ORIGIN, SIGNED_IN } from "./testing/cli.js";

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

  it("lists what one was told, newest first, each with why and what happened as the feed says it", async () => {
    const { fetch, calls } = fakeConsole({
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
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      [
        // Who did it, as which agent, and the feed's own sentence.
        `${COMMENTED.id}  unread  ${WHEN}  commented  web  bob as Codex on the laptop commented on #7 Fix the parser: Which screen did you mean?`,
        // Told because the task is followed, whatever the kinds say; and read already.
        `${MOVED.id}  read  ${WHEN}  moved (followed)  web  alice moved #7 Fix the parser from Ready to In progress`,
        // Of no project, and the console's own word.
        `${UNHEARD.id}  unread  ${WHEN}  agent  the console has not heard from @mira`,
        // A decision by its id, which the commands that read and answer it take.
        `${ASKED.id}  unread  ${WHEN}  decision  web  bob as Codex on the laptop asked: Keep the old behaviour?  (decision ${DECISION.id})`,
        "3 unread. Mark read: console notifications --read <id> [<id>...], or --read-all.",
        "",
      ].join("\n"),
    );
    // The member's own, across the projects: nothing of a project is asked for.
    expect(calls.map((call) => call.key)).toEqual([ALL]);
    // Those not read yet, a page of them, and how the next is asked for.
    const paged = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["notifications", "--unread", "--limit", "2", "--offset", "4"], paged.io),
    ).toBe(EXIT.ok);
    expect(paged.out()).toMatch(
      /\n7 unread\. Mark read: console notifications --read <id> \[<id>\.\.\.\], or --read-all\.\n\.\.\. more: --offset 6\n$/,
    );
    // Nothing to list is one plain line, and none unread is said so.
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications", "--unread"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toBe("No unread notifications.\n");
    const all = harness({
      fetch: fakeConsole({ [ALL]: { body: { items: [], more: false, unread: 0 } } }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["notifications"], all.io)).toBe(EXIT.ok);
    expect(all.out()).toBe("No notifications.\n");
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications", "--offset", "50"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toMatch(/\nNone unread\.\n$/);
    const past = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications", "--offset", "100"], past.io)).toBe(EXIT.ok);
    expect(past.out()).toBe("No notifications that far back.\n");
    // --json is the console's own answer.
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toEqual({
      items: [COMMENTED, MOVED, UNHEARD, ASKED],
      more: false,
      total: 4,
      unread: 3,
    });
  });

  it("keeps a notification a line, whatever someone wrote in what it carries", async () => {
    const broken = {
      ...COMMENTED,
      event: happened({ data: { number: 7, title: TASK.title, excerpt: "One.\n\nTwo.\tThree." } }),
    };
    const h = harness({
      fetch: fakeConsole({ [ALL]: { body: { items: [broken], more: false, unread: 1 } } }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["notifications"], h.io)).toBe(EXIT.ok);
    expect(h.out().split("\n")).toHaveLength(3);
    expect(h.out()).toContain("commented on #7 Fix the parser: One. Two. Three.\n");
  });

  it("marks the notifications named read, or every one, and says how many are still unread", async () => {
    const { fetch, calls } = fakeConsole({
      [READ]: [
        { body: { read: 2, unread: 3, at: "2026-11-24T03:00:00.000Z" } },
        { body: { read: 3, unread: 0, at: "2026-11-24T03:00:05.000Z" } },
      ],
    });
    const some = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["notifications", "--read", COMMENTED.id, UNHEARD.id, COMMENTED.id], some.io),
    ).toBe(EXIT.ok);
    // Each id once, as given.
    expect(calls.at(-1)?.key).toBe(READ);
    expect(calls.at(-1)?.body).toEqual({ ids: [COMMENTED.id, UNHEARD.id] });
    expect(some.out()).toBe("Marked 2 read; 3 still unread.\n");
    const all = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notifications", "--read-all"], all.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ all: true });
    expect(all.out()).toBe("Marked 3 read; 0 still unread.\n");
  });

  it("refuses a reading without an id, a listing's flags beside a reading, and a word it does not take", async () => {
    const { fetch, calls } = fakeConsole({});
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
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([...args], h.io), args.join(" ")).toBe(EXIT.usage);
      expect(h.err(), args.join(" ")).toContain(says);
      expect(h.out()).toBe("");
    }
    // Nothing was asked of the console.
    expect(calls).toHaveLength(0);
  });

  it("says what one is told of: each kind, the projects turned off and one's own agents, and names no plugin", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${SETTINGS_AT}`]: {
        // A kind a newer console has is read, and said by its name alone.
        body: {
          ...SETTINGS,
          kinds: { ...SETTINGS.kinds, mentioned: true },
          defaults: { ...SETTINGS.defaults, mentioned: true },
        },
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notify"], h.io)).toBe(EXIT.ok);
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
        "agent  on  an agent account that reports to you stopped, was refused, failed or is not heard from, or runs again, or raised a decision for you",
        "mentioned  on",
        "projects off: ops (Operations)",
        "own agents: off  (what an agent of your own did as you is not told to you)",
        "",
      ].join("\n"),
    );
    expect(calls.map((call) => call.key)).toEqual([`GET ${SETTINGS_AT}`]);
  });

  it("takes no plugin's setting: what a plugin sends on is the plugin's own", async () => {
    const { fetch, calls } = fakeConsole({});
    const h = harness({ fetch, env: SIGNED_IN });
    // A flag that named a plugin is none of the command's, and nothing is asked of the console.
    expect(await runCli(["notify", "--via", "messenger", "--off", "ready"], h.io)).toBe(EXIT.usage);
    expect(calls).toHaveLength(0);
  });

  it("turns kinds on and off, and one's own agents, in one change, and prints the settings as they are now", async () => {
    const now = {
      ...SETTINGS,
      kinds: { ...SETTINGS.kinds, commented: true, decision: true, ready: false },
      projectsOff: [],
      ownAgents: true,
    };
    const { fetch, calls } = fakeConsole({ [`PUT ${SETTINGS_AT}`]: { body: now } });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["notify", "--on", "commented", "--on", "decision", "--off", "ready", "--own-agents", "on"],
        h.io,
      ),
    ).toBe(EXIT.ok);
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
    const { fetch, calls } = fakeConsole({
      [`GET ${SETTINGS_AT}`]: { body: SETTINGS },
      [`PUT ${SETTINGS_AT}`]: [
        { body: now },
        {
          status: 404,
          body: { error: { code: "project.not_found", message: "The project was not found." } },
        },
      ],
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["notify", "--project-off", "web", "--project-on", "ops", "--off", "agent"],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.map((call) => call.key)).toEqual([`GET ${SETTINGS_AT}`, `PUT ${SETTINGS_AT}`]);
    // Those that were, less the one turned on again, and the one turned off now.
    expect(calls[1]?.body).toEqual({ kinds: { agent: false }, projectsOff: ["web"] });
    expect(h.out()).toContain("projects off: web (The web app)\n");
    // One that is off already is sent once; a key the console does not know is its to refuse.
    const again = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["notify", "--project-off", "ops", "--project-off", "nowhere"], again.io),
    ).toBe(EXIT.failed);
    expect(calls.at(-1)?.body).toEqual({ projectsOff: ["ops", "nowhere"] });
    expect(again.err()).toContain("project.not_found: The project was not found.");
  });

  it("puts everything back with --reset, alone", async () => {
    const { fetch, calls } = fakeConsole({
      [`PUT ${SETTINGS_AT}`]: { body: { ...SETTINGS, kinds: SETTINGS.defaults, projectsOff: [] } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["notify", "--reset"], h.io)).toBe(EXIT.ok);
    expect(calls.map((call) => call.key)).toEqual([`PUT ${SETTINGS_AT}`]);
    expect(calls[0]?.body).toEqual({ reset: true });
    expect(h.out()).toContain("ready  off  a task you work on is ready to begin\n");
    expect(h.out()).not.toContain("(default:");
  });

  it("refuses a kind that is none, before any request, and what says two things at once", async () => {
    const { fetch, calls } = fakeConsole({});
    const KINDS =
      "One of assigned, ready, review, moved, changed, commented, archived, decision, answered, agent";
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
      const h = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([...args], h.io), args.join(" ")).toBe(EXIT.usage);
      expect(h.err(), args.join(" ")).toContain(says);
    }
    expect(calls).toHaveLength(0);
  });

  it("turns a task's notifications on with follow and off with mute, saying what holds now", async () => {
    const FOLLOW = `PUT ${IN}/tasks/${TASK.id}/follow`;
    const { fetch, calls } = fakeConsole({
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
    const followed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "follow", "7"], followed.io)).toBe(EXIT.ok);
    // The task is read for what it is called, then the choice is kept by its id.
    expect(calls.map((call) => call.key)).toEqual([`GET ${IN}/tasks/7`, FOLLOW]);
    expect(calls.at(-1)?.body).toEqual({ on: true });
    expect(followed.out()).toBe(
      "Notifications of #7 Fix the parser are on: you are told of everything that happens on it. Turn them off: console task mute 7\n",
    );
    const back = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "mute", "7"], back.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ on: false });
    expect(back.out()).toBe(
      "Notifications of #7 Fix the parser are off, as your settings have it. Turn them on: console task follow 7\n",
    );
    const muted = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "mute", "7"], muted.io)).toBe(EXIT.ok);
    expect(muted.out()).toBe(
      "Notifications of #7 Fix the parser are off: you are told of nothing of it. Turn them on: console task follow 7\n",
    );
    const again = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "follow", "7"], again.io)).toBe(EXIT.ok);
    expect(again.out()).toBe(
      "Notifications of #7 Fix the parser are on, as your settings have it: you are told of it by the kinds you have on (console notify). Turn them off: console task mute 7\n",
    );
    // By its id, in the project the flag names; --json is the console's own answer.
    const elsewhere = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["task", "follow", TASK.id, "--project", "ops", "--json"], elsewhere.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`PUT /api/v1/projects/ops/tasks/${TASK.id}/follow`);
    expect(JSON.parse(elsewhere.out())).toEqual({ on: true, usual: false, all: true });
  });

  it("asks which task to follow or to mute, and says a task that is not there as the console does", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${IN}/tasks/99`]: {
        status: 404,
        body: { error: { code: "task.not_found", message: "The task was not found." } },
      },
    });
    for (const word of ["follow", "mute"]) {
      for (const args of [
        ["task", word],
        ["task", word, "7", "8"],
      ]) {
        const h = harness({ fetch, env: SIGNED_IN });
        expect(await runCli(args, h.io), args.join(" ")).toBe(EXIT.usage);
        expect(h.err()).toBe(
          `Say which task: console task ${word} <number|id>\nIts forms and flags: console help task ${word}\n`,
        );
      }
      // The word with no task before it is no command, and the answer names the form.
      const bare = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([word, "7"], bare.io)).toBe(EXIT.usage);
      expect(bare.err()).toBe(
        `Not a command: ${word}. It is a form: task ${word}. console help lists the commands.\n`,
      );
      // Turning one back is the other word: there is no flag for it.
      const flagged = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["task", word, "7", "--off"], flagged.io)).toBe(EXIT.usage);
    }
    expect(calls).toHaveLength(0);
    const missing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["task", "mute", "99"], missing.io)).toBe(EXIT.failed);
    expect(missing.err()).toContain("task.not_found: The task was not found.");
    // In a directory that names no project, the command says so, and asks nothing.
    const nowhere = harness({
      fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
    });
    expect(await runCli(["task", "follow", "7"], nowhere.io)).toBe(EXIT.failed);
    expect(nowhere.err()).toContain("Say which project: --project <key>");
  });

  it("says on a task whether its notifications are on, and by whose doing", async () => {
    const routes = {
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`GET ${IN}/decisions?task=${TASK.id}`]: { body: { more: false, items: [] } },
      [`GET ${IN}/runs?task=${TASK.id}&brief=true`]: { body: { more: false, items: [] } },
      [`GET ${IN}/runs?task=${TASK.id}`]: { body: { more: false, items: [] } },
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
        "notifications: off, turned off by you: you are told of nothing of it",
      ],
      [{ on: true, usual: true, all: false }, "notifications: on, as your settings have it"],
      [{ on: false, usual: false, all: false }, "notifications: off, as your settings have it"],
    ] as const) {
      const h = harness({
        fetch: fakeConsole({ ...routes, [AT]: { body: follow } }).fetch,
        env: SIGNED_IN,
      });
      expect(await runCli(["task", "7"], h.io)).toBe(EXIT.ok);
      expect(h.out()).toContain(`\n${line}\n`);
    }
    // --json carries it beside the task.
    const asJson = harness({
      fetch: fakeConsole({ ...routes, [AT]: { body: { on: false, usual: true, all: false } } })
        .fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["task", "7", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toMatchObject({
      task: { number: 7 },
      follow: { on: false, usual: true, all: false },
    });
    // Anything else the console refuses the read with ends the command, as its other reads do.
    const refused = harness({
      fetch: fakeConsole({
        ...routes,
        [AT]: {
          status: 403,
          body: { error: { code: "auth.forbidden", message: "Not yours to read." } },
        },
      }).fetch,
      env: SIGNED_IN,
    });
    expect(await runCli(["task", "7"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain("auth.forbidden: Not yours to read.");
  });

  it("says each command in its own help, with the kinds and what is refused", async () => {
    const { fetch } = fakeConsole({});
    const notifications = harness({ fetch });
    expect(await runCli(["help", "notifications"], notifications.io)).toBe(EXIT.ok);
    expect(notifications.out()).toContain("notifications --read <id> [<id>...]");
    expect(notifications.out()).toContain("limit: 1 to 200");
    const notify = harness({ fetch });
    expect(await runCli(["notify", "--help"], notify.io)).toBe(EXIT.ok);
    expect(notify.out()).toContain(
      "kind: one of assigned, ready, review, moved, changed, commented, archived, decision, answered, agent",
    );
    expect(notify.out()).toContain("--own-agents on|off");
    // What a plugin sends on is set at the plugin: the command has no flag for it.
    expect(notify.out()).not.toContain("--via");
    expect(notify.out()).toContain("is chosen at that plugin");
    for (const word of ["follow", "mute"]) {
      // One page for the two, opened by either word after its command, and by neither alone.
      const one = harness({ fetch });
      expect(await runCli(["help", "task", word], one.io)).toBe(EXIT.ok);
      expect(one.out()).toContain(`console task ${word} <number|id>
`);
      const bare = harness({ fetch });
      expect(await runCli(["help", word], bare.io)).toBe(EXIT.usage);
      expect(bare.out()).toBe("");
      expect(bare.err()).toBe(
        `Not a command: ${word}. It is a form: task ${word}. console help lists the commands.\n`,
      );
      expect(one.out()).not.toContain("--off");
    }
  });
});
