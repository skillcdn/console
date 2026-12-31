import { describe, expect, it } from "vitest";
import {
  accountUseTone,
  inOrder,
  isBeingSetUp,
  isUnheard,
  lengthParts,
  MACHINE_USE_FULL,
  MACHINE_USE_NEAR,
  machineUseTone,
  needsLook,
  reasonMoment,
  shownState,
  shownWork,
  standingCounts,
  whyIdle,
} from "./agent-state.js";
import type { RestAgentWork } from "./schemas.js";

describe("the moment of the reason an agent account stands for", () => {
  const SINCE = "2026-11-23T08:41:00.000Z";

  it("is its own where the reason was said under a state that stayed", () => {
    expect(reasonMoment({ since: SINCE, reasonAt: "2026-11-25T14:12:00.000Z" })).toBe(
      "2026-11-25T14:12:00.000Z",
    );
    // A minute apart is another moment, as the pages show moments to the minute.
    expect(reasonMoment({ since: SINCE, reasonAt: "2026-11-23T08:42:00.000Z" })).toBe(
      "2026-11-23T08:42:00.000Z",
    );
  });

  it("is none where the reason came with its state, the clocks of two machines apart", () => {
    expect(reasonMoment({ since: SINCE, reasonAt: SINCE })).toBeUndefined();
    expect(reasonMoment({ since: SINCE, reasonAt: "2026-11-23T08:41:59.999Z" })).toBeUndefined();
    expect(reasonMoment({ since: SINCE, reasonAt: "2026-11-23T08:40:30.000Z" })).toBeUndefined();
  });

  it("is none where the console keeps no moment for it, or said one that is none", () => {
    expect(reasonMoment({ since: SINCE, reasonAt: null })).toBeUndefined();
    expect(reasonMoment({ since: SINCE, reasonAt: "not a moment" })).toBeUndefined();
    expect(reasonMoment({ since: "not a moment", reasonAt: SINCE })).toBeUndefined();
  });
});

