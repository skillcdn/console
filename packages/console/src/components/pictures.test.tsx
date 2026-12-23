import { describe, expect, it } from "vitest";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import {
  boundView,
  openingView,
  PictureOverlay,
  PictureThumb,
  panBy,
  thumbOf,
  wheelFactor,
  wholeScale,
  zoomAround,
} from "./pictures.js";

describe("a picture large over the page", () => {
  const picture = {
    src: "/api/v1/projects/web/files/f1",
    alt: "the board",
    name: "board.png",
    size: 2048,
  };

  const stage = { width: 1400, height: 800 };

  it("opens with all of it in view, and a long one at the stage's width from its top", () => {
    // Smaller than the stage: at its own size, in the middle.
    expect(openingView({ width: 600, height: 400 }, stage)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(wholeScale({ width: 600, height: 400 }, stage)).toBe(1);
    // Larger, and of a shape near the stage's: all of it, smaller than its own size.
    const large = { width: 2800, height: 2000 };
    expect(wholeScale(large, stage)).toBeCloseTo(0.4);
    expect(openingView(large, stage)).toEqual({ scale: 0.4, x: 0, y: 0 });
    // A page captured from top to bottom: whole it would be a strip, so it opens as wide as the
    // stage has room for, never over its own size, with its top at the stage's top.
    const long = { width: 1440, height: 6000 };
    expect(wholeScale(long, stage)).toBeCloseTo(800 / 6000);
    const opened = openingView(long, stage);
    expect(opened.scale).toBeCloseTo(1400 / 1440);
    expect(opened.x).toBe(0);
    expect(opened.y).toBeCloseTo((6000 * opened.scale - 800) / 2);
    // A narrow one, a phone's screen captured: at its own size, from its top.
    expect(openingView({ width: 780, height: 5044 }, stage)).toEqual({
      scale: 1,
      x: 0,
      y: (5044 - 800) / 2,
    });
    // A wide one: as tall as the stage has room for, from its left.
    const wide = openingView({ width: 9000, height: 800 }, stage);
    expect(wide).toEqual({ scale: 1, x: (9000 - 1400) / 2, y: 0 });
    // Nothing measured yet, or nothing sensible: its own size, and no number that is none.
    expect(openingView({ width: 0, height: 0 }, stage)).toEqual({ scale: 1, x: 0, y: 0 });
    expect(openingView(long, { width: Number.NaN, height: 800 })).toEqual({ scale: 1, x: 0, y: 0 });
    expect(wholeScale({ width: -5, height: 10 }, stage)).toBe(1);
  });

  it("zooms out until all of it is in view and in to eight times its own size, around a point", () => {
    const long = { width: 1440, height: 6000 };
    const opened = openingView(long, stage);
    // Out, a step at a time, and no further than the whole: then it stands in the middle.
    let view = opened;
    for (let step = 0; step < 40; step += 1) {
      view = zoomAround(view, 1 / 1.25, { x: 0, y: 0 }, long, stage);
    }
    expect(view.scale).toBeCloseTo(800 / 6000);
    expect(view.x).toBe(0);
    expect(view.y).toBe(0);
    expect(zoomAround(view, 0.5, { x: 0, y: 0 }, long, stage)).toBe(view);
    // In, around a point: what was under the pointer stays under it.
    const small = { width: 600, height: 400 };
    const start = { scale: 1, x: 0, y: 0 };
    const zoomed = zoomAround(start, 4, { x: 100, y: 50 }, small, stage);
    expect(zoomed.scale).toBe(4);
    expect((100 - zoomed.x) / zoomed.scale).toBeCloseTo(100);
    expect((50 - zoomed.y) / zoomed.scale).toBeCloseTo(50);
    expect(zoomAround(zoomed, 100, { x: 0, y: 0 }, small, stage).scale).toBe(8);
    expect(wheelFactor(-100)).toBeCloseTo(1.25);
    expect(wheelFactor(100)).toBeCloseTo(0.8);
    expect(wheelFactor(0)).toBe(1);
    expect(wheelFactor(Number.NaN)).toBe(1);
  });

  it("moves as far as there is more of it that way, and stands in the middle where there is none", () => {
    const long = { width: 1440, height: 6000 };
    const opened = openingView(long, stage);
    // Down the page: the picture goes up, until its foot is at the stage's.
    const lower = panBy(opened, 0, -500, long, stage);
    expect(lower.y).toBeCloseTo(opened.y - 500);
    const foot = panBy(opened, 0, -100000, long, stage);
    expect(foot.y).toBeCloseTo(-opened.y);
    // No further up than its top, and not sideways: it is no wider than the stage.
    expect(panBy(opened, 300, 300, long, stage)).toEqual(opened);
    // A view from elsewhere is held to what there is to see.
    expect(boundView({ scale: 99, x: 1e9, y: Number.NaN }, long, stage)).toEqual({
      scale: 8,
      x: (1440 * 8 - 1400) / 2,
      y: 0,
    });
    expect(boundView({ scale: Number.NaN, x: 0, y: 0 }, long, stage).scale).toBeCloseTo(800 / 6000);
    // All of it in view: a drag moves nothing.
    const whole = { scale: wholeScale(long, stage), x: 0, y: 0 };
    expect(panBy(whole, 50, 50, long, stage)).toEqual(whole);
  });

  it("is a thumbnail that opens it, and a dialog that names it with the ways to zoom and to close", () => {
    const thumb = drawn(<PictureThumb picture={picture} onOpen={nothing} />);
    expect(thumb).toContain(
      '<button type="button" class="sc-picture-thumb" aria-label="Open the picture board.png">',
    );
    expect(thumb).toContain(
      '<img src="/api/v1/projects/web/files/f1" alt="the board" loading="lazy" decoding="async"',
    );
    // With its preview, the thumbnail shows the preview and the overlay the picture itself (ADR-0287).
    const previewed = { ...picture, thumb: thumbOf(picture.src) };
    expect(drawn(<PictureThumb picture={previewed} onOpen={nothing} />)).toContain(
      '<img src="/api/v1/projects/web/files/f1?preview=1024"',
    );
    expect(drawn(<PictureOverlay picture={previewed} onClose={nothing} />)).toContain(
      'src="/api/v1/projects/web/files/f1" alt="the board"',
    );
    expect(thumbOf("/a?b=1")).toBe("/a?b=1&preview=1024");
    const overlay = drawn(<PictureOverlay picture={picture} onClose={nothing} />);
    expect(overlay).toContain('role="dialog"');
    expect(overlay).toContain('aria-modal="true"');
    expect(overlay).toContain('aria-label="The picture board.png, large"');
    for (const label of ["Zoom in", "Zoom out", "Fit to the screen", "Close"]) {
      expect(overlay).toContain(`aria-label="${label}"`);
    }
    expect(overlay).toContain('href="/api/v1/projects/web/files/f1" target="_blank"');
    expect(overlay).toContain("2.0 KB");
    // Until the picture has said how large it is, the stylesheet holds it within the stage.
    expect(overlay).toContain('class="sc-overlay-picture sc-overlay-picture-unsized"');
    expect(overlay).not.toContain("style=");
    const korean = drawnIn(KOREAN, <PictureThumb picture={picture} onOpen={nothing} />);
    expect(korean).toContain('aria-label="그림 board.png 크게 보기"');
  });
});
