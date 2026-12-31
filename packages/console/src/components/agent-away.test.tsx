import { describe, expect, it } from "vitest";
import type { RestAgent, RestAgentSession } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing, textOf } from "../testing/drawing.js";
import { ALICE, agentAccount, aRunner, aSession, aStanding, WHEN } from "../testing/fixtures.js";
import {
  AgentBeingSetUp,
  AgentControls,
  AgentSessionList,
  AgentUsage,
  AgentUsageFact,
  SessionToolCalls,
} from "./agent-page.js";
import { AgentAccountCounts, AgentAccountList } from "./agents.js";

// What the pages say of an agent account whose product works in its provider's cloud (ADR-0391):
// what nobody told is said as that, and nothing of a machine it is not on is shown.

const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");
const away = (over: Partial<RestAgent> = {}): RestAgent => ({
  person: agentAccount(),
  manager: ALICE,
  supervised: true,
  state: aStanding("running", "started"),
  runner: aRunner({ machine: { name: "console", os: "hosted", user: "runner" } }),
  place: { works: "cloud", runner: "console", session: null },
  ...over,
});

describe("an account that works in its product's cloud, among the accounts", () => {
  const card = (agent: RestAgent) => drawn(<AgentAccountList agents={[agent]} />);

  it("says where it works, and that its allowance is not known", () => {
    const page = readOf(card(away()));
    expect(page).toContain("Works In its product's cloud, run by this console");
    expect(page).toContain("Usage Not known");
    expect(readOf(drawnIn(KOREAN, <AgentAccountList agents={[away()]} />))).toContain(
      "일하는 곳 제품의 클라우드 (이 콘솔이 실행)",
    );
  });

  it("says of one that never began that it is being set up, and neither a runner nor an allowance", () => {
    const begins = away({
      state: null,
      runner: null,
      person: { ...agentAccount(), invited: true },
    });
    const page = readOf(card(begins));
    expect(page).toContain("Being set up");
    expect(page).toContain("It has not begun in its product's cloud yet.");
    expect(page).not.toMatch(/runner|Usage|Invited|Not set up/);
    // The line over a list names it as its card does.
    const counts = <AgentAccountCounts agents={[away(), begins]} />;
    expect(readOf(drawn(counts))).toContain("Being set up 1");
    expect(drawn(<AgentAccountCounts agents={[begins, begins]} />)).toBe("");
    // On a machine there is a runner to connect, and it is said as before.
    const place = { works: "machine", runner: "machine", session: null } as const;
    expect(readOf(card(away({ state: null, runner: null, place })))).toContain("Not set up");
  });

  it("names the step that is next at the head of its page, with the way to it", () => {
    const head = (waits?: string | null) =>
      drawn(<AgentBeingSetUp waits={waits} href="/agents/mira/cloud" />);
    expect(readOf(head("sign_in"))).toContain("The next step is the sign-in of its product.");
    expect(readOf(head("place"))).toContain("The next step is its desk and the place it works at.");
    // What is no step of a person's, what a later console says, and what is not read yet.
    for (const waits of ["room", "toString", null, undefined]) {
      expect(readOf(head(waits)), String(waits)).toContain("It has not begun");
    }
    expect(head("sign_in")).toContain('<a href="/agents/mira/cloud">Go on with setting it up</a>');
    // On the page of the steps itself there is nowhere to go.
    expect(drawn(<AgentBeingSetUp waits="sign_in" />)).not.toContain("<a ");
  });

  it("says a window its product did tell, whoever told it", () => {
    const usage = [{ name: "weekly", used: 0.4, resetsAt: null, at: new Date().toISOString() }];
    const page = readOf(card(away({ usage })));
    expect(page).toContain("40%");
    expect(page).not.toContain("Usage Not known");
  });

  it("says neither of an account on a machine, whose next turn tells its allowance", () => {
    const page = readOf(
      card(
        away({
          runner: aRunner(),
          place: { works: "machine", runner: "machine", session: null },
        }),
      ),
    );
    expect(page).not.toContain("Works");
    expect(page).not.toContain("Not known");
    // Nor to whoever does not read its runner: they are told nothing they could not know.
    expect(readOf(card(away({ runner: null, place: undefined })))).not.toContain("Not known");
  });
});

describe("a window of an allowance", () => {
  it("whose share its product did not say is not known, and no meter without a figure", () => {
    const page = readOf(
      drawn(<AgentUsage usage={[{ name: "weekly", used: null, resetsAt: null, at: WHEN }]} />),
    );
    expect(page).toContain("Not known");
    expect(drawn(<AgentUsageFact usage={[]} />)).toBe("");
  });
});

describe("a session of a product that works in its cloud", () => {
  const session = (over: Partial<RestAgentSession> = {}) => aSession(over);

  it("names the console in a machine's place, where the console ran it", () => {
    const list = (one: RestAgentSession) =>
      readOf(drawn(<AgentSessionList sessions={[one]} href={() => "/s"} />));
    expect(list(session({ machine: { name: "console", os: "hosted", user: "runner" } }))).toContain(
      "at the console",
    );
    expect(list(session({ machine: { name: "console", os: "Linux", user: "mira" } }))).toContain(
      " · console",
    );
  });

  it("says over its events what of the tool calls it cannot hold, and nothing where it holds each", () => {
    const said = (tools: "reported" | "unsaid" | undefined) => {
      const { product } = session();
      return <SessionToolCalls session={session({ product: { ...product, tools } })} />;
    };
    expect(drawn(said(undefined))).toBe("");
    expect(drawn(said("unsaid"))).toContain("does not say which tools were called");
    expect(drawn(said("reported"))).toContain("once the turn they were made in has ended");
    expect(drawnIn(KOREAN, said("unsaid"))).toContain("알려 주지 않아");
    expect(drawnIn(KOREAN, said("reported"))).toContain("턴이 끝난 뒤에");
  });

  it("says with the stop that a turn at work there is not ended from here", () => {
    const controls = (of: boolean) =>
      drawn(<AgentControls state="running" onSend={nothing} away={of} />);
    expect(controls(true)).toContain("is not ended from here");
    expect(controls(false)).not.toContain("is not ended from here");
  });
});
