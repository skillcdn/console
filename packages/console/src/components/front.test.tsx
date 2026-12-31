import { describe, expect, it } from "vitest";
import type { OperatorAct, OperatorInvitation } from "../front-door.js";
import { matchFrontPage } from "../front-pages.js";
import { frontEn } from "../i18n/front-en.js";
import { frontKo } from "../i18n/front-ko.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { InvitationRows, InvitedForm, InviteForm, OnlyThis, WorkspaceLinks } from "./front.js";
import { MakingSteps, OperatorRecordRows } from "./operator.js";

// The front door's pages for whoever is signed in to nothing, and the invitations an operator
// makes (ADR-0368), drawn from their props.

const NOW = "2031-05-01T08:00:00.000Z";
const invitation: OperatorInvitation = {
  id: "0193f2a0-0000-7000-8000-000000000001",
  set: "default",
  known: true,
  login: null,
  note: null,
  createdAt: NOW,
  expiresAt: "2031-05-08T08:00:00.000Z",
  standing: "open",
  workspace: null,
  refused: null,
};

describe("the pages of the front door", () => {
  it("are found by their addresses, and nothing else is one", () => {
    expect(matchFrontPage("/")).toEqual({ name: "root" });
    expect(matchFrontPage("/workspaces")).toEqual({ name: "mine" });
    expect(matchFrontPage("/new")).toEqual({ name: "invited" });
    expect(matchFrontPage("/operator/invitations")).toEqual({ name: "invitations" });
    for (const path of ["/workspaces/acme", "/new/code", "/operator/invitations/1", "/%", "/p/x"]) {
      expect(matchFrontPage(path), path).toEqual({ name: "nothing" });
    }
  });
});

describe("a page that says one thing", () => {
  it("is headed by it, for whoever goes about a page by its headings", () => {
    const html = drawn(<OnlyThis title={frontEn.away.nowhere.title} body="Ask." />);
    expect(html).toContain(`>${frontEn.away.nowhere.title}</h1>`);
    expect(html).toContain(">Ask.</p>");
  });
});

describe("somebody's workspaces", () => {
  it("are links to each one's own address, by the name it gave itself, as text", () => {
    const html = drawn(
      <WorkspaceLinks
        workspaces={[
          {
            name: "<b>Acme</b>",
            host: "acme.console.example.com",
            url: "https://acme.console.example.com",
            state: "active",
          },
          {
            name: "Globex",
            host: "globex.console.example.com",
            url: "https://globex.console.example.com",
            state: "suspended",
          },
          {
            name: "Umbrella",
            host: "umbrella.console.example.com",
            url: "https://umbrella.console.example.com",
            state: "closed",
          },
        ]}
      />,
    );
    expect(html).toContain('href="https://acme.console.example.com">&lt;b&gt;Acme&lt;/b&gt;</a>');
    expect(html.match(new RegExp(frontEn.mine.suspended, "g"))).toHaveLength(1);
    expect(html.indexOf(frontEn.mine.suspended)).toBeGreaterThan(html.indexOf("Globex"));
    expect(html.match(new RegExp(`>${frontEn.mine.closed}<`, "g"))).toHaveLength(1);
    expect(html.indexOf(`>${frontEn.mine.closed}<`)).toBeGreaterThan(html.indexOf("Umbrella"));
  });
});

describe("a workspace made by an invitation", () => {
  it("asks for a name and a label, and for nothing of a set of limits or an administrator", () => {
    const html = drawn(
      <InvitedForm hostPattern="{label}.console.example.com" busy={false} onSubmit={nothing} />,
    );
    expect(html.match(/<input/g)).toHaveLength(2);
    expect(html).toContain(frontEn.invited.labelHint);
    expect(html).not.toContain("{label}");
  });

  it("says where a making stopped with what to do, and none of the server's words", () => {
    const html = drawn(
      <MakingSteps
        making={{ step: "database", stopped: true }}
        steps={frontEn.invited.steps}
        stopped={frontEn.invited.stopped}
        goOn={<button type="button">go on</button>}
      />,
    );
    expect(html).toContain(frontEn.invited.stopped);
    expect(html).toContain("go on</button>");
    expect(html).not.toContain(frontEn.one.making.stoppedBody);
    expect(html).toContain(frontEn.invited.steps.database);
    expect(html).not.toContain(frontEn.one.making.steps.database);
  });
});

