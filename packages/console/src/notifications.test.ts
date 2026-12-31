import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_KINDS,
  type NotificationKind,
  notificationKindFor,
  notificationSettingsOf,
  notificationWaits,
  TASK_KINDS_OF,
  taskFollowToKeep,
  taskTold,
  taskToldByDefault,
  unseenSince,
} from "./notifications.js";

// What a member is told of (ADR-0157), where it needs no database: whether a task tells them
// anything where they chose nothing of it, what is kept when they turn it, and from when a
// list that opens shows what is new. Whom an event concerns is the
// worker's, and is tested where the board is (`apps/console`, `notifications.int.test.ts`).

const PROJECT = "0195c0de-0000-7000-8000-00000000000a";
const only = (...on: NotificationKind[]) =>
  notificationSettingsOf("person", {
    kinds: Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, on.includes(kind)])),
  });

describe("whether a task tells a member anything where they chose nothing of it", () => {
  const usual = (
    settings: ReturnType<typeof only>,
    who: { owner?: boolean; worker?: boolean; reviewer?: boolean },
  ): boolean =>
    taskToldByDefault({
      settings,
      owner: who.owner === true,
      worker: who.worker === true,
      ...(who.reviewer === undefined ? {} : { reviewer: who.reviewer }),
      projectId: PROJECT,
    });

  it("is on for its owner and its workers by the kinds a task goes on telling each under", () => {
    for (const kind of NOTIFICATION_KINDS) {
      expect(usual(only(kind), { owner: true }), `owner, ${kind}`).toBe(
        TASK_KINDS_OF.owner.includes(kind),
      );
      expect(usual(only(kind), { worker: true }), `worker, ${kind}`).toBe(
        TASK_KINDS_OF.worker.includes(kind),
      );
      // Whoever is both is told by either.
      expect(usual(only(kind), { owner: true, worker: true }), `both, ${kind}`).toBe(
        TASK_KINDS_OF.owner.includes(kind) || TASK_KINDS_OF.worker.includes(kind),
      );
    }
    // Being given a task, or being named on one, is said once, and is none of what it still tells.
    for (const kind of ["assigned", "mentioned"]) {
      expect(TASK_KINDS_OF.owner).not.toContain(kind);
      expect(TASK_KINDS_OF.worker).not.toContain(kind);
    }
  });

  it("is on for the member a task names its reviewer by its review alone (ADR-0215)", () => {
    expect(TASK_KINDS_OF.reviewer).toEqual(["review"]);
    for (const kind of NOTIFICATION_KINDS) {
      expect(usual(only(kind), { reviewer: true }), kind).toBe(kind === "review");
    }
    // Its review is the owner's and a worker's to hear of too: its going up where the owner
    // judges, its coming out for whoever worked on it.
    expect(usual(only("review"), { owner: true })).toBe(true);
    expect(usual(only("review"), { worker: true })).toBe(true);
    expect(usual(only("review"), { reviewer: false })).toBe(false);
  });

  it("is off for whoever is nothing to the task, whatever they have on, and in a project they turned off", () => {
    expect(usual(only(...NOTIFICATION_KINDS), {})).toBe(false);
    const off = { ...only("commented"), projectsOff: [PROJECT] };
    expect(usual(off, { owner: true, worker: true })).toBe(false);
    expect(usual({ ...off, projectsOff: ["another"] }, { owner: true })).toBe(true);
  });

  it("is, for members who chose nothing, on for whoever a review is told to, a person as an agent account", () => {
    const person = notificationSettingsOf("person", undefined);
    const account = notificationSettingsOf("agent", undefined);
    // A person is told of what waits for them and for nobody else (ADR-0215): a review, a
    // decision, their agent accounts. So a task that is theirs tells them of its review, and
    // of nothing else that happens on it.
    expect(Object.entries(person.kinds).filter(([, on]) => on)).toEqual([
      ["review", true],
      // Someone who calls them by name (ADR-0338).
      ["mentioned", true],
      ["decision", true],
      ["agent", true],
      // What a plugin has to say to them (ADR-0337).
      ["plugin", true],
      // That they were put in a project (ADR-0348).
      ["added", true],
      // That notes wait on the skills they keep (ADR-0178).
      ["skills", true],
      // Who is in, where it can no longer be checked (ADR-0243): told to administrators alone.
      ["workspace", true],
      // Who came in (ADR-0404): told to administrators alone too.
      ["joined", true],
    ]);
    // An agent account is told that it was put in a project as a person is.
    expect(account.kinds.added).toBe(true);
    // Of the notes on the skills it keeps, where no runner of this console's wakes it (ADR-0394).
    expect(account.kinds.skills).toBe(true);
    // One that administers is told who is in as every administrator is: it may be the only one.
    expect(account.kinds.workspace).toBe(true);
    expect(usual(person, { owner: true, worker: true })).toBe(true);
    expect(usual(person, { reviewer: true })).toBe(true);
    expect(usual(person, {})).toBe(false);
    expect(usual(account, { worker: true })).toBe(true);
    expect(usual(account, { owner: true })).toBe(true);
    // An account a task names its reviewer is told when it is up for its verdict.
    expect(account.kinds.review).toBe(true);
    expect(usual(account, { reviewer: true })).toBe(true);
  });
});

