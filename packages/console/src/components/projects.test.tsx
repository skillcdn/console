import { describe, expect, it } from "vitest";
import type { RestMember, RestProject } from "../api.js";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, aProject, BOB, idOf } from "../testing/fixtures.js";
import { PackConnect } from "./pack-connect.js";
import {
  keyOf,
  MemberList,
  PackTokenForm,
  ProjectForm,
  ProjectMark,
  type ProjectSettings,
  projectPatch,
} from "./projects.js";

describe("projects", () => {
  const project = (overrides: Partial<RestProject> = {}) =>
    aProject({
      name: "The web <app>",
      description: "What we ship.",
      skillsAddress: "/gh/acme/skills",
      openDecisions: 2,
      openRuns: 1,
      ...overrides,
    });

  it("asks for a key and a name when making one, and keeps the key when changing one", () => {
    const making = drawn(<ProjectForm onSubmit={nothing} />);
    expect(making).toContain("Make the project");
    expect(making).toContain("Key");
    expect(making).not.toMatch(/<input[^>]*maxLength="40"[^>]*disabled/);
    const changing = drawn(<ProjectForm project={project()} onSubmit={nothing} />);
    expect(changing).toContain(">Save<");
    expect(changing).toContain('value="web"');
    expect(changing).toMatch(/<input[^>]*maxLength="40"[^>]*disabled/);
    expect(changing).toContain("/gh/acme/skills");
    // What a key may be is said under it while it may be typed, and not once it is kept.
    expect(making).toContain(`class="sc-field-hint">${en.projects.form.keyHint}</span>`);
    expect(changing).not.toContain(en.projects.form.keyHint);
    // What the project is first, then who is in it with its skills, then its mark, each titled.
    expect(making).toMatch(
      /Description[\s\S]*<h2 class="sc-section-title">Members and skills<\/h2>[\s\S]*Skills address[\s\S]*<h2 class="sc-section-title">Appearance<\/h2>[\s\S]*sc-mark-row/,
    );
    expect(keyOf("The Web App, v2!")).toBe("the-web-app-v2");
    expect(keyOf("---")).toBe("");
    // Cut to what a key holds, it is a key still: none ends in the hyphen the cut left.
    expect(keyOf("The Web App", 4)).toBe("the");
    expect(keyOf("The Web App", 5)).toBe("the-w");
  });

  it("sends of a project's settings what was changed on the form, and nothing back that somebody else changed", () => {
    const opened = project({ color: "gray", symbol: "W", glyph: "flag" });
    const held: ProjectSettings = {
      name: opened.name,
      description: opened.description,
      visibility: opened.visibility,
      skillsAddress: opened.skillsAddress,
      color: "gray",
      symbol: "W",
      glyph: "flag",
    };
    expect(projectPatch(opened, held, opened)).toEqual({});
    const theirs = project({ ...opened, name: "Theirs", color: "teal", glyph: null });
    expect(projectPatch(opened, held, theirs)).toEqual({});
    expect(projectPatch(opened, { ...held, description: "Ours." }, theirs)).toEqual({
      description: "Ours.",
    });
    // Taken away, a value is sent as none; what somebody else did already is not sent again.
    const less = { ...held, skillsAddress: null, symbol: null, glyph: null };
    expect(projectPatch(opened, less, opened)).toEqual({
      skillsAddress: null,
      symbol: null,
      glyph: null,
    });
    expect(projectPatch(opened, less, theirs)).toEqual({ skillsAddress: null, symbol: null });
    // An icon this page's pack lacks, one of a newer console's, shows as none and is not cleared
    // by a save of something else; another chosen in its place is sent.
    const newer = project({ ...opened, glyph: "a-glyph-of-a-newer-pack" });
    const none = { ...held, glyph: null };
    expect(projectPatch(newer, { ...none, name: "Ours" }, newer)).toEqual({ name: "Ours" });
    expect(projectPatch(newer, { ...none, glyph: "calendar" }, newer)).toEqual({
      glyph: "calendar",
    });
  });

  it("lists those in a project, and lets an owner add, change and remove them", () => {
    const members: RestMember[] = [
      { person: ALICE, role: "owner", addedAt: "2026-10-09T10:00:00.000Z", listed: true },
    ];
    const read = drawn(<MemberList members={members} people={[ALICE, BOB]} me={ALICE} />);
    expect(read).toContain("Owner");
    expect(read).toContain("(you)");
    expect(read).not.toContain("<select");
    expect(read).not.toContain("Remove");
    const change = drawn(
      <MemberList
        members={members}
        people={[ALICE, BOB]}
        onAdd={nothing}
        onChangeRole={nothing}
        onRemove={nothing}
        workHref={(member) => `/people/${member.person.id}/work`}
      />,
    );
    expect(change).toContain('aria-label="Add a member"');
    expect(change).toContain(`href="/people/${ALICE.id}/work"`);
    expect(read).not.toContain("/work");
    // Whom to add is searched for among those not listed yet (ADR-0037).
    expect(change).toContain('placeholder="Choose someone"');
    expect(change).toContain('aria-label="Person"');
    expect(change).toContain("Remove");
    const full = drawn(
      <MemberList members={members} people={[ALICE]} onAdd={nothing} empty={<p>none</p>} />,
    );
    expect(full).not.toContain('aria-label="Add a member"');
    expect(drawn(<MemberList members={[]} people={[]} empty={<p>none</p>} />)).toContain(
      "<p>none</p>",
    );
  });
});

