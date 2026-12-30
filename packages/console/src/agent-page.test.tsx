import { describe, expect, it } from "vitest";
import { AgentsNeedingYou, AgentUnread, agentViewOf } from "./agent-page.js";
import { ApiError } from "./client.js";
import { en } from "./i18n/en.js";
import { KOREAN } from "./i18n/index.js";
import { drawn, drawnIn } from "./testing/drawing.js";
import { ALICE, agentAccount, aStanding, BOB, idOf } from "./testing/fixtures.js";

/** An agent account no runner has spoken for. */
const UNHEARD = { state: null, runner: null };

describe("the agent accounts (ADR-0084)", () => {
  it("shows an account's work to whoever sees it, and the rest of its page to its supervisors alone", () => {
    // The picture and the names of the secrets are on the settings, which a supervisor reads.
    for (const tab of ["live", "sessions", "turns", "settings", "cloud"] as const) {
      expect(agentViewOf(tab, true)).toBe(tab);
    }
    expect(agentViewOf("cloud", false)).toBe("closed");
    expect(agentViewOf("sessions", false)).toBe("closed");
    expect(agentViewOf("turns", false)).toBe("closed");
    expect(agentViewOf("settings", false)).toBe("closed");
    expect(agentViewOf("work", false)).toBe("work");
    expect(agentViewOf("work", true)).toBe("work");
    // The page itself, opened by whoever only sees the account, is its work: what they may read.
    expect(agentViewOf("live", false)).toBe("work");
  });
});

describe("the place of an account's page that has nothing to show", () => {
  it("says that there is no such account only where the console said so", () => {
    const gone = drawn(
      <AgentUnread failure={new ApiError(404, "agent.not_found", "The agent was not found.")} />,
    );
    expect(gone).toContain(en.agents.page.notFound.title);
    expect(gone).not.toContain(en.agents.page.live.couldNotLoad);
    expect(gone).toContain('href="/agents"');
  });

  it.each([
    ["the console failed", new ApiError(500, "internal", "The console failed.")],
    ["it is not the reader's to see", new ApiError(403, "auth.forbidden", "Not allowed.")],
    ["nothing answered", new ApiError(0, "network", "The server could not be reached.")],
    ["the page itself failed", new TypeError("Failed to fetch")],
  ])("says that it could not be read, and never that it is gone, where %s", (_, failure) => {
    const unread = drawn(<AgentUnread failure={failure} />);
    expect(unread).toContain(en.agents.page.live.couldNotLoad);
    expect(unread).not.toContain(en.agents.page.notFound.title);
    expect(unread).toContain('href="/agents"');
  });
});

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  /** Someone who manages nobody here. */
  const STRANGER = idOf("c");
  const mira = agentAccount();
  const standing = aStanding;

  it("puts the agents that report to a person and are not running on that person's plate", () => {
    const agents = [
      {
        person: mira,
        manager: ALICE,
        supervised: true,
        ...UNHEARD,
        state: standing("refused", "model_refused"),
      },
      {
        person: { ...mira, id: BOB.id, handle: "dex", name: "Dex" },
        manager: ALICE,
        supervised: true,
        ...UNHEARD,
        state: standing("running", "started"),
      },
      {
        person: { ...mira, id: STRANGER, handle: "noor", name: "Noor" },
        manager: BOB,
        supervised: true,
        ...UNHEARD,
        state: standing("failed", "crashed"),
      },
      {
        person: { ...mira, id: idOf("a"), handle: "new", name: "Newcomer" },
        manager: ALICE,
        supervised: true,
        ...UNHEARD,
      },
      {
        person: { ...mira, id: idOf("b"), handle: "rest", name: "Resting" },
        manager: ALICE,
        supervised: true,
        ...UNHEARD,
        state: standing("stopped", "stop"),
      },
    ];
    const seen = drawn(<AgentsNeedingYou agents={agents} me={ALICE.id} />);
    expect(seen).toContain("Agents that need you");
    expect(seen).toContain('href="/agents/mira"');
    expect(seen).toContain(">Refused<");
    // One that runs, one that reports to someone else, one no runner said anything of yet, and
    // one a supervisor stopped.
    expect(seen).not.toContain("Dex");
    expect(seen).not.toContain("Noor");
    expect(seen).not.toContain("Newcomer");
    expect(seen).not.toContain("Resting");
    expect(drawn(<AgentsNeedingYou agents={agents} me={STRANGER} />)).toBe("");
    expect(drawn(<AgentsNeedingYou agents={agents} me={undefined} />)).toBe("");
    const korean = drawnIn(KOREAN, <AgentsNeedingYou agents={agents} me={ALICE.id} />);
    expect(korean).not.toContain("Agents that need you");
    expect(korean).not.toContain(">Refused<");
  });
});
