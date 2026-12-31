import { type FormEvent, type ReactNode, type Ref, useState } from "react";
import { WORKSPACE_BOUNDS, type WorkspaceBound } from "../api.js";
import {
  deletionWords,
  MAKING_STEPS,
  type OperatorAct,
  type OperatorFigures,
  type OperatorNewWorkspace,
  type OperatorStanding,
  type OperatorWorkspace,
  TROUBLE_DAYS,
} from "../front-door.js";
import { useFrontWords } from "../i18n/front.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { MAX_LOGIN_LENGTH } from "../limits.js";
import { FigureTable } from "./charts.js";
import { Field } from "./field.js";
import {
  Badge,
  Button,
  Callout,
  CopyButton,
  cx,
  EmptyState,
  formatBytes,
  formatInstant,
  Time,
} from "./ui.js";
import { WorkspaceUsageView } from "./workspace.js";

// What an operator of a deployment sees of its workspaces (ADR-0367): what each is, how it
// stands, what it holds against what it may, and what goes wrong in it, by numbers. There is no
// word here anybody wrote in a workspace, because none is answered. Takes its data as props and
// nothing from the network.

/** The share of a bound from which it is said to be near, as the workspace's own settings say it. */
const NEAR = 0.8;

export const own = <T,>(words: Readonly<Record<string, T>>, name: string): T | undefined =>
  Object.hasOwn(words, name) ? words[name] : undefined;

/** What a workspace holds against its bounds, as its own settings page shows it. */
function usageOf(workspace: OperatorWorkspace, held: NonNullable<OperatorFigures["held"]>) {
  return {
    items: WORKSPACE_BOUNDS.map((bound) => {
      const used = held[bound] ?? 0;
      const limit = workspace.limits.held[BOUND_OF[bound]] ?? null;
      return { bound, used, limit, near: limit !== null && used > 0 && used >= limit * NEAR };
    }),
  };
}

/** The deployment's name for the bound of a thing a workspace holds. */
export const BOUND_OF: Readonly<Record<WorkspaceBound, string>> = {
  projects: "projectsPerWorkspace",
  people: "people",
  agentAccounts: "agentAccounts",
  storedBytes: "storedBytes",
  plugins: "plugins",
};

/** How a workspace stands, in a badge; an active one needs none. */
export function StandingBadge(props: { readonly workspace: OperatorWorkspace }) {
  const words = useFrontWords();
  const { state, making, takingIn, removing } = props.workspace;
  if (state === "active") {
    return null;
  }
  return making?.stopped === true || removing?.stopped === true ? (
    <Badge tone="danger">{words.list.stopped}</Badge>
  ) : (
    <Badge
      tone={state === "suspended" ? "warning" : state === "closed" ? "neutral" : "accent"}
      live={state !== "suspended" && state !== "closed"}
    >
      {takingIn === null ? words.state[state] : words.one.takingIn.title}
    </Badge>
  );
}

/** What of a workspace wants an operator's eye, a badge a thing; nothing where nothing does. */
function Wanting(props: {
  readonly workspace: OperatorWorkspace;
  readonly figures: OperatorFigures | undefined;
}) {
  const words = useFrontWords().list;
  const { workspace, figures } = props;
  if (workspace.closed !== null) {
    // Nothing goes on in it, and nothing of it is asked: only how long it is kept is the operator's to see to.
    return workspace.closed.deletable ? <Badge tone="warning">{words.deletable}</Badge> : null;
  }
  const held = figures?.held ?? null;
  const usage = held === null ? [] : usageOf(workspace, held).items;
  const full = usage.some((item) => item.limit !== null && item.used >= item.limit);
  const near = usage.some((item) => item.near);
  const troubles = (figures?.troubles ?? []).reduce((sum, trouble) => sum + trouble.count, 0);
  return (
    <>
      {figures !== undefined && figures.served !== "served" && (
        <Badge tone="danger">{words.notServed}</Badge>
      )}
      {troubles > 0 && <Badge tone="warning">{words.troubles(troubles)}</Badge>}
      {full ? (
        <Badge tone="danger">{words.full}</Badge>
      ) : (
        near && <Badge tone="warning">{words.near}</Badge>
      )}
      {workspace.limits.own?.ended === true && <Badge tone="warning">{words.ended}</Badge>}
      {workspace.state === "active" && !workspace.schema.current && (
        <Badge tone="warning">{words.behind}</Badge>
      )}
      {workspace.limits.set !== "default" && <Badge>{workspace.limits.set}</Badge>}
    </>
  );
}

