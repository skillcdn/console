import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import type { RestAgent, RestPerson } from "../api.js";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { ko } from "../i18n/ko.js";
import { MAX_SIGNAL_LENGTH } from "../limits.js";
import { loginCommandOf, SETUP_INSTALL, setupGuideOf } from "../setup-guide.js";
import { drawer, drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, agentAccount, aStanding, BOB, HEARD, idOf } from "../testing/fixtures.js";
import {
  AgentHandOver,
  AgentInvitationPanel,
  AgentStartSteps,
  handOverTo,
  SetupGuideView,
} from "./setup.js";

const drawAgentInvitationPanel = drawer(AgentInvitationPanel, {
  onInvite: nothing,
  onRevoke: nothing,
});

describe("the steps of an account that has no login (ADR-0393)", () => {
  it("say that it is given one first, offer that to whoever may, and take no invitation before", () => {
    const steps = (giveLogin?: ReactNode) =>
      drawn(
        <AgentStartSteps
          login="@mira"
          provider="Google"
          signedIn={false}
          invited={false}
          onMachine={false}
          heard={false}
          invitation={<button type="button">invite</button>}
          giveLogin={giveLogin}
        />,
      );
    const none = steps();
    expect(none).toContain("It has no login yet.");
    expect(none).not.toContain("invite<");
    expect(none).not.toContain("@mira,");
    expect(steps(<p>the login</p>)).toContain("the login");
    expect(none).toMatch(/sc-step sc-step-next" aria-current="step">[\s\S]*?signs in with/);
  });
});

describe("the agent accounts (ADR-0084)", () => {
  it("says what stands between an account just added and one at work, each step done as the console sees it", () => {
    const steps = (props: Partial<Parameters<typeof AgentStartSteps>[0]>) =>
      drawn(
        <AgentStartSteps
          login="mira@acme.example"
          provider="Google"
          signedIn={false}
          invited={false}
          onMachine={false}
          heard={false}
          invitation={<button type="button">invite</button>}
          {...props}
        />,
      );
    const fresh = steps({});
    // The four, in order, the first one next; the account is named, and when it has to be there.
    expect(fresh.match(/<span class="sc-step-title">([^<]+)/g)).toEqual([
      '<span class="sc-step-title">The account it signs in with',
      '<span class="sc-step-title">An invitation',
      '<span class="sc-step-title">On its machine',
      '<span class="sc-step-title">Its runner',
    ]);
    expect(fresh).toContain('<li class="sc-step sc-step-next" aria-current="step">');
    expect(fresh).toContain(
      "mira@acme.example, at Google. It is made there where it is not yet, and what it signs in with is asked for once, on its machine.",
    );
    // The machine asks where it stands: whoever is there, a person or an agent that holds it.
    expect(fresh).toContain("It asks there for the account&#x27;s sign-in, and goes on by itself.");
    expect(fresh).toContain(">invite</button>");
    expect(fresh).not.toContain(">Done<");
    expect(fresh).not.toMatch(/a person makes|terms/i);
    // A login at a git host goes to whoever registers it: the step says what the account's first
    // sign-in is held to (ADR-0126), and marks the account not confirmed where the host did not
    // say which account the login is. A console older than the answer says nothing: the login.
    const atGitHost = steps({ login: "acme-mira", provider: "GitHub" });
    expect(atGitHost).toContain(
      "acme-mira, at GitHub. Not confirmed: the host was not asked which account that is. It has to be there already, an account the organization holds: until it has signed in here, whoever holds that login is let in as this account.",
    );
    expect(atGitHost).toContain('<span class="sc-badge sc-badge-warning">Not confirmed</span>');
    expect(atGitHost).not.toContain("It is made there where it is not yet");
    expect(steps({ login: "acme-mira", provider: "GitHub", firstSignIn: "login" })).toBe(atGitHost);
    const confirmed = steps({ login: "acme-mira", provider: "GitHub", firstSignIn: "account" });
    expect(confirmed).toContain(
      "acme-mira, at GitHub. Confirmed there: that account alone is let in as this one, whatever it is called by then.",
    );
    expect(confirmed).not.toContain("Not confirmed");
    expect(confirmed).not.toContain("whoever holds that login");
    const byMember = steps({ login: "acme-mira", provider: "GitHub", firstSignIn: "member" });
    expect(byMember).toContain(
      "acme-mira, at GitHub. Not confirmed: the organization there has no member called so, or could not be asked. It is let in once it is a member there, and nobody else is under that login.",
    );
    expect(byMember).toContain(">Not confirmed</span>");
    // A Workspace makes its own addresses: nothing is held, whatever is answered, and once the
    // account has signed in nothing is marked.
    expect(fresh).not.toContain("Not confirmed");
    expect(
      steps({ login: "acme-mira", provider: "GitHub", firstSignIn: "login", signedIn: true }),
    ).not.toContain("Not confirmed");
    // An invitation stands: the machine is next.
    const invited = steps({ invited: true });
    expect(invited.match(/>Done</g)).toHaveLength(1);
    expect(invited.indexOf("sc-step-next")).toBeGreaterThan(invited.indexOf("An invitation"));
    // Its command signed in on a machine: the account signed in, and the invitation did its work.
    const onMachine = steps({ onMachine: true });
    expect(onMachine.match(/>Done</g)).toHaveLength(3);
    expect(onMachine).toContain("It has signed in as mira@acme.example.");
    expect(onMachine).toContain("Its command is signed in as the account.");
    expect(onMachine).not.toContain(">invite</button>");
    // Heard from: every step is done, whatever else was seen.
    const heard = steps({ heard: true });
    expect(heard.match(/>Done</g)).toHaveLength(4);
    expect(heard).not.toContain("sc-step-next");
    expect(heard).toContain("Its runner is heard from.");
  });
});

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const WHEN = HEARD;

  it("shows the invitation under the account: the one line once, and never the code again (ADR-0088)", () => {
    const invitation = { createdAt: WHEN, expiresAt: "2026-11-17T14:02:11.000Z", by: ALICE };
    const command = "console agent setup --console https://console.test --code ABCD-EFGH";
    const guideHref = (code: string) => `/setup/${code}`;
    // None stands: what an invitation is, and the way to make one.
    const none = drawAgentInvitationPanel({ invitation: null, guideHref });
    expect(none).toContain("No invitation stands.");
    expect(none).toContain("Its code is no credential");
    expect(none).toContain(">Make an invitation</button>");
    expect(none).not.toContain("Take it away");
    // Under the steps of an account that is getting started, the step says what it is.
    expect(drawAgentInvitationPanel({ invitation: null, intro: false, guideHref })).not.toContain(
      "Its code is no credential",
    );
    // Just made: the sentence and the command to copy, the guide's address, and its day.
    const made = drawAgentInvitationPanel({
      invitation,
      made: { invitation, code: "ABCD-EFGH", command },
      guideHref,
    });
    // The line has whoever is given it install what is missing and ask for a sign-in alone
    // (ADR-0140).
    expect(made).toContain(
      `<pre class="sc-code">Set this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (npm i -g @skillcdn/console). Then run ${command} and do what it prints. Ask me only for a sign-in or an administrator&#x27;s password.</pre>`,
    );
    expect(made).toContain(`<pre class="sc-code">${command}</pre>`);
    // The sentence is said by whoever reads the page, so it is in their language: the command
    // and the install as written, the words between them from the pack.
    const madeInKorean = drawAgentInvitationPanel(
      { invitation, made: { invitation, code: "ABCD-EFGH", command }, guideHref },
      KOREAN,
    );
    expect(madeInKorean).toContain(
      `<pre class="sc-code">이 머신을 에이전트 계정용으로 설정해. Node.js 24 이상과 콘솔 명령(npm i -g @skillcdn/console)이 없으면 먼저 설치하고, ${command} 를 실행해서 출력되는 대로 진행해. 없는 것은 묻지 말고 직접 설치하고, 로그인이나 관리자 비밀번호가 필요할 때만 나한테 물어봐.</pre>`,
    );
    expect(madeInKorean).toContain(`<pre class="sc-code">${command}</pre>`);
    expect(madeInKorean).not.toContain("Install what is missing yourself");
    expect(made).toContain('href="/setup/ABCD-EFGH"');
    expect(made).toContain("The code is shown this once.");
    expect(made).toContain(">Make it again</button>");
    expect(made).toContain(">Take it away</button>");
    // Standing, read again: who made it and until when, and no code anywhere.
    const standsThere = drawAgentInvitationPanel({ invitation, guideHref });
    expect(standsThere).toContain("An invitation stands until");
    expect(standsThere).toContain("made by Alice Example");
    expect(standsThere).not.toContain("ABCD");
    expect(standsThere).not.toContain("console agent setup");
    // Not read yet: nothing is said of it, and nothing is made over it.
    const unread = drawAgentInvitationPanel({ invitation: undefined, guideHref });
    expect(unread).not.toContain("No invitation stands.");
    expect(unread).toMatch(/<button[^>]*disabled=""[^>]*>Make an invitation<\/button>/);
  });

  it("shows the guide a code opens, in its order, with every line to copy as it is (ADR-0088)", () => {
    const setup = {
      account: {
        handle: "mira",
        name: "<b>Mira</b>",
        title: "Release engineer",
        login: "carol",
        host: "gh" as const,
        avatarParts: null,
      },
      driver: null,
      workspace: {
        name: "Acme",
        handle: "acme",
        domain: null,
        services: { git: { kind: "github", organization: "acme" } },
      },
      console: { url: "https://console.test" },
      expiresAt: "2026-11-17T14:02:11.000Z",
    };
    const guide = setupGuideOf(setup, "ABCD-EFGH");
    const seen = drawn(<SetupGuideView guide={guide} account={setup.account} />);
    // The guide names the account by its handle, and the page says to a person what it is
    // called: words, never markup.
    expect(seen).toContain(">Setting up @mira</h1>");
    expect(seen).toContain(">&lt;b&gt;Mira&lt;/b&gt;, Release engineer</p>");
    expect(seen).not.toContain("<b>Mira</b>");
    expect(seen).toContain("signs in there as <code>carol</code> through GitHub");
    expect(seen).toContain("The invitation is good until");
    // The line first, then what has to be there: what a person acts on stands open.
    const open = seen.slice(0, seen.indexOf("<details"));
    expect(open).toContain("1. The one line");
    expect(open).toContain('<pre class="sc-code">Set this machine up for an agent account.');
    expect(open).toContain("2. What has to be there");
    expect(open).toContain("Whoever prepares the machine");
    // What stands folded is not all the agents' own: they ask for what they cannot do.
    expect(
      open
        .trimEnd()
        .endsWith(
          "The agents do the rest, and ask for what they cannot. Open a part to read it.</p>",
        ),
    ).toBe(true);
    // The rest is there whole, folded: the machine's part, and what the agent does after it.
    expect(seen.match(/<details class="sc-panel sc-setup-section"><summary/g)).toHaveLength(4);
    expect(seen).not.toContain("<details open");
    expect(seen).toContain("3. On the machine");
    expect(seen).toContain("Then stop");
    expect(seen).toContain("Signing in elsewhere, in a browser");
    expect(seen).toContain(
      '<pre class="sc-code">Set this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (npm i -g @skillcdn/console). Then run console agent setup --console https://console.test --code ABCD-EFGH and do what it prints. Ask me only for a sign-in or an administrator&#x27;s password.</pre>',
    );
    // English says nothing of the guide's language; another language says the guide is English.
    expect(seen).not.toContain(" · </p>");
    const korean = drawnIn(KOREAN, <SetupGuideView guide={guide} account={setup.account} />);
    expect(korean).toContain("머신 준비 담당");
    expect(korean).toContain("나머지는 에이전트가 진행하고, 할 수 없는 일은 물어봅니다.");
    expect(korean).toContain("가이드 본문은 에이전트가 읽는 그대로 영어입니다");
    expect(korean).toContain("1. The one line");
  });
});

