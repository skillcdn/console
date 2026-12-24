import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { servicesAnswerOf } from "../services.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import {
  deviceTimeZone,
  messengerSlotsShown,
  messengerSlotsWith,
  offsetOf,
  timeZoneGroups,
  WorkspaceServicesForm,
  WorkspaceServicesView,
  WorkspaceSettingsForm,
  WorkspaceSettingsView,
  workspaceServicesHeld,
  workspaceServicesPatch,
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

    it("offers each role the kinds it may have, none, and another", () => {
      expect(form).toContain('value="acme"');
      expect(form).toContain(
        '<option value="google-workspace" selected="">Google Workspace</option>',
      );
      // Each role offers the kinds it may have, none, and another.
      expect(form.match(/<option value="github"/g)).toHaveLength(2);
      // A messenger is a group of its own, with one more to name below the last (ADR-0324).
      expect(form.match(/<option value="slack"/g)).toHaveLength(2);
      expect(form.match(/<option value="discord"/g)).toHaveLength(2);
      expect(form.match(/<option value="\*"/g)).toHaveLength(4);
      expect(form).toContain('placeholder="{workspace}-{agent}"');
      // The kind it does not know is shown as another, by its name.
      expect(form).toContain('<option value="*" selected="">Another</option>');
      expect(form).toContain('value="matrix"');
      // Nothing changed yet: nothing to save.
      expect(/<button[^>]*type="submit"[^>]*>/.exec(form)?.[0]).toContain('disabled=""');
    });

    it("names a GitLab with its group, its host and the form of account an agent has there", () => {
      // A GitLab is a git host and nothing else, named with its group, its host and the form of
      // account an agent has there: a person's, or the host's own for a machine.
      expect(form.match(/<option value="gitlab"/g)).toHaveLength(1);
      const gitlab = drawn(<WorkspaceServicesForm workspace={atGitLab} onSubmit={nothing} />);
      expect(gitlab).toContain('<option value="gitlab" selected="">GitLab</option>');
      expect(gitlab).toContain(">Group</span>");
      expect(gitlab).toContain('value="acme/platform"');
      expect(gitlab).toContain(">Host, where it is not gitlab.com</span>");
      expect(gitlab).toContain(
        '<option value="service" selected="">A service account, the host&#x27;s own for a machine</option>',
      );
      // A form is named by what it is, in every language, and never by who makes an account of
      // it, which is the organization's to say (ADR-0094).
      expect(gitlab).toContain(
        '<option value="">A person&#x27;s account, which signs in at a page</option>',
      );
      const gitlabInKorean = drawnIn(
        KOREAN,
        <WorkspaceServicesForm workspace={atGitLab} onSubmit={nothing} />,
      );
      expect(gitlabInKorean).toContain(
        '<option value="">일반 계정 (웹 페이지에서 로그인하는 계정)</option>',
      );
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
      expect(discord).toContain('<option value="discord" selected="">Discord</option>');
      expect(discord).toContain(">Server ID</span>");
      expect(discord).toContain('value="112233445566778899"');
      // A messenger gives its members no name of its own making: no template is asked for.
      expect(discord).not.toContain("placeholder=");
      expect(drawn(<WorkspaceServicesView workspace={atDiscord} />)).toContain(
        "server: 112233445566778899",
      );
      expect(drawnIn(KOREAN, <WorkspaceServicesView workspace={atDiscord} />)).toContain(
        "서버: 112233445566778899",
      );
      expect(
        drawnIn(KOREAN, <WorkspaceServicesForm workspace={atDiscord} onSubmit={nothing} />),
      ).toContain(">서버 ID</span>");
      // Its server is an id, and anything else is said under it.
      const wrong = drawn(
        <WorkspaceServicesForm
          workspace={{ ...named, services: { messenger: { kind: "discord", server: "acme" } } }}
          onSubmit={nothing}
        />,
      );
      expect(wrong).toContain("Server ID: not written as this service takes it.");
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
    const legends = (html: string) =>
      [...html.matchAll(/<legend class="sc-field-label">([^<]*)<\/legend>/g)].map(
        ([, legend]) => legend,
      );

    it("shows each as a row of its own, a value of Discord's in the page's words", () => {
      const html = drawn(<WorkspaceServicesView workspace={both} />);
      expect(html.match(/<dt>Messenger<\/dt>/g)).toHaveLength(2);
      expect(html).toContain(
        '<dt>Messenger</dt><dd>Slack<span class="sc-muted"> · workspace: acme.slack.com</span></dd>',
      );
      expect(html).toContain(
        '<dt>Messenger</dt><dd>Discord<span class="sc-muted"> · server: 112233445566778899</span></dd>',
      );
      expect(drawnIn(KOREAN, <WorkspaceServicesView workspace={both} />)).toContain(
        "· 서버: 112233445566778899",
      );
      // A role with no service is still one row that says so, and the one a console of before
      // the list answers is a list of one.
      const one = drawn(
        <WorkspaceServicesView workspace={{ ...both, services: { messenger: discord } }} />,
      );
      expect(one.match(/<dt>Messenger<\/dt>/g)).toHaveLength(1);
      expect(one).toContain("<dt>Messenger</dt><dd>Discord");
      expect(one.match(/Not set/g)).toHaveLength(2);
    });

    it("asks for each in a group of its own, and for one more below the last", () => {
      const form = drawn(<WorkspaceServicesForm workspace={both} onSubmit={nothing} />);
      expect(legends(form)).toEqual([
        "Sign-in",
        "Git host",
        "Messenger",
        "Messenger 2",
        "Messenger 3",
      ]);
      expect(form).toContain(
        "Where an agent is a member, and what wakes it. Name each one the agents work at.",
      );
      // What a kind takes is asked as its shape names it: a Slack's workspace, a Discord's server.
      expect(form).toContain('<option value="slack" selected="">Slack</option>');
      expect(form).toContain('<option value="discord" selected="">Discord</option>');
      expect(form).toContain(">Workspace address</span>");
      expect(form).toContain('value="acme.slack.com"');
      expect(form).toContain(">Server ID</span>");
      expect(form).toContain('value="112233445566778899"');
      // A messenger is named once: a kind another group holds is offered in no other.
      expect(form.match(/<option value="slack"/g)).toHaveLength(1);
      expect(form.match(/<option value="discord"/g)).toHaveLength(1);
      // Nothing changed yet: the group still to name is no change.
      expect(/<button[^>]*type="submit"[^>]*>/.exec(form)?.[0]).toContain('disabled=""');
      const korean = drawnIn(KOREAN, <WorkspaceServicesForm workspace={both} onSubmit={nothing} />);
      expect(legends(korean).slice(2)).toEqual(["메신저", "메신저 2", "메신저 3"]);
      expect(korean).toContain(">서버 ID</span>");
      expect(korean).toContain("에이전트가 쓰는 메신저를 모두 적어 주세요.");
    });

    it("offers no more to name than a workspace may name, and says a messenger named twice", () => {
      const many = Array.from({ length: 5 }, (_, index) => ({ kind: `chat${index}` }));
      const full = drawn(
        <WorkspaceServicesForm
          workspace={{ ...both, services: servicesAnswerOf({ messengers: many }) }}
          onSubmit={nothing}
        />,
      );
      expect(legends(full).slice(2)).toEqual([
        "Messenger",
        "Messenger 2",
        "Messenger 3",
        "Messenger 4",
        "Messenger 5",
      ]);
      const twice = {
        ...both,
        services: servicesAnswerOf({ messengers: [{ kind: "matrix" }, slack, { kind: "matrix" }] }),
      };
      const form = drawn(<WorkspaceServicesForm workspace={twice} onSubmit={nothing} />);
      expect(form.match(/role="alert"/g)).toHaveLength(1);
      expect(form).toContain(
        '<span class="sc-form-error" role="alert">matrix is named above already: a messenger is named once.</span>',
      );
      expect(
        drawnIn(KOREAN, <WorkspaceServicesForm workspace={twice} onSubmit={nothing} />),
      ).toContain("matrix는 위에 이미 있습니다. 메신저는 한 번씩만 적습니다.");
      // A kind the form knows that two groups hold is shown in both, as each holds it, and said
      // under the second: a group never shows another kind than its own.
      const known = drawn(
        <WorkspaceServicesForm
          workspace={{
            ...both,
            services: servicesAnswerOf({ messengers: [slack, discord, slack] }),
          }}
          onSubmit={nothing}
        />,
      );
      expect(known.match(/<option value="slack" selected="">Slack<\/option>/g)).toHaveLength(2);
      expect(known.match(/<option value="discord" selected="">Discord<\/option>/g)).toHaveLength(1);
      // None is shown where none is held: the sign-in, the git host and the group still to name.
      expect(known.match(/<option value="" selected="">/g)).toHaveLength(3);
      expect(known.match(/role="alert"/g)).toHaveLength(1);
      expect(known).toContain("Slack is named above already: a messenger is named once.");
      expect(
        drawnIn(
          KOREAN,
          <WorkspaceServicesForm
            workspace={{
              ...both,
              services: servicesAnswerOf({ messengers: [slack, discord, slack] }),
            }}
            onSubmit={nothing}
          />,
        ),
      ).toContain("Slack은 위에 이미 있습니다. 메신저는 한 번씩만 적습니다.");
      // A Discord's server is an id, and anything else is said under it.
      const wrong = drawn(
        <WorkspaceServicesForm
          workspace={{
            ...both,
            services: servicesAnswerOf({ messengers: [{ kind: "discord", server: "acme" }] }),
          }}
          onSubmit={nothing}
        />,
      );
      expect(wrong).toContain("Server ID: not written as this service takes it.");
    });

    it("sends the list anew as the groups stand, without one set to none, and its first beside it", () => {
      // The form as it is used, by what it holds: the package's tests draw a page and press
      // nothing, so what a press does is here as the functions the form is made of.
      let held = workspaceServicesHeld(both);
      const sent = () => workspaceServicesPatch(both, held);
      const kinds = () => messengerSlotsShown(held.slots).map((slot) => slot.draft.kind);
      const set = (at: number, draft: Readonly<Record<string, string>>) => {
        const slot = messengerSlotsShown(held.slots)[at];
        if (slot === undefined) {
          throw new Error(`the form shows no group ${at + 1}`);
        }
        held = { ...held, slots: messengerSlotsWith(held.slots, slot.key, draft) };
      };
      // As it opens: the two it names and one more to name, and nothing to send.
      expect(kinds()).toEqual(["slack", "discord", ""]);
      expect(sent()).toEqual({});
      // A kind chosen in the open group, another by its name, with what was typed around it
      // taken off: the list of three, and one more group to name below it.
      set(2, { kind: "other" });
      set(2, { kind: " matrix ", room: " lobby " });
      const matrix = { kind: "matrix", room: "lobby" };
      expect(kinds()).toEqual(["slack", "discord", " matrix ", ""]);
      expect(sent()).toEqual({
        services: { messenger: slack, messengers: [slack, discord, matrix] },
      });
      // The middle group set to none: left out of what is sent, the others in their order,
      // and it is the group still to name, so no other is shown below the last.
      set(1, { kind: "" });
      expect(kinds()).toEqual(["slack", "", " matrix "]);
      expect(sent()).toEqual({ services: { messenger: slack, messengers: [slack, matrix] } });
      // Named again there, it stands where it stood, not after the last.
      set(1, discord);
      expect(sent()).toEqual({
        services: { messenger: slack, messengers: [slack, discord, matrix] },
      });
      // The first set to none: the one after it is the first, for whoever reads one.
      set(0, { kind: "" });
      expect(sent()).toEqual({ services: { messenger: discord, messengers: [discord, matrix] } });
      // Every group set to none: the list of none, and no first.
      set(1, { kind: "" });
      set(2, { kind: "" });
      expect(kinds()).toEqual(["", "", ""]);
      expect(sent()).toEqual({ services: { messenger: null, messengers: [] } });
      // Put back as they were, in any order of typing: nothing changed, nothing is sent.
      set(1, { server: "112233445566778899", kind: "discord" });
      set(0, slack);
      expect(sent()).toEqual({});
      // A parameter of one changed is the list anew; the other services are sent only where
      // they changed, each alone, and the names as they are kept.
      set(1, { kind: "discord", server: "998877665544332211" });
      held = {
        ...held,
        handle: " Acme-Labs ",
        drafts: { ...held.drafts, git: { kind: "github" } },
      };
      expect(sent()).toEqual({
        handle: "acme-labs",
        services: {
          git: { kind: "github" },
          messenger: slack,
          messengers: [slack, { kind: "discord", server: "998877665544332211" }],
        },
      });
      // No more groups than a workspace names messengers: the fifth is the last.
      for (const [at, kind] of ["chat2", "chat3", "chat4"].entries()) {
        set(at + 2, { kind });
      }
      expect(kinds()).toHaveLength(5);
      expect(kinds().at(-1)).toBe("chat4");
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
    expect(form).toContain(
      '<span class="sc-form-error" role="alert">A short name is small letters, digits and hyphens, with a letter or a digit first and last.</span>',
    );
    expect(form).toContain("Not a domain: write it as acme.example.");
    // A value is named by its label on the form, and a kind that may not have a role by the role.
    expect(form).toContain("Organization: not written as this service takes it.");
    expect(form).toContain("This service cannot be named for Messenger.");
    expect(form.match(/aria-invalid="true"/g)).toHaveLength(2);
    // What an agent would be called there is not said of a service that will not be kept.
    expect(form).not.toContain("An agent called mira is");
    const korean = drawnIn(KOREAN, <WorkspaceServicesForm workspace={wrong} onSubmit={nothing} />);
    expect(korean).toContain("도메인 형식이 아닙니다. acme.example처럼 적어 주세요.");
    expect(korean).toContain("조직: 이 서비스가 받는 형식이 아닙니다.");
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
