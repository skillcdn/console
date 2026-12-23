import { describe, expect, it } from "vitest";
import { afterSent, afterSet, takenBy } from "./taken.js";

describe("the discussion on a task", () => {
  it("keeps what was written and chosen until the console took it, as every form sent from a page does", async () => {
    const report = new File(["a"], "report.pdf");
    const shot = new File(["b"], "shot.png");
    // Refused, as every comment in an archived project is, or a request that failed: the files
    // chosen stay, each of them, and the words are not touched.
    for (const refused of [Promise.resolve(false), Promise.reject(new Error("refused"))]) {
      expect(afterSent([report, shot], [report, shot], await takenBy(refused))).toEqual([
        report,
        shot,
      ]);
    }
    // Taken, nothing of what was sent is held, and what was chosen meanwhile is.
    expect(afterSent([report, shot], [report, shot], true)).toEqual([]);
    expect(afterSent([report, shot], [report], await takenBy(undefined))).toEqual([shot]);
    // A value sent as it was typed, a secret's, is held to the letter: a space at its end is
    // a part of it, so that one typed while the console was asked is another value, and stays.
    expect(afterSet("s3cr3t ", "s3cr3t ", false)).toBe("s3cr3t ");
    expect(afterSet("s3cr3t ", "s3cr3t ", true)).toBe("");
    expect(afterSet("s3cr3t  ", "s3cr3t ", true)).toBe("s3cr3t  ");
    expect(afterSet("another", "s3cr3t ", true)).toBe("another");
  });
});
