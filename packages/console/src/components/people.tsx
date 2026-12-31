import { type FormEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  hasLogin,
  hostOfLogin,
  isLoginAt,
  type PersonRole,
  type PersonStatus,
  type ProviderKey,
  type RestAgent,
  type RestErased,
  type RestListing,
  type RestListingInput,
  type RestOrganization,
  type RestPerson,
  type RestProvider,
  type RestTeam,
  type RestTeamInput,
} from "../api.js";
import { dayOf, formatDay } from "../dates.js";
import { useLanguage, useWords } from "../i18n/index.js";
import {
  ERASURE_WAIT_DAYS,
  MAX_LOGIN_LENGTH,
  MAX_PERSON_TITLE_LENGTH,
  MAX_TEAM_KEY_LENGTH,
  MAX_TEAM_NAME_LENGTH,
} from "../limits.js";
import { PERSON_ROLES } from "../vocabulary.js";
import { AgentUsageFact } from "./agent-page.js";
import { Field } from "./field.js";
import { isKey, KeyField } from "./key-field.js";
import { Picker } from "./picker.js";
import { keyOf } from "./projects.js";
import { standsAbove } from "./reporting-line.js";
import { listSearch, peopleSearch } from "./searches.js";
import {
  Avatar,
  Badge,
  Button,
  Callout,
  Chip,
  cx,
  EmptyState,
  formatInstant,
  PersonChip,
  PersonOption,
  personName,
  RoleBadge,
  Time,
} from "./ui.js";
import { Fates } from "./what-is-kept.js";

// The people of the board, with what each may do and whether they are in (ADR-0022): those in,
// the logins let in that nobody has signed in with yet, and those deactivated; and the teams
// (ADR-0073), a view of their own. An administrator changes a person's facts in place, takes
// people out and back in, takes a listing away, and keeps the teams; a member reads. Takes its
// data as props and nothing from the network.

export interface PeopleListProps {
  readonly people: readonly RestPerson[];
  /** The logins let in that nobody has signed in with yet. */
  readonly listed?: readonly RestListing[] | undefined;
  /** The organization at the git host that says who is in, where the deployment names one. */
  readonly organization?: RestOrganization | null | undefined;
  /** Whoever is looking, so that their own row says so. */
  readonly me?: RestPerson | undefined;
  /** Called with the role an administrator chose. Left out, roles are read here, not changed. */
  readonly onChangeRole?: ((person: RestPerson, role: PersonRole) => void) | undefined;
  /**
   * Called when an administrator takes a person out, or back in. Left out, standings are read
   * here, not changed. Never offered for a person the organization let in, who comes and goes
   * with it.
   */
  readonly onChangeStatus?: ((person: RestPerson, status: PersonStatus) => void) | undefined;
  /**
   * Called when an administrator erases a member who is out already (ADR-0352): what says who
   * they were goes for good, and what they wrote stays. It begins in seven days (ADR-0406); or
   * `now`, on the row of one who waits. Both are asked here first, on the row: what goes and what
   * stays, and for `now` what they are called by typed. Left out, nobody is erased here.
   */
  readonly onErase?: ((person: RestPerson, now?: true) => void) | undefined;
  /** Whether whoever is looking may have an erasure that waits begin at once (`erasesAtOnce` of `/me`); not where left out. */
  readonly mayEraseNow?: boolean | undefined;
  /** Called when an administrator calls off an erasure that waits. Left out, none is called off here. */
  readonly onCallOffErasure?: ((person: RestPerson) => void) | undefined;
  /** Whom whoever is looking may erase, where `onErase` is given; everyone but themselves when left out. */
  readonly mayErase?: ((person: RestPerson) => boolean) | undefined;
  /** Called with the manager an administrator chose for the person, or null for none. Left out, managers are read here, not changed. */
  readonly onChangeManager?: ((person: RestPerson, managerId: string | null) => void) | undefined;
  /** Called with the work email an administrator wrote for the person, or null for none. Left out, an address is read here where the console answers one. */
  readonly onChangeEmail?: ((person: RestPerson, email: string | null) => void) | undefined;
  /**
   * Called with the title written for a member (ADR-0084), or null for none: an administrator's
   * to write of anyone, and of an agent account its supervisors' too. Left out, titles are read
   * here, not changed.
   */
  readonly onChangeTitle?: ((person: RestPerson, title: string | null) => void) | undefined;
  /** Whose title whoever is looking may write, where `onChangeTitle` is given; everyone's when left out. */
  readonly mayChangeTitle?: ((person: RestPerson) => boolean) | undefined;
  /** Called when an administrator takes a listing away. Left out, listings are read here. */
  readonly onUnlist?: ((listing: RestListing) => void) | undefined;
  /** The teams of the workspace (ADR-0073), so that each person's card names theirs; left out, none are named. */
  readonly teams?: readonly RestTeam[] | undefined;
  /** Called with a team an administrator puts the person in, from the person's card. Left out, a person's teams are read here. */
  readonly onJoinTeam?: ((person: RestPerson, team: RestTeam) => void) | undefined;
  /** Called with a team an administrator takes the person out of, from the person's card. */
  readonly onLeaveTeam?: ((person: RestPerson, team: RestTeam) => void) | undefined;
  /** Where a person's work is seen; given to an administrator, or an owner of a project. */
  readonly workHref?: ((person: RestPerson) => string) | undefined;
  /** Where a person's agents are seen; given to an administrator. */
  readonly agentsHref?: ((person: RestPerson) => string) | undefined;
  /** Where an agent account's own page is: its name and a way at the foot of its card lead there. */
  readonly agentHref?: ((person: RestPerson) => string) | undefined;
  /**
   * The agent accounts as the console answers them to whoever is looking (ADR-0156), so that an
   * account's card says what its product last said of its allowance, as the agents' list does.
   * Left out, or without the account, its card says nothing of it.
   */
  readonly agents?: readonly RestAgent[] | undefined;
  /** The moment an allowance is read at: a window that reset before it is not shown. Now where left out. */
  readonly now?: number | undefined;
  readonly busy?: boolean | undefined;
}

