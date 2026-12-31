import { describe, expect, it } from "vitest";
import { MAKING_STEPS, type OperatorFigures, type OperatorWorkspace } from "../front-door.js";
import { frontEn } from "../i18n/front-en.js";
import { frontKo } from "../i18n/front-ko.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import {
  ClosingForm,
  DeletionPane,
  DeletionUnderWay,
  isShortName,
  MakingSteps,
  OneWordForm,
  OperatorRunners,
  OperatorTroubles,
  OperatorUsage,
  OperatorWorkspaceRows,
  StandingBadge,
  StandingPane,
  slugOf,
} from "./operator.js";
import { formatInstant } from "./ui.js";

// What an operator reads of a workspace (ADR-0367), drawn from its props: how it stands, what it
// holds against what it may, and what goes wrong in it, in numbers.

const NOW = "2031-05-01T08:00:00.000Z";
const workspaceOf = (over: Partial<OperatorWorkspace> = {}): OperatorWorkspace => ({
  id: "0193f2a0-0000-7000-8000-0000000000aa",
  slug: "acme",
  name: "Acme Orchards",
  host: "acme.console.example.com",
  url: "https://acme.console.example.com",
  state: "active",
  making: null,
  takingIn: null,
  closed: null,
  removing: null,
  limits: { mark: "as-it-was", set: "default", known: true, held: { people: 10 }, own: null },
  schema: { version: "0100_made_up", current: true },
  createdAt: NOW,
  lastActiveAt: null,
  ...over,
});
const held = { people: 3, agentAccounts: 0, projects: 0, storedBytes: 0, plugins: 0 };
const figuresOf = (over: Partial<OperatorFigures> = {}): OperatorFigures => ({
  readAt: NOW,
  served: "served",
  held,
  runners: [],
  troubles: [],
  ...over,
});

describe("the workspaces of a deployment", () => {
  const rows = (workspace: OperatorWorkspace, figures?: OperatorFigures) =>
    drawn(
      <OperatorWorkspaceRows
        workspaces={[workspace]}
        figures={new Map(figures === undefined ? [] : [[workspace.slug, figures]])}
        hrefOf={(slug) => `/operator/w/${slug}`}
      />,
    );

  it("are a row each, by the name it gave itself, as text", () => {
    const html = rows(workspaceOf({ name: "<i>Acme</i>" }), figuresOf());
    expect(html).toContain('href="/operator/w/acme">&lt;i&gt;Acme&lt;/i&gt;</a>');
    // One that is well says nothing of itself.
    expect(html).not.toContain("sc-badge");
  });

  it("say what wants looking at: a bound that is near or reached, a stop, an older database", () => {
    const { list, state } = frontEn;
    expect(rows(workspaceOf(), figuresOf({ held: { ...held, people: 9 } }))).toContain(list.near);
    const full = rows(workspaceOf(), figuresOf({ held: { ...held, people: 10 } }));
    expect(full).toContain(list.full);
    expect(full).not.toContain(list.near);
    expect(rows(workspaceOf(), figuresOf({ served: "unreachable", held: null }))).toContain(
      list.notServed,
    );
    expect(rows(workspaceOf({ schema: { version: "0099_x", current: false } }))).toContain(
      list.behind,
    );
    expect(rows(workspaceOf({ state: "suspended" }))).toContain(state.suspended);
    // One that is closed says since when, and that it may be deleted once it may; no number of it is asked.
    const closed = (deletable: boolean) =>
      rows(
        workspaceOf({
          state: "closed",
          lastActiveAt: NOW,
          closed: { since: NOW, deletableAt: "2031-05-31T08:00:00.000Z", deletable },
        }),
        figuresOf({ held: { ...held, people: 10 } }),
      );
    expect(closed(false)).toContain(`>${state.closed}</span>`);
    expect(closed(false)).toMatch(new RegExp(`${list.closed} <time[^>]*dateTime="${NOW}"`));
    expect(closed(false)).not.toContain(list.lastActive);
    expect(closed(false)).not.toContain(list.deletable);
    expect(closed(false)).not.toContain(list.full);
    expect(closed(true)).toContain(list.deletable);
    const stopped = { step: "schema", stopped: true, why: "no room", invited: false };
    expect(rows(workspaceOf({ state: "making", making: stopped }))).toContain(list.stopped);
    // A deletion that stopped waits for an operator as a making does; one under way does not.
    const removed = (is: boolean) =>
      rows(workspaceOf({ state: "deleting", removing: { stopped: is, why: null } }));
    expect(removed(true)).toContain(list.stopped);
    expect(removed(false)).toContain(state.deleting);
    expect(removed(false)).not.toContain(list.stopped);
    // One that is taken in at the server stopped at nothing a page could go on with.
    const taken = rows(workspaceOf({ state: "making", takingIn: "admin workspace adopt acme" }));
    expect(taken).toContain(frontEn.one.takingIn.title);
    expect(taken).not.toContain(state.making);
    expect(taken).not.toContain(list.stopped);
  });
});

