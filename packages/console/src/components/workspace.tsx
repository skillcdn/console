import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import {
  isDomain,
  isHandle,
  MAX_MESSENGERS,
  MAX_URL_LENGTH,
  MAX_WORKSPACE_LINE_LENGTH,
  MAX_WORKSPACE_NAME_LENGTH,
  PEOPLE_VISIBILITIES,
  type PeopleVisibility,
  type RestMe,
  type RestPerson,
  type RestProvider,
  type RestWorkspace,
  type RestWorkspacePatch,
  type RestWorkspaceUsage,
  SERVICE_ROLES,
  type ServiceProblem,
  type ServiceRole,
  serviceAsTyped,
  serviceProblemOf,
  serviceShapeOf,
  WEEK_STARTS,
  type WeekStart,
} from "../api.js";
import type { Messages } from "../i18n/en.js";
import { DEFAULT_LANGUAGES, packFor, useLanguage, useWords } from "../i18n/index.js";
import {
  messengersOf,
  namedServicesOf,
  SERVICE_PROVIDERS,
  type ServiceProvider,
  serviceAccountOf,
  serviceNamesOf,
  serviceProviderOf,
} from "../services.js";
import { NotSent } from "../use-action.js";
import { CONSOLE_LANGUAGES } from "../vocabulary.js";
import {
  outsideHref,
  publicWordsProblem,
  WORKSPACE_ADDRESSES,
  WORKSPACE_LINES,
  type WorkspaceLine,
  type WorkspaceLineProblem,
  workspaceLineProblem,
} from "../workspace-lines.js";
import { changedOf } from "./changed.js";
import { Field, unlessTold } from "./field.js";
import { Icon } from "./icon.js";
import { Picker } from "./picker.js";
import { POPOVERS, useListPopover } from "./popover.js";
import { peopleSearch } from "./searches.js";
import { Button, formatBytes, Meter, PersonChip, PersonOption, personName } from "./ui.js";

// The workspace's own settings (ADR-0035), as an administrator keeps them on the Settings page:
// read by everyone, so that a member knows what the board shows them; changed on a form of
// their own, each setting a row with its words beside its control. Takes its data as props and
// nothing from the network.

/** What a workspace is set to until an administrator says otherwise. */
export const DEFAULT_PEOPLE_VISIBILITY: PeopleVisibility = "everyone";

/** Who sees whom, as the workspace says, or the default where nobody is signed in, whom it says nothing. */
export function peopleVisibilityOf(workspace: RestWorkspace | undefined): PeopleVisibility {
  return workspace?.peopleVisibility ?? DEFAULT_PEOPLE_VISIBILITY;
}

/** The day the calendars begin a week on, as the workspace says, or the system default. */
export function weekStartOf(workspace: RestWorkspace | undefined): WeekStart {
  return workspace?.weekStart ?? "auto";
}

/** The workspace's time zone, or none. */
export function timeZoneOf(workspace: RestWorkspace | undefined): string | undefined {
  return workspace?.timeZone ?? undefined;
}

/** The workspace's language (ADR-0081), or none. */
export function workspaceLanguageOf(workspace: RestWorkspace | undefined): string | undefined {
  return workspace?.language ?? undefined;
}

/**
 * What the workspace says to whoever is not in (ADR-0346, ADR-0347), as the form holds it: the
 * line of the sign-in page and the address it leads to, whom to ask about what the console
 * keeps, and the address of a policy of its own; empty each for none.
 */
const LINES = WORKSPACE_LINES;
const ADDRESSES = WORKSPACE_ADDRESSES;

/**
 * What changed of the workspace's lines, as the patch says it: each trimmed, and `null` where
 * one was emptied. `before` is what the workspace says, `now` what the form holds.
 */
export function workspaceLinesPatch(
  before: Readonly<Record<WorkspaceLine, string>>,
  now: Readonly<Record<WorkspaceLine, string>>,
): Partial<Record<WorkspaceLine, string | null>> {
  return Object.fromEntries(
    LINES.filter((line) => now[line].trim() !== before[line]).map((line) => [
      line,
      now[line].trim() === "" ? null : now[line].trim(),
    ]),
  );
}

/**
 * Another name for the workspace, as the patch says it: `opened` is what it was called as the
 * form opened, `typed` what the field holds, and `stands` what it is called now, which the
 * field says where somebody else named it meanwhile.
 */
export function workspaceNamePatch(
  opened: string,
  typed: string,
  stands: string,
): Pick<RestWorkspacePatch, "name"> {
  const to = typed.trim();
  return to === opened ? {} : { name: { from: stands, to } };
}

/** A line of the workspace as it stands; empty where there is none, or where nobody says. */
const lineOf = (workspace: RestWorkspace | undefined, line: WorkspaceLine): string =>
  workspace?.[line] ?? "";

/** A language as it calls itself, `한국어`, from the packs the package ships; the tag where none speaks it. */
const languageLabel = (tag: string): string => packFor(tag, DEFAULT_LANGUAGES)?.label ?? tag;

/** The zones this browser knows, for the picker to offer; none where it cannot say. */
export function knownTimeZones(): readonly string[] {
  try {
    const intl = Intl as typeof Intl & {
      readonly supportedValuesOf?: (key: "timeZone") => string[];
    };
    return intl.supportedValuesOf?.("timeZone") ?? [];
  } catch {
    return [];
  }
}

/** The zone this device keeps time in, as the browser says; none where it cannot say. */
export function deviceTimeZone(): string | undefined {
  try {
    const zone = new Intl.DateTimeFormat().resolvedOptions().timeZone;
    return zone === undefined || zone === "" ? undefined : zone;
  } catch {
    return undefined;
  }
}

/** A zone's offset from UTC at a moment, as `UTC+09:00`; none where the browser cannot say. */
export function offsetOf(zone: string, at: Date): string | undefined {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "longOffset" })
      .formatToParts(at)
      .find((part) => part.type === "timeZoneName")?.value;
    if (name === undefined) {
      return undefined;
    }
    return name === "GMT" ? "UTC+00:00" : name.replace(/^GMT/, "UTC");
  } catch {
    return undefined;
  }
}

export interface TimeZoneOption {
  readonly name: string;
  /** The offset now, for the person to tell zones apart by; none where the browser cannot say. */
  readonly offset: string | undefined;
}

export interface TimeZoneGroup {
  /** The area before the slash, `Asia` of `Asia/Seoul`; empty for a zone with none, such as `UTC`. */
  readonly area: string;
  readonly zones: readonly TimeZoneOption[];
}

/**
 * Zones for a picker: by their area, the areas in order, each zone with its offset at `at`; the
 * zones with no area first, since `UTC` is one. `extra` zones the browser does not list, the one
 * set and the device's, are offered too, so that the picker always shows what is chosen.
 */
export function timeZoneGroups(
  zones: readonly string[],
  at: Date,
  extra: readonly (string | undefined)[] = [],
): TimeZoneGroup[] {
  const names = new Set(zones);
  for (const name of extra) {
    if (name !== undefined && name !== "") {
      names.add(name);
    }
  }
  const groups = new Map<string, TimeZoneOption[]>();
  for (const name of [...names].sort((a, b) => a.localeCompare(b, "en"))) {
    const slash = name.indexOf("/");
    const area = slash < 0 ? "" : name.slice(0, slash);
    const list = groups.get(area) ?? [];
    list.push({ name, offset: offsetOf(name, at) });
    groups.set(area, list);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => (a === "" ? -1 : b === "" ? 1 : a.localeCompare(b, "en")))
    .map(([area, options]) => ({ area, zones: options }));
}

