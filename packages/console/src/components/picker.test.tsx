import { describe, expect, it } from "vitest";
import type { RestTask } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { aTask } from "../testing/fixtures.js";
import { opensAbove, Picker, pressOnChosen, savesChoice } from "./picker.js";

describe("the workers of a task, and what a form finds by searching (ADR-0037)", () => {
  const none = async () => ({ items: [], more: false });

  it("opens its list below the field, and above it only where the window has no room below and more above", () => {
    const field = { top: 600, bottom: 640 };
    // Room below: below.
    expect(opensAbove(field, 200, 900)).toBe(false);
    // No room below, more above: above.
    expect(opensAbove(field, 300, 900)).toBe(true);
    // No room either way, and more below than above: below, as a list does.
    expect(opensAbove({ top: 100, bottom: 140 }, 300, 400)).toBe(false);
  });

  it("is a combobox that searches a page at a time, and a chip once something is chosen", () => {
    const picker = (value: RestTask | undefined) =>
      drawn(
        <Picker
          value={value}
          search={none}
          keyOf={(item) => item.id}
          render={(item) => <span>#{item.number}</span>}
          label="Part of"
          placeholder="Search"
          onChange={nothing}
        />,
      );
    const empty = picker(undefined);
    expect(empty).toContain('role="combobox"');
    expect(empty).toContain('aria-expanded="false"');
    expect(empty).toContain('placeholder="Search"');
    expect(empty).not.toContain('role="listbox"');
    const chosen = picker(aTask({ number: 42 }));
    expect(chosen).toContain("#42");
    expect(chosen).toContain('aria-label="Remove"');
    expect(chosen).not.toContain('role="combobox"');
  });

  it("changes a value that is required where it would clear another, and saves nothing by the press", () => {
    // The press on what is chosen: it clears a value that may be none, and opens the field over
    // one that is required, so that another is chosen in its place and none is ever saved.
    expect(pressOnChosen(false)).toBe("clear");
    expect(pressOnChosen(undefined)).toBe("clear");
    expect(pressOnChosen(true)).toBe("replace");
    const saved: unknown[] = [];
    const required = drawn(
      <Picker
        required
        value={aTask({ number: 42 })}
        search={none}
        keyOf={(item) => item.id}
        render={(item) => <span>#{item.number}</span>}
        label="Part of"
        placeholder="Search"
        onChange={(item) => saved.push(item)}
      />,
    );
    // What is chosen stands as before, and its button says what the press does.
    expect(required).toContain("#42");
    expect(required).toContain('aria-label="Change"');
    expect(required).not.toContain('aria-label="Remove"');
    expect(required).not.toContain('role="combobox"');
    const korean = drawnIn(
      KOREAN,
      <Picker
        required
        value={aTask({ number: 42 })}
        search={none}
        keyOf={(item) => item.id}
        render={(item) => <span>#{item.number}</span>}
        label="Part of"
        placeholder="Search"
        onChange={nothing}
      />,
    );
    expect(korean).toContain('aria-label="변경"');
    // Choosing what stands already is no change to save.
    expect(savesChoice("a", "b")).toBe(true);
    expect(savesChoice(undefined, "b")).toBe(true);
    expect(savesChoice("a", "a")).toBe(false);
    expect(saved).toEqual([]);
  });
});
