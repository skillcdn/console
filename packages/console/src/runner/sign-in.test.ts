import { describe, expect, it } from "vitest";
import { SIGN_IN_TOLD_DAYS } from "../limits.js";
import {
  endOfDay,
  leadDue,
  MAX_SIGN_IN_WORDS,
  noDayWords,
  periodOf,
  sameEnd,
  signInWords,
  wordOwed,
} from "./sign-in.js";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-14T03:00:00.000Z");
const ahead = (days: number): string => new Date(NOW + days * DAY).toISOString();

describe("the end of a product's sign-in, as the runner counts toward it (ADR-0261)", () => {
  it("names the lead an end lies within, the smallest, and none beyond the first or for an end that passed", () => {
    expect(leadDue(ahead(10), "product", NOW)).toBeUndefined();
    expect(leadDue(ahead(10), "secret", NOW)).toBe(14);
    expect(leadDue(ahead(20), "secret", NOW)).toBeUndefined();
    expect(leadDue(ahead(7), "product", NOW)).toBe(7);
    expect(leadDue(ahead(6.5), "product", NOW)).toBe(7);
    expect(leadDue(ahead(3), "product", NOW)).toBe(3);
    expect(leadDue(ahead(0.5), "product", NOW)).toBe(1);
    expect(leadDue(ahead(0), "product", NOW)).toBeUndefined();
    expect(leadDue(ahead(-1), "secret", NOW)).toBeUndefined();
    expect(leadDue("no moment", "product", NOW)).toBeUndefined();
  });

  it("owes a word for a lead once: nothing while one as small was said for the end", () => {
    const end = { endsAt: ahead(2.5), by: "product" } as const;
    expect(wordOwed({}, end, NOW)).toBe(3);
    expect(wordOwed({ said: 7 }, end, NOW)).toBe(3);
    expect(wordOwed({ said: 3 }, end, NOW)).toBeUndefined();
    expect(wordOwed({ said: 1 }, end, NOW)).toBeUndefined();
    expect(wordOwed({}, { endsAt: ahead(9), by: "product" }, NOW)).toBeUndefined();
  });

  it("begins a period anew at an end a day or more after the one kept, with the lead it begins inside taken as said", () => {
    // Nothing kept: nothing was said, whatever lead the end lies within.
    expect(periodOf({}, { endsAt: ahead(2), by: "product" }, NOW)).toEqual({
      end: ahead(2),
      said: undefined,
    });
    // The same end, an earlier one, and one later by hours are the period that was.
    for (const read of [ahead(2), ahead(1.5), ahead(2.9)]) {
      expect(
        periodOf({ end: ahead(2), said: 3 }, { endsAt: read, by: "product" }, NOW),
        read,
      ).toEqual({ end: read, said: 3 });
    }
    // Renewed into a lead: not announced. Renewed beyond the first lead: nothing said yet.
    expect(periodOf({ end: ahead(2), said: 3 }, { endsAt: ahead(5), by: "product" }, NOW)).toEqual({
      end: ahead(5),
      said: 7,
    });
    expect(periodOf({ end: ahead(2), said: 3 }, { endsAt: ahead(300), by: "secret" }, NOW)).toEqual(
      { end: ahead(300), said: undefined },
    );
    // A kept end that does not read is none.
    expect(periodOf({ end: "soon", said: 1 }, { endsAt: ahead(2), by: "product" }, NOW)).toEqual({
      end: ahead(2),
      said: undefined,
    });
    expect(sameEnd(ahead(2), ahead(2.9))).toBe(true);
    expect(sameEnd(ahead(2), ahead(3))).toBe(false);
    expect(sameEnd(ahead(2), "soon")).toBe(false);
  });

  it("takes a secret's day as the start of that day, and nothing for what is no day", () => {
    expect(endOfDay("2026-12-27")).toBe("2026-12-27T00:00:00.000Z");
    for (const day of ["", "2026-12-27T00:00:00Z", "2026-13-01", "27/12/2026", "tomorrow"]) {
      expect(endOfDay(day), day).toBeUndefined();
    }
  });

  it("says the end in words: the product, until when and by whose word, what to reach, and how the new sign-in is kept", () => {
    const moment = (iso: string): string => `<${iso}>`;
    expect(
      signInWords({
        product: "Product X",
        end: { endsAt: ahead(2.5), by: "product" },
        now: NOW,
        moment,
        alone: true,
        longest: "`x login --long` makes one that lasts a year",
        variable: "X_TOKEN",
        name: "x.token",
      }),
    ).toBe(
      `Your product's sign-in ends: Product X is signed in until <${ahead(2.5)}>, in 2 days, by the product's own word, and you were woken for this alone. Renew it before then, with the longest-lived sign-in the product offers: \`x login --long\` makes one that lasts a year. Do what of it you can yourself, and ask whom you report to only for the step a person must take. Where what you made is a token, keep it as a secret with the day it ends (console secret x.token --set --expires <day>), mapped to X_TOKEN under secrets.env in your settings (console agent settings): the runner begins the next session with it. It looks at the sign-in again once this turn is over. Your runner says this 7, 3 and 1 days ahead; whom you report to is told when ${SIGN_IN_TOLD_DAYS} days are left.`,
    );
    expect(
      signInWords({
        product: "Product X",
        end: { endsAt: ahead(0.5), by: "secret", secret: "x.token" },
        now: NOW,
        moment,
        alone: false,
      }),
    ).toBe(
      `Your product's sign-in ends: Product X is signed in until <${ahead(0.5)}>, in 12 hours, by the day your secret x.token carries. Renew it before then, with the longest-lived sign-in the product offers. Do what of it you can yourself, and ask whom you report to only for the step a person must take. Set the secret again with what you made and the day it ends (console secret x.token --set --expires <day>): the runner sees it once a turn is over and begins the next session with it. Your runner says this 14, 7, 3 and 1 days ahead; whom you report to is told when ${SIGN_IN_TOLD_DAYS} days are left.`,
    );
    // A product that names no variable is only looked at again.
    expect(
      signInWords({
        product: "Product X",
        end: { endsAt: ahead(1), by: "product" },
        now: NOW,
        moment,
        alone: false,
      }),
    ).toContain(
      "in 1 day, by the product's own word. Renew it before then, with the longest-lived sign-in the product offers. Do what of it you can yourself, and ask whom you report to only for the step a person must take. The runner looks at the sign-in again once a turn is over. Your runner says",
    );
  });

  it("holds the word within its bound whatever a product is called, and says once of a secret with no day how its day is set", () => {
    const long = signInWords({
      product: "P".repeat(5000),
      end: { endsAt: ahead(2), by: "product" },
      now: NOW,
      moment: (iso) => iso,
      alone: true,
    });
    expect(long.length).toBe(MAX_SIGN_IN_WORDS);
    expect(noDayWords("x.token")).toBe(
      "Your product signs in with your secret x.token, which carries no day, so your runner cannot tell you before it ends. Set it again with the day it ends: console secret x.token | console secret x.token --set --expires <day>, which prints nothing. Ask whom you report to where you do not know the day.",
    );
  });
});