/** A zone as the picker shows it: its name, and its offset where known. */
const labelOf = (zone: TimeZoneOption): string =>
  zone.offset === undefined ? zone.name : `${zone.name} (${zone.offset})`;

export interface WorkspaceSettingsViewProps {
  readonly workspace: RestWorkspace;
  /**
   * The console's version with the range of command versions it takes, as `GET /api/v1/me`
   * says them (ADR-0025): shown first, so that whoever keeps the agents' commands up to date
   * reads here which console they must match. Left out, nothing is said.
   */
  readonly console?: RestMe["console"];
}

/** The settings as they stand, one row each; where they are changed is the page's business. */
export function WorkspaceSettingsView(props: WorkspaceSettingsViewProps) {
  const words = useWords();
  const settings = words.settings.workspace;
  const zone = timeZoneOf(props.workspace);
  const device = deviceTimeZone();
  const offset = zone === undefined ? undefined : offsetOf(zone, new Date());
  const language = workspaceLanguageOf(props.workspace);
  const said = (line: WorkspaceLine, address: WorkspaceLine) => {
    const words = lineOf(props.workspace, line);
    const leads = outsideHref(lineOf(props.workspace, address));
    return (
      <>
        {words === "" && leads === undefined ? settings.lineNone : words}
        {leads !== undefined && (
          <span className={words === "" ? undefined : "sc-settings-note"}>{leads}</span>
        )}
      </>
    );
  };
  return (
    <dl className="sc-settings-list">
      <div className="sc-settings-item">
        <dt>{settings.name}</dt>
        <dd>{props.workspace.name}</dd>
      </div>
      {props.console !== undefined && (
        <div className="sc-settings-item">
          <dt>{settings.consoleVersion}</dt>
          <dd>
            {props.console.version}
            <span className="sc-settings-note">
              {settings.consoleTakes(props.console.clientRange)}
            </span>
          </dd>
        </div>
      )}
      <div className="sc-settings-item">
        <dt>{settings.peopleVisibility}</dt>
        <dd>{words.vocabulary.peopleVisibility[peopleVisibilityOf(props.workspace)]}</dd>
      </div>
      <div className="sc-settings-item">
        <dt>{settings.weekStart}</dt>
        <dd>{words.vocabulary.weekStart[weekStartOf(props.workspace)]}</dd>
      </div>
      <div className="sc-settings-item">
        <dt>{settings.timeZone}</dt>
        <dd>
          {zone === undefined ? (
            settings.timeZoneNone
          ) : (
            <>
              {zone}
              {offset !== undefined && <span className="sc-muted"> ({offset})</span>}
            </>
          )}
          {device !== undefined && device !== zone && (
            <span className="sc-settings-note">{settings.timeZoneDevice(device)}</span>
          )}
        </dd>
      </div>
      <div className="sc-settings-item">
        <dt>{settings.language}</dt>
        <dd>{language === undefined ? settings.languageNone : languageLabel(language)}</dd>
      </div>
      <div className="sc-settings-item">
        <dt>{settings.signInNote}</dt>
        <dd>{said("signInNote", "signInLink")}</dd>
      </div>
      <div className="sc-settings-item">
        <dt>{settings.contact}</dt>
        <dd>{said("contact", "policyLink")}</dd>
      </div>
    </dl>
  );
}

/** What no administrator can remove here: where one is full, only whoever runs the console makes room. */
const KEPT_FOR_GOOD: ReadonlySet<string> = new Set(["projects", "storedBytes"]);

/** What a count of one of the workspace's bounds reads as: bytes as a size, the rest as a number of the page's language. */
function usageFigure(bound: string, value: number, tag: string): string {
  return bound === "storedBytes" ? formatBytes(value) : new Intl.NumberFormat(tag).format(value);
}

/**
 * What the workspace holds against what it may (ADR-0365), for an administrator: a row a thing
 * counted, with its bound and how near it stands where the deployment set one, and what there
 * is alone where it set none. Where one is full it says
 * what makes room again, by what an administrator can do here. What a bound costs is between the
 * workspace and whoever runs the console, who reads the same of it with a sentence of their own.
 */
export function WorkspaceUsageView(props: {
  readonly usage: RestWorkspaceUsage;
  /** What is said where one is full, in place of what an administrator of the workspace can do. */
  readonly fullNote?: string | undefined;
}) {
  const words = useWords().settings.usage;
  const { tag } = useLanguage();
  const names: Readonly<Record<string, string>> = words.bounds;
  // A thing a later console counts is shown by the name it was sent under.
  const nameOf = (bound: string): string =>
    Object.hasOwn(names, bound) ? (names[bound] ?? bound) : bound;
  const full = props.usage.items.filter((item) => item.limit !== null && item.used >= item.limit);
  const kept = full.filter((item) => KEPT_FOR_GOOD.has(item.bound));
  return (
    <div className="sc-usage">
      {props.usage.items.map((item) => {
        const used = usageFigure(item.bound, item.used, tag);
        if (item.limit === null) {
          return <Meter key={item.bound} label={nameOf(item.bound)} figure={used} />;
        }
        const at = item.used >= item.limit;
        return (
          <Meter
            key={item.bound}
            label={nameOf(item.bound)}
            share={item.limit === 0 ? 1 : item.used / item.limit}
            figure={words.of(used, usageFigure(item.bound, item.limit, tag))}
            note={at ? words.full : item.near ? words.near : undefined}
            tone={at ? "danger" : item.near ? "warning" : undefined}
          />
        );
      })}
      {props.fullNote !== undefined ? (
        full.length > 0 && <p className="sc-settings-hint">{props.fullNote}</p>
      ) : (
        <>
          {full.length > kept.length && <p className="sc-settings-hint">{words.fullNote}</p>}
          {kept.length > 0 && <p className="sc-settings-hint">{words.fullKeptNote}</p>}
        </>
      )}
    </div>
  );
}