describe("a run and the feed, a page at a time", () => {
  it("lets a project choose its mark, and shows it as it will be", () => {
    const html = drawn(<ProjectForm onSubmit={nothing} />);
    expect(html).toContain("Mark");
    expect(html).toContain("Chosen from the key");
    expect(html).toContain("sc-mark sc-mark-lg");
    expect(html).toContain('type="file"');
    expect(html).toContain('accept="image/png,image/jpeg,image/gif,image/webp"');
    expect(html).not.toContain("Remove the image");
    // A project with an image shows it in the mark, and offers to take it away.
    const sha256 = "b".repeat(64);
    const marked = aProject({ id: idOf(1), icon: { sha256, contentType: "image/png" } });
    const pictured = drawn(<ProjectForm project={marked} onSubmit={nothing} />);
    expect(pictured).toContain("Remove the image");
    expect(pictured).toContain(
      `<img class="sc-mark-image" src="/api/v1/projects/web/icon?v=${sha256.slice(0, 16)}" alt=""/>`,
    );
    expect(pictured).toContain("sc-mark-pictured");
    // The symbol stays under the image, so that the mark is never empty while the image loads.
    expect(pictured).toMatch(/aria-hidden="true">[^<]+<img class="sc-mark-image"/);
    expect(drawn(<ProjectMark project={{ ...marked, icon: null }} />)).not.toContain("<img");
  });
});

describe("the pack token of a project", () => {
  it("is given on a form that shows nothing of it, with the way to take it away once set", () => {
    const empty = drawn(<PackTokenForm set={false} onSubmit={nothing} />);
    expect(empty).toContain('type="password"');
    expect(empty).toContain('autoComplete="off"');
    expect(empty).toContain("Set the token");
    expect(empty).not.toContain("Remove the token");
    const set = drawn(
      <PackTokenForm set setAt="2026-10-09T10:00:00.000Z" onSubmit={nothing} onRemove={nothing} />,
    );
    expect(set).toContain("Remove the token");
    expect(set).toContain("Replace the token");
    expect(set).toContain("A token has been set since");
    expect(set).not.toContain("Set the token");
    const korean = drawnIn(KOREAN, <PackTokenForm set={false} onSubmit={nothing} />);
    expect(korean).toContain("토큰 넣기");
  });

  it("offers to connect with a code first, and says what the person will do", () => {
    const html = drawn(
      <PackConnect
        onStart={() => Promise.reject(new Error("not asked"))}
        poll={() => Promise.resolve({ status: "none" } as const)}
        claim={() => Promise.reject(new Error("not claimed"))}
        onCancel={() => Promise.resolve()}
      />,
    );
    expect(html).toContain("Connect at SkillCDN");
    expect(html).toContain("The console asks SkillCDN for a code.");
    expect(html).not.toContain("Stop waiting");
  });
});
