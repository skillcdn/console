import { describe, expect, it } from "vitest";
import { countIn, rangesNamed, rangesOf, rangesWithout } from "./ranges.js";

describe("numbers kept as ranges", () => {
  it("are the fewest ranges that hold exactly them, the lowest first", () => {
    expect(rangesOf([])).toEqual([]);
    expect(rangesOf([7])).toEqual([[7, 7]]);
    expect(rangesOf([9, 4, 6, 5, 5])).toEqual([
      [4, 6],
      [9, 9],
    ]);
    // Sixty that came together are one range.
    expect(rangesOf(Array.from({ length: 60 }, (_, index) => index + 2))).toEqual([[2, 61]]);
  });

  it("join the ranges beside them where they touch or overlap", () => {
    expect(
      rangesOf(
        [7, 12],
        [
          [1, 3],
          [8, 10],
        ],
      ),
    ).toEqual([
      [1, 3],
      [7, 10],
      [12, 12],
    ]);
    expect(
      rangesOf(
        [],
        [
          [5, 9],
          [1, 6],
        ],
      ),
    ).toEqual([[1, 9]]);
  });

  it("are left without the numbers of other ranges, split where those lie within", () => {
    const ranges = rangesOf(
      [],
      [
        [1, 10],
        [20, 20],
      ],
    );
    expect(rangesWithout(ranges, [[4, 6]])).toEqual([
      [1, 3],
      [7, 10],
      [20, 20],
    ]);
    expect(rangesWithout(ranges, [[1, 10]])).toEqual([[20, 20]]);
    expect(
      rangesWithout(ranges, [
        [0, 2],
        [9, 30],
      ]),
    ).toEqual([[3, 8]]);
    expect(rangesWithout(ranges, [])).toEqual(ranges);
  });

  it("are counted and named, a range of two by both its numbers", () => {
    const ranges = rangesOf([4, 6, 7, 9, 10, 11]);
    expect(countIn(ranges)).toBe(6);
    expect(rangesNamed(ranges)).toBe("#4, #6, #7, #9-#11");
    expect(countIn([])).toBe(0);
    expect(rangesNamed([])).toBe("");
  });
});
