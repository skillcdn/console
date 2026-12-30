import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { ko } from "../i18n/ko.js";
import { drawn, drawnIn, textOf } from "../testing/drawing.js";
import { Boundary, type BoundaryProps } from "./boundary.js";
import { PageBoundary, ScreenBoundary } from "./page-boundary.js";

// What a boundary does of a page that throws, a browser alone does (shell.browser.test.ts): here
// is what it says, and from when to when.

const task = <p>The task.</p>;
const page = <PageBoundary address="/projects/web/tasks/3">{task}</PageBoundary>;
/** A boundary as it is drawn after what is in it threw. */
const failed = (props: BoundaryProps) => {
  const one = new Boundary(props);
  Object.assign(one, { state: { ...one.state, ...Boundary.getDerivedStateFromError() } });
  return one;
};
const propsOf = (element: { readonly type: unknown; readonly props: unknown }): BoundaryProps =>
  (element.type as (props: unknown) => { props: BoundaryProps })(element.props).props;

describe("a page that throws as it is drawn", () => {
  it("is drawn as it is while it does not", () => {
    expect(drawn(page)).toBe("<p>The task.</p>");
    expect(drawn(<ScreenBoundary languages={[KOREAN]}>{task}</ScreenBoundary>)).toBe(
      "<p>The task.</p>",
    );
  });

  it("is said not to be shown, with what to do, in the reader's language", () => {
    const said = failed(propsOf(page)).render();
    expect(textOf(drawn(said)).trim()).toBe(
      "This page could not be shown Something on it could not be drawn. What is kept has not changed. Load it again, and if this comes back, tell whoever runs this console. Load it again",
    );
    const { title, body, again } = ko.common.notShown;
    expect(textOf(drawnIn(KOREAN, said)).trim()).toBe(`${title} ${body} ${again}`);
  });

  it("is said on a ground of its own where the whole screen threw, with the way to the first page", () => {
    const said = failed(
      propsOf(<ScreenBoundary languages={[KOREAN]}>{task}</ScreenBoundary>),
    ).render();
    const html = drawn(said);
    expect(html).toContain('<main class="sc-main">');
    expect(html).toContain('<a href="/">Go to the front page</a>');
  });

  it("is said for as long as the address is the same, and the page at another is drawn", () => {
    const props = propsOf(page);
    const { state } = failed(props);
    expect(Boundary.getDerivedStateFromProps(props, state)).toBeNull();
    expect(Boundary.getDerivedStateFromProps({ ...props, of: "/projects/web" }, state)).toEqual({
      of: "/projects/web",
      failed: false,
    });
  });
});
