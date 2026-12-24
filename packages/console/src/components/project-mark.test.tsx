import { describe, expect, it } from "vitest";
import { drawn, nothing } from "../testing/drawing.js";
import { aProject } from "../testing/fixtures.js";
import { ProjectForm, ProjectMark } from "./projects.js";

// A project's mark with an icon of the pack in its symbol's place (ADR-0142), and the form that
// chooses it.

const project = aProject({ key: "ledger", name: "Ledger", color: "teal" });

describe("a project's mark with an icon of the pack", () => {
  it("shows the icon in the symbol's place, on the project's colour", () => {
    const html = drawn(<ProjectMark project={{ ...project, symbol: "L", glyph: "finance" }} />);
    expect(html).toContain("sc-category-teal");
    expect(html).toContain('class="sc-icon sc-icon-md"');
    expect(html).not.toContain(">L<");
  });

  it("keeps the symbol where the project names no icon, or one this pack does not hold", () => {
    expect(drawn(<ProjectMark project={project} />)).toContain(">L<");
    expect(drawn(<ProjectMark project={{ ...project, glyph: null }} />)).toContain(">L<");
    const newer = drawn(<ProjectMark project={{ ...project, glyph: "a-glyph-of-a-newer-pack" }} />);
    expect(newer).toContain(">L<");
    expect(newer).not.toContain("sc-icon");
  });

  it("shows the project's own image over the icon", () => {
    const html = drawn(
      <ProjectMark project={{ ...project, glyph: "finance", icon: { sha256: "a".repeat(64) } }} />,
    );
    expect(html).toContain("sc-mark-pictured");
    expect(html).toContain("<img");
  });
});

describe("the project form's icon", () => {
  it("offers the icon beside the mark's letters, with the project's own chosen", () => {
    const html = drawn(<ProjectForm project={{ ...project, glyph: "flag" }} onSubmit={nothing} />);
    expect(html).toContain('aria-label="Icon: flag"');
    // The mark as it will be shows the icon already.
    expect(html).toMatch(/class="sc-mark sc-mark-lg[^"]*"[^>]*><svg class="sc-icon/);
  });

  it("offers none for a new project", () => {
    const html = drawn(<ProjectForm onSubmit={nothing} />);
    expect(html).toContain('aria-label="Icon: No icon"');
  });
});
