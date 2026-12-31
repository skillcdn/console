import { describe, expect, it } from "vitest";
import type { RestAgent, RestPerson } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { ERASURE_WAIT_DAYS } from "../limits.js";
import { drawer, drawn, nothing, textOf } from "../testing/drawing.js";
import { ALICE, agentAccount, BOB, idOf, person } from "../testing/fixtures.js";
import { AgentAccountList } from "./agents.js";
import {
  ErasingAsked,
  ListingForm,
  PeopleList,
  supervisedBy,
  TeamForm,
  TeamList,
} from "./people.js";

/** An agent account no runner has spoken for. */
const UNHEARD = { state: null, runner: null };

const drawPeopleList = drawer(PeopleList, { people: [ALICE, BOB], me: BOB });

describe("people", () => {
  it("lists everyone with what they are, and lets an administrator change it", () => {
    const read = drawPeopleList({});
    expect(read).toContain("Administrator");
    const seen = drawPeopleList({
      me: undefined,
      people: [ALICE],
      workHref: (person) => `/people/${person.id}/work`,
      agentsHref: (person) => `/people/${person.id}/agents`,
    });
    expect(seen).toContain(`href="/people/${ALICE.id}/work"`);
    expect(seen).toContain(`href="/people/${ALICE.id}/agents"`);
    expect(read).not.toContain("/agents");
    expect(read).not.toContain("/work");
    expect(read).toContain("Member");
    expect(read).toContain("(you)");
    expect(read).not.toContain("<select");
    const change = drawPeopleList({ me: ALICE, onChangeRole: nothing });
    expect(change.match(/<select/g)).toHaveLength(2);
    expect(change).toContain('value="admin"');
  });

  it("names a person's manager and the team a manager has, and lets an administrator set the manager", () => {
    const managed: RestPerson = { ...BOB, managerId: ALICE.id };
    const read = drawPeopleList({ people: [ALICE, managed] });
    expect(read).toMatch(/<dt>Manager<\/dt><dd><span class="sc-person"[^>]*>.*?Alice Example/);
    expect(read).toMatch(
      /<dt>Direct reports<\/dt><dd><span class="sc-person-reports" title="bob"><span class="sc-workers">/,
    );
    expect(read).toContain(">1 person</span>");
    expect(read).toMatch(/<dt>Manager<\/dt><dd><span class="sc-muted">None/);
    expect(read).not.toContain("<select");
    const change = drawPeopleList({
      people: [ALICE, managed],
      me: ALICE,
      onChangeManager: nothing,
    });
    // A picker per person (ADR-0037): the manager as it stands in the field's place, or the
    // field that searches everyone but themselves.
    expect(change).not.toContain("<select");
    expect(change.match(/role="combobox"/g)).toHaveLength(1);
    expect(change).toContain('aria-label="Manager of Alice Example"');
    expect(change).toContain('placeholder="None"');
    expect(change).toMatch(/sc-picker-chosen[\s\S]*?Alice Example/);
    // Changed in place, the manager reads as a fact does until the pointer or the focus is on it.
    expect(change.match(/class="sc-picker sc-picker-quiet"/g)).toHaveLength(1);
    expect(change.match(/class="sc-picker sc-picker-chosen sc-picker-quiet"/g)).toHaveLength(1);
    // A person's manager may be nobody: the press on it takes it away.
    expect(change.match(/class="sc-picker-clear" aria-label="Remove"/g)).toHaveLength(1);
  });

  it("changes an agent account's manager in place, which is never taken away (ADR-0084)", () => {
    const mira = agentAccount({ login: "carol" });
    const managed: RestPerson = { ...BOB, managerId: ALICE.id };
    const change = drawPeopleList({
      people: [ALICE, managed, mira],
      me: ALICE,
      onChangeManager: nothing,
    });
    // The account's manager stands as a person's does, and the press on it opens the field to
    // choose another: the console refuses an account with no manager, so the page asks for none.
    expect(change.match(/class="sc-picker sc-picker-chosen sc-picker-quiet"/g)).toHaveLength(2);
    expect(change.match(/class="sc-picker-clear" aria-label="Change"/g)).toHaveLength(1);
    expect(change.match(/class="sc-picker-clear" aria-label="Remove"/g)).toHaveLength(1);
    expect(change.indexOf('aria-label="Remove"')).toBeLessThan(
      change.indexOf('aria-label="Change"'),
    );
  });

  it("offers an agent account that administers everyone's manager but its own (ADR-0180)", () => {
    const mira = agentAccount({ login: "carol", role: "admin", managerId: BOB.id });
    const change = drawPeopleList({
      people: [ALICE, BOB, mira],
      me: mira,
      onChangeManager: nothing,
    });
    expect(change.match(/aria-label="Manager of [^"]*"/g)).toEqual([
      'aria-label="Manager of Alice Example"',
      'aria-label="Manager of bob"',
    ]);
    // It reads whom it reports to, as everyone does.
    expect(change).toMatch(/<dt>Manager<\/dt><dd><span class="sc-person"[^>]*>.*?bob/);
  });

  it("says on an agent account's card how much of its product's allowance is used, as the agents' list does (ADR-0156, board #981)", () => {
    const mira = agentAccount({ login: "carol" });
    const rae: RestPerson = { ...mira, id: idOf("a"), handle: "rae" };
    const now = Date.parse("2026-11-24T03:00:00.000Z");
    const at = "2026-11-24T02:58:00.000Z";
    const usage = [
      { name: "5-hour", used: 0.42, resetsAt: "2026-11-24T05:00:00.000Z", at },
      { name: "weekly", used: 1, resetsAt: "2026-11-27T05:00:00.000Z", at },
      // One whose reset has passed says nothing of the window after it.
      { name: "gone", used: 0.99, resetsAt: "2026-11-24T02:00:00.000Z", at },
    ];
    const account = (person: RestPerson, of: Partial<RestAgent>): RestAgent => ({
      person,
      manager: ALICE,
      supervised: false,
      ...UNHEARD,
      ...of,
    });
    // Bob supervises neither account: what the console answers him of them is what he reads.
    const read = drawPeopleList({
      people: [ALICE, BOB, mira, rae],
      agents: [account(mira, { usage }), account(rae, {})],
      now,
    });
    // The fact is the agents' list's own: the same row, the same meters, the same words.
    const listed = drawn(<AgentAccountList agents={[account(mira, { usage })]} now={now} />);
    const fact = /<div class="sc-person-fact sc-agent-card-usage"><dt>Usage<\/dt>.*?<\/dd><\/div>/;
    expect(read.match(fact)?.[0]).toBe(listed.match(fact)?.[0]);
    expect(read.match(fact)?.[0]).toContain(
      '<span class="sc-progress-label">5 hours</span><span class="sc-progress-note">resets <time',
    );
    expect(read).toContain('<span class="sc-progress-figure">42%</span>');
    expect(read).toMatch(/<div class="sc-progress sc-progress-full">.*?>Week<\/span>/);
    expect(read).not.toContain("99%");
    // One card says it, the account's whose product said so: a person's card says nothing of
    // an allowance, and neither does an account's whose product said none.
    expect(read.split("<dt>Usage</dt>")).toHaveLength(2);
    expect(read.indexOf("@mira")).toBeLessThan(read.indexOf("<dt>Usage</dt>"));
    expect(read.indexOf("<dt>Usage</dt>")).toBeLessThan(read.indexOf("@rae"));
    // Nothing where the page holds no accounts, where every window is over, or where the
    // account is not among those the console answered.
    expect(drawPeopleList({ people: [ALICE, mira] })).not.toContain("sc-agent-card-usage");
    expect(
      drawPeopleList({
        people: [ALICE, mira],
        agents: [account(mira, { usage: usage.slice(2) })],
        now,
      }),
    ).not.toContain("sc-agent-card-usage");
    expect(
      drawPeopleList({ people: [ALICE, mira], agents: [account(rae, { usage })], now }),
    ).not.toContain("sc-agent-card-usage");
    // In Korean, by the pack's words.
    expect(
      drawPeopleList({ people: [ALICE, mira], agents: [account(mira, { usage })], now }, KOREAN),
    ).toContain(`<dt>${KOREAN.messages.agents.accounts.usage}</dt>`);
  });

  describe("an agent account among the people (ADR-0084)", () => {
    const mira = agentAccount({
      login: "carol",
      title: "Release engineer",
      managerId: BOB.id,
      invited: true,
      avatarParts: {
        set: 1,
        palette: 0,
        ground: 0,
        form: 1,
        material: 0,
        accent: 0,
        vein: 7,
      },
    });
    const read = drawPeopleList({ people: [ALICE, BOB, mira], me: ALICE });

    it("says what a member does under their name, marks an agent account, and lets whoever may write a title (ADR-0084)", () => {
      expect(read).toContain('<span class="sc-person-card-title">Release engineer</span>');
      // Its picture is drawn from its parts, where a person's is the provider's or an initial.
      expect(read).toMatch(
        /<img class="sc-avatar-drawn sc-avatar sc-avatar-lg" src="data:image\/png;base64,[A-Za-z0-9+/=]+" width="128" height="128" alt=""/,
      );
      expect(read.match(/<img class="sc-avatar-drawn sc-avatar sc-avatar-lg"/g)).toHaveLength(1);
      // The account is called by its handle, said to be an agent, and to be waiting for its sign-in.
      expect(read).toMatch(/Mira<span class="sc-badge sc-badge-neutral"[^>]*>Agent<\/span>/);
      expect(read).toContain("@mira · carol · Invited, not signed in yet");
      // Whoever may write no title is offered none to write.
      expect(read).not.toContain("<dt>Title</dt>");
    });

    it("lists the people first and the agent accounts after them, each with how many", () => {
      expect(read).toMatch(
        /aria-label="People"><h2 class="sc-section-title">People<span class="sc-badge sc-badge-neutral sc-badge-kind-count">2<\/span><\/h2>/,
      );
      expect(read).toMatch(
        /aria-label="Agent accounts"><h2 class="sc-section-title">Agent accounts<span class="sc-badge sc-badge-neutral sc-badge-kind-count">1<\/span><\/h2>/,
      );
      expect(read.indexOf('aria-label="People"')).toBeLessThan(
        read.indexOf('aria-label="Agent accounts"'),
      );
      // Where there are people alone, they stand under the page's own title.
      const peopleAlone = drawPeopleList({ me: ALICE });
      expect(peopleAlone).not.toContain("sc-section-title");
      expect(peopleAlone).toContain('aria-label="People"');
    });

    it("leads from an agent account's card to its page, and lists agents of people alone", () => {
      const linked = drawPeopleList({
        people: [ALICE, BOB, mira],
        me: ALICE,
        agentHref: (person) => `/agents/${person.handle}`,
        agentsHref: (person) => `/people/${person.id}/agents`,
      });
      expect(linked).toContain('<a class="sc-person-card-link" href="/agents/mira">Mira</a>');
      expect(linked).toContain('href="/agents/mira">Its page</a>');
      // A person's agents are a person's: none are listed of an agent account.
      expect(linked.match(/\/agents">Agents<\/a>/g)).toHaveLength(2);
    });

    it("lets an administrator write anyone's title and choose an agent account's role (ADR-0180)", () => {
      const administered = drawPeopleList({
        people: [ALICE, BOB, mira],
        me: ALICE,
        onChangeRole: nothing,
        onChangeTitle: nothing,
      });
      expect(administered.match(/<dt>Title<\/dt>/g)).toHaveLength(3);
      expect(administered).toContain('aria-label="Title of Mira"');
      expect(administered).toContain('value="Release engineer"');
      expect(administered.match(/<select/g)).toHaveLength(3);
      expect(administered).toContain('aria-label="Role of Mira"');
    });

    it("lets a supervisor write the title of the agent account below them, and nobody else's", () => {
      expect(supervisedBy(BOB, mira, [ALICE, BOB, mira])).toBe(true);
      expect(supervisedBy(ALICE, mira, [ALICE, BOB, mira])).toBe(false);
      expect(supervisedBy(ALICE, mira, [ALICE, { ...BOB, managerId: ALICE.id }, mira])).toBe(true);
      expect(supervisedBy(ALICE, { ...BOB, managerId: ALICE.id }, [ALICE, BOB])).toBe(false);
      const supervised = drawPeopleList({
        people: [ALICE, BOB, mira],
        onChangeTitle: nothing,
        mayChangeTitle: (person) => supervisedBy(BOB, person, [ALICE, BOB, mira]),
      });
      expect(supervised.match(/<dt>Title<\/dt>/g)).toHaveLength(1);
      expect(supervised).toContain('aria-label="Title of Mira"');
    });
  });

  it("names the teams a person is in as chips, and lets an administrator put them in one from their card (ADR-0073)", () => {
    const team = {
      id: idOf(71),
      key: "platform",
      name: "Platform",
      memberIds: [BOB.id],
      createdAt: "2026-11-02T01:00:00.000Z",
    };
    const read = drawPeopleList({ teams: [team] });
    expect(read).toMatch(/<dt>Teams<\/dt><dd><div class="sc-chips"><span class="sc-chip">/);
    expect(read).toContain('<span class="sc-chip-label">Platform</span>');
    expect(read).not.toContain("sc-chip-remove");
    expect(read).not.toContain('role="combobox"');
    // Nobody in a team and nothing to add: no row of teams on the card.
    expect(read.match(/<dt>Teams<\/dt>/g)).toHaveLength(1);
    const kept = drawPeopleList({
      me: ALICE,
      teams: [team],
      onJoinTeam: nothing,
      onLeaveTeam: nothing,
    });
    expect(kept).toContain('aria-label="Take bob out of Platform"');
    expect(kept).toMatch(
      /class="sc-picker sc-picker-add"><input[^>]*aria-label="Add Alice Example to a team"/,
    );
    expect(kept).not.toContain('aria-label="Add bob to a team"');
    // The teams themselves are kept on a view of their own.
    expect(kept).not.toContain("New team");
    expect(drawPeopleList({ me: undefined, people: [ALICE], teams: [] })).not.toContain("Teams");
  });

  it("shows the teams as cards, with who is in each, and lets an administrator keep them (ADR-0073)", () => {
    const platform = {
      id: idOf(71),
      key: "platform",
      name: "Platform",
      memberIds: [BOB.id],
      createdAt: "2026-11-02T01:00:00.000Z",
    };
    const design = { ...platform, id: idOf(72), key: "design", name: "Design", memberIds: [] };
    const read = drawn(<TeamList teams={[design, platform]} people={[ALICE, BOB]} />);
    expect(read).toContain('<h2 class="sc-team-name">Design</h2>');
    // Each team says its key (ADR-0074), what a grant, a plugin and the command call it by.
    expect(read).toMatch(/<span class="sc-fine-faint"[^>]*>platform<\/span>/);
    expect(read).toContain("1 member");
    expect(read).toContain("0 members");
    expect(read).toContain("Nobody in it yet.");
    expect(read).toMatch(
      /<span class="sc-chip"><span class="sc-chip-label"><span class="sc-person" title="bob">/,
    );
    expect(read).not.toContain("<input");
    expect(read).not.toContain("<button");
    const kept = drawn(
      <TeamList
        teams={[design, platform]}
        people={[ALICE, BOB]}
        onRename={nothing}
        onRemove={nothing}
        onAddMember={nothing}
        onRemoveMember={nothing}
      />,
    );
    expect(kept).toContain('aria-label="Name of the team Platform"');
    expect(kept).toContain('value="Platform"');
    expect(kept).toContain('aria-label="Take bob out of Platform"');
    // A person is added from the end of the team's row, searched among those in and not in it.
    expect(kept).toContain('aria-label="Add a person to Platform"');
    expect(kept).toContain('aria-label="Add a person to Design"');
    expect(kept.match(/>Delete team</g)).toHaveLength(2);
    expect(kept).not.toContain("Nobody in it yet.");
    expect(drawn(<TeamList teams={[]} people={[ALICE]} />)).toContain("No teams yet");
  });

  it("makes a team by its name", () => {
    const form = drawn(<TeamForm onSubmit={nothing} onCancel={nothing} />);
    expect(form).toContain('aria-label="New team"');
    expect(form).toContain("Team name");
    // The key is asked beside the name, with what one may be under it, and stays once the team is made.
    expect(form).toMatch(
      /Key<\/label><input[^>]*><span[^>]*class="sc-field-hint">Lowercase letters/,
    );
    expect(form).toMatch(/<button disabled="" type="submit"[^>]*>Make the team</);
    expect(form).toContain(">Cancel<");
  });

  it("shows a person's work email where the console answers one, and lets an administrator write it (ADR-0069)", () => {
    const mailed: RestPerson = { ...BOB, email: "bob@example.test" };
    const read = drawPeopleList({ people: [ALICE, mailed] });
    expect(read).toMatch(/<dt>Work email<\/dt><dd><span class="sc-person-email">bob@example.test/);
    expect(read).not.toContain('type="email"');
    // A person the console answers no address for has no row; an administrator writes everyone's.
    expect(read.match(/<dt>Work email<\/dt>/g)).toHaveLength(1);
    const change = drawPeopleList({ people: [ALICE, mailed], me: ALICE, onChangeEmail: nothing });
    expect(change.match(/type="email"/g)).toHaveLength(2);
    expect(change).toContain('value="bob@example.test"');
    expect(change).toContain('aria-label="Work email of bob"');
    // A quiet field, its hint on hover: where an address comes from, and who reads it.
    expect(change.match(/class="sc-input sc-input-quiet"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(change).toContain("Read by an administrator, the person, and a plugin allowed to.");
  });

  describe("who is in, and who is out", () => {
    const carol = person({
      id: idOf(3),
      login: "carol",
      status: "deactivated",
      deactivatedAt: "2026-10-12T09:00:00.000Z",
    });
    const dave: RestPerson = { ...carol, id: idOf(4), login: "dave", source: "organization" };

    it("keeps those out apart, with the way back in, and shows the logins let in with the way out", () => {
      const dana = {
        id: idOf(77),
        host: "gh" as const,
        login: "dana",
        createdAt: "2026-10-12T09:00:00.000Z",
      };
      const read = drawPeopleList({ people: [ALICE, carol, dave], listed: [dana] });
      expect(read).toContain("Added, not signed in yet");
      expect(read).toContain("dana");
      expect(read).toContain("at GitHub");
      expect(read).toContain("Deactivated");
      expect(read).toContain("Left the organization");
      expect(read).not.toContain("<button");
      const kept = drawPeopleList({
        people: [ALICE, carol, dave],
        listed: [dana],
        me: ALICE,
        onChangeStatus: nothing,
        onUnlist: nothing,
      });
      // Carol may be taken back in; Dave comes and goes with the organization; Alice is not her own to take out.
      expect(kept.match(/>Reactivate</g)).toHaveLength(1);
      expect(kept).not.toContain(">Deactivate<");
      expect(kept).toContain(">Remove<");
      const others = drawPeopleList({ me: ALICE, onChangeStatus: nothing });
      expect(others.match(/>Deactivate</g)).toHaveLength(1);
    });

    it("offers to erase a member who is out, and nobody who is in (ADR-0352)", () => {
      const people = [ALICE, BOB, carol, dave];
      // Read, nobody is erased here.
      expect(drawPeopleList({ people, me: ALICE, onChangeStatus: nothing })).not.toContain(
        ">Erase<",
      );
      const erased: string[] = [];
      const kept = drawPeopleList({
        people,
        me: ALICE,
        onChangeStatus: nothing,
        onErase: (person) => void erased.push(person.login),
      });
      // Carol, whom an administrator took out, and Dave, whom the organization did: never Bob, who is in.
      expect(kept.match(/>Erase</g)).toHaveLength(2);
      expect(kept.indexOf(">Erase<")).toBeGreaterThan(kept.indexOf("Deactivated"));
      // Whom the console would refuse is not offered: the caller says who.
      const narrowed = drawPeopleList({
        people,
        me: ALICE,
        onErase: nothing,
        mayErase: (person) => person.id !== carol.id,
      });
      expect(narrowed.match(/>Erase</g)).toHaveLength(1);
      expect(drawPeopleList({ people, me: ALICE, onErase: nothing }, KOREAN)).toContain(">삭제<");
    });

    it("says what is kept of those out, and of one to be erased the day and the way to call it off (ADR-0406)", () => {
      const waits: RestPerson = { ...carol, eraseAt: "2031-07-03T12:00:00.000Z" };
      const ways = {
        people: [ALICE, waits, dave],
        me: ALICE,
        onChangeStatus: nothing,
        onErase: nothing,
        onCallOffErasure: nothing,
      };
      const read = drawPeopleList(ways);
      expect(read).toContain("Everything of theirs is kept.");
      expect(read).toContain("Will be erased on Jul 3, 2031");
      // The one that waits: called off, taken back in, or begun at once; the other, as ever.
      expect(read.match(/>Cancel erasure</g)).toHaveLength(1);
      expect(read.match(/>Reactivate</g)).toHaveLength(1);
      expect(read.match(/>Erase</g)).toHaveLength(1);
      // At once is for whoever runs the console, whom the caller knows: offered to nobody else.
      expect(read).not.toContain(">Erase now<");
      const runs = drawPeopleList({ ...ways, mayEraseNow: true });
      expect(runs.match(/>Erase now</g)).toHaveLength(1);
      expect(runs.match(/>Erase</g)).toHaveLength(1);
      // The way that nothing brings back stands last, after both that do.
      expect(runs).toMatch(/>Cancel erasure<.*>Reactivate<.*>Erase now</s);
      // Nothing is asked before the press.
      expect(runs).not.toContain("<form");
      const korean = drawPeopleList(ways, KOREAN);
      expect(korean).toContain("2031년 7월 3일에 삭제됩니다");
      expect(korean).toContain(">삭제 취소<");
      // Nobody who only reads is given a way.
      expect(drawPeopleList({ people: [ALICE, waits], me: BOB })).not.toContain("<button");
      expect(drawPeopleList({ people: [ALICE, BOB], me: ALICE })).not.toContain("is kept");
    });

    it("asks before an erasure when it is done, what goes and what stays, of an agent account its own", () => {
      const draw = drawer(ErasingAsked, {
        person: carol,
        busy: false,
        onSubmit: nothing,
        onCancel: nothing,
      });
      const asked = textOf(draw({}));
      expect(asked).toContain("Erase carol?");
      expect(asked).toContain(`Done in ${ERASURE_WAIT_DAYS} days.`);
      expect(asked).toMatch(/What goes.*Name, login.*Sign-ins they linked.*What stays.*Tasks/s);
      expect(asked).not.toContain("transcript");
      // What stays of them that no removal takes: their name in what somebody else wrote.
      expect(asked).toMatch(/What stays.*Their name where somebody else wrote it, as written/s);
      expect(asked).toMatch(/What stays.*Messages and files they sent to agent accounts/s);
      // A person may be back, as somebody new; of an agent account it is the handle that is spent.
      expect(asked).toContain("Signing in again with the same account makes a new member.");
      expect(asked).not.toContain("handle");
      const ofAnAccount = textOf(draw({ person: agentAccount() }, KOREAN));
      expect(ofAnAccount).toMatch(/지워지는 것.*시크릿.*대화 기록.*남는 것.*쓴 작업/s);
      expect(ofAnAccount).not.toContain("연결해 둔 로그인");
      expect(ofAnAccount).toContain("이 핸들은 다시 쓸 수 없습니다.");
      expect(ofAnAccount).not.toContain("새 구성원");
    });

    it("names the organization that says who is in, and when it was last read", () => {
      const unread = drawPeopleList({
        me: undefined,
        people: [ALICE],
        organization: { host: "gh", name: "acme", syncedAt: null },
      });
      expect(unread).toContain("The organization acme at GitHub says who is in.");
      expect(unread).toContain("Not read yet.");
      const synced = drawPeopleList({
        me: undefined,
        people: [ALICE],
        organization: { host: "gh", name: "acme", syncedAt: "2026-10-12T09:00:00.000Z" },
      });
      expect(synced).toContain("Last read");
      expect(synced).toContain("<time");
    });

    it("says of whom a person is by the organization's name, apart from their own login", () => {
      // A person the organization let in is of it by the organization's name, set apart from
      // their own login, so that the login is never read as the organization's name.
      const ofIt = drawPeopleList({
        me: undefined,
        people: [
          { ...ALICE, source: "organization" },
          { ...dave, name: "Dave Example" },
          { ...BOB, id: idOf(5), login: "erin@acme.test", name: "Erin Example", source: "domain" },
        ],
        organization: { host: "gh", name: "acme", syncedAt: null },
      });
      expect(ofIt).toContain('<span class="sc-person-card-note">alice · Member of acme</span>');
      expect(ofIt).toContain('dave · <span class="sc-person-note">Left the organization');
      expect(ofIt).toContain(
        '<span class="sc-person-card-note">erin@acme.test · Account at acme.test</span>',
      );
      expect(ofIt).not.toContain("Of the organization");
      expect(ofIt).not.toContain("Of the domain");
      // Without the organization named by the console, the plain words stand.
      const plain = drawPeopleList({
        me: undefined,
        people: [{ ...ALICE, source: "organization" }],
      });
      expect(plain).toContain("Of the organization");
    });
  });

  it("lets someone in by a login spelled as its host spells one", () => {
    const both = drawn(
      <ListingForm
        providers={[
          { key: "gh", label: "GitHub", admits: { organization: null, domains: [] } },
          { key: "google", label: "Google", admits: { organization: null, domains: [] } },
        ]}
        onSubmit={nothing}
      />,
    );
    expect(both).toContain("Login, or address");
    expect(both).toContain("<select");
    expect(both).toContain("disabled");
    const one = drawn(
      <ListingForm
        providers={[{ key: "gh", label: "GitHub", admits: { organization: null, domains: [] } }]}
        onSubmit={nothing}
      />,
    );
    expect(one).not.toContain("<select");
  });
});
