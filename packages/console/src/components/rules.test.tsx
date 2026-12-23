import { describe, expect, it } from "vitest";
import { drawn, nothing } from "../testing/drawing.js";
import { BOB, idOf } from "../testing/fixtures.js";
import { RulesForm, RulesView } from "./rules.js";

describe("the rules", () => {
  const page = {
    id: idOf(80),
    path: "rules",
    title: "Rules",
    version: 2,
    updatedBy: BOB,
    plugin: null,
    agent: "Claude Code",
    archivedAt: null,
    createdAt: "2026-10-12T10:00:00.000Z",
    updatedAt: "2026-10-12T11:00:00.000Z",
  };

  describe("as they are read", () => {
    const own = "# Rules for agents <b>here</b>\n\nRead first.";

    it("show the console's rules as they hold, what the organization adds below them, and a project that adds none (ADR-0120)", () => {
      // Nothing added: the console's rules, read and not edited, and the way to add to them.
      const alone = drawn(
        <RulesView
          rules={{ source: "reference", body: own, page: null, own, added: null }}
          scope="workspace"
          editHref="/settings?rules"
          onArchive={nothing}
        />,
      );
      expect(alone).toContain("The console&#x27;s rules always hold");
      expect(alone).toContain("Rules for agents &lt;b&gt;here&lt;/b&gt;");
      expect(alone).not.toContain("<b>here</b>");
      expect(alone).toContain("What this organization adds");
      expect(alone).toContain("This organization adds nothing to them yet.");
      expect(alone).toContain("Add to the rules");
      // Nothing to put away while nothing is added, and nothing puts the console's rules back.
      expect(alone).not.toContain(">Remove<");
      expect(alone).not.toContain("Reset to the console");
    });

    it("show what is added apart, with its facts and the ways to change it, and each part once", () => {
      const added = drawn(
        <RulesView
          rules={{
            source: "written",
            body: `${own}\n\n# What this organization adds\n\nAsk first.`,
            page,
            own,
            added: { body: "Ask first.", page },
          }}
          scope="workspace"
          editHref="/settings?rules"
          onArchive={nothing}
        />,
      );
      expect(added).toContain("Read first.");
      expect(added).toContain("v2");
      expect(added).toContain("bob");
      expect(added).toContain("as Claude Code");
      expect(added).toContain(">Edit<");
      expect(added).toContain(">Remove<");
      expect(added).toContain('class="sc-rules-actions"');
      // Each part once: the whole is not shown beside its parts.
      expect(added.split("Ask first.")).toHaveLength(2);
      expect(added.split("Read first.")).toHaveLength(2);
    });

    it("are folded under where they come from on a project's page, in the language the pages speak", () => {
      // Folded under where it comes from, on a project's page: the whole, and {language} filled
      // with the language the pages speak.
      const folded = drawn(
        <RulesView
          rules={{
            source: "written",
            body: "Write in {language}.\n\n# What this organization adds\n\nAsk first.",
            page,
            own: "Write in {language}.",
            added: { body: "Ask first.", page },
          }}
          scope="workspace"
          folded
        />,
      );
      expect(folded).toContain('<details class="sc-rules-fold"><summary>Read the rules</summary>');
      expect(folded).toContain("Write in English.");
      expect(folded).toContain("Ask first.");
      expect(folded).not.toContain("{language}");
    });

    it("are a project's own to remove, and to write where it has none", () => {
      const project = drawn(
        <RulesView
          rules={{ source: "written", body: "Ask first.", page }}
          scope="project"
          onArchive={nothing}
        />,
      );
      expect(project).toContain(">Remove<");
      const none = drawn(
        <RulesView
          rules={{ source: "none", body: null, page: null }}
          scope="project"
          editHref="/projects/web/settings?rules"
        />,
      );
      expect(none).toContain("This project adds no rules of its own");
      expect(none).toContain("Write this project&#x27;s rules");
      const readOnly = drawn(
        <RulesView rules={{ source: "none", body: null, page: null }} scope="project" />,
      );
      expect(readOnly).not.toContain("sc-button");
    });
  });

  it("write what the organization adds on a form that is empty until something is added, and save nothing that would change nothing", () => {
    // The console's rules are read above the form, never in it.
    const empty = drawn(
      <RulesForm
        rules={{ source: "reference", body: "# Theirs", page: null, own: "# Theirs", added: null }}
        scope="workspace"
        template=""
        onSubmit={nothing}
      />,
    );
    expect(empty).toContain("<summary>Read the console&#x27;s rules</summary>");
    expect(empty).toMatch(/<textarea[^>]*><\/textarea>/);
    expect(empty).toContain("What this organization adds");
    expect(empty).toContain("disabled");
    // Something added: the form starts from it, and from nothing of the console's.
    const adding = drawn(
      <RulesForm
        rules={{
          source: "written",
          body: "# Theirs\n\n# What this organization adds\n\nAsk first.",
          page,
          own: "# Theirs",
          added: { body: "Ask first.", page },
        }}
        scope="workspace"
        template=""
        onSubmit={nothing}
      />,
    );
    expect(adding).toMatch(/<textarea[^>]*>Ask first\.<\/textarea>/);
    expect(adding).not.toContain("Reset to the console");
    // A project that adds none starts from the five things it may say.
    const fresh = drawn(
      <RulesForm
        rules={{ source: "none", body: null, page: null }}
        scope="project"
        template="# Rules of this project"
        onSubmit={nothing}
      />,
    );
    expect(fresh).toContain("# Rules of this project");
    expect(fresh).not.toContain("disabled");
    expect(fresh).toContain("Save the rules");
    expect(fresh).not.toContain("Read the console");
  });
});
