import { describe, expect, it } from "vitest";
import type { RestAgent, RestPerson } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, agentAccount, aStanding, BOB, idOf, person } from "../testing/fixtures.js";
import { AgentStateBadge, AgentUsage } from "./agent-page.js";
import {
  AgentAccountForm,
  AgentAccountList,
  AgentPictureSave,
  agentAccountGroups,
  memberSignedInAs,
  suggestLogin,
} from "./agents.js";

/** An agent account no runner has spoken for. */
const UNHEARD = { state: null, runner: null };

describe("the agent accounts (ADR-0084)", () => {
  const parts = {
    set: 1,
    palette: 0,
    ground: 0,
    form: 1,
    material: 0,
    accent: 0,
    vein: 7,
  };
  const mira = agentAccount({
    login: "mira@acme.example",
    title: "Release engineer",
    avatarParts: parts,
    invited: true,
  });

  it("lists each with who it is, how it stands, what it is doing now and whom it reports to", () => {
    const seen = drawn(
      <AgentAccountList
        agents={[{ person: mira, manager: ALICE, supervised: false, ...UNHEARD }]}
      />,
    );
    expect(seen).toContain("Mira");
    expect(seen).toContain('<span class="sc-person-card-title">Release engineer</span>');
    expect(seen).toContain('<span class="sc-person-card-note">@mira</span>');
    // What is kept of the account, the login it signs in with among it, is said on its page.
    expect(seen).not.toContain("mira@acme.example");
    expect(seen).toContain(">Invited<");
    expect(seen).toContain("<dt>Now</dt>");
    expect(seen).toContain("Nobody has signed in with it yet.");
    expect(seen).toMatch(/<dt>Manager<\/dt><dd><span class="sc-person"[^>]*>.*?Alice Example/);
    // Whoever looks is not told that they are the manager of what reports to them.
    expect(
      drawn(
        <AgentAccountList
          agents={[{ person: mira, manager: ALICE, supervised: true, ...UNHEARD }]}
          me={ALICE}
        />,
      ),
    ).not.toContain("<dt>Manager</dt>");
    // How it stands, why and since when, and what it runs, where its runner has said.
    const running = drawn(
      <AgentAccountList
        agents={[
          {
            person: { ...mira, invited: undefined },
            manager: ALICE,
            supervised: true,
            state: {
              state: "stopped",
              reason: "stop",
              since: "2026-11-10T09:00:00.000Z",
              reasonAt: null,
              heardAt: "2026-11-10T09:00:30.000Z",
              until: null,
            },
            runner: {
              delivered: 3,
              latest: 3,
              session: null,
              machine: { name: "studio-2", os: "Darwin 25.1.0", user: "mira" },
              runner: "0.5.0",
              product: { driver: "claude", name: "Claude Code", version: "2.1.321", tried: true },
              offers: null,
              running: { model: "opus", effort: null },
              settings: { model: null, effort: null },
            },
          },
        ]}
        href={() => "/agents/mira"}
      />,
    );
    expect(running).toContain(">Stopped<");
    // The moment under the reason is said with the state's word: it is since when the account
    // stands so, and never reads as when the reason was said. One the console keeps no moment
    // for is shown with none.
    expect(running).toContain(
      '<span>a supervisor stopped it</span><span class="sc-muted">stopped since <time',
    );
    // A reason said later, under a state that stayed, has its own moment beside it; the state
    // keeps its own under it. In Korean the state's word follows its moment.
    const later = {
      person: { ...mira, invited: undefined },
      manager: ALICE,
      supervised: true,
      runner: null,
      state: {
        state: "running" as const,
        reason: "reset",
        since: "2026-11-08T08:41:00.000Z",
        reasonAt: "2026-11-10T14:12:00.000Z",
        heardAt: "2026-11-10T14:12:30.000Z",
        until: null,
      },
    };
    const reset = drawn(<AgentAccountList agents={[later]} />);
    expect(reset).toMatch(
      /<span>it began a new conversation<span class="sc-muted"> \(<time class="sc-time" dateTime="2026-11-10T14:12:00\.000Z"[^>]*>[^<]+<\/time>\)<\/span><\/span><span class="sc-muted">running since <time class="sc-time" dateTime="2026-11-08T08:41:00\.000Z"/,
    );
    expect(drawnIn(KOREAN, <AgentAccountList agents={[later]} />)).toMatch(
      /새 대화를 시작했습니다<span class="sc-muted"> \(<time[^>]*dateTime="2026-11-10T14:12:00\.000Z"[^>]*>[^<]+<\/time>\)<\/span><\/span><span class="sc-muted"><time[^>]*dateTime="2026-11-08T08:41:00\.000Z"[^>]*>[^<]+<\/time>부터 실행 중/,
    );
    // A reason that came with its state, within the minute, is of the state's moment: one
    // moment is shown, the state's.
    const together = drawn(
      <AgentAccountList
        agents={[
          {
            ...later,
            state: {
              state: "failed",
              reason: "usage_limit",
              since: "2026-11-10T14:12:00.000Z",
              reasonAt: "2026-11-10T14:12:02.000Z",
              heardAt: null,
              until: "2026-11-10T19:00:00.000Z",
            },
          },
        ]}
      />,
    );
    expect(together).toContain(
      '<span>its product&#x27;s usage limit is reached</span><span class="sc-muted">failed since <time',
    );
    expect(together.match(/<time /g)).toHaveLength(2);
    // Which window the limit stands in, where its product said which (ADR-0232): the card and
    // the badge's title say it by the name the usage below shows it under.
    const limited: RestAgent = {
      ...later,
      state: {
        state: "failed",
        reason: "usage_limit",
        since: "2026-11-10T14:12:00.000Z",
        reasonAt: null,
        heardAt: null,
        until: "2026-11-10T19:00:00.000Z",
      },
      usage: [
        {
          name: "5-hour",
          used: 1,
          resetsAt: "2026-11-10T19:00:00.000Z",
          at: "2026-11-10T14:11:58.000Z",
        },
        {
          name: "weekly",
          used: 0.4,
          resetsAt: "2026-11-14T05:00:00.000Z",
          at: "2026-11-10T14:11:58.000Z",
        },
      ],
    };
    const inWindow = drawn(
      <AgentAccountList agents={[limited]} now={Date.parse("2026-11-10T15:00:00.000Z")} />,
    );
    expect(inWindow).toContain("<span>its product&#x27;s usage limit is reached (5 hours)</span>");
    expect(inWindow).toContain('title="its product&#x27;s usage limit is reached (5 hours)"');
    expect(
      drawnIn(KOREAN, <AgentStateBadge state={limited.state} usage={limited.usage} full />),
    ).toContain(" · 제품의 사용량 한도에 닿았습니다 (5시간)");
    expect(running).toContain("<dt>Runs</dt><dd>Claude Code 2.1.321 · opus</dd>");
    expect(running).toContain('<a class="sc-agent-card-link" href="/agents/mira">Mira</a>');
    expect(seen).toContain(
      '<img class="sc-avatar-drawn sc-avatar sc-avatar-lg" src="data:image/png;base64,',
    );
    // The list offers nothing to do: an account's picture is saved on its own page (ADR-0084).
    expect(seen).not.toContain("<button");
    const supervised = drawn(
      <AgentAccountList
        agents={[
          { person: { ...mira, invited: undefined }, manager: null, supervised: true, ...UNHEARD },
          {
            person: { ...mira, id: BOB.id, handle: "dex", status: "deactivated" },
            manager: ALICE,
            supervised: true,
            ...UNHEARD,
          },
        ]}
      />,
    );
    expect(supervised).toContain("Not shown to you");
    expect(supervised).toContain(">Deactivated<");
    // Signed in and with no runner yet, an account says so; one that is out says only that.
    expect(supervised).toContain(">Not set up<");
    expect(supervised).toContain("No runner has been heard from yet");
    expect(supervised).not.toContain(">Invited<");
    expect(drawn(<AgentAccountList agents={[]} empty={<p>none</p>} />)).toBe("<p>none</p>");
  });

  it("groups the accounts as the agents' page lists them: the ones managed, and the others for an administrator", () => {
    const ines: RestPerson = {
      ...mira,
      id: idOf("a"),
      handle: "ines",
    };
    const people = [ALICE, BOB, mira, { ...ines, managerId: BOB.id }];
    const accounts = [
      { person: mira, manager: ALICE, supervised: true, ...UNHEARD },
      { person: { ...ines, managerId: BOB.id }, manager: BOB, supervised: true, ...UNHEARD },
    ];
    // An administrator supervises every account: which they manage is the reporting line's to say.
    const administrator = agentAccountGroups(accounts, { ...ALICE, role: "admin" }, people);
    expect(administrator.managed.map((one) => one.person.handle)).toEqual(["mira"]);
    expect(administrator.others.map((one) => one.person.handle)).toEqual(["ines"]);
    // An account whose manager reports to them is theirs too.
    const above = agentAccountGroups(
      accounts,
      { ...ALICE, role: "admin" },
      people.map((one) => (one.id === BOB.id ? { ...one, managerId: ALICE.id } : one)),
    );
    expect(above.managed.map((one) => one.person.handle)).toEqual(["mira", "ines"]);
    expect(above.others).toEqual([]);
    // Anyone else is listed what the console said is theirs, and nothing of the rest.
    const member = agentAccountGroups(
      [
        { person: mira, manager: ALICE, supervised: false, ...UNHEARD },
        { person: ines, manager: BOB, supervised: true, ...UNHEARD },
      ],
      { ...BOB, role: "member" },
      people,
    );
    expect(member.managed.map((one) => one.person.handle)).toEqual(["ines"]);
    expect(member.others).toEqual([]);
    expect(agentAccountGroups(accounts, undefined, people).others).toEqual([]);
  });

  it("offers an account's picture as a file, with its face and what the file is for", () => {
    const seen = drawn(<AgentPictureSave person={mira} />);
    expect(seen).toContain(
      '<img class="sc-avatar-drawn sc-avatar sc-avatar-lg" src="data:image/png;base64,',
    );
    expect(seen).toContain(">Download its profile picture (PNG)<");
    expect(seen).toContain("A PNG of 1024 pixels a side");
    expect(drawn(<AgentPictureSave person={{ ...mira, avatarParts: null }} />)).toBe("");
  });

  it("proposes the login an account signs in with from its handle and what the provider admits", () => {
    const google = {
      key: "google" as const,
      label: "Google",
      admits: { organization: null, domains: ["acme.example", "acme.test"] },
    };
    const gh = {
      key: "gh" as const,
      label: "GitHub",
      admits: { organization: "Acme", domains: [] },
    };
    expect(suggestLogin("mira", google)).toBe("mira@acme.example");
    expect(suggestLogin("mira", gh)).toBe("acme-mira");
    // Nothing where the deployment names neither: the administrator writes the login.
    for (const provider of [gh, google]) {
      const nobody = { ...provider, admits: { organization: null, domains: [] } };
      expect(suggestLogin("mira", nobody)).toBe("");
    }
    expect(suggestLogin("", google)).toBe("");
    expect(suggestLogin("mira", undefined)).toBe("");
  });

  it("finds the member a login would make the agent account, whom the form asks about first (ADR-0104)", () => {
    const flora = person({ id: `${BOB.id.slice(0, -1)}9`, login: "Flora@acme.example" });
    const agent = agentAccount({ id: `${BOB.id.slice(0, -1)}8`, managerId: null, name: null });
    const people = [ALICE, BOB, flora, agent];
    // As the hosts compare logins, without regard to case, and at the provider the login is of.
    expect(memberSignedInAs(people, "gh", " BOB ")).toBe(BOB);
    expect(memberSignedInAs(people, "google", "flora@acme.example")).toBe(flora);
    expect(memberSignedInAs(people, "google", "bob")).toBeUndefined();
    // Nobody for a login nobody has, for one that is an agent account's already, and for an
    // administrator's: the console refuses those two in words of its own.
    expect(memberSignedInAs(people, "gh", "acme-vesta")).toBeUndefined();
    expect(memberSignedInAs(people, "gh", "acme-mira")).toBeUndefined();
    expect(memberSignedInAs(people, "gh", "alice")).toBeUndefined();
    expect(memberSignedInAs(people, undefined, "bob")).toBeUndefined();
    expect(memberSignedInAs(people, "gh", "")).toBeUndefined();
  });

  it("is added from a form in three parts: who it is, the account it signs in with, whom it reports to", () => {
    const form = drawn(
      <AgentAccountForm
        proposals={[
          { seed: "s-1", name: "Mira", handle: "mira", avatarParts: parts },
          { seed: "s-2", name: "Juno", handle: "juno", avatarParts: { ...parts, palette: 1 } },
        ]}
        onRoll={nothing}
        providers={[
          { key: "google", label: "Google", admits: { organization: null, domains: [] } },
          { key: "gh", label: "GitHub", admits: { organization: null, domains: [] } },
        ]}
        people={[ALICE, BOB]}
        me={ALICE}
        onSubmit={nothing}
        onCancel={nothing}
      />,
    );
    expect(form).toContain("Choose a persona");
    expect(form.match(/class="sc-agent-proposal"/g)).toHaveLength(2);
    expect(form).toContain(">@mira<");
    // The way to roll them again stands beside the part's title, over the proposals.
    expect(form).toMatch(
      /<div class="sc-section-head"><h2 class="sc-section-title">[^<]+<\/h2><button[^>]*>Roll again<\/button><\/div>/,
    );
    expect(form).not.toMatch(/sc-agent-proposal-row">[\s\S]*?Roll again[\s\S]*?<\/fieldset>/);
    // Whoever makes it is its manager, unless another is chosen.
    expect(form).toMatch(/sc-picker-chosen[\s\S]*?Alice Example/);
    // Three parts, each under its heading.
    expect(form.match(/<section class="sc-form-part" aria-label="([^"]+)"/g)).toEqual([
      '<section class="sc-form-part" aria-label="Who it is"',
      '<section class="sc-form-part" aria-label="The account it signs in with"',
      '<section class="sc-form-part" aria-label="Whom it reports to"',
    ]);
    // It names no project (ADR-0181): an account is made in none, and a private one lists it
    // later, as any member.
    expect(form).not.toMatch(/Starts in|where it starts|the project chosen/);
    expect(form).toContain("A private project adds it as it adds any member.");
    // The account it signs in with is the one thing to get right: the form says what kind of
    // name it is, and that the account has to be there before the machine is set up. Who makes
    // it at the provider, and what a provider's terms ask, it does not say (ADR-0094).
    expect(form).toContain(">Signs in through<");
    expect(form).toContain(">Google Workspace address<");
    expect(form).toContain('placeholder="mira@acme.example"');
    expect(form).toContain(
      "Write the account it signs in with at Google. It need not be there yet: it has to be before its machine is set up.",
    );
    expect(form).not.toMatch(/a person makes|a person registers|terms/i);
    // No member signs in with a login that is not written yet: nothing is asked of one.
    expect(form).not.toContain("Make this member the agent account");
    expect(form).toContain(">Add the agent account<");
    expect(form).toContain("Next, on its page: an invitation that leads a machine to it.");
    // Nothing is sent until there is a name and a login.
    expect(form).toMatch(
      /<button[^>]*type="submit"[^>]*disabled=""|<button[^>]*disabled=""[^>]*type="submit"/,
    );
  });

  it("signs an account in through the service the workspace names for it, whichever provider comes first (ADR-0089)", () => {
    const providers = [
      { key: "gh" as const, label: "GitHub", admits: { organization: null, domains: [] } },
      { key: "google" as const, label: "Google", admits: { organization: null, domains: [] } },
    ];
    const render = (services: object) =>
      drawn(
        <AgentAccountForm
          proposals={[]}
          providers={providers}
          workspace={{
            name: "Acme",
            tokenDaysAtMost: null,
            skills: { source: "https://skillcdn.test", address: null },
            language: null,
            handle: "acme",
            domain: "acme.example",
            services,
          }}
          people={[ALICE]}
          me={ALICE}
          onSubmit={nothing}
        />,
      );
    expect(render({ identity: { kind: "google-workspace" } })).toContain(
      ">Google Workspace address<",
    );
    const github = render({ identity: { kind: "github" } });
    expect(github).toContain(">GitHub login<");
    // At a git host the account is there before it is added here, and the form says why.
    expect(github).toContain("A login nobody holds yet is whoever registers it first.");
    expect(github).not.toContain("need not be there yet");
    // With no identity service named, the first way people sign in here.
    expect(render({})).toContain(">GitHub login<");
  });

  it("says that the personas are on their way, and that they could not be read, where there is none to choose", () => {
    const form = (props: { readonly failed?: boolean; readonly lang?: "ko" }) => {
      const page = (
        <AgentAccountForm
          proposals={[]}
          proposalsFailed={props.failed}
          onRoll={nothing}
          providers={[]}
          people={[ALICE]}
          me={ALICE}
          onSubmit={nothing}
        />
      );
      return props.lang === "ko" ? drawnIn(KOREAN, page) : drawn(page);
    };
    // While they are asked for, the form says so, where it stood empty without a word.
    const asking = form({});
    expect(asking).toContain('<p class="sc-field-hint" role="status">Rolling a few personas</p>');
    expect(asking).not.toContain("could not be read");
    // Where they could not be read it says that, and what to do: the name and the handle are
    // written by hand, the console draws the picture, and the way to roll again is still there.
    const failed = form({ failed: true });
    expect(failed).toContain(
      '<p class="sc-form-error" role="alert">The personas could not be read. Write the name and the handle yourself, or roll again; the console draws the picture.</p>',
    );
    expect(failed).not.toContain("Rolling a few personas");
    expect(failed).toContain(">Roll again<");
    expect(form({ failed: true, lang: "ko" })).toContain(
      "페르소나 후보를 불러오지 못했습니다. 이름과 핸들을 직접 적거나 다시 뽑아 주세요.",
    );
  });
});

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const mira = agentAccount();
  const standing = aStanding;

  it("says on an account's card how much of its product's allowance is used and when each window resets (ADR-0156)", () => {
    const now = Date.parse("2026-11-24T03:00:00.000Z");
    const at = "2026-11-24T02:58:00.000Z";
    const usage = [
      { name: "5-hour", used: 0.42, resetsAt: "2026-11-24T05:00:00.000Z", at },
      { name: "weekly", used: 0.899, resetsAt: "2026-11-27T05:00:00.000Z", at },
      // Used up; one the product calls near its limit with no share; one whose reset has
      // passed, which says nothing of the window after it; and one of a name of its own.
      { name: "weekly opus", used: 1, resetsAt: null, at },
      { name: "primary", used: null, resetsAt: null, near: true, at },
      { name: "gone", used: 0.99, resetsAt: "2026-11-24T02:00:00.000Z", at },
      { name: "<b>bold</b>", used: 0.01, resetsAt: null, at },
    ];
    const card = (agent: Partial<RestAgent>): string =>
      drawn(
        <AgentAccountList
          agents={[
            {
              person: mira,
              manager: ALICE,
              supervised: false,
              state: standing("running", "resumed"),
              runner: null,
              ...agent,
            },
          ]}
          now={now}
        />,
      );
    const seen = card({ usage });
    expect(seen).toContain("<dt>Usage</dt>");
    // A window by the words a person has for it, the two every product has; another as it came.
    const label = (name: string) => `<span class="sc-progress-label">${name}</span>`;
    const figure = (words: string) => `<span class="sc-progress-figure">${words}</span>`;
    const bar = (width: string) =>
      `<svg class="sc-progress-track" aria-hidden="true" focusable="false"><rect class="sc-progress-used" width="${width}" height="100%"></rect></svg>`;
    expect(seen).toContain(label("5 hours"));
    expect(seen).toContain(label("Week"));
    expect(seen).toContain(label("Week (Opus)"));
    // A share as a bar and in whole hundredths, never more than was said: plain while there
    // is room, marked near the limit and at it. The bar is a picture of the figure beside it.
    expect(seen).toContain(
      `<div class="sc-progress"><div class="sc-progress-head">${label("5 hours")}<span class="sc-progress-note">resets <time class="sc-time" dateTime="2026-11-24T05:00:00.000Z"`,
    );
    expect(seen).toContain(`${figure("42%")}</div>${bar("42%")}`);
    expect(seen).toMatch(
      /<div class="sc-progress sc-progress-near"><div class="sc-progress-head"><span class="sc-progress-label">Week<\/span>.*?<span class="sc-progress-figure">89%<\/span>/,
    );
    expect(seen).toContain(
      `<div class="sc-progress sc-progress-full"><div class="sc-progress-head">${label("Week (Opus)")}${figure("100%")}</div>${bar("100%")}`,
    );
    // One the product calls near its limit without a share: the word, and no bar.
    expect(seen).toContain(
      `<div class="sc-progress sc-progress-near"><div class="sc-progress-head">${label("primary")}${figure("Near its limit")}</div></div>`,
    );
    // A window of a part of the allowance, one model's own, reads as the plan's window with
    // what it is of beside it; a name that only looks like one is shown as it came.
    const parts = card({
      usage: [
        { name: "weekly fable", used: 0.26, resetsAt: null, at },
        { name: "5-hour GPT-5.3-Codex-Spark", used: 0.1, resetsAt: null, at },
        { name: "weekly ", used: 0.2, resetsAt: null, at },
        { name: "monthly fable", used: 0.3, resetsAt: null, at },
        { name: "constructor fable", used: 0.4, resetsAt: null, at },
      ],
    });
    expect(parts).toContain(label("Week (Fable)"));
    expect(parts).toContain(label("5 hours (GPT-5.3-Codex-Spark)"));
    expect(parts).toContain(label("weekly "));
    expect(parts).toContain(label("monthly fable"));
    expect(parts).toContain(label("constructor fable"));
    // The word "used" is said nowhere: the figure under the fact's name says it.
    expect(seen).not.toContain("% used");
    // What is over is not shown, and a name is text, whatever it holds.
    expect(seen).not.toContain("gone");
    expect(seen).not.toContain("99%");
    expect(seen).toContain("&lt;b&gt;bold&lt;/b&gt;");
    expect(seen).not.toContain("<b>bold</b>");
    // The card stays short: when the product said so is on the account's page.
    expect(seen).not.toContain("as of ");
    // A name is what a runner sent: one that every object has is no word of the pack, and
    // draws as the text it is; two windows of one name are two lines.
    const hostile = card({
      usage: [
        { name: "__proto__", used: 0.1, resetsAt: null, at },
        { name: "constructor", used: 0.2, resetsAt: null, at },
        { name: "toString", used: 0.3, resetsAt: null, at },
        { name: "weekly", used: 0.4, resetsAt: null, at },
        { name: "weekly", used: 0.5, resetsAt: null, at },
      ],
    });
    expect(hostile).toContain(label("__proto__"));
    expect(hostile).toContain(label("constructor"));
    expect(hostile).toContain(label("toString"));
    expect(hostile.split(label("Week"))).toHaveLength(3);
    expect(hostile).toContain(figure("40%"));
    expect(hostile).toContain(figure("50%"));
    // Nothing of it where its runner said none, or where every window is over.
    expect(card({})).not.toContain("<dt>Usage</dt>");
    expect(card({ usage: [] })).not.toContain("<dt>Usage</dt>");
    expect(card({ usage: [usage[4] as (typeof usage)[number]] })).not.toContain("<dt>Usage</dt>");
    // Whoever supervises nothing reads it too: it says whom work can be given to now.
    expect(card({ usage, runner: null })).toContain(figure("42%"));
    // On the account's page, with when the product said so; and in Korean.
    const full = drawn(<AgentUsage usage={usage.slice(0, 2)} said />);
    expect(full).toContain(
      `<span class="sc-progress-words">as of <time class="sc-time" dateTime="${at}"`,
    );
    expect(full.split("as of ")).toHaveLength(2);
    // The console keeps a window until its reset: where one was said days before another,
    // each says its own moment, so that the old one does not read as said just now.
    const old = "2026-11-21T02:58:00.000Z";
    const apart = drawn(
      <AgentUsage
        usage={[
          { name: "5-hour", used: 0.42, resetsAt: "2026-11-24T05:00:00.000Z", at },
          { name: "weekly", used: 0.61, resetsAt: "2026-11-27T05:00:00.000Z", at: old },
        ]}
        said
      />,
    );
    expect(apart.split("as of ")).toHaveLength(3);
    expect(apart).toMatch(
      /<\/time> · as of <time class="sc-time" dateTime="2026-11-21T02:58:00.000Z"/,
    );
    expect(apart).toContain(`dateTime="${old}"`);
    expect(apart).toContain(`dateTime="${at}"`);
    const korean = drawnIn(KOREAN, <AgentUsage usage={usage.slice(0, 2)} said />);
    expect(korean).toContain(label("5시간"));
    expect(korean).toContain(label("주간"));
    expect(
      drawnIn(
        KOREAN,
        <AgentUsage usage={[{ name: "weekly fable", used: 0.26, resetsAt: null, at }]} />,
      ),
    ).toContain(label("주간 (Fable)"));
    expect(korean).toContain(figure("42%"));
    expect(korean).not.toContain("사용");
    expect(korean).toContain("</time> 초기화");
    expect(korean).toContain("</time> 기준");
  });

  it("leads from the list of accounts to an account's page, with how it stands beside its name", () => {
    const seen = drawn(
      <AgentAccountList
        agents={[
          {
            person: mira,
            manager: ALICE,
            supervised: true,
            state: standing("stopped", "stop"),
            runner: null,
          },
        ]}
        href={(agent) => `/agents/${agent.person.handle}`}
      />,
    );
    expect(seen).toContain('<a class="sc-agent-card-link" href="/agents/mira">Mira</a>');
    expect(seen).toContain("sc-agent-card-linked");
    expect(seen).toContain(">Stopped<");
  });
});