describe("how an agent account is shown to stand", () => {
  const AT = "2026-11-25T14:12:00.000Z";
  const running = {
    state: "running",
    reason: "completed",
    since: "2026-11-23T08:41:00.000Z",
    reasonAt: AT,
    heardAt: AT,
    until: null,
  } as const;

  it("is as the console keeps it, and cut since then while its runner waits to go on (ADR-0321)", () => {
    expect(shownState({ state: null })).toBeUndefined();
    expect(shownState({ state: running })).toEqual(running);
    const cut = { ...running, reason: "was_cut", until: "2026-11-25T14:27:00.000Z" };
    const shown = shownState({ state: cut });
    expect(shown).toEqual({ ...cut, state: "cut", since: AT });
    // The moment it was cut is the state's: no second one is shown beside the reason.
    expect(shown && reasonMoment(shown)).toBeUndefined();
    expect(shownState({ state: { ...cut, reasonAt: null } })?.since).toBe(running.since);
    // Heard from no more, it does not wait.
    expect(shownState({ state: { ...cut, state: "unheard" } })?.state).toBe("unheard");
  });

  describe("by what is under way in its session (ADR-0332)", () => {
    const NOW = Date.parse("2026-11-25T14:20:00.000Z");
    const ago = (seconds: number) => new Date(NOW - seconds * 1_000).toISOString();
    const none: RestAgentWork = {
      turn: null,
      subagents: null,
      lastAt: ago(5),
      turnEndedAt: null,
      endedAt: null,
    };
    const agent = (work: Partial<RestAgentWork>) => ({
      state: running,
      work: { ...none, ...work },
    });
    const word = (work: Partial<RestAgentWork>) => shownState(agent(work))?.state;
    const line = (work: Partial<RestAgentWork>, now = NOW) => shownWork(agent(work), now)?.at;

    it("is at work while a turn or a sub-agent is under way, and free where nothing is", () => {
      expect(word({ turn: { since: ago(600), by: "board" } })).toBe("at_work");
      expect(word({ subagents: { count: 2, since: ago(600) }, turnEndedAt: ago(300) })).toBe(
        "at_work",
      );
      expect(word({})).toBe("free");
    });

    it("is free from the moment the last of its work ended, and its line says so for a minute", () => {
      // Ended a second ago: the word is free at once, and the line that it just finished.
      const ended = { turnEndedAt: ago(1), endedAt: ago(1) };
      expect(word(ended)).toBe("free");
      expect(line(ended)).toBe("ended");
      expect(line(ended, NOW + 58_999)).toBe("ended");
      expect(line(ended, NOW + 59_000)).toBe("free");
      // The console's clock some seconds ahead of the reader's: its work ended just now.
      expect(line(ended, NOW - 5_000)).toBe("ended");
      // Its turn ended a second ago and a sub-agent it started goes on: at work still.
      const left = { turnEndedAt: ago(1), subagents: { count: 1, since: ago(30) } };
      expect(word(left)).toBe("at_work");
      expect(line(left)).toBe("subagents");
      // Ended, then begun again within the minute: at work, and nothing of what ended.
      const again = { turnEndedAt: ago(40), turn: { since: ago(10), by: "board" } };
      expect(word(again)).toBe("at_work");
      expect(line(again)).toBe("turn");
      // Never begun: free, and no line of having finished.
      expect(word({ lastAt: null })).toBe("free");
      expect(line({ lastAt: null })).toBe("free");
    });

    it("says one word to every reader of one answer, whatever their clocks say", () => {
      // The word is read off what the console said and off no clock: a badge, the count over
      // the list and the command, each with a clock of its own, cannot differ.
      const ended = agent({ turnEndedAt: ago(1), endedAt: ago(1) });
      expect(shownState.length).toBe(1);
      expect(standingCounts.length).toBe(1);
      expect(standingCounts([{ person: { status: "active" }, ...ended }])).toMatchObject({
        at_work: 0,
        free: 1,
      });
    });

    it("stands as its runner said where it does not run it, whatever its session was at", () => {
      const work = { ...none, turn: { since: ago(600), by: "board" } };
      expect(shownState({ state: { ...running, state: "stopped" }, work })?.state).toBe("stopped");
      expect(shownState({ state: { ...running, reason: "was_cut" }, work })?.state).toBe("cut");
      expect(shownWork({ state: { ...running, state: "failed" }, work }, NOW)).toBeUndefined();
      expect(shownWork({ state: { ...running, reason: "was_cut" }, work }, NOW)).toBeUndefined();
      expect(shownWork({ state: running }, NOW)).toBeUndefined();
    });

    it("says since when, what began it and with how many sub-agents", () => {
      expect(
        shownWork(
          agent({
            turn: { since: ago(600), by: "board" },
            subagents: { count: 2, since: ago(60) },
          }),
          NOW,
        ),
      ).toEqual({ at: "turn", since: ago(600), by: "board", subagents: 2, quiet: undefined });
      // What a later console says began it is a word this page does not know.
      expect(shownWork(agent({ turn: { since: ago(5), by: "<b>tide</b>" } }), NOW)).toMatchObject({
        by: "other",
        subagents: 0,
      });
      expect(
        shownWork(agent({ subagents: { count: 4, since: ago(900) }, turnEndedAt: ago(300) }), NOW),
      ).toEqual({
        at: "subagents",
        since: ago(900),
        subagents: 4,
        turnEnded: ago(300),
        quiet: undefined,
      });
      expect(shownWork(agent({ endedAt: ago(20), turnEndedAt: ago(20) }), NOW)).toEqual({
        at: "ended",
        since: ago(20),
        turnEnded: ago(20),
      });
      expect(shownWork(agent({ endedAt: ago(90), turnEndedAt: ago(400) }), NOW)).toEqual({
        at: "free",
        since: ago(90),
        turnEnded: ago(400),
      });
    });

    it("says when work was last heard of only after ten minutes of nothing, and of work alone", () => {
      const turn = { since: ago(3_600), by: "board" };
      expect(shownWork(agent({ turn, lastAt: ago(600) }), NOW)).toMatchObject({ quiet: undefined });
      expect(shownWork(agent({ turn, lastAt: ago(601) }), NOW)).toMatchObject({ quiet: ago(601) });
      // Quiet or not, it is at work.
      expect(word({ turn, lastAt: ago(7_200) })).toBe("at_work");
      expect(shownWork(agent({ lastAt: ago(7_200) }), NOW)).not.toHaveProperty("quiet");
    });

    it("counts each account once, under the word its card says, so that the line adds up", () => {
      const person = { status: "active" } as const;
      const at = (state: string, reason: string | null = null) => ({
        ...running,
        state: state as "running",
        reason,
      });
      const turn = { ...none, turn: { since: ago(60), by: "board" } };
      // Its work ended a moment ago: free, as its card says, and not at work for a minute more.
      const ended = { ...none, turnEndedAt: ago(1), endedAt: ago(1) };
      expect(
        standingCounts([
          { person, state: running, work: turn },
          { person, state: running, work: ended },
          { person, state: running, work: none },
          { person, state: running, work: none },
          { person, state: at("running", "was_cut"), work: turn },
          // Its runner runs it, and the console does not know what it is at.
          { person, state: running },
          { person, state: at("failed") },
          { person, state: at("unheard") },
          { person, state: at("stopped", "stop") },
          { person, state: null },
          { person, state: null },
          // This console is to run it: nobody connects a runner of it.
          { person, state: null, place: { works: "cloud", runner: "console", session: null } },
          { person, state: null, place: { works: "machine", runner: "machine", session: null } },
          { person: { status: "deactivated" }, state: running, work: turn },
          { person: { status: "deactivated" }, state: at("failed") },
        ]),
      ).toEqual({
        at_work: 1,
        free: 3,
        running: 1,
        cut: 1,
        look: 2,
        stopped: 1,
        setting_up: 1,
        unset: 3,
        deactivated: 2,
      });
    });

    it("is being set up where this console is to run it and it never began, and not once it is out", () => {
      const place = { works: "cloud", runner: "console", session: null } as const;
      const one = { state: null, place, person: { status: "active" } } as const;
      expect(isBeingSetUp(one)).toBe(true);
      expect(isBeingSetUp({ ...one, person: { status: "deactivated" } })).toBe(false);
      expect(isBeingSetUp({ ...one, state: running })).toBe(false);
      expect(isBeingSetUp({ ...one, place: { ...place, runner: "machine" } })).toBe(false);
    });

    it("needs a look where it does not run, and not where a supervisor stopped it, who knows", () => {
      const at = (state: string, reason: string | null = null) => ({
        state: { ...running, state: state as "running", reason },
      });
      for (const state of ["refused", "failed", "unheard"]) {
        expect(needsLook(at(state)), state).toBe(true);
      }
      expect(needsLook(at("stopped", "stop"))).toBe(false);
      expect(needsLook(at("running", "was_cut"))).toBe(false);
      expect(needsLook({ state: null })).toBe(false);
    });

    it("is not heard from where the console says so, and once stopped by its runner's last word", () => {
      const heardAt = "2026-11-24T03:00:00.000Z";
      const after = (ms: number) => Date.parse(heardAt) + ms;
      const minutes = 60_000;
      expect(isUnheard({ state: "unheard", heardAt }, after(0))).toBe(true);
      expect(isUnheard({ state: "stopped", heardAt }, after(5 * minutes))).toBe(false);
      expect(isUnheard({ state: "stopped", heardAt }, after(6 * minutes))).toBe(true);
      expect(isUnheard({ state: "stopped", heardAt: null }, after(6 * minutes))).toBe(false);
      // Of one that is to run the console says it, and nobody before.
      expect(isUnheard({ state: "running", heardAt }, after(60 * minutes))).toBe(false);
      expect(isUnheard(null)).toBe(false);
    });

    it("does nothing it is asked for while it is stopped, heard from or not, and while it is not heard from", () => {
      const heardAt = "2026-11-24T03:00:00.000Z";
      expect(whyIdle({ state: "stopped", heardAt })).toBe("stopped");
      expect(whyIdle({ state: "stopped", heardAt: new Date().toISOString() })).toBe("stopped");
      expect(whyIdle({ state: "stopped", heardAt: null })).toBe("stopped");
      expect(whyIdle({ state: "unheard", heardAt })).toBe("unheard");
      expect(whyIdle({ state: "running", heardAt })).toBeUndefined();
      expect(whyIdle(null)).toBeUndefined();
    });

    it("stands first in a list where it needs a look, the rest by name, and those that are out last", () => {
      const one = (name: string, state: string | null, status = "active") => ({
        person: { name, login: name.toLowerCase(), handle: name.toLowerCase(), status },
        state: state === null ? null : { ...running, state },
      });
      const list = [
        one("Zoe", "running"),
        one("Abe", "deactivated", "deactivated"),
        one("Yan", "failed"),
        one("bea", "stopped"),
        one("Cleo", null),
        one("Dex", "unheard"),
        one("Old", "failed", "deactivated"),
      ] as unknown as Parameters<typeof inOrder>[0];
      expect(inOrder(list).map((agent) => agent.person.name)).toEqual([
        "Dex",
        "Yan",
        "bea",
        "Cleo",
        "Zoe",
        "Abe",
        "Old",
      ]);
      // What an account is at moves none.
      const works = list.map((agent) => ({ ...agent, work: { ...none, lastAt: ago(1) } }));
      expect(inOrder(works).map((agent) => agent.person.name)).toEqual(
        inOrder(list).map((agent) => agent.person.name),
      );
    });
  });

  it("says a length of time in its two largest parts, and nothing of less than a minute", () => {
    const from = "2026-11-25T14:00:00.000Z";
    const after = (minutes: number) => lengthParts(from, Date.parse(from) + minutes * 60_000);
    expect(after(0.99)).toBeUndefined();
    expect(after(-5)).toBeUndefined();
    expect(lengthParts("no moment", 0)).toBeUndefined();
    expect(after(1)).toEqual({ days: 0, hours: 0, minutes: 1 });
    expect(after(80)).toEqual({ days: 0, hours: 1, minutes: 20 });
    expect(after(3 * 1_440 + 125)).toEqual({ days: 3, hours: 2, minutes: 0 });
  });
});