describe("a workspace's numbers", () => {
  it("are said beside its bounds, or that they could not be read, with what stops it", () => {
    const { usage, served } = frontEn.one;
    const read = drawn(<OperatorUsage workspace={workspaceOf()} figures={figuresOf()} />);
    expect(read).not.toContain(usage.unread);
    const unread = drawn(
      <OperatorUsage
        workspace={workspaceOf()}
        figures={figuresOf({ served: "unreachable", held: null })}
      />,
    );
    expect(unread).toContain(usage.unread);
    expect(unread).toContain(served.unreachable);
  });

  it("say of what is full where the reader gives it more room, and send nobody to whoever runs the console", () => {
    const { settings } = ENGLISH.messages;
    const workspace = workspaceOf({
      limits: {
        mark: "as-it-was",
        set: "default",
        known: true,
        held: { people: 3, storedBytes: 5 },
        own: null,
      },
    });
    const usage = (figures: OperatorFigures) =>
      drawn(<OperatorUsage workspace={workspace} figures={figures} />);
    const full = usage(figuresOf({ held: { ...held, storedBytes: 5 } }));
    expect(full.split(frontEn.one.usage.full)).toHaveLength(2);
    expect(full).not.toContain(settings.usage.fullNote);
    expect(full).not.toContain(settings.usage.fullKeptNote);
    expect(usage(figuresOf({ held: { ...held, people: 1 } }))).not.toContain(
      frontEn.one.usage.full,
    );
  });

  it("name a kind of trouble and a runner's version by their words, and one of a later server by its own name", () => {
    const troubles = [
      { kind: "runs_failed", count: 3 },
      { kind: "of_a_later_server", count: 1 },
    ];
    const html = drawnIn(KOREAN, <OperatorTroubles figures={figuresOf({ troubles })} />);
    expect(html).toContain("of_a_later_server");
    expect(html).not.toContain("runs_failed");
    const runners = [
      { version: "0.9.0", count: 2, heard: 1 },
      { version: "other", count: 1, heard: 0 },
    ];
    const drawnRunners = drawnIn(KOREAN, <OperatorRunners figures={figuresOf({ runners })} />);
    expect(drawnRunners).toContain("0.9.0");
    expect(drawnRunners).toContain(frontKo.one.runners.other);
  });
});

describe("a making", () => {
  it("is at one step, and says why it stopped there to an operator", () => {
    const html = drawn(
      <MakingSteps
        making={{ step: "schema", stopped: true, why: "the server closed the connection" }}
        goOn={<button type="button">go on</button>}
      />,
    );
    expect(html.match(/sc-step-done/g)).toHaveLength(MAKING_STEPS.indexOf("schema"));
    expect(html).toContain("the server closed the connection");
    expect(html).toContain(frontEn.one.making.stoppedBody);
    // Its heading says so too: one that stopped is not said to be under way.
    expect(html).toContain(`>${frontEn.list.stopped}</h`);
    expect(html).not.toContain(`>${frontEn.one.making.title}</h`);
    const goesOn = drawn(
      <MakingSteps
        making={{ step: null, stopped: false }}
        goOn={<button type="button">x</button>}
      />,
    );
    expect(goesOn).not.toContain("<button");
    expect(goesOn).toContain(`>${frontEn.one.making.title}</h`);
  });
});

describe("a workspace that stopped half-way", () => {
  it("is said to have stopped, in words that hold for its making and for its end", () => {
    for (const over of [
      { state: "making", making: { step: "schema", stopped: true, why: null, invited: false } },
      { state: "deleting", removing: { stopped: true, why: null } },
    ] as const) {
      const badge = <StandingBadge workspace={workspaceOf(over)} />;
      expect(drawn(badge)).toContain(frontEn.list.stopped);
      // Not a word of making in it: one that is being taken away is not being made.
      expect(drawnIn(KOREAN, badge)).toContain(">도중에 멈춤<");
    }
  });
});

