import { describe, expect, it } from "vitest";
import type { RestPlugin, RestPluginFirstStep } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawer, drawn, textOf } from "../testing/drawing.js";
import { FirstSteps, firstStepsToDo } from "./first-steps.js";
import { Icon } from "./icon.js";

// What the plugins need of the reader once (ADR-0337), as the front page shows it over its tiles.

const step = (over: Partial<RestPluginFirstStep> = {}): RestPluginFirstStep => ({
  key: "link",
  name: { en: "Link your <account>", ko: "계정 연결하기" },
  description: { en: "The club lets you in by it." },
  action: { en: "Link" },
  glyph: "link",
  image: null,
  page: "door",
  command: "link",
  ...over,
});
const plugin = (key: string, firstSteps: readonly RestPluginFirstStep[] | undefined, over = {}) =>
  ({ key, state: "enabled", firstSteps, ...over }) as unknown as RestPlugin;

describe("the first steps the reader has to do", () => {
  it("are those of a plugin that is on which a page does, in the plugins' order", () => {
    const found = firstStepsToDo([
      plugin("club", [step(), step({ key: "tune", page: null })]),
      // A console of before the first steps says nothing of them.
      plugin("leave", undefined),
      plugin("off", [step()], { state: "disabled" }),
      plugin("desk", [step({ key: "sit", page: "chair" })]),
    ]);
    expect(found.map((one) => [one.plugin.key, one.step.key, one.page])).toEqual([
      ["club", "link", "door"],
      ["desk", "sit", "chair"],
    ]);
  });
});

describe("the first steps over the tiles", () => {
  const draw = drawer(FirstSteps, {
    href: ({ plugin, page }) => `/plugins/${plugin.key}/${page}`,
    nameOf: (texts) => texts.en ?? "",
    onClose: async () => true,
  });
  const steps = firstStepsToDo([plugin("club", [step()])]);

  it("say what to do and what for, as text, with the way to it and the way to close it", () => {
    const html = draw({ steps });
    expect(html).toContain("Link your &lt;account&gt;");
    expect(textOf(html)).toContain("The club lets you in by it.");
    expect(html).toContain('href="/plugins/club/door"');
    expect(html).toMatch(/<a class="sc-button sc-button-primary"[^>]*>Link<\/a>/);
    // The button names the step to whoever hears it alone.
    expect(html).toMatch(/<button[^>]*aria-label="Close: Link your &lt;account&gt;"[^>]*>Close</);
  });

  it("have a word of the console's own where the plugin gives none, in the reader's language", () => {
    const plain = firstStepsToDo([plugin("club", [step({ action: null })])]);
    expect(draw({ steps: plain })).toMatch(/>Start<\/a>/);
    expect(draw({ steps: plain }, KOREAN)).toMatch(/>시작하기<\/a>/);
    expect(draw({ steps: plain }, KOREAN)).toContain('aria-label="처음 할 일"');
  });

  it("have the icon the plugin names of the console's pack, and the plugins' own for one it has not", () => {
    const glyphOf = (glyph: string | null) =>
      /<svg.*?<\/svg>/s.exec(
        draw({ steps: firstStepsToDo([plugin("club", [step({ glyph })])]) }),
      )?.[0];
    expect(glyphOf("link")).toBe(drawn(<Icon name="link" size="lg" />));
    expect(glyphOf(null)).toBe(drawn(<Icon name="plugin" size="lg" />));
    expect(glyphOf("of-a-newer-console")).toBe(drawn(<Icon name="plugin" size="lg" />));
  });

  it("have the picture the plugin ships in the icon's place, said to nobody who hears the page", () => {
    const image = "/api/v1/plugins/club/web/1.0.0/club.svg";
    const html = draw({ steps: firstStepsToDo([plugin("club", [step({ image })])]) });
    expect(html).toContain(`<img class="sc-mark-image" src="${image}" alt=""/>`);
    expect(html).toMatch(/<span class="[^"]*sc-mark-pictured" aria-hidden="true">/);
    expect(html).not.toContain("<svg");
  });

  it("wait while one is being closed, and are nothing where there is none", () => {
    expect(draw({ steps, busy: true })).toMatch(/<button[^>]*disabled=""/);
    expect(draw({ steps: [] })).toBe("");
  });
});
