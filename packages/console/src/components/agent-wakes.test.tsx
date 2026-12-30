import { describe, expect, it } from "vitest";
import type { RestOwnWake } from "../api.js";
import { en } from "../i18n/en.js";
import { KOREAN } from "../i18n/index.js";
import { ko } from "../i18n/ko.js";
import { drawn, drawnIn, textOf } from "../testing/drawing.js";
import { AgentWakeList, rhythmSaid } from "./agent-wakes.js";

const wake = (patch: Partial<RestOwnWake>): RestOwnWake => ({
  key: "morning-board",
  at: "2026-12-30T00:00:00.000Z",
  text: "Send Hana three lines on the board.\nAs Hana asked on 28 December. <b>",
  createdAt: "2026-12-28T03:00:00.000Z",
  every: { at: "09:00" },
  ...patch,
});

describe("what an agent account wakes itself for again and again, on its page (ADR-0397)", () => {
  it("says how often one comes in the reader's language", () => {
    const said = (every: NonNullable<RestOwnWake["every"]>): [string, string] => [
      rhythmSaid(every, en.agents.page.settings.wakes, "en-US"),
      rhythmSaid(every, ko.agents.page.settings.wakes, "ko-KR"),
    ];
    expect(said({ at: "09:00" })).toEqual(["every day at 09:00", "매일 09:00"]);
    expect(
      said({ days: ["friday", "monday", "tuesday", "wednesday", "thursday"], at: "08:30" }),
    ).toEqual(["every weekday at 08:30", "평일 08:30"]);
    expect(said({ days: ["thursday", "monday"], at: "09:00" })).toEqual([
      "every Mon, Thu at 09:00",
      "매주 월·목 09:00",
    ]);
    expect(said({ monthDay: 1, at: "10:00" })).toEqual([
      "day 1 of every month at 10:00",
      "매월 1일 10:00",
    ]);
    expect(said({ monthDay: 31, at: "10:00" })).toEqual([
      "day 31 of every month, or its last, at 10:00",
      "매월 31일(없으면 말일) 10:00",
    ]);
    expect(said({ hours: 1 })).toEqual(["every hour", "1시간마다"]);
    expect(said({ hours: 4 })).toEqual(["every 4 hours", "4시간마다"]);
  });

  it("lists each with its words as text, how its last time went and what passed", () => {
    const list = drawn(
      <AgentWakeList
        wakes={[
          wake({
            last: { signal: 41, at: "2026-12-29T00:00:00.000Z", how: "failed" },
            passed: { times: 2, since: "2026-12-27T00:00:00.000Z" },
          }),
          wake({ key: "week-in-product", every: { days: ["monday"], at: "09:00" } }),
          wake({
            key: "mail",
            every: { hours: 4 },
            last: { signal: 40, at: "2026-12-29T00:00:00.000Z", how: null },
          }),
          // One raised once is no work that comes again: it is not among them.
          { ...wake({ key: "build" }), every: undefined },
        ]}
      />,
    );
    expect(list).toContain(
      '<span class="sc-name">morning-board</span><span class="sc-badge sc-badge-danger">turn failed</span><span class="sc-fine sc-agent-job-every">every day at 09:00</span>',
    );
    expect(list).toContain("As Hana asked on 28 December. &lt;b&gt;</p>");
    expect(list).toMatch(
      /<span>next <time [^>]*>[^<]+<\/time><\/span> · <span>last <time [^>]*>[^<]+<\/time><\/span> · <span>2 skipped since <time [^>]*>[^<]+<\/time><\/span>/,
    );
    expect(list).toContain(
      '<span class="sc-name">week-in-product</span><span class="sc-badge sc-badge-neutral">not yet</span>',
    );
    // Of a time the console cannot tell the end of, it says nothing.
    expect(list).toContain(
      '<span class="sc-name">mail</span><span class="sc-fine sc-agent-job-every">every 4 hours</span>',
    );
    expect(list).not.toContain(">build<");
    // Whoever may take none away is offered no way to.
    expect(list).not.toContain("<button");
    const korean = drawnIn(
      KOREAN,
      <AgentWakeList
        wakes={[wake({ last: { signal: 41, at: "2026-12-29T00:00:00.000Z", how: "completed" } })]}
        onRemove={() => undefined}
      />,
    );
    expect(korean).toContain('<ul class="sc-agent-jobs sc-divided" aria-label="반복 작업">');
    expect(korean).toContain('<span class="sc-badge sc-badge-success">턴 완료</span>');
    expect(korean).toContain('aria-label="morning-board 삭제"');
  });

  it("says that none is kept apart from a list that could not be read", () => {
    const none = drawn(<AgentWakeList wakes={[{ ...wake({}), every: undefined }]} />);
    expect(textOf(none).trim()).toBe(en.agents.page.settings.wakes.empty);
    expect(textOf(drawn(<AgentWakeList wakes={undefined} failed />)).trim()).toBe(
      en.agents.page.settings.wakes.couldNotLoad,
    );
    expect(drawn(<AgentWakeList wakes={undefined} />)).toContain(
      en.agents.page.settings.wakes.loading,
    );
  });
});