/** The workspaces of a deployment, a row each, with what of each wants looking at. */
export function OperatorWorkspaceRows(props: {
  readonly workspaces: readonly OperatorWorkspace[];
  readonly figures: ReadonlyMap<string, OperatorFigures>;
  readonly hrefOf: (slug: string) => string;
}) {
  const words = useFrontWords().list;
  return (
    <ul className="sc-task-rows" aria-label={words.title}>
      {props.workspaces.map((workspace) => (
        <li key={workspace.slug} className="sc-task-row">
          <a className="sc-task-row-title" href={props.hrefOf(workspace.slug)}>
            {workspace.name}
          </a>
          <span className="sc-task-row-project">
            {workspace.host}
            {" · "}
            {workspace.closed !== null ? (
              <>
                {words.closed} <Time iso={workspace.closed.since} precision="day" />
              </>
            ) : workspace.lastActiveAt === null ? (
              words.neverActive
            ) : (
              <>
                {words.lastActive} <Time iso={workspace.lastActiveAt} precision="week" />
              </>
            )}
          </span>
          <span className="sc-task-row-meta">
            <StandingBadge workspace={workspace} />
            <Wanting workspace={workspace} figures={props.figures.get(workspace.slug)} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A pane of a workspace's page, under its name. */
export function Pane(props: {
  readonly title: string;
  readonly lead?: string | undefined;
  readonly end?: ReactNode;
  /** Its heading, for the focus to go to where it takes the place of what was pressed. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
  readonly children: ReactNode;
}) {
  return (
    <section className="sc-panel" aria-label={props.title}>
      <div className="sc-section-head">
        <h2 ref={props.heading} tabIndex={-1} className="sc-section-title">
          {props.title}
        </h2>
        {props.end}
      </div>
      {props.lead !== undefined && <p className="sc-settings-hint">{props.lead}</p>}
      {props.children}
    </section>
  );
}

/** What a workspace is: its address, its short name, its limits' set, its database's version. */
export function OperatorFacts(props: { readonly workspace: OperatorWorkspace }) {
  const words = useFrontWords().one.facts;
  const { workspace } = props;
  const { schema } = workspace;
  const rows: readonly (readonly [string, ReactNode])[] = [
    [
      words.address,
      <a key="address" href={workspace.url}>
        {workspace.host}
      </a>,
    ],
    [words.slug, workspace.slug],
    [
      words.schema,
      schema.current
        ? words.current
        : schema.version === null
          ? words.noVersion
          : words.behind(schema.version),
    ],
    [words.made, <Time key="made" iso={workspace.createdAt} />],
    [
      words.lastActive,
      workspace.lastActiveAt === null ? (
        words.never
      ) : (
        <Time key="active" iso={workspace.lastActiveAt} />
      ),
    ],
    ...(workspace.closed === null
      ? []
      : [[words.closed, <Time key="closed" iso={workspace.closed.since} />] as const]),
  ];
  return (
    <Pane title={words.title}>
      <dl className="sc-facts sc-facts-plain">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </Pane>
  );
}

/** The making of a workspace, step by step, for whoever watches it; and the way on where it stopped. */
export function MakingSteps(props: {
  readonly making: {
    readonly step: string | null;
    readonly stopped: boolean;
    /** What stopped it, in the server's words, for an operator alone. */
    readonly why?: string | null | undefined;
  };
  /** What each step is called to whoever watches; to an operator, what it is at the server. */
  readonly steps?: Readonly<Record<string, string>> | undefined;
  /** What whoever watches does where it stopped, beside the button that goes on. */
  readonly stopped?: string | undefined;
  /** The button that asks for the making again. */
  readonly goOn: ReactNode;
  /** Its heading, for the focus to go to where it takes the place of what was pressed. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
}) {
  const front = useFrontWords();
  const words = front.one.making;
  const { making } = props;
  const at = Math.max(
    0,
    // Whatever step the server names: a later one of its own is not among these.
    (MAKING_STEPS as readonly (string | null)[]).indexOf(making.step),
  );
  return (
    <Pane
      title={making.stopped ? front.list.stopped : words.title}
      lead={making.stopped ? undefined : words.body}
      heading={props.heading}
    >
      <ol className="sc-steps">
        {MAKING_STEPS.map((step, index) => (
          <li
            key={step}
            className={cx("sc-step", index < at && "sc-step-done", index === at && "sc-step-next")}
            aria-current={index === at ? "step" : undefined}
          >
            <span className="sc-step-mark" aria-hidden="true">
              {index < at ? "✓" : index + 1}
            </span>
            <div className="sc-step-what">
              <p className="sc-step-title">{own(props.steps ?? words.steps, step) ?? step}</p>
              {index === at && making.stopped && (
                <Callout tone="danger" title={words.stopped} action={props.goOn}>
                  {making.why !== null && making.why !== undefined && <p>{making.why}</p>}
                  <p>{props.stopped ?? words.stoppedBody}</p>
                </Callout>
              )}
            </div>
          </li>
        ))}
      </ol>
    </Pane>
  );
}

/** A console of its own that is becoming this workspace: it goes on by the words at the server alone. */
export function TakingIn(props: { readonly words: string }) {
  const words = useFrontWords().one.takingIn;
  return (
    <Pane title={words.title} lead={words.body}>
      <pre className="sc-code">{props.words}</pre>
    </Pane>
  );
}

/** What a workspace holds against what it may, or why it is not known. */
export function OperatorUsage(props: {
  readonly workspace: OperatorWorkspace;
  readonly figures: OperatorFigures;
}) {
  const { one } = useFrontWords();
  const { figures, workspace } = props;
  return (
    <>
      {figures.served !== "served" && <Callout tone="danger">{one.served[figures.served]}</Callout>}
      <Pane
        title={one.usage.title}
        end={
          <span className="sc-note">
            {one.usage.readAt} <Time iso={figures.readAt} precision="clock" />
          </span>
        }
      >
        {figures.held === null ? (
          <p className="sc-muted">{one.usage.unread}</p>
        ) : (
          <WorkspaceUsageView usage={usageOf(workspace, figures.held)} fullNote={one.usage.full} />
        )}
      </Pane>
    </>
  );
}

/** The runners of a workspace's agent accounts, by version. */
export function OperatorRunners(props: { readonly figures: OperatorFigures }) {
  const words = useFrontWords().one.runners;
  const { tag } = useLanguage();
  const { runners } = props.figures;
  return (
    <Pane title={words.title}>
      {runners.length === 0 ? (
        <p className="sc-muted">{words.none}</p>
      ) : (
        <FigureTable
          caption={words.title}
          columns={[words.version, words.accounts, words.heard]}
          language={tag}
          rows={runners.map(({ version, count, heard }) => ({
            id: version,
            label: version === "other" ? words.other : version,
            values: [count, heard],
          }))}
        />
      )}
    </Pane>
  );
}

/** What goes wrong in a workspace, by kind and in numbers. */
export function OperatorTroubles(props: { readonly figures: OperatorFigures }) {
  const words = useFrontWords().one.troubles;
  const { tag } = useLanguage();
  const { troubles } = props.figures;
  return (
    <Pane title={words.title} lead={words.lead(TROUBLE_DAYS)}>
      {troubles.length === 0 ? (
        <p className="sc-muted">{words.none}</p>
      ) : (
        <FigureTable
          caption={words.title}
          columns={[words.kind, words.count]}
          language={tag}
          rows={troubles.map(({ kind, count }) => ({
            id: kind,
            label: own(words.kinds, kind) ?? kind,
            values: [count],
          }))}
        />
      )}
    </Pane>
  );
}

/** What a form of these ends with: what went wrong, and its button. */
export function FormEnd(props: {
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly submit: string;
  /** Whether what it does takes something from people who use it now. */
  readonly danger?: boolean | undefined;
  readonly children?: ReactNode;
}) {
  return (
    <>
      {props.error !== undefined && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button
          type="submit"
          variant={props.danger === true ? "danger" : "primary"}
          disabled={props.busy}
        >
          {props.submit}
        </Button>
        {props.children}
      </div>
    </>
  );
}

/** One word typed and sent: a login to name, an address to move to. */
export function OneWordForm(props: {
  readonly title: string;
  readonly body: string;
  readonly label: string;
  readonly submit: string;
  readonly placeholder?: string | undefined;
  readonly atMost: number;
  readonly busy: boolean;
  readonly error?: string | undefined;
  /** What is said once it is done. */
  readonly done?: string | undefined;
  readonly onSubmit: (word: string) => void;
}) {
  const [word, setWord] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (word.trim() !== "") {
      props.onSubmit(word.trim());
    }
  };
  return (
    <Pane title={props.title} lead={props.body}>
      <div role="status">
        {props.done !== undefined && <Callout inRegion>{props.done}</Callout>}
      </div>
      <form className="sc-form" aria-label={props.title} onSubmit={submit}>
        <Field label={props.label} problem={undefined}>
          {(field) => (
            <input
              {...field}
              className="sc-input"
              value={word}
              maxLength={props.atMost}
              placeholder={props.placeholder}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              onChange={(event) => setWord(event.target.value)}
            />
          )}
        </Field>
        <FormEnd busy={props.busy} error={props.error} submit={props.submit} />
      </form>
    </Pane>
  );
}

/**
 * Whether a workspace is served, and the button that suspends it or opens it again, one that is
 * suspended and one that is closed alike. Each asks once more, by the workspace's name: the one
 * comes up in the other's place, where a press that comes twice would undo what the first did.
 */
export function StandingPane(props: {
  readonly name: string;
  readonly state: OperatorStanding["state"];
  /** Its heading, for the focus to go to where it takes the place of what was pressed. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (state: OperatorStanding["state"]) => void;
}) {
  const { suspend, resume, closed } = useFrontWords().one.standing;
  const words = { active: suspend, suspended: resume, closed }[props.state];
  return (
    <Pane title={words.title} lead={words.body} heading={props.heading}>
      <form
        className="sc-form"
        aria-label={words.title}
        onSubmit={(event) => {
          event.preventDefault();
          if (window.confirm(words.ask(props.name))) {
            props.onSubmit(props.state === "active" ? "suspended" : "active");
          }
        }}
      >
        <FormEnd busy={props.busy} error={props.error} submit={words.submit} />
      </form>
    </Pane>
  );
}

/** The closing of a workspace, which takes it from everybody in it at once: asked for with its short name typed again. */
export function ClosingForm(props: {
  readonly slug: string;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: () => void;
}) {
  const { standing, facts } = useFrontWords().one;
  const words = standing.close;
  const [typed, setTyped] = useState("");
  const same = typed.trim() === props.slug;
  return (
    <Pane title={words.title} lead={words.body}>
      <form
        className="sc-form"
        aria-label={words.title}
        onSubmit={(event) => {
          event.preventDefault();
          if (same) {
            props.onSubmit();
          }
        }}
      >
        {/* What to type is the hint: a label may be set in capitals, and the name is not. */}
        <Field label={facts.slug} hint={words.confirm(props.slug)} problem={undefined}>
          {(field) => (
            <input
              {...field}
              className="sc-input"
              value={typed}
              maxLength={40}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              onChange={(event) => setTyped(event.target.value)}
            />
          )}
        </Field>
        <FormEnd busy={props.busy || !same} error={props.error} submit={words.submit} danger />
      </form>
    </Pane>
  );
}

/** The command that deletes one, to be taken to the server. */
function DeletionCommand(props: { readonly slug: string }) {
  const text = deletionWords(props.slug);
  return (
    <div className="sc-copyable">
      <pre className="sc-code">{text}</pre>
      <CopyButton size="sm" text={text} />
    </div>
  );
}

/**
 * How a workspace is deleted for good, which no page does (ADR-0370): from when one that is closed
 * may be, or that what was made of one that stopped may be, with the command that does it.
 */
export function DeletionPane(props: {
  readonly workspace: Pick<OperatorWorkspace, "slug" | "closed">;
}) {
  const words = useFrontWords().one.deletion;
  const { tag } = useLanguage();
  const { slug, closed } = props.workspace;
  return (
    <Pane
      title={words.title}
      lead={
        closed === null
          ? words.unmade
          : closed.deletable
            ? words.now
            : words.from(formatInstant(closed.deletableAt, tag))
      }
    >
      <DeletionCommand slug={slug} />
    </Pane>
  );
}

/** A workspace that is being deleted at the server: that it goes on there, or what stopped it and the command that goes on. */
export function DeletionUnderWay(props: {
  readonly slug: string;
  readonly removing: NonNullable<OperatorWorkspace["removing"]>;
  /** Its heading, for the focus to go to where the page comes to say so. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
}) {
  const words = useFrontWords().one.deletion;
  const { stopped, why } = props.removing;
  return (
    <Pane title={words.going} lead={stopped ? undefined : words.goingBody} heading={props.heading}>
      {stopped && (
        <>
          <Callout tone="danger" title={words.stopped}>
            {why !== null && <p>{why}</p>}
            <p>{words.stoppedBody}</p>
          </Callout>
          <DeletionCommand slug={props.slug} />
        </>
      )}
    </Pane>
  );
}

/** A short name made of a name where its letters allow one, for the person to change. */
export function slugOf(name: string): string {
  return (
    name
      .normalize("NFKD")
      // An accent stands by itself now, after its letter, and is no gap between two words.
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40)
      .replace(/-+$/, "")
  );
}
const SLUG = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
/** Whether a workspace may be called so: the label its address is made of, where the deployment makes one. */
export const isShortName = (value: string): boolean => SLUG.test(value);

/** What a new workspace is asked for with; also how one that stopped half-way is gone on with. */
export function NewWorkspaceForm(props: {
  /** What a host is made of, with `{label}` in it; null where each is typed. */
  readonly hostPattern: string | null;
  readonly from?: Partial<OperatorNewWorkspace> | undefined;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (asked: OperatorNewWorkspace) => void;
  /** A way on from what it was refused with, where asking again comes to the same. */
  readonly children?: ReactNode;
}) {
  const words = useFrontWords().make;
  const { from = {} } = props;
  const [name, setName] = useState(from.name ?? "");
  const [slug, setSlug] = useState(from.slug);
  const [host, setHost] = useState(from.host ?? "");
  const [administrator, setAdministrator] = useState(from.administrator ?? "");
  const short = slug ?? slugOf(name);
  const problem = short !== "" && !SLUG.test(short) ? words.slugWrong : undefined;
  const made = props.hostPattern?.replace("{label}", short);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (SLUG.test(short)) {
      props.onSubmit({
        // Under another short name it is another workspace, and goes on with none.
        ...(from.goesOnWith === undefined || short !== from.slug
          ? {}
          : { goesOnWith: from.goesOnWith }),
        slug: short,
        ...(name.trim() === "" ? {} : { name: name.trim() }),
        ...(host.trim() === "" ? {} : { host: host.trim() }),
        administrator: administrator.trim(),
      });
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
      <Field label={words.slug} problem={problem} hint={words.slugHint}>
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={short}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            onChange={(event) => setSlug(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={words.host}
        problem={undefined}
        hint={
          made === undefined
            ? words.hostHintAlone
            : SLUG.test(short)
              ? words.hostHint(made)
              : words.hostHintUnnamed
        }
      >
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={host}
            maxLength={253}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required={made === undefined}
            onChange={(event) => setHost(event.target.value)}
          />
        )}
      </Field>
      <Field label={words.administrator} problem={undefined} hint={words.administratorHint}>
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={administrator}
            maxLength={MAX_LOGIN_LENGTH}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            required
            onChange={(event) => setAdministrator(event.target.value)}
          />
        )}
      </Field>
      <FormEnd busy={props.busy} error={props.error} submit={words.submit}>
        {props.children}
      </FormEnd>
    </form>
  );
}

/** What the deployment's bounds are called and how each is written, one this version has no word for by the name it was sent under. */
export function useBoundWords(): {
  readonly called: (bound: string) => string;
  readonly shown: (bound: string, most: number) => string;
} {
  const names: Readonly<Record<string, string>> = useWords().settings.usage.bounds;
  const { tag } = useLanguage();
  return {
    called: (bound) => {
      const known = WORKSPACE_BOUNDS.find((name) => BOUND_OF[name] === bound);
      return known === undefined ? bound : (own(names, known) ?? bound);
    },
    shown: (bound, most) =>
      bound === BOUND_OF.storedBytes ? formatBytes(most) : new Intl.NumberFormat(tag).format(most),
  };
}

/** What a set holds a workspace to, a thing after another, those it leaves without a bound among them. */
export function useSetWords(): (bounds: Readonly<Record<string, number>>) => string {
  const words = useFrontWords().invite.holds;
  const { called, shown } = useBoundWords();
  return (bounds) => {
    const given = Object.keys(bounds);
    if (given.length === 0) {
      return words.nothing;
    }
    const known = WORKSPACE_BOUNDS.map((name) => BOUND_OF[name]);
    return [...known, ...given.filter((name) => !known.includes(name))]
      .map((name) => {
        const most = own(bounds, name);
        return `${called(name)}: ${most === undefined ? words.noLimit : shown(name, most)}`;
      })
      .join(" · ");
  };
}

/** A moment within a line, as the server writes one. */
const MOMENT = /\b\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/g;
/** One bound of a workspace within a line, as an operator types it at the server. */
const TYPED_BOUND = / (\w+)=(\d+)\b/g;
/** What a change of the limits is asked with, which what they were and what they are say too. */
const ASKED_FOR: ReadonlySet<string> = new Set(["set", "bounds", "until"]);

/**
 * What an act was written with, in the reader's words, its bounds and its moments among them,
 * in the order the pack has the words in: what it was before what it is, whatever order the
 * database answers them in. What has no word is for the server's own list of the acts, and a no
 * or a none says nothing.
 */
function useDetails(): (act: OperatorAct) => readonly string[] {
  const { record, one } = useFrontWords();
  const { tag } = useLanguage();
  const { called, shown } = useBoundWords();
  const order = Object.keys(record.details);
  const read = (value: string): string =>
    value
      .replace(
        TYPED_BOUND,
        (_, bound: string, most: string) => `, ${called(bound)} ${shown(bound, Number(most))}`,
      )
      .replace(/ until (?=\d{4}-)/, `, ${record.details.until} `)
      .replace(MOMENT, (moment) => formatInstant(moment, tag));
  return (act) => {
    const changed = act.detail.some(({ name }) => name === "after");
    const inOrder = [...act.detail].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name));
    return inOrder.flatMap(({ name, value }) => {
      const word = own(record.details, name);
      const said = name === "step" ? own(one.making.steps, value) : read(value);
      if (
        word === undefined ||
        said === undefined ||
        value === "false" ||
        value === "0" ||
        (changed && ASKED_FOR.has(name))
      ) {
        return [];
      }
      return [value === "true" ? word : `${word}: ${said}`];
    });
  };
}

/** What an act is written with where whoever was invited did it, and no operator (ADR-0368). */
const BY_INVITATION = "invited";
/** And where an administrator of the workspace did it: they give it another name (ADR-0035). */
const BY_ADMINISTRATOR = "administrator";

/** What was done to the workspaces, the newest first: who, what, and what it was before and after. */
export function OperatorRecordRows(props: {
  readonly acts: readonly OperatorAct[];
  /** Where a workspace's page is; left out where the record is one workspace's. */
  readonly hrefOf?: ((slug: string) => string) | undefined;
}) {
  const words = useFrontWords().record;
  const detailsOf = useDetails();
  const says = (act: OperatorAct, name: string): boolean =>
    act.detail.some((one) => one.name === name && one.value === "true");
  if (props.acts.length === 0) {
    return <EmptyState title={words.none} />;
  }
  return (
    <ul className="sc-task-rows" aria-label={words.title}>
      {props.acts.map((act) => {
        const said = own(words.acts, act.act) ?? act.act;
        const details = detailsOf(act).join(" · ");
        return (
          <li key={act.id} className="sc-task-row">
            <span className="sc-task-row-title">
              {said}
              {props.hrefOf !== undefined && act.workspace !== null && (
                <>
                  {" · "}
                  {act.stands ? (
                    <a href={props.hrefOf(act.workspace)}>{act.workspace}</a>
                  ) : (
                    act.workspace
                  )}
                </>
              )}
            </span>
            {details !== "" && <span className="sc-task-row-project">{details}</span>}
            <span className="sc-task-row-meta">
              {act.outcome !== "done" && (
                <Badge tone={act.outcome === "failed" ? "danger" : "warning"}>
                  {words.outcome[act.outcome]}
                </Badge>
              )}
              <span className="sc-note">
                {act.operator ??
                  (act.detail.some(({ name }) => name === BY_INVITATION)
                    ? words.byInvitation
                    : says(act, BY_ADMINISTRATOR)
                      ? words.byAdministrator
                      : words.onServer)}
              </span>
              <Time iso={act.at} precision="week" />
            </span>
          </li>
        );
      })}
    </ul>
  );
}