/**
 * Whether `above` supervises `person` as the reporting line has it (ADR-0084): the person is an
 * agent account, and `above` is its manager or the manager of one above it, among the `people`
 * the page holds. What an administrator supervises besides is the caller's to say; the console
 * decides either way.
 */
export function supervisedBy(
  above: RestPerson | undefined,
  person: RestPerson,
  people: readonly RestPerson[],
): boolean {
  return above !== undefined && person.kind === "agent" && standsAbove(above.id, person, people);
}

/** How many of a manager's reports are shown as pictures before the rest are a count. */
const REPORTS_SHOWN = 5;

/**
 * A line an administrator writes in place, quiet until the pointer or the focus is on it: kept
 * while typed, written when the field is left or Enter is pressed, and only where it changed.
 * `normalize` says what is written; what it makes empty is `onEmpty`'s to answer: written as
 * nothing, or the line put back as it was.
 */
function QuietField(props: {
  readonly value: string;
  /** What the field is, for a screen reader. */
  readonly label: string;
  readonly placeholder?: string | undefined;
  readonly title?: string | undefined;
  readonly type?: "text" | "email";
  readonly maxLength?: number | undefined;
  readonly className?: string | undefined;
  readonly busy: boolean;
  readonly normalize: (typed: string) => string;
  /** Empty, the field writes `null` where this is `clear`, and goes back to the value where it is `keep`. */
  readonly onEmpty: "clear" | "keep";
  readonly onChange: (value: string | null) => void;
}) {
  const current = props.value;
  const [value, setValue] = useState(current);
  // The field follows what the console answers.
  useEffect(() => setValue(current), [current]);
  const commit = () => {
    const next = props.normalize(value);
    if (next === "" && props.onEmpty === "keep") {
      setValue(current);
    } else if (next !== current) {
      props.onChange(next === "" ? null : next);
    }
  };
  return (
    <input
      type={props.type ?? "text"}
      className={cx("sc-input", "sc-input-quiet", props.className)}
      aria-label={props.label}
      title={props.title}
      placeholder={props.placeholder}
      value={value}
      maxLength={props.maxLength}
      disabled={props.busy}
      onChange={(event) => setValue(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        } else if (event.key === "Escape") {
          setValue(current);
        }
      }}
    />
  );
}

/**
 * What an erasure answered (ADR-0352), said where the member was listed: that it is done, and of
 * what is left how it stands, which nothing else on the pages says once the member is on no
 * list. The member is named by their id alone, since nothing else names them any more.
 */
export function ErasedNote(props: {
  readonly erased: RestErased;
  /** Where the workspace's own lines are changed: one that holds the same name is said with the way there. */
  readonly settingsHref?: string | undefined;
  /** Called when whoever reads it has read it. */
  readonly onDone: () => void;
}) {
  const words = useWords();
  const said = words.people.erased;
  const { erased } = props;
  if (erased.stands === "waiting") {
    // Nothing has gone: the member's own row says the day, and calls it off.
    return null;
  }
  const going = erased.stands === "going";
  const lines = (erased.linesLeft ?? []).map((line) => words.settings.workspace[line]).join(", ");
  const left = going || erased.monthsAway.length > 0 || erased.namesLeft || lines !== "";
  return (
    <Callout
      tone={left ? "warning" : "info"}
      title={said.done}
      action={<Button onClick={props.onDone}>{words.common.done}</Button>}
    >
      {left ? (
        <>
          {going && <p>{said.going(erased.person.id)}</p>}
          {erased.sessionsLeft > 0 && <p>{said.sessionsLeft(erased.sessionsLeft)}</p>}
          {erased.monthsAway.length > 0 && <p>{said.monthsAway(erased.monthsAway.join(", "))}</p>}
          {erased.namesLeft && <p>{said.namesLeft}</p>}
          {lines !== "" && (
            <p>
              {said.linesLeft(lines)}
              {props.settingsHref !== undefined && (
                <>
                  {" "}
                  <a href={props.settingsHref}>{said.toSettings}</a>
                </>
              )}
            </p>
          )}
        </>
      ) : undefined}
    </Callout>
  );
}

