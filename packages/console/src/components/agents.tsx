import {
  type FormEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { HOSTED_DRIVERS, type HostedDriver } from "../agent-hosting.js";
import { type AgentMachine, machineInUse, machineSystem, partOf } from "../agent-machines.js";
import {
  type AgentStanding,
  accountUseTone,
  coresWords,
  inOrder,
  isBeingSetUp,
  isUnheard,
  machineUseTone,
  reasonMoment,
  STANDINGS,
  shownState,
  shownWork,
  standingCounts,
} from "../agent-state.js";
import {
  hostOfLogin,
  isHandle,
  isLoginAt,
  type ProviderKey,
  RESERVED_HANDLES,
  type RestAgent,
  type RestAgentInput,
  type RestAgentProposal,
  type RestPerson,
  type RestProvider,
  type RestWorkspace,
} from "../api.js";
import { type AvatarSet, avatarScanlines, MAX_AVATAR_PIXELS, pngFile } from "../avatar.js";
import { useWords } from "../i18n/index.js";
import {
  MAX_HANDLE_LENGTH,
  MAX_LOGIN_LENGTH,
  MAX_PERSON_NAME_LENGTH,
  MAX_PERSON_TITLE_LENGTH,
} from "../limits.js";
import { agentLoginOf } from "../services.js";
import { placeWords } from "./agent-hosting.js";
import {
  AgentStateBadge,
  AgentUsageFact,
  percentWords,
  stateReasonWords,
  workWords,
} from "./agent-page.js";
import { useClock } from "./clock.js";
import { Field, wrongSoFar } from "./field.js";
import { supervisedBy } from "./people.js";
import { Picker } from "./picker.js";
import { peopleSearch } from "./searches.js";
import {
  Avatar,
  AvatarPicture,
  AvatarSetsContext,
  Badge,
  Button,
  Callout,
  cx,
  formatBytes,
  Meter,
  PersonChip,
  PersonOption,
  personName,
  Time,
} from "./ui.js";

// The agent accounts of the workspace (ADR-0084): agents that are members of their own, listed
// with whom each reports to, and the form an administrator makes one with, from a persona
// proposed and edited freely. Each takes its data as props and nothing from the network; the
// one thing done here beyond drawing is writing an avatar out as a picture file, in the browser.

/**
 * An avatar as a PNG file, drawn here from its parts and compressed by the browser: for the
 * profile of the agent's account elsewhere, where a picture file is what is taken. Nothing is
 * asked of the console.
 */
export async function avatarPngBlob(
  parts: NonNullable<RestPerson["avatarParts"]>,
  size: number = MAX_AVATAR_PIXELS,
  sets?: readonly AvatarSet[],
): Promise<Blob> {
  const rows = avatarScanlines(parts, size, sets);
  const deflated = new Uint8Array(
    await new Response(
      new Blob([rows as BlobPart]).stream().pipeThrough(new CompressionStream("deflate")),
    ).arrayBuffer(),
  );
  return new Blob([pngFile(size, deflated) as BlobPart], { type: "image/png" });
}

/** How long a file handed to the browser stays at its address, in milliseconds: long enough for the download to begin. */
const SAVE_GRACE_MS = 60_000;

/**
 * Hands a file to the person's browser to save, under a name. Its address is let go a while
 * after, and not in the same breath: a browser that begins the download a moment after the
 * press finds nothing at an address already let go.
 */
export function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), SAVE_GRACE_MS);
}

/**
 * The agent accounts as the agents' page lists them: the ones whoever looks manages, directly
 * or through someone who reports to them, and the others of the workspace, which only an
 * administrator is shown. An administrator supervises every account, so which they manage is
 * read off the reporting line; for anyone else the console has said which are theirs, and the
 * rest are not theirs to list. In either, those that need a look stand first.
 */
export function agentAccountGroups(
  agents: readonly RestAgent[],
  me: RestPerson | undefined,
  people: readonly RestPerson[],
): { readonly managed: readonly RestAgent[]; readonly others: readonly RestAgent[] } {
  const administrator = me?.role === "admin";
  const all = inOrder(agents);
  const managed = all.filter((agent) =>
    administrator ? supervisedBy(me, agent.person, people) : agent.supervised,
  );
  return {
    managed,
    others: administrator ? all.filter((agent) => !managed.includes(agent)) : [],
  };
}

/**
 * The order of a list that others change, held as it stood while the pointer or the focus is in
 * it, so that no card moves from under a press; what is new in it meanwhile stands last.
 */
