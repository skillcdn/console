import type { ReactNode } from "react";
import {
  COSTS_ITSELF,
  membersSaid,
  type RestAgentSettings,
  type RestAgentSettingsInput,
  type SettingSaid,
  type SupervisedChange,
  settingsLaid,
  supervisedChangeOf,
  supervisedChanges,
  withMemberIds,
} from "../agent-settings.js";
import type { RestPerson } from "../api.js";
import { type Messages, useWords } from "../i18n/index.js";
import { AskedPanel, mayAnswerCosts } from "./agent-page.js";
import {
  Button,
  Callout,
  Chip,
  PersonChip,
  type PersonShown,
  personAddress,
  personName,
} from "./ui.js";

// What the link of an agent account asks its supervisor to change of its settings (ADR-0418):
// the change its own command was refused, laid on the settings as they stand. The console keeps
// no request, so the page says what would change and not who wants it: anybody writes such a
// link. Nothing of it is applied by opening it.

/** An id as the console writes one. */
const ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** The members a link may name, each by their id, a login or a handle. */
const memberNamed = (named: string, members: readonly PersonShown[]): string | undefined =>
  ID.test(named)
    ? named.toLowerCase()
    : (
        members.find((one) => one.login === named) ??
        members.find((one) => one.handle === named.replace(/^@/, "").toLowerCase())
      )?.id;

/**
 * How what a link asks stands against the settings as they are: to be saved, as the changes it
 * comes to, which are what is shown and what is sent; made already; or not to be, its words being
 * none (`unread`), naming somebody who is not to be found or may not answer for the account
 * (`nobody`), or saying what the settings do not take as they stand (`unfit`).
 */
export function settingsAskedStanding(
  asked: readonly SettingSaid[] | "unread",
  kept: Pick<RestAgentSettings, "settings" | "notRead" | "costMembers">,
  account: string,
  people: readonly RestPerson[],
): readonly SupervisedChange[] | "unread" | "nobody" | "unfit" | "already" {
  if (asked === "unread") {
    return asked;
  }
  const members = [...kept.costMembers, ...people];
  if (asked.flatMap(membersSaid).some((named) => memberNamed(named, members) === undefined)) {
    return "nobody";
  }
  const laid = settingsLaid(
    kept,
    asked.map((one) => withMemberIds(one, (named) => memberNamed(named, members) ?? named)),
  );
  if ("refused" in laid) {
    return "unfit";
  }
  const [before, after] = [kept.settings.costs, laid.settings.costs];
  const may = new Set([
    ...(Array.isArray(before) ? before : []),
    ...mayAnswerCosts(account, people).map((person) => person.id),
  ]);
  if (Array.isArray(after) && after.some((id) => !may.has(id))) {
    return "nobody";
  }
  const changes = supervisedChanges(kept.settings, laid.settings);
  return changes.length === 0 ? "already" : changes;
}

/** What changes, a row a thing: what it is, and from what to what, or who, by the words of the form under it. */
function changeRows(
  changes: readonly SupervisedChange[],
  members: readonly PersonShown[],
  words: Messages["agents"]["page"]["settings"]["runs"],
): readonly (readonly [label: string, said: ReactNode])[] {
  const fromTo = (from: ReactNode, to: ReactNode): ReactNode => (
    <>
      {from} → <strong>{to}</strong>
    </>
  );
  // Name and picture are a member's own to write: what they are addressed by stands beside them,
  // outside the chip, which would cut a long one short.
  const who = (ids: readonly string[]): ReactNode => (
    <>
      {ids.map((id) => {
        const member = members.find((one) => one.id === id);
        return (
          <div key={id}>
            <Chip>{member === undefined ? id : <PersonChip person={member} />}</Chip>{" "}
            {member !== undefined && personAddress(member) !== personName(member) && (
              <span className="sc-muted">{personAddress(member)}</span>
            )}
          </div>
        );
      })}
    </>
  );
  const numbers: Readonly<Record<string, string>> = {
    "gather.every": words.gatherEvery,
    "gather.outsiders.every": words.outsidersEvery,
    "gather.outsiders.hour": words.outsidersHour,
    "gather.outsiders.day": words.outsidersDay,
  };
  return changes.flatMap(({ path, from, to }) => {
    if (path === "runs") {
      const place = (runs: unknown) => words.places[String(runs)] ?? String(runs);
      return [[words.where, fromTo(place(from), place(to))] as const];
    }
    if (path !== "costs") {
      return [[numbers[path] ?? path, fromTo(String(from), String(to))] as const];
    }
    const listed = (costs: unknown): readonly string[] => (Array.isArray(costs) ? costs : []);
    const by = (costs: unknown) => words.costsBy[costs === COSTS_ITSELF ? costs : "supervisors"];
    const on = listed(to).filter((id) => !listed(from).includes(id));
    const off = listed(from).filter((id) => !listed(to).includes(id));
    return [
      ...(by(from) === by(to) ? [] : [[words.costs, fromTo(by(from), by(to))] as const]),
      ...(on.length === 0
        ? []
        : [
            [
              words.asked.on,
              <>
                {who(on)}
                <p className="sc-field-hint">{words.costMembersAlso}</p>
              </>,
            ] as const,
          ]),
      ...(off.length === 0 ? [] : [[words.asked.off, who(off)] as const]),
      // Those taken off answered that too: who does from then on, where nobody is named.
      ...(off.length > 0 && to === COSTS_ITSELF
        ? [[words.costMembersItself, words.costMembersSupervisors] as const]
        : []),
    ];
  });
}

export interface AgentSettingsAskedProps {
  /** The agent, as people call it, and its id. */
  readonly name: string;
  readonly account: string;
  /** What the link asks, or `unread` for one whose words are none. */
  readonly asked: readonly SettingSaid[] | "unread";
  readonly kept: Pick<RestAgentSettings, "settings" | "notRead" | "costMembers">;
  readonly people: readonly RestPerson[];
  /** Whether it was saved here just now, which is said in words of its own. */
  readonly justNow?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly onSave: (change: RestAgentSettingsInput["settings"]) => void;
}

/**
 * The change itself: that nothing of it is saved and who wrote the link is not known, what would
 * be another and what it is now, and the one press that saves it. What cannot be made has no button, and what else the link says
 * stands nowhere.
 */
export function AgentSettingsAsked(props: AgentSettingsAskedProps) {
  const words = useWords().agents.page.settings.runs;
  const { name, kept, people } = props;
  const standing = settingsAskedStanding(props.asked, kept, props.account, people);
  if (typeof standing !== "string") {
    const rows = changeRows(standing, [...kept.costMembers, ...people], words);
    return (
      <AskedPanel label={words.asked.title} title={words.asked.asks(name)}>
        <p>{words.asked.notYet}</p>
        <dl className="sc-facts sc-facts-plain">
          {rows.map(([label, said]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{said}</dd>
            </div>
          ))}
        </dl>
        <div className="sc-form-actions">
          <Button
            variant="primary"
            disabled={props.busy === true}
            onClick={() => props.onSave(supervisedChangeOf(kept.settings, standing))}
          >
            {words.save}
          </Button>
        </div>
      </AskedPanel>
    );
  }
  const said =
    standing === "already"
      ? props.justNow === true
        ? words.asked.saved
        : words.asked.already
      : standing === "unread"
        ? words.asked.unread(name)
        : words.asked[standing];
  return (
    <AskedPanel label={words.asked.title}>
      <Callout tone={standing === "already" ? "info" : "danger"}>{said}</Callout>
    </AskedPanel>
  );
}
