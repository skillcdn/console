import { describe, expect, it } from "vitest";
import { drawn, nothing } from "../testing/drawing.js";
import { ENGINEERING } from "../testing/fixtures.js";
import { CategoryList } from "./categories.js";

describe("the categories", () => {
  it("list each in its colour, and give an administrator the ways to rename, recolour, add and remove", () => {
    const readOnly = drawn(<CategoryList categories={[ENGINEERING]} />);
    expect(readOnly).toContain("Engineering");
    expect(readOnly).toContain("sc-category-blue");
    expect(readOnly).not.toContain("<form");
    const html = drawn(
      <CategoryList
        categories={[ENGINEERING]}
        onAdd={nothing}
        onChange={nothing}
        onRemove={nothing}
      />,
    );
    expect(html).toContain('aria-label="Add a category"');
    expect(html).toContain('value="Engineering"');
    expect(html).toContain("Remove");
    expect(html).toContain("Teal");
    expect(html).toContain('pattern="[a-z0-9]([a-z0-9-]*[a-z0-9])?"');
  });
});