describe("the setup of an agent account handed to an agent (ADR-0336)", () => {
  const mira = agentAccount({ title: "Release engineer" });
  const at = (person: RestPerson, over: Partial<RestAgent> = {}): RestAgent => ({
    person,
    manager: ALICE,
    supervised: true,
    state: aStanding("running", "started"),
    runner: null,
    ...over,
  });
  const account = (end: number, handle: string, over: Partial<RestPerson> = {}): RestPerson =>
    agentAccount({ id: idOf(end), login: handle, handle, name: handle, managerId: null, ...over });
  const ops = account(20, "ops", { role: "admin" });
  const to = (of: RestPerson, agents: readonly RestAgent[], people: readonly RestPerson[] = []) =>
    handOverTo(of, agents, [ALICE, BOB, ...agents.map(({ person }) => person), ...people, of]).map(
      ({ person }) => person.handle,
    );

  it("is offered to an administrator, in the line or out of it", () => {
    expect(to(mira, [at(ops)])).toEqual(["ops"]);
    expect(to({ ...mira, managerId: ops.id }, [at(ops)])).toEqual(["ops"]);
  });

  it("is offered to its manager, and to its manager's manager, through a person too", () => {
    const lead = account(21, "lead");
    const head = account(22, "head");
    expect(to({ ...mira, managerId: lead.id }, [at(lead)])).toEqual(["lead"]);
    const under = { ...lead, managerId: head.id };
    expect(to({ ...mira, managerId: lead.id }, [at(head), at(under)])).toEqual(["lead", "head"]);
    const between = { ...BOB, managerId: head.id };
    expect(
      handOverTo({ ...mira, managerId: BOB.id }, [at(head)], [between, head]).map(
        ({ person }) => person.id,
      ),
    ).toEqual([head.id]);
  });

  it("is offered to nobody who does not supervise it: a colleague, a report, a report's report, itself", () => {
    const peer = account(23, "peer", { managerId: ALICE.id });
    const report = account(24, "report", { managerId: mira.id });
    const below = account(25, "below", { managerId: report.id });
    expect(to(mira, [at(peer), at(report), at(below), at(mira)])).toEqual([]);
    // Nobody supervises themselves, an account that administers neither.
    expect(to({ ...ops, managerId: ALICE.id }, [at(ops)])).toEqual([]);
  });

  it("is offered to nobody the reader does not supervise, who is out, or whose runner takes no word", () => {
    expect(to(mira, [at(ops, { supervised: false })])).toEqual([]);
    expect(to(mira, [at({ ...ops, status: "deactivated" })])).toEqual([]);
    expect(to(mira, [at(ops, { state: null })])).toEqual([]);
    expect(to(mira, [at(ops, { state: aStanding("stopped", "stopped") })])).toEqual([]);
    expect(to(mira, [at(ops, { state: aStanding("unheard", "unheard") })])).toEqual([]);
    // One that could not go on, or whose model refused, tries again at the next word.
    expect(to(mira, [at(ops, { state: aStanding("failed", "crashed") })])).toEqual(["ops"]);
    expect(to(mira, [at(ops, { state: aStanding("refused", "model_refused") })])).toEqual(["ops"]);
  });

  it("names its own manager first, then the administrators by handle, then who else is above it", () => {
    const top = account(26, "aaa");
    const lead = account(27, "lead", { managerId: top.id });
    const more = account(28, "admin-b", { role: "admin" });
    expect(to({ ...mira, managerId: lead.id }, [at(top), at(ops), at(more), at(lead)])).toEqual([
      "lead",
      "admin-b",
      "ops",
      "aaa",
    ]);
  });

  const handOver = drawer(AgentHandOver, {
    handle: "mira",
    to: [],
    origin: "https://console.test",
    onHandOver: async () => true,
  });

  it("leads with the press, and keeps the words for an agent of one's own folded under it", () => {
    const one = handOver({ to: [at(ops)] });
    expect(one).toContain(">Hand it to ops</span></button>");
    expect(one).not.toContain("<select");
    expect(one.indexOf("<button")).toBeLessThan(one.indexOf("<details"));
    expect(one).toContain("What to say to an agent of your own</summary>");
    // More than one is a choice beside the press, the first of them proposed.
    const lead = account(27, "lead", { name: "Lead" });
    const two = handOver({ to: [at(lead), at(ops)] });
    expect(two).toContain('aria-label="Whom to hand it to"');
    expect(two.match(/<option[^>]*>([^<]*)/g)).toHaveLength(2);
    expect(two).toContain(">Hand it to Lead</span></button>");
    expect(handOver({ to: [at(ops)], busy: true })).toMatch(
      / disabled=""[^>]*><span[^>]*>Hand it to ops</,
    );
    expect(handOver({ to: [at(ops)] }, KOREAN)).toContain(">ops에게 맡기기</span></button>");
  });

  it("gives way, once pressed, to whom it went to, with the way to hand it over again folded under that", () => {
    const lead = account(27, "lead", { name: "Lead" });
    const handed = handOver({ to: [at(lead), at(ops)], handed: ops });
    expect(handed).not.toContain("Hand the setup to an agent");
    expect(handed).toContain("Handed to ops");
    expect(handed).toContain('<a href="/agents/ops">What ops is doing</a>');
    const open = handed.slice(0, handed.indexOf("<details"));
    expect(open).not.toContain("<button");
    // Folded: the one it went to stands proposed, and whoever else it can go to is a choice.
    expect(handed).toContain("Hand it over again</summary>");
    expect(handed).toMatch(/<option[^>]* selected="">ops \(@ops\)</);
    expect(handed).toContain(">Hand it to ops</span></button>");
    expect(handOver({ to: [at(ops)], handed: ops }, KOREAN)).toContain("다시 맡기기</summary>");
    // It takes no word any more: the page says so of it still, and offers the words alone.
    const gone = handOver({ to: [], handed: ops });
    expect(gone).toContain("Handed to ops");
    expect(gone).not.toMatch(/<details|Hand it over again/);
  });

  it("says of one that may not begin at once why", () => {
    const limit = "its product&#x27;s usage limit is reached";
    const limited = at(ops, { state: aStanding("failed", "usage_limit") });
    expect(handOver({ to: [at(ops)] })).not.toContain(limit);
    expect(handOver({ to: [limited] })).toContain(`>${limit}</span>`);
    expect(handOver({ to: [at(account(27, "lead")), limited] })).toContain(
      `(@ops), ${limit}</option>`,
    );
    // Handed to it, the page says so too, beside its name.
    const handed = handOver({ to: [limited], handed: ops });
    expect(handed.slice(0, handed.indexOf("<details"))).toContain(limit);
  });

  it("offers the words alone, open, where there is no agent account to hand it to", () => {
    const none = handOver({});
    expect(none).not.toMatch(/Hand it to|<details|<select/);
    expect(none).toContain("<p>What to say to an agent of your own</p>");
    expect(none).toContain("on the console at https://console.test, to the end");
  });

  it("says in the words what is asked, by which skill and what a person is asked for, and no code", () => {
    const words = en.agents.page.start.handOver;
    const said = words.text("mira");
    expect(said.split("\n")).toEqual([
      "Set up the agent account @mira on the console, to the end: until its runner is heard from.",
      "Go by the skill running-an-agent, beside the one console whoami names. Make the invitation yourself: console agent invite mira --out <file>",
      "Do everything you can yourself, and leave to @mira what its first message from the console has it do.",
      "Ask me only for what takes a person: a sign-in to approve, a sign-up that asks for a person, something that costs.",
    ]);
    // An agent account has the command, signed in at the console that tells it. The reader's own
    // agent is told how it is had, and acts at this console whichever its command goes to.
    expect(said).not.toMatch(/npm i|--url/);
    const at = {
      origin: "https://console.test",
      install: SETUP_INSTALL,
      login: loginCommandOf("https://console.test"),
    };
    const own = words.text("mira", at);
    expect(own.split("\n").slice(0, 3)).toEqual([
      "Set up the agent account @mira on the console at https://console.test, to the end: until its runner is heard from.",
      "Where the console command is missing: npm i -g @skillcdn/console. Where it is not signed in there: console login --url https://console.test",
      "Go by the skill running-an-agent, beside the one console whoami --url https://console.test names. Make the invitation yourself: console agent invite mira --out <file> --url https://console.test",
    ]);
    expect(own.split("\n").slice(3)).toEqual(said.split("\n").slice(2));
    const korean = ko.agents.page.start.handOver.text("mira", at);
    expect(ko.agents.page.start.handOver.text("mira")).not.toMatch(/npm i|--url/);
    for (const kept of [
      "https://console.test",
      "npm i -g @skillcdn/console",
      "console login --url https://console.test",
      "console whoami --url https://console.test",
      "console agent invite mira --out",
    ]) {
      expect(own).toContain(kept);
      expect(korean).toContain(kept);
    }
    // The invitation is made at the page's console, whichever others the agent is signed in at.
    expect(korean).toMatch(
      /console agent invite mira --out <[^>]+> --url https:\/\/console\.test$/m,
    );
    for (const text of [said, own, korean]) {
      expect(text).not.toMatch(/--code|[A-Z0-9]{4}-[A-Z0-9]{4}/);
      // An address stands apart from the words around it, a particle among them.
      expect(text).not.toMatch(/https:\/\/console\.test[^\s,]/);
      expect(text.length).toBeLessThan(MAX_SIGNAL_LENGTH / 4);
    }
  });
});
