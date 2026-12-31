import type { ReactNode } from "react";
import {
  HOSTED_MACHINE,
  type RestAgentHosting,
  type RestAgentPlace,
  type RestHosting,
  worksInCloud,
} from "../agent-hosting.js";
import { type Messages, useWords } from "../i18n/index.js";
import type { RestProductSignIn } from "../product-sign-in.js";
import type { RestAgent, RestAgentRunner } from "../schemas.js";
import { Badge, Callout, shownName, Time } from "./ui.js";

// An agent account that runs at the console (ADR-0380), as its pages say it: how it stands
// there, for whoever supervises it, and that the console runs accounts at all, for whoever
// administers it.

/** Whether an account of this driver may run at the console: its product works at its provider. */
export const runsWithoutMachine = worksInCloud;

/** The machine an account's runner is on, by its name; nothing for one at the console, or never heard of. */
const machineOf = (runner: Pick<RestAgentRunner, "machine"> | null): string | undefined =>
  runner?.machine === null || runner?.machine === undefined
    ? undefined
    : runner.machine.os === HOSTED_MACHINE.os
      ? undefined
      : runner.machine.name;

/**
 * Where an account works, in a few words (ADR-0391): its machine by name, or its product's
 * cloud and where its runner is. Nothing while nobody knows, and to whoever does not read it.
 */
export function placeWords(
  words: Messages["agents"]["place"],
  agent: Pick<RestAgent, "place" | "runner">,
): string | undefined {
  const { place } = agent;
  const machine = machineOf(agent.runner);
  if (place === undefined) {
    return undefined;
  }
  if (place.works === "machine") {
    return place.runner === "console" ? undefined : machine;
  }
  return place.runner === "console"
    ? words.byConsole
    : machine === undefined
      ? words.cloud
      : words.fromMachine(machine);
}

export interface AgentAwayProps {
  readonly place: RestAgentPlace;
  readonly runner: RestAgentRunner | null;
  /** The product's driver, by the account's settings. */
  readonly driver: string;
  /** How it stands at the console; left out while it is not read. */
  readonly hosting: RestAgentHosting | undefined;
  /** The sign-in the console keeps of its product; `null` for none, and left out while it is not read. */
  readonly signIn: RestProductSignIn | null | undefined;
  /** Where its settings are, for what is to be done about any of it. */
  readonly settingsHref: string;
}

/**
 * How an account stands that works in its product's cloud (ADR-0391), in the place of a machine's
 * figures: how its runner stands, its product's sign-in with its end, how many messages were not
 * handed over yet, and the way to its conversation at the product's page. What nobody said is
 * said as not known.
 */
export function AgentAway(props: AgentAwayProps): ReactNode {
  const all = useWords();
  const words = all.agents.place;
  const signInWords = all.agents.page.settings.signIn;
  const { place, runner, signIn, hosting } = props;
  const machine = machineOf(runner);
  const waiting = runner === null ? undefined : Math.max(0, runner.latest - runner.delivered);
  const signedIn = (): ReactNode => {
    if (place.runner !== "console") {
      return runner?.signIn === undefined ? (
        all.common.notKnown
      ) : (
        <>
          {signInWords.until} <Time iso={runner.signIn.endsAt} precision="day" />
        </>
      );
    }
    if (signIn === undefined) {
      return all.common.notKnown;
    }
    if (signIn === null) {
      return <a href={props.settingsHref}>{words.noSignIn}</a>;
    }
    if (signIn.standing !== "good") {
      return <a href={props.settingsHref}>{words.signInOut}</a>;
    }
    return (
      <>
        {signInWords.linked(shownName(signIn.linkedBy, all.people.removed))}{" "}
        {signIn.endsAt === null ? (
          words.endNotKnown
        ) : (
          <>
            {signInWords.until} <Time iso={signIn.endsAt} precision="day" />
          </>
        )}
      </>
    );
  };
  const facts: readonly (readonly [string, ReactNode])[] = [
    [
      words.runner,
      place.runner === "console" ? (
        hosting === undefined ? (
          all.common.notKnown
        ) : (
          <AgentHostingLine key="runner" hosting={hosting} driver={props.driver} />
        )
      ) : machine === undefined ? (
        words.onMachine
      ) : (
        machine
      ),
    ],
    [words.signIn, signedIn()],
    [
      words.held,
      waiting === undefined
        ? all.common.notKnown
        : waiting === 0
          ? words.noneHeld
          : words.waiting(waiting),
    ],
    [
      words.session,
      place.session === null ? (
        all.common.notKnown
      ) : (
        <a key="session" href={place.session} target="_blank" rel="noopener noreferrer">
          {words.openSession}
        </a>
      ),
    ],
  ];
  return (
    <dl className="sc-person-facts sc-agent-runner-facts sc-agent-away">
      {facts.map(([name, value]) => (
        <div key={name} className="sc-person-fact">
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * How an account that is to run at the console stands there, in one line: that it runs, that it
 * rests with nothing to do, or what it waits for, its turn among everybody's with since when.
 * `driver` is the one chosen on the page, which may not be the one that is kept yet.
 */
export function AgentHostingLine(props: {
  readonly hosting: RestAgentHosting;
  readonly driver: string;
}): ReactNode {
  const words = useWords().agents.page.settings.runs.hosting;
  const { hosting, driver } = props;
  const waits: Readonly<Record<string, string>> = words.waits;
  if (!runsWithoutMachine(driver)) {
    return words.waits.driver;
  }
  if (!hosting.hosted) {
    return words.chosen;
  }
  if (!hosting.up) {
    return words.down;
  }
  if (hosting.waits !== null) {
    return Object.hasOwn(waits, hosting.waits) ? waits[hosting.waits] : words.waits.start;
  }
  if (hosting.queuedAt !== null) {
    return (
      <span>
        {words.queued} <Time iso={hosting.queuedAt} precision="clock" />
      </span>
    );
  }
  return hosting.restingAt === null ? words.runs : words.rests;
}

/**
 * What an administrator reads of the accounts the console runs itself: how many, how many of
 * them wait for something, since when what runs them is there, and that nothing runs them where
 * it is gone. Nothing where the console never ran any and no account is to run there.
 */
export function HostingSection(props: { readonly hosting: RestHosting }) {
  const words = useWords().agents.accounts.hosting;
  const { hosting } = props;
  if (!hosting.up && hosting.accounts === 0 && hosting.heardAt === null) {
    return null;
  }
  const { since } = hosting;
  return (
    <section className="sc-people-group" aria-label={words.title}>
      <h2 className="sc-section-title">
        {words.title}
        <Badge kind="count">{hosting.accounts}</Badge>
      </h2>
      {hosting.up ? (
        <>
          <p className="sc-lead">
            {hosting.waiting === 0 ? words.up : words.waiting(hosting.waiting)}
          </p>
          <p className="sc-note">
            {since === undefined || since === null ? (
              words.sinceNotKnown
            ) : (
              <>
                {words.since} <Time iso={since} />
              </>
            )}
          </p>
        </>
      ) : (
        <Callout tone={hosting.accounts === 0 ? "warning" : "danger"}>
          {hosting.accounts === 0 ? words.downWithNone : words.down}
          {hosting.heardAt !== null && (
            <>
              {" "}
              {words.lastHeard} <Time iso={hosting.heardAt} />
            </>
          )}
        </Callout>
      )}
    </section>
  );
}
