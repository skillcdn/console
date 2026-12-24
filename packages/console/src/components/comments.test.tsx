import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, aComment, aDecision, aFile, aRun, aTask, idOf } from "../testing/fixtures.js";
import { CommentCard, CommentForm, TaskThread, threadOf } from "./comments.js";

describe("the discussion on a task", () => {
  const task = aTask({
    title: "Fix the parser",
    state: "in_progress",
    priority: "normal",
    workers: [],
    createdAt: "2026-10-09T09:00:00.000Z",
    updatedAt: "2026-10-09T09:00:00.000Z",
  });
  const comment = aComment({
    taskId: task.id,
    agent: "Codex on the laptop",
    body: "Which screen? This one: ![the board](board.png)",
    files: [
      {
        id: idOf(71),
        file: { name: "board.png", size: 2048, contentType: "image/png", sha256: "cd".repeat(32) },
      },
      {
        id: idOf(72),
        file: {
          name: "shot <2>.webp",
          size: 4096,
          contentType: "image/webp",
          sha256: "ef".repeat(32),
        },
      },
      {
        id: idOf(73),
        file: { name: "log.txt", size: 10, contentType: "text/plain", sha256: "ab".repeat(32) },
      },
    ],
    createdAt: "2026-10-09T10:30:00.000Z",
  });
  const fileHref = (fileId: string) => `/api/v1/projects/web/files/${fileId}`;

  it("shows a comment with who said it, through which agent, the picture it names in place and the rest after it", () => {
    const html = drawn(<CommentCard comment={comment} fileHref={(file) => fileHref(file.id)} />);
    expect(html).toContain('<span class="sc-person-login">bob</span>');
    expect(html).toContain("as Codex");
    // The picture the text names is in the text, once; the other picture is shown after it; the text file is a link.
    expect(html.split("files/0199c4d8-0000-7000-8000-000000000071").length).toBe(2);
    expect(html).toContain(
      '<img src="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000071?preview=1024" alt="the board"',
    );
    expect(html).toContain('<li class="sc-comment-picture">');
    expect(html).toContain(
      'src="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000072?preview=1024"',
    );
    expect(html).toContain("shot &lt;2&gt;.webp");
    expect(html).toContain(
      '<a href="/api/v1/projects/web/files/0199c4d8-0000-7000-8000-000000000073" rel="nofollow ugc">log.txt</a>',
    );
    // Each picture is a thumbnail that opens large over the page, in the text and after it; nothing leaves the page.
    expect(html.split('class="sc-picture-thumb"').length).toBe(3);
    expect(html).toContain('aria-label="Open the picture shot &lt;2&gt;.webp"');
    expect(html).not.toContain('target="_blank"');
    // Without an address for the files, the pictures named stay text and the files are named only.
    const unlinked = drawn(<CommentCard comment={comment} />);
    expect(unlinked).not.toContain("<img");
    expect(unlinked).toContain("<span>log.txt</span>");
  });

  it.each([
    ["a title", "board.png", '![the board](board.png "The board, before")'],
    ["angle brackets", "board.png", "![the board](<./board.png>)"],
    ["a name in another script", "화면.png", "![the board](화면.png)"],
    ["a name with a space", "shot 1.png", "![the board](<shot 1.png>)"],
  ])(
    "shows a picture the text names with %s where the text puts it, and there alone",
    (_, name, body) => {
      const html = drawn(
        <CommentCard
          comment={{ ...comment, body, files: [aFile(71, name)] }}
          fileHref={(file) => fileHref(file.id)}
        />,
      );
      expect(html).toContain(`<img src="${fileHref(idOf(71))}?preview=1024" alt="the board"`);
      expect(html).toContain(`aria-label="Open the picture ${name}"`);
      expect(html.split(fileHref(idOf(71))).length).toBe(2);
      expect(html).not.toContain("sc-comment-files");
    },
  );

  it("leads to a picture the text links to, and lists every other file the text does not show", () => {
    const html = drawn(
      <CommentCard
        comment={{
          ...comment,
          body: "[The board](board.png), [the log](log.txt) and ![the log](log.txt).",
          files: [aFile(71, "board.png"), aFile(73, "log.txt", "text/plain")],
        }}
        fileHref={(file) => fileHref(file.id)}
      />,
    );
    expect(html).toContain(`<a href="${fileHref(idOf(71))}" rel="nofollow ugc">The board</a>`);
    expect(html.split(fileHref(idOf(71))).length).toBe(2);
    // A picture is all the text can show: another file is opened from under it.
    expect(html.split(`<a href="${fileHref(idOf(73))}"`).length).toBe(2);
  });

  it("reads the comments, the runs and the decisions as one thread in the order they came, with the way to say more", () => {
    const run = aRun({ id: idOf(20), taskId: task.id, lastHeardAt: "2026-10-09T10:05:00.000Z" });
    const decision = aDecision({
      id: idOf(30),
      question: "Keep the old behaviour?",
      options: [
        { id: "1", label: "Keep it" },
        { id: "2", label: "Change it" },
      ],
      taskId: task.id,
      run: { id: run.id, agent: "Claude Code" },
      deciders: [ALICE],
      createdAt: "2026-10-09T11:00:00.000Z",
      updatedAt: "2026-10-09T11:00:00.000Z",
    });
    expect(threadOf([comment], [run], [decision]).map((item) => item.kind)).toEqual([
      "run",
      "comment",
      "decision",
    ]);
    const html = drawn(
      <TaskThread
        task={task}
        comments={[comment]}
        runs={[run]}
        decisions={[decision]}
        fileHref={fileHref}
        onAnswer={nothing}
        onComment={nothing}
      />,
    );
    expect(html.indexOf("sc-run")).toBeLessThan(html.indexOf("sc-comment"));
    expect(html.indexOf("sc-comment")).toBeLessThan(html.indexOf("sc-decision"));
    expect(html).toContain('aria-label="Write a comment"');
    expect(html).toContain('placeholder="A word in the discussion, in Markdown."');
    const silent = drawn(
      <TaskThread task={task} comments={[]} runs={[]} decisions={[]} empty={<p>none</p>} />,
    );
    expect(silent).toContain("<p>none</p>");
    expect(silent).not.toContain("<form");
  });

  it("has a form that cannot send nothing, in the person's language", () => {
    const html = drawnIn(KOREAN, <CommentForm onSubmit={nothing} />);
    expect(html).toContain('aria-label="댓글 쓰기"');
    expect(html).toContain(">댓글 남기기</button>");
    expect(html).toContain("disabled");
    expect(html).toContain('type="file" multiple');
  });
});
