import type { ReactNode } from "react";
import type { HostedDriver, RestAgentHosting, RestHosting } from "../agent-hosting.js";
import { HOSTED_DRIVERS } from "../agent-hosting.js";
import { useWords } from "../i18n/index.js";
import { Badge, Callout, Time } from "./ui.js";

// An agent account that runs at the console (ADR-0380), as its pages say it: how it stands
// there, for whoever supervises it, and that the console runs accounts at all, for whoever
// administers it.

/** Whether an account of this driver may run at the console: its product works at its provider. */
export const runsWithoutMachine = (driver: string): driver is HostedDriver =>
  (HOSTED_DRIVERS as readonly string[]).includes(driver);

/**
 * How an account that is to run at the console stands there, in one line: that it runs, that it
 * rests with nothing to do, or what it waits for. `driver` is the one chosen on the page, which
 * may not be the one that is kept yet.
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
  return hosting.restingAt === null ? words.runs : words.rests;
}

/**
 * What an administrator reads of the accounts the console runs itself: how many, how many of
 * them wait for something, and that nothing runs them where the role is gone. Nothing where the
 * console runs none and no account is to run there.
 */
export function HostingSection(props: { readonly hosting: RestHosting }) {
  const words = useWords().agents.accounts.hosting;
  const { hosting } = props;
  if (!hosting.up && hosting.accounts === 0) {
    return null;
  }
  return (
    <section className="sc-people-group" aria-label={words.title}>
      <h2 className="sc-section-title">
        {words.title}
        <Badge kind="count">{hosting.accounts}</Badge>
      </h2>
      {hosting.up ? (
        <p className="sc-lead">
          {hosting.waiting === 0 ? words.up : words.waiting(hosting.waiting)}
        </p>
      ) : (
        <Callout tone="danger">
          {words.down}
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
