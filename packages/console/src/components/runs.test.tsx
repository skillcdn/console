import { describe, expect, it } from "vitest";
import { drawn, nothing } from "../testing/drawing.js";
import { aRun, aTask, idOf } from "../testing/fixtures.js";
import { RunList } from "./runs.js";

describe("runs", () => {
  const run = aRun({
    taskNumber: 1,
    agent: "Claude Code <on> the laptop",
    status: "waiting",
    lastHeardAt: "2026-10-09T10:05:00.000Z",
    reports: [
      {
        id: idOf(41),
        body: "Found the cause in **the parser**.",
        createdAt: "2026-10-09T10:05:00.000Z",
      },
      {
        id: idOf(46),
        body: "The board after: ![after](board.png), and ![elsewhere](https://img.example/x.png).",
        createdAt: "2026-10-09T10:05:30.000Z",
      },
    ],
    artifacts: [
      {
        id: idOf(42),
        kind: "link",
        url: "https://github.com/acme/app/pull/2",
        label: "the fix",
        file: null,
        createdAt: "2026-10-09T10:06:00.000Z",
      },
      {
        id: idOf(43),
        kind: "file",
        url: null,
        label: null,
        file: {
          name: "report <final>.md",
          size: 3500,
          contentType: "text/markdown",
          sha256: "ab".repeat(32),
        },
        createdAt: "2026-10-09T10:07:00.000Z",
      },
      {
        id: idOf(44),
        kind: "file",
        url: null,
        label: "the board",
        file: {
          name: "board.png",
          size: 582940,
          contentType: "image/png",
          sha256: "cd".repeat(32),
        },
        createdAt: "2026-10-09T10:08:00.000Z",
      },
    ],
    waitingFor: idOf(20),
  });

  it("shows an agent at work, what it reported and handed in, and what it waits for", () => {
    const html = drawn(
      <RunList
        runs={[run]}
        decisionHref={(id) => `/projects/web/decisions#${id}`}
        fileHref={(artifact) => `/api/v1/projects/web/files/${artifact.id}`}
        onAbandon={nothing}
      />,
    );
    expect(html).toContain("Claude Code &lt;on&gt; the laptop");
    expect(html).toContain("Waiting for a decision");
    expect(html).toContain("<strong>the parser</strong>");
    expect(html).toContain('href="https://github.com/acme/app/pull/2"');
    expect(html).toContain("the fix");
    // A file is read from the console, by the artifact's id, and shown by its name and size.
    expect(html).toContain(
      'href="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000043"',
    );
    expect(html).toContain("report &lt;final&gt;.md");
    expect(html).toContain("3.4 KB");
    // A picture handed in is a thumbnail that opens large, named under it; a report that names
    // it by its file name shows it where the words are, and a picture over https stays as it is.
    expect(html).toContain('class="sc-picture-thumb" aria-label="Open the picture board.png"');
    expect(html).toContain(
      'src="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000044?preview=1024" alt="the board"',
    );
    expect(html).toContain(
      'src="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000044?preview=1024" alt="after"',
    );
    expect(html).toContain('src="/api/v1/pictures?src=https%3A%2F%2Fimg.example%2Fx.png"');
    expect(html).toContain("Mark abandoned");
    const over = drawn(
      <RunList
        runs={[
          {
            ...run,
            status: "finished",
            endedAt: "2026-10-09T11:00:00.000Z",
            summary: "Done.",
            waitingFor: null,
            sessionId: null,
          },
        ]}
        onAbandon={nothing}
      />,
    );
    expect(over).toContain("Finished");
    expect(over).toContain("Done.");
    expect(over).not.toContain("Mark abandoned");
    expect(drawn(<RunList runs={[]} empty={<p>none</p>} />)).toBe("<p>none</p>");
    // Without the way to read a file, it is named and not linked.
    const unlinked = drawn(<RunList runs={[run]} />);
    expect(unlinked).not.toContain("/files/");
    expect(unlinked).toContain("report &lt;final&gt;.md");
    expect(unlinked).not.toContain("sc-picture-thumb");
    expect(unlinked).toContain("board.png");
    expect(unlinked).toContain('<span class="sc-prose-image-text" title="board.png">after</span>');
  });
});

describe("a run at work", () => {
  it("says when its agent was last heard from, and an ended one does not", () => {
    const open = aRun({
      id: idOf(41),
      taskId: aTask().id,
      agent: "Codex",
      startedAt: "2026-10-11T09:00:00.000Z",
      lastHeardAt: "2026-10-11T10:30:00.000Z",
    });
    const html = drawn(<RunList runs={[open]} />);
    expect(html).toContain("last heard");
    expect(html).toContain('dateTime="2026-10-11T10:30:00.000Z"');
    expect(html).toContain("Open");
    const over = drawn(
      <RunList runs={[{ ...open, status: "finished", endedAt: "2026-10-11T11:00:00.000Z" }]} />,
    );
    expect(over).not.toContain("last heard");
  });
});
