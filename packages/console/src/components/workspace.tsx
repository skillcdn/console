import { type FormEvent, useEffect, useId, useMemo, useRef, useState } from "react";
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
import { Icon } from "./icon.js";
import { Picker } from "./picker.js";
import { POPOVERS, useListPopover } from "./popover.js";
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
  /** Whether it is one the form does not know, which is asked for its name as long as it stands. */
  readonly other: boolean;
  /** Whether it was added while the form was open: its first field is where the typing goes on. */
  readonly added?: true | undefined;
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
      other: !isKnownFor("messenger", service.kind),
    })),
  };
}

/** The kinds of messenger still to add: those the form knows and no messenger of the list is. */
export function messengersToAdd(slots: readonly MessengerSlot[]): readonly ServiceProvider[] {
  return kindsFor("messenger").filter(
    (provider) => !slots.some((slot) => serviceOf(slot.draft)?.kind === provider.kind),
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

/**
 * What the form sends for what it holds: only what changed, and nothing where nothing did. A
 * service of a role is sent alone, `null` for one taken away. The messengers are sent as the
 * list anew, in the order they stand in, with the first of it by the name a console of before
 * the list reads (ADR-0324).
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

/** What a value looks like, in the field that asks for it. */
const LOOKS_LIKE: Readonly<Record<string, string>> = {
  organization: "acme",
  group: "acme",
  host: "gitlab.acme.example",
  workspace: "acme.slack.com",
  server: "112233445566778899",
};

/** What a kind takes, as its shape among the schemas names it: a field each, under the kind. */
function ServiceValues(props: {
  readonly kind: string;
  readonly draft: ServiceDraft;
  /** What an agent would be called there, where a name is put together and will be kept. */
  readonly account: string | undefined;
  /** Why the service will not be kept, in the page's words. */
  readonly problem: string | undefined;
  readonly onChange: (draft: ServiceDraft) => void;
}) {
  const words = useWords().settings.services;
  const { kind, draft } = props;
  const template = serviceShapeOf(kind) === undefined ? undefined : serviceProviderOf(kind).account;
  const set = (name: string, value: string) => props.onChange({ ...draft, [name]: value });
  return (
    <>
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
              placeholder={LOOKS_LIKE[name]}
              autoComplete="off"
              onChange={(event) => set(name, event.target.value)}
            />
            {Object.hasOwn(words.parameterHints, name) && (
              <span className="sc-field-hint">{shownWord(words.parameterHints, name)}</span>
            )}
          </label>
        ),
      )}
      {template !== undefined && (
        <label className="sc-field">
          <span className="sc-field-label">{words.parameters.account}</span>
          <input
            className="sc-input"
            value={draft.account ?? ""}
            placeholder={template}
            autoComplete="off"
            onChange={(event) => set("account", event.target.value)}
          />
          <span className="sc-field-hint">
            {props.account !== undefined && <>{words.example(props.account)} </>}
            {words.accountHint}
          </span>
        </label>
      )}
      {props.problem !== undefined && (
        <span className="sc-form-error" role="alert">
          {props.problem}
        </span>
      )}
    </>
  );
}

/** A service there is one of, as the form asks for it: its kind, another by its name, and what it takes. */
function ServiceRow(props: {
  readonly role: (typeof ONE_EACH)[number];
  readonly draft: ServiceDraft;
  readonly account: string | undefined;
  readonly problem: string | undefined;
  readonly onChange: (draft: ServiceDraft) => void;
}) {
  const words = useWords().settings.services;
  const id = useId();
  const { role, draft, onChange } = props;
  const kind = draft.kind ?? "";
  const other = kind.length > 0 && !isKnownFor(role, kind);
  return (
    <div className="sc-settings-row">
      <div>
        <label className="sc-settings-label" htmlFor={id}>
          {words.roles[role]}
        </label>
        <p className="sc-settings-hint">{words.roleHints[role]}</p>
      </div>
      <div className="sc-settings-control sc-service-values">
        <select
          id={id}
          className="sc-input"
          value={other ? "*" : kind}
          onChange={(event) =>
            onChange({ kind: event.target.value === "*" ? "other" : event.target.value })
          }
        >
          <option value="">{words.noService}</option>
          {kindsFor(role).map((provider) => (
            <option key={provider.kind} value={provider.kind}>
              {provider.name}
            </option>
          ))}
          <option value="*">{words.other}</option>
        </select>
        {other && (
          <label className="sc-field">
            <span className="sc-field-label">{words.otherKind}</span>
            <input
              className="sc-input"
              value={kind}
              autoComplete="off"
              onChange={(event) => onChange({ ...draft, kind: event.target.value })}
            />
          </label>
        )}
        <ServiceValues
          kind={other ? "" : kind}
          draft={draft}
          account={props.account}
          problem={props.problem}
          onChange={onChange}
        />
      </div>
    </div>
  );
}

