import { describe, expect, it } from "vitest";
import type { RestPackNote } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { MAX_PACK_NOTE_OUTCOME_LENGTH } from "../limits.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, BOB, idOf } from "../testing/fixtures.js";
import { SkillKeeperLine, SkillList, SkillNoteList } from "./skills.js";
import { WorkspaceSkillsForm } from "./workspace.js";

describe("skills", () => {
  const review = {
    name: "review",
    description: "Reviews a <change>.",
    directory: "review",
    path: "review/SKILL.md",
    page: "https://skillcdn.test/gh/acme/skills?skill=review%2FSKILL.md",
    uri: "skill://gh/acme/skills/review/SKILL.md",
    translations: {},
  };
  const served = {
    address: "/gh/acme/skills",
    source: "https://skillcdn.test",
    page: "https://skillcdn.test/gh/acme/skills",
    status: "ready" as const,
    refusal: null,
    mount: null,
    items: [review],
  };

  it("list what SkillCDN serves at the address, as text, with where each is read and loaded", () => {
    const html = drawn(<SkillList skills={served} />);
    expect(html).toContain('href="https://skillcdn.test/gh/acme/skills"');
    expect(html).toContain('href="https://skillcdn.test/gh/acme/skills?skill=review%2FSKILL.md"');
    expect(html).toContain("Reviews a &lt;change&gt;.");
    expect(html).toContain("skill://gh/acme/skills/review/SKILL.md");
    expect(html).not.toContain("<change>");
  });

  it("say when there is no address, when the deployment is still indexing, and while loading", () => {
    expect(drawn(<SkillList skills={undefined} />)).toContain("Loading the skills");
    const none = drawn(
      <SkillList
        skills={{
          address: null,
          source: "https://skillcdn.ai",
          page: null,
          status: "none",
          refusal: null,
          items: [],
          mount: null,
        }}
      />,
    );
    expect(none).toContain("No skills address yet");
    const indexing = drawn(<SkillList skills={{ ...served, status: "indexing", items: [] }} />);
    expect(indexing).toContain("still indexing");
    expect(indexing).toContain("/gh/acme/skills");
  });

  it("say when the pack is read from a directory on the console's machine, and link nothing then (ADR-0031)", () => {
    const local = drawn(
      <SkillList
        skills={{
          ...served,
          address: "/local/acme/skills",
          source: null,
          page: null,
          items: [{ ...review, page: null, uri: "skill://local/acme/skills/review/SKILL.md" }],
        }}
      />,
    );
    expect(local).toContain("Read from a directory on the console");
    expect(local).toContain("/local/acme/skills");
    expect(local).toContain("skill://local/acme/skills/review/SKILL.md");
    expect(local).not.toContain("href=");
    const missing = drawn(
      <SkillList
        skills={{
          ...served,
          address: "/local/acme/skills",
          source: null,
          page: null,
          status: "not_found",
          items: [],
        }}
      />,
    );
    expect(missing).toContain("No pack is served from the console");
  });
});

