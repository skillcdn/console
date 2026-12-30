import { useEffect, useState } from "react";
import type { ShownWork } from "../agent-state.js";
import {
  agentsBehind,
  callsOf,
  contextOf,
  endedUnheard,
  newestGoesOn,
  partlySaid,
  subagentCallsOf,
  TURN_PERIODS,
  type TurnPeriod,
  type TurnsRead,
  turnDays,
  turnFigures,
  turnUntil,
  wakerShares,
  wakersOf,
  workedTime,
} from "../agent-turns.js";
import { formatDay } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import type { RestAgentTurn } from "../schemas.js";
import { clockOf } from "./agent-page.js";
import { Chart, FigureTable, ShareBar, Stat, Stats } from "./charts.js";
import { useClock } from "./clock.js";
import { PAGE_SIZE, ShowMore } from "./paged.js";
import { Badge, EmptyState, Time } from "./ui.js";

// Where an agent account's turns went and what they cost in tokens, on its page (ADR-0233,
// ADR-0236, ADR-0265): the figures `console agent turns` prints, drawn with the console's
// charts. Nothing a turn said is read for it: kinds, counts and moments alone.

/**
 * The stretches a reader of an account's turns is offered: the last 30 days to an administrator
 * alone, who reads that far back (ADR-0230); anyone else reads a week.
 */
export function turnPeriodsFor(administrator: boolean): readonly TurnPeriod[] {
  return administrator ? TURN_PERIODS : TURN_PERIODS.filter((period) => period !== "month");
}

/** The stretch an account's turns are read over: a chip each, the one chosen filled. */
export function TurnPeriodPicker(props: {
  readonly period: TurnPeriod;
  /** The stretches offered; all of them where left out. */
  readonly periods?: readonly TurnPeriod[] | undefined;
  readonly onPeriod: (period: TurnPeriod) => void;
}) {
  const words = useWords().agents.page.turns;
  return (
    <fieldset className="sc-toggle-chips" aria-label={words.periodsLabel}>
      {(props.periods ?? TURN_PERIODS).map((period) => (
        <label key={period} className="sc-toggle-chip">
          <input
            type="radio"
            name="turn-period"
            checked={period === props.period}
            onChange={() => props.onPeriod(period)}
          />
          {words.periods[period]}
        </label>
      ))}
    </fieldset>
  );
}

/**
 * The moment what goes on in turns read at one goes on to: now, turning with the page's clock,
 * and once it is over the last moment it was seen to, until the turns are read again. Nothing
 * for what did not go on since they were read.
 */
function useGoesOnTo(goesOn: boolean, readAt: Date, at: number | undefined): number | undefined {
  const [seen, setSeen] = useState<{ readonly readAt: Date; readonly to: number }>();
  const now = useClock(goesOn ? at : 0);
  useEffect(() => {
    if (goesOn) {
      setSeen({ readAt, to: now });
    }
  }, [goesOn, readAt, now]);
  return goesOn ? now : seen?.readAt === readAt ? seen.to : undefined;
}

/** A turn's name in its row: when it began, what began it, and how it ended where it did not complete. */
function TurnName(props: { readonly turn: RestAgentTurn }) {
  const words = useWords().agents.page.turns;
  const { turn } = props;
  return (
    <>
      <Time iso={turn.begun} precision="clock" against={turn.begun} />{" "}
      <span className="sc-fine">
        {wakersOf(turn)
          .map((waker) =>
            [words.wakers[waker], ...(waker === "agent" ? agentsBehind(turn) : [])].join(" "),
          )
          .join(", ")}
      </span>
      {turn.how !== "completed" && (
        <>
          {" "}
          <Badge
            tone={
              turn.how === "failed" ? "danger" : turn.how === "under_way" ? "accent" : "neutral"
            }
            live={turn.how === "under_way"}
          >
            {words.ends[endedUnheard(turn) ? "unheard" : turn.how]}
          </Badge>
        </>
      )}
    </>
  );
}