describe("a workspace that is closed, and deleted", () => {
  it("is closed by its short name, and the button waits for it", () => {
    const { close } = frontEn.one.standing;
    const html = drawn(<ClosingForm slug="acme" busy={false} onSubmit={nothing} />);
    // As a hint, as it is typed: a label is set in capitals, and ACME is not its name.
    expect(html).toMatch(new RegExp(`<label[^>]*>${frontEn.one.facts.slug}</label>`));
    expect(html).toContain(close.confirm("acme"));
    expect(html).toContain(close.body);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>[^<]*Close/);
    const korean = drawnIn(KOREAN, <ClosingForm slug="acme" busy={false} onSubmit={nothing} />);
    expect(korean).toContain(frontKo.one.standing.close.confirm("acme"));
  });

  it("is deleted by the command at the server alone: from when, or now, and never by a button", () => {
    const { deletion } = frontEn.one;
    const words = "admin workspace delete acme --confirm acme";
    const at = "2031-05-31T08:00:00.000Z";
    const pane = (closed: OperatorWorkspace["closed"]) =>
      drawn(<DeletionPane workspace={{ slug: "acme", closed }} />);
    const later = pane({ since: NOW, deletableAt: at, deletable: false });
    expect(later).toContain(deletion.from(formatInstant(at, "en")));
    const now = pane({ since: NOW, deletableAt: at, deletable: true });
    expect(now).toContain(deletion.now);
    expect(pane(null)).toContain(deletion.unmade);
    for (const one of [later, now, pane(null)]) {
      expect(one).toContain(`>${words}</pre>`);
      // The one button takes the command along.
      expect(one.match(/<button[^>]*>[^<]*/g)).toEqual([expect.stringMatching(/>Copy$/)]);
    }
  });

  it("goes on at the server, or says what stopped it and the command that goes on", () => {
    const { deletion } = frontEn.one;
    const way = (removing: { stopped: boolean; why: string | null }) =>
      drawn(<DeletionUnderWay slug="acme" removing={removing} />);
    expect(way({ stopped: false, why: null })).toContain(deletion.goingBody);
    expect(way({ stopped: false, why: null })).not.toContain("admin workspace delete");
    const stopped = way({ stopped: true, why: "<b>no answer</b>" });
    expect(stopped).toContain("&lt;b&gt;no answer&lt;/b&gt;");
    expect(stopped).toContain("admin workspace delete acme --confirm acme");
    expect(stopped).not.toContain(deletion.goingBody);
    expect(stopped.match(/<button[^>]*>[^<]*/g)).toEqual([expect.stringMatching(/>Copy$/)]);
  });

  it("is suspended by one button, and opened again by the other, one that is closed as well", () => {
    const { suspend, resume, closed } = frontEn.one.standing;
    const pane = (state: "active" | "suspended" | "closed") =>
      drawn(<StandingPane name="Acme" state={state} busy={false} onSubmit={nothing} />);
    expect(pane("active")).toContain(suspend.submit);
    expect(pane("active")).not.toContain(resume.submit);
    expect(pane("suspended")).toContain(resume.submit);
    expect(pane("suspended")).not.toContain(suspend.submit);
    expect(pane("closed")).toContain(closed.title);
    expect(pane("closed")).toContain(closed.submit);
    expect(pane("closed")).not.toContain(suspend.submit);
  });
});

describe("a form of one word", () => {
  it("says what it did in a region that was there before", () => {
    const form = (done?: string) =>
      drawn(
        <OneWordForm
          title="Change its name"
          body="What its people see."
          label="New name"
          submit="Change"
          atMost={100}
          busy={false}
          done={done}
          onSubmit={nothing}
        />,
      );
    expect(form()).toContain('<div role="status"></div>');
    const said = form("The name is changed.");
    expect(said.match(/role="status"/g)).toHaveLength(1);
    expect(said).toMatch(/<div role="status"><div class="sc-callout[^>]*>.*The name is changed\./);
  });
});

describe("a short name", () => {
  it("is made of a name where its letters allow one", () => {
    expect(slugOf("Harbor & Lab")).toBe("harbor-lab");
    expect(slugOf("Café Über")).toBe("cafe-uber");
    expect(slugOf("한빛")).toBe("");
    expect(slugOf(`${"a".repeat(39)} b`)).toBe("a".repeat(39));
    expect(["a", "a-b", "1a"].every(isShortName)).toBe(true);
    expect(["", "-a", "a-", "A", "a.b", "a".repeat(41)].some(isShortName)).toBe(false);
  });
});
