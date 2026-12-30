import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE } from "../testing/fixtures.js";
import { outsideHref } from "../workspace-lines.js";
import { HeadNotice, Shell } from "./shell.js";
import { SignIn } from "./sign-in.js";

describe("the shell and signing in", () => {
  it("opens a group of plugins from a tab over the page, and lists them one by one in the menu", () => {
    const group = {
      href: "/plugins/hello/greetings",
      label: "Operations",
      current: true,
      children: [
        { href: "/plugins/hello/greetings", label: "Hello", current: true },
        { href: "/plugins/call/room", label: "Call", current: false },
      ],
    };
    const html = drawn(
      <Shell title="Acme" nav={[group]} menu={[group]} person={ALICE} onNavigate={nothing}>
        <p>content</p>
      </Shell>,
    );
    // The tab is a button that opens a popover: in the top layer, where the row of tabs, which
    // scrolls sideways and clips what hangs out of it, clips nothing of the list.
    expect(html).toContain('class="sc-tab sc-tab-summary sc-tab-current"');
    expect(html).toMatch(/<button[^>]* popovertarget="[^"]+"/i);
    expect(html).toMatch(/<div[^>]* popover="auto"[^>]* class="sc-menu-panel sc-tab-group-panel"/);
    // In the list and in the person's menu alike, each plugin of the group is a link of its own.
    expect(html.match(/href="\/plugins\/call\/room"/g)).toHaveLength(2);
    expect(html).toContain('<p class="sc-menu-heading">Operations</p>');
    // The list names each alone, the page's own marked; so does the menu.
    expect(html).toContain('class="sc-menu-link sc-group-link" aria-current="page">Hello</a>');
    expect(html).toContain('class="sc-menu-link sc-group-link">Call</a>');
  });

  it("stops a long name of a tab short, its title saying it whole", () => {
    const long = "Customer relationships and the sales pipeline";
    const html = drawn(
      <Shell
        title="Acme"
        nav={[
          { href: "/work", label: "My work", current: true },
          { href: "/plugins/crm/home", label: long, current: false },
        ]}
        person={ALICE}
        onNavigate={nothing}
      >
        <p>content</p>
      </Shell>,
    );
    expect(html).toContain(`title="${long}"`);
    expect(html).toContain(`<span class="sc-tab-label">${long}</span>`);
    // A short name has no title to say it again.
    expect(html).not.toContain('title="My work"');
    // Hangul runs about twice as wide: a name of fifteen syllables may stop short, and has one.
    const korean = "인사와 급여와 근태를 한곳에서 관리";
    const wide = drawn(
      <Shell
        title="Acme"
        nav={[
          { href: "/plugins/hr/home", label: korean, current: false },
          { href: "/plugins/leave/home", label: "휴가", current: false },
        ]}
        person={ALICE}
        onNavigate={nothing}
      >
        <p>content</p>
      </Shell>,
    );
    expect(wide).toContain(`title="${korean}"`);
    expect(wide).not.toContain('title="휴가"');
  });

  it("says what the console has to say of every page first at the end of the head, for whoever hears a page too", () => {
    const shell = (notice?: ReactNode) =>
      drawn(
        <Shell
          title="Acme"
          nav={[]}
          person={ALICE}
          notice={notice}
          notifications={<span>the bell</span>}
          onNavigate={nothing}
        >
          <p>content</p>
        </Shell>,
      );
    // The place is there before there is anything to say, so that what comes into it is read out.
    expect(shell()).toContain('<div class="sc-header-end"><div role="status"></div>');
    const html = shell(
      <HeadNotice
        label="New version"
        tone="accent"
        title="There is a new version"
        body="Copy what you are writing first."
        action={<button type="button">Open it</button>}
      />,
    );
    expect(html).toContain('<div role="status"><details class="sc-menu sc-head-notice">');
    expect(html).toContain('<span class="sc-badge sc-badge-accent">New version</span></summary>');
    // Closed until it is pressed, and then what to do about it stands with the words.
    expect(html).not.toContain("<details open");
    expect(html).toMatch(
      /There is a new version<\/p><p>Copy what[^<]*<\/p><div class="sc-empty-action"><button/,
    );
    expect(html.indexOf("New version")).toBeLessThan(html.indexOf("the bell"));
  });

  it("names the board, the pages and the person", () => {
    const html = drawn(
      <Shell
        title="Acme"
        project={{ name: "The web app", href: "/projects/web" }}
        nav={[
          { href: "/projects/web", label: "Board", current: true },
          { href: "/projects/web/decisions", label: "Decisions", current: false, count: 2 },
        ]}
        menu={[{ href: "/agents", label: "Agents", current: false }]}
        languages={[
          { tag: "en", label: "English", current: true },
          { tag: "ko", label: "한국어", current: false },
        ]}
        onLanguage={nothing}
        person={ALICE}
        live={true}
        onNavigate={nothing}
        onSignOut={nothing}
      >
        <p>content</p>
      </Shell>,
    );
    expect(html).toContain("Acme");
    expect(html).not.toContain("sc-brand-symbol");
    const branded = drawn(
      <Shell
        title="Acme"
        brand={{ symbol: "/brand/symbol.svg" }}
        nav={[]}
        person={undefined}
        onNavigate={nothing}
      >
        <p>content</p>
      </Shell>,
    );
    expect(branded).toContain('class="sc-brand-symbol" src="/brand/symbol.svg"');
    expect(html).toContain('class="sc-tab sc-tab-current"');
    expect(html).toContain('class="sc-menu"');
    expect(html).toContain('lang="ko"');
    expect(html).toContain("한국어");
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('href="/agents"');
    expect(html).toContain('class="sc-crumb-link" href="/projects/web"');
    expect(html).toContain("The web app");
    expect(html).toContain('aria-current="page"');
    expect(html).toContain('class="sc-nav-count">2<');
    expect(html).toContain("Sign out");
    expect(html).toContain("sc-live-on");
  });

  it("says whom a provider lets in only while anybody new may come in", () => {
    const saidAfter = (failure?: "full" | "suspended" | "expired") =>
      drawn(
        <SignIn
          title="Acme"
          providers={[{ key: "gh", label: "GitHub", admits: { organization: null, domains: [] } }]}
          returnTo="/"
          failure={failure}
        />,
      ).includes("sc-sign-in-admits");
    expect([saidAfter(), saidAfter("expired")]).toEqual([true, true]);
    expect([saidAfter("full"), saidAfter("suspended")]).toEqual([false, false]);
  });

  it("offers the way to each provider, and says why the last try did not complete", () => {
    const html = drawn(
      <SignIn
        title="Acme"
        providers={[
          { key: "gh", label: "GitHub", admits: { organization: "acme", domains: [] } },
          {
            key: "google",
            label: "Google",
            admits: { organization: null, domains: ["example.com"] },
          },
        ]}
        returnTo="/decisions"
        failure="refused"
      />,
    );
    expect(html).toContain('href="/auth/gh/login?return_to=%2Fdecisions"');
    expect(html).toContain('href="/auth/google/login?return_to=%2Fdecisions"');
    expect(html).toContain("Sign in with GitHub");
    expect(html).toContain("Sign in with Google");
    // Each button carries the provider's mark, and says under it who gets in through it.
    expect(html.match(/class="sc-sign-in-mark/g)).toHaveLength(2);
    // Whom an administrator added gets in whatever the organization or the domain (ADR-0346).
    expect(html).toContain(
      "For the members of acme, the organization at GitHub, and the people an administrator added.",
    );
    expect(html).toContain("For accounts at example.com, and the people an administrator added.");
    expect(html).not.toContain("aria-busy");
    expect(html).toContain("not a member");
    // A workspace that says nothing to whoever cannot sign in shows the page as it was: the
    // refusal's words alone, no line under the ways, and no way to a page nobody named.
    expect(html).toContain(
      '<div class="sc-callout-body">This account is not a member of the workspace. Ask an administrator of it to add you.</div>',
    );
    expect(html).not.toContain("sc-note");
    expect(html).not.toContain('target="_blank"');
    expect(
      drawn(
        <SignIn
          title="Acme"
          providers={[
            { key: "gh", label: "GitHub", admits: { organization: "acme", domains: [] } },
          ]}
          returnTo="/decisions"
          failure="refused"
          help={{ note: null, link: null }}
        />,
      ),
    ).not.toContain("sc-note");
    // Whom to ask is an administrator of the board, in both packs: whoever runs a deployment of
    // several workspaces adds nobody to one.
    expect(
      drawnIn(
        KOREAN,
        <SignIn
          title="Acme"
          providers={[
            { key: "gh", label: "GitHub", admits: { organization: "acme", domains: [] } },
          ]}
          returnTo="/decisions"
          failure="refused"
        />,
      ),
    ).toContain(
      '<div class="sc-callout-body">이 계정은 이 워크스페이스의 멤버가 아닙니다. 관리자에게 추가를 요청하세요.</div>',
    );
    // A way with neither names the listings.
    const plain = drawn(
      <SignIn
        title="Acme"
        providers={[
          { key: "google", label: "Google", admits: { organization: null, domains: [] } },
        ]}
        returnTo="/"
      />,
    );
    expect(plain).toContain("For the people an administrator added.");
    const marked = drawn(
      <SignIn
        title="Acme"
        brand={{ wordmark: "/brand/wordmark.svg" }}
        providers={[]}
        returnTo="/"
      />,
    );
    expect(marked).toContain('class="sc-sign-in-wordmark" src="/brand/wordmark.svg"');
    const nobody = drawn(<SignIn title="Acme" providers={[]} returnTo="/" />);
    expect(nobody).not.toContain("/auth/gh/login");
    expect(nobody).toContain("Nobody can sign in here yet");
  });

  it("shows whoever cannot sign in the workspace's line and its link, as text and an address over https (ADR-0346)", () => {
    const page = (help: { note?: string | null; link?: string | null }, refused = false) =>
      drawn(
        <SignIn
          title="Acme"
          providers={[
            { key: "gh", label: "GitHub", admits: { organization: "acme", domains: [] } },
          ]}
          returnTo="/"
          help={help}
          keptHref="/kept"
          {...(refused ? { failure: "refused" as const } : {})}
        />,
      );
    const link =
      '<a href="https://chat.example/join" target="_blank" rel="noopener noreferrer">Not a member yet? Ask to join.</a>';
    const both = page({
      note: "Not a member yet? Ask to join.",
      link: "https://chat.example/join",
    });
    // Under the ways, once, where nothing was refused.
    expect(both).toContain(`<p class="sc-note">${link}</p>`);
    expect(both.split(link)).toHaveLength(2);
    // On a refusal it is said where the account is told so, which is who it is for, and once.
    const refused = page(
      { note: "Not a member yet? Ask to join.", link: "https://chat.example/join" },
      true,
    );
    expect(refused).toContain(
      `<div class="sc-callout-body"><p>This account is not a member of the workspace. Ask an administrator of it to add you.</p><p>${link}</p></div>`,
    );
    expect(refused.split(link)).toHaveLength(2);
    expect(refused).not.toContain("sc-note");
    // A line alone is text, and an address alone is its own words.
    expect(page({ note: "Ask Dana at the front desk." })).toContain(
      '<p class="sc-note">Ask Dana at the front desk.</p>',
    );
    expect(page({ link: "https://chat.example/join" })).toContain(
      '<a href="https://chat.example/join" target="_blank" rel="noopener noreferrer">https://chat.example/join</a>',
    );
    // Whatever was written is text: no markup of it is drawn, and nothing but https is a link.
    const marked = page({ note: "<b>join</b>", link: "javascript:alert(1)" });
    expect(marked).toContain('<p class="sc-note">&lt;b&gt;join&lt;/b&gt;</p>');
    expect(marked).not.toContain("javascript:");
    expect(page({ note: "Join", link: "http://chat.example/join" })).not.toContain("http://");
    expect(outsideHref("https://chat.example/join")).toBe("https://chat.example/join");
    for (const address of ["http://chat.example", "//chat.example", "https://a b", "", null]) {
      expect(outsideHref(address)).toBeUndefined();
    }
    // The way to what the console keeps (ADR-0347), a page of the console's own.
    expect(both).toContain('<p class="sc-fine"><a href="/kept">What this console keeps</a></p>');
  });
});