/** Asked before somebody is erased, on their row: when it is done, what goes with it and what stays. */
export function ErasingAsked(props: {
  readonly person: RestPerson;
  readonly busy: boolean;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
}) {
  const { common, people } = useWords();
  const { goes, stays, ...ask } = people.eraseAsk;
  const kind = props.person.kind === "agent" ? "ofAgent" : "ofPerson";
  const what = [...goes.things, goes[kind]];
  return (
    <form
      className="sc-person-row-form"
      aria-label={people.erase}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit();
      }}
    >
      <h3 className="sc-subtitle">{ask.title(personName(props.person))}</h3>
      <p className="sc-note">{ask.when(ERASURE_WAIT_DAYS)}</p>
      <Fates lists={{ goes: { name: goes.name, things: what }, stays }} />
      <p className="sc-note">{ask.after[kind]}</p>
      <div className="sc-form-actions">
        <Button type="submit" variant="danger" size="sm" disabled={props.busy}>
          {people.erase}
        </Button>
        <Button size="sm" onClick={props.onCancel}>
          {common.cancel}
        </Button>
      </div>
    </form>
  );
}

/** An erasure that is not to wait any longer, which nothing brings back: asked for with what the member is called by typed. */
function ErasingNow(props: {
  readonly person: RestPerson;
  readonly busy: boolean;
  readonly onSubmit: () => void;
  readonly onCancel: () => void;
}) {
  const { agents, common, people } = useWords();
  const { handle, login } = props.person;
  const called = handle ?? login;
  const { form } = agents.accounts;
  const [typed, setTyped] = useState("");
  const same = typed.trim().replace(/^@/, "").toLowerCase() === called.toLowerCase();
  return (
    <form
      className="sc-form sc-person-row-form"
      aria-label={people.eraseNow}
      onSubmit={(event) => {
        event.preventDefault();
        if (same) {
          props.onSubmit();
        }
      }}
    >
      <Field
        label={handle === null ? form.login : form.handle}
        hint={people.eraseNowConfirm(called)}
        problem={undefined}
      >
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={typed}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            // biome-ignore lint/a11y/noAutofocus: it comes up where the press that asked for it was
            autoFocus
            onChange={(event) => setTyped(event.target.value)}
          />
        )}
      </Field>
      <div className="sc-form-actions">
        <Button type="submit" variant="danger" size="sm" disabled={props.busy || !same}>
          {people.eraseNow}
        </Button>
        <Button size="sm" onClick={props.onCancel}>
          {common.cancel}
        </Button>
      </div>
    </form>
  );
}

