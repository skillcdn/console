import { describe, expect, it } from "vitest";
import { drawn } from "../testing/drawing.js";
import { Markdown } from "./markdown.js";
import { RemotePicturesContext } from "./remote-pictures.js";

describe("Markdown", () => {
  it("renders elements, never HTML, and links only to the web", () => {
    const html = drawn(
      <Markdown
        source={
          "# Title\n\n<script>alert(1)</script>\n\n[safe](https://example.com) [bad](javascript:alert(1)) ![pic](http://insecure/x.png) ![ok](https://img.example/x.png)\n\n- [ ] a task"
        }
      />,
    );
    expect(html).toContain("<h1>Title</h1>");
    expect(html).not.toContain("<script>");
    expect(html).toContain('href="https://example.com"');
    expect(html).toContain('rel="noopener noreferrer nofollow ugc"');
    expect(html).not.toContain("javascript:");
    expect(html).not.toContain("http://insecure");
    // A picture from elsewhere is read through the console (ADR-0048), never from elsewhere.
    expect(html).not.toContain('src="https://img.example/x.png"');
    expect(html).toContain('src="/api/v1/pictures?src=https%3A%2F%2Fimg.example%2Fx.png"');
    expect(html.toLowerCase()).toContain('referrerpolicy="no-referrer"');
    const provided = drawn(
      <RemotePicturesContext.Provider value={(url) => `/pictures/${encodeURIComponent(url)}`}>
        <Markdown source="![ok](https://img.example/x.png)" />
      </RemotePicturesContext.Provider>,
    );
    expect(provided).toContain('src="/pictures/https%3A%2F%2Fimg.example%2Fx.png"');
  });

  it("leads a link to a page's path to the page, when it knows where, and leaves it text otherwise", () => {
    const source = "See [onboarding](guides/onboarding#setup) and [nothing](Guides/x).";
    const linked = drawn(
      <Markdown source={source} docHref={(path) => `/projects/web/docs/${path}`} />,
    );
    expect(linked).toContain('<a href="/projects/web/docs/guides/onboarding#setup">onboarding</a>');
    expect(linked).toContain("<span>nothing</span>");
    const unlinked = drawn(<Markdown source={source} />);
    expect(unlinked).toContain("<span>onboarding</span>");
  });

  it("shows a picture named by a file's name where the text puts it, when told where the file is", () => {
    const source = "Before ![the board](board.png) and ![elsewhere](other.png).";
    const html = drawn(
      <Markdown
        source={source}
        fileSrc={(name) => (name === "board.png" ? "/api/v1/projects/web/files/f1" : undefined)}
      />,
    );
    expect(html).toContain('<img src="/api/v1/projects/web/files/f1" alt="the board"');
    expect(html).toContain('<span class="sc-prose-image-text">elsewhere</span>');
  });
});
