import { describe, expect, it } from "vitest";
import type { RestPlugin, RestProject } from "../api.js";
import { today } from "../dates.js";
import { drawn, nothing } from "../testing/drawing.js";
import { aProject, idOf } from "../testing/fixtures.js";
import { HomeGrid, type HomeGridProps, type ProjectGlance } from "./home.js";
import { ProjectMark } from "./projects.js";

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

  /** The front page with the projects given, kept as an icon and a card by the layout given. */
  const home = (projects: readonly RestProject[], props?: Partial<HomeGridProps>) =>
    drawn(
      <HomeGrid
        projects={projects}
        plugins={[]}
        home={null}
        editing={false}
        onSave={() => Promise.resolve()}
        onDone={nothing}
        projectHref={(item) => `/projects/${item.key}`}
        onOpen={nothing}
        nameOf={(name) => name.en ?? ""}
        renderWidget={() => null}
        {...props}
      />,
    );

  describe("a project's tile", () => {
    const ops = project({
      id: idOf(51),
      key: "ops",
      name: "Ops",
      role: "member",
      visibility: "workspace",
      description: "",
      openDecisions: 0,
      openRuns: 0,
    });

    it("stands each project as an icon that opens it, what waits on its corner, as text", () => {
      const html = home([project(), ops]);
      expect(html).toContain('href="/projects/web"');
      // The page nobody arranged is drawn on the grid, and its grid is not hidden as an empty
      // page's is: only a page with nothing on it shows what stands for none.
      expect(html).toMatch(/<ul class="sc-home-grid"[^>]*data-columns="\d+"(?![^>]*hidden)[^>]*>/);
      const bare = home([], { empty: <p>Nothing here</p> });
      expect(bare).toContain("Nothing here");
      expect(bare).toMatch(/<ul class="sc-home-grid"[^>]*hidden/);
      expect(html).not.toContain("Nothing here");
      expect(html).toContain("The web &lt;app&gt;");
      expect(html).not.toContain("<app>");
      expect(html).toContain("2 decisions waiting");
      expect(html.match(/sc-tile-count/g)).toHaveLength(1);
      expect(html).not.toContain("at work");
      // Each with its mark: the first letter of its name on a colour from its key, unless it names its own.
      expect(html).toContain('class="sc-mark sc-mark-lg sc-category-');
      expect(html).toContain(">T</span>");
      expect(html).not.toContain("What we ship.");
    });

    it("says on a card what it is, one's role in it and who may see it", () => {
      const card = home([project(), ops], {
        home: {
          hidden: [],
          layouts: {
            8: [
              { tile: `project:${project().id}`, x: 0, y: 0, size: "small" },
              { tile: `project:${ops.id}`, x: 2, y: 0, size: "small" },
            ],
          },
        },
      });
      expect(card).toContain("What we ship.");
      expect(card).toContain("Owner");
      expect(card).toContain("Member");
      expect(card).toContain("Private");
      // What is not private says so, in so many words: a project is never open by accident.
      expect(card).toContain("Open to everyone");
    });

    it("draws its mark in the colour and with the letters of its own, else from its key", () => {
      const marked = drawn(
        <ProjectMark project={project({ color: "teal", symbol: "W2" })} size="lg" />,
      );
      expect(marked).toContain("sc-mark-lg sc-category-teal");
      expect(marked).toContain(">W2</span>");
      const chosen = drawn(<ProjectMark project={project()} />);
      expect(chosen).toMatch(/sc-category-(?!gray)[a-z]+/);
    });
  });

  it("offers, while the page is arranged, to put it back as nobody arranged it, where there is something to put back (ADR-0109)", () => {
    const reset = (html: string) => /<button[^>]*>Reset to default<\/button>/.exec(html)?.[0];
    // Not arranging, there is no such button.
    expect(reset(home([project()]))).toBeUndefined();
    // Arranging a page that stands as nobody arranged it, there is nothing to put back.
    expect(reset(home([project()], { editing: true }))).toContain('disabled=""');
    const kept = {
      hidden: [],
      layouts: { 8: [{ tile: `project:${project().id}`, x: 3, y: 1, size: "icon" as const }] },
    };
    const button = reset(home([project()], { editing: true, home: kept }));
    expect(button).toBeDefined();
    expect(button).not.toContain("disabled");
    // A tile taken off is something to put back too.
    const off = reset(
      home([project()], { editing: true, home: { hidden: ["widget:a:b"], layouts: {} } }),
    );
    expect(off).not.toContain("disabled");
  });

  it("draws the page nobody arranged on the very cells arranging shows, each widget at the size it starts at (ADR-0147)", () => {
    const people = {
      key: "people",
      state: "enabled",
      widgets: [
        {
          key: "notices",
          name: { en: "Notices" },
          place: "home:top",
          sizes: ["medium", "large", "full"],
          defaultSize: "large",
        },
        {
          key: "leave",
          name: { en: "My leave" },
          place: "home:top",
          sizes: ["small", "medium", "large"],
          defaultSize: "medium",
        },
        {
          key: "away",
          name: { en: "Away today" },
          place: "home:top",
          sizes: ["small", "medium", "large"],
          defaultSize: "medium",
        },
      ],
    } as unknown as RestPlugin;
    const three = [1, 2, 3].map((at) =>
      project({ id: `0199c4d8-0000-7000-8000-00000000006${at}`, key: `p${at}`, name: `P${at}` }),
    );
    const page = (editing: boolean) =>
      home(three, {
        plugins: [people],
        editing,
        renderWidget: (tile, size) => <i>{`${tile.widget.key} at ${size}`}</i>,
      });
    const cells = (html: string) =>
      Object.fromEntries(
        [...html.matchAll(/data-tile="([^"]+)" style="([^"]*)"/g)].map(([, tile, style]) => [
          tile,
          style,
        ]),
      );
    const shown = cells(page(false));
    expect(Object.keys(shown)).toHaveLength(6);
    // What a person looks at is what they start to arrange, tile for tile, so that the page Done
    // keeps after Reset to default is the one they saw.
    expect(cells(page(true))).toEqual(shown);
    // Each widget on the cells of the size its plugin starts it at, and told that size: no lead
    // drawn half the page, no widget grown to close a row.
    // The projects first, in a row of their own, and the widgets under it (ADR-0348).
    expect(shown["project:0199c4d8-0000-7000-8000-000000000061"]).toBe(
      "--sc-tile-x:0;--sc-tile-y:0;--sc-tile-w:1;--sc-tile-h:1",
    );
    expect(shown["widget:people:notices"]).toBe(
      "--sc-tile-x:0;--sc-tile-y:1;--sc-tile-w:4;--sc-tile-h:4",
    );
    expect(shown["widget:people:away"]).toBe(
      "--sc-tile-x:4;--sc-tile-y:3;--sc-tile-w:4;--sc-tile-h:2",
    );
    expect(page(false)).toContain("notices at large");
    expect(page(false)).toContain("away at medium");
  });

  describe("a project at a glance (ADR-0105, ADR-0107)", () => {
    const web = project({ openDecisions: 1 });
    const tile = `project:${web.id}`;
    // The day the page itself calls today: the machine's, whatever its time zone.
    const now = today();
    const row = (
      id: string,
      title: string,
      state: "in_progress" | "in_review",
      dueOn: string | null,
    ) => ({
      id,
      number: 7,
      title,
      state,
      dueOn,
      workers: [],
    });
    const glance: ProjectGlance = {
      taskCounts: { idea: 0, ready: 1, in_progress: 5, in_review: 1, done: 2, dropped: 0 },
      // The decisions of the answer, which is newer than the project's own figure.
      openDecisions: 2,
      // As the console orders them: the sooner due first, the one due on no day after.
      inProgress: {
        items: [
          row(idOf("a2"), "Work due <today>", "in_progress", now),
          row(idOf("a1"), "Undated work", "in_progress", null),
        ],
        total: 5,
      },
      inReview: { items: [row(idOf("a3"), "Read the copy", "in_review", null)], total: 1 },
      goals: {
        items: [
          {
            id: idOf("b1"),
            title: "Launch",
            state: "active",
            dueOn: null,
            taskCounts: { idea: 0, ready: 1, in_progress: 1, in_review: 1, done: 2, dropped: 0 },
          },
        ],
        // More goals ahead than the answer carries rows of.
        total: 4,
      },
    };
    const at = (size: "medium" | "large" | "wide", read: ProjectGlance = glance) =>
      home([web], {
        home: { hidden: [], layouts: { 8: [{ tile, x: 0, y: 0, size }] } },
        glances: { [web.id]: read },
      });
    const large = at("large");

    it("shows a project at a glance from one answer: its figures, its tasks in progress, its goals and what waits for review (ADR-0105, ADR-0107)", () => {
      expect(large).toContain("sc-tile-glance");
      // The three figures are the answer's own, the decisions among them.
      expect(large).toContain("<dt>In progress</dt><dd>5</dd>");
      expect(large).toContain("<dt>In review</dt><dd>1</dd>");
      expect(large).toContain("<dt>Decisions</dt><dd>2</dd>");
      expect(large).toContain("Tasks in progress");
      // In the order they came, the day of the one due today said and the other with none.
      expect(large.indexOf("Work due &lt;today&gt;")).toBeLessThan(large.indexOf("Undated work"));
      expect(large).not.toContain("<today>");
      expect(large).toContain("Due today");
      // Three in progress are not among the rows: the line says so, from the answer's total.
      expect(large).toContain("3 more");
      expect(large).toContain("Launch");
      expect(large).toContain(">2/5<");
      // And three goals are ahead beyond the one read, not none: the line takes the room what
      // waits for review would have had.
      expect(large.match(/3 more/g)).toHaveLength(2);
      expect(large).not.toContain("Waiting for review");
    });

    it("gives what waits for review its rows where the goals leave the room", () => {
      const reviewed = at("large", { ...glance, goals: { ...glance.goals, total: 1 } });
      expect(reviewed.match(/3 more/g)).toHaveLength(1);
      expect(reviewed).toContain("Waiting for review");
      expect(reviewed).toContain("Read the copy");
    });

    it("is one link, named by the project and its figures, with nothing in it a heading", () => {
      expect(large).toContain(
        'aria-label="The web &lt;app&gt; (web). In progress 5, in review 1, decisions waiting 2."',
      );
      expect(large).not.toContain("<h3");
      expect(large).not.toContain('role="progressbar"');
      expect(large).toContain('<div class="sc-progress-bar" aria-hidden="true">');
    });

    it("has its head in a column of its own on a wide tile", () => {
      const wide = at("wide");
      expect(wide).toContain("sc-tile-glance-wide");
      expect(wide).toContain("sc-glance-about");
    });

    it("shows the head alone before its board is read, a dash where a figure is not known", () => {
      const unread = home([web], {
        home: { hidden: [], layouts: { 8: [{ tile, x: 0, y: 0, size: "medium" }] } },
      });
      expect(unread).toContain("sc-tile-glance");
      expect(unread).not.toContain("Tasks in progress");
      expect(unread).toContain("<dt>In progress</dt><dd>\u2013</dd>");
      expect(unread).toContain("<dt>Decisions</dt><dd>1</dd>");
      expect(unread).toContain('aria-label="The web &lt;app&gt; (web). Decisions waiting 1."');
    });

    it("is no link while the page is arranged, and has no name of its own", () => {
      const arranged = home([web], {
        editing: true,
        home: { hidden: [], layouts: { 8: [{ tile, x: 0, y: 0, size: "large" }] } },
        glances: { [web.id]: glance },
      });
      expect(arranged).not.toContain("In progress 5, in review 1");
    });
  });

  describe("a page being arranged", () => {
    const html = home([project()], { editing: true });

    it("opens nothing while the page is arranged, and gives each tile the way off it and its sizes", () => {
      expect(html).not.toContain("<a ");
      expect(html).not.toContain("href=");
      expect(html).toContain("sc-home-editing");
      expect(html).toContain(">Done</button>");
      expect(html).toContain(">Cancel</button>");
      expect(html).toContain('aria-label="Remove from this page: The web &lt;app&gt;"');
      // A tile a cell wide has one button for its sizes, which says the size it has and opens the
      // list of them over the tiles: a row of them, folded into the cell, would cover the icon.
      // It shows the pack's "more", not a size lit, which read as a choice already made.
      const one = html.match(
        /<button type="button" class="sc-tile-size" aria-label="Size: Icon"[^>]* aria-expanded="false" aria-controls="([^"]+)" popovertarget="\1">(.*?)<\/button>/i,
      );
      expect(one).not.toBeNull();
      expect(one?.[2]).toMatch(/^<svg class="sc-icon sc-icon-md"[^>]* aria-hidden="true">/);
      expect(one?.[2]).not.toContain("sc-tile-size-glyph");
      expect(html).not.toContain("sc-tile-size-on");
      expect(html).not.toContain("sc-tile-sizes");
      expect(html.match(/class="sc-tile-size[ "]/g)).toHaveLength(1);
      expect(html).toMatch(/<div id="[^"]+" popover="auto" class="sc-menu-panel sc-menu-popover/);
      expect(html).toMatch(
        /<button[^>]* class="sc-menu-link sc-home-size-option sc-menu-chosen" aria-pressed="true">.*?Icon<\/button>/,
      );
      expect(html).toMatch(
        /<button[^>]* class="sc-menu-link sc-home-size-option" aria-pressed="false">.*?Small<\/button>/,
      );
    });

    it("gives a tile wider than a cell the row of its sizes, each a button of its own", () => {
      const card = home([project()], {
        editing: true,
        home: {
          hidden: [],
          layouts: { 8: [{ tile: `project:${project().id}`, x: 0, y: 0, size: "small" }] },
        },
      });
      expect(card).toContain('aria-pressed="true" aria-label="Small"');
      expect(card).toContain('aria-pressed="false" aria-label="Icon"');
      expect(card).not.toContain("popover=");
    });

    it("offers what the person took off, to be added back", () => {
      const taken = home([project()], {
        editing: true,
        home: { hidden: [`project:${project().id}`], layouts: {} },
      });
      expect(taken).toContain("+ The web &lt;app&gt;");
      expect(taken).not.toContain('class="sc-tile"');
    });
  });

  it("draws only the frames of the widgets of a plugin that is on", () => {
    const hello = {
      key: "hello",
      state: "enabled",
      widgets: [
        {
          key: "latest",
          name: { en: "Latest" },
          place: "home:top",
          sizes: ["small", "medium"],
          defaultSize: "small",
        },
      ],
    } as unknown as RestPlugin;
    const homeWith = (plugin: RestPlugin) =>
      home([], {
        plugins: [plugin],
        renderWidget: (tile, size) => <i>{`frame of ${tile.widget.key} at ${size}`}</i>,
      });
    // Alone on a page nobody arranged, it stands at the size it starts at, and is told it: no
    // larger one is chosen to fill the row (ADR-0147).
    expect(homeWith(hello)).toContain("frame of latest at small");
    expect(homeWith(hello)).toContain(">Latest</h2>");
    expect(homeWith({ ...hello, state: "disabled" })).not.toContain("frame of");
  });
});
