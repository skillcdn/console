import { afterEach, describe, expect, it, vi } from "vitest";
import { EXIT, runCli } from "./cli.js";
import {
  BOB,
  COMMENT,
  DECISION,
  LISTING,
  ME,
  MOUNT,
  PERSON,
  PROJECT,
  RULES,
  RUN,
  TASK,
  WHEN,
} from "./testing/board.js";
import {
  accounts,
  fakeConsole,
  harness,
  IN,
  MISSING,
  OPEN_RUNS,
  ORIGIN,
  SIGNED_IN,
} from "./testing/cli.js";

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

describe("the plugins on the command line (ADR-0049, ADR-0053)", () => {
  const AT = "/api/v1/plugins/hello";
  const PLUGIN = {
    key: "hello",
    name: { en: "Hello", ko: "헬로" },
    description: { en: "Greetings kept as records: who greeted whom." },
    agentNote: { en: "Keeps greetings as records; greet someone with greet." },
    version: "0.1.0",
    console: null,
    state: "enabled",
    problems: [],
    roles: ["greeter"],
    declaredRoles: [
      { key: "greeter", name: { en: "Greeter" }, description: { en: "Greets." }, follows: null },
    ],
    defaultRole: "greeter",
    menu: null,
    pages: [],
    widgets: [],
    board: null,
    boardNeeds: "optional",
    capabilities: ["files"],
    optionalCapabilities: [],
    consent: null,
    projects: null,
    requires: {},
    dataVersion: 1,
    enabledAt: WHEN,
  };
  const GREET = {
    name: "greet",
    kind: "command",
    about: "Greets someone, and keeps the greeting as a record.",
    args: {
      to: { type: "text", about: "who is greeted", optional: false, positional: true, max: 80 },
      text: { type: "text", about: "the words", optional: true, positional: false, max: 200 },
      loud: { type: "boolean", optional: true, positional: false },
    },
    roles: ["greeter"],
  };
  const LATEST = {
    name: "latest",
    kind: "query",
    about: "The latest greetings, newest first.",
    args: {
      limit: { type: "number", optional: true, positional: false, integer: true, min: 1, max: 50 },
    },
    roles: ["greeter"],
  };
  const SETTING = {
    key: "greeting",
    type: "text",
    name: { en: "Greeting" },
    description: null,
    required: false,
    default: "Hello",
    min: null,
    max: 40,
    options: null,
    of: null,
    group: null,
    set: true,
    value: "Hi",
    setAt: null,
    expiresAt: null,
    source: null,
    hosts: null,
    use: null,
    keyed: null,
    keys: null,
  };
  const SECRET = {
    ...SETTING,
    key: "token",
    type: "secret",
    name: { en: "Token" },
    default: null,
    max: null,
    set: false,
    value: null,
  };
  const DETAIL = {
    ...PLUGIN,
    operations: [GREET, LATEST],
    skills: `${AT}/skills`,
    boardDefaults: {
      key: "hello-board",
      name: { en: "Hello board" },
      description: { en: "" },
      color: null,
      glyph: null,
    },
    settings: [SETTING, SECRET],
    settingGroups: [],
    grants: null,
    events: `${AT}/events`,
    needsTimeZone: false,
    keeps: [],
    jobs: [],
  };
  const RECORD = {
    id: "0199c4d8-0000-7000-8000-000000000090",
    collection: "greetings",
    project: null,
    owner: BOB.id,
    data: { to: "world", text: "Hi, world!", by: "bob" },
    version: 1,
    createdAt: WHEN,
    updatedAt: WHEN,
    createdBy: BOB.id,
    updatedBy: BOB.id,
    archivedAt: null,
  };
  const INVOKED = {
    kind: "command",
    text: `Hi, world! (kept as ${RECORD.id})`,
    data: RECORD,
    waiting: null,
    project: null,
  };
  const GRANT = {
    id: "0199c4d8-0000-7000-8000-0000000000b0",
    role: "greeter",
    person: { id: BOB.id, login: "bob", name: null },
    project: null,
    everyone: false,
    plugin: null,
    team: null,
    createdAt: WHEN,
  };

  it("lists the plugins one may use, one plugin with its commands, and one command in full", async () => {
    const { fetch } = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      [`GET ${AT}`]: { body: DETAIL },
      "GET /api/v1/me": { body: ME },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain("hello  Hello 0.1.0  enabled  roles: greeter");
    expect(h.out()).toContain("One plugin, with its commands: console plugin <key>.");
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain("hello: Hello 0.1.0, enabled");
    expect(one.out()).toContain("For agents: Keeps greetings as records");
    expect(one.out()).toContain("Your roles in it: greeter.");
    expect(one.out()).toContain(
      "Board project: none yet. enable --board new makes hello-board (Hello board).",
    );
    // The listing, which an agent reads whole at every first use, shows the positionals and the
    // required flags and folds the rest into [options]; help <command> has them all.
    expect(one.out()).toContain("  console plugin hello greet <to> [options]");
    expect(one.out()).not.toContain("greet <to> [--text <text>] [--loud]");
    expect(one.out()).toContain(
      "One in full, with every option: console plugin hello help <command>.",
    );
    expect(one.out()).toContain("[query] The latest greetings, newest first.");
    expect(one.out()).toContain("console plugin hello skills lists them");
    expect(one.out()).toContain('  greeting (text): "Hi"  Greeting');
    expect(one.out()).toContain("  token (secret): not set  Token");
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help", "greet"], help.io)).toBe(EXIT.ok);
    expect(help.out()).toContain("console plugin hello greet <to> [--text <text>] [--loud]");
    expect(help.out()).toContain("A command. Greets someone");
    expect(help.out()).toContain("  <to>  text, up to 80 characters: who is greeted");
    expect(help.out()).toContain(
      "  [--text <text>]  text, up to 200 characters, optional: the words",
    );
    expect(help.out()).toContain("  [--loud]  true or false; the flag alone is true, optional");
    expect(help.out()).toContain("Roles: greeter");
    expect(help.out()).toContain("plugin.invalid_args: a word does not fit the definition");
    const every = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help"], every.io)).toBe(EXIT.ok);
    expect(every.out()).toContain("console plugin hello latest [options]\n    [query] The latest");
    const unknown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "help", "nothing"], unknown.io)).toBe(EXIT.usage);
    expect(unknown.err()).toContain("Not a command or a query of hello you may run: nothing.");
    // A plugin's name in the language the person chose, where the manifest has it.
    const korean = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [PLUGIN], sql: false } },
      "GET /api/v1/me": { body: { ...ME, language: "ko" } },
    });
    const k = harness({ fetch: korean.fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], k.io)).toBe(EXIT.ok);
    expect(k.out()).toContain("hello  헬로 0.1.0  enabled");
    const nothing = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin"], nothing.io)).toBe(EXIT.usage);
    expect(nothing.err()).toContain("Say which plugin: console plugin <key>");
  });

  it("prints a plugin's jobs and the one that keeps failing, and nothing of them for a plugin without (ADR-0128)", async () => {
    const SINCE = "2026-10-08T02:18:00.000Z";
    const PROBLEM =
      "the job match has failed since 2026-10-08T02:18:00Z: plugin.failed among its events says why";
    const JOBS = [
      {
        name: "match",
        every: "P1D",
        at: "02:18",
        lastRunAt: WHEN,
        lastOutcome: "failed",
        nextAt: "2026-10-10T02:18:00.000Z",
        failedSince: SINCE,
      },
      {
        name: "rotate",
        every: "PT1H",
        at: null,
        lastRunAt: WHEN,
        lastOutcome: "ok",
        nextAt: "2026-10-09T11:00:00.000Z",
        failedSince: null,
      },
      {
        name: "sweep",
        every: "PT5M",
        at: null,
        lastRunAt: null,
        lastOutcome: null,
        nextAt: null,
        failedSince: null,
      },
    ];
    const now = fakeConsole({
      "GET /api/v1/plugins": { body: { items: [{ ...PLUGIN, problems: [PROBLEM] }], sql: false } },
      [`GET ${AT}`]: { body: { ...DETAIL, problems: [PROBLEM], jobs: JOBS } },
      "GET /api/v1/me": { body: ME },
    });
    const listed = harness({ fetch: now.fetch, env: SIGNED_IN });
    expect(await runCli(["plugins"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toContain(
      `hello  Hello 0.1.0  enabled  roles: greeter  problems: ${PROBLEM}`,
    );
    const one = harness({ fetch: now.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello"], one.io)).toBe(EXIT.ok);
    expect(one.out()).toContain(`problems: ${PROBLEM}`);
    expect(one.out()).toContain(
      [
        "Jobs (what went wrong in one: console plugin hello events --kind plugin.failed):",
        `  match  every P1D at 02:18  last run ${WHEN}: failed, failing since ${SINCE}  next: 2026-10-10T02:18:00.000Z`,
        `  rotate  every PT1H  last run ${WHEN}: ok  next: 2026-10-09T11:00:00.000Z`,
        "  sweep  every PT5M  has not run yet  next: not scheduled",
        "",
        "Settings:",
      ].join("\n"),
    );
    // A plugin that declares none has none to print, whether the console names an empty list
    // or none: no empty block.
    for (const before of [DETAIL, { ...DETAIL, jobs: [] }]) {
      const old = fakeConsole({ [`GET ${AT}`]: { body: before }, "GET /api/v1/me": { body: ME } });
      const was = harness({ fetch: old.fetch, env: SIGNED_IN });
      expect(await runCli(["plugin", "hello"], was.io)).toBe(EXIT.ok);
      expect(was.out()).toContain("hello: Hello 0.1.0, enabled");
      expect(was.out()).not.toContain("Jobs");
      expect(was.out()).not.toContain("problems:");
      expect(was.out()).toContain(
        "console plugin hello skills lists them; console plugin hello skill <path> reads one. Read the one that fits before the first command.\n\nSettings:",
      );
    }
  });

  it("reads a plugin's events, and the failures alone by kind (ADR-0128)", async () => {
    const event = (
      id: number,
      kind: string,
      data: Record<string, unknown>,
      actor: unknown = null,
    ) => ({
      id,
      kind,
      actor,
      agent: actor === null ? null : "Claude Code",
      projectId: null,
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      via: null,
      goalId: null,
      plugin: "hello",
      data,
      createdAt: WHEN,
    });
    const FAILED = event(31, "plugin.failed", {
      key: "hello",
      problem: "the job match failed (plugin.failed)",
    });
    const COMMAND = event(
      30,
      "plugin.command",
      { command: "greet", outcome: "refused", code: "plugin.forbidden", durationMs: 12, args: {} },
      PERSON,
    );
    const ENABLED = event(29, "plugin.enabled", { key: "hello", capabilities: ["files"] }, PERSON);
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=0`]: {
        body: { items: [FAILED, COMMAND, ENABLED], more: false },
      },
      [`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`]: {
        body: { items: [FAILED], more: true },
      },
      "GET /api/v1/plugins/nothing/events?limit=50&offset=0": MISSING,
      [`GET ${AT}/events?limit=50&offset=0&kind=plugin.upgraded`]: {
        body: { items: [], more: false },
      },
    });
    const all = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events"], all.io)).toBe(EXIT.ok);
    expect(all.out()).toBe(
      [
        `#31  ${WHEN}  plugin.failed  the console  the job match failed (plugin.failed)`,
        `#30  ${WHEN}  plugin.command  alice as Claude Code  greet refused (plugin.forbidden), 12 ms`,
        `#29  ${WHEN}  plugin.enabled  alice as Claude Code  {"key":"hello","capabilities":["files"]}`,
        "",
      ].join("\n"),
    );
    const failures = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "events", "--kind", "plugin.failed", "--limit", "1", "--offset", "2"],
        failures.io,
      ),
    ).toBe(EXIT.ok);
    expect(failures.out()).toBe(
      `#31  ${WHEN}  plugin.failed  the console  the job match failed (plugin.failed)\n... more: --offset 3\n`,
    );
    expect(calls.at(-1)?.key).toBe(`GET ${AT}/events?limit=1&offset=2&kind=plugin.failed`);
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events", "--kind", "plugin.upgraded"], none.io)).toBe(
      EXIT.ok,
    );
    // Nothing answered is nothing the caller may read: whether the plugin has events that are
    // not theirs, the console does not say, and neither does the command.
    expect(none.out()).toBe("No plugin.upgraded event of hello that you may read.\n");
    const beyond = fakeConsole({
      [`GET ${AT}/events?limit=50&offset=50`]: { body: { items: [], more: false } },
    });
    const far = harness({ fetch: beyond.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "events", "--offset", "50"], far.io)).toBe(EXIT.ok);
    expect(far.out()).toBe("No event of hello that you may read, that far back.\n");
    // What is not asked right is said before the console is asked.
    for (const words of [
      ["--kind", "failed"],
      ["--kind", "Plugin.Failed"],
      ["--limit", "101"],
      ["--offset", "-1"],
      ["plugin.failed"],
    ]) {
      const bad = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["plugin", "hello", "events", ...words], bad.io), words.join(" ")).toBe(
        EXIT.usage,
      );
    }
    // A plugin nobody may know of is the console's refusal, as for every read of it.
    const unknown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "nothing", "events"], unknown.io)).toBe(EXIT.failed);
  });

  it("runs a command by the words as typed, which the console parses, and says when a decision waits", async () => {
    const { fetch, calls } = fakeConsole({
      [`POST ${AT}/invoke`]: [
        { body: INVOKED },
        { body: { ...INVOKED, text: "Requested.", waiting: DECISION.id, project: "hello-board" } },
        {
          status: 400,
          body: { error: { code: "plugin.invalid_args", message: "to is required" } },
        },
        { body: { ...INVOKED, kind: "query", text: "", data: [{ to: "moon" }] } },
        { body: INVOKED },
      ],
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "greet", "world", "--text", "Hi there", "--loud"], h.io),
    ).toBe(EXIT.ok);
    // The words go as typed, after the command's name; the project the directory works in goes with them.
    expect(calls[0]?.body).toEqual({
      argv: ["greet", "world", "--text", "Hi there", "--loud"],
      project: "web",
    });
    expect(h.out()).toBe(`${INVOKED.text}\n`);
    // A command that raised a decision: its id on a line of its own, and exit 3.
    const waiting = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "request", "--run", RUN.id], waiting.io)).toBe(
      EXIT.waiting,
    );
    expect(calls[1]?.body).toEqual({ argv: ["request"], project: "web", run: RUN.id });
    expect(waiting.out()).toContain("Requested.");
    expect(waiting.out()).toContain(`decision id: ${DECISION.id}`);
    expect(waiting.out()).toContain(
      `The decision waits for a person in the project hello-board: console decision ${DECISION.id} --wait 100`,
    );
    // The console's refusal, in its form, and exit 1.
    const refused = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "greet"], refused.io)).toBe(EXIT.failed);
    expect(refused.err()).toContain("plugin.invalid_args: to is required");
    // A query prints its answer as JSON; = binds a value too.
    const query = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "latest", "--limit=1"], query.io)).toBe(EXIT.ok);
    expect(calls[3]?.body).toEqual({ argv: ["latest", "--limit=1"], project: "web" });
    expect(JSON.parse(query.out())).toEqual([{ to: "moon" }]);
    // --json prints the whole answer, and is the command's own wherever it stands among the words.
    const asJson = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "greet", "world", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(calls[4]?.body).toEqual({ argv: ["greet", "world"], project: "web" });
    expect(JSON.parse(asJson.out())).toEqual(INVOKED);
  });

  it("uploads a file first and sends its handle with the words, and saves a file a query answers", async () => {
    const HANDLE = {
      handle: "0199c4d8-0000-7000-8000-0000000000a0",
      name: "notes.txt",
      type: "text/plain",
      bytes: 5,
    };
    const { fetch, calls } = fakeConsole({
      [`POST ${AT}/files`]: { status: 201, body: HANDLE },
      [`POST ${AT}/invoke`]: [
        { body: INVOKED },
        { body: INVOKED },
        {
          body: {
            kind: "query",
            text: "",
            data: {
              file: {
                name: "report.csv",
                type: "text/csv",
                bytes: 3,
                base64: Buffer.from("a,b").toString("base64"),
              },
            },
            waiting: null,
            project: null,
          },
        },
      ],
    });
    const h = harness({
      fetch,
      env: SIGNED_IN,
      readBytes: async (path) => {
        expect(path).toBe("notes.txt");
        return new TextEncoder().encode("hello");
      },
    });
    expect(
      await runCli(["plugin", "hello", "attach", "--file", "notes.txt", "--note", "x"], h.io),
    ).toBe(EXIT.ok);
    expect(calls[0]?.key).toBe(`POST ${AT}/files`);
    expect(calls[0]?.init?.body).toBeInstanceOf(FormData);
    expect(calls[1]?.body).toEqual({
      argv: ["attach", "--note", "x"],
      files: [HANDLE.handle],
      project: "web",
    });
    // - reads the file from standard input.
    const stdin = harness({ fetch, env: SIGNED_IN, readStdin: async () => "from stdin" });
    expect(await runCli(["plugin", "hello", "attach", "-"], stdin.io)).toBe(EXIT.ok);
    expect(calls[3]?.body).toEqual({ argv: ["attach"], files: [HANDLE.handle], project: "web" });
    const both = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "attach", "-", "--file", "x"], both.io)).toBe(
      EXIT.usage,
    );
    // A query that answers a file: saved under its name, as console file saves one.
    const written: { path: string; name: string; bytes: number }[] = [];
    const saving = harness({
      fetch,
      env: SIGNED_IN,
      writeBytes: async (path, bytes, name) => {
        written.push({ path, name, bytes: bytes.byteLength });
        return `/work/${path}`;
      },
    });
    expect(await runCli(["plugin", "hello", "export"], saving.io)).toBe(EXIT.ok);
    expect(written).toEqual([{ path: "report.csv", name: "report.csv", bytes: 3 }]);
    expect(saving.out()).toBe("Saved report.csv (3 bytes, text/csv) at /work/report.csv\n");
  });

  it("reads a plugin's records, one record, and its versions", async () => {
    const where = new URLSearchParams({
      where: JSON.stringify({ to: "world", n: 3, done: true }),
      order: "-id",
      limit: "5",
    });
    const { fetch } = fakeConsole({
      [`GET ${AT}/records/greetings?${where}`]: {
        body: { items: [RECORD, { ...RECORD, archivedAt: WHEN }], after: "next-cursor" },
      },
      [`GET ${AT}/records/greetings?q=moon&project=web`]: { body: { items: [], after: null } },
      [`GET ${AT}/records/greetings/${RECORD.id}`]: { body: RECORD },
      [`GET ${AT}/records/greetings/${RECORD.id}/versions`]: {
        body: { items: [{ version: 1, data: RECORD.data, at: WHEN, by: BOB.id }] },
      },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "records",
          "greetings",
          "--where",
          "to=world",
          "--where",
          "n=3",
          "--where",
          "done=true",
          "--order",
          "id:desc",
          "--limit",
          "5",
        ],
        h.io,
      ),
    ).toBe(EXIT.ok);
    expect(h.out()).toContain(
      `${RECORD.id}  v1  ${WHEN}  {"to":"world","text":"Hi, world!","by":"bob"}`,
    );
    expect(h.out()).toContain(`${RECORD.id}  v1  ${WHEN}  archived  {"to"`);
    expect(h.out()).toContain("More: --after next-cursor");
    // Words, and the project's records: the project is the command's own flag.
    const searched = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", "--search", "moon", "--project", "web"],
        searched.io,
      ),
    ).toBe(EXIT.ok);
    expect(searched.out()).toBe("No records.\n");
    // A second bare word is a record's id here, so the words of a search are one word: typed
    // without quotes, the second read a record and the search was dropped without a line
    // (ADR-0179).
    const bare = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", "--search", "full", "moon"],
        bare.io,
      ),
    ).toBe(EXIT.usage);
    expect(bare.err()).toContain(
      'A record is read by its id alone, and moon was read as one: --search goes with a collection, its words as one word in quotes: console plugin hello records greetings --search "<words>"',
    );
    expect(bare.out()).toBe("");
    const one = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "records", "greetings", RECORD.id], one.io)).toBe(
      EXIT.ok,
    );
    expect(one.out()).toContain(`id: ${RECORD.id}  collection: greetings  version: 1`);
    expect(one.out()).toContain(`owner: ${BOB.id}`);
    expect(one.out()).toContain('"to": "world"');
    const versions = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "records", "greetings", RECORD.id, "--versions"],
        versions.io,
      ),
    ).toBe(EXIT.ok);
    expect(versions.out()).toContain(`v1  ${WHEN}  by ${BOB.id}  {"to":"world"`);
    const bad = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "records", "greetings", "--where", "nope"], bad.io),
    ).toBe(EXIT.usage);
  });

  it("reads a plugin's skills as a project's pack, and says where the plugins' skills are after the project's", async () => {
    const { fetch } = fakeConsole({
      [`GET ${AT}/skills`]: {
        body: {
          ...LISTING,
          address: "/local/plugins/hello",
          source: null,
          page: null,
          items: [
            {
              ...LISTING.items[0],
              page: null,
              uri: "skill://local/plugins/hello/review/SKILL.md",
            },
          ],
          mount: {
            ...MOUNT,
            address: "/local/plugins/hello",
            repository: {
              ...MOUNT.repository,
              host: "local",
              owner: "plugins",
              name: "hello",
              defaultBranch: "",
              avatar: "",
            },
            verified: true,
          },
        },
      },
      [`GET ${IN}/skills`]: { body: LISTING },
    });
    const h = harness({ fetch, env: SIGNED_IN, skillsDir: "/usr/lib/skills/" });
    expect(await runCli(["plugin", "hello", "skills"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "skills at /local/plugins/hello, read from the console's machine: ready",
    );
    expect(h.out()).toContain("review/SKILL.md: Reviews a change.");
    expect(h.out()).not.toContain("The console's own skills");
    expect(h.out()).not.toContain("The plugins of this console have skills");
    const project = harness({ fetch, env: SIGNED_IN, skillsDir: "/usr/lib/skills/" });
    expect(await runCli(["skills"], project.io)).toBe(EXIT.ok);
    expect(project.out()).toContain(
      "The console's own skills, for working the board and keeping a desk: /usr/lib/skills/",
    );
    expect(project.out()).toContain(
      "The plugins of this console have skills of their own: console plugins lists the plugins, console plugin <key> skills the skills of one.",
    );
  });

  it("says what a plugin requires and what it can go without, and turns the optional ones on and off (ADR-0060)", async () => {
    const OPTIONAL = {
      ...DETAIL,
      capabilities: ["board:read"],
      optionalCapabilities: ["jobs", "files"],
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...OPTIONAL, consent: ["board:read", "jobs"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: { body: { ...OPTIONAL, board: null, projects: "all" } },
      [`PATCH ${AT}/consent`]: { body: { ...OPTIONAL, consent: ["board:read", "files"] } },
    });
    // Enabling names what it requires; what it can go without is said, and left off.
    const enabling = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "enable", "--consent", "board:read"], enabling.io),
    ).toBe(EXIT.ok);
    expect(enabling.out()).toContain("hello requires one capability:\n  board:read: opens ");
    expect(enabling.out()).toContain("It can go without these");
    expect(enabling.out()).toContain("  jobs: opens ");
    expect(calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toMatchObject({
      consent: ["board:read"],
    });
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toContain("required: board:read");
    expect(read.out()).toContain("optional, on: jobs");
    expect(read.out()).toContain("optional, off: files");
    // What it requires stays, whatever is named; `none` takes every optional one away.
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "capabilities", "--consent", "files"], changed.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read", "files"] });
    expect(changed.out()).toContain("optional, on: files");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities", "--consent", "none"], none.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ consent: ["board:read"] });
    const stray = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "capabilities", "files"], stray.io)).toBe(EXIT.usage);
  });

  it("lists a secret kept per key by its keys, and sets and removes its value under one key (ADR-0111)", async () => {
    const TEAM = {
      ...SECRET,
      key: "teamToken",
      name: { en: "Bot token" },
      set: true,
      setAt: null,
      keyed: { max: 50 },
      keys: [
        { key: "T0001", setAt: WHEN, expiresAt: null, source: "slack.com" },
        { key: "T0002", setAt: WHEN, expiresAt: null, source: "administrator" },
      ],
    };
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, settings: [SETTING, TEAM] } },
      "GET /api/v1/me": { body: ME },
      [`PUT ${AT}/secrets/teamToken/keys/T0003`]: { status: 204 },
      [`DELETE ${AT}/secrets/teamToken/keys/T0001`]: { status: 204 },
    });
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings"], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain("  teamToken (secret, per key): 2 of 50 keys  Bot token\n");
    expect(shown.out()).toMatch(/\n {4}T0001: set [^\n]* from slack\.com\n {4}T0002: set /);
    const sealed = harness({ fetch, env: SIGNED_IN, readStdin: async () => "xoxb-s3cret\n" });
    expect(
      await runCli(["plugin", "hello", "secret", "teamToken", "--key", "T0003"], sealed.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/teamToken/keys/T0003`);
    expect(calls.at(-1)?.body).toEqual({ value: "xoxb-s3cret" });
    expect(sealed.out()).toContain("Set the secret teamToken under T0003 of hello");
    expect(sealed.out()).not.toContain("xoxb-s3cret");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        ["plugin", "hello", "secret", "teamToken", "--key", "T0001", "--remove"],
        removed.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/teamToken/keys/T0001`);
    expect(removed.out()).toContain("Removed the secret teamToken under T0001 of hello.");
  });

  it("enables with consent to every capability after saying what each opens, configures, seals a secret, grants and revokes", async () => {
    const { fetch, calls } = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, state: "installed", capabilities: ["files"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
      [`PATCH ${AT}/settings`]: { body: DETAIL },
      [`PUT ${AT}/secrets/token`]: { status: 204 },
      [`DELETE ${AT}/secrets/token`]: { status: 204 },
      "GET /api/v1/people?login=bob": { body: { items: [BOB], listed: [], organization: null } },
      [`POST ${AT}/grants`]: { status: 201, body: GRANT },
      [`DELETE ${AT}/grants/${GRANT.id}`]: { body: GRANT },
      [`POST ${AT}/disable`]: { body: { ...DETAIL, state: "disabled" } },
    });
    // Without consent to every capability: what each opens is said, and nothing is asked of the console.
    const asked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "enable"], asked.io)).toBe(EXIT.usage);
    expect(asked.out()).toContain("hello requires one capability:\n  files: opens ");
    expect(asked.err()).toContain("--consent files. Not named: files.");
    expect(calls.some((call) => call.key === `POST ${AT}/enable`)).toBe(false);
    const enabled = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "enable",
          "--consent",
          "files",
          "--board",
          "new",
          "--set",
          "greeting=Hey",
        ],
        enabled.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toEqual({
      consent: ["files"],
      board: { create: { key: "hello-board", name: "Hello board", description: "" } },
      projects: "all",
      settings: { greeting: "Hey" },
    });
    expect(enabled.out()).toContain(
      "Enabled hello, with the board project hello-board; on every project.",
    );
    expect(enabled.out()).not.toContain("The workspace has no time zone");
    // A plugin that reads a time of day while the workspace has no time zone: the administrator is told.
    const zoneless = fakeConsole({
      [`GET ${AT}`]: { body: { ...DETAIL, state: "installed", capabilities: ["files"] } },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: null, projects: "all", needsTimeZone: true },
      },
    });
    const told = harness({ fetch: zoneless.fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "enable", "--consent", "files"], told.io)).toBe(
      EXIT.ok,
    );
    expect(told.out()).toContain(
      "The workspace has no time zone: the plugin's times of day run on UTC until an administrator sets one, with console workspace edit --time-zone <zone>.",
    );
    // A plugin that names the mark of its project (ADR-0155): the project is made with it. One
    // that names none sends none, as above.
    const marked = fakeConsole({
      [`GET ${AT}`]: {
        body: {
          ...DETAIL,
          state: "installed",
          capabilities: ["files"],
          boardDefaults: { ...DETAIL.boardDefaults, glyph: "calendar", color: "teal" },
        },
      },
      "GET /api/v1/me": { body: ME },
      [`POST ${AT}/enable`]: {
        body: { ...DETAIL, board: { key: "hello-board", name: "Hello board" }, projects: "all" },
      },
    });
    const made = harness({ fetch: marked.fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "enable", "--consent", "files", "--board", "new"], made.io),
    ).toBe(EXIT.ok);
    expect(marked.calls.find((call) => call.key === `POST ${AT}/enable`)?.body).toEqual({
      consent: ["files"],
      board: {
        create: {
          key: "hello-board",
          name: "Hello board",
          description: "",
          color: "teal",
          glyph: "calendar",
        },
      },
      projects: "all",
    });
    const chosen = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(
        [
          "plugin",
          "hello",
          "enable",
          "--consent",
          "files",
          "--board",
          "ops",
          "--projects",
          "web,ops",
        ],
        chosen.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({
      consent: ["files"],
      board: { project: "ops" },
      projects: ["web", "ops"],
    });
    // The settings: shown, changed as their types have it, a secret set from standard input alone.
    const shown = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings"], shown.io)).toBe(EXIT.ok);
    expect(shown.out()).toContain('Settings of hello:\n  greeting (text): "Hi"  Greeting');
    const changed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings", "--set", "greeting="], changed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ values: { greeting: null } });
    const secretly = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "settings", "--set", "token=x"], secretly.io)).toBe(
      EXIT.usage,
    );
    expect(secretly.err()).toContain("token is a secret: console plugin hello secret token");
    const sealed = harness({ fetch, env: SIGNED_IN, readStdin: async () => "s3cret\n" });
    expect(await runCli(["plugin", "hello", "secret", "token"], sealed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`PUT ${AT}/secrets/token`);
    expect(calls.at(-1)?.body).toEqual({ value: "s3cret" });
    expect(sealed.out()).not.toContain("s3cret");
    // At a terminal the value is typed unseen, after a prompt naming the secret; it reaches the
    // console and nothing the command prints.
    const prompts: string[] = [];
    const typed = harness({
      fetch,
      env: SIGNED_IN,
      readStdin: async () => {
        throw new Error("standard input is not read when the terminal is asked");
      },
      readSecret: async (prompt) => {
        prompts.push(prompt);
        return "typ3d\n";
      },
    });
    expect(await runCli(["plugin", "hello", "secret", "token"], typed.io)).toBe(EXIT.ok);
    expect(prompts).toEqual(["Secret token of hello (typed unseen; Enter ends it): "]);
    expect(calls.at(-1)?.body).toEqual({ value: "typ3d" });
    expect(typed.out() + typed.err()).not.toContain("typ3d");
    const empty = harness({ fetch, env: SIGNED_IN, readStdin: async () => "" });
    expect(await runCli(["plugin", "hello", "secret", "token"], empty.io)).toBe(EXIT.usage);
    expect(empty.err()).toContain("Type the value at the prompt, or redirect a file into it");
    expect(empty.err()).toContain("Never give it on the command line");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "secret", "token", "--remove"], removed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/secrets/token`);
    // Grants: to a person by login, to everyone; and taken back by id.
    const granted = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--person", "bob"], granted.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", person: BOB.id });
    expect(granted.out()).toContain(`Granted: ${GRANT.id}  greeter to person bob  since`);
    const everyone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "grant", "greeter", "--everyone"], everyone.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", everyone: true });
    const members = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--project", "ops"], members.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", project: "ops" });
    const asPlugin = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--plugin", "messenger"], asPlugin.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", plugin: "messenger" });
    const toTeam = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["plugin", "hello", "grant", "greeter", "--team", "platform"], toTeam.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ role: "greeter", team: "platform" });
    const whom = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "grant", "greeter"], whom.io)).toBe(EXIT.usage);
    const revoked = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "revoke", GRANT.id], revoked.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE ${AT}/grants/${GRANT.id}`);
    expect(revoked.out()).toContain("Revoked: ");
    const disabled = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["plugin", "hello", "disable"], disabled.io)).toBe(EXIT.ok);
    expect(disabled.out()).toContain("Disabled hello:");
  });

  it("prints the plugins the console names with the rules, a line each, with take and with rules", async () => {
    const ruled = {
      ...RULES,
      plugins: [
        {
          key: "hello",
          name: { en: "Hello" },
          agentNote: { en: "Keeps greetings as records; greet someone with greet." },
          description: { en: "Greetings kept as records." },
          roles: ["greeter"],
        },
        {
          key: "leave",
          name: { en: "Leave" },
          agentNote: null,
          description: { en: "Leave requests and their approval." },
          roles: ["employee"],
        },
      ],
    };
    const { fetch } = fakeConsole({
      [`GET ${IN}/rules`]: { body: ruled },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
    });
    const h = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["rules"], h.io)).toBe(EXIT.ok);
    expect(h.out()).toContain(
      "## Plugins\n\n- hello (Hello): Keeps greetings as records; greet someone with greet. Start with console plugin hello.\n- leave (Leave): Leave requests and their approval. Start with console plugin leave.",
    );
    const taken = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["take", "7"], taken.io)).toBe(EXIT.ok);
    expect(taken.out()).toMatch(/Ask before pushing\.[\s\S]*## Plugins[\s\S]*Say how it goes/);
    // The workspace's rules alone, with every plugin the person may use; none named, nothing said.
    const bare = fakeConsole({
      "GET /api/v1/rules": { body: { ...RULES.workspace, plugins: [] } },
      "GET /api/v1/me": { body: ME },
    });
    const w = harness({
      fetch: bare.fetch,
      env: { CONSOLE_URL: ORIGIN, CONSOLE_TOKEN: "cns_t_secret" },
    });
    expect(await runCli(["rules"], w.io)).toBe(EXIT.ok);
    expect(w.out()).not.toContain("## Plugins");
  });
});

