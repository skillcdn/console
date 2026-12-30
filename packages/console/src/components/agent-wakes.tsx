import { type ReactNode, useState } from "react";
import type { RestOwnWake, RestRhythm } from "../api.js";
import { daysOf, isWorkdays } from "../comes-again.js";
import { formatWeekday } from "../dates.js";
import { type Messages, useLanguage, useWords } from "../i18n/index.js";
import type { WakeEnd } from "../vocabulary.js";
import { WAKE_DAYS } from "../vocabulary.js";
import { Badge, Button, Callout, Spinner, Time } from "./ui.js";

type WakeWords = Messages["agents"]["page"]["settings"]["wakes"];

/** How often a wake comes again, in the reader's language: `every weekday at 09:00`. */
export function rhythmSaid(every: RestRhythm, words: WakeWords, language: string): string {
  if (every.hours !== undefined) {
    return words.every.hours(every.hours);
  }
  const at = every.at ?? "00:00";
  if (every.monthDay !== undefined) {
    return words.every.month(every.monthDay, at);
  }
  const days = daysOf(every);
  if (days.length === 0) {
    return words.every.day(at);
  }
  return isWorkdays(every)
    ? words.every.weekday(at)
    : words.every.days(
        days.map((day) => formatWeekday(WAKE_DAYS.indexOf(day) + 1, language)),
        at,
      );
}

const TONES: Readonly<Record<WakeEnd, "neutral" | "success" | "warning" | "danger">> = {
  waiting: "warning",
  completed: "success",
  failed: "danger",
  ended: "warning",
  under_way: "neutral",
};

export interface AgentWakeListProps {
  /** The wakes the account keeps, as the console answered; left out until it did. */
  readonly wakes: readonly RestOwnWake[] | undefined;
  /** Whether the read failed: said in the list's place, apart from an account that keeps none. */
  readonly failed?: boolean | undefined;
  readonly busy?: boolean | undefined;
  /** Takes one away by its name; left out for whoever may not. */
  readonly onRemove?: ((key: string) => void) | undefined;
}

/**
 * What an agent account wakes itself for again and again (ADR-0397), a row each: its name with
 * how the last time went and how often it comes; its words, which are the account's own and
 * shown as text; and under them when it comes next, when it last came, and how many times passed
 * without a wake of their own. How a time went is what became of its turn and no word on the
 * work. Whoever supervises the account takes one away here; keeping one is the account's.
 */
export function AgentWakeList(props: AgentWakeListProps) {
  const words = useWords().agents.page.settings.wakes;
  const { tag } = useLanguage();
  const [asked, setAsked] = useState<string | undefined>(undefined);
  const { wakes, onRemove } = props;
  if (wakes === undefined) {
    return props.failed === true ? (
      <p className="sc-field-hint" role="alert">
        {words.couldNotLoad}
      </p>
    ) : (
      <Spinner label={words.loading} />
    );
  }
  const again = wakes.filter(
    (wake): wake is RestOwnWake & { every: RestRhythm } => wake.every !== undefined,
  );
  if (again.length === 0) {
    return <p className="sc-field-hint">{words.empty}</p>;
  }
  const saidOf = (wake: RestOwnWake): ReactNode => (
    <>
      <span>
        {words.next.before}
        <Time iso={wake.at} precision="week" />
        {words.next.after}
      </span>
      {wake.last !== undefined && (
        <>
          {" · "}
          <span>
            {words.last.before}
            <Time iso={wake.last.at} precision="week" />
            {words.last.after}
          </span>
        </>
      )}
      {wake.passed !== undefined && (
        <>
          {" · "}
          <span>
            {words.passed(wake.passed.times)}
            {words.since.before}
            <Time iso={wake.passed.since} precision="week" />
            {words.since.after}
          </span>
        </>
      )}
    </>
  );
  return (
    <>
      <ul className="sc-agent-jobs sc-divided" aria-label={words.title}>
        {again.map((wake) => {
          const how = wake.last?.how;
          return (
            <li key={wake.key} className="sc-agent-job">
              <div className="sc-agent-job-head">
                <span className="sc-name">{wake.key}</span>
                {how !== null && (
                  <Badge tone={how === undefined ? "neutral" : TONES[how]}>
                    {how === undefined ? words.notYet : words.hows[how]}
                  </Badge>
                )}
                <span className="sc-fine sc-agent-job-every">
                  {rhythmSaid(wake.every, words, tag)}
                </span>
              </div>
              <p className="sc-small sc-agent-wake-text">{wake.text}</p>
              <div className="sc-agent-wake-foot">
                <p className="sc-fine">{saidOf(wake)}</p>
                {onRemove !== undefined &&
                  (asked === wake.key ? (
                    <span className="sc-agent-wake-ways">
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={props.busy}
                        onClick={() => {
                          setAsked(undefined);
                          onRemove(wake.key);
                        }}
                      >
                        {words.removeConfirm}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={props.busy}
                        onClick={() => setAsked(undefined)}
                      >
                        {words.cancel}
                      </Button>
                    </span>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={props.busy}
                      aria-label={words.removeAria(wake.key)}
                      onClick={() => setAsked(wake.key)}
                    >
                      {words.remove}
                    </Button>
                  ))}
              </div>
              {asked === wake.key && <Callout tone="warning">{words.removeWarning}</Callout>}
            </li>
          );
        })}
      </ul>
      <p className="sc-field-hint">{words.intro}</p>
    </>
  );
}