export interface AgentTurnsViewProps {
  readonly read: TurnsRead;
  readonly period: TurnPeriod;
  /** When the stretch was read: its last step is the hour or the day this falls in. */
  readonly now: Date;
  /** Where the stretch was asked from; the console answers a later moment where its reader reads less far back. */
  readonly asked: string;
  /** Whether the page shows the account's usage above them, which the time at work is not. */
  readonly usageShown?: boolean | undefined;
  /**
   * What the account is at now, as the head of the page says it: a turn under way is counted up
   * to now while it is said here, and up to the last that was heard of it where it is not.
   */
  readonly work?: ShownWork | undefined;
  /** The moment what is under way is counted up to; the page's own clock, where none is given. */
  readonly at?: number | undefined;
}

/**
 * An account's turns over a stretch: the few figures first, how many turns, how long it was at
 * work and of how much of the stretch (ADR-0332), how many called no tool, the tokens they
 * read, how much of that from the product's cache, the tokens they wrote and the context now,
 * each with its run, and under them of how many turns a sum is where it is
 * not of all; the turns step by step as stacked columns, those that called no tool on those
 * that called one, beside what began them as one whole in its parts; the context turn by turn;
 * and the turns themselves under their days, a row each with the day's sums at its foot. A
 * count of tokens is written short from ten thousand on, as its magnitude is read, and whole
 * under that: the command prints each whole.
 */
