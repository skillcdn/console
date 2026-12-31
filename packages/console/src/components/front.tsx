import { type FormEvent, type ReactNode, useState } from "react";
import {
  type FrontNewWorkspace,
  type FrontWorkspaces,
  INVITATION_NOTE_AT_MOST,
  type OperatorInvitation,
  type OperatorInvitations,
  type OperatorMadeInvitation,
  type OperatorNewInvitation,
  WORKSPACE_INVITATION_DAYS,
  WORKSPACE_INVITATION_DAYS_AT_MOST,
} from "../front-door.js";
import { useFrontWords } from "../i18n/front.js";
import { useLanguage } from "../i18n/index.js";
import { MAX_LOGIN_LENGTH } from "../limits.js";
import { Field, wrongSoFar } from "./field.js";
import { FormEnd, isShortName, Pane, slugOf, useSetWords } from "./operator.js";
import { Said, useHeadingOf } from "./shown-now.js";
import { Badge, Button, Callout, CopyButton, formatInstant, Time } from "./ui.js";

// What the front door shows whoever is signed in to nothing there (ADR-0368): the workspaces of
// their account, and the form of the one an invitation makes; and, for an operator, the making
// of such an invitation. Takes its data as props and nothing from the network.

/** A page that says one thing and no more, as an empty list says it: its title is the page's heading. */
export function OnlyThis(props: {
  readonly title: string;
  readonly body?: string;
  readonly action?: ReactNode;
}) {
  return (
    <div className="sc-empty">
      <h1 className="sc-empty-title">{props.title}</h1>
      {props.body !== undefined && <p className="sc-empty-body">{props.body}</p>}
      {props.action !== undefined && <div className="sc-empty-action">{props.action}</div>}
    </div>
  );
}

