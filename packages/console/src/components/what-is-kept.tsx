import type { ReactNode } from "react";
import { useWords } from "../i18n/index.js";
import {
  ENDED_TOKEN_DAYS,
  ERASURE_WAIT_DAYS,
  INVITATION_KEPT_DAYS,
  MAX_OUTSIDERS_KEPT,
  MAX_SAID_BEFORE,
  REMOVED_WRITER_DAYS,
  TRANSCRIPT_CONSOLE_DAYS,
  TRANSCRIPT_READ_DAYS,
  WORKSPACE_CLOSED_DAYS,
} from "../limits.js";
import { NOTIFICATIONS_KEPT_DAYS } from "../notifications.js";
import { LINK_FAILED_HOURS, LINK_KEPT_MINUTES } from "../product-sign-in.js";
import { outsideHref } from "../workspace-lines.js";

// What the console keeps (ADR-0347): of a person, of an agent account and of whoever writes
// where one reads without being a member, who reads it, for how long, and how it is removed,
// said to whoever is asked to sign in before they do and to every member after. The console's own
// sentences, each of what the code does, with the figures read from where the code keeps them;
// under them what the installation adds of its own, a contact and a policy, where it says any.
// Takes its data as props and nothing from the network.

export interface WhatIsKeptProps {
  /** Whom to ask about it, as the installation says, in a line; nothing where it names nobody. */
  readonly contact?: string | null | undefined;
  /** The address of the installation's own policy, shown as a link where it is one over `https`. */
  readonly policyLink?: string | null | undefined;
  /** Whether the workspace is one of several an operator looks after (ADR-0368): what they see of it is said then. */
  readonly operated?: boolean | undefined;
  /**
   * The way on for whoever reads the page before signing in: the address of the sign-in page and
   * the workspace's name, drawn as a link above the title. Left out for a member, whose pages
   * are around this one.
   */
  readonly signIn?: { readonly href: string; readonly workspace: string } | undefined;
}

interface Row {
  readonly name: string;
  readonly says: ReactNode;
}

/** A group of what is said, each sentence under its name, in a pane of its own. */
function Kept(props: { readonly title: string; readonly rows: readonly Row[] }) {
  return (
    <section className="sc-panel" aria-label={props.title}>
      <h2 className="sc-section-title">{props.title}</h2>
      <dl className="sc-facts sc-facts-plain">
        {props.rows.map((row) => (
          <div key={row.name}>
            <dt>{row.name}</dt>
            <dd>{row.says}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function WhatIsKept(props: WhatIsKeptProps) {
  const words = useWords().kept;
  const contact = props.contact ?? null;
  const policy = outsideHref(props.policyLink);
  const { person, agent, outside, operated, time, removal } = words;
  return (
    <>
      {props.signIn !== undefined && (
        <p className="sc-doc-crumbs">
          <a href={props.signIn.href}>{words.signIn(props.signIn.workspace)}</a>
        </p>
      )}
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
      </div>
      <p className="sc-lead">{words.lead}</p>
      <Kept
        title={person.title}
        rows={[
          ...person.rows,
          {
            name: person.links.name,
            says: person.links.says(LINK_KEPT_MINUTES, LINK_FAILED_HOURS),
          },
          person.log,
        ]}
      />
      <Kept
        title={agent.title}
        rows={[
          agent.account,
          agent.standing,
          agent.setup,
          agent.machine,
          agent.hosted,
          agent.signIns,
          agent.elsewhere,
          {
            name: agent.transcript.name,
            says: agent.transcript.says(TRANSCRIPT_READ_DAYS, TRANSCRIPT_CONSOLE_DAYS),
          },
          agent.secrets,
        ]}
      />
      <Kept
        title={outside.title}
        rows={[
          outside.who,
          { name: outside.kept.name, says: outside.kept.says(MAX_SAID_BEFORE) },
          outside.beside,
          outside.goes,
          {
            name: outside.readers.name,
            says: outside.readers.says(TRANSCRIPT_READ_DAYS, TRANSCRIPT_CONSOLE_DAYS),
          },
          { name: outside.time.name, says: outside.time.says(MAX_OUTSIDERS_KEPT) },
          { name: outside.removal.name, says: outside.removal.says(REMOVED_WRITER_DAYS) },
        ]}
      />
      <Kept title={words.readers.title} rows={words.readers.rows} />
      {props.operated === true && (
        <Kept
          title={operated.title}
          rows={[
            ...operated.rows,
            { name: operated.closed.name, says: operated.closed.says(WORKSPACE_CLOSED_DAYS) },
            { name: operated.invited.name, says: operated.invited.says(INVITATION_KEPT_DAYS) },
          ]}
        />
      )}
      <Kept
        title={time.title}
        rows={[
          time.board,
          {
            name: time.notifications.name,
            says: time.notifications.says(NOTIFICATIONS_KEPT_DAYS),
          },
          { name: time.signIns.name, says: time.signIns.says(ENDED_TOKEN_DAYS) },
          time.transcripts,
          time.log,
        ]}
      />
      <Kept
        title={removal.title}
        rows={[
          removal.leaving,
          { name: removal.erased.name, says: removal.erased.says(ERASURE_WAIT_DAYS) },
        ]}
      />
      {(contact !== null || policy !== undefined) && (
        <Kept
          title={words.own.title}
          rows={[
            ...(contact === null ? [] : [{ name: words.own.contact, says: contact }]),
            ...(policy === undefined
              ? []
              : [
                  {
                    name: words.own.policy,
                    says: (
                      <a href={policy} target="_blank" rel="noopener noreferrer">
                        {policy}
                      </a>
                    ),
                  },
                ]),
          ]}
        />
      )}
    </>
  );
}
