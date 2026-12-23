import { describe, expect, it } from "vitest";
import {
  MACHINE_USE_FULL,
  MACHINE_USE_NEAR,
  machineUseTone,
  reasonMoment,
  shownState,
} from "./agent-state.js";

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

  it("is as the console keeps it, and waits since it was cut while its runner waits to go on (ADR-0321)", () => {
    expect(shownState(running)).toEqual(running);
    const cut = { ...running, reason: "was_cut", until: "2026-11-25T14:27:00.000Z" };
    expect(shownState(cut)).toEqual({ ...cut, state: "waiting", since: AT });
    // The moment it was cut is the state's: no second one is shown beside the reason.
    expect(reasonMoment(shownState(cut))).toBeUndefined();
    expect(shownState({ ...cut, reasonAt: null }).since).toBe(running.since);
    // Heard from no more, it does not wait.
    expect(shownState({ ...cut, state: "unheard" }).state).toBe("unheard");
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
});