/** The workspaces of whoever is there, each a link to where one signs in to it. */
export function WorkspaceLinks(props: { readonly workspaces: FrontWorkspaces["workspaces"] }) {
  const words = useFrontWords().mine;
  return (
    <ul className="sc-task-rows" aria-label={words.title}>
      {props.workspaces.map((workspace) => (
        <li key={workspace.host} className="sc-task-row">
          <a className="sc-task-row-title" href={workspace.url}>
            {workspace.name}
          </a>
          <span className="sc-task-row-project">{workspace.host}</span>
          {workspace.state !== "active" && (
            <span className="sc-task-row-meta">
              <Badge tone={workspace.state === "suspended" ? "warning" : "neutral"}>
                {words[workspace.state]}
              </Badge>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/** What somebody invited to make a workspace says of it: its name, and the label its address is made of. */
export function InvitedForm(props: {
  /** What an address is made of, with `{label}` in it. */
  readonly hostPattern: string;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (asked: Pick<FrontNewWorkspace, "name" | "label">) => void;
}) {
  const words = useFrontWords().invited;
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<string>();
  const [typing, setTyping] = useState(false);
  const label = typed ?? slugOf(name);
  const good = isShortName(label);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (good && name.trim() !== "") {
      props.onSubmit({ name: name.trim(), label });
    }
  };
  return (
    <form className="sc-form" aria-label={words.title} onSubmit={submit}>
      <Field label={words.name} problem={undefined} hint={words.nameHint}>
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={name}
            maxLength={100}
            autoComplete="off"
            required
            onChange={(event) => setName(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={words.label}
        problem={wrongSoFar(label, isShortName, typing) ? words.labelWrong : undefined}
        hint={
          good ? words.labelMakes(props.hostPattern.replace("{label}", label)) : words.labelHint
        }
      >
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={label}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            onChange={(event) => setTyped(event.target.value.toLowerCase())}
          />
        )}
      </Field>
      <FormEnd busy={props.busy} error={props.error} submit={words.submit} />
    </form>
  );
}

/** What an operator says of an invitation: the limits its workspace gets, whom it is for, how long it is open, and what they know it by. */
export function InviteForm(
  props: InviteFieldsProps & {
    /** The one just made, whose link is shown this once. */
    readonly made?: OperatorMadeInvitation | undefined;
    /** Whether that one opens for nobody any more: its link is no longer there to be copied. */
    readonly over?: boolean | undefined;
  },
) {
  const words = useFrontWords().invite;
  const { made } = props;
  const link = props.over === true ? undefined : made;
  const forWhom = useForWhom();
  const heading = useHeadingOf(made?.invitation.id ?? "none");
  return (
    <Pane title={words.new} heading={heading}>
      <Said>
        {link === undefined
          ? undefined
          : `${words.made.title}. ${forWhom(link.invitation)}. ${words.made.body}`}
      </Said>
      {link !== undefined && (
        <Callout title={words.made.title} inRegion>
          <p>
            {link.invitation.note !== null && `${link.invitation.note} · `}
            {forWhom(link.invitation)}
          </p>
          <p>{words.made.body}</p>
          <div className="sc-copyable">
            <pre className="sc-code">{link.url}</pre>
            <CopyButton key={link.url} text={link.url} size="sm" />
          </div>
        </Callout>
      )}
      {/* The next one is asked for with nothing of the last, and by nobody who pressed once more. */}
      <InviteFields key={made?.invitation.id} {...props} waits={made !== undefined} />
    </Pane>
  );
}

interface InviteFieldsProps {
  readonly sets: OperatorInvitations["sets"];
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (asked: OperatorNewInvitation) => void;
}

/**
 * The fields of an invitation. Empty they are a good answer, one for whoever has the link: where
 * the last was just made in their place (`waits`), a press that comes twice would make such a
 * one and show its link for the other's, so that nothing is made until something is filled in.
 */
function InviteFields(props: InviteFieldsProps & { readonly waits: boolean }) {
  const front = useFrontWords();
  const words = front.invite;
  const { limits } = front.one;
  const setWords = useSetWords();
  const [set, setSet] = useState("default");
  const [login, setLogin] = useState("");
  const [note, setNote] = useState("");
  const [days, setDays] = useState(String(WORKSPACE_INVITATION_DAYS));
  const [touched, setTouched] = useState(!props.waits);
  const asked = /^\d{1,3}$/.test(days.trim()) ? Number(days) : 0;
  const good = asked >= 1 && asked <= WORKSPACE_INVITATION_DAYS_AT_MOST;
  const holds = setWords(props.sets.find(({ name }) => name === set)?.bounds ?? {});
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (good && touched) {
      props.onSubmit({
        set,
        days: asked,
        ...(login.trim() === "" ? {} : { login: login.trim() }),
        ...(note.trim() === "" ? {} : { note: note.trim() }),
      });
    }
  };
  return (
    <form
      className="sc-form"
      aria-label={words.new}
      onSubmit={submit}
      onChange={() => setTouched(true)}
    >
      {props.sets.length > 1 ? (
        <Field label={limits.set} problem={undefined} hint={holds}>
          {(field) => (
            <select
              {...field}
              className="sc-input"
              value={set}
              onChange={(event) => setSet(event.target.value)}
            >
              {props.sets.map(({ name }) => (
                <option key={name} value={name}>
                  {name === "default" ? limits.setDefault : name}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : (
        <div className="sc-field">
          <p className="sc-field-label">{words.holds.title}</p>
          <p className="sc-field-hint">{holds}</p>
        </div>
      )}
      <Field label={words.login} problem={undefined} hint={words.loginHint}>
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={login}
            maxLength={MAX_LOGIN_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => setLogin(event.target.value)}
          />
        )}
      </Field>
      <Field label={words.note} problem={undefined} hint={words.noteHint}>
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={note}
            maxLength={INVITATION_NOTE_AT_MOST}
            autoComplete="off"
            onChange={(event) => setNote(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={words.days}
        problem={
          good || days === "" ? undefined : words.daysWrong(WORKSPACE_INVITATION_DAYS_AT_MOST)
        }
      >
        {(field) => (
          <input
            {...field}
            className="sc-input"
            inputMode="numeric"
            autoComplete="off"
            value={days}
            required
            onChange={(event) => setDays(event.target.value)}
          />
        )}
      </Field>
      <FormEnd busy={props.busy || !touched} error={props.error} submit={words.submit}>
        {!touched && <span className="sc-muted">{words.nextOne}</span>}
      </FormEnd>
    </form>
  );
}

const TONE_OF = {
  open: "accent",
  begun: "accent",
  used: "neutral",
  over: "neutral",
  revoked: "neutral",
} as const satisfies Record<OperatorInvitation["standing"], string>;

/** Whom an invitation is for: a login, or whoever has its link. */
function useForWhom(): (one: OperatorInvitation) => string {
  const words = useFrontWords().invite;
  return ({ login }) => (login === null ? words.anyone : words.only(login));
}

/** What an invitation is known by where no row of it stands: its note or whom it is for, and when it was made. */
export function useInvitationNamed(): (
  one: OperatorInvitation,
) => readonly [which: string, madeAt: string] {
  const forWhom = useForWhom();
  const { tag } = useLanguage();
  return (one) => [one.note ?? forWhom(one), formatInstant(one.createdAt, tag)];
}

/**
 * The invitations of a deployment, those that open first: what each is known by, and whom it is
 * for; of the others the workspace it made, and never who made it, which is kept nowhere; when it
 * was made and how it stands, with why somebody could not use it. Several made on one day for
 * whoever has the link differ by nothing else, and one of them is taken back: its button says which,
 * and a press asks once more by that name. The rows move up as one is taken back, so that a second
 * press at the same place is another's, and nothing brings one back.
 */
export function InvitationRows(props: {
  readonly items: readonly OperatorInvitation[];
  readonly hrefOf: (slug: string) => string;
  readonly busy: boolean;
  readonly onTakeBack: (one: OperatorInvitation) => void;
}) {
  const front = useFrontWords();
  const words = front.invite;
  const named = useInvitationNamed();
  const forWhom = useForWhom();
  const takeBack = (one: OperatorInvitation): void => {
    if (window.confirm(words.takeBackAsk(...named(one)))) {
      props.onTakeBack(one);
    }
  };
  if (props.items.length === 0) {
    return <p className="sc-muted">{words.none}</p>;
  }
  return (
    <ul className="sc-task-rows" aria-label={words.list}>
      {props.items.map((one) => (
        <li key={one.id} className="sc-task-row">
          <span className="sc-task-row-title">
            {one.note !== null && `${one.note} · `}
            {one.standing === "open" ? (
              forWhom(one)
            ) : one.workspace === null ? (
              words.noWorkspace
            ) : (
              <a href={props.hrefOf(one.workspace)}>{one.workspace}</a>
            )}
          </span>
          <span className="sc-task-row-project">
            {words.madeAt} <Time iso={one.createdAt} /> · {words.until} <Time iso={one.expiresAt} />
          </span>
          {one.refused !== null && (
            <span className="sc-task-row-project">
              {words.refused.at} <Time iso={one.refused.at} />. {words.refused.why[one.refused.why]}
            </span>
          )}
          <span className="sc-task-row-meta">
            {!(one.known && one.set === "default") && (
              <Badge tone={one.known ? "neutral" : "warning"}>
                {one.known ? one.set : front.one.limits.unknownSet(one.set)}
              </Badge>
            )}
            <Badge tone={TONE_OF[one.standing]}>{words.standing[one.standing]}</Badge>
            {one.standing === "open" && (
              <Button
                size="sm"
                disabled={props.busy}
                aria-label={words.takeBackOf(...named(one))}
                onClick={() => takeBack(one)}
              >
                {words.takeBack}
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}
