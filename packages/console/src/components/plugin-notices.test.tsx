import { describe, expect, it } from "vitest";
import type { RestPlugin, RestPluginNotice } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawer, drawn, textOf } from "../testing/drawing.js";
import { Icon } from "./icon.js";
import { NOTICES_SHOWN, PluginNotices, pluginNoticesToShow } from "./plugin-notices.js";

// What the plugins have to say to the reader (ADR-0337), as the front page shows it over its tiles.

const notice = (over: Partial<RestPluginNotice> = {}): RestPluginNotice => ({
  key: "link",
  item: "",
  occasion: "",
  tone: "todo",
  name: { en: "Link your <account>", ko: "계정 연결하기" },
  description: { en: "The club lets you in by it." },
  action: { en: "Link" },
  glyph: "link",
  image: null,
  page: "door",
  command: "link",
  ...over,
});
const plugin = (key: string, notices: readonly RestPluginNotice[] | undefined, over = {}) =>
  ({
    key,
    name: { en: `The ${key}` },
    state: "enabled",
    notices,
    ...over,
  }) as unknown as RestPlugin;

describe("the notices that stand for the reader", () => {
  it("are those of the plugins that are on, what is wrong first and what is only to know last", () => {
    const found = pluginNoticesToShow([
      plugin("club", [
        notice({ key: "hours", tone: "info" }),
        notice(),
        notice({ key: "stuck", tone: "warning" }),
      ]),
      // A console of before the notices says nothing of them.
      plugin("leave", undefined),
      plugin("off", [notice()], { state: "disabled" }),
      plugin("desk", [notice({ key: "later", tone: "of-a-newer-console" }), notice()]),
    ]);
    expect(found.map((one) => [one.plugin.key, one.notice.key])).toEqual([
      ["club", "stuck"],
      ["club", "link"],
      ["desk", "link"],
      ["club", "hours"],
      ["desk", "later"],
    ]);
  });
});

describe("a notice about several things", () => {
  const of = (key: string, ...items: readonly string[]) =>
    items.map((item) => notice({ key, item, description: { en: `About ${item}.` } }));

  it("folds none of the others away: the last of each stands before the second of any", () => {
    const found = pluginNoticesToShow([
      plugin("club", [
        ...of("shared", "c", "b", "a"),
        notice(),
        ...of("stuck", "x", "y").map((one) => ({ ...one, tone: "warning" })),
      ]),
      plugin("desk", of("shared", "z")),
    ]);
    expect(found.map((one) => [one.plugin.key, one.notice.key, one.notice.item])).toEqual([
      ["club", "stuck", "x"],
      ["club", "stuck", "y"],
      ["club", "shared", "c"],
      ["club", "link", ""],
      ["desk", "shared", "z"],
      ["club", "shared", "b"],
      ["club", "shared", "a"],
    ]);
  });

  it("is a line for each, and each button says which it closes", () => {
    const html = drawer(PluginNotices, {
      href: () => undefined,
      nameOf: (texts) => texts.en ?? "",
      onClose: async () => true,
    })({ notices: pluginNoticesToShow([plugin("club", of("shared", "b", "a"))]) });
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html).toContain('aria-label="Close: Link your &lt;account&gt;, About b."');
    expect(html).toContain('aria-label="Close: Link your &lt;account&gt;, About a."');
  });
});

describe("the notices over the tiles", () => {
  const draw = drawer(PluginNotices, {
    href: ({ plugin, notice }) =>
      notice.page === null ? undefined : `/plugins/${plugin.key}/${notice.page}`,
    nameOf: (texts) => texts.en ?? "",
    onClose: async () => true,
  });
  const of = (...some: readonly Partial<RestPluginNotice>[]) =>
    pluginNoticesToShow([plugin("club", some.map(notice))]);

  it("say what it is and which plugin says it, as text, with the way to it and the way to close it", () => {
    const html = draw({ notices: of({}) });
    expect(html).toContain("Link your &lt;account&gt;");
    expect(textOf(html)).toContain("The club · The club lets you in by it.");
    expect(html).toContain('href="/plugins/club/door"');
    expect(html).toMatch(/<a class="sc-button sc-button-primary"[^>]*>Link<\/a>/);
    // The button names the notice to whoever hears it alone.
    expect(html).toMatch(/<button[^>]*aria-label="Close: Link your &lt;account&gt;"[^>]*>Close</);
  });

  it("have a word of the console's own where the plugin gives none, in the reader's language", () => {
    const notices = of({ action: null });
    expect(draw({ notices })).toMatch(/>Open<\/a>/);
    expect(draw({ notices }, KOREAN)).toMatch(/>열기<\/a>/);
    expect(draw({ notices }, KOREAN)).toContain('aria-label="플러그인 알림"');
  });

  it("have no way out but to close one that is only read", () => {
    const html = draw({ notices: of({ tone: "info", action: null, page: null, command: null }) });
    expect(html).not.toContain("<a ");
    expect(html).toContain(">Close</button>");
  });

  it("are marked by what they are to the reader, each tone with an icon where the plugin names none", () => {
    const glyphOf = (over: Partial<RestPluginNotice>) =>
      /<svg.*?<\/svg>/s.exec(draw({ notices: of(over) }))?.[0];
    expect(glyphOf({})).toBe(drawn(<Icon name="link" size="lg" />));
    expect(glyphOf({ glyph: null })).toBe(drawn(<Icon name="plugin" size="lg" />));
    expect(glyphOf({ glyph: "of-a-newer-console" })).toBe(drawn(<Icon name="plugin" size="lg" />));
    expect(glyphOf({ glyph: null, tone: "warning" })).toBe(
      drawn(<Icon name="warning" size="lg" />),
    );
    expect(glyphOf({ glyph: null, tone: "info" })).toBe(drawn(<Icon name="info" size="lg" />));
    expect(draw({ notices: of({ tone: "warning" }) })).toContain("sc-category-orange");
  });

  it("have the picture the plugin ships in the icon's place, said to nobody who hears the page", () => {
    const image = "/api/v1/plugins/club/web/1.0.0/club.svg";
    const html = draw({ notices: of({ image }) });
    expect(html).toContain(`<img class="sc-mark-image" src="${image}" alt=""/>`);
    expect(html).toMatch(/<span class="[^"]*sc-mark-pictured" aria-hidden="true">/);
    expect(html).not.toContain("<svg");
  });

  it("are a few over the reader's own tiles, with the way to the rest", () => {
    const some = Array.from({ length: NOTICES_SHOWN + 2 }, (_, at) => ({ key: `notice-${at}` }));
    const html = draw({ notices: of(...some) });
    expect(html.match(/<li /g)).toHaveLength(NOTICES_SHOWN);
    expect(html).toContain(">Show 2 more</button>");
    expect(draw({ notices: of(...some.slice(2)) })).not.toContain("sc-show-more");
  });

  it("wait while one is being closed, and are nothing where there is none", () => {
    expect(draw({ notices: of({}), busy: true })).toMatch(/<button[^>]*disabled=""/);
    expect(draw({ notices: [] })).toBe("");
  });
});