describe("the kind an event is told to a member under", () => {
  const told = (
    settings: ReturnType<typeof only>,
    follow: "following" | "muted" | undefined,
    ...candidates: NotificationKind[]
  ) => notificationKindFor({ candidates, settings, follow, projectId: PROJECT });

  it("is the first they have on, of whatever comes first on a task they turned on themselves", () => {
    expect(told(only("commented"), undefined, "mentioned", "commented")).toBe("commented");
    expect(told(only("mentioned", "commented"), undefined, "mentioned", "commented")).toBe(
      "mentioned",
    );
    expect(told(only(), undefined, "mentioned")).toBeUndefined();
    expect(told(only(), "following", "mentioned", "commented")).toBe("mentioned");
  });

  it("is, of a task they turned off, only that a comment names them (ADR-0338)", () => {
    const all = only(...NOTIFICATION_KINDS);
    expect(told(all, "muted", "commented")).toBeUndefined();
    expect(told(all, "muted", "review", "mentioned", "moved")).toBe("mentioned");
    // Their settings hold still: the kind off, or the project, tells nothing.
    expect(told(only("commented"), "muted", "mentioned", "commented")).toBeUndefined();
    expect(told({ ...all, projectsOff: [PROJECT] }, "muted", "mentioned")).toBeUndefined();
    expect(told({ ...all, projectsOff: [PROJECT] }, undefined, "mentioned")).toBeUndefined();
  });
});

