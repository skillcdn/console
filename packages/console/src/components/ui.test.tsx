import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, agentAccount, BOB, TODAY } from "../testing/fixtures.js";
import {
  Avatar,
  Chip,
  DueBadge,
  KindMark,
  PersonChip,
  PersonOption,
  PriorityBadge,
  personName,
  StateBadge,
  shownName,
  Time,
  Workers,
} from "./ui.js";

describe("a moment told short", () => {
  const AT = "2026-11-10T14:02:11.000Z";

  it("gives the hour alone on the day it is read against, and the day with it on another", () => {
    // Read against its own day, whatever the zone of the machine: the hour and nothing else.
    const same = drawn(<Time iso={AT} precision="clock" against={AT} />);
    expect(same).toMatch(
      /^<time class="sc-time" dateTime="2026-11-10T14:02:11\.000Z" title="[^"]+">\d{1,2}:\d{2}\s[AP]M<\/time>$/,
    );
    // Read against a day three days on, it says which day it was.
    const other = drawn(<Time iso={AT} precision="clock" against="2026-11-13T14:02:11.000Z" />);
    expect(other).toMatch(/>Nov (9|10|11), \d{1,2}:\d{2}\s[AP]M<\/time>$/);
    // Against nothing it is read against now, which this moment's day is not.
    expect(drawn(<Time iso="2001-02-03T12:00:00.000Z" precision="clock" />)).toMatch(
      />Feb \d, \d{1,2}:\d{2}\s[AP]M</,
    );
    // The whole moment stays in the title, for whoever rests the pointer on it.
    expect(same).toContain('title="');
  });

  it("says a moment that is none as it came", () => {
    expect(drawn(<Time iso="soon" precision="clock" />)).toBe('<time class="sc-time">soon</time>');
  });
});

describe("a badge's kind", () => {
  it("is in its class, so that the stylesheet shapes a state, a priority and a due day apart", () => {
    const html = drawn(
      <>
        <StateBadge state="in_progress" />
        <PriorityBadge priority="high" />
        <DueBadge dueOn={TODAY} state="ready" today={TODAY} />
      </>,
    );
    expect(html).toContain('class="sc-badge sc-badge-accent sc-badge-kind-state"');
    expect(html).toContain('class="sc-badge sc-badge-point sc-badge-kind-priority"');
    expect(html).toContain('class="sc-badge sc-badge-point sc-badge-kind-due sc-badge-due-today"');
    const tomorrow = drawn(<DueBadge dueOn="2026-10-12" state="ready" today={TODAY} />);
    expect(tomorrow).toContain('class="sc-badge sc-badge-point sc-badge-kind-due"');
  });
});

describe("a person's name", () => {
  it("is shown where the host gave one, with the login on hover, and the login where there is none", () => {
    const chip = drawn(<PersonChip person={ALICE} />);
    expect(chip).toContain('title="alice"');
    expect(chip).toContain(">Alice Example</span>");
    expect(chip).not.toContain(">alice</span>");
    expect(drawn(<PersonChip person={{ ...ALICE, name: null }} />)).toContain(">alice</span>");
    expect(personName({ login: "carol", name: "  " })).toBe("carol");
    expect(drawn(<Avatar person={{ ...ALICE, avatar: null }} />)).toContain(">A<");
  });

  it("is the reader's words for a member who was erased, and never the console's token (ADR-0352)", () => {
    const gone = {
      ...ALICE,
      login: "removed member",
      name: null,
      avatar: null,
      status: "deactivated" as const,
      erased: true,
    };
    const chip = drawn(<PersonChip person={gone} />);
    expect(chip).toContain(">Removed member</span>");
    // On hover too: the token is what a client that knows nothing of it shows, and no more.
    expect(chip).toContain('title="Removed member"');
    expect(chip).not.toContain("removed member");
    expect(chip).toContain(">R<");
    const korean = drawnIn(KOREAN, <PersonChip person={gone} />);
    expect(korean).toContain(">삭제된 구성원</span>");
    expect(korean).toContain('title="삭제된 구성원"');
    expect(drawn(<PersonOption person={gone} />)).not.toContain("removed member");
    expect(drawn(<Workers workers={[gone, BOB]} />)).toContain('title="Removed member, bob"');
    // Without words, the token: what the command prints, and a client of before.
    expect(personName(gone)).toBe("removed member");
    expect(shownName(gone, "Removed member")).toBe("Removed member");
    // Whoever is still here is called as before.
    expect(shownName(ALICE, "Removed member")).toBe("Alice Example");
  });

  it("carries a mark after it where the member is an agent account, and none for a person", () => {
    const account = agentAccount({ managerId: null });
    const chip = drawn(<PersonChip person={account} />);
    // After the name, with what the letters stand for on hover.
    expect(chip).toMatch(
      />Mira<\/span><span class="sc-kind-mark" title="Agent account">AI<\/span><\/span>$/,
    );
    expect(drawn(<PersonChip person={ALICE} />)).not.toContain("sc-kind-mark");
    expect(drawn(<PersonChip person={{ ...ALICE, kind: "person" }} />)).not.toContain(
      "sc-kind-mark",
    );
    // Among others to choose from, beside the name and not under it.
    const option = drawn(<PersonOption person={account} />);
    expect(option).toMatch(
      /<span class="sc-person-option-name"><span class="sc-person-login">Mira<\/span><span class="sc-kind-mark"/,
    );
    expect(drawn(<PersonOption person={ALICE} />)).not.toContain("sc-kind-mark");
    expect(drawn(<KindMark person={account} />)).toContain(">AI<");
    expect(drawn(<KindMark person={{}} />)).toBe("");
    // Pictures alone: the names on hover say which of them is one.
    expect(drawn(<Workers workers={[ALICE, account]} />)).toContain(
      'title="Alice Example, Mira (AI)"',
    );
  });
});

describe("a chip", () => {
  it("names a thing among others, with the way to take it out only where it can be", () => {
    const read = drawn(<Chip>Platform</Chip>);
    expect(read).toBe('<span class="sc-chip"><span class="sc-chip-label">Platform</span></span>');
    const kept = drawn(
      <Chip onRemove={nothing} removeLabel="Take bob out of Platform" className="sc-team">
        <PersonChip person={BOB} />
      </Chip>,
    );
    expect(kept).toContain('class="sc-chip sc-team"');
    expect(kept).toContain(
      '<button type="button" class="sc-chip-remove" aria-label="Take bob out of Platform" title="Take bob out of Platform">',
    );
    expect(kept).toContain('<span aria-hidden="true">×</span>');
    // Left unnamed, the way out says what it does.
    expect(drawn(<Chip onRemove={nothing}>x</Chip>)).toContain('aria-label="Remove"');
  });
});