export function PeopleList(props: PeopleListProps) {
  const words = useWords();
  const { tag } = useLanguage();
  const people = words.people;
  /** Whose erasure is asked for on their row, by their id, whether at once, and where the row stood. */
  const [erasing, setErasing] = useState<{
    readonly id: string;
    readonly now: boolean;
    readonly at: number;
  }>();
  const active = props.people.filter((person) => person.status === "active");
  // People first, then the agent accounts, each under its own heading where there are both.
  const persons = active.filter((person) => person.kind !== "agent");
  const accounts = active.filter((person) => person.kind === "agent");
  const deactivated = props.people.filter((person) => person.status === "deactivated");
  const listed = props.listed ?? [];
  const busy = props.busy === true;
  const mayChange = (person: RestPerson): boolean =>
    props.onChangeStatus !== undefined &&
    person.source !== "organization" &&
    props.me?.id !== person.id;
  /** Whether they may erase them from here: one who waits already, at once alone. */
  const mayErase = (person: RestPerson): boolean =>
    props.onErase !== undefined &&
    props.me?.id !== person.id &&
    (props.mayErase?.(person) ?? true) &&
    (person.eraseAt === undefined || props.mayEraseNow === true);
  // The row something was pressed on that goes with the press, and where it stood: the focus is put
  // on the row's own way again once that can be pressed, on the next row's where the row is gone
  // too, and on the page's first control where none is left.
  const rows = useRef<HTMLUListElement>(null);
  const left = useRef<{ readonly id: string; readonly at: number } | undefined>(undefined);
  const placeOf = (person: RestPerson): number =>
    deactivated.findIndex((one) => one.id === person.id);
  const leave = (person: RestPerson): void => {
    left.current = { id: person.id, at: placeOf(person) };
  };
  /** What is asked on a row goes, answered or not. */
  const close = (person: RestPerson): void => {
    leave(person);
    setErasing(undefined);
  };
  /** Whether the form stands on their row: that of an erasure at once where one waits, else the question. */
  const asks = (person: RestPerson): boolean =>
    mayErase(person) && erasing?.id === person.id && erasing.now === (person.eraseAt !== undefined);
  const asked = deactivated.find(asks);
  // What was asked on a row that another's act changed is forgotten with it, as if it was closed:
  // else it would open again by itself once the row is as it was.
  useLayoutEffect(() => {
    if (erasing !== undefined && asked === undefined) {
      left.current = { id: erasing.id, at: erasing.at };
      setErasing(undefined);
    }
  });
  useLayoutEffect(() => {
    const from = left.current;
    if (from === undefined || busy) {
      return;
    }
    left.current = undefined;
    if (document.activeElement !== null && document.activeElement !== document.body) {
      // Whoever answered is somewhere else by now.
      return;
    }
    const at = deactivated.findIndex((one) => one.id === from.id);
    const row = rows.current?.children[at === -1 ? Math.min(from.at, deactivated.length - 1) : at];
    (
      row?.querySelector<HTMLElement>("button[aria-expanded]") ??
      row?.querySelector<HTMLElement>("button") ??
      document.querySelector<HTMLElement>("main :is(button, a[href])")
    )?.focus();
  });
  // Escape is no answer: what is asked on a row goes, as a dialog would.
  useEffect(() => {
    if (asked === undefined) {
      return;
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.isComposing && !event.defaultPrevented) {
        close(asked);
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  });
  const organization = props.organization ?? undefined;
  const byId = new Map(props.people.map((person) => [person.id, person]));
  const accountOf = new Map((props.agents ?? []).map((account) => [account.person.id, account]));
  const teamList = props.teams ?? [];
  /** The person's manager, where they have one that can be named here. */
  const managerOf = (person: RestPerson): RestPerson | undefined =>
    person.managerId === null ? undefined : byId.get(person.managerId);
  /** What let the person in, by its name: the organization, the domain of their login, or an administrator. */
  const noteOf = (person: RestPerson): string => {
    if (person.source === "organization") {
      return organization === undefined
        ? people.source.organization
        : people.ofOrganization(organization.name);
    }
    if (person.source === "domain") {
      const at = person.login.lastIndexOf("@");
      return at === -1 ? people.source.domain : people.ofDomain(person.login.slice(at + 1));
    }
    return people.source.listed;
  };
  /** A member's card: who they are at the head, what they are as rows, the ways to their work at the foot. */
  const card = (person: RestPerson) => {
    const manager = managerOf(person);
    const reports = active.filter((other) => other.managerId === person.id);
    const joined = teamList.filter((team) => team.memberIds.includes(person.id));
    const toJoin = teamList.filter((team) => !team.memberIds.includes(person.id));
    const name = personName(person);
    const agent = person.kind === "agent";
    const pageHref = agent ? props.agentHref?.(person) : undefined;
    const hasWays =
      props.workHref !== undefined ||
      props.agentsHref !== undefined ||
      pageHref !== undefined ||
      mayChange(person);
    const title = person.title ?? "";
    const writesTitle =
      props.onChangeTitle !== undefined && (props.mayChangeTitle?.(person) ?? true);
    return (
      <li key={person.id} className="sc-person-card">
        <div className="sc-person-card-head">
          <Avatar person={person} size="lg" />
          <div className="sc-person-card-who">
            <span className="sc-person-card-name">
              {pageHref === undefined ? (
                name
              ) : (
                <a className="sc-person-card-link" href={pageHref}>
                  {name}
                </a>
              )}
              {agent && <Badge title={people.agentHint}>{people.agent}</Badge>}
              {props.me?.id === person.id && (
                <span className="sc-person-you">{words.common.you}</span>
              )}
            </span>
            {title !== "" && !writesTitle && <span className="sc-person-card-title">{title}</span>}
            <span className="sc-person-card-note">
              {typeof person.handle === "string" && <>@{person.handle} · </>}
              {/* One with no login says its handle in the login's place, which stands there already. */}
              {person.name !== null && hasLogin(person.login) && <>{person.login} · </>}
              {person.invited === true ? people.invited : noteOf(person)}
            </span>
          </div>
        </div>
        <dl className="sc-person-facts">
          {writesTitle && (
            <div className="sc-person-fact">
              <dt>{people.jobTitle}</dt>
              <dd>
                <QuietField
                  value={title}
                  label={people.titleOf(name)}
                  title={people.titleHint}
                  placeholder={people.nobody}
                  maxLength={MAX_PERSON_TITLE_LENGTH}
                  busy={busy}
                  normalize={(typed) => typed.trim()}
                  onEmpty="clear"
                  onChange={(next) => props.onChangeTitle?.(person, next)}
                />
              </dd>
            </div>
          )}
          <div className="sc-person-fact">
            <dt>{people.role}</dt>
            <dd>
              {/* An agent account's role is chosen as a person's is (ADR-0180). */}
              {props.onChangeRole === undefined ? (
                <RoleBadge role={person.role} />
              ) : (
                <select
                  className="sc-input sc-input-quiet"
                  aria-label={people.roleOf(name)}
                  value={person.role}
                  disabled={busy}
                  onChange={(event) =>
                    props.onChangeRole?.(person, event.target.value as PersonRole)
                  }
                >
                  {PERSON_ROLES.map((role) => (
                    <option key={role} value={role}>
                      {words.vocabulary.role[role]}
                    </option>
                  ))}
                </select>
              )}
            </dd>
          </div>
          <div className="sc-person-fact">
            <dt>{people.manager}</dt>
            <dd>
              {/* An agent account that administers names everyone's manager but its own (ADR-0180). */}
              {props.onChangeManager === undefined || (agent && props.me?.id === person.id) ? (
                manager === undefined ? (
                  <span className="sc-muted">{people.nobody}</span>
                ) : (
                  <PersonChip person={manager} />
                )
              ) : (
                <Picker
                  className="sc-picker-quiet"
                  value={manager}
                  // An agent account always has a manager (ADR-0084): another is chosen in the
                  // place of the one it has, and the field never asks the console for none.
                  required={agent}
                  search={peopleSearch(
                    props.people.filter(
                      (candidate) =>
                        candidate.id !== person.id &&
                        (candidate.status === "active" || candidate.id === person.managerId),
                    ),
                  )}
                  keyOf={(candidate) => candidate.id}
                  render={(candidate) => <PersonChip person={candidate} />}
                  renderOption={(candidate) => <PersonOption person={candidate} />}
                  label={people.managerOf(name)}
                  // Over a manager that stays unless another is chosen, the field names them.
                  placeholder={agent && manager !== undefined ? personName(manager) : people.nobody}
                  disabled={busy}
                  onChange={(candidate) => props.onChangeManager?.(person, candidate?.id ?? null)}
                />
              )}
            </dd>
          </div>
          {(props.onChangeEmail !== undefined || typeof person.email === "string") && (
            <div className="sc-person-fact">
              <dt>{people.email}</dt>
              <dd>
                {props.onChangeEmail === undefined ? (
                  <span className="sc-person-email">{person.email}</span>
                ) : (
                  <QuietField
                    type="email"
                    value={person.email ?? ""}
                    label={people.emailOf(name)}
                    title={people.emailHint}
                    placeholder={people.nobody}
                    busy={busy}
                    normalize={(typed) => typed.trim().toLowerCase()}
                    onEmpty="clear"
                    onChange={(email) => props.onChangeEmail?.(person, email)}
                  />
                )}
              </dd>
            </div>
          )}
          {reports.length > 0 && (
            <div className="sc-person-fact">
              <dt>{people.team}</dt>
              <dd>
                <span className="sc-person-reports" title={reports.map(personName).join(", ")}>
                  <span className="sc-workers">
                    {reports.slice(0, REPORTS_SHOWN).map((report) => (
                      <Avatar key={report.id} person={report} size="sm" />
                    ))}
                  </span>
                  <span className="sc-muted">{people.howMany(reports.length)}</span>
                </span>
              </dd>
            </div>
          )}
          {(joined.length > 0 || (props.onJoinTeam !== undefined && toJoin.length > 0)) && (
            <div className="sc-person-fact">
              <dt>{people.teams}</dt>
              <dd>
                <div className="sc-chips">
                  {joined.map((team) => (
                    <Chip
                      key={team.id}
                      onRemove={
                        props.onLeaveTeam === undefined
                          ? undefined
                          : () => props.onLeaveTeam?.(person, team)
                      }
                      removeLabel={people.leaveTeam(name, team.name)}
                      disabled={busy}
                    >
                      {team.name}
                    </Chip>
                  ))}
                  {props.onJoinTeam !== undefined && toJoin.length > 0 && (
                    <Picker<RestTeam>
                      className="sc-picker-add"
                      value={undefined}
                      search={listSearch(toJoin, (candidate, typed) =>
                        candidate.name.toLowerCase().includes(typed),
                      )}
                      keyOf={(candidate) => candidate.id}
                      render={(candidate) => candidate.name}
                      label={people.joinTeamOf(name)}
                      placeholder={people.joinTeam}
                      disabled={busy}
                      onChange={(candidate) => {
                        if (candidate !== undefined) {
                          props.onJoinTeam?.(person, candidate);
                        }
                      }}
                    />
                  )}
                </div>
              </dd>
            </div>
          )}
          {agent && (
            <AgentUsageFact
              usage={accountOf.get(person.id)?.usage}
              place={accountOf.get(person.id)?.place}
              state={accountOf.get(person.id)?.state}
              now={props.now}
            />
          )}
        </dl>
        {hasWays && (
          <div className="sc-person-card-ways">
            {props.workHref !== undefined && (
              <a className="sc-button sc-button-ghost sc-button-sm" href={props.workHref(person)}>
                {people.work}
              </a>
            )}
            {props.agentsHref !== undefined && !agent && (
              <a className="sc-button sc-button-ghost sc-button-sm" href={props.agentsHref(person)}>
                {people.agents}
              </a>
            )}
            {pageHref !== undefined && (
              <a className="sc-button sc-button-ghost sc-button-sm" href={pageHref}>
                {people.agentPage}
              </a>
            )}
            {mayChange(person) && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => props.onChangeStatus?.(person, "deactivated")}
              >
                {people.deactivate}
              </Button>
            )}
          </div>
        )}
      </li>
    );
  };
  return (
    <div>
      {organization !== undefined && (
        <p className="sc-muted">
          {people.organization(organization.name)}{" "}
          {organization.syncedAt === null ? (
            people.organizationNotRead
          ) : (
            <>
              {people.organizationRead} <Time iso={organization.syncedAt} />
            </>
          )}
        </p>
      )}
      {[
        { key: "people", title: people.sections.people, members: persons },
        { key: "agents", title: people.sections.agents, members: accounts },
      ].map((section) =>
        section.members.length === 0 ? null : (
          <section
            key={section.key}
            className="sc-people-group"
            aria-label={accounts.length === 0 ? people.list : section.title}
          >
            {/* People alone need no heading: the page's title says who they are. */}
            {accounts.length > 0 && (
              <h2 className="sc-section-title">
                {section.title}
                <Badge kind="count">{section.members.length}</Badge>
              </h2>
            )}
            <ul className="sc-people">{section.members.map(card)}</ul>
          </section>
        ),
      )}
      {listed.length > 0 && (
        <section className="sc-people-section" aria-label={people.notSignedIn}>
          <h2 className="sc-section-title">{people.notSignedIn}</h2>
          <ul className="sc-people">
            {listed.map((listing) => (
              <li key={listing.id} className="sc-person-row">
                <span className="sc-person-login">{listing.login}</span>
                <span className="sc-person-name sc-muted">
                  {people.at[listing.host]}
                  <span className="sc-person-note">
                    {" "}
                    <Time iso={listing.createdAt} />
                  </span>
                </span>
                {props.onUnlist !== undefined && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => props.onUnlist?.(listing)}
                  >
                    {words.common.remove}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {deactivated.length > 0 && (
        <section className="sc-people-section" aria-label={people.deactivated}>
          <h2 className="sc-section-title">{people.deactivated}</h2>
          <p className="sc-note sc-people-kept">{people.deactivatedKept}</p>
          <ul className="sc-people sc-people-out" ref={rows}>
            {deactivated.map((person) => (
              <li key={person.id} className="sc-person-row sc-person-row-out">
                <PersonChip person={person} size="md" />
                <span className="sc-person-name">
                  {person.name !== null && hasLogin(person.login) && <>{person.login} · </>}
                  <span className="sc-person-note">
                    {person.source === "organization"
                      ? people.leftOrganization
                      : people.deactivated}
                    {person.deactivatedAt !== null && (
                      <>
                        {" "}
                        <Time iso={person.deactivatedAt} />
                      </>
                    )}
                  </span>
                </span>
                {person.eraseAt !== undefined && (
                  <Badge tone="warning" title={formatInstant(person.eraseAt, tag)}>
                    {people.erasedOn(formatDay(dayOf(new Date(person.eraseAt)), tag))}
                  </Badge>
                )}
                {/* The ways back first, and at the end the one that nothing brings back. */}
                <span className="sc-person-ways">
                  {person.eraseAt !== undefined && props.onCallOffErasure !== undefined && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        close(person);
                        props.onCallOffErasure?.(person);
                      }}
                    >
                      {people.callOffErasure}
                    </Button>
                  )}
                  {mayChange(person) && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() => {
                        close(person);
                        props.onChangeStatus?.(person, "active");
                      }}
                    >
                      {people.reactivate}
                    </Button>
                  )}
                  {mayErase(person) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-expanded={asks(person)}
                      onClick={() =>
                        setErasing(
                          asks(person)
                            ? undefined
                            : {
                                id: person.id,
                                now: person.eraseAt !== undefined,
                                at: placeOf(person),
                              },
                        )
                      }
                    >
                      {person.eraseAt === undefined ? people.erase : people.eraseNow}
                    </Button>
                  )}
                </span>
                {asks(person) && person.eraseAt === undefined && (
                  <ErasingAsked
                    person={person}
                    busy={busy}
                    onSubmit={() => {
                      close(person);
                      props.onErase?.(person);
                    }}
                    onCancel={() => close(person)}
                  />
                )}
                {asks(person) && person.eraseAt !== undefined && (
                  <ErasingNow
                    person={person}
                    busy={busy}
                    onSubmit={() => {
                      leave(person);
                      props.onErase?.(person, true);
                    }}
                    onCancel={() => close(person)}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export interface TeamListProps {
  /** The teams of the workspace (ADR-0073), by name, each with the members the person may see. */
  readonly teams: readonly RestTeam[];
  /** The people the page holds: whom a team's members are named from, and whom an administrator adds from, the active among them. */
  readonly people: readonly RestPerson[];
  /** Called with the name an administrator wrote for a team. Left out, names are read here. */
  readonly onRename?: ((team: RestTeam, name: string) => void) | undefined;
  /** Called when an administrator deletes a team, after asking where it is the page's to ask. Left out, teams are read here. */
  readonly onRemove?: ((team: RestTeam) => void) | undefined;
  /** Called with a person an administrator puts in a team. Left out, the members are read here. */
  readonly onAddMember?: ((team: RestTeam, person: RestPerson) => void) | undefined;
  /** Called with a member an administrator takes out of a team. */
  readonly onRemoveMember?: ((team: RestTeam, person: RestPerson) => void) | undefined;
  readonly busy?: boolean | undefined;
}

/**
 * The teams of the workspace (ADR-0073), a card each: the name, how many are in it, and who, a
 * chip each. For an administrator the name is written anew in its place, a member is taken out
 * from their chip and a person is added from the end of the row, searched among those in; a team
 * is deleted from its card. Its people stay; the roles granted to it go with it.
 */
export function TeamList(props: TeamListProps) {
  const words = useWords();
  const teams = words.teams;
  const busy = props.busy === true;
  const byId = new Map(props.people.map((person) => [person.id, person]));
  const active = props.people.filter((person) => person.status === "active");
  if (props.teams.length === 0) {
    return <EmptyState title={teams.none.title} body={teams.none.body} />;
  }
  return (
    <ul className="sc-teams" aria-label={teams.list}>
      {props.teams.map((team) => {
        const members = team.memberIds.flatMap((id) => {
          const member = byId.get(id);
          return member === undefined ? [] : [member];
        });
        const candidates = active.filter((person) => !team.memberIds.includes(person.id));
        return (
          <li key={team.id} className="sc-panel sc-team-card">
            <div className="sc-team-head">
              <div className="sc-team-title">
                {props.onRename === undefined ? (
                  <h2 className="sc-team-name">{team.name}</h2>
                ) : (
                  <QuietField
                    className="sc-team-name"
                    value={team.name}
                    label={teams.nameOf(team.name)}
                    maxLength={MAX_TEAM_NAME_LENGTH}
                    busy={busy}
                    normalize={(typed) => typed.trim()}
                    onEmpty="keep"
                    onChange={(name) => {
                      if (name !== null) {
                        props.onRename?.(team, name);
                      }
                    }}
                  />
                )}
                <span className="sc-fine-faint" title={teams.keyTitle}>
                  {team.key}
                </span>
              </div>
              <Badge kind="count">{teams.members(team.memberIds.length)}</Badge>
            </div>
            <div className="sc-chips sc-divider sc-team-members">
              {members.map((member) => (
                <Chip
                  key={member.id}
                  onRemove={
                    props.onRemoveMember === undefined
                      ? undefined
                      : () => props.onRemoveMember?.(team, member)
                  }
                  removeLabel={teams.removeMember(personName(member), team.name)}
                  disabled={busy}
                >
                  <PersonChip person={member} />
                </Chip>
              ))}
              {members.length === 0 && props.onAddMember === undefined && (
                <span className="sc-muted">{teams.nobody}</span>
              )}
              {props.onAddMember !== undefined && candidates.length > 0 && (
                <Picker
                  className="sc-picker-add"
                  value={undefined}
                  search={peopleSearch(candidates)}
                  keyOf={(candidate) => candidate.id}
                  render={(candidate) => <PersonChip person={candidate} />}
                  renderOption={(candidate) => <PersonOption person={candidate} />}
                  label={teams.addMemberTo(team.name)}
                  placeholder={teams.addMember}
                  disabled={busy}
                  onChange={(candidate) => {
                    if (candidate !== undefined) {
                      props.onAddMember?.(team, candidate);
                    }
                  }}
                />
              )}
            </div>
            {props.onRemove !== undefined && (
              <div className="sc-team-ways">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => props.onRemove?.(team)}
                >
                  {teams.remove}
                </Button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export interface TeamFormProps {
  readonly busy?: boolean | undefined;
  /** Called with the key and the name written, trimmed. */
  readonly onSubmit: (input: RestTeamInput) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** The words under `/teams/` that are the pages' own, which no team may be called. */
const RESERVED_TEAM_KEYS: readonly string[] = ["new"];

/**
 * Where an administrator makes a team: its name, one in the workspace, and its key, taken from
 * the name as it is typed until the key is typed itself, and never changed after; its people are
 * added on its card.
 */
export function TeamForm(props: TeamFormProps) {
  const words = useWords();
  const form = words.teams.form;
  const [name, setName] = useState("");
  const [key, setKey] = useState("");
  const [keyTouched, setKeyTouched] = useState(false);
  const [naming, setNaming] = useState(false);
  const valid = name.trim().length > 0 && isKey(key.trim(), RESERVED_TEAM_KEYS);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid) {
      props.onSubmit({ key: key.trim(), name: name.trim() });
    }
  };
  return (
    <form className="sc-form" aria-label={words.teams.newAria} onSubmit={submit}>
      <div className="sc-field-row">
        <label className="sc-field">
          <span className="sc-field-label">{form.name}</span>
          <input
            className="sc-input"
            value={name}
            maxLength={MAX_TEAM_NAME_LENGTH}
            autoComplete="off"
            onFocus={() => setNaming(true)}
            onBlur={() => setNaming(false)}
            onChange={(event) => {
              setName(event.target.value);
              if (!keyTouched) {
                setKey(keyOf(event.target.value, MAX_TEAM_KEY_LENGTH));
              }
            }}
          />
        </label>
        <KeyField
          label={form.key}
          hint={form.keyHint}
          value={key}
          most={MAX_TEAM_KEY_LENGTH}
          reserved={RESERVED_TEAM_KEYS}
          naming={naming}
          onChange={(value) => {
            setKeyTouched(true);
            setKey(value);
          }}
        />
      </div>
      <p className="sc-field-hint">{form.hint}</p>
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !valid}>
          {form.submit}
        </Button>
        {props.onCancel !== undefined && (
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

export interface ListingFormProps {
  /** The providers people sign in through here: what a listing may name. */
  readonly providers: readonly RestProvider[];
  readonly busy?: boolean | undefined;
  readonly onSubmit: (input: RestListingInput) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** Where an administrator lets someone in by login: whoever signs in with that account is in. */
export function ListingForm(props: ListingFormProps) {
  const words = useWords();
  const form = words.people.form;
  const [login, setLogin] = useState("");
  const [chosen, setChosen] = useState<ProviderKey | "">("");
  const [typing, setTyping] = useState(false);
  const only = props.providers.length === 1 ? props.providers[0]?.key : undefined;
  /** The provider named, else the one the login's shape says, else the only one. */
  const host: ProviderKey | undefined =
    chosen !== "" ? chosen : only !== undefined ? only : hostOfLogin(login.trim());
  const offered = props.providers.some((provider) => provider.key === host);
  const valid = host !== undefined && offered && isLoginAt(host, login.trim());
  /** What a login at the provider is, once the field was left with something else: an address on its way is no mistake. */
  const problem =
    login.trim() === "" || valid || typing || host === undefined
      ? undefined
      : words.agents.accounts.form.loginAt[host].invalid;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (valid && host !== undefined) {
      props.onSubmit({ host, login: login.trim() });
    }
  };
  return (
    <form className="sc-form" aria-label={words.people.letInAria} onSubmit={submit}>
      <div className="sc-field-row">
        <Field label={form.login} problem={problem}>
          {(field) => (
            <input
              {...field}
              className="sc-input"
              value={login}
              maxLength={MAX_LOGIN_LENGTH}
              autoComplete="off"
              spellCheck={false}
              onFocus={() => setTyping(true)}
              onBlur={() => setTyping(false)}
              onChange={(event) => setLogin(event.target.value)}
            />
          )}
        </Field>
        {props.providers.length > 1 && (
          <label className="sc-field">
            <span className="sc-field-label">{form.provider}</span>
            <select
              className="sc-input"
              value={chosen}
              onChange={(event) => setChosen(event.target.value as ProviderKey | "")}
            >
              <option value="">{form.byShape}</option>
              {props.providers.map((provider) => (
                <option key={provider.key} value={provider.key}>
                  {provider.label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <p className="sc-field-hint">{form.hint}</p>
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !valid}>
          {form.submit}
        </Button>
        {props.onCancel !== undefined && (
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}