export function AgentTurnsView(props: AgentTurnsViewProps) {
  const all = useWords();
  const page = all.agents.page;
  const words = page.turns;
  const { notKnown } = all.common;
  const { tag } = useLanguage();
  const { read, period, now } = props;
  const [shown, setShown] = useState(PAGE_SIZE);
  const figures = turnFigures(read.items, period, now);
  const seenTo = useGoesOnTo(newestGoesOn(read.items, now, props.work), now, props.at);
  const goesOnTo = props.work === undefined ? undefined : seenTo;
  const time = workedTime(read, period, now, goesOnTo);
  /** How long a turn ran, in seconds, from its first event to where it is counted to; nothing where nobody heard it end. */
  const tookOf = (turn: RestAgentTurn): number | undefined =>
    endedUnheard(turn)
      ? undefined
      : Math.max(0, turnUntil(turn, goesOnTo) - Date.parse(turn.begun)) / 1000;
  /** A time in hours and minutes; in hours alone from ten on, where the minutes say nothing. */
  const hours = (ms: number): string => {
    const minutes = Math.round(ms / 60_000);
    const whole = minutes < 600 ? minutes : Math.round(minutes / 60) * 60;
    return page.work.length(0, Math.floor(whole / 60), whole % 60);
  };
  const { conversation } = read;
  const count = (value: number): string => value.toLocaleString(tag);
  const short = (value: number): string =>
    value < 10_000
      ? count(value)
      : value.toLocaleString(tag, { notation: "compact", maximumSignificantDigits: 3 });
  const percent = (value: number): string =>
    value.toLocaleString(tag, { style: "percent", maximumFractionDigits: 0 });
  const share = (part: number, whole: number): string => percent(whole === 0 ? 0 : part / whole);
  /** Whether a turn is over: what nobody said of it by then is not known, and before that not yet. */
  const isOver = (turn: RestAgentTurn): boolean => turn.how !== "under_way";
  /**
   * What is said in a cell of a figure nobody said (ADR-0391): that it is not known, or
   * nothing yet, of turns that are all under way still.
   */
  const unsaid = (turns: readonly RestAgentTurn[]): string | undefined =>
    turns.some(isOver) ? notKnown : undefined;
  /** A count of tokens in a table's cell. */
  const tokens = (
    value: number | null | undefined,
    of: readonly RestAgentTurn[],
  ): string | undefined => (value === null || value === undefined ? unsaid(of) : short(value));
  // The turns of the stretch the oldest first, as the charts read them from the left.
  const oldestFirst = [...read.items].reverse();
  // The conversation as the last counted request read it: how large it is now.
  const context = contextOf(conversation);
  const contexts = oldestFirst.flatMap((turn) => (turn.context === null ? [] : [turn.context]));
  const notes = [
    ...(Date.parse(read.since) > Date.parse(props.asked) ? [words.reach] : []),
    ...(read.cut ? [words.cut(count(read.items.length))] : []),
    ...(figures.read !== undefined && figures.counted < figures.turns
      ? [words.countedOf(count(figures.counted), count(figures.turns))]
      : []),
    // The output and the cached share stand alone among the figures, with no turn beside them
    // that said neither: where they are of fewer turns than were counted, of how many each.
    ...(partlySaid(figures)
      ? [
          words.saidOf(
            count(figures.saidWritten),
            count(figures.saidCached),
            count(figures.counted),
          ),
        ]
      : []),
    ...(figures.callsNotKnown > 0
      ? [words.callsNotKnown(count(figures.callsNotKnown), count(figures.turns))]
      : []),
    ...(figures.unheard > 0
      ? [words.endsNotKnown(count(figures.unheard), count(figures.turns))]
      : []),
    ...((time.worked ?? 0) > 0
      ? [[words.atWorkNote, ...(props.usageShown === true ? [words.atWorkNotUsage] : [])].join(" ")]
      : []),
  ];
  const stats = (
    <Stats label={words.figures}>
      <Stat
        label={words.turns}
        value={count(figures.turns)}
        trend={figures.steps.map((step) => step.turns)}
      />
      <Stat
        label={words.atWork(
          time.share === undefined
            ? undefined
            : time.share > 0 && time.share < 0.005
              ? page.settings.runner.use.belowOne
              : percent(time.share),
        )}
        value={time.worked === undefined ? notKnown : hours(time.worked)}
        trend={time.worked === undefined ? undefined : time.steps}
      />
      <Stat
        label={words.idle}
        value={
          figures.turns > 0 && figures.toolsKnown === 0
            ? notKnown
            : `${count(figures.idle)} · ${share(figures.idle, figures.toolsKnown)}`
        }
        trend={
          figures.turns > 0 && figures.toolsKnown === 0
            ? undefined
            : // A step none of whose turns is known to have called one or none has no amount.
              figures.steps.map((step) =>
                step.turns > 0 && step.toolsKnown === 0 ? undefined : step.idle,
              )
        }
      />
      {figures.read === undefined ? (
        // No turn that is over was counted: said, and not left for a reader to miss.
        read.items.some(isOver) && <Stat label={words.read} value={notKnown} />
      ) : (
        <Stat
          label={words.read}
          value={short(figures.read)}
          trend={figures.steps.map((step) => step.read)}
        />
      )}
      {figures.cachedShare !== undefined && (
        <Stat
          label={words.cached}
          value={percent(figures.cachedShare)}
          trend={figures.steps.map((step) => step.cachedShare)}
        />
      )}
      {figures.written !== undefined && (
        <Stat
          label={words.written}
          value={short(figures.written)}
          trend={figures.steps.map((step) => step.written)}
        />
      )}
      {context !== undefined && (
        <Stat
          label={words.context}
          value={short(context)}
          trend={contexts.length === 0 ? [context] : contexts}
        />
      )}
    </Stats>
  );
  const noted = notes.length > 0 && (
    <div className="sc-agent-turns-notes">
      {notes.map((note) => (
        <p key={note} className="sc-note">
          {note}
        </p>
      ))}
    </div>
  );
  if (read.items.length === 0) {
    return (
      <>
        {conversation !== null && stats}
        <EmptyState title={words.empty.title} body={words.empty.body} />
        {noted}
      </>
    );
  }
  const stepNames = figures.steps.map((step) =>
    period === "day"
      ? step.start.toLocaleTimeString(tag, { hour: "numeric" })
      : formatDay(step.key, tag, now),
  );
  const momentOf = (turn: RestAgentTurn): string =>
    new Date(turn.begun).toLocaleString(tag, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  // The days of the turns shown: the newest turns first, as many as asked for, each day's
  // sums of all of its turns whether shown or not.
  let left = shown;
  const days = turnDays(read.items).flatMap((day) => {
    if (left <= 0) {
      return [];
    }
    const items = day.items.slice(0, left);
    left -= items.length;
    return [{ ...day, shownItems: items }];
  });
  return (
    <>
      {stats}
      {noted}
      <div className="sc-agent-turns-pair">
        <section className="sc-panel sc-agent-turns-panel" aria-label={words.bySteps[period]}>
          <h2 className="sc-section-title">{words.bySteps[period]}</h2>
          <Chart
            title={words.bySteps[period]}
            language={tag}
            points={stepNames}
            stacked
            series={[
              {
                name: words.worked,
                values: figures.steps.map((step) => step.toolsKnown - step.idle),
              },
              { name: words.idleSeries, values: figures.steps.map((step) => step.idle) },
              ...(figures.toolsKnown < figures.turns
                ? [
                    {
                      name: words.notKnownSeries,
                      values: figures.steps.map((step) => step.turns - step.toolsKnown),
                      series: -1,
                    },
                  ]
                : []),
            ]}
          />
        </section>
        <section className="sc-panel sc-agent-turns-panel" aria-label={words.began}>
          <h2 className="sc-section-title">{words.began}</h2>
          <ShareBar
            label={words.began}
            language={tag}
            parts={wakerShares(figures.wakers).map((one) => ({
              name: words.wakers[one.waker],
              value: one.turns,
            }))}
          />
          {/* What the turns each thing began came to: where turns that asked nothing come from. */}
          <FigureTable
            caption={words.began}
            language={tag}
            columns={[words.columns.begunBy, words.turns, words.columns.idle, words.columns.read]}
            rows={figures.wakers.map((one) => ({
              id: one.waker,
              label: words.wakers[one.waker],
              values: [
                one.turns,
                one.toolsKnown === 0 ? notKnown : one.idle,
                tokens(one.read, read.items),
              ],
            }))}
          />
        </section>
      </div>
      <section className="sc-panel sc-agent-turns-panel" aria-label={words.contextOver}>
        <h2 className="sc-section-title">{words.contextOver}</h2>
        {conversation !== null && (
          <p className="sc-muted">
            {words.since[conversation.from]} <Time iso={conversation.since} precision="clock" />
            {" · "}
            {words.sessions(conversation.sessions)}
            {context === undefined &&
              ` · ${figures.counted === 0 && read.items.some(isOver) ? words.sizeNotKnown : words.uncountedNow}`}
          </p>
        )}
        <Chart
          title={words.contextOver}
          kind="line"
          language={tag}
          points={oldestFirst.map(momentOf)}
          series={[
            {
              name: words.contextSeries,
              values: oldestFirst.map((turn) => turn.context ?? undefined),
            },
          ]}
          empty={words.uncounted}
        />
      </section>
      <section className="sc-panel" aria-label={words.list}>
        <h2 className="sc-section-title">{words.list}</h2>
        <div className="sc-agent-turns-days">
          {days.map((day, at) => (
            <div key={day.day} className="sc-agent-turns-day">
              <div className="sc-agent-turns-day-head">
                <h3 className="sc-subtitle">{formatDay(day.day, tag, now)}</h3>
                <span className="sc-muted">
                  {words.day(day.turns, day.idle, day.turns - day.toolsKnown)}
                </span>
              </div>
              <FigureTable
                caption={`${formatDay(day.day, tag, now)}: ${words.day(day.turns, day.idle, day.turns - day.toolsKnown)}`}
                language={tag}
                // The days' tables share their columns: the first day's heads stand for all.
                columnsShown={at === 0}
                // What a turn cost stands last, where a phone that has room for no more
                // keeps it beside the turn's name.
                columns={[
                  words.columns.began,
                  words.columns.took,
                  words.columns.tools,
                  words.columns.subagentTools,
                  words.columns.context,
                  words.columns.read,
                  words.columns.written,
                ]}
                rows={day.shownItems.map((turn) => ({
                  id: `${turn.session}:${turn.n}`,
                  label: <TurnName turn={turn} />,
                  values: [
                    tookOf(turn) === undefined ? notKnown : clockOf(tookOf(turn) ?? 0),
                    callsOf(turn) ?? unsaid([turn]),
                    subagentCallsOf(turn) ?? unsaid([turn]),
                    tokens(turn.context, [turn]),
                    tokens(turn.read, [turn]),
                    tokens(turn.written, [turn]),
                  ],
                }))}
                foot={{
                  label: words.total,
                  values: [
                    day.unheard === day.turns
                      ? notKnown
                      : clockOf(day.items.reduce((sum, turn) => sum + (tookOf(turn) ?? 0), 0)),
                    day.tools ?? unsaid(day.items),
                    day.subagentTools ?? unsaid(day.items),
                    undefined,
                    tokens(day.read, day.items),
                    tokens(day.written, day.items),
                  ],
                }}
              />
            </div>
          ))}
        </div>
        <ShowMore
          rest={read.items.length - shown}
          onMore={() => setShown((current) => current + PAGE_SIZE)}
        />
      </section>
    </>
  );
}