describe("the command where the library of a pack's reads does not load (ADR-0179, ADR-0186)", () => {
  afterEach(() => {
    vi.doUnmock("./pack.js");
    vi.resetModules();
  });

  it("spells its lines all the same, since a take and an invitation read no pack", async () => {
    vi.resetModules();
    vi.doMock("./pack.js", () => {
      throw new Error("The library is not there.");
    });
    const { runCli: withoutTheLibrary } = await import("./cli.js");
    const { fetch } = fakeConsole({
      ...accounts("mira"),
      [`GET ${IN}/tasks/7`]: { body: TASK },
      [`POST ${IN}/runs`]: { status: 201, body: RUN },
      [`GET ${IN}/rules`]: { body: RULES },
      "GET /api/v1/me": { body: ME },
      [`GET ${IN}/tasks/${TASK.id}/comments`]: { body: { items: [COMMENT] } },
      [OPEN_RUNS]: { body: { more: false, items: [RUN] } },
      "POST /api/v1/agents/mira/invitation": {
        status: 201,
        body: {
          invitation: {
            createdAt: WHEN,
            expiresAt: "2026-10-16T10:00:00.000Z",
            by: { ...PERSON, id: "0199c4d8-0000-7000-8000-000000000002", login: "bob" },
          },
          code: "ABCD-EFGH",
          command: "console agent setup --console https://console.test --code ABCD-EFGH",
        },
      },
    });
    // The take began its run: it says so, and the job's skill by two lines to run, with where
    // the pack is read as it was given. The words are spelled by the line's own entry point of
    // the skillcdn command, which a take loads where it begins, and the reads of a pack are not
    // asked for: they are mocked away here, and the line is whole.
    const took = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--project", "web"], took.io)).toBe(EXIT.ok);
    expect(took.out()).toContain(`Run ${RUN.id} began on #7 Fix the parser`);
    expect(took.out()).toContain(
      "\nFirst, the job's skill: console skill <path> --project web for the one the task names; else console skills --kinds --project web says whether the pack has skills for a job of this kind, and how one is found. Of another kind, or where none fits, go on.\n",
    );
    expect(took.err()).toBe("");
    // Where a word of it has no spelling every shell takes, the two commands are named in a
    // sentence and no line is printed.
    const unspelled = harness({ fetch, env: SIGNED_IN });
    expect(await withoutTheLibrary(["take", "7", "--account", "it's $me"], unspelled.io)).toBe(
      EXIT.ok,
    );
    expect(unspelled.out()).toContain(
      "\nFirst, the job's skill: console skill <path> for the one the task names; else console skills --kinds says whether the pack has skills for a job of this kind, and how one is found; each asked with --account as this take was, quoted for your shell. Of another kind, or where none fits, go on.\n",
    );
    // The invitation is made and its line written: said, with the file as a word of a line.
    const invited = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async (path) => (path.startsWith("/") ? path : `/home/bob/${path}`),
    });
    expect(
      await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], invited.io),
    ).toBe(EXIT.ok);
    expect(invited.out()).toContain("Its line is written to /home/bob/line.md");
    expect(invited.out()).toContain("--file /home/bob/line.md --to <member>");
    expect(invited.err()).toBe("");
    // A path with no spelling every shell takes is named in words.
    const odd = harness({
      fetch,
      env: SIGNED_IN,
      terminal: false,
      writeBytes: async () => "/home/bob/it's $HOME/line.md",
    });
    expect(await withoutTheLibrary(["agent", "invite", "mira", "--out", "line.md"], odd.io)).toBe(
      EXIT.ok,
    );
    expect(odd.out()).toContain("--file <the file's path, quoted for your shell> --to <member>");
  });
});