describe("the notes on the skills (ADR-0178)", () => {
  const note = (overrides: Partial<RestPackNote> = {}): RestPackNote => ({
    id: idOf(90),
    pack: null,
    path: "skills/working-the-board",
    body: "The skill never says to report <b>first</b>.\nA run handed in with no report.",
    state: "open",
    by: BOB,
    agent: "Claude Code on a laptop",
    project: "web",
    at: "2026-11-30T09:00:00.000Z",
    outcome: null,
    closedBy: null,
    closedAgent: null,
    closedAt: null,
    ...overrides,
  });
  const done = note({
    id: idOf(91),
    path: null,
    agent: null,
    project: null,
    pack: "/gh/acme/skills",
    state: "done",
    outcome: "Proposed as a skill of its own.",
    closedBy: ALICE,
    closedAgent: "Codex on a server",
    closedAt: "2026-12-01T09:00:00.000Z",
  });

  it("show what a note is on, who left it through which agent, and what it says as text", () => {
    const html = drawn(<SkillNoteList notes={[note(), done]} />);
    expect(html).toContain('<code class="sc-name">skills/working-the-board</code>');
    expect(html).toContain(">Open</span>");
    expect(html).toContain("bob");
    expect(html).toContain('title="Claude Code on a laptop">as Claude Code</span>');
    expect(html).toContain("from web");
    // What an agent wrote is text, with its line breaks, and never markup.
    expect(html).toContain("report &lt;b&gt;first&lt;/b&gt;.\nA run handed in");
    expect(html).not.toContain("<b>first</b>");
    // A note on no skill says so; a closed one says what became of it and who said so.
    expect(html).toContain("A job no skill fit");
    expect(html).toContain("<code>/gh/acme/skills</code>");
    expect(html).toContain(">Done</span>");
    expect(html).toContain("Proposed as a skill of its own.");
    expect(html).toContain("closed by Alice Example");
    expect(html).toContain('title="Codex on a server">as Codex</span>');
    // Read and no more: nothing closes a note where the page gives no way to.
    expect(html).not.toContain("<form");
    expect(html).not.toContain("<button");
  });

  it("offer the way to close an open note, with what became of it, and none on a closed one (ADR-0184)", () => {
    const html = drawn(<SkillNoteList notes={[note(), done]} keeps onClose={nothing} />);
    expect(html.split("<form").length - 1).toBe(1);
    expect(html).toContain('aria-label="Close the note"');
    expect(html).toContain("What became of it");
    expect(html).toContain(`maxLength="${MAX_PACK_NOTE_OUTCOME_LENGTH}"`);
    // Nothing was said yet of what became of it: neither end is offered.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="button"[^>]*>Done<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*type="button"[^>]*>Drop<\/button>/);
    // Neither is the form's own act: a press of Enter in the field closes nothing.
    expect(html).not.toContain('type="submit"');
    const korean = drawnIn(
      KOREAN,
      <SkillNoteList
        notes={[note(), note({ ...done, state: "dropped" })]}
        keeps
        onClose={nothing}
      />,
    );
    expect(korean).toContain("어떻게 되었는지");
    expect(korean).toContain(">완료</button>");
    // Dropped is one word in the pack, a task's and a note's alike.
    expect(korean).toContain(`>${KOREAN.messages.vocabulary.state.dropped}</button>`);
    expect(korean).toContain(">열림</span>");
    expect(korean).toContain(`>${KOREAN.messages.vocabulary.state.dropped}</span>`);
    expect(korean).toContain("맞는 스킬이 없던 작업");
    expect(korean).not.toContain("What became of it");
  });

  it("offer whoever does not keep the skills one way to end a note of theirs, which takes it back", () => {
    // The console closes an author's own note as dropped whatever end they name: Done is not
    // theirs to say, and is offered only to whoever keeps the skills.
    const own = drawn(<SkillNoteList notes={[note(), done]} keeps={false} onClose={nothing} />);
    expect(own.split("<form").length - 1).toBe(1);
    expect(own.split("<button").length - 1).toBe(1);
    expect(own).toMatch(/<button[^>]*disabled=""[^>]*type="button"[^>]*>Take back<\/button>/);
    expect(own).not.toContain(">Done</button>");
    expect(own).not.toContain(">Drop</button>");
    expect(own).not.toContain('type="submit"');
    // Whether the reader keeps them is the page's to say: left unsaid, they are taken not to.
    expect(drawn(<SkillNoteList notes={[note(), done]} onClose={nothing} />)).toBe(own);
    const kept = drawn(<SkillNoteList notes={[note(), done]} keeps onClose={nothing} />);
    expect(kept).toContain(">Done</button>");
    expect(kept).toContain(">Drop</button>");
    expect(kept).not.toContain("Take back");
    const korean = drawnIn(
      KOREAN,
      <SkillNoteList notes={[note()]} keeps={false} onClose={nothing} />,
    );
    expect(korean).toContain(">철회</button>");
    expect(korean).not.toContain(">완료</button>");
  });

  it("say who keeps the skills: the member, that one does, or that nobody does", () => {
    const named = drawn(<SkillKeeperLine kept={true} keeper={ALICE} />);
    expect(named).toContain("The skills are kept by");
    expect(named).toContain("Alice Example");
    // A keeper the reader may not see is said to be, and not named (ADR-0035).
    const unseen = drawn(<SkillKeeperLine kept={true} keeper={null} />);
    expect(unseen).toBe("A member keeps the skills.");
    const nobody = drawn(<SkillKeeperLine kept={false} keeper={null} />);
    expect(nobody).toBe("Nobody keeps the skills: the administrators read the notes.");
  });

  it("take who keeps the skills and the hour of the round from an administrator (ADR-0184)", () => {
    const html = drawn(
      <WorkspaceSkillsForm
        keeper={undefined}
        roundAt="03:00"
        people={[ALICE, BOB]}
        onSubmit={nothing}
        onCancel={nothing}
      />,
    );
    expect(html).toContain('aria-label="Who keeps the skills"');
    expect(html).toContain("sc-settings-row");
    // Nobody keeps them yet: the field to find a member, a person or an agent account.
    expect(html).toContain('role="combobox"');
    expect(html).toContain('placeholder="Nobody"');
    expect(html).toContain('type="time"');
    expect(html).toContain('value="03:00"');
    // Nothing changed yet: nothing to save.
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Save<\/button>/);
    expect(html).toContain("Cancel");
    const kept = drawn(
      <WorkspaceSkillsForm keeper={BOB} roundAt={null} people={[ALICE, BOB]} onSubmit={nothing} />,
    );
    // The keeper is shown as chosen, with the way to take them off; no round is an empty hour.
    expect(kept).toContain("sc-picker-chosen");
    expect(kept).toContain("bob");
    expect(kept).toMatch(/<input[^>]*type="time"[^>]*value=""/);
    expect(kept).not.toContain("Cancel");
    const korean = drawnIn(
      KOREAN,
      <WorkspaceSkillsForm
        keeper={undefined}
        roundAt="03:00"
        people={[ALICE, BOB]}
        onSubmit={nothing}
      />,
    );
    // Whoever keeps the skills is named apart from an administrator, who reads where nobody keeps.
    expect(korean).toContain("스킬 담당자");
    expect(korean).not.toContain("스킬 관리자");
    expect(korean).toContain("점검 시각");
    expect(korean).not.toContain("Kept by");
  });
});
