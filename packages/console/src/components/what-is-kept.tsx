import { type ReactNode, useEffect } from "react";
import { useWords } from "../i18n/index.js";
import { KEPT_FIGURES, type KeptFate, type KeptRow } from "../what-is-kept.js";
import { outsideHref } from "../workspace-lines.js";
import { Icon } from "./icon.js";

// What the console keeps (ADR-0347): of a person, of an agent account and of whoever writes
// where one reads without being a member, who reads it, for how long, and how it is removed,
// said to whoever is asked to sign in before they do and to every member after. Few read such a
// page through: the answers most come for stand first, a line each, and below them a thing is
// found by its name, with what there is of it in a few words and, beside it, for how long or by
// whom. The console's own words, each of what the code does, with the figures read from where
// the code keeps them, and with them what the installation adds of its own, a contact and a
// policy, where it says any. Takes its data as props and nothing from the network.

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

/** The groups that are led to from the top of the page, each by the name in its address. */
type Group = "person" | "agent" | "readers" | "removal" | "outside" | "operated";

/** The address of a group within the page, which a link from elsewhere may name too (`useGroupNamed`). */
const idOf = (group: Group): string => `kept-${group}`;

/**
 * Goes to the group the page's address names as it opens: the browser looked for it before the
 * page was drawn, and found nothing to go to.
 */
function useGroupNamed(): void {
  useEffect(() => {
    const named = window.location.hash.slice(1);
    if (named !== "") {
      document.getElementById(named)?.scrollIntoView();
    }
  }, []);
}

/** A group of the page, in a pane of its own. */
function Pane(props: {
  readonly title: string;
  readonly note?: string | undefined;
  readonly id?: string | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section className="sc-panel" id={props.id} aria-label={props.title}>
      <h2 className="sc-section-title">{props.title}</h2>
      {props.note !== undefined && <p className="sc-note sc-kept-about">{props.note}</p>}
      {props.children}
    </section>
  );
}