describe("an operator's invitations", () => {
  it("say whom each is for and how it stands, and offer to take back an open one alone", () => {
    const items: OperatorInvitation[] = [
      invitation,
      { ...invitation, id: "2", login: "bob" },
      { ...invitation, id: "3", set: "large", standing: "used", workspace: "north" },
      { ...invitation, id: "4", set: "vast", known: false, standing: "revoked" },
    ];
    const rows = (
      <InvitationRows
        items={items}
        hrefOf={(slug) => `/operator/w/${slug}`}
        busy={false}
        onTakeBack={nothing}
      />
    );
    const html = drawn(rows);
    expect(html.match(new RegExp(`>${frontEn.invite.takeBack}<`, "g"))).toHaveLength(2);
    // Whom one was for that opens no more is kept nowhere: that it was for anybody is not said.
    expect(html.match(new RegExp(`>${frontEn.invite.anyone}<`, "g"))).toHaveLength(1);
    expect(html).toContain(frontEn.invite.only("bob"));
    expect(html).toContain('href="/operator/w/north"');
    expect(html).toContain(frontEn.one.limits.unknownSet("vast"));
    const korean = drawnIn(KOREAN, rows);
    expect(korean).toContain(frontKo.invite.only("bob"));
    expect(korean).toContain(frontKo.invite.standing.revoked);
  });

  it("are told from one another by what was noted and when they were made, on the button that takes one back too", () => {
    const items: OperatorInvitation[] = [
      { ...invitation, id: "1", note: "<i>Harbor</i> team" },
      { ...invitation, id: "2", createdAt: "2031-05-01T09:30:00.000Z" },
      { ...invitation, id: "3", login: "bob", createdAt: "2031-05-01T10:30:00.000Z" },
    ];
    for (const [pack, words] of [
      [ENGLISH, frontEn],
      [KOREAN, frontKo],
    ] as const) {
      const html = drawnIn(
        pack,
        <InvitationRows items={items} hrefOf={(slug) => slug} busy={false} onTakeBack={nothing} />,
      );
      const names = [...html.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map(([, name]) => name);
      expect(new Set(names).size).toBe(3);
      for (const name of names) {
        // Whoever says what they read on the button reaches it by its name.
        expect(name?.startsWith(words.invite.takeBack)).toBe(true);
      }
      // As text, whatever was noted.
      expect(html).toContain(`&lt;i&gt;Harbor&lt;/i&gt; team · ${words.invite.anyone}`);
      expect(html.match(new RegExp(`${words.invite.madeAt} <time`, "g"))).toHaveLength(3);
    }
  });

  it("say what the chosen set holds the workspace to, and that there is no limit where it sets none", () => {
    const form = (sets: Parameters<typeof InviteForm>[0]["sets"]) =>
      drawn(<InviteForm sets={sets} busy={false} onSubmit={nothing} />);
    const { holds } = frontEn.invite;
    const { bounds } = ENGLISH.messages.settings.usage;
    // The set a deployment has where it names none holds a workspace to nothing.
    const free = form([{ name: "default", bounds: {} }]);
    expect(free).toContain(holds.title);
    expect(free).toContain(holds.nothing);
    const some = form([
      { name: "default", bounds: { people: 12, storedBytes: 5 * 1024 ** 3, ofALaterServer: 4 } },
      { name: "large", bounds: { people: 5000 } },
    ]);
    expect(some).not.toContain(holds.nothing);
    expect(some).toContain(`${bounds.people}: 12`);
    expect(some).toContain(`${bounds.storedBytes}: 5.0 GB`);
    expect(some).toContain(`${bounds.projects}: ${holds.noLimit}`);
    expect(some).toContain("ofALaterServer: 4");
    expect(some).not.toContain("5,000");
  });

  it("have the place where the link is said on the page before there is one", () => {
    const form = drawn(<InviteForm sets={[]} busy={false} onSubmit={nothing} />);
    expect(form).toContain('<p class="sc-visually-hidden" role="status"></p>');
  });

  it("say when somebody was sent away with one, and what whoever reads it can do", () => {
    const rowsOf = (refused: OperatorInvitation["refused"]) => (
      <InvitationRows
        items={[{ ...invitation, refused }]}
        hrefOf={(slug) => `/operator/w/${slug}`}
        busy={false}
        onTakeBack={nothing}
      />
    );
    const { refused } = frontEn.invite;
    expect(drawn(rowsOf(null))).not.toContain(refused.at);
    const html = drawn(rowsOf({ at: "2031-05-02T08:00:00.000Z", why: "no_room" }));
    expect(html).toContain(refused.at);
    expect(html).toContain('dateTime="2031-05-02T08:00:00.000Z"');
    expect(html).toContain(refused.why.no_room);
    const korean = drawnIn(KOREAN, rowsOf({ at: NOW, why: "server" }));
    expect(korean).toContain(frontKo.invite.refused.why.server);
  });

  it("show the link of the one just made, once and to be copied", () => {
    const url = "https://console.example.com/new?code=cns_w_made-up";
    const form = (over: boolean) =>
      drawn(
        <InviteForm
          sets={[{ name: "default", bounds: {} }]}
          busy={false}
          made={{ invitation: { ...invitation, login: "bob" }, url }}
          over={over}
          onSubmit={nothing}
        />,
      );
    const html = form(false);
    expect(html).toContain(`<pre class="sc-code">${url}</pre>`);
    // Taken back since, it is the last thing to send to anybody.
    expect(form(true)).not.toContain(url);
    // Whom it is for stands beside it, which is all that tells it from the one before.
    expect(html).toContain(`<p>${frontEn.invite.only("bob")}</p>`);
    // An empty form makes one for whoever has the link: a press that comes twice makes none.
    const pressed = /<button[^>]*type="submit"[^>]*>/;
    expect(pressed.exec(html)?.[0]).toContain("disabled");
    expect(html).toContain(frontEn.invite.nextOne);
    const first = drawn(<InviteForm sets={[]} busy={false} onSubmit={nothing} />);
    expect(pressed.exec(first)?.[0]).not.toContain("disabled");
    expect(first).not.toContain(frontEn.invite.nextOne);
    // One set is no choice.
    expect(html).not.toContain("<select");
    expect(
      drawn(
        <InviteForm
          sets={[
            { name: "default", bounds: {} },
            { name: "large", bounds: {} },
          ]}
          busy={false}
          onSubmit={nothing}
        />,
      ),
    ).toContain("<select");
  });

  it("are in the record as who did what: a workspace somebody invited made is no operator's act", () => {
    const html = drawn(
      <OperatorRecordRows
        acts={[
          {
            id: "1",
            at: NOW,
            act: "workspace new",
            operator: null,
            workspace: "north",
            stands: true,
            outcome: "done",
            detail: [
              { name: "invited", value: "true" },
              { name: "host", value: "north.console.example.com" },
            ],
          },
        ]}
        hrefOf={(slug) => `/operator/w/${slug}`}
      />,
    );
    expect(html).toContain(frontEn.record.byInvitation);
    expect(html).not.toContain(frontEn.record.onServer);
    expect(html).not.toContain("true");
  });

  it("are in the record as named by an administrator of theirs, with what they were called before", () => {
    const html = drawn(
      <OperatorRecordRows
        acts={[
          {
            id: "1",
            at: NOW,
            act: "workspace name",
            operator: null,
            workspace: "north",
            stands: true,
            outcome: "done",
            detail: [
              { name: "after", value: "North Harbor" },
              { name: "administrator", value: "true" },
              { name: "before", value: "North" },
            ],
          },
        ]}
        hrefOf={(slug) => `/operator/w/${slug}`}
      />,
    );
    expect(html).toContain(frontEn.record.byAdministrator);
    expect(html).not.toContain(frontEn.record.onServer);
    expect(html).toContain("before: North");
    expect(html).toContain("after: North Harbor");
    expect(html).not.toContain("true");
  });

  it("are led to from the record while the workspace is there, and one taken away is named alone", () => {
    const act: OperatorAct = {
      id: "1",
      at: NOW,
      act: "workspace suspend",
      operator: "alice",
      workspace: "north",
      stands: true,
      outcome: "done",
      detail: [],
    };
    const rows = (acts: readonly OperatorAct[]) =>
      drawn(<OperatorRecordRows acts={acts} hrefOf={(slug) => `/operator/w/${slug}`} />);
    expect(rows([act])).toContain('<a href="/operator/w/north">north</a>');
    // Its short name may be another's by now, which this was not done to.
    const gone = rows([{ ...act, stands: false }]);
    expect(gone).toContain("north");
    expect(gone).not.toContain("<a ");
  });

  it("are in the record with what was before what is, whatever order the server answers them in", () => {
    const act: OperatorAct = {
      id: "7",
      act: "workspace limits",
      workspace: "acme",
      operator: "alice",
      outcome: "done",
      detail: [
        { name: "after", value: "large" },
        { name: "before", value: "default" },
      ],
      at: NOW,
      stands: true,
    };
    const { details } = frontEn.record;
    expect(drawn(<OperatorRecordRows acts={[act]} />)).toContain(
      `${details.before}: default · ${details.after}: large`,
    );
  });

  it("are in the record in the reader's words: no name of a field, no time as a machine writes it", () => {
    const html = drawn(
      <OperatorRecordRows
        acts={[
          {
            id: "1",
            at: NOW,
            act: "workspace limits",
            operator: "alice",
            workspace: "north",
            stands: true,
            outcome: "done",
            detail: [
              { name: "set", value: "large" },
              { name: "bounds", value: "people, storedBytes" },
              { name: "until", value: "2027-01-05T23:59:59.000Z" },
              { name: "before", value: "default" },
              {
                name: "after",
                value: "large people=1500 storedBytes=1073741824 until 2027-01-05T12:00:00.000Z",
              },
            ],
          },
          {
            id: "2",
            at: NOW,
            act: "workspace delete",
            operator: null,
            workspace: "south",
            stands: true,
            outcome: "failed",
            detail: [
              { name: "step", value: "files" },
              { name: "said", value: "the bucket did not answer" },
              { name: "dropped", value: "3" },
            ],
          },
          {
            id: "3",
            at: NOW,
            act: "workspace new",
            operator: null,
            workspace: "south",
            stands: true,
            outcome: "failed",
            detail: [{ name: "step", value: "schema" }],
          },
        ]}
      />,
    );
    expect(html).toContain("before: default · after: large, People 1,500, Files 1.0 GB, until Jan");
    expect(html).toContain(">why: the bucket did not answer<");
    expect(html).toContain(`>step: ${frontEn.one.making.steps.schema}<`);
    expect(html).not.toMatch(/people=|T12:00|storedBytes|dropped/);
  });
});
