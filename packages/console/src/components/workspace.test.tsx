import { describe, expect, it } from "vitest";
import { type RestWorkspace, SERVICE_KINDS, serviceShapeOf } from "../api.js";
import { DEFAULT_LANGUAGES, ENGLISH, KOREAN } from "../i18n/index.js";
import { servicesAnswerOf } from "../services.js";
import { drawn, drawnIn, metersOf, nothing, textOf } from "../testing/drawing.js";
import {
  deviceTimeZone,
  type MessengerSlot,
  messengerAdded,
  messengerChanged,
  messengerRemoved,
  messengersToAdd,
  messengersWithoutRoom,
  offsetOf,
  serviceNamed,
  timeZoneGroups,
  WorkspaceServicesForm,
  type WorkspaceServicesHeld,
  WorkspaceServicesView,
  WorkspaceSettingsForm,
  WorkspaceSettingsView,
  WorkspaceUsageView,
  workspaceLinesPatch,
  workspaceLineWords,
  workspaceNamePatch,
  workspaceServicesHeld,
  workspaceServicesPatch,
  workspaceServicesProblems,
} from "./workspace.js";

describe("the workspace's settings", () => {
  const workspace = {
    name: "Acme",
    tokenDaysAtMost: null,
    skills: { source: "https://skillcdn.ai", address: "/gh/acme/skills" },
    peopleVisibility: "everyone",
    weekStart: "auto",
    timeZone: null,
    language: null,
  } as const;
  const at = new Date("2026-01-15T00:00:00Z");

  it("groups the zones by area, the ones with none first, each with its offset", () => {
    const groups = timeZoneGroups(["Europe/Paris", "Asia/Tokyo", "UTC", "Asia/Seoul"], at, [
      "America/New_York",
      undefined,
      "",
    ]);
    expect(groups.map((group) => group.area)).toEqual(["", "America", "Asia", "Europe"]);
    expect(groups[0]?.zones).toEqual([{ name: "UTC", offset: "UTC+00:00" }]);
    expect(groups[1]?.zones).toEqual([{ name: "America/New_York", offset: "UTC-05:00" }]);
    expect(groups[2]?.zones).toEqual([
      { name: "Asia/Seoul", offset: "UTC+09:00" },
      { name: "Asia/Tokyo", offset: "UTC+09:00" },
    ]);
    expect(offsetOf("Nowhere/Nothing", at)).toBeUndefined();
  });

  describe("what the workspace holds (ADR-0365)", () => {
    const usage = {
      items: [
        { bound: "projects", used: 12, limit: 500, near: false },
        { bound: "people", used: 4, limit: 5, near: true },
        { bound: "agentAccounts", used: 3, limit: 3, near: true },
        { bound: "storedBytes", used: 5 * 1024 * 1024, limit: null, near: false },
        { bound: "plugins", used: 1200, limit: null, near: false },
      ],
    };

    it("draws a row a thing: its bound and how near it stands where one is set, what there is alone where none", () => {
      const html = drawn(<WorkspaceUsageView usage={usage} />);
      expect(metersOf(html)).toEqual([
        "Projects · 12 of 500 [3%]",
        "People · Nearly full · 4 of 5 [80%] near",
        "Agent accounts · Full · 3 of 3 [100%] full",
        "Files · 5.0 MB",
        "Plugins that are on · 1,200",
      ]);
      expect(textOf(html)).toContain(
        "Where people, agent accounts or plugins are full, one has to be deactivated or turned off before another is added.",
      );
      // What cannot be made room for here is not full, and nothing is said of it.
      expect(textOf(html)).not.toContain("cannot be deleted here");
    });

    it("says of projects and files that are full that nobody can delete them here, and who can make room", () => {
      for (const bound of ["projects", "storedBytes"]) {
        const full = { items: [{ bound, used: 10, limit: 10, near: true }] };
        const said = textOf(drawn(<WorkspaceUsageView usage={full} />));
        expect(said, bound).toContain(
          "Projects and the files in them cannot be deleted here, and projects put away are counted. Where they are full, ask whoever runs the console for more room.",
        );
        // Nothing sends an administrator to look for a button that is not there.
        expect(said, bound).not.toMatch(/removed|deactivated|turned off/);
        expect(textOf(drawnIn(KOREAN, <WorkspaceUsageView usage={full} />)), bound).toContain(
          "여기서 지울 수 없고",
        );
      }
    });

    it("says nothing of a bound that is full where none is, and nothing of what a bound costs", () => {
      const roomy = drawn(
        <WorkspaceUsageView usage={{ items: usage.items.filter((item) => item.used !== 3) }} />,
      );
      expect(textOf(roomy)).not.toMatch(/are full|cannot be deleted/);
      for (const pack of [ENGLISH, KOREAN]) {
        const said = textOf(drawnIn(pack, <WorkspaceUsageView usage={usage} />)).toLowerCase();
        for (const word of ["plan", "price", "upgrade", "pay", "요금", "결제", "업그레이드"]) {
          expect(said, word).not.toContain(word);
        }
      }
      expect(drawn(<WorkspaceUsageView usage={usage} />)).not.toContain("<a ");
    });

    it("draws it in Korean, the bound before what there is", () => {
      expect(metersOf(drawnIn(KOREAN, <WorkspaceUsageView usage={usage} />)).slice(0, 3)).toEqual([
        "프로젝트 · 500 중 12 [3%]",
        "사람 · 거의 참 · 5 중 4 [80%] near",
        "에이전트 계정 · 가득 참 · 3 중 3 [100%] full",
      ]);
    });

    it("shows what a later console counts by the name it was sent under, and a bound of nothing as full", () => {
      const html = drawn(
        <WorkspaceUsageView
          usage={{
            items: [
              { bound: "constructor", used: 2, limit: null, near: false },
              { bound: "plugins", used: 0, limit: 0, near: true },
            ],
          }}
        />,
      );
      expect(metersOf(html)).toEqual([
        "constructor · 2",
        "Plugins that are on · Full · 0 of 0 [100%] full",
      ]);
    });
  });

  describe("the services its agents work with (ADR-0089)", () => {
    const named = {
      ...workspace,
      handle: "acme",
      domain: "acme.example",
      services: {
        identity: { kind: "google-workspace" },
        git: { kind: "github", organization: "acme" },
        messenger: { kind: "matrix", server: "<b>chat</b>.acme.example" },
      },
    };

    const form = drawn(<WorkspaceServicesForm workspace={named} onSubmit={nothing} />);
    const atGitLab = {
      ...named,
      services: {
        git: { kind: "gitlab", group: "acme/platform", host: "git.acme.example", form: "service" },
      },
    };

    it("shows the services its agents work with, and what an agent is called at each (ADR-0089)", () => {
      const bare = drawn(<WorkspaceServicesView workspace={workspace} />);
      expect(bare.match(/Not set/g)).toHaveLength(5);
      const html = drawn(<WorkspaceServicesView workspace={named} />);
      expect(html).toContain("<dt>Short name</dt><dd>acme</dd>");
      expect(html).toContain("<dt>Domain</dt><dd>acme.example</dd>");
      expect(html).toContain("Google Workspace");
      expect(html).toContain("An agent called mira is mira@acme.example there.");
      expect(html).toContain("GitHub");
      expect(html).toContain("organization: acme");
      expect(html).toContain("An agent called mira is acme-mira there.");
      // A kind the console does not know is named as it came, as text.
      expect(html).toContain("matrix");
      expect(html).toContain("&lt;b&gt;chat&lt;/b&gt;.acme.example");
    });

    it("says which service a field is of, and names the one it does not know by its name", () => {
      // Two services of one kind have fields of one name: what each stands in is named.
      for (const name of ["Sign-in", "Git host"]) {
        const label = new RegExp(`<label id="([^"]+)" class="sc-settings-label"[^>]*>${name}<`);
        const id = label.exec(form)?.[1];
        expect(id).toBeDefined();
        expect(form).toContain(
          `<div class="sc-settings-row" role="group" aria-labelledby="${id}">`,
        );
      }
      const card = /<span id="([^"]+)" class="sc-name">matrix<\/span>/.exec(form)?.[1];
      expect(form).toContain(
        `<div class="sc-sheet sc-messenger" role="group" aria-labelledby="${card}">`,
      );
      expect(form).toContain('aria-label="Remove matrix"');
      // The browser asks for the name where none is written.
      expect(form).toMatch(/<input [^>]*class="sc-input" required="" [^>]*value="matrix"\/>/);
    });

    it("offers to sign in through what people sign in through, and what stands", () => {
      const options = (html: string) =>
        [
          ...(/<select.*?<\/select>/.exec(html)?.[0] ?? "").matchAll(/<option value="([^"]*)"/g),
        ].map(([, kind]) => kind);
      const offered = (services: typeof named.services | { identity: { kind: string } } | object) =>
        options(
          drawn(
            <WorkspaceServicesForm
              workspace={{ ...named, services }}
              signIn={[{ key: "gh" }]}
              onSubmit={nothing}
            />,
          ),
        );
      expect(offered({})).toEqual(["", "github"]);
      expect(offered(named.services)).toEqual(["", "github", "google-workspace"]);
      // One the package does not know is named there where it stands, to be taken away.
      expect(offered({ identity: { kind: "forge" } })).toEqual(["", "github", "*"]);
      // Whoever draws the form without the ways in has every kind the package knows.
      expect(options(form)).toEqual(["", "github", "google-workspace"]);
    });

    it("says what an agent's name there waits for, where it cannot be put together", () => {
      const without = (names: object) =>
        drawn(<WorkspaceServicesForm workspace={{ ...named, ...names }} onSubmit={nothing} />);
      expect(form).not.toContain("An agent has a name there once");
      const short = without({ handle: null });
      expect(short).toContain(
        "An agent has a name there once the short name above is set. A name of your own is written with {workspace}, {agent} and {domain}.",
      );
      expect(short).toContain("An agent called mira is mira@acme.example there.");
      expect(without({ domain: null })).toContain(
        "An agent has a name there once the domain above is set.",
      );
      // One with a mistake in it is none.
      expect(without({ handle: "Acme Corp" })).toContain("once the short name above is set.");
    });

    it("offers each role the kinds it may have, none, and another", () => {
      expect(form).toContain('value="acme"');
      expect(form).toContain(
        '<option value="google-workspace" selected="">Google Workspace</option>',
      );
      // Each role offers the kinds it may have, none, and another.
      expect(form.match(/<option value="github"/g)).toHaveLength(2);
      expect(form.match(/<option value="\*"/g)).toHaveLength(1);
      expect(form).toContain('placeholder="{workspace}-{agent}"');
      // The kind it does not know is shown as another, by its name.
      const other = drawn(
        <WorkspaceServicesForm
          workspace={{ ...named, services: { git: { kind: "forge" } } }}
          onSubmit={nothing}
        />,
      );
      expect(other).toContain('<option value="*" selected="">Another</option>');
      expect(other).toContain('value="forge"');
      // Nothing changed yet: nothing to save.
      expect(/<button[^>]*type="submit"[^>]*>/.exec(form)?.[0]).toContain('disabled=""');
    });

    it("names a GitLab with its group, its host and the form of account an agent has there", () => {
      // A GitLab is a git host and nothing else, named with its group, its host and the form of
      // account an agent has there: a person's, or the host's own for a machine.
      expect(form.match(/<option value="gitlab"/g)).toHaveLength(1);
      const gitlab = drawn(<WorkspaceServicesForm workspace={atGitLab} onSubmit={nothing} />);
      expect(gitlab).toContain('<option value="gitlab" selected="">GitLab</option>');
      expect(gitlab).toContain(">Group</label>");
      expect(gitlab).toContain('value="acme/platform"');
      expect(gitlab).toContain(">Host, where it is not gitlab.com</label>");
      expect(gitlab).toContain('<option value="service" selected="">A service account</option>');
      expect(gitlab).toContain(
        "A service account is the host&#x27;s own form for a machine, and signs in at no page.",
      );
      // A form is named by what it is, in every language, and never by who makes an account of
      // it, which is the organization's to say (ADR-0094).
      expect(gitlab).toContain('<option value="">A person&#x27;s account</option>');
      const gitlabInKorean = drawnIn(
        KOREAN,
        <WorkspaceServicesForm workspace={atGitLab} onSubmit={nothing} />,
      );
      expect(gitlabInKorean).toContain('<option value="">일반 계정</option>');
      expect(gitlab).not.toMatch(/a person makes|person's to make/i);
      expect(gitlabInKorean).not.toMatch(/사람이 만드는|사람이 만든/);
      expect(drawn(<WorkspaceServicesView workspace={atGitLab} />)).toContain(
        "An agent called mira is acme-mira there.",
      );
    });

    it("names a Discord by its server, an id", () => {
      const atDiscord = {
        ...named,
        services: { messenger: { kind: "discord", server: "112233445566778899" } },
      };
      const discord = drawn(<WorkspaceServicesForm workspace={atDiscord} onSubmit={nothing} />);
      expect(discord).toContain('class="sc-name">Discord</span>');
      expect(discord).toContain(">Server ID</label>");
      expect(discord).toContain('value="112233445566778899"');
      // Its id is had from a link anyone copies there, and nobody is sent into a developer mode.
      expect(discord).toContain("Paste the link of any channel or message in the server");
      expect(discord).not.toMatch(/Developer Mode/i);
      // A messenger gives its members no name of its own making: no template is asked for.
      expect(discord).not.toContain(">Account name</label>");
      expect(drawn(<WorkspaceServicesView workspace={atDiscord} />)).toContain(
        "server: 112233445566778899",
      );
      expect(drawnIn(KOREAN, <WorkspaceServicesView workspace={atDiscord} />)).toContain(
        "서버: 112233445566778899",
      );
      expect(
        drawnIn(KOREAN, <WorkspaceServicesForm workspace={atDiscord} onSubmit={nothing} />),
      ).toContain(">서버 ID</label>");
      // Its server is an id, and anything else is said under it.
      const wrong = drawn(
        <WorkspaceServicesForm
          workspace={{ ...named, services: { messenger: { kind: "discord", server: "acme" } } }}
          onSubmit={nothing}
        />,
      );
      expect(wrong).toContain(
        "The link of a channel or message in the server, or its ID of 17 to 19 digits.",
      );
    });

    it("takes a pasted link for the value it holds, and says why where it holds none", () => {
      const server = "112233445566778899";
      const link = `https://discord.com/channels/${server}/223344556677889900`;
      const atBoth = {
        ...named,
        services: { messengers: [], messenger: undefined },
      };
      const held: WorkspaceServicesHeld = {
        ...workspaceServicesHeld(atBoth),
        slots: [
          { key: 0, draft: { kind: "discord", server: ` ${link} ` }, other: false },
          {
            key: 1,
            draft: { kind: "slack", workspace: "https://acme.slack.com/archives/C0TEAM" },
            other: false,
          },
        ],
      };
      const discord = { kind: "discord", server };
      expect(workspaceServicesPatch(atBoth, held, atBoth)).toEqual({
        services: {
          messenger: discord,
          messengers: [discord, { kind: "slack", workspace: "acme.slack.com" }],
        },
      });
      // The link of the server that stands is no change of it.
      const standing = { ...atBoth, services: { messenger: discord, messengers: [discord] } };
      expect(
        workspaceServicesPatch(standing, { ...held, slots: held.slots.slice(0, 1) }, standing)
          .services,
      ).toBeUndefined();
      const form = (value: string) =>
        drawn(
          <WorkspaceServicesForm
            workspace={{ ...named, services: { messenger: { kind: "discord", server: value } } }}
            onSubmit={nothing}
          />,
        );
      expect(form(link)).not.toContain("sc-form-error");
      // An invitation is what a person has at hand first, and it names no server.
      for (const invitation of ["https://discord.gg/abcdef", "discord.com/invite/abcdef"]) {
        expect(form(invitation)).toContain(
          "An invitation does not say which server it is for. Paste the link of a channel or message in the server.",
        );
      }
      expect(form("https://discord.com/channels/@me/223344556677889900")).toContain(
        "The link of a channel or message in the server, or its ID of 17 to 19 digits.",
      );
    });

    it("says a value of a kind it knows in the page's words, and another's under the names it came with", () => {
      const korean = drawnIn(KOREAN, <WorkspaceServicesView workspace={named} />);
      expect(korean).not.toContain("Short name");
      expect(korean).toContain("mira@acme.example");
      // What a value of a kind the console knows is called is the page's word, and a form of
      // account is said as what it is; another kind's values stand under the names they came with.
      expect(korean).toContain("조직: acme");
      expect(korean).not.toContain("organization: acme");
      expect(korean).toContain("server: &lt;b&gt;chat&lt;/b&gt;.acme.example");
      expect(drawn(<WorkspaceServicesView workspace={atGitLab} />)).toContain(
        "form of account: a service account",
      );
      expect(drawnIn(KOREAN, <WorkspaceServicesView workspace={atGitLab} />)).toContain(
        "계정 형태: 서비스 계정",
      );
    });
  });

  describe("the messengers of a workspace that names several (ADR-0324)", () => {
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const both = {
      ...workspace,
      handle: "acme",
      domain: "acme.example",
      // As the console answers them: the list, and its first for whoever reads one.
      services: { messenger: slack, messengers: [slack, discord] },
    };
    /** The cards the form shows, by what each is called. */
    const cards = (html: string) =>
      [
        ...html.matchAll(
          /<div class="sc-messenger-head"><span id="[^"]+" class="sc-name">([^<]*)<\/span>/g,
        ),
      ].map(([, name]) => name);
    /** What the button under them offers to add. */
    const offered = (html: string) =>
      [...html.matchAll(/<button type="button" class="sc-menu-link">([^<]*)<\/button>/g)].map(
        ([, name]) => name,
      );

    it("shows them a line each in one row, a value of Discord's in the page's words", () => {
      const html = drawn(<WorkspaceServicesView workspace={both} />);
      expect(html.match(/<dt>Messenger<\/dt>/g)).toHaveLength(1);
      expect(html).toContain(
        '<div>Slack<span class="sc-muted"> · workspace: acme.slack.com</span></div>' +
          '<div>Discord<span class="sc-muted"> · server: 112233445566778899</span></div>',
      );
      expect(drawnIn(KOREAN, <WorkspaceServicesView workspace={both} />)).toContain(
        "· 서버: 112233445566778899",
      );
      // A role with no service is still one row that says so, and the one a console of before
      // the list answers is a list of one.
      const one = drawn(
        <WorkspaceServicesView workspace={{ ...both, services: { messenger: discord } }} />,
      );
      expect(one).toContain('<dt>Messenger</dt><dd class="sc-services"><div>Discord');
      expect(one.match(/Not set/g)).toHaveLength(2);
    });

    it("asks for each on a card under its name, and offers to add the ones not named yet", () => {
      const form = drawn(<WorkspaceServicesForm workspace={both} onSubmit={nothing} />);
      expect(cards(form)).toEqual(["Slack", "Discord"]);
      expect(form).toContain("Add each messenger they use.");
      // What a kind takes is asked as its shape names it: a Slack's workspace, a Discord's server.
      expect(form).toContain(">Workspace address</label>");
      expect(form).toContain('value="acme.slack.com"');
      expect(form).toContain(">Server ID</label>");
      expect(form).toContain('value="112233445566778899"');
      // Each card is taken off by a button that says which it is to who does not see the card.
      expect(form).toContain('aria-label="Remove Slack"');
      expect(form).toContain('aria-label="Remove Discord"');
      // A messenger is named once: what the list holds is offered no more.
      expect(form).toContain("Add a messenger</button>");
      // Where another by its name is all there is left, the button adds it and opens no list.
      expect(offered(form)).toEqual([]);
      const one = drawn(
        <WorkspaceServicesForm
          workspace={{ ...both, services: { messenger: discord } }}
          onSubmit={nothing}
        />,
      );
      expect(offered(one)).toEqual(["Slack", "Another messenger"]);
      // Nothing changed yet: nothing to save.
      expect(/<button[^>]*type="submit"[^>]*>/.exec(form)?.[0]).toContain('disabled=""');
      const korean = drawnIn(KOREAN, <WorkspaceServicesForm workspace={both} onSubmit={nothing} />);
      expect(korean).toContain('aria-label="Slack 제거"');
      expect(korean).toContain("메신저 추가</button>");
      expect(korean).toContain("에이전트가 쓰는 메신저를 모두 추가하세요.");
      // With none named there is no card, and every kind the form knows is offered, and another.
      const none = drawn(
        <WorkspaceServicesForm workspace={{ ...both, services: {} }} onSubmit={nothing} />,
      );
      expect(cards(none)).toEqual([]);
      expect(offered(none)).toEqual(["Slack", "Discord", "Another messenger"]);
    });

    it("takes a name typed with a large letter as it is kept, and shows it as it was typed", () => {
      const held = workspaceServicesHeld(both);
      const typed = (kind: string) => ({
        ...held,
        slots: [...held.slots, { key: 2, draft: { kind }, other: true, added: true as const }],
      });
      const mattermost = typed("Mattermost ");
      expect(workspaceServicesProblems(mattermost).any).toBe(false);
      expect(workspaceServicesPatch(both, mattermost, both).services?.messengers).toEqual([
        slack,
        discord,
        { kind: "mattermost" },
      ]);
      // One that is in the list under small letters is the same one.
      expect(workspaceServicesProblems(typed("Slack")).messengers[2]).toEqual({
        what: "twice",
        kind: "slack",
      });
      expect(messengersToAdd(typed("Slack").slots.slice(1))).toEqual([]);
      // A name written over in large letters has the values it came with, as in small ones.
      const [slot] = held.slots as [MessengerSlot];
      expect(serviceNamed(slot, "Slack").draft).toEqual({ ...slack, kind: "Slack" });
    });

    it("offers no more than a workspace may name, and says a messenger named twice", () => {
      const many = Array.from({ length: 5 }, (_, index) => ({ kind: `chat${index}` }));
      const holding = (messengers: readonly { kind: string }[]) => ({
        ...both,
        services: servicesAnswerOf({ messengers }),
      });
      const full = drawn(<WorkspaceServicesForm workspace={holding(many)} onSubmit={nothing} />);
      // One the form does not know is asked for its name, on a card under it.
      expect(cards(full)).toEqual(["chat0", "chat1", "chat2", "chat3", "chat4"]);
      expect(full).toContain('value="chat4"');
      expect(full).not.toContain("Add a messenger");
      const twice = holding([{ kind: "matrix" }, slack, { kind: "matrix" }]);
      const form = drawn(<WorkspaceServicesForm workspace={twice} onSubmit={nothing} />);
      expect(form.match(/role="alert"/g)).toHaveLength(1);
      expect(form).toMatch(
        /<span id="[^"]+" class="sc-form-error" role="alert">matrix is named above already: a messenger is named once.<\/span>/,
      );
      expect(
        drawnIn(KOREAN, <WorkspaceServicesForm workspace={twice} onSubmit={nothing} />),
      ).toContain("matrix는 위에 이미 있습니다. 메신저는 한 번씩만 적습니다.");
      // One the form knows that a list holds twice, as a console of before may have kept it.
      const known = holding([slack, discord, slack]);
      const shown = drawn(<WorkspaceServicesForm workspace={known} onSubmit={nothing} />);
      expect(cards(shown)).toEqual(["Slack", "Discord", "Slack"]);
      expect(shown.match(/role="alert"/g)).toHaveLength(1);
      // It is about none of the card's fields: it stands under the card's name, before them.
      expect(shown).toMatch(
        /Remove<\/button><\/div><span class="sc-form-error" role="alert">Slack is named above already: a messenger is named once.<\/span><div class="sc-field">/,
      );
      expect(
        drawnIn(KOREAN, <WorkspaceServicesForm workspace={known} onSubmit={nothing} />),
      ).toContain("Slack은 위에 이미 있습니다. 메신저는 한 번씩만 적습니다.");
      // A Discord's server is an id, and anything else is said under it.
      const wrong = drawn(
        <WorkspaceServicesForm
          workspace={holding([{ kind: "discord", server: "acme" } as { kind: string }])}
          onSubmit={nothing}
        />,
      );
      expect(wrong).toContain(
        "The link of a channel or message in the server, or its ID of 17 to 19 digits.",
      );
      expect(wrong).toMatch(/<input [^>]*aria-invalid="true"[^>]* value="acme"\/>/);
    });

    it("says what is wrong with each, and nothing of a field left empty", () => {
      const held = workspaceServicesHeld(both);
      const [first, second] = held.slots as [MessengerSlot, MessengerSlot];
      const wrongWith = (changed: Partial<WorkspaceServicesHeld>) =>
        workspaceServicesProblems({ ...held, ...changed });
      expect(wrongWith({})).toEqual({
        handle: false,
        domain: false,
        services: { identity: undefined, git: undefined },
        messengers: [undefined, undefined],
        any: false,
      });
      expect(wrongWith({ handle: "Acme Corp" })).toMatchObject({ handle: true, any: true });
      expect(wrongWith({ domain: "acme" })).toMatchObject({ domain: true, any: true });
      const server = { ...second, draft: { kind: "discord", server: "acme" } };
      expect(wrongWith({ slots: [first, server] })).toMatchObject({
        messengers: [undefined, { what: "spelling", parameter: "server" }],
        any: true,
      });
      const twice = { ...second, draft: { kind: " slack " } };
      expect(wrongWith({ slots: [first, twice] })).toMatchObject({
        messengers: [undefined, { what: "twice", kind: "slack" }],
        any: true,
      });
      // A name nobody wrote yet is asked for by the browser; one of blanks passes there, and
      // would be left out of what is sent without a word.
      const named = (kind: string) => ({ draft: { kind }, other: true });
      expect(wrongWith({ slots: [first, { key: 2, ...named("") }] }).any).toBe(false);
      expect(wrongWith({ slots: [first, { key: 2, ...named("  ") }] })).toMatchObject({
        messengers: [undefined, { what: "kind" }],
        any: true,
      });
      expect(wrongWith({ services: { ...held.services, git: named("  ") } }).services.git).toEqual({
        what: "kind",
      });
    });

    it("takes nothing of a service along to another name, and has it back with its own", () => {
      const matrix = { kind: "matrix", room: "lobby" };
      const [slot] = workspaceServicesHeld({
        ...both,
        services: servicesAnswerOf({ messengers: [matrix] }),
      }).slots as [MessengerSlot];
      const renamed = serviceNamed(slot, "zulip");
      expect(renamed).toMatchObject({ draft: { kind: "zulip" }, other: true });
      expect(renamed.draft).toEqual({ kind: "zulip" });
      expect(serviceNamed(renamed, "matrix ").draft).toEqual({ kind: "matrix ", room: "lobby" });
      // One added while the form is open came with nothing.
      const [added] = messengerAdded([], undefined) as [MessengerSlot];
      const typed = { ...added, draft: { kind: "matrix", room: "lobby" } };
      expect(serviceNamed(typed, "matri").draft).toEqual({ kind: "matri" });
    });

    it("sends the list anew as the cards stand, and its first beside it", () => {
      // The form as it is used, by what it holds: the package's tests draw a page and press
      // nothing, so what a press does is here as the functions the form is made of.
      let held = workspaceServicesHeld(both);
      const sent = () => workspaceServicesPatch(both, held, both);
      const kinds = () => held.slots.map((slot) => slot.draft.kind);
      const toAdd = () => messengersToAdd(held.slots).map((provider) => provider.kind);
      const add = (kind?: string) => {
        held = { ...held, slots: messengerAdded(held.slots, kind) };
      };
      const set = (at: number, draft: Readonly<Record<string, string>>) => {
        const slot = held.slots[at] as MessengerSlot;
        held = { ...held, slots: messengerChanged(held.slots, slot.key, { ...slot, draft }) };
      };
      const remove = (at: number) => {
        held = { ...held, slots: messengerRemoved(held.slots, held.slots[at]?.key ?? -1) };
      };
      // As it opens: the two it names, none the form knows left to add, and nothing to send.
      expect(kinds()).toEqual(["slack", "discord"]);
      expect(toAdd()).toEqual([]);
      expect(sent()).toEqual({});
      // Another is added with no name yet: nothing to send until it has one, and then what was
      // typed around it is taken off.
      add();
      expect(held.slots.map((slot) => slot.other)).toEqual([false, false, true]);
      expect(sent()).toEqual({});
      set(2, { kind: " matrix ", room: " lobby " });
      const matrix = { kind: "matrix", room: "lobby" };
      expect(sent()).toEqual({
        services: { messenger: slack, messengers: [slack, discord, matrix] },
      });
      // Taken off the middle, the others stand in their order, and it is there to add again:
      // it then stands after the last, under a number of its own, as one just added.
      remove(1);
      expect(toAdd()).toEqual(["discord"]);
      expect(sent()).toEqual({ services: { messenger: slack, messengers: [slack, matrix] } });
      add("discord");
      expect(kinds()).toEqual(["slack", " matrix ", "discord"]);
      expect(new Set(held.slots.map((slot) => slot.key)).size).toBe(3);
      expect(held.slots[2]).toMatchObject({ other: false, added: true });
      expect(held.slots[0]?.added).toBeUndefined();
      // The first taken off: the one after it is the first, for whoever reads one.
      remove(0);
      expect(sent()).toEqual({
        services: { messenger: matrix, messengers: [matrix, { kind: "discord" }] },
      });
      // Every one taken off: the list of none, and no first.
      remove(0);
      remove(0);
      expect(toAdd()).toEqual(["slack", "discord"]);
      expect(sent()).toEqual({ services: { messenger: null, messengers: [] } });
      // Put back as they were, in any order of typing: nothing changed, nothing is sent.
      add("slack");
      add("discord");
      set(0, { workspace: "acme.slack.com", kind: "slack" });
      set(1, discord);
      expect(sent()).toEqual({});
      // A parameter of one changed is the list anew; the other services are sent only where
      // they changed, each alone, and the names as they are kept.
      set(1, { kind: "discord", server: "998877665544332211" });
      held = {
        ...held,
        handle: " Acme-Labs ",
        services: { ...held.services, git: { draft: { kind: "github" }, other: false } },
      };
      expect(sent()).toEqual({
        handle: "acme-labs",
        services: {
          git: { kind: "github" },
          messenger: slack,
          messengers: [slack, { kind: "discord", server: "998877665544332211" }],
        },
      });
    });
  });

  describe("what is changed on the form while somebody else changes the workspace", () => {
    type Service = Readonly<Record<string, string>>;
    type Named = Partial<Record<"identity" | "git", Service>> & {
      readonly messengers?: readonly Service[];
    };
    const github = { kind: "github", organization: "acme" };
    const slack = { kind: "slack", workspace: "acme.slack.com" };
    const labs = { kind: "slack", workspace: "acme-labs.slack.com" };
    const discord = { kind: "discord", server: "112233445566778899" };
    const matrix = { kind: "matrix", room: "lobby" };
    const at = (named: Named, names: { handle?: string; domain?: string } = {}) => ({
      ...workspace,
      handle: "acme",
      domain: "acme.example",
      ...names,
      services: servicesAnswerOf({ messengers: [], ...named }),
    });
    type Change = (held: WorkspaceServicesHeld) => WorkspaceServicesHeld;
    /** The git host as it is typed over: the values of its fields, `""` for one emptied. */
    const typing =
      (values: Service): Change =>
      (held) => ({
        ...held,
        services: {
          ...held.services,
          git: { ...held.services.git, draft: { ...held.services.git.draft, ...values } },
        },
      });
    /** The git host chosen anew, `""` for none, and then typed over. */
    const choosing =
      (kind: string, values: Service = {}): Change =>
      (held) =>
        typing(values)({
          ...held,
          services: { ...held.services, git: serviceNamed(held.services.git, kind) },
        });
    const added =
      ({ kind, ...values }: Service): Change =>
      (held) => {
        const slots = messengerAdded(held.slots, kind);
        const last = slots.at(-1) as MessengerSlot;
        const draft = { ...last.draft, ...values };
        return { ...held, slots: messengerChanged(slots, last.key, { ...last, draft }) };
      };
    /** The card at a place of the list, typed over; under another name where one is given. */
    const carded =
      (place: number, { kind, ...values }: Service): Change =>
      (held) => {
        const card = held.slots[place] as MessengerSlot;
        const under = kind === undefined ? card : serviceNamed(card, kind);
        const draft = { ...under.draft, ...values };
        return { ...held, slots: messengerChanged(held.slots, card.key, { ...under, draft }) };
      };
    const off =
      (place: number): Change =>
      (held) => ({ ...held, slots: messengerRemoved(held.slots, held.slots[place]?.key ?? -1) });
    const nothingHere: Change = (held) => held;
    /** What is sent of a form opened on one workspace and changed, once another stands. */
    const sent = (opened: Named, now: Named, ...changes: readonly Change[]) => {
      const before = at(opened);
      const held = changes.reduce((form, change) => change(form), workspaceServicesHeld(before));
      return workspaceServicesPatch(before, held, at(now)).services;
    };
    const list = (...messengers: readonly Service[]) => ({
      messenger: messengers[0] ?? null,
      messengers,
    });

    it("keeps of one service each value the other left alone", () => {
      const account = "{agent}-acme";
      const theirs = { git: { ...github, account } };
      // The review's own: the organization here, the account's name there.
      expect(sent({ git: github }, theirs, typing({ organization: "acme-labs" }))).toEqual({
        git: { kind: "github", organization: "acme-labs", account },
      });
      // One emptied here goes, and one emptied there stays so.
      expect(sent({ git: github }, theirs, typing({ organization: " " }))).toEqual({
        git: { kind: "github", account },
      });
      expect(sent(theirs, { git: github }, typing({ organization: "acme-labs" }))).toEqual({
        git: { kind: "github", organization: "acme-labs" },
      });
      // The same value changed by both is this person's, who saves last.
      const other = { git: { kind: "github", organization: "other" } };
      expect(sent({ git: github }, other, typing({ organization: "acme-labs" }))).toEqual({
        git: { kind: "github", organization: "acme-labs" },
      });
      // A value called as something every object has is a value like any other.
      const forge = { kind: "forge", constructor: "a", team: "acme" };
      expect(
        sent(
          { git: forge },
          { git: { ...forge, team: "other" } },
          typing({ constructor: "", team: "acme" }),
        ),
      ).toEqual({ git: { kind: "forge", team: "other" } });
    });

    it("sends of a service what was made of it here, and nothing of one left alone", () => {
      const gitlab = { kind: "gitlab", group: "acme" };
      const host = { kind: "gitlab", host: "git.acme.example" };
      // Left alone: changed, taken away and named there, none of it is sent back.
      for (const now of [{ git: gitlab }, {}, { git: github, identity: { kind: "github" } }]) {
        expect(sent({ git: github }, now, nothingHere)).toBeUndefined();
      }
      // Taken away, or another chosen, whatever became of it there.
      expect(sent({ git: github }, { git: gitlab }, choosing(""))).toEqual({ git: null });
      expect(
        sent(
          { git: github },
          { git: { ...github, account: "x" } },
          choosing("gitlab", { group: "acme" }),
        ),
      ).toEqual({ git: gitlab });
      // Where they took it away or chose another, what this person sees is sent whole.
      const labsHere = { git: { kind: "github", organization: "acme-labs" } };
      for (const now of [{}, { git: gitlab }]) {
        expect(sent({ git: github }, now, typing({ organization: "acme-labs" }))).toEqual(labsHere);
      }
      // Where both named the same one, what was typed here is laid on theirs.
      const together = { git: { ...host, group: "acme" } };
      const chosen = choosing("gitlab", { group: "acme" });
      expect(sent({}, { git: host }, chosen)).toEqual(together);
      expect(sent({ git: github }, { git: host }, chosen)).toEqual(together);
      // Nothing is sent where the same was done there already.
      expect(sent({ git: github }, {}, choosing(""))).toBeUndefined();
      expect(sent({ git: github }, labsHere, typing({ organization: "acme-labs" }))).toBe(
        undefined,
      );
    });

    it("lays what was done to the messengers here on the list as it stands", () => {
      const one = { messengers: [slack] };
      const two = { messengers: [slack, discord] };
      // The review's own: Discord is added there, and stays whatever is done here.
      expect(sent(one, two, added(matrix))).toEqual(list(slack, discord, matrix));
      expect(sent(one, two, carded(0, { workspace: "acme-labs.slack.com" }))).toEqual(
        list(labs, discord),
      );
      expect(sent(one, two, off(0))).toEqual(list(discord));
      // Taken off here it goes, changed there or not; left alone here it is as it is there.
      expect(sent(two, { messengers: [labs, discord] }, off(0))).toEqual(list(discord));
      expect(sent(two, { messengers: [labs, discord] }, added(matrix))).toEqual(
        list(labs, discord, matrix),
      );
      expect(sent(two, one, added(matrix))).toEqual(list(slack, matrix));
      // Changed here and taken off there, it is put back, the last of the list.
      expect(
        sent(
          two,
          { messengers: [discord] },
          carded(0, { workspace: "acme-labs.slack.com" }),
          added(matrix),
        ),
      ).toEqual(list(discord, labs, matrix));
      // Each value of one messenger, as of any service.
      const topic = { ...matrix, topic: "news" };
      expect(
        sent({ messengers: [matrix] }, { messengers: [topic] }, carded(0, { room: "hall" })),
      ).toEqual(list({ ...topic, room: "hall" }));
      // The order is the list's own as it stands, and one left alone is sent in it as it is.
      expect(sent(two, { messengers: [discord, slack] }, added(matrix))).toEqual(
        list(discord, slack, matrix),
      );
      // Nothing is sent where nothing was done here, or the same was done there already.
      expect(sent(one, two, nothingHere)).toBeUndefined();
      expect(sent(one, two, added(discord))).toBeUndefined();
      expect(sent(two, one, off(1))).toBeUndefined();
      expect(sent(two, {}, off(0))).toBeUndefined();
    });

    it("lays one added here on the same one added there, and keeps the place of one renamed", () => {
      const two = { messengers: [slack, discord] };
      const topic = { kind: "matrix", topic: "news" };
      expect(sent(two, { messengers: [topic, slack, discord] }, added(matrix))).toEqual(
        list({ ...topic, room: "lobby" }, slack, discord),
      );
      // Under another name a card is another messenger in the same place, with none of the
      // values of the one before it; where the other was added there, it is theirs that stays.
      const rooms = { messengers: [matrix, slack] };
      const named = carded(0, { kind: "zulip", stream: "team" });
      const zulip = { kind: "zulip", stream: "team" };
      expect(sent(rooms, { messengers: [topic, slack, discord] }, named)).toEqual(
        list(zulip, slack, discord),
      );
      expect(
        sent(rooms, { messengers: [matrix, slack, { kind: "zulip", realm: "acme" }] }, named),
      ).toEqual(list(slack, { ...zulip, realm: "acme" }));
      // What the card held under the name before is no value of theirs changed or emptied here.
      const roomed = carded(0, { kind: "zulip", room: "lobby" });
      expect(
        sent(rooms, { messengers: [matrix, slack, { kind: "zulip", realm: "acme" }] }, roomed),
      ).toEqual(list(slack, { kind: "zulip", realm: "acme", room: "lobby" }));
      expect(
        sent(rooms, { messengers: [matrix, slack, { kind: "zulip", room: "hall" }] }, named),
      ).toEqual(list(slack, { ...zulip, room: "hall" }));
      expect(sent(rooms, { messengers: [slack] }, named)).toEqual(list(slack, zulip));
      // Taken off and added again it is the last, as the card stands, and as it was typed anew.
      expect(sent(two, two, off(0), added({ kind: "slack" }))).toEqual(
        list(discord, { kind: "slack" }),
      );
      // Typed as it was, only its place is another: that is sent too.
      expect(sent(two, two, off(0), added(slack))).toEqual(list(discord, slack));
      // A kind a list holds twice, which a row of before may, is taken off the one that was meant.
      const twice = { messengers: [slack, discord, labs] };
      expect(sent(twice, twice, off(2))).toEqual(list(slack, discord));
      expect(sent(twice, twice, off(0))).toEqual(list(discord, labs));
    });

    it("names what somebody else added where there is no room for it beside what the form holds", () => {
      const without = (opened: Named, now: Named, ...changes: readonly Change[]) => {
        const before = at(opened);
        const held = changes.reduce((form, change) => change(form), workspaceServicesHeld(before));
        return messengersWithoutRoom(before, held, at(now));
      };
      const [zulip, irc, teams] = [{ kind: "zulip" }, { kind: "irc" }, { kind: "teams" }];
      const four = [slack, discord, matrix, zulip];
      expect(without({ messengers: four }, { messengers: [...four, teams] })).toEqual([]);
      expect(without({ messengers: four }, { messengers: four }, added(irc))).toEqual([]);
      const both = { messengers: [...four, teams] };
      expect(without({ messengers: four }, both, added(irc))).toEqual(["teams"]);
      // The same one added by both is one of the list, and one taken off here makes room.
      expect(without({ messengers: four }, both, added(teams))).toEqual([]);
      expect(without({ messengers: four }, both, added(irc), off(3))).toEqual([]);
      // Two of theirs, called what people call them.
      const three = { messengers: [matrix, zulip, irc] };
      expect(
        without(three, { messengers: [matrix, zulip, irc, slack, discord] }, added(teams)),
      ).toEqual(["Slack", "Discord"]);
    });

    it("sends the two names only where they were changed here and are not so already", () => {
      const names = (
        now: { handle?: string; domain?: string },
        typed: Partial<WorkspaceServicesHeld>,
      ) => {
        const before = at({});
        const held = { ...workspaceServicesHeld(before), ...typed };
        return workspaceServicesPatch(before, held, at({}, now));
      };
      const theirs = { handle: "acme-labs", domain: "labs.example" };
      expect(names(theirs, {})).toEqual({});
      expect(names(theirs, { handle: "Acme-HQ" })).toEqual({ handle: "acme-hq" });
      expect(names(theirs, { domain: "" })).toEqual({ domain: null });
      expect(names(theirs, { handle: "acme-labs", domain: "Labs.example" })).toEqual({});
    });
  });

  it("says why the services form will not save, under what is wrong", () => {
    const wrong = {
      ...workspace,
      handle: "Acme Corp",
      domain: "acme",
      services: {
        git: { kind: "github", organization: "not a name" },
        messenger: { kind: "github" },
      },
    };
    const form = drawn(<WorkspaceServicesForm workspace={wrong} onSubmit={nothing} />);
    expect(form).toMatch(
      /<span id="[^"]+" class="sc-form-error" role="alert">2 to 39 small letters, digits and hyphens, with a letter or a digit first and last.<\/span>/,
    );
    expect(form).toContain("The domain alone, written as acme.example.");
    // What a value may be is said and not whose it is, which its label over it says; and a kind
    // that may not have a role is named by the role.
    expect(form).toContain("Up to 39 letters, digits and hyphens");
    expect(form).not.toMatch(/role="alert">Organization/);
    expect(form).toContain("This service cannot be named for Messenger.");
    // Each field with a mistake is marked as one: the two names, the organization, the messenger.
    expect(form.match(/aria-invalid="true"/g)).toHaveLength(4);
    // Each says why right under it, before how its value is found, and is told of both.
    const why = [...form.matchAll(/<input [^>]*aria-invalid="true"[^>]*>(<span .*?<\/span>)/g)];
    expect(why.map(([, said]) => said?.replaceAll(/<[^>]*>/g, ""))).toEqual([
      "2 to 39 small letters, digits and hyphens, with a letter or a digit first and last.",
      "The domain alone, written as acme.example.",
      "Up to 39 letters, digits and hyphens, with a letter or a digit first and last: acme.",
      "This service cannot be named for Messenger.",
    ]);
    for (const [field, said = ""] of why) {
      const id = / id="([^"]+)"/.exec(said)?.[1];
      expect(id).toBeDefined();
      expect(/ aria-describedby="([^"]+)"/.exec(field)?.[1]?.split(" ")[0]).toBe(id);
    }
    // What an agent would be called there is not said of a service that will not be kept.
    expect(form).not.toContain("An agent called mira is");
    const korean = drawnIn(KOREAN, <WorkspaceServicesForm workspace={wrong} onSubmit={nothing} />);
    expect(korean).toContain("acme.example처럼 도메인만 적어 주세요.");
    expect(korean).toContain('role="alert">영문자, 숫자, 하이픈으로 39자까지 쓰고');
    expect(korean).toContain("이 서비스는 메신저 용도로 쓸 수 없습니다.");
    // A form with nothing wrong says none of it.
    const fine = drawn(
      <WorkspaceServicesForm
        workspace={{ ...workspace, handle: "acme", domain: "acme.example" }}
        onSubmit={nothing}
      />,
    );
    expect(fine).not.toContain("sc-form-error");
    expect(fine).not.toContain('aria-invalid="true"');
  });

  it("says of each wrong value of one service what it may be, none waiting for another", () => {
    const git = {
      kind: "gitlab",
      group: "https://gitlab.com/acme",
      host: "gitlab",
      account: "{me}",
    };
    const form = drawn(
      <WorkspaceServicesForm workspace={{ ...workspace, services: { git } }} onSubmit={nothing} />,
    );
    const why = [...form.matchAll(/<input [^>]*aria-invalid="true"[^>]*>(<span .*?<\/span>)/g)];
    expect(why.map(([, said]) => said?.replaceAll(/<[^>]*>/g, ""))).toEqual([
      "Its path alone: acme, or acme/platform.",
      "The domain alone, without https://: gitlab.acme.example.",
      "Letters, digits and . _ - @ only, with {workspace}, {agent} and {domain}.",
    ]);
  });

  it("says of every value a service it knows takes what it may be, in each language, and never begins with its label", () => {
    for (const { label, messages } of DEFAULT_LANGUAGES) {
      const { parameters, problems, handle, domain } = messages.settings.services;
      const labels: Readonly<Record<string, string>> = parameters;
      const spelling: Readonly<Record<string, string>> = problems.spelling;
      const taken = SERVICE_KINDS.flatMap((kind) => serviceShapeOf(kind)?.parameters ?? []);
      expect(taken).toContain("server");
      for (const name of taken) {
        expect(spelling[name], `${label}: ${name}`).toBeDefined();
        expect(spelling[name]?.startsWith(labels[name] ?? "?"), `${label}: ${name}`).toBe(false);
      }
      expect(problems.handle.startsWith(handle), label).toBe(false);
      expect(problems.domain.startsWith(domain), label).toBe(false);
    }
  });

  it("says what the workspace is called, and lets an administrator call it something else", () => {
    const { name } = ENGLISH.messages.settings.workspace;
    const harbor = { ...workspace, name: "<b>Harbor" };
    expect(drawn(<WorkspaceSettingsView workspace={harbor} />)).toContain(
      `<dt>${name}</dt><dd>&lt;b&gt;Harbor</dd>`,
    );
    const form = drawn(<WorkspaceSettingsForm workspace={harbor} onSubmit={nothing} />);
    expect(form).toMatch(/<input[^>]*type="text"[^>]*maxLength="100"[^>]*value="&lt;b&gt;Harbor"/);
    // As it opens nothing is wrong and nothing is changed, a name with a joined emoji in it too,
    // which the configuration may give.
    const joined = { ...workspace, name: "Acme \u{1F469}\u200d\u{1F4BB}" };
    expect(drawn(<WorkspaceSettingsForm workspace={joined} onSubmit={nothing} />)).not.toContain(
      "sc-form-error",
    );
  });

  it("sends a name with the one it stands under, which another may have given it since", () => {
    expect(workspaceNamePatch("Acme", "Acme", "Acme")).toEqual({});
    expect(workspaceNamePatch("Acme", " Acme ", "Harbor")).toEqual({});
    expect(workspaceNamePatch("Acme", " Harbor ", "Acme")).toEqual({
      name: { from: "Acme", to: "Harbor" },
    });
    // Somebody named it while the form was open, which the field says: the person overwrites
    // what they were shown, and nothing else.
    expect(workspaceNamePatch("Acme", "Harbor", "Globex")).toEqual({
      name: { from: "Globex", to: "Harbor" },
    });
  });

  it("shows the settings as rows, the zone with its offset and the device's beside it", () => {
    const html = drawn(<WorkspaceSettingsView workspace={workspace} />);
    expect(html).toContain("sc-settings-item");
    expect(html).toContain("Everyone of the workspace");
    expect(html).toContain("System default");
    expect(html).toContain("<dd>None");
    // The language for whoever has none (ADR-0081): none set, English then; or the one set, by its own name.
    expect(html).toContain("<dt>Default language</dt><dd>Not set: English</dd>");
    expect(drawn(<WorkspaceSettingsView workspace={{ ...workspace, language: "ko" }} />)).toContain(
      "<dt>Default language</dt><dd>한국어</dd>",
    );
    const seoul = drawn(
      <WorkspaceSettingsView workspace={{ ...workspace, timeZone: "Asia/Seoul" }} />,
    );
    expect(seoul).toContain("Asia/Seoul");
    expect(seoul).toContain("(UTC+09:00)");
    const device = deviceTimeZone();
    if (device !== undefined && device !== "Asia/Seoul") {
      expect(seoul).toContain(`This device: ${device}`);
    }
  });

  it("shows and takes what the workspace says to whoever is not in (ADR-0346, ADR-0347)", () => {
    // Nothing said: each row says none, and the form's fields are empty.
    const none = drawn(<WorkspaceSettingsView workspace={workspace} />);
    expect(none).toContain("<dt>Sign-in page note</dt><dd>None</dd>");
    expect(none).toContain("<dt>Contact</dt><dd>None</dd>");
    const said = {
      ...workspace,
      signInNote: "Not a member yet? Ask to join.",
      signInLink: "https://chat.example/join",
      contact: "privacy@acme.example",
      policyLink: "https://acme.example/privacy",
    };
    const shown = drawn(<WorkspaceSettingsView workspace={said} />);
    expect(shown).toContain(
      '<dt>Sign-in page note</dt><dd>Not a member yet? Ask to join.<span class="sc-settings-note">https://chat.example/join</span></dd>',
    );
    expect(shown).toContain(
      '<dt>Contact</dt><dd>privacy@acme.example<span class="sc-settings-note">https://acme.example/privacy</span></dd>',
    );
    // An address alone stands as the row's own words, and is no link here: the row shows a setting.
    expect(
      drawn(<WorkspaceSettingsView workspace={{ ...workspace, policyLink: said.policyLink }} />),
    ).toContain("<dt>Contact</dt><dd><span>https://acme.example/privacy</span></dd>");
    expect(shown).not.toContain("<a href");
    const form = drawn(<WorkspaceSettingsForm workspace={said} onSubmit={nothing} />);
    expect(form).toMatch(
      /<input[^>]*type="text"[^>]*maxLength="200"[^>]*value="Not a member yet\? Ask to join\."/,
    );
    expect(form).toMatch(
      /<input[^>]*type="url"[^>]*maxLength="2048"[^>]*value="https:\/\/chat\.example\/join"/,
    );
    expect(form.match(/placeholder="https:\/\/"/g)).toHaveLength(2);
    // What the form sends: what changed alone, trimmed, and null for a line that was emptied.
    const held = {
      signInNote: said.signInNote,
      signInLink: said.signInLink,
      contact: said.contact,
      policyLink: said.policyLink,
    };
    expect(workspaceLinesPatch(held, held)).toEqual({});
    expect(
      workspaceLinesPatch(held, { ...held, signInNote: "  Ask Dana.  ", policyLink: "   " }),
    ).toEqual({ signInNote: "Ask Dana.", policyLink: null });
    // In Korean too, each row and field by its name.
    const korean = drawnIn(KOREAN, <WorkspaceSettingsView workspace={said} />);
    expect(korean).toContain("<dt>로그인 화면 안내</dt>");
    expect(korean).toContain("<dt>문의처</dt>");
  });

  it("refuses at its field a line the console would not take: an address not over https, one with a user, words nobody sees", () => {
    /** The fields of the form that are said to be wrong, by what they hold. */
    const wrong = (lines: Partial<RestWorkspace>): string[] =>
      [
        ...drawn(
          <WorkspaceSettingsForm workspace={{ ...workspace, ...lines }} onSubmit={nothing} />,
        ).matchAll(/<input[^>]*>/g),
      ]
        .filter(([field]) => field.includes('aria-invalid="true"'))
        .map(([field]) => / value="([^"]*)"/.exec(field)?.[1] ?? "");
    // What the workspace says as the console takes it: nothing is wrong.
    expect(
      wrong({
        signInNote: "Ask to join.",
        signInLink: "https://chat.example/join",
        contact: "privacy@acme.example",
        policyLink: "https://acme.example/privacy",
      }),
    ).toEqual([]);
    // An address that is not over https, at its field and at no other.
    expect(wrong({ signInNote: "Ask to join.", signInLink: "http://chat.example/join" })).toEqual([
      "http://chat.example/join",
    ]);
    // One no page would show, and one with a user and a password in it.
    expect(wrong({ signInLink: "https:chat.example/join" })).toEqual(["https:chat.example/join"]);
    expect(wrong({ policyLink: "https://user:pass@chat.example/" })).toEqual([
      "https://user:pass@chat.example/",
    ]);
    // Words of fillers alone, which would be drawn as an empty line.
    expect(wrong({ contact: "\u3164\u2800" })).toHaveLength(1);
    // The words said at the field, in both languages.
    expect(ENGLISH.messages.settings.workspace.addressProblem).toContain("https://");
    expect(KOREAN.messages.settings.workspace.addressProblem).toContain("https://");
    expect(KOREAN.messages.settings.workspace.lineProblem.unseen).not.toBe("");
  });

  it("says at the field, in words one reads, why a line with a joined emoji is not taken", () => {
    const joined = "Ask \u{1F469}\u200d\u{1F4BB}";
    for (const pack of [ENGLISH, KOREAN]) {
      const settings = pack.messages.settings.workspace;
      const html = drawnIn(
        pack,
        <WorkspaceSettingsForm workspace={{ ...workspace, contact: joined }} onSubmit={nothing} />,
      );
      // The word under the field, tied to it, and the word of this problem and no other.
      const said = /<span id="([^"]+)" class="sc-form-error" role="alert">([^<]*)<\/span>/.exec(
        html,
      );
      expect(said?.[2]).toBe(settings.lineProblem.hidden);
      expect(html).toContain(`aria-describedby="${said?.[1]} `);
      expect(html).not.toContain(settings.lineProblem.unseen);
      expect(workspaceLineWords(settings, "unseen")).toBe(settings.lineProblem.unseen);
      expect(workspaceLineWords(settings, "address")).toBe(settings.addressProblem);
    }
    expect(ENGLISH.messages.settings.workspace.lineProblem.hidden).toContain("emoji");
    // A line the console takes has no word under its field.
    expect(
      drawn(
        <WorkspaceSettingsForm
          workspace={{ ...workspace, contact: "Ask Dana." }}
          onSubmit={nothing}
        />,
      ),
    ).not.toContain("sc-form-error");
  });

  it("names the console's version first, with the commands it takes, where the page knows it", () => {
    const html = drawn(
      <WorkspaceSettingsView
        workspace={workspace}
        console={{ version: "0.4.1", clientRange: ">=0.4.1 <0.5.0" }}
      />,
    );
    expect(html.indexOf("Console version")).toBeLessThan(html.indexOf("Member visibility"));
    expect(html).toContain('<dd>0.4.1<span class="sc-settings-note">');
    expect(html).toContain("Takes the console command &gt;=0.4.1 &lt;0.5.0");
    const unknown = drawn(<WorkspaceSettingsView workspace={workspace} />);
    expect(unknown).not.toContain("Console version");
  });

  it("offers each setting beside its words, the zones in a picker, and saves only what changed", () => {
    const html = drawn(<WorkspaceSettingsForm workspace={workspace} onSubmit={nothing} />);
    expect(html).toContain("sc-settings-row");
    expect(html).toContain('<option value="monday">Monday</option>');
    expect(html).toContain('<option value="auto" selected="">System default</option>');
    expect(html).toContain('<option value="" selected="">None</option>');
    expect(html).toContain('<option value="UTC">UTC (UTC+00:00)</option>');
    expect(html).toContain('<optgroup label="Asia">');
    expect(html).toContain("Asia/Seoul (UTC+09:00)");
    if (deviceTimeZone() !== undefined) {
      expect(html).toContain("Use this device");
    }
    // The languages the console speaks, each by its own name, and none.
    expect(html).toContain('<option value="" selected="">Not set: English</option>');
    expect(html).toContain('<option value="ko" lang="ko">한국어</option>');
    // Nothing changed yet: nothing to save.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save the settings<\/button>/);
  });
});
