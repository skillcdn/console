import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { KOREAN, LanguageContext } from "../i18n/index.js";
import {
  PAGE_SIZE,
  RECORD_PAGE_SIZE,
  restOf,
  SHORT_PAGE_SIZE,
  ShowMore,
  useMoreWords,
} from "./paged.js";
import { PICKER_PAGE_LIMIT } from "./picker.js";
import { listSearch } from "./searches.js";

// The way to more under a list a press grows (ADR-0275): how many are left, as the page holds
// them or the console counts them, and how many a press shows.

/** The press's words for what is left, as a list says them. */
function Said(props: { readonly rest: number | undefined; readonly atLeast: boolean }) {
  return <>{useMoreWords()(props.rest, RECORD_PAGE_SIZE, props.atLeast)}</>;
}

describe("the way to more", () => {
  it("counts what is left from what the console counted and what the page holds", () => {
    expect(restOf({ total: 45, more: true, held: 20 })).toBe(25);
    // Whether there is more is the console's word: a list that shrank between two reads, or
    // one counted before it grew, leaves none where the console says none, and more where it
    // says more, how many not known.
    expect(restOf({ total: 18, more: false, held: 20 })).toBe(0);
    expect(restOf({ total: 45, more: false, held: 20 })).toBe(0);
    expect(restOf({ total: 20, more: true, held: 20 })).toBeUndefined();
    // A console from before counts nothing: there is more, unsaid, or there is none.
    expect(restOf({ total: undefined, more: true, held: 20 })).toBeUndefined();
    expect(restOf({ total: undefined, more: false, held: 20 })).toBe(0);
  });

  it("counts at least so many where the console stopped counting at its limit", () => {
    expect(restOf({ total: 500, more: true, held: 20 })).toBe(480);
    // Past the count there is more, and how many is not known; with no more, nothing.
    expect(restOf({ total: 500, more: true, held: 500 })).toBeUndefined();
    expect(restOf({ total: 500, more: false, held: 490 })).toBe(0);
    expect(renderToStaticMarkup(<Said rest={480} atLeast />)).toBe("Show 20 more of 480+");
    expect(renderToStaticMarkup(<Said rest={480} atLeast={false} />)).toBe("Show 20 more of 480");
    // At least fewer than a press reads: how many it shows is not known, only that there is more.
    expect(renderToStaticMarkup(<Said rest={10} atLeast />)).toBe("Show more");
    expect(renderToStaticMarkup(<Said rest={10} atLeast={false} />)).toBe("Show 10 more of 10");
    expect(
      renderToStaticMarkup(
        <LanguageContext.Provider value={KOREAN}>
          <Said rest={480} atLeast />
        </LanguageContext.Provider>,
      ),
    ).toBe("480+개 중 20개 더 보기");
  });

  it("says how many a press shows of how many are left, and nothing where none are", () => {
    const more = (node: ReactNode) => renderToStaticMarkup(node);
    expect(more(<ShowMore rest={45} pageSize={RECORD_PAGE_SIZE} onMore={() => undefined} />)).toBe(
      '<div class="sc-show-more"><button type="button" class="sc-button sc-button-secondary sc-button-sm">Show 20 more of 45</button></div>',
    );
    expect(more(<ShowMore rest={7} onMore={() => undefined} />)).toContain("Show 7 more of 7");
    expect(more(<ShowMore rest={0} onMore={() => undefined} />)).toBe("");
    // Uncounted, only that there is more; and while a press is answered, the button waits.
    expect(more(<ShowMore rest={undefined} onMore={() => undefined} />)).toContain(
      ">Show more</button>",
    );
    expect(more(<ShowMore rest={45} busy onMore={() => undefined} />)).toContain('disabled=""');
    expect(
      more(
        <LanguageContext.Provider value={KOREAN}>
          <ShowMore rest={45} pageSize={RECORD_PAGE_SIZE} onMore={() => undefined} />
          <ShowMore rest={undefined} onMore={() => undefined} />
        </LanguageContext.Provider>,
      ),
    ).toContain(
      '45개 중 20개 더 보기</button></div><div class="sc-show-more"><button type="button" class="sc-button sc-button-secondary sc-button-sm">더 보기',
    );
  });

  it("comes in three lengths, the picker's the short one", () => {
    expect([PAGE_SIZE, RECORD_PAGE_SIZE, SHORT_PAGE_SIZE]).toEqual([50, 20, 10]);
    expect(PICKER_PAGE_LIMIT).toBe(SHORT_PAGE_SIZE);
  });

  it("is told by a search of what the page holds how many the words find", async () => {
    const search = listSearch(["apple", "apricot", "banana", "avocado"], (item, words) =>
      item.startsWith(words),
    );
    const signal = new AbortController().signal;
    expect(await search("a", { limit: 2, offset: 0 }, signal)).toEqual({
      items: ["apple", "apricot"],
      more: true,
      total: 3,
    });
    expect(await search("", { limit: 2, offset: 2 }, signal)).toEqual({
      items: ["banana", "avocado"],
      more: false,
      total: 4,
    });
  });
});