/** One messenger of the list: a card under what people call it, with what it takes and the way to take it off. */
function MessengerCard(props: {
  readonly slot: MessengerSlot;
  readonly account: string | undefined;
  readonly problem: string | undefined;
  readonly onChange: (draft: ServiceDraft) => void;
  readonly onRemove: () => void;
}) {
  const all = useWords();
  const words = all.settings.services;
  const { slot } = props;
  const card = useRef<HTMLLIElement>(null);
  const kind = slot.draft.kind ?? "";
  const name = slot.other ? words.otherMessenger : serviceProviderOf(kind).name;
  useEffect(() => {
    if (slot.added === true) {
      card.current?.querySelector("input")?.focus();
    }
  }, [slot.added]);
  return (
    <li ref={card} className="sc-sheet sc-messenger">
      <div className="sc-messenger-head">
        <span className="sc-name">{name}</span>
        <Button variant="ghost" size="sm" aria-label={words.remove(name)} onClick={props.onRemove}>
          {all.common.remove}
        </Button>
      </div>
      {slot.other && (
        <label className="sc-field">
          <span className="sc-field-label">{words.otherKind}</span>
          <input
            className="sc-input"
            value={kind}
            required
            autoComplete="off"
            onChange={(event) => props.onChange({ ...slot.draft, kind: event.target.value })}
          />
        </label>
      )}
      <ServiceValues
        kind={slot.other ? "" : kind}
        draft={slot.draft}
        account={props.account}
        problem={props.problem}
        onChange={props.onChange}
      />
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
        <Button variant="secondary" size="sm" onClick={() => props.onAdd(undefined)}>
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
  const { workspace } = props;
  const ids = { handle: useId(), domain: useId() };
  // What the form holds and what it sends for it are functions of their own, which the tests
  // of the form's use call: here they are held as state and called at every drawing.
  const [opened] = useState(() => workspaceServicesHeld(workspace));
  const [handle, setHandle] = useState(opened.handle);
  const [domain, setDomain] = useState(opened.domain);
  const [drafts, setDrafts] = useState(opened.drafts);
  const [slots, setSlots] = useState(opened.slots);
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
    // A messenger is named once: the card that names a kind a card above it holds says so.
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
            aria-invalid={handleWrong}
            onChange={(event) => setHandle(event.target.value)}
          />
          {handleWrong && (
            <span className="sc-form-error" role="alert">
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
            aria-invalid={domainWrong}
            onChange={(event) => setDomain(event.target.value)}
          />
          {domainWrong && (
            <span className="sc-form-error" role="alert">
              {words.problems.domain}
            </span>
          )}
        </div>
      </div>
      {ONE_EACH.map((role) => {
        const problem = problemOf(role, drafts[role]);
        return (
          <ServiceRow
            key={role}
            role={role}
            draft={drafts[role]}
            account={accountOf(drafts[role], problem)}
            problem={problem}
            onChange={(draft) => setDrafts((current) => ({ ...current, [role]: draft }))}
          />
        );
      })}
      <div className="sc-settings-row">
        <div>
          <span className="sc-settings-label">{words.roles.messenger}</span>
          <p className="sc-settings-hint">{words.roleHints.messenger}</p>
        </div>
        <div className="sc-settings-control sc-service-values">
          {slots.length > 0 && (
            <ul className="sc-messengers" aria-label={words.roles.messenger}>
              {slots.map((slot) => {
                const problem = problemOf("messenger", slot.draft, slot.key);
                return (
                  <MessengerCard
                    key={slot.key}
                    slot={slot}
                    account={accountOf(slot.draft, problem)}
                    problem={problem}
                    onChange={(draft) =>
                      setSlots((current) =>
                        current.map((one) => (one.key === slot.key ? { ...one, draft } : one)),
                      )
                    }
                    onRemove={() =>
                      setSlots((current) => current.filter((one) => one.key !== slot.key))
                    }
                  />
                );
              })}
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
