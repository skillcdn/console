import { type FormEvent, useId, useMemo, useState } from "react";
import {
  isDomain,
  isHandle,
  MAX_MESSENGERS,
  PEOPLE_VISIBILITIES,
  type PeopleVisibility,
  type RestMe,
  type RestPerson,
  type RestWorkspace,
  type RestWorkspacePatch,
  SERVICE_ROLES,
  type ServiceProblem,
  type ServiceRole,
  serviceProblemOf,
  serviceShapeOf,
  WEEK_STARTS,
  type WeekStart,
} from "../api.js";
import { DEFAULT_LANGUAGES, packFor, useWords } from "../i18n/index.js";
import {
  messengersOf,
  namedServicesOf,
  SERVICE_PROVIDERS,
  type ServiceProvider,
  serviceAccountOf,
  serviceNamesOf,
  serviceProviderOf,
} from "../services.js";
import { CONSOLE_LANGUAGES } from "../vocabulary.js";
import { Picker } from "./picker.js";
import { peopleSearch } from "./searches.js";
import { Button, PersonChip, PersonOption, personName } from "./ui.js";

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
  return (
    <dl className="sc-settings-list">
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
    </dl>
  );
}

export interface WorkspaceSettingsFormProps {
  readonly workspace: RestWorkspace;
  readonly busy?: boolean | undefined;
  /** Called with what changed; nothing is sent when nothing did. */
  readonly onSubmit: (patch: RestWorkspacePatch) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** Where an administrator changes the workspace's settings (ADR-0035). */
export function WorkspaceSettingsForm(props: WorkspaceSettingsFormProps) {
  const words = useWords();
  const settings = words.settings.workspace;
  const ids = { people: useId(), week: useId(), zone: useId(), language: useId() };
  const current = {
    peopleVisibility: peopleVisibilityOf(props.workspace),
    weekStart: weekStartOf(props.workspace),
    timeZone: timeZoneOf(props.workspace) ?? "",
    language: workspaceLanguageOf(props.workspace) ?? "",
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
    ...(peopleVisibility === current.peopleVisibility ? {} : { peopleVisibility }),
    ...(weekStart === current.weekStart ? {} : { weekStart }),
    ...(timeZone === current.timeZone ? {} : { timeZone: timeZone === "" ? null : timeZone }),
    ...(language === current.language
      ? {}
      : {
          language: CONSOLE_LANGUAGES.find((candidate) => candidate === language) ?? null,
        }),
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

/** The roles a workspace names one service for; its messengers are a list (ADR-0324). */
const ONE_EACH = ["identity", "git"] as const satisfies readonly ServiceRole[];

/** The forms of account a git host has, for the kinds that have more than a person's. */
const FORMS = ["user", "service"] as const;

/** The pack's word for a value's name where it has one, and the name as it came where it has none. */
const shownWord = (words: Readonly<Record<string, string>>, name: string): string =>
  Object.hasOwn(words, name) ? (words[name] ?? name) : name;

/** The services a workspace's agents work with (ADR-0089), as they stand: a row each. */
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
      {SERVICE_ROLES.flatMap((role) => {
        // A role is a row for each service named for it, the messengers each their own
        // (ADR-0324), and one row that says so where it has none.
        const services = named.filter((one) => one.role === role);
        if (services.length === 0) {
          return [
            <div key={role} className="sc-settings-item">
              <dt>{words.roles[role]}</dt>
              <dd>{words.none}</dd>
            </div>,
          ];
        }
        return services.map(({ service }) => {
          const account = serviceAccountOf(service, names);
          // The values the console knows of this kind: what its shape names, and no value of
          // another kind that happens to be called the same.
          const known = serviceShapeOf(service.kind ?? "")?.parameters ?? [];
          return (
            <div key={`${role}:${service.kind ?? ""}`} className="sc-settings-item">
              <dt>{words.roles[role]}</dt>
              <dd>
                {serviceProviderOf(service.kind ?? "").name}
                {Object.entries(service)
                  .filter(([name]) => name !== "kind")
                  .map(([name, value]) => (
                    <span key={name} className="sc-muted">
                      {" "}
                      {/* A value of a kind the console knows is called by the pack's word, and a
                          form of account by what it is; another kind's stands as it came. */}
                      · {known.includes(name) ? shownWord(words.shown, name) : name}:{" "}
                      {known.includes(name) && name === "form"
                        ? shownWord(words.shownForms, value)
                        : value}
                    </span>
                  ))}
                {account !== undefined && (
                  <span className="sc-settings-note">{words.example(account)}</span>
                )}
              </dd>
            </div>
          );
        });
      })}
    </dl>
  );
}

export interface WorkspaceServicesFormProps {
  readonly workspace: RestWorkspace;
  readonly busy?: boolean | undefined;
  /** Called with what changed; nothing is sent when nothing did. */
  readonly onSubmit: (patch: RestWorkspacePatch) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** A service as the form holds it: its kind, `""` for none, and its parameters as typed. */
export type ServiceDraft = Readonly<Record<string, string>>;

const draftOf = (service: Readonly<Record<string, string>> | undefined): ServiceDraft =>
  service === undefined ? { kind: "" } : { ...service };

/** A draft as it is sent: nothing for none, and no parameter left empty. */
const serviceOf = (draft: ServiceDraft): Record<string, string> | null => {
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
  return service;
};

const same = (a: Record<string, string> | null, b: Record<string, string> | null): boolean =>
  JSON.stringify(a === null ? null : Object.entries(a).sort()) ===
  JSON.stringify(b === null ? null : Object.entries(b).sort());

/** A messenger of the form's list: its draft, under a number that stays its own while the form is open. */
export interface MessengerSlot {
  readonly key: number;
  readonly draft: ServiceDraft;
}

/** What the services form holds while it is open: the names as typed, and each service as a draft. */
export interface WorkspaceServicesHeld {
  readonly handle: string;
  readonly domain: string;
  readonly drafts: Readonly<Record<(typeof ONE_EACH)[number], ServiceDraft>>;
  readonly slots: readonly MessengerSlot[];
}

/** The form as it opens on a workspace: what the workspace names, each messenger in a slot of its own. */
export function workspaceServicesHeld(workspace: RestWorkspace): WorkspaceServicesHeld {
  return {
    handle: workspace.handle ?? "",
    domain: workspace.domain ?? "",
    drafts: {
      identity: draftOf(workspace.services?.identity),
      git: draftOf(workspace.services?.git),
    },
    slots: messengersOf(workspace.services).map((service, key) => ({
      key,
      draft: draftOf(service),
    })),
  };
}

/**
 * The groups of messengers the form shows for the slots it holds (ADR-0324): one more to name
 * stands below the last, until a workspace names as many as it may. A group set to none is
 * that one, wherever it stands, and is left out of what is sent.
 */
export function messengerSlotsShown(slots: readonly MessengerSlot[]): readonly MessengerSlot[] {
  const open =
    slots.length < MAX_MESSENGERS && slots.every((slot) => serviceOf(slot.draft) !== null);
  return open
    ? [...slots, { key: Math.max(-1, ...slots.map((slot) => slot.key)) + 1, draft: { kind: "" } }]
    : slots;
}

/** The slots once a group shown was changed: its own in its place, or one more where it was the group still to name. */
export function messengerSlotsWith(
  slots: readonly MessengerSlot[],
  key: number,
  draft: ServiceDraft,
): readonly MessengerSlot[] {
  return slots.some((slot) => slot.key === key)
    ? slots.map((slot) => (slot.key === key ? { key, draft } : slot))
    : [...slots, { key, draft }];
}

/**
 * What the form sends for what it holds: only what changed, and nothing where nothing did. A
 * service of a role is sent alone, `null` for one taken away. The messengers are sent as the
 * list anew, in the order of their groups and without a group set to none, with the first of
 * it by the name a console of before the list reads (ADR-0324).
 */
export function workspaceServicesPatch(
  workspace: RestWorkspace,
  held: WorkspaceServicesHeld,
): RestWorkspacePatch {
  const patch: RestWorkspacePatch = {};
  const short = held.handle.trim().toLowerCase();
  const web = held.domain.trim().toLowerCase();
  if (short !== (workspace.handle ?? "")) {
    patch.handle = short.length === 0 ? null : short;
  }
  if (web !== (workspace.domain ?? "")) {
    patch.domain = web.length === 0 ? null : web;
  }
  const services: NonNullable<RestWorkspacePatch["services"]> = {};
  for (const role of ONE_EACH) {
    const next = serviceOf(held.drafts[role]);
    if (!same(next, workspace.services?.[role] ?? null)) {
      services[role] = next;
    }
  }
  const messengers = held.slots.flatMap((slot) => {
    const service = serviceOf(slot.draft);
    return service === null ? [] : [service];
  });
  const kept = messengersOf(workspace.services);
  if (
    messengers.length !== kept.length ||
    messengers.some((one, index) => !same(one, kept[index] ?? null))
  ) {
    services.messengers = messengers;
    services.messenger = messengers[0] ?? null;
  }
  if (Object.keys(services).length > 0) {
    patch.services = services;
  }
  return patch;
}

/**
 * One service as the form asks for it: its kind among those offered, another by its name, and
 * what that kind takes, as its shape among the schemas names it.
 */
function ServiceFields(props: {
  readonly legend: string;
  readonly hint?: string | undefined;
  readonly draft: ServiceDraft;
  /** The kinds the role is chosen among, and of them the ones this service may still be. */
  readonly known: readonly ServiceProvider[];
  readonly offered: readonly ServiceProvider[];
  /** What an agent would be called there, where a name is put together and will be kept. */
  readonly account: string | undefined;
  /** Why the service will not be kept, in the page's words. */
  readonly problem: string | undefined;
  readonly onChange: (draft: ServiceDraft) => void;
}) {
  const words = useWords().settings.services;
  const { draft, known } = props;
  const kind = draft.kind ?? "";
  const other = kind.length > 0 && !known.some((provider) => provider.kind === kind);
  const set = (name: string, value: string) => props.onChange({ ...draft, [name]: value });
  return (
    <fieldset>
      <legend className="sc-field-label">{props.legend}</legend>
      {props.hint !== undefined && <span className="sc-field-hint">{props.hint}</span>}
      <label className="sc-field">
        <span className="sc-field-label">{words.kind}</span>
        <select
          className="sc-input"
          value={other ? "*" : kind}
          onChange={(event) =>
            props.onChange({ kind: event.target.value === "*" ? "other" : event.target.value })
          }
        >
          <option value="">{words.noService}</option>
          {props.offered.map((provider) => (
            <option key={provider.kind} value={provider.kind}>
              {provider.name}
            </option>
          ))}
          <option value="*">{words.other}</option>
        </select>
      </label>
      {other && (
        <label className="sc-field">
          <span className="sc-field-label">{words.otherKind}</span>
          <input
            className="sc-input"
            value={kind}
            autoComplete="off"
            onChange={(event) => set("kind", event.target.value)}
          />
        </label>
      )}
      {parametersOf(kind).map((name) =>
        name === "form" ? (
          // One of the forms the host has: left as it is, a person's.
          <label key={name} className="sc-field">
            <span className="sc-field-label">{words.parameters.form}</span>
            <select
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
          </label>
        ) : (
          <label key={name} className="sc-field">
            <span className="sc-field-label">{shownWord(words.parameters, name)}</span>
            <input
              className="sc-input"
              value={draft[name] ?? ""}
              autoComplete="off"
              onChange={(event) => set(name, event.target.value)}
            />
          </label>
        ),
      )}
      {serviceProviderOf(kind).account !== undefined && !other && kind.length > 0 && (
        <label className="sc-field">
          <span className="sc-field-label">{words.parameters.account}</span>
          <input
            className="sc-input"
            value={draft.account ?? ""}
            placeholder={serviceProviderOf(kind).account}
            autoComplete="off"
            onChange={(event) => set("account", event.target.value)}
          />
          <span className="sc-field-hint">{words.accountHint}</span>
        </label>
      )}
      {props.account !== undefined && (
        <span className="sc-field-hint">{words.example(props.account)}</span>
      )}
      {props.problem !== undefined && (
        <span className="sc-form-error" role="alert">
          {props.problem}
        </span>
      )}
    </fieldset>
  );
}

/**
 * Where an administrator names the organization's short name, its domain and the services its
 * agents work with (ADR-0089): one to sign in through, one git host, and its messengers, each
 * in a group of its own, numbered after the first, with one more to name below the last
 * (ADR-0324). A kind the package
 * knows asks for its own parameters; another is named by its kind, and takes its parameters
 * from the command.
 */
export function WorkspaceServicesForm(props: WorkspaceServicesFormProps) {
  const all = useWords();
  const words = all.settings.services;
  const { workspace } = props;
  // What the form holds and what it sends for it are functions of their own, which the tests
  // of the form's use call: here they are held as state and called at every drawing.
  const [opened] = useState(() => workspaceServicesHeld(workspace));
  const [handle, setHandle] = useState(opened.handle);
  const [domain, setDomain] = useState(opened.domain);
  const [drafts, setDrafts] = useState(opened.drafts);
  const [slots, setSlots] = useState(opened.slots);
  const shown = messengerSlotsShown(slots);
  const setSlot = (key: number, draft: ServiceDraft) =>
    setSlots((current) => messengerSlotsWith(current, key, draft));
  const patch = workspaceServicesPatch(workspace, { handle, domain, drafts, slots });
  const short = handle.trim().toLowerCase();
  const web = domain.trim().toLowerCase();
  const unchanged = Object.keys(patch).length === 0;
  // What keeps the form from saving is said under the field it is about, in the page's words.
  const handleWrong = short.length > 0 && !isHandle(short);
  const domainWrong = web.length > 0 && !isDomain(web);
  const problemWords = (role: ServiceRole, problem: ServiceProblem): string => {
    if (problem.what === "role") {
      return words.problems.role(words.roles[role]);
    }
    if (problem.what === "unknown" || problem.what === "spelling") {
      return words.problems[problem.what](shownWord(words.parameters, problem.parameter));
    }
    return words.problems[problem.what];
  };
  /** Why a service will not be kept: its own spelling, or a messenger the list names already. */
  const problemOf = (role: ServiceRole, draft: ServiceDraft, key?: number): string | undefined => {
    const service = serviceOf(draft);
    if (service === null) {
      return undefined;
    }
    const problem = serviceProblemOf(role, service);
    if (problem !== undefined) {
      return problemWords(role, problem);
    }
    // A messenger is named once: the group that names a kind a group above it holds says so.
    const at = key === undefined ? -1 : slots.findIndex((slot) => slot.key === key);
    return slots
      .slice(0, Math.max(at, 0))
      .some((slot) => serviceOf(slot.draft)?.kind === service.kind)
      ? words.problems.twice(serviceProviderOf(service.kind ?? "").name)
      : undefined;
  };
  const invalid =
    handleWrong ||
    domainWrong ||
    ONE_EACH.some((role) => problemOf(role, drafts[role]) !== undefined) ||
    slots.some((slot) => problemOf("messenger", slot.draft, slot.key) !== undefined);
  const names = {
    workspace: short.length === 0 ? null : short,
    agent: "mira",
    domain: web.length === 0 ? null : web,
  };
  /** What an agent would be called at a service, said only of names that will be kept. */
  const accountOf = (draft: ServiceDraft, problem: string | undefined): string | undefined => {
    const service = serviceOf(draft);
    return service === null || problem !== undefined || handleWrong || domainWrong
      ? undefined
      : serviceAccountOf(service, names);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!unchanged && !invalid && props.busy !== true) {
      props.onSubmit(patch);
    }
  };
  return (
    <form className="sc-form" onSubmit={submit}>
      <p className="sc-field-hint">{words.intro}</p>
      <label className="sc-field">
        <span className="sc-field-label">{words.handle}</span>
        <input
          className="sc-input"
          value={handle}
          autoComplete="off"
          aria-invalid={handleWrong}
          onChange={(event) => setHandle(event.target.value)}
        />
        <span className="sc-field-hint">{words.handleHint}</span>
        {handleWrong && (
          <span className="sc-form-error" role="alert">
            {words.problems.handle}
          </span>
        )}
      </label>
      <label className="sc-field">
        <span className="sc-field-label">{words.domain}</span>
        <input
          className="sc-input"
          value={domain}
          autoComplete="off"
          aria-invalid={domainWrong}
          onChange={(event) => setDomain(event.target.value)}
        />
        <span className="sc-field-hint">{words.domainHint}</span>
        {domainWrong && (
          <span className="sc-form-error" role="alert">
            {words.problems.domain}
          </span>
        )}
      </label>
      {ONE_EACH.map((role) => {
        const problem = problemOf(role, drafts[role]);
        return (
          <ServiceFields
            key={role}
            legend={words.roles[role]}
            hint={words.roleHints[role]}
            draft={drafts[role]}
            known={kindsFor(role)}
            offered={kindsFor(role)}
            account={accountOf(drafts[role], problem)}
            problem={problem}
            onChange={(draft) => setDrafts((current) => ({ ...current, [role]: draft }))}
          />
        );
      })}
      {shown.map((slot, index) => {
        const problem = problemOf("messenger", slot.draft, slot.key);
        // A messenger is named once (ADR-0324): a kind another group holds is offered here no
        // more, but the one this group holds itself, so that what is chosen is what is shown.
        const taken = new Set(
          shown.filter((other) => other.key !== slot.key).map((other) => other.draft.kind ?? ""),
        );
        return (
          <ServiceFields
            key={slot.key}
            legend={index === 0 ? words.roles.messenger : words.anotherMessenger(index + 1)}
            hint={index === 0 ? words.roleHints.messenger : undefined}
            draft={slot.draft}
            known={kindsFor("messenger")}
            offered={kindsFor("messenger").filter(
              (provider) => provider.kind === slot.draft.kind || !taken.has(provider.kind),
            )}
            account={accountOf(slot.draft, problem)}
            problem={problem}
            onChange={(draft) => setSlot(slot.key, draft)}
          />
        );
      })}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={props.busy === true || unchanged || invalid}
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
 * the round a keeper that is an agent account is woken for, as `console workspace pack-keeper`
 * does: a member chosen among those who are in, a person or an agent account, or nobody; an
 * hour, or none.
 */
export function WorkspaceSkillsForm(props: WorkspaceSkillsFormProps) {
  const words = useWords();
  const settings = words.settings.skillsKeeper;
  const ids = { keeper: useId(), round: useId() };
  const [keeper, setKeeper] = useState<RestPerson | undefined>(props.keeper);
  const [round, setRound] = useState(props.roundAt ?? "");
  const patch: RestWorkspacePatch = {
    ...(keeper?.id === props.keeper?.id ? {} : { packKeeperId: keeper?.id ?? null }),
    ...(round === (props.roundAt ?? "") ? {} : { packRoundAt: round === "" ? null : round }),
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