describe("whether what an agent account is told waits for what wakes it next (ADR-0214)", () => {
  it("wakes for what asks something of the account, and waits for news of a task", () => {
    const waits = NOTIFICATION_KINDS.filter((kind) => notificationWaits(kind));
    // Being put in a project is news too (ADR-0348), and so is who came in (ADR-0404): neither
    // asks anything of the account.
    expect(waits).toEqual(["assigned", "moved", "changed", "archived", "added", "joined"]);
  });

  it("wakes for a task given that is also the account's to begin now", () => {
    expect(notificationWaits("assigned", { toBegin: true })).toBe(false);
    expect(notificationWaits("assigned", { toBegin: false })).toBe(true);
    // What makes a task work to begin says nothing of the other kinds.
    expect(notificationWaits("changed", { toBegin: true })).toBe(true);
    expect(notificationWaits("ready", { toBegin: false })).toBe(false);
  });

  it("wakes for whatever is told with words that name the account (ADR-0338)", () => {
    for (const kind of NOTIFICATION_KINDS) {
      expect(notificationWaits(kind, { named: true, asksNothing: true }), kind).toBe(false);
    }
    expect(notificationWaits("review", { named: false, asksNothing: true })).toBe(true);
  });

  it("waits for news of an account under one that it gets over by itself, and for no other", () => {
    expect(notificationWaits("agent")).toBe(false);
    expect(notificationWaits("agent", { asksNothing: true })).toBe(true);
    expect(notificationWaits("commented", { asksNothing: true })).toBe(false);
    expect(notificationWaits("decision", { asksNothing: true })).toBe(false);
  });

  it("wakes for a plugin's notice that a command sees to, and waits where it is only read (ADR-0337)", () => {
    expect(notificationWaits("plugin")).toBe(false);
    expect(notificationWaits("plugin", { asksNothing: true })).toBe(true);
  });

  it("wakes for a task up for a verdict or sent back, and waits for one that passed (ADR-0215)", () => {
    // Up for the member's verdict, or back with what is wanted: something is asked.
    expect(notificationWaits("review")).toBe(false);
    // Passed, or dropped: news, read with whatever wakes the account next.
    expect(notificationWaits("review", { asksNothing: true })).toBe(true);
  });

  it("waits where work is the account's to begin because the console ended its own run on it (ADR-0299)", () => {
    // Work to begin asks; a run of its own that the console ended, not heard from, is news.
    expect(notificationWaits("ready")).toBe(false);
    expect(notificationWaits("ready", { asksNothing: true })).toBe(true);
  });

  it("wakes for the end of the work on a task the account follows on purpose, and for no other move (ADR-0234)", () => {
    expect(notificationWaits("moved", { ends: true })).toBe(false);
    expect(notificationWaits("moved", { ends: false })).toBe(true);
    // What else a follower is told of a task stays news: its changes and its being put away.
    expect(notificationWaits("changed", { ends: true })).toBe(true);
    expect(notificationWaits("archived", { ends: true })).toBe(true);
  });
});

describe("what is kept when a member turns a task's notifications", () => {
  it("is nothing where that is what their settings say, and the turn itself where it is not", () => {
    expect(taskFollowToKeep(true, true)).toBeUndefined();
    expect(taskFollowToKeep(false, false)).toBeUndefined();
    expect(taskFollowToKeep(true, false)).toBe("following");
    expect(taskFollowToKeep(false, true)).toBe("muted");
  });

  it("reads a task as on by what was kept of it, over what the settings say", () => {
    expect(taskTold(undefined, true)).toBe(true);
    expect(taskTold(undefined, false)).toBe(false);
    expect(taskTold("following", false)).toBe(true);
    expect(taskTold("muted", true)).toBe(false);
    // What was kept before the settings changed still holds.
    expect(taskTold("following", true)).toBe(true);
    expect(taskTold("muted", false)).toBe(false);
  });
});

describe("from when a list that opens shows what is new", () => {
  const T1 = "2026-11-24T03:00:00.000Z";
  const T2 = "2026-11-24T03:00:05.000Z";

  it("is the moment this opening read something at", () => {
    expect(unseenSince(undefined, { read: 3, at: T1 })).toBe(T1);
  });

  it("is nothing where it read nothing and no opening before it was left unshown", () => {
    expect(unseenSince(undefined, { read: 0, at: T1 })).toBeUndefined();
  });

  it("stays an earlier opening's, whose rows were never shown: closed and opened again before its answer, or its listing failed", () => {
    // The first opening read three and was let go; the second reads none, and must still show
    // those three as new, which were read at the first's moment.
    const kept = unseenSince(undefined, { read: 3, at: T1 });
    expect(unseenSince(kept, { read: 0, at: T2 })).toBe(T1);
    // And one that reads more meanwhile shows them all: the earlier moment is before them.
    expect(unseenSince(kept, { read: 2, at: T2 })).toBe(T1);
  });
});
