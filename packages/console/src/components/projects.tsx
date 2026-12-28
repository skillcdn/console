import { parseAddress } from "@skillcdn/core/address";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import {
  COLOR_NAMES,
  type ColorName,
  type IconName,
  MAX_PROJECT_DESCRIPTION_LENGTH,
  MAX_PROJECT_ICON_BYTES,
  MAX_PROJECT_KEY_LENGTH,
  MAX_PROJECT_NAME_LENGTH,
  MAX_PROJECT_SYMBOL_LENGTH,
  MAX_SKILLS_ADDRESS_LENGTH,
  PROJECT_ICON_TYPES,
  PROJECT_ROLES,
  PROJECT_VISIBILITIES,
  type ProjectRole,
  type ProjectVisibility,
  projectColorOf,
  projectGlyphOf,
  projectIconPath,
  projectSymbolOf,
  RESERVED_PROJECT_KEYS,
  type RestMember,
  type RestMemberInput,
  type RestPerson,
  type RestPersonFound,
  type RestProject,
  type RestProjectInput,
  type RestProjectPatch,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { changedOf } from "./changed.js";
import { Field, unlessTold } from "./field.js";
import { Icon, IconPicker } from "./icon.js";
import { KeyField } from "./key-field.js";
import { Picker } from "./picker.js";
import { peopleSearch } from "./searches.js";
import { Badge, Button, cx, PersonChip, PersonOption, personName, Time } from "./ui.js";

/**
 * A project's mark: its symbol on its colour, so that projects tell apart at a glance, or an
 * icon of the pack in the symbol's place where it names one (ADR-0142); its own image over
 * either where it has one, so that the mark is never empty while the image loads.
 */
export function ProjectMark(props: {
  readonly project: {
    readonly key: string;
    readonly name: string;
    readonly color: ColorName | null;
    readonly symbol: string | null;
    /** The icon of the pack shown in the symbol's place, by its name, where the project names one. */
    readonly glyph?: string | null | undefined;
    /** The project's own image, when it has one; the symbol or the icon on the colour otherwise. */
    readonly icon?: { readonly sha256: string } | null | undefined;
  };
  readonly size?: "sm" | "md" | "lg";
  /** Where the image is read from; the console's own path for it when left out. */
  readonly iconSrc?: string | undefined;
}) {
  const size = props.size ?? "md";
  const icon = props.project.icon ?? null;
  const src =
    props.iconSrc ?? (icon === null ? undefined : projectIconPath(props.project.key, icon));
  // The symbol stands in until the image is there, and comes back should the image fail; once
  // the image is shown, the symbol goes, since an image with clear parts would show it through.
  const [shown, setShown] = useState<string | undefined>(undefined);
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const pictured = src !== undefined && failed !== src;
  const glyph = projectGlyphOf(props.project);
  return (
    <span
      className={cx(
        "sc-mark",
        `sc-mark-${size}`,
        `sc-category-${projectColorOf(props.project)}`,
        pictured && "sc-mark-pictured",
      )}
      aria-hidden="true"
    >
      {(!pictured || shown !== src) &&
        (glyph === undefined ? projectSymbolOf(props.project) : <Icon name={glyph} />)}
      {pictured && (
        <img
          className="sc-mark-image"
          src={src}
          alt=""
          onLoad={() => setShown(src)}
          onError={() => setFailed(src)}
        />
      )}
    </span>
  );
}

// The projects of the workspace (ADR-0008): the list a person may see, the way to make one,
// a project's settings for its owners, and those listed in it. Each takes its data as props
// and nothing from the network; what people wrote is shown as text, never as HTML.

/** The words of a project's roles and visibilities in English: the default pack's. */
export const PROJECT_ROLE_LABELS: Readonly<Record<ProjectRole, string>> = {
  owner: "Owner",
  member: "Member",
};

export const VISIBILITY_LABELS: Readonly<Record<ProjectVisibility, string>> = {
  workspace: "Everyone of the workspace",
  private: "Only those listed",
};

export function ProjectRoleBadge(props: { readonly role: ProjectRole }) {
  const words = useWords();
  return (
    <Badge tone={props.role === "owner" ? "accent" : "neutral"}>
      {words.vocabulary.projectRole[props.role]}
    </Badge>
  );
}

export interface ProjectFormProps {
  /** The project to change; left out, the form makes a new one, with a key. */
  readonly project?: RestProject | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /**
   * Called with the settings of a new project, or with what was changed on the form of one that
   * stands, laid on `project` as it is at the press: it names nothing where nothing was, or
   * where somebody else changed the same meanwhile, and there is nothing to send then. Beside
   * it the image for the mark: a file chosen, `null` to take the image away, or nothing to keep
   * what the project has. `laidOn`, for a project that stands, lays what was changed on the
   * project as it was read since, for a save that reads it first and so undoes nothing the page
   * has not heard of yet.
   */
  readonly onSubmit: (
    input: RestProjectInput | RestProjectPatch,
    icon?: File | null,
    laidOn?: (now: RestProject) => RestProjectPatch,
  ) => void;
  readonly onCancel?: (() => void) | undefined;
  /** The origin of the SkillCDN deployment the skills are read through, shown before the address typed. */
  readonly skillsSource?: string | undefined;
  /** The organization's address, which a project without one of its own reads; `null` for none. */
  readonly organizationAddress?: string | null | undefined;
}

/** A key as a person types a name: lowercase letters, digits and hyphens, from what they typed. */
export function keyOf(name: string, most = MAX_PROJECT_KEY_LENGTH): string {
  return name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, "-")
    .replace(/^-/, "")
    .slice(0, most)
    .replace(/-$/, "");
}

