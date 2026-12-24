import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { setupGuideOf } from "../setup-guide.js";
import { drawer, drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, HEARD } from "../testing/fixtures.js";
import { AgentInvitationPanel, AgentStartSteps, SetupGuideView } from "./setup.js";

const drawAgentInvitationPanel = drawer(AgentInvitationPanel, {
  onInvite: nothing,
  onRevoke: nothing,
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
      `<pre class="sc-code">이 머신을 에이전트 계정용으로 설정하세요. 없는 것은 묻지 말고 직접 설치하세요: 먼저 Node.js 24 이상과 명령(npm i -g @skillcdn/console). 그다음 ${command} 를 실행하고 출력되는 대로 진행하세요. 로그인이나 관리자 비밀번호가 필요할 때만 저에게 물어보세요.</pre>`,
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
    // What the account is called is words, never markup.
    expect(seen).toContain("Setting up @mira (&lt;b&gt;Mira&lt;/b&gt;, Release engineer)");
    expect(seen).not.toContain("<b>Mira</b>");
    expect(seen).toContain("signs in there as <code>carol</code> through GitHub");
    expect(seen).toContain("The invitation is good until");
    // The line first, then what has to be there: what a person acts on stands open.
    const open = seen.slice(0, seen.indexOf("<details"));
    expect(open).toContain("1. The one line");
    expect(open).toContain('<pre class="sc-code">Set this machine up for an agent account.');
    expect(open).toContain("2. What has to be there");
    expect(open).toContain("Whoever prepares the machine");
    expect(open.trimEnd().endsWith("Open a part to read what they do.</p>")).toBe(true);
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
    expect(korean).toContain("나머지는 에이전트가 스스로 합니다.");
    expect(korean).toContain("가이드 본문은 에이전트가 읽는 그대로 영어입니다");
    expect(korean).toContain("1. The one line");
  });
});
