import { describe, expect, it } from "vitest";
import { drawn } from "../testing/drawing.js";
import { anEvent } from "../testing/fixtures.js";
import { EventFeed, feedStep } from "./event-feed.js";

describe("the feed", () => {
  it("shows the newest first, with the actor and the agent they acted through, and the console for what it did itself", () => {
    const html = drawn(
      <EventFeed
        events={[
          anEvent({ id: 1, data: { number: 1, title: "First" } }),
          anEvent({ id: 2, actor: null, kind: "person.joined" }),
          anEvent({
            id: 3,
            agent: "Claude Code <on> the laptop",
            data: { number: 2, title: "Second" },
          }),
        ]}
        href={() => "/projects/web/tasks/x"}
      />,
    );
    expect(html.indexOf("joined the board")).toBeLessThan(html.indexOf("wrote #1 First"));
    expect(html).toContain("The console");
    expect(html).toContain("as Claude Code &lt;on&gt; the laptop");
    expect(html.match(/sc-feed-agent/g)).toHaveLength(1);
  });

  it("says that whoever runs the console did what they did, apart from what the console did itself", () => {
    const html = drawn(
      <EventFeed
        events={[
          anEvent({ id: 1, actor: null, kind: "person.deactivated", data: { login: "bob" } }),
          anEvent({
            id: 2,
            actor: null,
            kind: "person.role_changed",
            data: { login: "carol", role: "admin", by: "operator" },
          }),
        ]}
      />,
    );
    // Two hands, though neither is a member's: each is named over what it did.
    expect(html.match(/<li class="sc-feed-run"/g)).toHaveLength(2);
    expect(html.indexOf("Whoever runs this console")).toBeLessThan(html.indexOf("carol"));
    expect(html.indexOf("carol")).toBeLessThan(html.indexOf("The console"));
    expect(html.indexOf("The console")).toBeLessThan(html.indexOf("bob"));
  });

  it("heads the events by the day they fell on, each row with its hour", () => {
    const html = drawn(
      <EventFeed
        events={[
          anEvent({
            id: 1,
            createdAt: "2026-10-09T10:00:00.000Z",
            data: { number: 1, title: "First" },
          }),
          anEvent({
            id: 2,
            createdAt: "2026-10-09T11:30:00.000Z",
            data: { number: 2, title: "Second" },
          }),
          anEvent({
            id: 3,
            createdAt: "2026-10-12T09:00:00.000Z",
            data: { number: 3, title: "Third" },
          }),
        ]}
      />,
    );
    expect(html.match(/<section class="sc-feed-day">/g)).toHaveLength(2);
    expect(html.match(/<li class="sc-feed-item/g)).toHaveLength(3);
    expect(html).toContain('<h3 class="sc-feed-day-title"><time dateTime="2026-10-12">');
    // The newest day first, and within it the newest event first; a row says its hour, not its day.
    expect(html.indexOf('dateTime="2026-10-12"')).toBeLessThan(
      html.indexOf('dateTime="2026-10-09"'),
    );
    expect(html.indexOf("wrote #2 Second")).toBeLessThan(html.indexOf("wrote #1 First"));
    expect(html).toContain('class="sc-time sc-feed-clock" dateTime="2026-10-09T11:30:00.000Z"');
    expect(html).not.toContain("sc-feed-item sc-time");
    // Two events by the same hands in a day make one run, headed by the name once.
    expect(html.match(/<li class="sc-feed-run">/g)).toHaveLength(2);
    expect(html.match(/sc-feed-actor/g)).toHaveLength(2);
  });
});

describe("the feed, a page at a time", () => {
  it("shows the feed a page at a time, with how much there is past what is shown (ADR-0275)", () => {
    const events = Array.from({ length: 55 }, (_, index) =>
      anEvent({
        id: index + 1,
        kind: "task.created" as const,
        data: { number: index + 1, title: `Task ${index + 1}` },
      }),
    );
    const feed = drawn(<EventFeed events={events} />);
    expect(feed).toContain("wrote #55 Task 55");
    expect(feed).toContain("wrote #6 Task 6");
    expect(feed).not.toContain("wrote #5 Task 5");
    expect(feed).toContain("Show 5 more of 5");
    // One way to more (ADR-0275): what is given and not shown yet, counted with what happened
    // before it, which a press reads.
    const earlier = () => Promise.resolve();
    expect(drawn(<EventFeed events={events} earlier={71} onEarlier={earlier} />)).toContain(
      "Show 50 more of 76",
    );
    expect(
      drawn(<EventFeed events={events.slice(0, 10)} earlier={21} onEarlier={earlier} />),
    ).toContain("Show 21 more of 21");
    // Before it, nothing: none is offered; not counted, only that there is more.
    expect(
      drawn(<EventFeed events={events.slice(0, 10)} earlier={0} onEarlier={earlier} />),
    ).not.toContain("more");
    expect(drawn(<EventFeed events={events.slice(0, 10)} onEarlier={earlier} />)).toContain(
      ">Show more<",
    );
    expect(drawn(<EventFeed events={events.slice(0, 10)} />)).not.toContain("Show");
  });

  it("reads what happened before once a press would show past what is given (ADR-0275)", () => {
    // Fifty given and not shown yet: a press shows them, and reads nothing.
    expect(feedStep(50, 30)).toEqual({ rest: 80, reads: false });
    // Ten: a press shows them, and reads the page before them, which fills the step.
    expect(feedStep(10, 30)).toEqual({ rest: 40, reads: true });
    expect(feedStep(0, 21)).toEqual({ rest: 21, reads: true });
    // Nothing before: none is read; uncounted: read, and the count left unsaid.
    expect(feedStep(5, 0)).toEqual({ rest: 5, reads: false });
    expect(feedStep(0, undefined)).toEqual({ rest: undefined, reads: true });
  });
});