/** A project's settings as its form holds them and as they are sent, but for the image of its mark. */
export type ProjectSettings = Required<RestProjectPatch>;

/**
 * A project's settings as its form shows them. An icon this page's pack does not have, one of a
 * newer console's, reads as none: chosen by nobody, it is no change, and stays the project's
 * when something else is saved.
 */
const settingsOf = (project: RestProject): ProjectSettings => ({
  name: project.name.trim(),
  description: project.description.trim(),
  visibility: project.visibility,
  skillsAddress: project.skillsAddress,
  color: project.color,
  symbol: project.symbol,
  glyph: projectGlyphOf(project) ?? null,
});

/**
 * What the form of a project that stands sends: what was changed on it since `opened`, the
 * project it opened on, and is not so already of `now`, the project as it stands. Two owners who
 * have the form open at once so undo nothing of each other's.
 */
export function projectPatch(
  opened: RestProject,
  here: ProjectSettings,
  now: RestProject,
): RestProjectPatch {
  return changedOf(settingsOf(opened), here, settingsOf(now));
}

export function ProjectForm(props: ProjectFormProps) {
  const words = useWords();
  const form = words.projects.form;
  const { project } = props;
  // The project the form opened on, by which what was changed here is known: the page reads the
  // project again while the form is open.
  const [opened] = useState(project);
  const [name, setName] = useState(project?.name ?? "");
  const [key, setKey] = useState(project?.key ?? "");
  const [keyTouched, setKeyTouched] = useState(project !== undefined);
  const [naming, setNaming] = useState(false);
  const [description, setDescription] = useState(project?.description ?? "");
  const [visibility, setVisibility] = useState<ProjectVisibility>(project?.visibility ?? "private");
  const [skillsAddress, setSkillsAddress] = useState(project?.skillsAddress ?? "");
  const [color, setColor] = useState<ColorName | "">(project?.color ?? "");
  const [symbol, setSymbol] = useState(project?.symbol ?? "");
  /** Whether the skills address is being written: one on its way is no mistake. */
  const [writing, setWriting] = useState(false);
  const addressProblem =
    skillsAddress.trim() === "" || parseAddress(skillsAddress.trim()).ok
      ? undefined
      : form.skillsAddressProblem;
  const symbolProblem = /\s/.test(symbol.trim()) ? form.symbolProblem : undefined;
  /** The icon the project has, where this page's pack has it. */
  const [glyph, setGlyph] = useState<IconName | null>(
    project === undefined ? null : (projectGlyphOf(project) ?? null),
  );
  /** The image for the mark: a file chosen, `null` for none any more, nothing to keep the project's. */
  const [icon, setIcon] = useState<File | null | undefined>(undefined);
  // The image chosen, as an address the mark can show before it is saved: the file's own bytes,
  // read here. The pages' policy lets an image come from the console or from a `data:` address
  // and from nowhere else, so an address of the browser's own for the file (`blob:`) is refused
  // and the mark would stay its symbol. A file larger than an icon may be is not read: the
  // console refuses it when the form is sent.
  const [chosenSrc, setChosenSrc] = useState<string | undefined>(undefined);
  useEffect(() => {
    setChosenSrc(undefined);
    if (
      !(icon instanceof File) ||
      icon.size > MAX_PROJECT_ICON_BYTES ||
      typeof FileReader === "undefined"
    ) {
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setChosenSrc(reader.result);
      }
    };
    reader.readAsDataURL(icon);
    // Another file chosen, or the form gone, before this one was read: its answer is dropped.
    return () => {
      reader.onload = null;
      reader.abort();
    };
  }, [icon]);
  const kept = icon === undefined ? (project?.icon ?? null) : null;
  /** The mark as it will be, from what is typed and chosen so far. */
  const preview = {
    key: key.trim() === "" ? keyOf(name) : key.trim(),
    name: name.trim() === "" ? "?" : name.trim(),
    color: color === "" ? null : color,
    symbol: symbol.trim() === "" ? null : symbol.trim(),
    glyph,
    icon: icon instanceof File ? { sha256: "chosen" } : kept,
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const settings: ProjectSettings = {
      name: name.trim(),
      description: description.trim(),
      visibility,
      skillsAddress: skillsAddress.trim() === "" ? null : skillsAddress.trim(),
      color: preview.color,
      symbol: preview.symbol,
      glyph,
    };
    if (project === undefined || opened === undefined) {
      props.onSubmit({ key: key.trim(), ...settings }, icon);
    } else {
      const laidOn = (now: RestProject) => projectPatch(opened, settings, now);
      props.onSubmit(laidOn(project), icon, laidOn);
    }
  };

  return (
    <form className="sc-form" onSubmit={submit}>
      {/* What the project is first; then, each under its title, who is in it and the skills it
          reads, and how it is shown. */}
      <div className="sc-form-part">
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.name}</span>
            <input
              className="sc-input"
              value={name}
              maxLength={MAX_PROJECT_NAME_LENGTH}
              required
              onFocus={() => setNaming(true)}
              onBlur={() => setNaming(false)}
              onChange={(event) => {
                setName(event.target.value);
                if (!keyTouched) {
                  setKey(keyOf(event.target.value));
                }
              }}
            />
          </label>
          <KeyField
            label={form.key}
            hint={form.keyHint}
            value={key}
            most={MAX_PROJECT_KEY_LENGTH}
            reserved={RESERVED_PROJECT_KEYS}
            made={project !== undefined}
            naming={naming}
            onChange={(value) => {
              setKeyTouched(true);
              setKey(value);
            }}
          />
        </div>
        <label className="sc-field">
          <span className="sc-field-label">{form.description}</span>
          <textarea
            className="sc-input sc-textarea"
            value={description}
            maxLength={MAX_PROJECT_DESCRIPTION_LENGTH}
            rows={2}
            placeholder={form.descriptionPlaceholder}
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
      </div>
      <section className="sc-form-part" aria-label={form.parts.access}>
        <h2 className="sc-section-title">{form.parts.access}</h2>
        <div className="sc-field-row">
          <label className="sc-field">
            <span className="sc-field-label">{form.whoIsMember}</span>
            <select
              className="sc-input"
              value={visibility}
              onChange={(event) => setVisibility(event.target.value as ProjectVisibility)}
            >
              {PROJECT_VISIBILITIES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {words.vocabulary.visibility[candidate]}
                </option>
              ))}
            </select>
          </label>
          <Field
            label={form.skillsAddress}
            problem={writing ? undefined : addressProblem}
            hint={form.skillsAddressHint(props.organizationAddress ?? null)}
          >
            {(field) => (
              <span className="sc-input-group">
                {props.skillsSource !== undefined && (
                  <span className="sc-input-prefix">{props.skillsSource}</span>
                )}
                <input
                  {...field}
                  ref={unlessTold(addressProblem)}
                  className="sc-input"
                  value={skillsAddress}
                  maxLength={MAX_SKILLS_ADDRESS_LENGTH}
                  placeholder={form.skillsAddressPlaceholder}
                  spellCheck={false}
                  onFocus={() => setWriting(true)}
                  onBlur={() => setWriting(false)}
                  onChange={(event) => setSkillsAddress(event.target.value)}
                />
              </span>
            )}
          </Field>
        </div>
      </section>
      <section className="sc-form-part" aria-label={form.parts.look}>
        <h2 className="sc-section-title">{form.parts.look}</h2>
        <div className="sc-field-row sc-mark-row">
          <ProjectMark project={preview} size="lg" iconSrc={chosenSrc} />
          <div className="sc-field">
            <span className="sc-field-label">{form.icon}</span>
            <IconPicker value={glyph} label={form.icon} onChange={setGlyph} />
          </div>
          <Field label={form.symbol} problem={symbolProblem}>
            {(field) => (
              <input
                {...field}
                ref={unlessTold(symbolProblem)}
                className="sc-input"
                value={symbol}
                maxLength={MAX_PROJECT_SYMBOL_LENGTH}
                placeholder={projectSymbolOf({ name: preview.name, symbol: null })}
                onChange={(event) => setSymbol(event.target.value)}
              />
            )}
          </Field>
          <label className="sc-field">
            <span className="sc-field-label">{form.color}</span>
            <select
              className="sc-input"
              value={color}
              onChange={(event) => setColor(event.target.value as ColorName | "")}
            >
              <option value="">{form.colorAuto}</option>
              {COLOR_NAMES.map((candidate) => (
                <option key={candidate} value={candidate}>
                  {words.vocabulary.categoryColor[candidate]}
                </option>
              ))}
            </select>
          </label>
          <label className="sc-field">
            <span className="sc-field-label">{form.image}</span>
            <input
              key={icon === null ? "none" : "some"}
              className="sc-input sc-input-file"
              type="file"
              accept={PROJECT_ICON_TYPES.join(",")}
              onChange={(event) => setIcon(event.target.files?.[0] ?? undefined)}
            />
          </label>
          {(icon instanceof File || kept !== null) && (
            <Button variant="ghost" size="sm" onClick={() => setIcon(null)}>
              {form.imageRemove}
            </Button>
          )}
        </div>
      </section>
      {props.error !== undefined && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant="primary"
          disabled={props.busy === true || name.trim() === "" || key.trim() === ""}
        >
          {project === undefined ? form.make : words.common.save}
        </Button>
        {props.onCancel !== undefined && (
          <Button variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

export interface MemberListProps {
  readonly members: readonly RestMember[];
  /** The people of the workspace who may be listed: those not listed yet are offered. */
  readonly people: readonly RestPerson[];
  /** Whoever is looking, so that their own row says so. */
  readonly me?: RestPerson | undefined;
  /**
   * Whether the project is open to the workspace (ADR-0035): everyone of it is a member, the
   * list is everyone, nobody is added or removed, and an owner is made from a row.
   */
  readonly open?: boolean | undefined;
  /** Called with a person to list, and what they are to be. Left out, the list is read here, not changed. */
  readonly onAdd?: ((input: RestMemberInput) => void) | undefined;
  /**
   * Finds a person of the workspace by their exact login, or nobody: given to an owner whose
   * People page shows only whom they share a project with, so that they list someone it does
   * not show (ADR-0035). With `onAdd` only.
   */
  readonly lookup?: ((login: string) => Promise<RestPersonFound | undefined>) | undefined;
  readonly onChangeRole?: ((member: RestMember, role: ProjectRole) => void) | undefined;
  readonly onRemove?: ((member: RestMember) => void) | undefined;
  /** Where a member's work is seen; given to the project's owners. */
  readonly workHref?: ((member: RestMember) => string) | undefined;
  readonly busy?: boolean | undefined;
  readonly empty?: ReactNode;
}

export function MemberList(props: MemberListProps) {
  const words = useWords();
  const members = words.projects.members;
  const listed = new Set(props.members.map((member) => member.person.id));
  const candidates = props.people.filter((person) => !listed.has(person.id));
  const [personId, setPersonId] = useState("");
  const [role, setRole] = useState<ProjectRole>("member");
  const [login, setLogin] = useState("");
  const [notFound, setNotFound] = useState<string | undefined>(undefined);
  const [looking, setLooking] = useState(false);
  const addByLogin = async () => {
    const wanted = login.trim();
    if (wanted === "" || props.lookup === undefined) {
      return;
    }
    setLooking(true);
    try {
      const found = await props.lookup(wanted);
      if (found === undefined) {
        setNotFound(wanted);
        return;
      }
      setNotFound(undefined);
      setLogin("");
      props.onAdd?.({ personId: found.id, role });
    } catch {
      setNotFound(wanted);
    } finally {
      setLooking(false);
    }
  };
  return (
    <div className="sc-members">
      {props.members.length === 0 ? (
        (props.empty ?? null)
      ) : (
        <ul className="sc-people" aria-label={members.list}>
          {props.members.map((member) => (
            <li key={member.person.id} className="sc-person-row">
              <PersonChip person={member.person} size="md" />
              {props.me?.id === member.person.id && (
                <span className="sc-person-you">{words.common.you}</span>
              )}
              <span className="sc-person-name">
                {member.person.name ?? ""}
                <span className="sc-muted">
                  {" "}
                  {members.since.before}
                  <Time iso={member.addedAt} />
                  {members.since.after}
                </span>
              </span>
              {props.onChangeRole === undefined || member.person.role === "admin" ? (
                // An administrator owns every project by office: nothing here changes that.
                <span className="sc-small sc-member-role">
                  <ProjectRoleBadge role={member.role} />
                  {member.person.role === "admin" && (
                    <span className="sc-muted"> {words.vocabulary.role.admin}</span>
                  )}
                </span>
              ) : (
                <label className="sc-field sc-field-inline">
                  <span className="sc-visually-hidden">
                    {members.roleOf(personName(member.person))}
                  </span>
                  <select
                    className="sc-input"
                    value={member.role}
                    disabled={props.busy === true}
                    onChange={(event) =>
                      props.onChangeRole?.(member, event.target.value as ProjectRole)
                    }
                  >
                    {PROJECT_ROLES.map((candidate) => (
                      <option key={candidate} value={candidate}>
                        {words.vocabulary.projectRole[candidate]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {props.workHref !== undefined && (
                <a className="sc-button sc-button-ghost sc-button-sm" href={props.workHref(member)}>
                  {words.people.work}
                </a>
              )}
              {props.onRemove !== undefined && props.open !== true && (
                <Button
                  variant="danger"
                  size="sm"
                  disabled={props.busy === true}
                  onClick={() => props.onRemove?.(member)}
                >
                  {words.common.remove}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {props.onAdd !== undefined && props.open !== true && candidates.length > 0 && (
        <form
          className="sc-form sc-member-form"
          aria-label={members.addAria}
          onSubmit={(event) => {
            event.preventDefault();
            if (personId !== "") {
              props.onAdd?.({ personId, role });
              setPersonId("");
            }
          }}
        >
          <div className="sc-field-row">
            <div className="sc-field">
              <span className="sc-field-label">{members.person}</span>
              <Picker
                value={candidates.find((person) => person.id === personId)}
                search={peopleSearch(candidates)}
                keyOf={(person) => person.id}
                render={(person) => <PersonChip person={person} size="sm" />}
                renderOption={(person) => <PersonOption person={person} />}
                label={members.person}
                placeholder={members.chooseSomeone}
                disabled={props.busy === true}
                onChange={(person) => setPersonId(person?.id ?? "")}
              />
            </div>
            <label className="sc-field">
              <span className="sc-field-label">{members.as}</span>
              <select
                className="sc-input"
                value={role}
                onChange={(event) => setRole(event.target.value as ProjectRole)}
              >
                {PROJECT_ROLES.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {words.vocabulary.projectRole[candidate]}
                  </option>
                ))}
              </select>
            </label>
            <div className="sc-form-actions">
              <Button
                type="submit"
                variant="primary"
                disabled={props.busy === true || personId === ""}
              >
                {members.add}
              </Button>
            </div>
          </div>
        </form>
      )}
      {props.onAdd !== undefined && props.lookup !== undefined && props.open !== true && (
        <form
          className="sc-form sc-member-form"
          aria-label={members.addByLoginAria}
          onSubmit={(event) => {
            event.preventDefault();
            void addByLogin();
          }}
        >
          <div className="sc-field-row">
            <label className="sc-field">
              <span className="sc-field-label">{members.login}</span>
              <input
                className="sc-input"
                value={login}
                autoComplete="off"
                onChange={(event) => {
                  setLogin(event.target.value);
                  setNotFound(undefined);
                }}
              />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">{members.as}</span>
              <select
                className="sc-input"
                value={role}
                onChange={(event) => setRole(event.target.value as ProjectRole)}
              >
                {PROJECT_ROLES.map((candidate) => (
                  <option key={candidate} value={candidate}>
                    {words.vocabulary.projectRole[candidate]}
                  </option>
                ))}
              </select>
            </label>
            <div className="sc-form-actions">
              <Button
                type="submit"
                variant="primary"
                disabled={props.busy === true || looking || login.trim() === ""}
              >
                {members.addByLogin}
              </Button>
            </div>
          </div>
          <p className="sc-field-hint">
            {notFound === undefined ? members.lookupHint : members.nobodyCalled(notFound)}
          </p>
        </form>
      )}
    </div>
  );
}

export interface PackTokenFormProps {
  /** Whether the project holds a pack token now, so that it can be taken away. */
  readonly set: boolean;
  /** When the token held now was set, so that an owner knows what they replace. */
  readonly setAt?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /** Called with the token as typed or pasted; it travels to the console once and is shown nowhere after. */
  readonly onSubmit: (token: string) => void;
  readonly onRemove?: (() => void) | undefined;
  readonly onCancel?: (() => void) | undefined;
}

/** Where an owner gives the project the pack token it reads a private pack with (ADR-0028), or takes it away. */
export function PackTokenForm(props: PackTokenFormProps) {
  const words = useWords();
  const pack = words.projects.packToken;
  const [token, setToken] = useState("");
  const typed = token.trim();
  const ready = typed.length >= 8 && !/\s/.test(typed);
  return (
    <form
      className="sc-form"
      aria-label={pack.pasteAria}
      onSubmit={(event: FormEvent) => {
        event.preventDefault();
        if (ready && props.busy !== true) {
          props.onSubmit(typed);
          setToken("");
        }
      }}
    >
      <p className="sc-field-hint">{pack.hint}</p>
      {props.set && props.setAt !== undefined && (
        <p className="sc-muted">
          {pack.setSince} <Time iso={props.setAt} />
        </p>
      )}
      <label className="sc-field">
        <span className="sc-field-label">{pack.label}</span>
        <input
          className="sc-input"
          type="password"
          autoComplete="off"
          spellCheck={false}
          value={token}
          placeholder={pack.placeholder}
          disabled={props.busy === true}
          onChange={(event) => setToken(event.target.value)}
        />
      </label>
      {props.error !== undefined && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button type="submit" variant="secondary" disabled={!ready || props.busy === true}>
          {props.set ? pack.replace : pack.set}
        </Button>
        {props.set && props.onRemove !== undefined && (
          <Button variant="danger" disabled={props.busy === true} onClick={props.onRemove}>
            {pack.remove}
          </Button>
        )}
        {props.onCancel !== undefined && (
          <Button variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}
