import { describe, expect, it } from "vitest";
import type { RestDocument } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, aDocument, BOB, idOf } from "../testing/fixtures.js";
import { DocumentForm, DocumentList, DocumentView, FolderView } from "./documents.js";

describe("documents", () => {
  const document = (overrides: Partial<RestDocument> = {}) =>
    aDocument({
      title: "Onboarding <new>",
      version: 3,
      updatedBy: BOB,
      agent: "Claude Code",
      updatedAt: "2026-10-10T11:00:00.000Z",
      body: "# Welcome\n\nRead [the plan](plan) first.",
      links: [
        { path: "plan", title: "The plan" },
        { path: "guides/setup", title: null },
      ],
      backlinks: [
        { kind: "document", id: idOf(61), path: "plan", number: null, title: "The plan" },
        { kind: "task", id: idOf(10), path: null, number: 7, title: "Ship" },
        { kind: "decision", id: idOf(20), path: null, number: null, title: "Which one?" },
      ],
      files: [
        {
          id: idOf(70),
          label: "the report",
          file: { name: "report.pdf", size: 2048, contentType: "application/pdf", sha256: "ab" },
          addedBy: ALICE,
          agent: null,
          createdAt: "2026-10-10T11:00:00.000Z",
        },
      ],
      ...overrides,
    });
  const docHref = (path: string) => `/projects/web/docs/${path}`;
  const folderHref = (folder: string) =>
    folder === "" ? "/projects/web/docs" : `/projects/web/docs/${folder}`;

  it("show a page with its links both ways, its files and its versions, as text and never as HTML", () => {
    const html = drawn(
      <DocumentView
        document={document()}
        versions={[
          {
            number: 3,
            title: "Onboarding <new>",
            author: BOB,
            agent: "Claude Code",
            createdAt: "2026-10-10T11:00:00.000Z",
          },
          {
            number: 2,
            title: "Onboarding",
            author: ALICE,
            agent: null,
            createdAt: "2026-10-10T10:30:00.000Z",
          },
        ]}
        docHref={docHref}
        folderHref={folderHref}
        fileHref={(file) => `/api/v1/projects/web/docs/guides%2Fonboarding/files/${file.id}`}
        taskHref={(backlink) => `/projects/web/tasks/${backlink.number}`}
        decisionHref={(id) => `/projects/web/decisions/${id}`}
        editHref="/projects/web/docs/guides/onboarding?edit"
        onArchive={nothing}
        versionHref={(number) =>
          number === undefined
            ? "/projects/web/docs/guides/onboarding"
            : `/projects/web/docs/guides/onboarding?version=${number}`
        }
      />,
    );
    expect(html).toContain("Onboarding &lt;new&gt;");
    expect(html).not.toContain("<new>");
    expect(html).toContain("<h1>Welcome</h1>");
    expect(html).toContain('href="/projects/web/docs/plan"');
    expect(html).toContain("no page there yet");
    expect(html).toContain("Referred to by");
    expect(html).toContain('href="/projects/web/tasks/7"');
    expect(html).toContain('href="/projects/web/decisions/0199c4d8-0000-7000-8000-000000000020"');
    expect(html).toContain('href="/projects/web/docs/guides/onboarding?edit"');
    expect(html).toContain('href="/projects/web/docs/guides/onboarding?version=2"');
    expect(html).toContain("Decision: Which one?");
    expect(html).toContain("the report");
    expect(html).toContain("2.0 KB");
    expect(html).toContain("as Claude Code");
    expect(html).toContain("v2");
    expect(html).toContain("Archive");
    expect(html).toContain(">Docs</a>");
    expect(html).toContain('<aside class="sc-task-aside" aria-label="About this page">');
    const archived = drawn(
      <DocumentView
        document={document({ archivedAt: "2026-10-10T12:00:00.000Z" })}
        docHref={docHref}
        folderHref={folderHref}
        fileHref={() => "#"}
        editHref="/projects/web/docs/guides/onboarding?edit"
        onRestore={nothing}
      />,
    );
    expect(archived).toContain("Archived");
    expect(archived).toContain("Restore");
    expect(archived).not.toContain(">Edit<");
  });

  it("say a read of the versions that failed in their place, and of an earlier version over the latest", () => {
    const view = (more: Partial<Parameters<typeof DocumentView>[0]>): string =>
      drawn(
        <DocumentView
          document={document()}
          docHref={docHref}
          folderHref={folderHref}
          fileHref={() => "#"}
          {...more}
        />,
      );
    const second = {
      number: 2,
      title: "Onboarding",
      author: ALICE,
      agent: null,
      createdAt: "2026-10-10T10:30:00.000Z",
    };
    // Until they are read the versions leave no section; a read that failed says so there.
    expect(view({})).not.toContain('aria-label="Versions"');
    const unread = view({ versionsUnread: true });
    expect(unread).toContain('<section class="sc-task-section" aria-label="Versions">');
    expect(unread).toContain(
      '<p class="sc-field-hint" role="alert">The versions could not be read.</p>',
    );
    expect(unread).not.toContain("sc-versions");
    // A later read that failed is said over the list read before, which stays.
    const stale = view({ versionsUnread: true, versions: [second] });
    expect(stale).toContain("The versions could not be read.");
    expect(stale).toContain('<ol class="sc-divided sc-versions">');
    expect(view({ versions: [second] })).not.toContain("could not be read");
    // An earlier version the address asks for and the page does not show: the page has none of
    // that number, or its read failed, which is another thing. The latest stands under either.
    const gone = view({ unread: { number: 9, gone: true } });
    expect(gone).toContain('class="sc-callout sc-callout-warning" role="status"');
    expect(gone).toContain("This page has no version 9. The latest is shown.");
    expect(gone).not.toContain("could not be read");
    const failed = view({ unread: { number: 2, gone: false } });
    expect(failed).toContain('class="sc-callout sc-callout-danger" role="alert"');
    expect(failed).toContain("Version 2 could not be read. The latest is shown.");
    expect(failed).not.toContain("has no version");
    expect(failed).toContain("<h1>Welcome</h1>");
    // Shown, an earlier version has nothing said over it.
    const shown = view({
      unread: { number: 2, gone: false },
      version: { ...second, body: "# Before" },
    });
    expect(shown).toContain("<h1>Before</h1>");
    expect(shown).not.toContain("sc-callout");
    const korean = drawnIn(
      KOREAN,
      <DocumentView
        document={document()}
        docHref={docHref}
        folderHref={folderHref}
        fileHref={() => "#"}
        versionsUnread
        unread={{ number: 9, gone: true }}
      />,
    );
    expect(korean).toContain("버전 목록을 불러오지 못했습니다.");
    expect(korean).toContain("이 페이지에는 v9 버전이 없습니다. 최신 버전을 표시합니다.");
  });

  it("show a picture attached to the page where the body names it, as the text has it", () => {
    const html = drawn(
      <DocumentView
        document={document({
          body: "# Welcome\n\n![the board](board.png) and ![elsewhere](other.png) and ![far](https://img.example/x.png)",
          files: [
            {
              id: idOf(71),
              label: null,
              file: { name: "board.png", size: 4096, contentType: "image/png", sha256: "cd" },
              addedBy: ALICE,
              agent: null,
              createdAt: "2026-10-10T11:00:00.000Z",
            },
          ],
        })}
        docHref={docHref}
        folderHref={folderHref}
        fileHref={(file) => `/api/v1/projects/web/docs/guides%2Fonboarding/files/${file.id}`}
      />,
    );
    expect(html).toContain(
      '<img src="/api/v1/projects/web/docs/guides%2Fonboarding/files/0199c4d8-0000-7000-8000-000000000071" alt="the board"',
    );
    expect(html).toContain('<span class="sc-prose-image-text" title="other.png">elsewhere</span>');
    expect(html).toContain('src="/api/v1/pictures?src=https%3A%2F%2Fimg.example%2Fx.png"');
    // In place and as the text has it: no thumbnail that opens large.
    expect(html).not.toContain("sc-picture-thumb");
  });

  it("list a folder's folders and pages, and ask for a path, a title and a body when writing", () => {
    const folder = drawn(
      <FolderView
        listing={{
          folder: "guides",
          folders: ["guides/setup"],
          items: [document({ archivedAt: "2026-10-10T12:00:00.000Z" })],
        }}
        docHref={docHref}
        folderHref={folderHref}
      />,
    );
    expect(folder).toContain('href="/projects/web/docs/guides/setup"');
    expect(folder).toContain("setup/");
    expect(folder).toContain('href="/projects/web/docs/guides/onboarding"');
    expect(folder).toContain("Archived");
    // The dots stand by themselves, so that the row puts the same room on both sides of each.
    expect(folder).toMatch(
      /onboarding<\/code> <span>·<\/span> <span>v\d+<\/span> <span>·<\/span> </,
    );
    const empty = drawn(<DocumentList items={[]} docHref={docHref} empty={<p>Nothing</p>} />);
    expect(empty).toContain("Nothing");
    const fresh = drawn(<DocumentForm folder="guides" onSubmit={nothing} />);
    expect(fresh).toContain('value="guides/"');
    expect(fresh).toContain("Write the page");
    // A picture pasted or chosen goes with the page.
    expect(fresh).toContain("Add pictures");
    expect(fresh).toContain('accept="image/*"');
    const again = drawn(<DocumentForm document={document()} onSubmit={nothing} />);
    expect(again).toMatch(/<input[^>]*disabled[^>]*value="guides\/onboarding"/);
    expect(again).toContain("Write a new version");
  });
});
