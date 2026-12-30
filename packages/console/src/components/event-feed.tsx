import { type ReactNode, useState } from "react";
import { agentLabel, type RestEvent, shownAgent } from "../api.js";
import { dayOf } from "../dates.js";
import { byNoMember, describeEvent } from "../feed-words.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { PAGE_SIZE, ShowMore, usePaged } from "./paged.js";
import { formatInstant, PersonChip } from "./ui.js";

// The feed: one line per event, newest first, as a sentence a person reads at a glance: who,
// as which agent when through one, and what. It takes its data as props and nothing from the
// network; the sentence is the language's (ADR-0012), made in `feed-words.ts`, where the
// command reads it too, and still exported from here.

export { describeEvent };

export interface EventFeedProps {
  /** Oldest first, as the API hands them over; the feed shows them newest first. */
  readonly events: readonly RestEvent[];
  /** Where the line of an event leads, when it is about a task or a decision. */
  readonly href?: ((event: RestEvent) => string | undefined) | undefined;
  readonly empty?: ReactNode;
  /**
   * How many events happened before those given, as the console counts them (ADR-0275): the way
   * to more counts them with those given and not shown yet; `undefined` where some did and how
   * many is not known (`restOf`). Read only with `onEarlier`.
   */
  readonly earlier?: number | undefined;
  /**
   * Reads what happened before the events given, a page as long as the feed's step, put before
   * them: asked for by the one way to more once a press would show past what is given, which
   * waits until the read it answers is done, so that a page is read once. Left out, the events
   * given are all there is to show.
   */
  readonly onEarlier?: (() => Promise<void>) | undefined;
}

/**
 * The feed's one way to more (ADR-0275), from how many of the events given are not shown yet and
 * how many happened before them, `undefined` where some did and nobody counted them: how many
 * are left, and whether a press reads the page before what is given, which it does once what is
 * given would not fill a step.
 */
export function feedStep(
  given: number,
  before: number | undefined,
): { readonly rest: number | undefined; readonly reads: boolean } {
  return {
    rest: before === undefined ? undefined : given + before,
    reads: given < PAGE_SIZE && before !== 0,
  };
}

/** The day an event fell on, by this machine's clock, as the calendar spells a day. */
function dayOfEvent(event: RestEvent): string {
  const date = new Date(event.createdAt);
  return Number.isNaN(date.getTime()) ? event.createdAt : dayOf(date);
}

/** A day as the feed heads it: the weekday and the date, with the year where it is not this one. */
function formatFeedDay(day: string, language: string, now: Date = new Date()): string {
  const date = new Date(`${day}T00:00:00`);
  if (Number.isNaN(date.getTime())) {
    return day;
  }
  return date.toLocaleDateString(language, {
    weekday: "short",
    month: "long",
    day: "numeric",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Whether two events were done by the same person as the same agent, so the name is said once. */
function sameHands(a: RestEvent, b: RestEvent): boolean {
  return (
    (a.actor?.id ?? null) === (b.actor?.id ?? null) &&
    a.agent === b.agent &&
    a.via === b.via &&
    a.data.by === b.data.by
  );
}

/** The hour of an event, for a row whose day is in the heading above it. */
function formatClock(iso: string, language: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleTimeString(language, { hour: "numeric", minute: "2-digit" });
}

type FeedRun = { readonly actor: RestEvent; readonly events: RestEvent[] };
type FeedDay = { readonly day: string; readonly runs: FeedRun[] };

/** The events by the day they fell on, and within a day by runs of the same hands; newest first. */
function groupFeed(events: readonly RestEvent[]): FeedDay[] {
  const days: FeedDay[] = [];
  for (const event of events) {
    const day = dayOfEvent(event);
    let last = days[days.length - 1];
    if (last === undefined || last.day !== day) {
      last = { day, runs: [] };
      days.push(last);
    }
    const run = last.runs[last.runs.length - 1];
    if (run !== undefined && sameHands(run.actor, event)) {
      run.events.push(event);
    } else {
      last.runs.push({ actor: event, events: [event] });
    }
  }
  return days;
}

export function EventFeed(props: EventFeedProps) {
  const words = useWords();
  const { tag } = useLanguage();
  const newestFirst = [...props.events].reverse();
  const { shown, rest: given, more } = usePaged(newestFirst);
  const step = feedStep(given, props.onEarlier === undefined ? 0 : props.earlier);
  const [reading, setReading] = useState(false);
  const onMore = () => {
    if (reading) {
      return;
    }
    if (step.reads && props.onEarlier !== undefined) {
      setReading(true);
      const done = () => setReading(false);
      props.onEarlier().then(done, done);
    }
    more();
  };
  if (props.events.length === 0) {
    // Named as the feed with events is, so that a feed with nothing in it is still found.
    return (
      <section className="sc-feed" aria-label={words.feed.list}>
        {props.empty ?? null}
      </section>
    );
  }
  return (
    <>
      <section className="sc-feed" aria-label={words.feed.list}>
        {groupFeed(shown).map((group) => (
          <section key={group.day} className="sc-feed-day">
            <h3 className="sc-feed-day-title">
              <time dateTime={group.day}>{formatFeedDay(group.day, tag)}</time>
            </h3>
            <ol className="sc-feed-day-list">
              {group.runs.map((run) => (
                <li key={run.actor.id} className="sc-feed-run">
                  <span className="sc-feed-actor">
                    {run.actor.actor === null ? (
                      <span className="sc-person-login">{byNoMember(run.actor, words)}</span>
                    ) : (
                      <PersonChip person={run.actor.actor} />
                    )}
                    {run.actor.agent !== null && (
                      <span
                        className="sc-feed-agent"
                        title={
                          agentLabel(run.actor.agent) === run.actor.agent
                            ? words.feed.asTitle
                            : run.actor.agent
                        }
                      >
                        {words.feed.as(shownAgent(run.actor.agent, words.people.anAgent))}
                      </span>
                    )}
                    {run.actor.via !== null && (
                      <span className="sc-feed-agent" title={words.feed.viaTitle}>
                        {words.feed.via(run.actor.via)}
                      </span>
                    )}
                  </span>
                  <ol className="sc-feed-run-list">
                    {run.events.map((event) => {
                      const href = props.href?.(event);
                      const said = describeEvent(event, words);
                      return (
                        <li key={event.id} className="sc-feed-item">
                          <time
                            className="sc-time sc-feed-clock"
                            dateTime={event.createdAt}
                            title={formatInstant(event.createdAt, tag)}
                          >
                            {formatClock(event.createdAt, tag)}
                          </time>
                          <span className="sc-feed-words">
                            {href === undefined ? said : <a href={href}>{said}</a>}
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </section>
      <ShowMore rest={step.rest} onMore={onMore} busy={reading} />
    </>
  );
}