describe("the tone of a meter of a machine's cores or memory (ADR-0301)", () => {
  it("warns from four fifths in use and says full from nine tenths, and nothing below", () => {
    expect(MACHINE_USE_NEAR).toBe(80);
    expect(MACHINE_USE_FULL).toBe(90);
    expect(machineUseTone(0)).toBeUndefined();
    expect(machineUseTone(0.75)).toBeUndefined();
    expect(machineUseTone(0.8)).toBe("warning");
    expect(machineUseTone(0.89)).toBe("warning");
    expect(machineUseTone(0.9)).toBe("danger");
    expect(machineUseTone(1)).toBe("danger");
  });

  it("reads the share in whole hundredths, as the figure beside the bar says it", () => {
    // 79.6 hundredths are said as 80%, and take the colour of 80%.
    expect(machineUseTone(0.794)).toBeUndefined();
    expect(machineUseTone(0.796)).toBe("warning");
    expect(machineUseTone(0.894)).toBe("warning");
    expect(machineUseTone(0.896)).toBe("danger");
  });

  it("takes none where the share is not known", () => {
    expect(machineUseTone(undefined)).toBeUndefined();
    expect(machineUseTone(Number.NaN)).toBeUndefined();
  });

  it("gives an account's figure the machine's tone only where it uses more than half of the machine (ADR-0350)", () => {
    for (const of of ["work", "memory"] as const) {
      // The machine near its end, and most of it one account's: that account is the one to look at.
      expect(accountUseTone(of, 0.85, 0.75, 0)).toBe("warning");
      expect(accountUseTone(of, 0.95, 0.51, 0)).toBe("danger");
      // Half is not more than half, and an account among several that fill a machine is not it.
      expect(accountUseTone(of, 0.95, 0.5, 0)).toBeUndefined();
      expect(accountUseTone(of, 0.85, 0.3, 0)).toBeUndefined();
      // A machine with room colours nobody, whatever one account's part of it.
      expect(accountUseTone(of, 0.79, 0.78, 0)).toBeUndefined();
      // Nothing known of either is no colour.
      expect(accountUseTone(of, undefined, 0.9, 0)).toBeUndefined();
      expect(accountUseTone(of, 0.95, undefined, 0)).toBeUndefined();
    }
  });

  it("keeps the tone of a figure from an older look only where the machine's own figure has room for it (ADR-0350)", () => {
    for (const of of ["work", "memory"] as const) {
      // 83% of the machine in use, 75% of it found by a newer look in another account: what is
      // left of the machine's figure for this one is 8%, whatever its own look said before.
      expect(accountUseTone(of, 0.83, 0.75, 0.75)).toBeUndefined();
      // Newer looks that found little leave the figure its room: the tone stands.
      expect(accountUseTone(of, 0.95, 0.875, 0.075)).toBe("danger");
      expect(accountUseTone(of, 0.875, 0.75, 0.25)).toBe("warning");
      // An account whose look has no time to go by is not coloured.
      expect(accountUseTone(of, 0.95, 0.9, undefined)).toBeUndefined();
    }
  });

  it("asks room for more than half of the machine for an older figure of work, and for half of the figure alone for memory, which is listed for each that shares it (ADR-0350)", () => {
    // 95% of the cores at work. One account did 60% by its look and stopped, another does 50%
    // since: the 45% that is left is no account's more than half, and the first is at rest.
    expect(accountUseTone("work", 0.95, 0.6, 0.5)).toBeUndefined();
    expect(accountUseTone("work", 0.875, 0.75, 0.375)).toBeUndefined();
    // Memory that an account's processes share is in its figure once for each of them, and in
    // the machine's once at the most: room for more than half of the figure is enough.
    expect(accountUseTone("memory", 0.875, 0.75, 0.375)).toBe("warning");
    // Room for half of it is not.
    expect(accountUseTone("memory", 0.875, 0.75, 0.5)).toBeUndefined();
  });
});
