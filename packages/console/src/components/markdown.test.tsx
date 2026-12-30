import { describe, expect, it } from "vitest";
import type { RestMention } from "../api.js";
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
    // What is not opened is said where the pointer rests on its words, and is no address there.
    expect(html).toContain('<span title="javascript:alert(1)">bad</span>');
    expect(html).toContain('title="http://insecure/x.png">pic</span>');
    expect(html).not.toMatch(/(?:href|src)="(?:javascript:|http:\/\/insecure)/);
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
    expect(linked).toContain('<span title="Guides/x">nothing</span>');
    const unlinked = drawn(<Markdown source={source} />);
    expect(unlinked).toContain('<span title="guides/onboarding#setup">onboarding</span>');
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
    expect(html).toContain('<span class="sc-prose-image-text" title="other.png">elsewhere</span>');
  });
});

describe("whom a text names (ADR-0338)", () => {
  const mira: RestMention = {
    id: "m",
    login: "acme-mira",
    handle: "mira",
    name: "Mira Fern",
    as: "mira",
    at: [0],
  };
  const jane: RestMention = {
    id: "j",
    login: "jane@example.com",
    handle: null,
    name: "Jane Doe",
    as: "jane@example.com",
    at: [4],
  };
  const agentHref = (handle: string) => `/agents/${handle}`;

  it("is marked in its words: an agent account a link to its page, a person as strong text, the full name where the text says another", () => {
    const html = drawn(
      <Markdown
        source={"@mira은 어때요? ask @Jane Doe, or @MIRA."}
        mentions={[
          { ...mira, at: [0, 30] },
          { ...jane, as: "Jane Doe", at: [16] },
        ]}
        agentHref={agentHref}
      />,
    );
    expect(html).toContain('<a href="/agents/mira" title="Mira Fern">@mira</a>은 어때요?');
    expect(html).toContain("<strong>@Jane Doe</strong>, or ");
    expect(html).toContain('<a href="/agents/mira" title="Mira Fern">@MIRA</a>.');
    // Where the page knows no page of an account, its name leads nowhere.
    expect(drawn(<Markdown source="@mira" mentions={[mira]} />)).toContain(
      '<strong title="Mira Fern">@mira</strong>',
    );
  });

  it("is marked by an address, which is no link then, and an address that names nobody stays the link it was", () => {
    const html = drawn(
      <Markdown source="Ask @jane@example.com or me@example.com." mentions={[jane]} />,
    );
    expect(html).toContain('Ask <strong title="Jane Doe">@jane@example.com</strong> or ');
    expect(html).toContain('<a href="mailto:me@example.com"');
    expect(html.match(/mailto:/g)).toHaveLength(1);
  });

  it("is marked neither in code nor in a link, nor where the console read nobody, and strong text stays what it was", () => {
    const source = "`@mira` [@mira](https://example.com) **@mira** **bold**\n\n    @mira";
    const html = drawn(
      <Markdown source={source} mentions={[{ ...mira, at: [9, 39] }]} agentHref={agentHref} />,
    );
    expect(html).toContain("<code>@mira</code>");
    expect(html).toContain('rel="noopener noreferrer nofollow ugc">@mira</a>');
    expect(html).toContain('<strong><a href="/agents/mira" title="Mira Fern">@mira</a></strong>');
    expect(html).toContain("<strong>bold</strong>");
    expect(html.match(/\/agents\/mira/g)).toHaveLength(1);
    for (const mentions of [[], undefined]) {
      expect(
        drawn(<Markdown source="Ask @mira." mentions={mentions} agentHref={agentHref} />),
      ).toContain("<p>Ask @mira.</p>");
    }
  });

  it("is marked where the console read the call and at no other `@`, though the same words stand there", () => {
    const mark = '<strong title="Jane Doe">@jane</strong>';
    /** The text drawn with the call at its last `@jane` kept, and every other one as it came. */
    const marked = (source: string, at = source.lastIndexOf("@jane")) => {
      const html = drawn(
        <Markdown source={source} mentions={[{ ...jane, as: "jane", at: [at] }]} />,
      );
      expect(html.split(mark), source).toHaveLength(2);
      return html;
    };
    // Two are called Jane Kim, so that the first call is nobody's.
    expect(marked("@Jane Kim can you? and @jane too")).toContain(`? and ${mark} too`);
    expect(marked("\\@jane, `@jane` @jane")).toContain(`</code> ${mark}`);
    expect(marked("> @jane said\n\nask @jane")).toContain(`<p>ask ${mark}`);
    // Under a quoted line and with no mark of its own, a line is its writer's, though drawn there.
    expect(marked("> @jane said\n@jane, is it so?")).toContain(`@jane said\n${mark}, is`);
    expect(marked("- a\n\n  ~~x@y~~ _@jane_ @jane", 16)).toContain(`<em>${mark}</em> @jane`);
    // One that is written as a character's number or name is drawn as it, and calls nobody.
    for (const sign of ["&#64;", "&#0064;", "&#x40;", "&#X0040;", "&commat;"]) {
      expect(marked(`${sign}jane, and @jane`)).toContain(`<p>@jane, and ${mark}`);
    }
    expect(marked("\\&#64;jane \\\\&#64;jane and @jane")).toContain(
      `<p>&amp;#64;jane \\@jane and ${mark}`,
    );
  });

  it("is marked whole over the end of a line, and not where what stands there is not what was kept", () => {
    const called = { ...jane, as: "Jane Doe", at: [4] };
    expect(drawn(<Markdown source={"ask @Jane\n   Doe now"} mentions={[called]} />)).toContain(
      "<strong>@Jane\nDoe</strong> now",
    );
    expect(drawn(<Markdown source="ask @John Doe" mentions={[called]} />)).toContain(
      "<p>ask @John Doe</p>",
    );
  });

  it("is marked after what is drawn with no place of its own", () => {
    // `--@y.example` is made an address of only once it is read, and what is around it with it.
    const source = "@mira a--\\@y.example @mira";
    const at = [source.lastIndexOf("@")];
    expect(drawn(<Markdown source={source} mentions={[{ ...mira, at }]} />)).toContain(
      '<p>@mira <a href="mailto:a--@y.example" target="_blank" rel="noopener noreferrer nofollow ugc">a--@y.example</a> <strong title="Mira Fern">@mira</strong></p>',
    );
  });

  it("makes no HTML of a name, whatever it is", () => {
    const sly = { ...mira, handle: null, name: '"><img src=x>', as: "<b>x</b>" };
    const html = drawn(<Markdown source={"@&lt;b>x&lt;/b> and @mira"} mentions={[sly]} />);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<b>");
  });
});