/** Answers of a sentence each, under their names. */
function Lines(props: {
  readonly lines: readonly { readonly name: string; readonly says: ReactNode }[];
}) {
  return (
    <dl className="sc-divided sc-kept-rows">
      {props.lines.map((line) => (
        <div key={line.name} className="sc-kept-line">
          <dt className="sc-name">{line.name}</dt>
          <dd>{line.says}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * What there is, to be looked up in: each thing by its name, with what it is made of on one
 * line, what a list cannot say under that, and, where the group has a word for it, what is said
 * beside every row of it.
 */
function Rows(props: { readonly rows: readonly KeptRow[]; readonly beside?: string | undefined }) {
  const words = useWords().kept;
  const { beside } = props;
  return (
    <>
      {beside !== undefined && (
        <div className="sc-kept-row sc-kept-heads sc-eyebrow" aria-hidden="true">
          <span className="sc-kept-what">{words.holds}</span>
          <span>{beside}</span>
        </div>
      )}
      <dl className="sc-divided sc-kept-rows">
        {props.rows.map((row) => (
          <div key={row.name} className={beside === undefined ? "sc-kept-line" : "sc-kept-row"}>
            <dt className="sc-name">{row.name}</dt>
            <dd>
              <ul className="sc-kept-things">
                {row.things.map((thing, at) => (
                  <li key={thing}>
                    {thing}
                    {at < row.things.length - 1 && <span aria-hidden="true">{"\u00a0· "}</span>}
                  </li>
                ))}
              </ul>
              {row.note !== undefined && <p className="sc-note">{row.note}</p>}
            </dd>
            {beside !== undefined && row.beside !== undefined && (
              <dd className="sc-note">
                <span className="sc-kept-label sc-eyebrow">{beside}</span> {row.beside}
              </dd>
            )}
          </div>
        ))}
      </dl>
    </>
  );
}

const FATE_ICONS = { goes: "trash", stays: "bookmark", beyond: "external-link" } as const;

/**
 * What a removal takes, what it leaves, and what it does not reach: a card each, side by side. The
 * page of what is kept shows them, and a member's row before they are erased.
 */
export function Fates(props: {
  readonly lists: Readonly<Partial<Record<keyof typeof FATE_ICONS, KeptFate>>>;
}) {
  const cards = (["goes", "stays", "beyond"] as const).flatMap((fate) => {
    const list = props.lists[fate];
    return list === undefined ? [] : [[FATE_ICONS[fate], list] as const];
  });
  return (
    <div className="sc-kept-fates">
      {cards.map(([icon, list]) => (
        <section key={list.name} className="sc-sheet sc-sheet-large sc-kept-fate">
          <div className="sc-kept-fate-head">
            <Icon name={icon} size="sm" />
            <h3 className="sc-subtitle">{list.name}</h3>
            {list.note !== undefined && <p className="sc-note">{list.note}</p>}
          </div>
          <ul className="sc-divided sc-small sc-kept-fate-things">
            {list.things.map((thing) => (
              <li key={thing}>{thing}</li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

export function WhatIsKept(props: WhatIsKeptProps) {
  const words = useWords().kept;
  useGroupNamed();
  const contact = props.contact ?? null;
  const policy = outsideHref(props.policyLink);
  const several = props.operated === true;
  const { glance, person, agent, readers, removal, outside, operated } = words;
  const groups: readonly (readonly [Group, string])[] = [
    ["person", person.title],
    ["agent", agent.title],
    ["readers", readers.title],
    ["removal", removal.title],
    ["outside", outside.title],
    ...(several ? [["operated", operated.title] as const] : []),
  ];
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
      <nav className="sc-subtabs sc-kept-ways" aria-label={words.ways}>
        {groups.map(([group, title]) => (
          <a key={group} className="sc-tab" href={`#${idOf(group)}`}>
            {title}
          </a>
        ))}
      </nav>
      <Pane title={glance.title}>
        <Lines
          lines={[
            glance.holds,
            glance.readers,
            glance.leaves,
            { name: glance.time.name, says: glance.time.says(KEPT_FIGURES) },
            {
              name: glance.removal.name,
              says: (
                <>
                  {glance.removal.says(KEPT_FIGURES)}{" "}
                  <a href={`#${idOf("outside")}`}>{glance.removal.outside}</a>
                </>
              ),
            },
            ...(contact === null ? [] : [{ name: glance.contact, says: contact }]),
            ...(policy === undefined
              ? []
              : [
                  {
                    name: glance.policy,
                    says: (
                      <a href={policy} target="_blank" rel="noopener noreferrer">
                        {policy}
                      </a>
                    ),
                  },
                ]),
          ]}
        />
      </Pane>
      <Pane title={person.title} id={idOf("person")}>
        <Rows rows={person.rows(KEPT_FIGURES)} beside={words.lasts} />
      </Pane>
      <Pane title={agent.title} id={idOf("agent")} note={agent.note}>
        <Rows rows={agent.rows(KEPT_FIGURES)} beside={words.readBy} />
      </Pane>
      <Pane title={readers.title} id={idOf("readers")}>
        <Rows rows={readers.rows} />
      </Pane>
      <Pane title={removal.title} id={idOf("removal")}>
        <Lines
          lines={[
            removal.ask,
            removal.leaving,
            { name: removal.erased.name, says: removal.erased.says(KEPT_FIGURES) },
          ]}
        />
        <Fates lists={removal.lists} />
      </Pane>
      <Pane title={outside.title} id={idOf("outside")} note={outside.note}>
        <Rows
          rows={[
            ...outside.rows(KEPT_FIGURES),
            {
              name: outside.removal.name,
              things: [contact === null ? outside.removal.askNobodyNamed : outside.removal.ask],
              note: outside.removal.done,
            },
          ]}
        />
        <Fates lists={outside.lists} />
      </Pane>
      {several && (
        <Pane title={operated.title} id={idOf("operated")}>
          <Rows rows={operated.rows(KEPT_FIGURES)} />
        </Pane>
      )}
    </>
  );
}
