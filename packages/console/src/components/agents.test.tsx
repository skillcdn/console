import { describe, expect, it } from "vitest";
import { agentMachines } from "../agent-machines.js";
import type { RestAgent, RestPerson } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { count, drawn, drawnIn, metersOf, nothing, textOf } from "../testing/drawing.js";
import { ALICE, agentAccount, aRunner, aStanding, BOB, idOf, person } from "../testing/fixtures.js";
import { AgentStateBadge, AgentUsage } from "./agent-page.js";
import {
  AgentAccountCounts,
  AgentAccountForm,
  AgentAccountList,
  AgentLoginForm,
  AgentMachineList,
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

  describe("the list of them", () => {
    const joined = { ...mira, invited: undefined };
    const row = (over: Partial<RestAgent> = {}): RestAgent => ({
      person: joined,
      manager: ALICE,
      supervised: true,
      ...UNHEARD,
      ...over,
    });
    const listOf = (...agents: readonly RestAgent[]) => <AgentAccountList agents={agents} />;
    const seen = drawn(listOf(row({ person: mira, supervised: false })));

    it("lists each with who it is, how it stands, what it is doing now and whom it reports to", () => {
      expect(seen).toContain("Mira");
      expect(seen).toContain('<span class="sc-person-card-title">Release engineer</span>');
      expect(seen).toContain('<span class="sc-person-card-note">@mira</span>');
      expect(seen).toContain(
        '<img class="sc-avatar-drawn sc-avatar sc-avatar-lg" src="data:image/png;base64,',
      );
      // What is kept of the account, the login it signs in with among it, is said on its page.
      expect(seen).not.toContain("mira@acme.example");
      expect(seen).toContain(">Invited<");
      expect(seen).toContain("<dt>Now</dt>");
      expect(seen).toContain("Nobody has signed in with it yet.");
      expect(seen).toMatch(/<dt>Manager<\/dt><dd><span class="sc-person"[^>]*>.*?Alice Example/);
      // The list offers nothing to do: an account's picture is saved on its own page (ADR-0084).
      expect(seen).not.toContain("<button");
    });

    it("does not tell whoever looks that they are the manager of what reports to them", () => {
      const mine = <AgentAccountList agents={[row({ person: mira })]} me={ALICE} />;
      expect(drawn(mine)).not.toContain("<dt>Manager</dt>");
    });

    it("says that a manager is not shown, that an account is out, and that one has no runner yet", () => {
      const out = { ...mira, id: BOB.id, handle: "dex", status: "deactivated" as const };
      const supervised = drawn(listOf(row({ manager: null }), row({ person: out })));
      expect(supervised).toContain("Not shown to you");
      expect(supervised).toContain(">Deactivated<");
      // Signed in and with no runner yet, an account says so; one that is out says only that.
      expect(supervised).toContain(">Not set up<");
      expect(supervised).toContain("No runner has been heard from yet");
      expect(supervised).not.toContain(">Invited<");
    });

    it("draws what it is given for a list of none", () => {
      expect(drawn(<AgentAccountList agents={[]} empty={<p>none</p>} />)).toBe("<p>none</p>");
    });

    it("says how an account stands, why and since when, and what it runs, where its runner has said", () => {
      const state = aStanding("stopped", "stop", { since: "2026-11-10T09:00:00.000Z" });
      const runner = aRunner({ running: { model: "opus", effort: null } });
      const running = drawn(
        <AgentAccountList agents={[row({ state, runner })]} href={() => "/agents/mira"} />,
      );
      expect(running).toContain(">Stopped<");
      // The moment under the reason is said with the state's word: it is since when the account
      // stands so, and never reads as when the reason was said. One the console keeps no moment
      // for is shown with none.
      expect(running).toContain(
        '<span>a supervisor stopped it</span><span class="sc-muted">stopped since <time',
      );
      expect(running).toContain("<dt>Runs</dt><dd>Claude Code 2.1.0 · opus</dd>");
      expect(running).toContain('<a class="sc-agent-card-link" href="/agents/mira">Mira</a>');
    });

    it("says no model of a session whose runner does not know one, and the one chosen only where no session is open", () => {
      const state = aStanding("running", "started");
      const settings = { model: "sonnet", effort: null };
      const runs = (over: Parameters<typeof aRunner>[0]) =>
        /<dt>Runs<\/dt><dd>([^<]*)<\/dd>/.exec(
          drawn(listOf(row({ state, runner: aRunner({ settings, ...over }) }))),
        )?.[1];
      const unknown = { model: null, effort: null };
      expect(runs({ session: idOf("a1"), running: unknown })).toBe("Claude Code 2.1.0");
      expect(runs({ session: idOf("a1"), running: { model: "opus", effort: null } })).toBe(
        "Claude Code 2.1.0 · opus",
      );
      expect(runs({ session: null, running: null })).toBe("Claude Code 2.1.0 · sonnet");
    });

    it("gives a reason said later, under a state that stayed, its own moment beside it", () => {
      // The state keeps its own under it. In Korean the state's word follows its moment.
      const state = aStanding("running", "reset", {
        since: "2026-11-08T08:41:00.000Z",
        reasonAt: "2026-11-10T14:12:00.000Z",
      });
      const list = listOf(row({ state }));
      expect(drawn(list)).toMatch(
        /<span>it began a new conversation<span class="sc-muted"> \(<time class="sc-time" dateTime="2026-11-10T14:12:00\.000Z"[^>]*>[^<]+<\/time>\)<\/span><\/span><span class="sc-muted">running since <time class="sc-time" dateTime="2026-11-08T08:41:00\.000Z"/,
      );
      expect(drawnIn(KOREAN, list)).toMatch(
        /새 대화를 시작했습니다<span class="sc-muted"> \(<time[^>]*dateTime="2026-11-10T14:12:00\.000Z"[^>]*>[^<]+<\/time>\)<\/span><\/span><span class="sc-muted"><time[^>]*dateTime="2026-11-08T08:41:00\.000Z"[^>]*>[^<]+<\/time>부터 실행 중/,
      );
    });

    const limit = {
      since: "2026-11-10T14:12:00.000Z",
      until: "2026-11-10T19:00:00.000Z",
    };

    it("shows one moment, the state's, for a reason that came with its state, within the minute", () => {
      const together = drawn(
        listOf(
          row({
            state: aStanding("failed", "usage_limit", {
              ...limit,
              reasonAt: "2026-11-10T14:12:02.000Z",
            }),
          }),
        ),
      );
      expect(together).toContain(
        '<span>its product&#x27;s usage limit is reached</span><span class="sc-muted">failed since <time',
      );
      expect(count(together, "<time ")).toBe(2);
    });

    describe("of those their runners run, by what is under way (ADR-0332)", () => {
      const now = Date.parse("2026-11-10T11:38:00.000Z");
      const state = aStanding("running", "started", { since: "2026-11-09T19:41:00.000Z" });
      const work = {
        turn: { since: "2026-11-10T11:15:00.000Z", by: "board" },
        subagents: { count: 2, since: "2026-11-10T11:20:00.000Z" },
        lastAt: "2026-11-10T11:37:00.000Z",
        turnEndedAt: null,
        endedAt: null,
      };
      const free = { ...work, turn: null, subagents: null, endedAt: "2026-11-10T10:56:00.000Z" };

      it("says on a card how long, with how many sub-agents, and under it since when", () => {
        const list = <AgentAccountList agents={[row({ state, work })]} now={now} />;
        const seen = drawn(list);
        expect(seen).toContain(">At work<");
        expect(seen).toMatch(
          /<span>for 23 min · 2 sub-agents<\/span><span class="sc-muted">since <time[^>]*dateTime="2026-11-10T11:15:00\.000Z"[^>]*>[^<]+<\/time> · Board<\/span>/,
        );
        // Since when its runner runs it is said at the head of its own page.
        expect(seen).not.toContain("2026-11-09T19:41");
        expect(drawnIn(KOREAN, list)).toMatch(
          /<span>23분째 · 서브 에이전트 2개<\/span><span class="sc-muted"><time[^>]*>[^<]+<\/time> 시작 · 보드<\/span>/,
        );
        const waits = drawnIn(
          KOREAN,
          <AgentAccountList agents={[row({ state, work: free })]} now={now} />,
        );
        expect(waits).toContain(">대기 중<");
        expect(waits).toContain("<span>42분째 일이 없습니다</span>");
      });

      it("says free on a card and in the count over the list from the moment its work ended", () => {
        // Twenty seconds ago: the card's line says that it just finished, and nothing says at work.
        const ended = "2026-11-10T11:37:40.000Z";
        const over = { ...free, endedAt: ended, turnEndedAt: ended };
        // Its turn ended as lately, and two sub-agents it started go on: that one is at work.
        const goesOn = { ...work, turn: null, turnEndedAt: ended };
        const agents = [row({ state, work: over }), row({ state, work: goesOn })];
        for (const at of [now, now - 3_600_000, now + 3_600_000]) {
          const cards = drawn(<AgentAccountList agents={agents} now={at} />);
          expect(count(cards, ">Free<")).toBe(1);
          expect(count(cards, ">At work<")).toBe(1);
        }
        // The line over them takes no clock at all.
        expect(drawn(<AgentAccountCounts agents={agents} />)).toBe(
          '<p class="sc-note">At work 1 · Free 1</p>',
        );
        const cards = drawn(<AgentAccountList agents={agents} now={now} />);
        expect(cards).toContain("<span>just finished</span>");
        expect(cards).toContain("<span>2 sub-agents · for 18 min</span>");
        const korean = drawnIn(
          KOREAN,
          <AgentAccountList agents={[agents[0] as RestAgent]} now={now} />,
        );
        expect(korean).toContain(">대기 중<");
        expect(korean).not.toContain(">작업 중<");
        expect(korean).toContain("<span>방금 마쳤습니다</span>");
      });

      it("counts over the list how many stand how, naming what there is, so that the line adds up", () => {
        const agents = [
          row({ state, work }),
          row({ state, work: free }),
          row({ state, work: free }),
          row(),
        ];
        const counts = (of: readonly RestAgent[]) => <AgentAccountCounts agents={of} />;
        expect(drawn(counts(agents))).toBe(
          '<p class="sc-note">At work 1 · Free 2 · Not set up 1</p>',
        );
        expect(drawn(counts(agents.slice(1, 3)))).toBe('<p class="sc-note">At work 0 · Free 2</p>');
        const cut = row({ state: { ...state, reason: "was_cut" } });
        const failed = row({ state: { ...state, state: "failed" } });
        const stopped = row({ state: { ...state, state: "stopped", reason: "stop" } });
        const out = row({ person: { ...joined, status: "deactivated" }, state, work });
        const all = [...agents, cut, failed, failed, row({ state }), stopped, out];
        expect(drawnIn(KOREAN, counts(all))).toBe(
          '<p class="sc-note">작업 중 1 · 대기 중 2 · 실행 중 1 · 잠시 끊김 1 · 확인 필요 2 · 멈춤 1 · 연결 전 1 · 비활성화됨 1</p>',
        );
        // One account says it on its card.
        expect(drawn(counts([row({ state, work })]))).toBe("");
        // Nor is there anything to count where no runner was heard from yet.
        expect(drawn(counts([row(UNHEARD), row(UNHEARD)]))).toBe("");
        expect(drawn(counts([row(UNHEARD), out]))).toBe("");
      });
    });

    it("says that an account's work was cut and its runner goes on with it later (ADR-0321)", () => {
      const state = aStanding("running", "was_cut", {
        since: "2026-11-08T08:41:00.000Z",
        reasonAt: limit.since,
        until: limit.until,
      });
      const list = listOf(row({ state }));
      expect(drawn(list)).toMatch(
        /<span>its work was cut, and its runner goes on with it by itself<\/span><span class="sc-muted">interrupted since <time[^>]*dateTime="2026-11-10T14:12:00\.000Z"/,
      );
      const korean = drawnIn(KOREAN, list);
      expect(korean).toContain(">잠시 끊김<");
      expect(korean).not.toContain("실행 중");
    });

    it("says which window a limit stands in, where its product said which (ADR-0232)", () => {
      // The card and the badge's title say it by the name the usage below shows it under.
      const at = "2026-11-10T14:11:58.000Z";
      const state = aStanding("failed", "usage_limit", limit);
      const usage = [
        { name: "5-hour", used: 1, resetsAt: limit.until, at },
        { name: "weekly", used: 0.4, resetsAt: "2026-11-14T05:00:00.000Z", at },
      ];
      const inWindow = drawn(
        <AgentAccountList
          agents={[row({ state, usage })]}
          now={Date.parse("2026-11-10T15:00:00.000Z")}
        />,
      );
      expect(inWindow).toContain(
        "<span>its product&#x27;s usage limit is reached (5 hours)</span>",
      );
      expect(inWindow).toContain('title="its product&#x27;s usage limit is reached (5 hours)"');
      expect(drawnIn(KOREAN, <AgentStateBadge state={state} usage={usage} full />)).toContain(
        " · 제품의 사용량 한도에 닿았습니다 (5시간)",
      );
    });
  });

  it("groups the accounts as the agents' page lists them: the ones managed, and the others for an administrator", () => {
    const ines: RestPerson = { ...mira, id: idOf("a"), handle: "ines" };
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
    // Those that need a look stand first in either.
    const looked = agentAccountGroups(
      accounts.map((one) =>
        one.person.handle === "ines" ? { ...one, state: aStanding("failed", "crashed") } : one,
      ),
      { ...ALICE, role: "admin" },
      people.map((one) => (one.id === BOB.id ? { ...one, managerId: ALICE.id } : one)),
    );
    expect(looked.managed.map((one) => one.person.handle)).toEqual(["ines", "mira"]);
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
    // An administrator is asked about as any member is: they keep their role (ADR-0180).
    expect(memberSignedInAs(people, "gh", "alice")).toBe(ALICE);
    // Nobody for a login nobody has, and for one that is an agent account's already, which the
    // console refuses in words of its own.
    expect(memberSignedInAs(people, "gh", "acme-vesta")).toBeUndefined();
    expect(memberSignedInAs(people, "gh", "acme-mira")).toBeUndefined();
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
    // What a handle is stands under its field, and is told of with it.
    const handle =
      /<label[^>]* for="([^"]+)">Handle<\/label><input id="\1"([^>]*)><span id="([^"]+)" class="sc-field-hint">What the pages/.exec(
        form,
      );
    expect(handle?.[2]).toContain(`aria-describedby="${handle?.[3]}"`);
    expect(handle?.[2]).toContain('aria-invalid="false"');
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

  it("is offered its product's cloud where the console runs accounts itself, and a machine first (ADR-0393)", () => {
    const form = (cloud: boolean | undefined) =>
      drawn(
        <AgentAccountForm
          proposals={[]}
          providers={[]}
          people={[ALICE]}
          me={ALICE}
          cloud={cloud}
          onSubmit={nothing}
        />,
      );
    for (const none of [undefined, false]) {
      expect(form(none)).not.toContain("Where it works");
    }
    const offered = form(true);
    expect(offered.match(/<section class="sc-form-part" aria-label="([^"]+)"/g)).toHaveLength(4);
    expect(offered).toMatch(
      /<input type="radio"[^>]*checked=""[^>]*\/>On a machine you prepare for it/,
    );
    expect(offered).toMatch(/<input type="radio"[^>]*\/>In its product&#x27;s cloud/);
    // With a machine chosen the form asks for the login, as it does where there is no cloud.
    expect(offered).toContain("The account it signs in with");
    expect(offered).not.toContain("Give it a login of its own as well");
    expect(offered).toContain("Next, on its page: an invitation that leads a machine to it.");
  });

  it("is given a login later where it was made with none, suggested from its handle", () => {
    const form = drawn(
      <AgentLoginForm
        handle="mira"
        providers={[{ key: "gh", label: "GitHub", admits: { organization: "Acme", domains: [] } }]}
        onGive={nothing}
      />,
    );
    expect(form).toContain('value="acme-mira"');
    expect(form).toContain(">Give it this login<");
    // The same words as when it is made: a login nobody holds is whoever registers it first.
    expect(form).toContain("acme-mira");
    expect(form).not.toContain('disabled=""');
    // Nothing is suggested where the console admits nobody by name, and nothing is given then.
    expect(drawn(<AgentLoginForm handle="mira" providers={[]} onGive={nothing} />)).toContain(
      'disabled=""',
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

  describe("how much of its product's allowance an account has used (ADR-0156)", () => {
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

    it("is on its card, each window with its share and when it resets", () => {
      expect(seen).toContain("<dt>Usage</dt>");
      // A window by the words a person has for it, the two every product has; another as it came.
      // A share as a bar and in whole hundredths, never more than was said: plain while there is
      // room, marked near the limit and at it; one the product calls near its limit without a
      // share is the word, and no bar. What is over is not shown, and a name is text, whatever it
      // holds.
      expect(metersOf(seen)).toEqual([
        expect.stringMatching(/^5 hours · resets .+ · 42% \[42%\]$/),
        expect.stringMatching(/^Week · resets .+ · 89% \[89.9%\] near$/),
        "Week (Opus) · 100% [100%] full",
        "&lt;b&gt;bold&lt;/b&gt; · 1% [3%]",
        "primary · Near its limit near",
      ]);
      expect(seen).toContain('resets <time class="sc-time" dateTime="2026-11-24T05:00:00.000Z"');
    });

    it("names a window of one model's own by the plan's window and what it is of", () => {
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
      expect(metersOf(parts)).toEqual([
        "5 hours (GPT-5.3-Codex-Spark) · 10% [10%]",
        "weekly · 20% [20%]",
        "Week (Fable) · 26% [26%]",
        "constructor fable · 40% [40%]",
        "monthly fable · 30% [30%]",
      ]);
      // The word "used" is said nowhere: the figure under the fact's name says it.
      expect(seen).not.toContain("% used");
      expect(seen).not.toContain("gone");
      expect(seen).not.toContain("<b>bold</b>");
      // The card stays short: when the product said so is on the account's page.
      expect(seen).not.toContain("as of ");
    });

    it("takes a window's name for text, whatever name it has", () => {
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
      expect(metersOf(hostile)).toEqual([
        "Week · 40% [40%]",
        "Week · 50% [50%]",
        "__proto__ · 10% [10%]",
        "constructor · 20% [20%]",
        "toString · 30% [30%]",
      ]);
    });

    it("is nothing where its runner said none, and is read by whoever supervises nothing", () => {
      expect(card({})).not.toContain("<dt>Usage</dt>");
      expect(card({ usage: [] })).not.toContain("<dt>Usage</dt>");
      expect(card({ usage: [usage[4] as (typeof usage)[number]] })).not.toContain("<dt>Usage</dt>");
      // Whoever supervises nothing reads it too: it says whom work can be given to now.
      expect(metersOf(card({ usage, runner: null }))).toHaveLength(5);
    });

    it("is said with the moment the product said it on the account's page, each its own where they differ", () => {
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
    });

    it("reads in Korean", () => {
      const korean = drawnIn(KOREAN, <AgentUsage usage={usage.slice(0, 2)} said />);
      expect(metersOf(korean)).toEqual([
        expect.stringMatching(/^5시간 · .+ 초기화 · 42% \[42%\]$/),
        expect.stringMatching(/^주간 · .+ 초기화 · 89% \[89.9%\] near$/),
      ]);
      const part = [{ name: "weekly fable", used: 0.26, resetsAt: null, at }];
      expect(metersOf(drawnIn(KOREAN, <AgentUsage usage={part} />))).toEqual([
        "주간 (Fable) · 26% [26%]",
      ]);
      expect(korean).not.toContain("사용");
      expect(korean).toContain("</time> 초기화");
      expect(korean).toContain("</time> 기준");
    });
  });

  describe("the machines under them (ADR-0293, ADR-0350)", () => {
    const GIB = 1024 ** 3;
    type Load = NonNullable<NonNullable<RestAgent["runner"]>["load"]>;
    const whole = (over: Partial<NonNullable<Load["machine"]>> = {}) => ({
      cores: 8,
      cpu: 200,
      load: 1.2,
      memory: 16 * GIB,
      free: 2 * GIB,
      swap: 1.5 * GIB,
      ...over,
    });
    /** An account on a machine, in an account of its system, with what its runner measured. */
    const on = (
      handle: string,
      uses: {
        user?: string;
        memory?: number | null;
        cpu?: number | null;
        os?: string;
        at?: string;
      },
      machine: ReturnType<typeof whole> | null = whole(),
      over: Partial<RestAgent> = {},
    ): RestAgent => ({
      person: { ...mira, id: handle, handle, name: handle },
      manager: ALICE,
      supervised: true,
      state: aStanding("running", "started"),
      runner: aRunner({
        machine: { name: "studio-2", os: uses.os ?? "Darwin 24.1.0", user: uses.user ?? handle },
        ...(machine === null
          ? {}
          : {
              load: {
                at: uses.at ?? "2026-11-10T14:12:00.000Z",
                account: {
                  processes: 4,
                  memory: uses.memory === undefined ? GIB : uses.memory,
                  cpu: uses.cpu === undefined ? 10 : uses.cpu,
                  lasting: null,
                },
                machine,
              },
            }),
      }),
      ...over,
    });
    const listOf = (...agents: readonly RestAgent[]) => (
      <AgentMachineList
        machines={agentMachines(agents)}
        href={(agent) => `/agents/${agent.person.handle}`}
      />
    );
    /** The bars drawn: a machine's two, and none of an account. */
    const bars = (html: string) => count(html, '<svg class="sc-progress-track"');

    it("say of a stopped account whose runner is silent since how it stands and no figure, and of one whose runner goes on what it uses", () => {
      const last = (heardAt: string) => ({ state: aStanding("stopped", "stop", { heardAt }) });
      const seen = textOf(
        drawn(
          listOf(
            on("ivo", { memory: 9 * GIB }, whole(), last(new Date().toISOString())),
            on("pax", { memory: 3 * GIB }, whole(), last("2026-11-24T03:00:00.000Z")),
          ),
        ),
      );
      expect(seen).toMatch(/I ivo .*Memory +9\.0 GB/);
      expect(seen).toMatch(/P pax +Stopped/);
      expect(seen).not.toContain("3.0 GB");
    });

    it("say a machine in one row and its accounts as cells of figures, the one that holds the most first", () => {
      const list = listOf(
        on("nell", { user: "shared", memory: 2 * GIB, cpu: 10 }),
        on("otis", { user: "shared", memory: 2 * GIB, cpu: 10 }),
        on("ivo", { memory: 9 * GIB, cpu: 150 }),
        on("pax", { memory: 3 * GIB }, whole(), { state: aStanding("unheard", "no_heartbeat") }),
      );
      const seen = drawn(list);
      expect(metersOf(seen)).toEqual([
        // The machine: its work against its eight cores, and its memory in use against all of it.
        "CPU · 25% [25%]",
        "Memory · 14 GB of 16 GB [87.5%] near",
        // Its accounts, as figures: the work as a share of the machine's cores, the memory as held.
        "CPU · 19%",
        "Memory · 9.0 GB near",
        "CPU · 1%",
        "Memory · 2.0 GB",
      ]);
      expect(bars(seen)).toBe(2);
      // The head: the name, the system in a word with the cores, and when it was measured; the
      // swap under the memory while some is in use; and the load of a minute is the account page's.
      expect(textOf(seen)).toMatch(
        /studio-2 +Mac · 8 cores +measured .+CPU +25% +Memory +14 GB of 16 GB +swap 1\.5 GB in use +I ivo +CPU +19% +Memory +9\.0 GB +N nell +O otis +CPU +1% +Memory +2\.0 GB +P pax +Not heard from/,
      );
      expect(seen).not.toContain("Darwin");
      expect(seen).not.toContain("load");
      // A runner that is not heard from says so in the place of what it measured before.
      expect(seen).not.toContain("3.0 GB");
      // Every name leads to its account's page, those measured as one among them.
      for (const handle of ["ivo", "nell", "otis", "pax"]) {
        expect(seen).toContain(`<a class="sc-task-row-title" href="/agents/${handle}">`);
      }
      expect(count(seen, '<li class="sc-task-row">')).toBe(3);
      expect(seen).toContain('aria-label="studio-2: What each account uses"');
      const korean = drawnIn(KOREAN, list);
      expect(textOf(korean)).toMatch(/studio-2 +Mac · 코어 8개 .+ 측정 +CPU/);
      expect(korean).toContain("스왑 1.5 GB 사용 중");
      expect(korean).toContain('aria-label="studio-2: 계정별 사용량"');
      expect(korean).toContain(">응답 없음<");
    });

    it("colour an account's figure only where the machine nears its end and that account uses more than half of it", () => {
      const cells = (
        machine: ReturnType<typeof whole>,
        ...uses: readonly (readonly [number, number])[]
      ) =>
        metersOf(
          drawn(
            listOf(
              ...uses.map(([cpu, memory], at) =>
                on(`agent-${at}`, { cpu, memory: memory * GIB }, machine),
              ),
            ),
          ),
        ).slice(2);
      // 86% of the cores at work, 70% of them one account's: that one's figure, in the meter's tone.
      expect(cells(whole({ cpu: 690, free: 8 * GIB }), [560, 3], [100, 2])).toEqual([
        "CPU · 70% near",
        "Memory · 3.0 GB",
        "CPU · 13%",
        "Memory · 2.0 GB",
      ]);
      // As good as full: the danger's tone, as the machine's meter has it.
      expect(cells(whole({ cpu: 760, free: 8 * GIB }), [500, 3])[0]).toBe("CPU · 63% full");
      // Near its end with nobody doing most of it: no cell is coloured.
      expect(cells(whole({ cpu: 690, free: 8 * GIB }), [340, 4], [340, 3])).toEqual([
        "CPU · 43%",
        "Memory · 4.0 GB",
        "CPU · 43%",
        "Memory · 3.0 GB",
      ]);
      // One account holds most of the memory while the machine has room: no colour either,
      // and exactly half is not more than half.
      expect(cells(whole({ cpu: 100, free: 6 * GIB }), [90, 9])).toEqual([
        "CPU · 11%",
        "Memory · 9.0 GB",
      ]);
      expect(cells(whole({ cpu: 720, free: GIB }), [400, 8])).toEqual([
        "CPU · 50%",
        "Memory · 8.0 GB",
      ]);
      // The memory by the same rule: fifteen of sixteen in use, nine of them one account's.
      expect(cells(whole({ cpu: 100, free: GIB }), [90, 9], [10, 5])).toEqual([
        "CPU · 11%",
        "Memory · 9.0 GB full",
        "CPU · 1%",
        "Memory · 5.0 GB",
      ]);
    });

    it("colour a figure of an older look only where the machine's own figure has room for it: an account at rest is not marked for what it did (ADR-0350)", () => {
      // Twelve cores. One account did nine cores' work by its look at 14:02 and stopped; the
      // other does nine by its look at 14:06, which is the look the machine's meter is of.
      const twelve = (cpu: number) => whole({ cores: 12, cpu, free: 8 * GIB });
      const seen = drawn(
        listOf(
          on("ada", { cpu: 900, memory: 3 * GIB, at: "2026-11-10T14:02:00.000Z" }, twelve(1100)),
          on("bo", { cpu: 900, memory: 2 * GIB, at: "2026-11-10T14:06:00.000Z" }, twelve(1000)),
        ),
      );
      expect(metersOf(seen)).toEqual([
        "CPU · 83% [83.33333333333334%] near",
        "Memory · 8.0 GB of 16 GB [50%]",
        // Each cell says what its own runner's last look said. Of the machine's 83%, the newer
        // look found 75% in the other account: 8% is left for the older figure, and no tone.
        "CPU · 75%",
        "Memory · 3.0 GB",
        "CPU · 75% near",
        "Memory · 2.0 GB",
      ]);
      // Nor where what is left is more than half of the older figure, and not of the machine:
      // 95% at work, 60% the older figure, 50% the newer look's. The account that did 60%
      // stopped, and the rest is nobody's here.
      const rest = drawn(
        listOf(
          on("ada", { cpu: 720, memory: 3 * GIB, at: "2026-11-10T14:02:00.000Z" }, twelve(1100)),
          on("bo", { cpu: 600, memory: 2 * GIB, at: "2026-11-10T14:06:00.000Z" }, twelve(1140)),
        ),
      );
      expect(metersOf(rest).filter((meter) => meter.startsWith("CPU"))).toEqual([
        "CPU · 95% [95%] full",
        "CPU · 60%",
        "CPU · 50%",
      ]);
      // The memory asks less, since what an account's processes share is in its figure once for
      // each: fifteen of sixteen in use by the machine's own look, eleven of them found in the
      // other account by it, and nine held at a look minutes before: four are left, which is
      // not half of nine.
      const memoryOf = (newer: number) =>
        metersOf(
          drawn(
            listOf(
              on("ada", { memory: 9 * GIB, at: "2026-11-10T14:02:00.000Z" }, whole({ free: GIB })),
              on(
                "bo",
                { memory: newer * GIB, at: "2026-11-10T14:06:00.000Z" },
                whole({ free: GIB }),
              ),
            ),
          ),
        ).filter((meter) => meter.startsWith("Memory"));
      expect(memoryOf(11)).toEqual([
        "Memory · 15 GB of 16 GB [93.75%] full",
        "Memory · 11 GB full",
        "Memory · 9.0 GB",
      ]);
      // Where the newer look found two, thirteen of the fifteen are left for the older figure:
      // the account that holds the machine keeps its tone, minutes old as its look is.
      expect(memoryOf(2)).toEqual([
        "Memory · 15 GB of 16 GB [93.75%] full",
        "Memory · 9.0 GB full",
        "Memory · 2.0 GB",
      ]);
    });

    it("keep the tone of the memory's holder where every account lists more than the machine lost for it (ADR-0350)", () => {
      // Memory that an account's processes share is listed for each of them. Thirteen and a
      // half of the sixteen gigabytes are in use: nine of them one account's, 0.8 each of five
      // others', and every account lists so much more than its own.
      const handles = ["mira", "ada", "bo", "cy", "dee", "eli"];
      for (const shared of [0.3, 0.7]) {
        for (const newer of handles.keys()) {
          const html = drawn(
            listOf(
              ...handles.map((handle, place) =>
                on(
                  handle,
                  {
                    memory: ((place === 0 ? 9 : 0.8) + shared) * GIB,
                    // So many of the others looked after the holder, and the rest before it.
                    at: new Date(
                      Date.parse("2026-11-10T14:12:00.000Z") +
                        (place === 0 ? 0 : place <= newer ? place : place - 10) * 25_000,
                    ).toISOString(),
                  },
                  whole({ free: 2.5 * GIB }),
                ),
              ),
            ),
          );
          const memory = metersOf(html).filter((meter) => meter.startsWith("Memory"));
          expect([shared, newer, ...memory.slice(0, 2)]).toEqual([
            shared,
            newer,
            "Memory · 14 GB of 16 GB [84.375%] near",
            `Memory · ${(9 + shared).toFixed(1)} GB near`,
          ]);
        }
      }
    });

    it("keep the tone of the account that holds a machine through every other account's look (ADR-0350)", () => {
      // Six accounts whose runners look every five minutes, fifty seconds apart: at each of the
      // six moments another account's look is the machine's, and the one that does seven of the
      // eight cores' work and holds twelve of the sixteen gigabytes is up to 250 seconds behind.
      const handles = ["mira", "ada", "bo", "cy", "dee", "eli"];
      const cellsAt = (moment: number) => {
        const html = drawn(
          listOf(
            ...handles.map((handle, place) => {
              const behind = ((moment - place + handles.length) % handles.length) * 50;
              const at = new Date(Date.parse("2026-11-10T14:12:00.000Z") - behind * 1000);
              return on(
                handle,
                place === 0
                  ? { cpu: 700, memory: 12 * GIB, at: at.toISOString() }
                  : { cpu: 12, memory: 0.4 * GIB, at: at.toISOString() },
                whole({ cpu: 760, free: 2 * GIB }),
              );
            }),
          ),
        );
        return metersOf(html).slice(0, 4);
      };
      for (const moment of handles.keys()) {
        expect([moment, ...cellsAt(moment)]).toEqual([
          moment,
          "CPU · 95% [95%] full",
          "Memory · 14 GB of 16 GB [87.5%] near",
          "CPU · 88% full",
          "Memory · 12 GB near",
        ]);
      }
    });

    it("say nothing of a figure nothing measured, and never a nought in its place", () => {
      // A first look, or a Windows runner: nothing of the account's work, nor of what it holds.
      const unknown = drawn(
        listOf(
          on("ivo", { cpu: null, memory: null }, whole({ swap: 0 })),
          on("nell", { cpu: null, memory: 2 * GIB }, whole({ swap: 0 })),
        ),
      );
      expect(metersOf(unknown)).toEqual([
        "CPU · 25% [25%]",
        "Memory · 14 GB of 16 GB [87.5%] near",
        "Memory · 2.0 GB",
      ]);
      expect(textOf(unknown)).toMatch(/Memory +2\.0 GB +I ivo *$/);
      expect(unknown).not.toContain(">0%<");
      expect(count(unknown, "sc-task-row-meta")).toBe(1);
      // No swap in use is no line, and none measured is none either.
      expect(unknown).not.toContain("swap");
      expect(drawn(listOf(on("ivo", {}, whole({ swap: null })), on("nell", {})))).not.toContain(
        "swap",
      );
      // The cores' work not read yet: the memory's meter alone; a share under one in a hundred
      // of work that was done says so.
      const first = drawn(listOf(on("ivo", { cpu: 2 }, whole({ cpu: null })), on("nell", {})));
      expect(metersOf(first).slice(0, 2)).toEqual([
        "Memory · 14 GB of 16 GB [87.5%] near",
        "CPU · under 1%",
      ]);
      // Cores nobody counted: the system alone in the head, and the account's work in cores.
      const uncounted = drawn(
        listOf(
          on("ivo", { cpu: 150 }, whole({ cores: null })),
          on("nell", {}, whole({ cores: null })),
        ),
      );
      expect(textOf(uncounted)).toMatch(/studio-2 +Mac +measured /);
      expect(metersOf(uncounted)).toEqual([
        "Memory · 14 GB of 16 GB [87.5%] near",
        "CPU · 1.5 cores",
        "Memory · 1.0 GB",
        "CPU · 0.10 cores",
        "Memory · 1.0 GB",
      ]);
      // A machine no look was heard of: its name and its accounts, and nothing made up.
      const bare = drawn(listOf(on("ivo", {}, null), on("nell", {}, null)));
      expect(metersOf(bare)).toEqual([]);
      expect(textOf(bare)).toMatch(/studio-2 +Mac +I ivo +N nell/);
      expect(bare).not.toContain("measured");
    });

    it("name a system in a word people use, and one they have none for as its runner said it", () => {
      const head = (os: string) =>
        textOf(drawn(listOf(on("ivo", { os }), on("nell", { os })))).match(
          /studio-2 +(.+?) +measured/,
        )?.[1];
      expect(head("Darwin 24.1.0")).toBe("Mac · 8 cores");
      expect(head("Linux 6.8.0-49-generic")).toBe("Linux · 8 cores");
      expect(head("Windows_NT 10.0.26100")).toBe("Windows · 8 cores");
      expect(head("FreeBSD 14.1")).toBe("FreeBSD 14.1 · 8 cores");
    });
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