function useHeldOrder(agents: readonly RestAgent[]) {
  const [order, setOrder] = useState<readonly string[]>();
  const inside = useRef({ pointer: false, focus: false });
  const list = useRef<HTMLUListElement>(null);
  const hold = (by: "pointer" | "focus", is: boolean): void => {
    inside.current[by] = is;
    const { pointer, focus } = inside.current;
    setOrder((held) =>
      pointer || focus ? (held ?? agents.map((agent) => agent.person.id)) : undefined,
    );
  };
  // A card that leaves the list takes the focus with it, and a browser says no word of that.
  useEffect(() => {
    if (inside.current.focus && list.current?.contains(document.activeElement) !== true) {
      hold("focus", false);
    }
  });
  const place = (agent: RestAgent): number => {
    const at = order?.indexOf(agent.person.id) ?? 0;
    return at === -1 ? agents.length : at;
  };
  return {
    agents: order === undefined ? agents : [...agents].sort((a, b) => place(a) - place(b)),
    holds: {
      ref: list,
      onPointerEnter: () => hold("pointer", true),
      onPointerLeave: () => hold("pointer", false),
      onFocus: () => hold("focus", true),
      onBlur: (event: React.FocusEvent<HTMLElement>) =>
        hold("focus", event.currentTarget.contains(event.relatedTarget)),
    },
  };
}

export interface AgentAccountListProps {
  readonly agents: readonly RestAgent[];
  /** Whoever is looking: a card names the manager of an account that reports to someone else. */
  readonly me?: RestPerson | undefined;
  /** Whether something is being done; the default list offers nothing to do, and reads it not. */
  readonly busy?: boolean | undefined;
  /** Shown where there is no agent account to list. */
  readonly empty?: React.ReactNode;
  /** Where an account's own page is; given, the whole card leads there, and left out, nothing does. */
  readonly href?: ((agent: RestAgent) => string) | undefined;
  /**
   * The moment the list is read at, a window of an account's allowance and how long it is at
   * work; the page's own clock, where none is given.
   */
  readonly now?: number | undefined;
}

/**
 * How the agent accounts of a list stand, in one line over it (ADR-0332): how many are at work
 * and how many are free, and, only where there are any, how many stand otherwise, each by the
 * word of its card, those someone has to look at under one, and one invited among those not set
 * up: the line adds up to the list.
 * Nothing for one account, whose card says it, and nothing where no runner was heard from yet.
 * It counts by what the console said of each account and reads no clock, as a card's word does.
 */
export function AgentAccountCounts(props: { readonly agents: readonly RestAgent[] }) {
  const words = useWords();
  const counts = standingCounts(props.agents);
  const none = counts.unset + counts.setting_up + counts.deactivated;
  if (props.agents.length < 2 || none === props.agents.length) {
    return null;
  }
  const named: Readonly<Record<AgentStanding, string>> = {
    ...words.agents.page.state,
    look: words.agents.accounts.look,
    deactivated: words.people.deactivated,
  };
  const said = STANDINGS.filter(
    (standing) => standing === "at_work" || standing === "free" || counts[standing] > 0,
  );
  return (
    <p className="sc-note">
      {said.map((standing) => `${named[standing]} ${counts[standing]}`).join(" · ")}
    </p>
  );
}

/**
 * Agent accounts, a card each, for whoever looks after several: the picture, the name with the
 * handle and what it does, and across from them how it stands; then what it is at, how long and
 * with how many sub-agents, where its runner runs it (ADR-0332), or why it does not, with
 * when that was said where it is another moment than the state's, and under it the state with
 * since when it stands; what it runs, and whom it reports to where that is someone else. Rows of one
 * shape, so that the cards read alike down a column. The whole card leads to the account's
 * page; what is kept of the account, the login it signs in with among it, is said there.
 */
