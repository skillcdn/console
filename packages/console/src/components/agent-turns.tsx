import { useState } from "react";
import {
  TURN_PERIODS,
  type TurnPeriod,
  type TurnsRead,
  turnDays,
  turnFigures,
  wakersOf,
} from "../agent-turns.js";
import { formatDay } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import type { RestAgentTurn } from "../schemas.js";
import { clockOf } from "./agent-page.js";
import { Chart, FigureTable, ShareBar, Stat, Stats } from "./charts.js";
import { PAGE_SIZE, ShowMore } from "./paged.js";
import { Badge, EmptyState, formatBytes, Time } from "./ui.js";

// Where an agent account's turns went and how large its conversation is, on its page
// (ADR-0233, ADR-0236): the figures `console agent turns` prints, drawn with the console's
// charts. Nothing a turn said is read for it: kinds, counts, moments and sizes alone.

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

/** How long a turn ran, from its first event to its last. */
const tookOf = (turn: Pick<RestAgentTurn, "begun" | "last">): number =>
  Math.max(0, Date.parse(turn.last) - Date.parse(turn.begun)) / 1000;

/** A turn's name in its row: when it began, what began it, and how it ended where it did not complete. */
function TurnName(props: { readonly turn: RestAgentTurn }) {
  const words = useWords().agents.page.turns;
  const { turn } = props;
  return (
    <>
      <Time iso={turn.begun} precision="clock" against={turn.begun} />{" "}
      <span className="sc-fine">
        {wakersOf(turn)
          .map((waker) => words.wakers[waker])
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
            {words.ends[turn.how]}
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
}

/**
 * An account's turns over a stretch: the few figures first, how many turns, how many called no
 * tool, what they read and how large the conversation is now, each with its run; the turns
 * step by step as stacked columns, those that called no tool on those that called one, beside
 * what began them as one whole in its parts; the conversation's size turn by turn; and the
 * turns themselves under their days, a row each with the day's sums at its foot.
 */
export function AgentTurnsView(props: AgentTurnsViewProps) {
  const words = useWords().agents.page.turns;
  const { tag } = useLanguage();
  const { read, period, now } = props;
  const [shown, setShown] = useState(PAGE_SIZE);
  const figures = turnFigures(read.items, period, now);
  const { conversation } = read;
  const count = (value: number): string => value.toLocaleString(tag);
  const short = (value: number): string =>
    value.toLocaleString(tag, { notation: "compact", maximumSignificantDigits: 3 });
  const share = (part: number, whole: number): string =>
    (whole === 0 ? 0 : part / whole).toLocaleString(tag, {
      style: "percent",
      maximumFractionDigits: 0,
    });
  // The turns of the stretch the oldest first, as the charts read them from the left.
  const oldestFirst = [...read.items].reverse();
  const notes = [
    ...(Date.parse(read.since) > Date.parse(props.asked) ? [words.reach] : []),
    ...(read.cut ? [words.cut(count(read.items.length))] : []),
    ...(figures.read !== undefined && figures.counted < figures.turns
      ? [words.readOf(count(figures.counted), count(figures.turns))]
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
        label={words.idle}
        value={`${count(figures.idle)} · ${share(figures.idle, figures.turns)}`}
        trend={figures.steps.map((step) => step.idle)}
      />
      {figures.read !== undefined && (
        <Stat
          label={words.read}
          value={short(figures.read)}
          trend={figures.steps.map((step) => step.read)}
        />
      )}
      {conversation !== null && (
        <Stat
          label={words.conversation}
          value={formatBytes(conversation.size)}
          trend={[...oldestFirst.map((turn) => turn.size), conversation.size]}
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
                values: figures.steps.map((step) => step.turns - step.idle),
              },
              { name: words.idleSeries, values: figures.steps.map((step) => step.idle) },
            ]}
          />
        </section>
        <section className="sc-panel sc-agent-turns-panel" aria-label={words.began}>
          <h2 className="sc-section-title">{words.began}</h2>
          <ShareBar
            label={words.began}
            language={tag}
            parts={figures.wakers.map((one) => ({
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
              values: [one.turns, one.idle, one.read],
            }))}
          />
        </section>
      </div>
      <section className="sc-panel sc-agent-turns-panel" aria-label={words.size}>
        <h2 className="sc-section-title">{words.size}</h2>
        {conversation !== null && (
          <p className="sc-muted">
            {words.since[conversation.from]} <Time iso={conversation.since} precision="clock" />
            {" · "}
            {words.sessions(conversation.sessions)}
          </p>
        )}
        <Chart
          title={words.size}
          kind="line"
          language={tag}
          points={oldestFirst.map(momentOf)}
          series={[{ name: words.sizeSeries, values: oldestFirst.map((turn) => turn.size) }]}
          format={formatBytes}
        />
      </section>
      <section className="sc-panel" aria-label={words.list}>
        <h2 className="sc-section-title">{words.list}</h2>
        <div className="sc-agent-turns-days">
          {days.map((day, at) => (
            <div key={day.day} className="sc-agent-turns-day">
              <div className="sc-agent-turns-day-head">
                <h3 className="sc-subtitle">{formatDay(day.day, tag, now)}</h3>
                <span className="sc-muted">{words.day(day.turns, day.idle)}</span>
              </div>
              <FigureTable
                caption={`${formatDay(day.day, tag, now)}: ${words.day(day.turns, day.idle)}`}
                language={tag}
                // The days' tables share their columns: the first day's heads stand for all.
                columnsShown={at === 0}
                columns={[
                  words.columns.began,
                  words.columns.took,
                  words.columns.tools,
                  words.columns.subagentTools,
                  words.columns.size,
                  words.columns.read,
                ]}
                rows={day.shownItems.map((turn) => ({
                  id: `${turn.session}:${turn.n}`,
                  label: <TurnName turn={turn} />,
                  values: [
                    clockOf(tookOf(turn)),
                    turn.tools,
                    turn.subagentTools,
                    formatBytes(turn.size),
                    turn.read ?? undefined,
                  ],
                }))}
                foot={{
                  label: words.total,
                  values: [
                    clockOf(day.items.reduce((sum, turn) => sum + tookOf(turn), 0)),
                    day.tools,
                    day.subagentTools,
                    undefined,
                    day.read,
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