export interface WorkspaceSettingsFormProps {
  readonly workspace: RestWorkspace;
  readonly busy?: boolean | undefined;
  /** Called with what changed; nothing is sent when nothing did. */
  readonly onSubmit: (patch: RestWorkspacePatch) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** What the form says at a line's field of what is wrong with it, in the pack's words. */
export function workspaceLineWords(
  settings: {
    readonly addressProblem: string;
    readonly lineProblem: { readonly unseen: string; readonly hidden: string };
  },
  problem: WorkspaceLineProblem,
): string {
  return problem === "address" ? settings.addressProblem : settings.lineProblem[problem];
}

/** Where an administrator changes the workspace's settings (ADR-0035). */
export function WorkspaceSettingsForm(props: WorkspaceSettingsFormProps) {
  const words = useWords();
  const settings = words.settings.workspace;
  const ids = { name: useId(), people: useId(), week: useId(), zone: useId(), language: useId() };
  const lineId = useId();
  // What the person changed is what differs from the workspace the form opened on: the page
  // reads the workspace again while the form is open, and what somebody else changed meanwhile
  // is no change of this form's to undo.
  const [current] = useState(() => ({
    name: props.workspace.name,
    peopleVisibility: peopleVisibilityOf(props.workspace),
    weekStart: weekStartOf(props.workspace),
    timeZone: timeZoneOf(props.workspace) ?? "",
    language: workspaceLanguageOf(props.workspace) ?? "",
    lines: Object.fromEntries(LINES.map((line) => [line, lineOf(props.workspace, line)])) as Record<
      WorkspaceLine,
      string
    >,
  }));
  const [name, setName] = useState(current.name);
  const renamed = workspaceNamePatch(current.name, name, props.workspace.name);
  const unnamed = renamed.name === undefined ? undefined : publicWordsProblem(renamed.name.to);
  const nameProblem = unnamed === undefined ? undefined : workspaceLineWords(settings, unnamed);
  const [lines, setLines] = useState(current.lines);
  // A line the console will not take is said at its field, and the form is not sent: an address
  // its pages would not show, or words with nothing in them a reader sees (`workspaceLineProblem`).
  const problemOf = (line: WorkspaceLine): string | undefined => {
    const problem = workspaceLineProblem(line, lines[line]);
    return problem === undefined ? undefined : workspaceLineWords(settings, problem);
  };
  const [peopleVisibility, setPeopleVisibility] = useState<PeopleVisibility>(
    current.peopleVisibility,
  );
  const [weekStart, setWeekStart] = useState<WeekStart>(current.weekStart);
  const [timeZone, setTimeZone] = useState(current.timeZone);
  const [language, setLanguage] = useState(current.language);
  const device = useMemo(deviceTimeZone, []);
  // UTC is offered whatever the browser lists, beside the zone set and the device's.
  const groups = useMemo(
    () => timeZoneGroups(knownTimeZones(), new Date(), ["UTC", current.timeZone, device]),
    [current.timeZone, device],
  );
  const patch: RestWorkspacePatch = {
    ...renamed,
    ...(peopleVisibility === current.peopleVisibility ? {} : { peopleVisibility }),
    ...(weekStart === current.weekStart ? {} : { weekStart }),
    ...(timeZone === current.timeZone ? {} : { timeZone: timeZone === "" ? null : timeZone }),
    ...(language === current.language
      ? {}
      : {
          language: CONSOLE_LANGUAGES.find((candidate) => candidate === language) ?? null,
        }),
    ...workspaceLinesPatch(current.lines, lines),
  };
  const changed = Object.keys(patch).length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    // The browser holds a form with a field it was told is wrong; so does the form itself.
    if (
      changed &&
      nameProblem === undefined &&
      !LINES.some((line) => problemOf(line) !== undefined)
    ) {
      props.onSubmit(patch);
    }
  };
  return (
    <form className="sc-form sc-settings-form" aria-label={settings.aria} onSubmit={submit}>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.name}>
            {settings.name}
          </label>
          <p className="sc-settings-hint" id={`${ids.name}-hint`}>
            {settings.nameHint}
          </p>
        </div>
        <div className="sc-settings-control">
          <input
            id={ids.name}
            ref={unlessTold(nameProblem)}
            className="sc-input"
            type="text"
            value={name}
            maxLength={MAX_WORKSPACE_NAME_LENGTH}
            autoComplete="off"
            aria-invalid={nameProblem !== undefined}
            aria-describedby={
              nameProblem === undefined
                ? `${ids.name}-hint`
                : `${ids.name}-problem ${ids.name}-hint`
            }
            onChange={(event) => setName(event.target.value)}
          />
          {nameProblem !== undefined && (
            <span id={`${ids.name}-problem`} className="sc-form-error" role="alert">
              {nameProblem}
            </span>
          )}
          {props.workspace.name !== current.name && (
            <span className="sc-settings-note" role="status">
              {settings.nameNow(props.workspace.name)}
            </span>
          )}
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.people}>
            {settings.peopleVisibility}
          </label>
          <p className="sc-settings-hint">{settings.peopleVisibilityHint}</p>
        </div>
        <div className="sc-settings-control">
          <select
            id={ids.people}
            className="sc-input"
            value={peopleVisibility}
            onChange={(event) => setPeopleVisibility(event.target.value as PeopleVisibility)}
          >
            {PEOPLE_VISIBILITIES.map((candidate) => (
              <option key={candidate} value={candidate}>
                {words.vocabulary.peopleVisibility[candidate]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.week}>
            {settings.weekStart}
          </label>
          <p className="sc-settings-hint">{settings.weekStartHint}</p>
        </div>
        <div className="sc-settings-control">
          <select
            id={ids.week}
            className="sc-input"
            value={weekStart}
            onChange={(event) => setWeekStart(event.target.value as WeekStart)}
          >
            {WEEK_STARTS.map((candidate) => (
              <option key={candidate} value={candidate}>
                {words.vocabulary.weekStart[candidate]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.zone}>
            {settings.timeZone}
          </label>
          <p className="sc-settings-hint">{settings.timeZoneHint}</p>
        </div>
        <div className="sc-settings-control">
          <select
            id={ids.zone}
            className="sc-input"
            value={timeZone}
            onChange={(event) => setTimeZone(event.target.value)}
          >
            <option value="">{settings.timeZoneNone}</option>
            {groups.map((group) =>
              group.area === "" ? (
                group.zones.map((zone) => (
                  <option key={zone.name} value={zone.name}>
                    {labelOf(zone)}
                  </option>
                ))
              ) : (
                <optgroup key={group.area} label={group.area}>
                  {group.zones.map((zone) => (
                    <option key={zone.name} value={zone.name}>
                      {labelOf(zone)}
                    </option>
                  ))}
                </optgroup>
              ),
            )}
          </select>
          {device !== undefined && device !== timeZone && (
            <Button variant="ghost" size="sm" onClick={() => setTimeZone(device)}>
              {settings.timeZoneUseDevice(device)}
            </Button>
          )}
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.language}>
            {settings.language}
          </label>
          <p className="sc-settings-hint">{settings.languageHint}</p>
        </div>
        <div className="sc-settings-control">
          <select
            id={ids.language}
            className="sc-input"
            value={language}
            onChange={(event) => setLanguage(event.target.value)}
          >
            <option value="">{settings.languageNone}</option>
            {CONSOLE_LANGUAGES.map((candidate) => (
              <option key={candidate} value={candidate} lang={candidate}>
                {languageLabel(candidate)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {LINES.map((line) => {
        const address = ADDRESSES.includes(line);
        const problem = problemOf(line);
        return (
          <div key={line} className="sc-settings-row">
            <div>
              <label className="sc-settings-label" htmlFor={`${lineId}-${line}`}>
                {settings[line]}
              </label>
              <p className="sc-settings-hint" id={`${lineId}-${line}-hint`}>
                {settings[`${line}Hint`]}
              </p>
            </div>
            <div className="sc-settings-control">
              <input
                id={`${lineId}-${line}`}
                ref={unlessTold(problem)}
                className="sc-input"
                type={address ? "url" : "text"}
                inputMode={address ? "url" : undefined}
                value={lines[line]}
                maxLength={address ? MAX_URL_LENGTH : MAX_WORKSPACE_LINE_LENGTH}
                placeholder={address ? "https://" : undefined}
                autoComplete="off"
                aria-invalid={problem !== undefined}
                aria-describedby={
                  problem === undefined
                    ? `${lineId}-${line}-hint`
                    : `${lineId}-${line}-problem ${lineId}-${line}-hint`
                }
                onChange={(event) => setLines({ ...lines, [line]: event.target.value })}
              />
              {problem !== undefined && (
                <span id={`${lineId}-${line}-problem`} className="sc-form-error" role="alert">
                  {problem}
                </span>
              )}
            </div>
          </div>
        );
      })}
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !changed}>
          {settings.save}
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

/** The kinds a role's service is chosen among: the ones the package knows for it. */
const kindsFor = (role: ServiceRole): readonly ServiceProvider[] =>
  SERVICE_PROVIDERS.filter((provider) => provider.roles.includes(role));

/**
 * The parameters the form asks of a kind the package knows, as its shape names them, beside the
 * account's template, which the form asks last and only of a kind that has one.
 */
const parametersOf = (kind: string): readonly string[] =>
  (serviceShapeOf(kind)?.parameters ?? []).filter((name) => name !== "account");

/** Whether the form knows a kind for a role, and asks for it by what it takes. */
const isKnownFor = (role: ServiceRole, kind: string | undefined): boolean =>
  kindsFor(role).some((provider) => provider.kind === kind);

/** The roles a workspace names one service for; its messengers are a list (ADR-0324). */
const ONE_EACH = ["identity", "git"] as const satisfies readonly ServiceRole[];

/** The forms of account a git host has, for the kinds that have more than a person's. */
const FORMS = ["user", "service"] as const;

/** The pack's word for a value's name where it has one, and the name as it came where it has none. */
const shownWord = (words: Readonly<Record<string, string>>, name: string): string =>
  Object.hasOwn(words, name) ? (words[name] ?? name) : name;

/** One service as it stands: what people call it, its values, and what an agent is called there. */
function ServiceLine(props: {
  readonly service: Readonly<Record<string, string>>;
  readonly account: string | undefined;
}) {
  const words = useWords().settings.services;
  const { service } = props;
  // The values the console knows of this kind: what its shape names, and no value of another
  // kind that happens to be called the same.
  const known = serviceShapeOf(service.kind ?? "")?.parameters ?? [];
  return (
    <>
      {serviceProviderOf(service.kind ?? "").name}
      {Object.entries(service)
        .filter(([name]) => name !== "kind")
        .map(([name, value]) => (
          <span key={name} className="sc-muted">
            {" "}
            {/* A value of a kind the console knows is called by the pack's word, and a form of
                account by what it is; another kind's stands as it came. */}
            · {known.includes(name) ? shownWord(words.shown, name) : name}:{" "}
            {known.includes(name) && name === "form" ? shownWord(words.shownForms, value) : value}
          </span>
        ))}
      {props.account !== undefined && (
        <span className="sc-settings-note">{words.example(props.account)}</span>
      )}
    </>
  );
}

/**
 * The services a workspace's agents work with (ADR-0089), as they stand: a row for each role,
 * which says so where it has none, and the messengers a line each within theirs (ADR-0324).
 */
export function WorkspaceServicesView(props: { readonly workspace: RestWorkspace }) {
  const words = useWords().settings.services;
  const { workspace } = props;
  const names = serviceNamesOf(workspace, "mira");
  const named = namedServicesOf(workspace.services);
  return (
    <dl className="sc-settings-list">
      <div className="sc-settings-item">
        <dt>{words.handle}</dt>
        <dd>{workspace.handle ?? words.none}</dd>
      </div>
      <div className="sc-settings-item">
        <dt>{words.domain}</dt>
        <dd>{workspace.domain ?? words.none}</dd>
      </div>
      {SERVICE_ROLES.map((role) => {
        const services = named.filter((one) => one.role === role);
        return (
          <div key={role} className="sc-settings-item">
            <dt>{words.roles[role]}</dt>
            {services.length === 0 ? (
              <dd>{words.none}</dd>
            ) : (
              <dd className="sc-services">
                {services.map(({ service }) => (
                  <div key={service.kind ?? ""}>
                    <ServiceLine service={service} account={serviceAccountOf(service, names)} />
                  </div>
                ))}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

export interface WorkspaceServicesFormProps {
  readonly workspace: RestWorkspace;
  /**
   * The ways people sign in to the console: a service to sign in through is chosen among those,
   * since the console refuses any other. Every kind the package knows is offered without it.
   */
  readonly signIn?: readonly Pick<RestProvider, "key">[] | undefined;
  readonly busy?: boolean | undefined;
  /**
   * Called, where something was changed here, with what is to be sent for it: these changes
   * laid on `workspace` as it is at the press. It names nothing where that is what stands
   * already, as where somebody else made the same change meanwhile: the person is done all the
   * same, and there is nothing to send. `laidOn` lays them on a workspace read since, for a
   * save that reads it first and so undoes nothing the page has not heard of yet; it throws,
   * with what to say to the person, where that one has no room for a messenger added here.
   */
  readonly onSubmit: (
    patch: RestWorkspacePatch,
    laidOn: (now: RestWorkspace) => RestWorkspacePatch,
  ) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** A service as it stands or is sent: its kind and its parameters. */
type Service = Readonly<Record<string, string>>;

/** A service as it is typed: its kind, `""` for none, and its parameters. */
export type ServiceDraft = Service;

const draftOf = (service: Service | undefined): ServiceDraft =>
  service === undefined ? { kind: "" } : { ...service };

/** A draft as it is sent: nothing for none, no parameter left empty, and what was typed read as what is meant (`serviceAsTyped`). */
const serviceOf = (draft: ServiceDraft): Service | null => {
  const kind = (draft.kind ?? "").trim();
  if (kind.length === 0) {
    return null;
  }
  const service: Record<string, string> = { kind };
  for (const [name, value] of Object.entries(draft)) {
    if (name !== "kind" && value.trim().length > 0) {
      service[name] = value.trim();
    }
  }
  return serviceAsTyped(service);
};

/** The kind a draft names, as it would be kept; `""` where it names none. */
const kindOf = (draft: ServiceDraft): string => serviceOf(draft)?.kind ?? "";

const same = (a: Service | null, b: Service | null): boolean =>
  JSON.stringify(a === null ? null : Object.entries(a).sort()) ===
  JSON.stringify(b === null ? null : Object.entries(b).sort());

/** A service as the form holds it while it is open. */
export interface ServiceHeld {
  readonly draft: ServiceDraft;
  /** Whether it is one the form does not know, which is asked for its name as long as it stands. */
  readonly other: boolean;
  /** The service the form opened on, for one that stood already. */
  readonly came?: ServiceDraft | undefined;
}

const heldOf = (role: ServiceRole, service: Service | undefined): ServiceHeld => ({
  draft: draftOf(service),
  other: service !== undefined && !isKnownFor(role, service.kind),
  came: service,
});

/**
 * A service under another name: with none of what was typed for the one before it, which the
 * form may not even show, and as it came where the name is the one it came with.
 */
export function serviceNamed(held: ServiceHeld, kind: string): ServiceHeld {
  const came = held.came?.kind === kindOf({ kind }) ? held.came : undefined;
  return { ...held, draft: { ...came, kind } };
}

/** A messenger of the form's list, under a number that stays its own while the form is open. */
export interface MessengerSlot extends ServiceHeld {
  readonly key: number;
  /** Whether it was added while the form was open: its first field is where the typing goes on. */
  readonly added?: true | undefined;
}

/** What the services form holds while it is open: the names as typed, and each service. */
export interface WorkspaceServicesHeld {
  readonly handle: string;
  readonly domain: string;
  readonly services: Readonly<Record<(typeof ONE_EACH)[number], ServiceHeld>>;
  readonly slots: readonly MessengerSlot[];
}

/** The form as it opens on a workspace: what the workspace names, each messenger in a slot of its own. */
export function workspaceServicesHeld(workspace: RestWorkspace): WorkspaceServicesHeld {
  return {
    handle: workspace.handle ?? "",
    domain: workspace.domain ?? "",
    services: {
      identity: heldOf("identity", workspace.services?.identity),
      git: heldOf("git", workspace.services?.git),
    },
    slots: messengersOf(workspace.services).map((service, key) => ({
      key,
      ...heldOf("messenger", service),
    })),
  };
}

/** The kinds of messenger still to add: those the form knows and no messenger of the list is. */
export function messengersToAdd(slots: readonly MessengerSlot[]): readonly ServiceProvider[] {
  return kindsFor("messenger").filter(
    (provider) => !slots.some((slot) => kindOf(slot.draft) === provider.kind),
  );
}

/** The list with one more messenger below the last, of a kind the form knows or, with none given, of another. */
export function messengerAdded(
  slots: readonly MessengerSlot[],
  kind: string | undefined,
): readonly MessengerSlot[] {
  const key = Math.max(-1, ...slots.map((slot) => slot.key)) + 1;
  return [...slots, { key, draft: { kind: kind ?? "" }, other: kind === undefined, added: true }];
}

/** The list with one of its messengers as it is typed now, the others as they were. */
export function messengerChanged(
  slots: readonly MessengerSlot[],
  key: number,
  held: ServiceHeld,
): readonly MessengerSlot[] {
  return slots.map((slot) => (slot.key === key ? { ...slot, ...held } : slot));
}

/** The list without one of its messengers. */
export function messengerRemoved(
  slots: readonly MessengerSlot[],
  key: number,
): readonly MessengerSlot[] {
  return slots.filter((slot) => slot.key !== key);
}

/** What is wrong with a service as the form holds it: with it alone, or that the list names it above. */
export type HeldProblem = ServiceProblem | { readonly what: "twice"; readonly kind: string };

/** What keeps the form from saving, each beside what it is about; `any` where there is something. */
export interface WorkspaceServicesProblems {
  readonly handle: boolean;
  readonly domain: boolean;
  readonly services: Readonly<Record<(typeof ONE_EACH)[number], HeldProblem | undefined>>;
  /** One for each messenger of the list, in its order. */
  readonly messengers: readonly (HeldProblem | undefined)[];
  readonly any: boolean;
}

/** What is wrong with what the form holds. A field left empty is none of it: the browser asks for one that is needed. */
export function workspaceServicesProblems(held: WorkspaceServicesHeld): WorkspaceServicesProblems {
  const short = held.handle.trim().toLowerCase();
  const web = held.domain.trim().toLowerCase();
  const problemOf = (role: ServiceRole, one: ServiceHeld): HeldProblem | undefined => {
    const service = serviceOf(one.draft);
    if (service === null) {
      // A name of blanks is no name, and the browser takes it for one.
      return one.draft.kind === "" ? undefined : { what: "kind" };
    }
    return serviceProblemOf(role, service);
  };
  const services = {
    identity: problemOf("identity", held.services.identity),
    git: problemOf("git", held.services.git),
  };
  const kinds = held.slots.map((slot) => serviceOf(slot.draft)?.kind);
  const messengers = held.slots.map((slot, index): HeldProblem | undefined => {
    const problem = problemOf("messenger", slot);
    const kind = kinds[index];
    // A messenger is named once: the card that names a kind a card above it holds says so.
    return problem === undefined && kind !== undefined && kinds.indexOf(kind) < index
      ? { what: "twice", kind }
      : problem;
  });
  const handle = short.length > 0 && !isHandle(short);
  const domain = web.length > 0 && !isDomain(web);
  const any =
    handle ||
    domain ||
    [...Object.values(services), ...messengers].some((one) => one !== undefined);
  return { handle, domain, services, messengers, any };
}

/**
 * What a service was changed to on the form, laid on the one that stands now: that one's
 * values, with those changed here over them and those emptied here gone, so that a value
 * somebody else set meanwhile stays. Where none of its kind stands, it is what the person sees.
 */
function laidOn(stands: Service | null, came: Service | undefined, here: Service): Service {
  if (stands === null || stands.kind !== here.kind) {
    return here;
  }
  // Under another name than it came with, every value of it was typed here.
  const opened: Service = came !== undefined && came.kind === here.kind ? came : {};
  return Object.fromEntries([
    ...Object.entries(stands).filter(
      ([name]) => !Object.hasOwn(opened, name) || Object.hasOwn(here, name),
    ),
    ...Object.entries(here).filter(
      ([name, value]) => !Object.hasOwn(opened, name) || opened[name] !== value,
    ),
  ]);
}

/**
 * The messengers with what was done to them on the form, laid on the list that stands now and
 * in its order. A card taken off is off the list, and one left alone is as somebody else left
 * it, gone where they took it off. One changed here has these changes laid on it, under
 * another name in its place, and is put back where they took it off. One added here comes
 * last; where they added the same kind meanwhile, what was typed here is laid on theirs.
 */
function messengersLaid(
  opened: readonly Service[],
  slots: readonly MessengerSlot[],
  stand: readonly Service[],
): readonly Service[] {
  const cards = slots.flatMap(({ came, draft }) => {
    const here = serviceOf(draft);
    return here === null ? [] : [{ came, here }];
  });
  // Each that stands is one the form opened on, whose card is known by what it came as, or one
  // that somebody else added.
  const unmet = [...opened];
  const met = stand.map((stands) => {
    const at = unmet.findIndex((came) => came.kind === stands.kind);
    return { stands, came: at === -1 ? undefined : unmet.splice(at, 1)[0] };
  });
  const theirs = met.filter(({ came }) => came === undefined).map(({ stands }) => stands.kind);
  const laid = met.flatMap(({ stands, came }): readonly Service[] => {
    if (came === undefined) {
      const typed = cards.find((card) => card.here.kind === stands.kind);
      return [typed === undefined ? stands : laidOn(stands, typed.came, typed.here)];
    }
    const card = cards.find((one) => one.came === came);
    return card === undefined || theirs.includes(card.here.kind)
      ? []
      : [laidOn(stands, came, card.here)];
  });
  const last = cards.filter(
    ({ came, here }) =>
      !laid.some((one) => one.kind === here.kind) && (came === undefined || !same(came, here)),
  );
  return [...laid, ...last.map(({ here }) => here)];
}

/**
 * What the form sends: what was changed on it since `opened`, the workspace it opened on, laid
 * on `now`, the workspace as it stands, and nothing of what is so already. Two administrators
 * who have the form open at once so undo nothing of each other's: what this one left alone is
 * not sent, or, within the list of messengers and within one service, which are sent whole, is
 * sent as it stands. The messengers go with their first by the name a console of before the
 * list reads (ADR-0324).
 */
export function workspaceServicesPatch(
  opened: RestWorkspace,
  held: WorkspaceServicesHeld,
  now: RestWorkspace,
): RestWorkspacePatch {
  const short = held.handle.trim().toLowerCase();
  const web = held.domain.trim().toLowerCase();
  const namesOf = ({ handle, domain }: RestWorkspace) => ({ handle, domain });
  const patch: RestWorkspacePatch = changedOf(
    namesOf(opened),
    { handle: short === "" ? null : short, domain: web === "" ? null : web },
    namesOf(now),
  );
  const services: NonNullable<RestWorkspacePatch["services"]> = {};
  for (const role of ONE_EACH) {
    const came = opened.services?.[role];
    const here = serviceOf(held.services[role].draft);
    const stands = now.services?.[role] ?? null;
    const next = here === null ? null : laidOn(stands, came, here);
    if (!same(here, came ?? null) && !same(next, stands)) {
      services[role] = next;
    }
  }
  const stand = messengersOf(now.services);
  const messengers = messengersLaid(messengersOf(opened.services), held.slots, stand);
  if (
    messengers.length !== stand.length ||
    messengers.some((one, index) => !same(one, stand[index] ?? null))
  ) {
    services.messengers = [...messengers];
    services.messenger = messengers[0] ?? null;
  }
  if (Object.keys(services).length > 0) {
    patch.services = services;
  }
  return patch;
}

/**
 * What people call the messengers somebody else added while the form was open, where a
 * workspace has no room for these beside the ones the form holds; none where it has.
 */
export function messengersWithoutRoom(
  opened: RestWorkspace,
  held: WorkspaceServicesHeld,
  now: RestWorkspace,
): readonly string[] {
  const before = messengersOf(opened.services);
  const stand = messengersOf(now.services);
  if (messengersLaid(before, held.slots, stand).length <= MAX_MESSENGERS) {
    return [];
  }
  const known = [...before.map((one) => one.kind), ...held.slots.map((slot) => kindOf(slot.draft))];
  return stand
    .filter((one) => !known.includes(one.kind))
    .map((one) => serviceProviderOf(one.kind ?? "").name);
}

/** What a value looks like, in the field that asks for it. */
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  organization: "acme",
  group: "acme",
  host: "gitlab.acme.example",
  workspace: "acme.slack.com",
  server: "112233445566778899",
};

/**
 * What an agent would be called at a service: the name, or which of the workspace's names it
 * waits for; nothing where a mistake keeps the service from being kept.
 */
type AccountThere =
  { readonly called: string } | { readonly waitsFor: "workspace" | "domain" } | undefined;

/** What a service of the form is handed to be drawn from, whichever role it has. */
interface ServiceFields {
  readonly held: ServiceHeld;
  readonly account: AccountThere;
  readonly problem: HeldProblem | undefined;
  readonly onChange: (held: ServiceHeld) => void;
}

/**
 * Why a service will not be kept as it is typed, in the pack's words: what is said of a value
 * stands under its field, so it says what the field takes and not whose value it is.
 */
function problemWords(
  words: Messages["settings"]["services"],
  serves: ServiceRole,
  problem: HeldProblem,
): string {
  switch (problem.what) {
    case "role":
      return words.problems.role(words.roles[serves]);
    case "unknown":
      return words.problems.unknown(shownWord(words.parameters, problem.parameter));
    case "spelling":
      return shownWord(words.problems.spelling, problem.parameter);
    case "twice":
      return words.problems.twice(serviceProviderOf(problem.kind).name);
    default:
      return words.problems[problem.what];
  }
}

/** The field a problem of a service is about: its name, or one of its parameters; none where it is about the whole. */
const fieldOf = (problem: HeldProblem): string | undefined => {
  if ("parameter" in problem) {
    return problem.parameter;
  }
  return problem.what === "parameters" ? undefined : "kind";
};

/**
 * What a service is asked for: its name, for one the form does not know, as long as it stands,
 * and what its kind takes, as its shape among the schemas names it. Why it will not be kept
 * stands at the field it is about, at each that is wrong and not at the first alone, and before
 * them all where it is about none of them.
 */
function ServiceAsked(props: ServiceFields & { readonly serves: ServiceRole }) {
  const words = useWords().settings.services;
  const { serves, held, account, problem, onChange } = props;
  const { draft } = held;
  const typed = kindOf(draft);
  // A kind that is not for this role is asked for nothing: its name is what is wrong.
  const kind = isKnownFor(serves, typed) ? typed : "";
  const template = kind === "" ? undefined : serviceProviderOf(kind).account;
  const parameters = parametersOf(kind);
  const fields = [
    ...(held.other ? ["kind"] : []),
    ...parameters,
    ...(template === undefined ? [] : ["account"]),
  ];
  const said = problem === undefined ? undefined : problemWords(words, serves, problem);
  const about = problem === undefined ? undefined : fieldOf(problem);
  const wrong = (name: string): string | undefined => {
    const value = serviceOf(draft)?.[name];
    if (name === about || value === undefined) {
      return name === about ? said : undefined;
    }
    // The problem is the first there is: another value's is what it would be of that one alone.
    const its = serviceProblemOf(serves, { kind: typed, [name]: value });
    return its === undefined ? undefined : problemWords(words, serves, its);
  };
  const set = (name: string, value: string) =>
    onChange({ ...held, draft: { ...draft, [name]: value } });
  return (
    <>
      {said !== undefined && (about === undefined || !fields.includes(about)) && (
        <span className="sc-form-error" role="alert">
          {said}
        </span>
      )}
      {held.other && (
        <Field label={words.otherKind} problem={wrong("kind")}>
          {(field) => (
            <input
              {...field}
              className="sc-input"
              value={draft.kind ?? ""}
              required
              autoComplete="off"
              onChange={(event) => onChange(serviceNamed(held, event.target.value))}
            />
          )}
        </Field>
      )}
      {parameters.map((name) => (
        <Field
          key={name}
          label={shownWord(words.parameters, name)}
          problem={wrong(name)}
          hint={
            Object.hasOwn(words.parameterHints, name)
              ? shownWord(words.parameterHints, name)
              : undefined
          }
        >
          {(field) =>
            name === "form" ? (
              // One of the forms the host has: left as it is, a person's.
              <select
                {...field}
                className="sc-input"
                value={draft.form ?? ""}
                onChange={(event) => set("form", event.target.value)}
              >
                <option value="">{words.forms.user}</option>
                {FORMS.filter((form) => form !== "user").map((form) => (
                  <option key={form} value={form}>
                    {words.forms[form]}
                  </option>
                ))}
              </select>
            ) : (
              <input
                {...field}
                className="sc-input"
                value={draft[name] ?? ""}
                placeholder={LOOKS_LIKE[name]}
                autoComplete="off"
                onChange={(event) => set(name, event.target.value)}
              />
            )
          }
        </Field>
      ))}
      {template !== undefined && (
        <Field
          label={words.parameters.account}
          problem={wrong("account")}
          hint={
            <>
              {account !== undefined && (
                <>
                  {"called" in account
                    ? words.example(account.called)
                    : words.accountWaits[account.waitsFor]}{" "}
                </>
              )}
              {words.accountHint}
            </>
          }
        >
          {(field) => (
            <input
              {...field}
              className="sc-input"
              value={draft.account ?? ""}
              placeholder={template}
              autoComplete="off"
              onChange={(event) => set("account", event.target.value)}
            />
          )}
        </Field>
      )}
    </>
  );
}

/** A service there is one of, as the form asks for it: its kind, another by its name, and what it takes. */
function ServiceRow(
  props: ServiceFields & {
    readonly role: (typeof ONE_EACH)[number];
    /** The kinds it is chosen among. */
    readonly offered: readonly ServiceProvider[];
    /** Whether one the form does not know may be named by its name. */
    readonly another: boolean;
  },
) {
  const words = useWords().settings.services;
  const id = useId();
  const label = useId();
  const { role, held, onChange } = props;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a row of the settings, which a fieldset lays out as none.
    <div className="sc-settings-row" role="group" aria-labelledby={label}>
      <div>
        <label id={label} className="sc-settings-label" htmlFor={id}>
          {words.roles[role]}
        </label>
        <p className="sc-settings-hint">{words.roleHints[role]}</p>
      </div>
      <div className="sc-settings-control sc-service-values">
        <select
          id={id}
          className="sc-input"
          value={held.other ? "*" : (held.draft.kind ?? "")}
          onChange={(event) => {
            const other = event.target.value === "*";
            onChange({ ...serviceNamed(held, other ? "" : event.target.value), other });
          }}
        >
          <option value="">{words.noService}</option>
          {props.offered.map((provider) => (
            <option key={provider.kind} value={provider.kind}>
              {provider.name}
            </option>
          ))}
          {props.another && <option value="*">{words.other}</option>}
        </select>
        <ServiceAsked
          serves={role}
          held={held}
          account={props.account}
          problem={props.problem}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

/** One messenger of the list: a card under what people call it, with what it takes and the way to take it off. */
function MessengerCard(
  props: ServiceFields & {
    /** Whether it was added while the form was open: its first field is where the typing goes on. */
    readonly added: boolean;
    readonly onRemove: () => void;
  },
) {
  const all = useWords();
  const words = all.settings.services;
  const id = useId();
  const { held, added } = props;
  const card = useRef<HTMLDivElement>(null);
  const kind = kindOf(held.draft);
  // One the form does not know is called by the name it was given, and by none until it has one.
  const name = kind === "" ? words.otherMessenger : serviceProviderOf(kind).name;
  useEffect(() => {
    if (added) {
      card.current?.querySelector("input")?.focus();
    }
  }, [added]);
  return (
    <li>
      {/* biome-ignore lint/a11y/useSemanticElements: a card, which a fieldset lays out as none. */}
      <div ref={card} className="sc-sheet sc-messenger" role="group" aria-labelledby={id}>
        <div className="sc-messenger-head">
          <span id={id} className="sc-name">
            {name}
          </span>
          <Button
            variant="ghost"
            size="sm"
            aria-label={words.remove(name)}
            onClick={props.onRemove}
          >
            {all.common.remove}
          </Button>
        </div>
        <ServiceAsked
          serves="messenger"
          held={held}
          account={props.account}
          problem={props.problem}
          onChange={props.onChange}
        />
      </div>
    </li>
  );
}

/**
 * The way to add a messenger: a button with the kinds still to add behind it, and another by
 * its name. Where that is all there is left, the button adds it and opens nothing.
 */
function MessengerAdd(props: {
  readonly offered: readonly ServiceProvider[];
  readonly onAdd: (kind: string | undefined) => void;
}) {
  const words = useWords().settings.services;
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const list = useListPopover(button, panel);
  const add = (kind: string | undefined) => {
    list.hide();
    props.onAdd(kind);
  };
  if (props.offered.length === 0) {
    return (
      <div>
        <Button variant="secondary" size="sm" data-add="" onClick={() => props.onAdd(undefined)}>
          <Icon name="plus" size="sm" />
          {words.addMessenger}
        </Button>
      </div>
    );
  }
  return (
    <div>
      <button
        type="button"
        ref={button}
        className="sc-button sc-button-secondary sc-button-sm"
        data-add=""
        aria-expanded={list.open}
        aria-controls={id}
        popoverTarget={id}
        onClick={(event) => {
          event.preventDefault();
          list.toggle();
        }}
      >
        <Icon name="plus" size="sm" />
        {words.addMessenger}
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        hidden={!POPOVERS && !list.open}
        className="sc-menu-panel sc-menu-popover"
      >
        <div className="sc-menu-list">
          {props.offered.map((provider) => (
            <button
              key={provider.kind}
              type="button"
              className="sc-menu-link"
              onClick={() => add(provider.kind)}
            >
              {provider.name}
            </button>
          ))}
          <button type="button" className="sc-menu-link" onClick={() => add(undefined)}>
            {words.otherMessenger}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Where an administrator names the organization's short name, its domain and the services its
 * agents work with (ADR-0089), each a row with its words beside its control as the workspace's
 * own settings have them: one service to sign in through, one git host, and the messengers as a
 * list of cards that is added to and taken from (ADR-0324). A kind the package knows asks for
 * its own parameters; another is named by its kind, and takes its parameters from the command.
 */
export function WorkspaceServicesForm(props: WorkspaceServicesFormProps) {
  const all = useWords();
  const words = all.settings.services;
  const ids = {
    handle: useId(),
    handleProblem: useId(),
    domain: useId(),
    domainProblem: useId(),
  };
  // The workspace the form opened on, by which what was changed here is known: the page reads
  // the workspace again while the form is open, and against that what somebody else changed
  // meanwhile would read as changed back here.
  const [opened] = useState(props.workspace);
  // What the form holds, what is wrong with it and what is sent for it are functions of their
  // own, which the tests of the form's use call: here they are held as state and called at
  // every drawing.
  const [held, setHeld] = useState(() => workspaceServicesHeld(opened));
  const { handle, domain, slots } = held;
  const problems = workspaceServicesProblems(held);
  // Whether there is anything to save is what was changed here, whatever stands by now.
  const unchanged = Object.keys(workspaceServicesPatch(opened, held, opened)).length === 0;
  const setSlots = (next: (slots: readonly MessengerSlot[]) => readonly MessengerSlot[]) =>
    setHeld((current) => ({ ...current, slots: next(current.slots) }));
  const messengers = useRef<HTMLDivElement>(null);
  /** Takes a messenger off, and the focus from its button to the next one's, else the one's before it, else to adding one. */
  const remove = (key: number, at: number) => {
    const buttons = messengers.current?.querySelectorAll<HTMLElement>(".sc-messenger-head button");
    const add = messengers.current?.querySelector<HTMLElement>("[data-add]");
    (buttons?.[at + 1] ?? buttons?.[at - 1] ?? add)?.focus();
    setSlots((current) => messengerRemoved(current, key));
  };
  const nameOf = (typed: string, wrong: boolean): string | null =>
    wrong || typed.trim() === "" ? null : typed.trim().toLowerCase();
  const names = {
    workspace: nameOf(handle, problems.handle),
    agent: "mira",
    domain: nameOf(domain, problems.domain),
  };
  /** What an agent would be called at a service, said only of names that will be kept. */
  const accountOf = (one: ServiceHeld, problem: HeldProblem | undefined): AccountThere => {
    const service = serviceOf(one.draft);
    if (service === null || problem !== undefined) {
      return undefined;
    }
    const called = serviceAccountOf(service, names);
    if (called !== undefined) {
      return { called };
    }
    const template = service.account ?? serviceProviderOf(service.kind ?? "").account ?? "";
    return {
      waitsFor:
        names.workspace === null && template.includes("{workspace}") ? "workspace" : "domain",
    };
  };
  /** The kinds a role is chosen among: to sign in through, those people sign in through here, and the one that stands. */
  const offeredFor = (role: (typeof ONE_EACH)[number]): readonly ServiceProvider[] =>
    kindsFor(role).filter(
      (provider) =>
        role !== "identity" ||
        props.signIn === undefined ||
        provider.kind === held.services.identity.came?.kind ||
        props.signIn.some((way) => way.key === provider.signsInThrough),
    );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!unchanged && !problems.any && props.busy !== true) {
      props.onSubmit(workspaceServicesPatch(opened, held, props.workspace), (now) => {
        const added = messengersWithoutRoom(opened, held, now);
        if (added.length > 0) {
          throw new NotSent(words.problems.noRoom(added.join(", "), MAX_MESSENGERS));
        }
        return workspaceServicesPatch(opened, held, now);
      });
    }
  };
  return (
    <form className="sc-form sc-settings-form" onSubmit={submit}>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.handle}>
            {words.handle}
          </label>
          <p className="sc-settings-hint">{words.handleHint}</p>
        </div>
        <div className="sc-settings-control">
          <input
            id={ids.handle}
            className="sc-input"
            value={handle}
            placeholder="acme"
            autoComplete="off"
            aria-invalid={problems.handle}
            aria-describedby={problems.handle ? ids.handleProblem : undefined}
            onChange={({ target }) => setHeld((current) => ({ ...current, handle: target.value }))}
          />
          {problems.handle && (
            <span id={ids.handleProblem} className="sc-form-error" role="alert">
              {words.problems.handle}
            </span>
          )}
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.domain}>
            {words.domain}
          </label>
          <p className="sc-settings-hint">{words.domainHint}</p>
        </div>
        <div className="sc-settings-control">
          <input
            id={ids.domain}
            className="sc-input"
            value={domain}
            placeholder="acme.example"
            autoComplete="off"
            aria-invalid={problems.domain}
            aria-describedby={problems.domain ? ids.domainProblem : undefined}
            onChange={({ target }) => setHeld((current) => ({ ...current, domain: target.value }))}
          />
          {problems.domain && (
            <span id={ids.domainProblem} className="sc-form-error" role="alert">
              {words.problems.domain}
            </span>
          )}
        </div>
      </div>
      {ONE_EACH.map((role) => {
        const one = held.services[role];
        const problem = problems.services[role];
        return (
          <ServiceRow
            key={role}
            role={role}
            held={one}
            offered={offeredFor(role)}
            // Nobody signs in to a console through a service the package does not know: one is
            // named here where it stands already, to be taken away, and offered nowhere else.
            another={role !== "identity" || workspaceServicesHeld(opened).services.identity.other}
            account={accountOf(one, problem)}
            problem={problem}
            onChange={(next) =>
              setHeld((current) => ({
                ...current,
                services: { ...current.services, [role]: next },
              }))
            }
          />
        );
      })}
      <div className="sc-settings-row">
        <div>
          <span className="sc-settings-label">{words.roles.messenger}</span>
          <p className="sc-settings-hint">{words.roleHints.messenger}</p>
        </div>
        <div ref={messengers} className="sc-settings-control sc-service-values">
          {slots.length > 0 && (
            <ul className="sc-messengers" aria-label={words.roles.messenger}>
              {slots.map((slot, index) => (
                <MessengerCard
                  key={slot.key}
                  held={slot}
                  added={slot.added === true}
                  account={accountOf(slot, problems.messengers[index])}
                  problem={problems.messengers[index]}
                  onChange={(next) =>
                    setSlots((current) => messengerChanged(current, slot.key, next))
                  }
                  onRemove={() => remove(slot.key, index)}
                />
              ))}
            </ul>
          )}
          {slots.length < MAX_MESSENGERS && (
            <MessengerAdd
              offered={messengersToAdd(slots)}
              onAdd={(kind) => setSlots((current) => messengerAdded(current, kind))}
            />
          )}
        </div>
      </div>
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={props.busy === true || unchanged || problems.any}
        >
          {all.common.save}
        </Button>
        {props.onCancel !== undefined && (
          <Button variant="ghost" onClick={props.onCancel}>
            {all.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

export interface WorkspaceSkillsFormProps {
  /** Who keeps the skills now, as the page found them among the people; nothing for nobody. */
  readonly keeper: RestPerson | undefined;
  /** The hour of the keeper's round as it stands, `HH:MM`; `null` for no round. */
  readonly roundAt: string | null;
  /** The members to choose a keeper among: people and agent accounts alike, those who are in. */
  readonly people: readonly RestPerson[];
  readonly busy?: boolean | undefined;
  /** Called with what changed; nothing is sent when nothing did. */
  readonly onSubmit: (patch: RestWorkspacePatch) => void;
  readonly onCancel?: (() => void) | undefined;
}

/**
 * Where an administrator names who keeps the organization's skills (ADR-0178), and the hour of
 * the round a keeper is woken for, or told of where they are a person, as `console workspace pack-keeper`
 * does: a member chosen among those who are in, a person or an agent account, or nobody; an
 * hour, or none.
 */
export function WorkspaceSkillsForm(props: WorkspaceSkillsFormProps) {
  const words = useWords();
  const settings = words.settings.skillsKeeper;
  const ids = { keeper: useId(), round: useId() };
  // Compared with what the form opened on, as the workspace's own settings are.
  const [opened] = useState({ keeperId: props.keeper?.id, round: props.roundAt ?? "" });
  const [keeper, setKeeper] = useState<RestPerson | undefined>(props.keeper);
  const [round, setRound] = useState(opened.round);
  const patch: RestWorkspacePatch = {
    ...(keeper?.id === opened.keeperId ? {} : { packKeeperId: keeper?.id ?? null }),
    ...(round === opened.round ? {} : { packRoundAt: round === "" ? null : round }),
  };
  const changed = Object.keys(patch).length > 0;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (changed) {
      props.onSubmit(patch);
    }
  };
  return (
    <form className="sc-form sc-settings-form" aria-label={settings.aria} onSubmit={submit}>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.keeper}>
            {settings.keeper}
          </label>
          <p className="sc-settings-hint">{settings.keeperHint}</p>
        </div>
        <div className="sc-settings-control">
          <Picker
            id={ids.keeper}
            value={keeper}
            search={peopleSearch(props.people.filter((person) => person.status === "active"))}
            keyOf={(person) => person.id}
            render={(person) => <PersonChip person={person} />}
            renderOption={(person) => <PersonOption person={person} />}
            label={settings.keeper}
            placeholder={keeper === undefined ? settings.nobody : personName(keeper)}
            disabled={props.busy === true}
            onChange={(person) => setKeeper(person)}
          />
        </div>
      </div>
      <div className="sc-settings-row">
        <div>
          <label className="sc-settings-label" htmlFor={ids.round}>
            {settings.round}
          </label>
          <p className="sc-settings-hint">{settings.roundHint}</p>
        </div>
        <div className="sc-settings-control">
          <input
            id={ids.round}
            className="sc-input"
            type="time"
            value={round}
            onChange={(event) => setRound(event.target.value)}
          />
        </div>
      </div>
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !changed}>
          {settings.save}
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