export function AgentAccountList(props: AgentAccountListProps) {
  const words = useWords();
  const accounts = words.agents.accounts;
  const states = words.agents.page.state;
  const now = useClock(props.now);
  const { agents, holds } = useHeldOrder(props.agents);
  if (props.agents.length === 0) {
    return <>{props.empty ?? null}</>;
  }
  return (
    <ul className="sc-people" aria-label={accounts.list} {...holds}>
      {agents.map((agent) => {
        const { person, manager } = agent;
        const name = personName(person);
        const out = person.status !== "active";
        const invited = person.invited === true;
        const title = person.title ?? "";
        const state = shownState(agent) ?? null;
        const settingUp = isBeingSetUp(agent);
        const work = shownWork(agent, now);
        const at = work === undefined ? undefined : workWords(words.agents.page, work, now);
        // The reason has a moment of its own where it was said under a state that stayed; the
        // state's moment is said with the state's word, so that neither reads as the other's.
        const said = state === null ? undefined : reasonMoment(state);
        const stood = state === null ? undefined : states.sinceAs(states[state.state]);
        const product = agent.runner?.product ?? null;
        // What was chosen stands in only where no session is open: of one that is, a model its
        // runner does not know is not said to be the one chosen.
        const runner = agent.runner ?? null;
        const model =
          runner?.running?.model ?? (runner?.session === null ? runner.settings.model : null);
        return (
          <li
            key={person.id}
            className={cx(
              "sc-person-card",
              props.href !== undefined && "sc-agent-card-linked",
              out && "sc-person-card-out",
            )}
          >
            <div className="sc-person-card-head">
              <Avatar person={person} size="lg" />
              <div className="sc-person-card-who">
                <span className="sc-person-card-name">
                  {props.href === undefined ? (
                    name
                  ) : (
                    <a className="sc-agent-card-link" href={props.href(agent)}>
                      {name}
                    </a>
                  )}
                  <span className="sc-person-card-note">@{person.handle}</span>
                </span>
                {title !== "" && <span className="sc-person-card-title">{title}</span>}
              </div>
              <span className="sc-agent-card-state">
                {out ? (
                  <Badge>{words.people.deactivated}</Badge>
                ) : state !== null ? (
                  <AgentStateBadge
                    state={agent.state}
                    work={agent.work}
                    usage={agent.usage}
                    now={now}
                  />
                ) : (
                  <Badge tone={invited && !settingUp ? "warning" : "neutral"}>
                    {settingUp ? states.setting_up : invited ? accounts.invited : states.unset}
                  </Badge>
                )}
              </span>
            </div>
            <dl className="sc-person-facts">
              <div className="sc-person-fact">
                <dt>{accounts.now}</dt>
                <dd>
                  {state === null ? (
                    <span className="sc-agent-card-now sc-muted">
                      {settingUp ? states.notBegun : invited ? accounts.invitedHint : states.none}
                    </span>
                  ) : at !== undefined ? (
                    <span className="sc-agent-card-now">
                      <span>{at.said}</span>
                      {at.more !== undefined && <span className="sc-muted">{at.more}</span>}
                    </span>
                  ) : (
                    <span className="sc-agent-card-now">
                      {state.reason !== null && (
                        <span>
                          {stateReasonWords(words.agents, state, agent.usage)}
                          {said !== undefined && (
                            <span className="sc-muted">
                              {states.reasonAt.before}
                              <Time iso={said} precision="clock" />
                              {states.reasonAt.after}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="sc-muted">
                        {stood?.before}
                        <Time iso={state.since} precision="clock" />
                        {stood?.after}
                        {state.until !== null && (
                          <>
                            {" · "}
                            {states.until.before}
                            <Time iso={state.until} precision="clock" />
                            {states.until.after}
                          </>
                        )}
                      </span>
                    </span>
                  )}
                </dd>
              </div>
              {product !== null && (
                <div className="sc-person-fact">
                  <dt>{accounts.runs}</dt>
                  <dd>
                    {[
                      `${product.name}${product.version === null ? "" : ` ${product.version}`}`,
                      ...(model === null ? [] : [model]),
                    ].join(" · ")}
                  </dd>
                </div>
              )}
              {agent.place?.works === "cloud" && (
                <div className="sc-person-fact">
                  <dt>{words.agents.place.label}</dt>
                  <dd>{placeWords(words.agents.place, agent)}</dd>
                </div>
              )}
              <AgentUsageFact
                usage={agent.usage}
                place={agent.place}
                state={agent.state}
                now={now}
              />
              {manager?.id !== props.me?.id || manager === null ? (
                <div className="sc-person-fact">
                  <dt>{words.people.manager}</dt>
                  <dd>
                    {manager === null ? (
                      <span className="sc-muted">{accounts.managerUnseen}</span>
                    ) : (
                      <PersonChip person={manager} />
                    )}
                  </dd>
                </div>
              ) : null}
            </dl>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The machines the agent accounts run on, for whoever looks after them (ADR-0293, ADR-0350): a
 * pane a machine. Its head names it, with its system in a word and its cores, and says at its
 * end when it was measured. Under it the machine as a whole in one row, its CPU beside its
 * memory as meters, and its swap in a line under the memory only while any is in use. Then its
 * accounts as cells, the one that holds the most memory first: the picture and the name, which
 * lead to the account's page, and at the end what it uses of the machine's cores and holds of
 * its memory, as figures. A figure takes the tone of the machine's meter only where its account
 * uses more than half of what the machine has (`accountUseTone`), so that a colour among the
 * cells is on the account to look at. A cell's figures are of its own runner's last look, up
 * to a look older than the machine's: such a figure keeps the tone only where the machine's
 * own figure, less what the accounts with newer looks use, has room for more than half of it.
 * An account whose runner is not heard from says that in the place of figures of before, and
 * a figure nothing measured is left out: never a nought.
 */
export function AgentMachineList(props: {
  readonly machines: readonly AgentMachine[];
  /** Where an account's own page is. */
  readonly href: (agent: RestAgent) => string;
}) {
  const words = useWords().agents;
  const { machines } = words.accounts;
  const use = words.page.settings.runner.use;
  return (
    <ul className="sc-agent-machines">
      {props.machines.map((machine) => {
        const whole = machine.load;
        const cores = whole?.cores ?? null;
        const memory = whole?.memory ?? null;
        const swap = whole?.swap ?? null;
        const { busy, used, held } =
          whole === undefined
            ? { busy: undefined, used: undefined, held: undefined }
            : machineInUse(whole);
        return (
          <li key={`${machine.name} ${machine.os}`} className="sc-panel sc-agent-machine">
            <div className="sc-agent-machine-head">
              <h3 className="sc-subtitle">{machine.name}</h3>
              <span className="sc-fine">
                {[machineSystem(machine.os), ...(cores === null ? [] : [use.cores(cores)])].join(
                  " · ",
                )}
              </span>
              {machine.at !== undefined && (
                <span className="sc-fine sc-agent-machine-at">
                  {use.measured.before}
                  <Time iso={machine.at} precision="clock" />
                  {use.measured.after}
                </span>
              )}
            </div>
            {(busy !== undefined || memory !== null) && (
              <div className="sc-agent-machine-meters">
                {busy !== undefined && (
                  <Meter
                    label={use.cpu}
                    share={busy}
                    figure={percentWords(use, busy)}
                    tone={machineUseTone(busy)}
                  />
                )}
                {memory !== null && (
                  <div className="sc-agent-machine-meter">
                    <Meter
                      label={use.memory}
                      share={held}
                      figure={
                        used === undefined
                          ? formatBytes(memory)
                          : use.usedOf(formatBytes(used), formatBytes(memory))
                      }
                      tone={machineUseTone(held)}
                    />
                    {swap !== null && swap > 0 && (
                      <p className="sc-fine">{use.swap(formatBytes(swap))}</p>
                    )}
                  </div>
                )}
              </div>
            )}
            <ul
              className="sc-task-rows sc-agent-machine-cells"
              aria-label={`${machine.name}: ${machines.byAccount}`}
            >
              {machine.users.map(({ user, agents, memory: holds, cpu, newer }) => {
                const [first] = agents;
                const quiet = agents.every((agent) => isUnheard(agent.state));
                const own = partOf(cpu, cores === null ? null : cores * 100);
                return (
                  <li key={user} className="sc-task-row">
                    {/* Accounts that share an account of the system are measured as one: one
                        cell, and each name leads to its own page. */}
                    <div className="sc-agent-machine-who">
                      {agents.map((agent) => (
                        <a
                          key={agent.person.id}
                          className="sc-task-row-title"
                          href={props.href(agent)}
                        >
                          <span className="sc-person">
                            <Avatar person={agent.person} size="md" />
                            <span>{personName(agent.person)}</span>
                          </span>
                        </a>
                      ))}
                    </div>
                    {(quiet || cpu !== undefined || holds !== undefined) && (
                      <div className="sc-task-row-meta sc-agent-machine-figures">
                        {quiet ? (
                          <AgentStateBadge state={first?.state ?? null} />
                        ) : (
                          <>
                            {cpu !== undefined && (
                              <Meter
                                label={use.cpu}
                                figure={
                                  own === undefined
                                    ? use.coresUsed(coresWords(cpu))
                                    : percentWords(use, own)
                                }
                                tone={accountUseTone(
                                  "work",
                                  busy,
                                  own,
                                  partOf(newer?.cpu, cores === null ? null : cores * 100),
                                )}
                              />
                            )}
                            {holds !== undefined && (
                              <Meter
                                label={use.memory}
                                figure={formatBytes(holds)}
                                tone={accountUseTone(
                                  "memory",
                                  held,
                                  partOf(holds, memory),
                                  partOf(newer?.memory, memory),
                                )}
                              />
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * The way a supervisor saves an agent account's picture (ADR-0084): its face, and a button that
 * writes it out as a PNG of 1024 pixels a side, drawn here in the browser, for the profile of its
 * account at the messenger or at the identity provider. Nothing where it has no parts to draw.
 */
export function AgentPictureSave(props: {
  readonly person: RestPerson;
  readonly busy?: boolean | undefined;
}) {
  const accounts = useWords().agents.accounts;
  const sets = useContext(AvatarSetsContext);
  const [saving, setSaving] = useState(false);
  /** Whether the picture could not be written out here, as in a browser that compresses nothing. */
  const [failed, setFailed] = useState(false);
  const { person } = props;
  const parts = person.avatarParts;
  if (parts === null || parts === undefined) {
    return null;
  }
  const save = () => {
    setSaving(true);
    setFailed(false);
    void avatarPngBlob(parts, MAX_AVATAR_PIXELS, sets)
      .then((blob) => saveBlob(blob, `${person.handle ?? "avatar"}.png`))
      .catch(() => setFailed(true))
      .finally(() => setSaving(false));
  };
  return (
    <div className="sc-agent-picture">
      <Avatar person={person} size="lg" />
      <div className="sc-agent-picture-what">
        <Button
          variant="secondary"
          size="sm"
          disabled={props.busy === true || saving}
          onClick={save}
        >
          {accounts.savePicture}
        </Button>
        <p className="sc-field-hint">{accounts.savePictureHint}</p>
        {failed && (
          <p className="sc-form-error" role="alert">
            {accounts.savePictureFailed}
          </p>
        )}
      </div>
    </div>
  );
}

/**
 * The login an agent account is proposed to sign in with, from its handle and what the
 * deployment's provider admits: an address at the first Workspace domain it names, or a login at
 * the git host after the organization it names; nothing where it names neither, and the
 * administrator types one. A suggestion, edited freely.
 */
export function suggestLogin(handle: string, provider: RestProvider | undefined): string {
  if (provider === undefined || handle === "") {
    return "";
  }
  if (provider.key === "google") {
    const domain = provider.admits.domains[0];
    return domain === undefined ? "" : `${handle}@${domain}`;
  }
  const { organization } = provider.admits;
  return organization === null ? "" : `${organization.toLowerCase()}-${handle}`.slice(0, 39);
}

/**
 * The member who signs in with a login at a provider, among the people the form has: the one
 * whom adding an agent account with that login would make the account (ADR-0104). Logins are
 * compared as the hosts compare them, without regard to case. Nobody for a login that is an
 * agent account's already: the console refuses it in its own words.
 */
export function memberSignedInAs(
  people: readonly RestPerson[],
  host: ProviderKey | undefined,
  login: string,
): RestPerson | undefined {
  const spelled = login.trim().toLowerCase();
  if (host === undefined || spelled === "") {
    return undefined;
  }
  return people.find(
    (person) =>
      person.login.toLowerCase() === spelled &&
      hostOfLogin(person.login) === host &&
      person.kind !== "agent",
  );
}

/** What an account signs in with, as a form holds it, and the fields it is said in. */
interface LoginSaid {
  readonly host: ProviderKey | undefined;
  readonly login: string;
  /** Whether the login is one at that provider. */
  readonly ok: boolean;
  readonly fields: ReactNode;
}

/**
 * The login of an agent account, at one of the providers the deployment has: put together from
 * the workspace's services and the handle until one is typed, and said what kind of name it is.
 */
function useLoginFields(of: {
  readonly handle: string;
  /** Whether the handle will do: a login put together from one that will not is not marked itself. */
  readonly handleOk: boolean;
  readonly providers: readonly RestProvider[];
  readonly workspace: RestWorkspace | undefined;
}): LoginSaid {
  const form = useWords().agents.accounts.form;
  const { handle, providers, workspace } = of;
  // Where the workspace names the service its agents sign in through, that is the provider.
  const through = workspace === undefined ? undefined : agentLoginOf(workspace, "agent")?.host;
  const [host, setHost] = useState<ProviderKey | undefined>(
    providers.some((candidate) => candidate.key === through) ? through : providers[0]?.key,
  );
  /** The login as typed; while nothing was typed, the one the handle and the provider suggest. */
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const provider = providers.find((candidate) => candidate.key === host);
  const named = workspace === undefined ? undefined : agentLoginOf(workspace, handle);
  /** Whether the login is the one the workspace's services put together, and not one typed. */
  const derived =
    typed === undefined && named !== undefined && named.host === host && handle.length > 0;
  const login = typed ?? (derived ? named.login : suggestLogin(handle, provider));
  const ok = host !== undefined && isLoginAt(host, login.trim());
  const words = host === undefined ? undefined : form.loginAt[host];
  const fields = (
    <>
      <div className="sc-field-row">
        {providers.length > 1 && (
          <label className="sc-field">
            <span className="sc-field-label">{form.provider}</span>
            <select
              className="sc-input"
              value={host ?? ""}
              onChange={(event) => {
                setHost(event.target.value as ProviderKey);
                // A login typed for one provider is no login at another.
                setTyped(undefined);
              }}
            >
              {providers.map((candidate) => (
                <option key={candidate.key} value={candidate.key}>
                  {candidate.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="sc-field">
          <span className="sc-field-label">{words?.label ?? form.login}</span>
          <input
            className="sc-input"
            value={login}
            maxLength={MAX_LOGIN_LENGTH}
            placeholder={words?.example}
            autoComplete="off"
            spellCheck={false}
            // Put together from a handle that will not do, it is the handle that is marked: nobody
            // typed this one.
            aria-invalid={login !== "" && !ok && (typed !== undefined || of.handleOk)}
            onChange={(event) => setTyped(event.target.value)}
          />
        </label>
      </div>
      {provider !== undefined && (
        <p className="sc-field-hint" aria-live="polite">
          {login.trim() !== "" && !ok
            ? words?.invalid
            : [
                login.trim() === ""
                  ? words?.unnamed(provider.label)
                  : words?.named(login.trim(), provider.label),
                ...(derived ? [form.loginDerived] : []),
              ].join(" ")}
        </p>
      )}
    </>
  );
  return { host, login, ok, fields };
}

export interface AgentLoginFormProps {
  /** The account's handle, from which its login is suggested. */
  readonly handle: string;
  readonly providers: readonly RestProvider[];
  readonly workspace?: RestWorkspace | undefined;
  readonly busy?: boolean | undefined;
  readonly onGive: (login: { readonly host: ProviderKey; readonly login: string }) => void;
}

/** A login given to an account that was made with none (ADR-0393), by an administrator, for good. */
export function AgentLoginForm(props: AgentLoginFormProps) {
  const words = useWords().agents.page.start.account;
  const { host, login, ok, fields } = useLoginFields({
    handle: props.handle,
    handleOk: true,
    providers: props.providers,
    workspace: props.workspace,
  });
  return (
    <form
      className="sc-agent-invitation"
      onSubmit={(event) => {
        event.preventDefault();
        if (ok && host !== undefined) {
          props.onGive({ host, login: login.trim() });
        }
      }}
    >
      {fields}
      <div className="sc-agent-invitation-actions">
        <Button type="submit" disabled={props.busy === true || !ok}>
          {words.give}
        </Button>
      </div>
    </form>
  );
}

export interface AgentAccountFormProps {
  /** A few personas to choose from, rolled again with `onRoll`; none while they are asked for. */
  readonly proposals: readonly RestAgentProposal[];
  /**
   * The proposals could not be read: the form says so, and is filled in by hand, the console
   * drawing the picture of an account that names none.
   */
  readonly proposalsFailed?: boolean | undefined;
  /** Called to roll the proposals again. Left out, there is no such button. */
  readonly onRoll?: (() => void) | undefined;
  /** The providers people sign in through here: what the account's login is at. */
  readonly providers: readonly RestProvider[];
  /**
   * The workspace, whose identity service says what an agent account signs in with (ADR-0089):
   * the login is put together from its names where it names one. Left out, the provider's way.
   */
  readonly workspace?: RestWorkspace | undefined;
  /** The people a manager is chosen among. */
  readonly people: readonly RestPerson[];
  /** Whoever makes the account, who is its manager unless another is chosen. */
  readonly me?: RestPerson | undefined;
  /** Whether the console runs accounts itself: only then is one offered its product's cloud (ADR-0393). */
  readonly cloud?: boolean | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  readonly onSubmit: (input: RestAgentInput) => void;
  readonly onCancel?: (() => void) | undefined;
}

/**
 * "Add an agent account", in what it settles: who the account is, a persona chosen among the
 * proposals and edited; where it works, a machine or, where the console runs accounts itself,
 * its product's cloud (ADR-0393); the account it signs in to this console with, at one of the
 * providers the deployment has, put together from the workspace's services and edited freely;
 * and whom it reports to. It names no project (ADR-0181): an account is put in one later, as
 * any member is. One for the cloud never signs in, so it needs no login, and is made with none
 * unless one is asked for. The one thing the form has to get right is that
 * login, so it says what kind of name it is and when the account has to be there: at a git host,
 * before the account is added, since a login nobody holds there is whoever registers it first.
 * Who makes the account at the provider is the organization's to say, and the form says nothing
 * of it (ADR-0094). A login a member signs in with is not sent until whoever fills the form says
 * that the member is to become the account (ADR-0104).
 */
export function AgentAccountForm(props: AgentAccountFormProps) {
  const words = useWords();
  const form = words.agents.accounts.form;
  const [chosen, setChosen] = useState<RestAgentProposal | undefined>(undefined);
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [typingHandle, setTypingHandle] = useState(false);
  const [title, setTitle] = useState("");
  const [place, setPlace] = useState<"machine" | "cloud">("machine");
  const inCloud = props.cloud === true && place === "cloud";
  const [driver, setDriver] = useState<HostedDriver>(HOSTED_DRIVERS[0]);
  /** Whether one for the cloud is given a login all the same. */
  const [withLogin, setWithLogin] = useState(false);
  const signsIn = !inCloud || withLogin;
  const [manager, setManager] = useState<RestPerson | undefined>(props.me);
  /** The login of the member whom the person said is to become the account, as it was then. */
  const [converting, setConverting] = useState<string | undefined>(undefined);
  const placeName = useId();

  // The first proposal stands chosen as soon as there is one, and again when they are rolled.
  const [first] = props.proposals;
  useEffect(() => {
    if (first !== undefined) {
      setChosen(first);
      setName(first.name);
      setHandle(first.handle);
    }
  }, [first]);

  const choose = (proposal: RestAgentProposal) => {
    setChosen(proposal);
    setName(proposal.name);
    setHandle(proposal.handle);
  };
  const takesHandle = (value: string) => isHandle(value) && !RESERVED_HANDLES.includes(value);
  const handleOk = takesHandle(handle);
  const {
    host,
    login,
    ok: loginOk,
    fields: loginFields,
  } = useLoginFields({
    handle,
    handleOk,
    providers: props.providers,
    workspace: props.workspace,
  });
  // The member who signs in with the login written, if one does: a persona's proposed login may
  // spell a colleague's, and adding the account would make them it for good. An agent account
  // is refused by the console in its own words.
  const spelled = login.trim().toLowerCase();
  const member = signsIn && loginOk ? memberSignedInAs(props.people, host, login) : undefined;
  const convert = member !== undefined && converting === spelled;
  // A persona is a suggestion: an account is made without one, where the proposals could not
  // be read say, and the console then draws its picture.
  const valid =
    name.trim() !== "" &&
    handleOk &&
    (!signsIn || loginOk) &&
    (member === undefined || convert) &&
    manager !== undefined;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || manager === undefined) {
      return;
    }
    props.onSubmit({
      ...(signsIn ? { host, login: login.trim() } : {}),
      ...(inCloud ? { settings: { runs: "hosted", driver } } : {}),
      handle,
      name: name.trim(),
      ...(title.trim() === "" ? {} : { title: title.trim() }),
      ...(chosen === undefined ? {} : { avatarSeed: chosen.seed, avatarParts: chosen.avatarParts }),
      managerId: manager.id,
      ...(convert ? { convert: true } : {}),
    });
  };
  return (
    <form className="sc-form" aria-label={form.aria} onSubmit={submit}>
      <section className="sc-form-part" aria-label={form.who}>
        {/* The way to roll the proposals again stands with the part's title, over all of them. */}
        <div className="sc-section-head">
          <h2 className="sc-section-title">{form.who}</h2>
          {props.onRoll !== undefined && (
            <Button type="button" size="sm" disabled={props.busy === true} onClick={props.onRoll}>
              {form.roll}
            </Button>
          )}
        </div>
        <fieldset className="sc-agent-proposals">
          <legend className="sc-field-label">{form.proposals}</legend>
          <div className="sc-agent-proposal-row">
            {props.proposals.map((proposal) => (
              <button
                key={proposal.seed}
                type="button"
                className={cx(
                  "sc-agent-proposal",
                  chosen?.seed === proposal.seed && "sc-agent-proposal-chosen",
                )}
                aria-pressed={chosen?.seed === proposal.seed}
                disabled={props.busy === true}
                onClick={() => choose(proposal)}
              >
                <AvatarPicture parts={proposal.avatarParts} className="sc-avatar sc-avatar-lg" />
                <span className="sc-name">{proposal.name}</span>
                <span className="sc-fine">@{proposal.handle}</span>
              </button>
            ))}
          </div>
          {props.proposalsFailed === true ? (
            <p className="sc-form-error" role="alert">
              {form.proposalsFailed}
            </p>
          ) : props.proposals.length > 0 ? (
            <p className="sc-field-hint">{form.proposalsHint}</p>
          ) : (
            <p className="sc-field-hint" role="status">
              {words.agents.accounts.loadingProposals}
            </p>
          )}
        </fieldset>
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.name}</span>
            <input
              className="sc-input"
              value={name}
              maxLength={MAX_PERSON_NAME_LENGTH}
              autoComplete="off"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <Field
            label={form.handle}
            problem={
              wrongSoFar(handle, takesHandle, typingHandle)
                ? isHandle(handle)
                  ? form.handleReserved
                  : form.handleProblem
                : undefined
            }
            hint={form.handleHint}
          >
            {(field) => (
              <input
                {...field}
                className="sc-input"
                value={handle}
                maxLength={MAX_HANDLE_LENGTH}
                autoComplete="off"
                spellCheck={false}
                onFocus={() => setTypingHandle(true)}
                onBlur={() => setTypingHandle(false)}
                onChange={(event) => setHandle(event.target.value.toLowerCase())}
              />
            )}
          </Field>
          <label className="sc-field">
            <span className="sc-field-label">{form.title}</span>
            <input
              className="sc-input"
              value={title}
              maxLength={MAX_PERSON_TITLE_LENGTH}
              placeholder={form.titlePlaceholder}
              autoComplete="off"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
        </div>
      </section>
      {props.cloud === true && (
        <section className="sc-form-part" aria-label={form.place.title}>
          <h2 className="sc-section-title">{form.place.title}</h2>
          <ul className="sc-check-list">
            {(["machine", "cloud"] as const).map((where) => (
              <li key={where}>
                <label className="sc-check">
                  <input
                    type="radio"
                    name={placeName}
                    checked={place === where}
                    onChange={() => setPlace(where)}
                  />
                  {form.place[where]}
                </label>
              </li>
            ))}
          </ul>
          {inCloud && (
            <>
              <p className="sc-field-hint">{form.place.cloudHint}</p>
              <div className="sc-field-row">
                <label className="sc-field">
                  <span className="sc-field-label">{form.place.product}</span>
                  <select
                    className="sc-input"
                    value={driver}
                    onChange={(event) => setDriver(event.target.value as HostedDriver)}
                  >
                    {HOSTED_DRIVERS.map((name) => (
                      <option key={name} value={name}>
                        {words.agents.page.settings.runs.drivers[name]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </>
          )}
        </section>
      )}
      <section className="sc-form-part" aria-label={form.signsIn}>
        <h2 className="sc-section-title">{form.signsIn}</h2>
        {inCloud && (
          <>
            <label className="sc-check">
              <input
                type="checkbox"
                checked={withLogin}
                onChange={(event) => setWithLogin(event.target.checked)}
              />
              {form.place.withLogin}
            </label>
            <p className="sc-field-hint">{form.place.withLoginHint}</p>
          </>
        )}
        {signsIn && (
          <>
            <p className="sc-field-hint">{form.signsInHint}</p>
            {loginFields}
          </>
        )}
        {member !== undefined && (
          <Callout tone="warning">
            <p>{form.member.warning(personName(member), member.login)}</p>
            <label className="sc-check">
              <input
                type="checkbox"
                checked={convert}
                disabled={props.busy === true}
                onChange={(event) => setConverting(event.target.checked ? spelled : undefined)}
              />
              {form.member.confirm}
            </label>
          </Callout>
        )}
      </section>
      <section className="sc-form-part" aria-label={form.reports}>
        <h2 className="sc-section-title">{form.reports}</h2>
        <div className="sc-field-row">
          <div className="sc-field">
            <span className="sc-field-label">{form.manager}</span>
            <Picker
              value={manager}
              // An account is made with a manager (ADR-0084): another is chosen in the place of
              // whoever stands there, and the form is never left with none.
              required
              search={peopleSearch(props.people.filter((person) => person.status === "active"))}
              keyOf={(person) => person.id}
              render={(person) => <PersonChip person={person} />}
              renderOption={(person) => <PersonOption person={person} />}
              label={form.manager}
              placeholder={manager === undefined ? words.people.nobody : personName(manager)}
              disabled={props.busy === true}
              onChange={(person) => setManager(person)}
            />
          </div>
        </div>
        <p className="sc-field-hint">{form.managerHint}</p>
      </section>
      {props.error !== undefined && <Callout tone="danger">{props.error}</Callout>}
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !valid}>
          {form.submit}
        </Button>
        {props.onCancel !== undefined && (
          <Button type="button" variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
        <span className="sc-field-hint">{inCloud ? form.nextCloud : form.next}</span>
      </div>
    </form>
  );
}
