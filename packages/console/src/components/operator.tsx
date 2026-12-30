import { type FormEvent, type ReactNode, type Ref, useState } from "react";
import { WORKSPACE_BOUNDS, type WorkspaceBound } from "../api.js";
import {
  MAKING_STEPS,
  type OperatorAct,
  type OperatorFigures,
  type OperatorLimits,
  type OperatorNewWorkspace,
  type OperatorStanding,
  type OperatorWorkspace,
  type OperatorWorkspaces,
  TROUBLE_DAYS,
} from "../front-door.js";
import { useFrontWords } from "../i18n/front.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { MAX_LOGIN_LENGTH } from "../limits.js";
import { FigureTable } from "./charts.js";
import { Field } from "./field.js";
import { Badge, Button, Callout, cx, EmptyState, formatBytes, formatInstant, Time } from "./ui.js";
import { WorkspaceUsageView } from "./workspace.js";

// What an operator of a deployment sees of its workspaces (ADR-0367): what each is, how it
// stands, what it holds against what it may, and what goes wrong in it, by numbers. There is no
// word here anybody wrote in a workspace, because none is answered. Takes its data as props and
// nothing from the network.

type LimitSets = OperatorWorkspaces["sets"];

const GB = 1024 ** 3;
/** The share of a bound from which it is said to be near, as the workspace's own settings say it. */
const NEAR = 0.8;

const own = <T,>(words: Readonly<Record<string, T>>, name: string): T | undefined =>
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
const BOUND_OF: Readonly<Record<WorkspaceBound, string>> = {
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
    <Badge tone={state === "suspended" ? "warning" : "accent"} live={state !== "suspended"}>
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
            {workspace.lastActiveAt === null ? (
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
  const words = useFrontWords().one.making;
  const { making } = props;
  const at = Math.max(
    0,
    // Whatever step the server names: a later one of its own is not among these.
    (MAKING_STEPS as readonly (string | null)[]).indexOf(making.step),
  );
  return (
    <Pane
      title={words.title}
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

/** A bound as the form writes it: files in GB, the rest as they are counted. */
const writtenOf = (bound: WorkspaceBound, value: number | undefined): string =>
  value === undefined
    ? ""
    : bound === "storedBytes"
      ? String(Math.round((value / GB) * 1000) / 1000)
      : String(value);

/** A bound as it was typed, or nothing where it is no number a bound may be. */
function boundOf(bound: WorkspaceBound, typed: string): number | undefined {
  const value = typed.trim() === "" ? Number.NaN : Number(typed);
  if (!Number.isFinite(value) || value < 0) {
    return undefined;
  }
  return bound === "storedBytes"
    ? Math.round(value * GB)
    : Number.isInteger(value)
      ? value
      : undefined;
}

/** The last day bounds hold until, of the moment they end: a day's end is the next one's beginning. */
const lastDayOf = (until: string | null | undefined): string =>
  until === null || until === undefined
    ? ""
    : new Date(Date.parse(until) - 1).toISOString().slice(0, 10);

/** Where a workspace is put in a set of limits, and given limits of its own. */
export function LimitsForm(props: {
  readonly workspace: OperatorWorkspace;
  readonly sets: LimitSets;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly saved: boolean;
  readonly onSubmit: (limits: OperatorLimits) => void;
}) {
  const words = useFrontWords().one.limits;
  const { tag } = useLanguage();
  const { limits } = props.workspace;
  const [set, setSet] = useState(limits.set);
  const [typed, setTyped] = useState<Readonly<Record<WorkspaceBound, string>>>(
    () =>
      Object.fromEntries(
        WORKSPACE_BOUNDS.map((bound) => [
          bound,
          writtenOf(bound, limits.own?.bounds[BOUND_OF[bound]]),
        ]),
      ) as Record<WorkspaceBound, string>,
  );
  const opened = lastDayOf(limits.own?.until);
  const [until, setUntil] = useState(opened);
  const given = WORKSPACE_BOUNDS.filter((bound) => typed[bound].trim() !== "");
  const wrong = given.filter((bound) => boundOf(bound, typed[bound]) === undefined);
  const untilProblem = until !== "" && given.length === 0 ? words.untilNeedsBound : undefined;
  const ofSet = props.sets.find((candidate) => candidate.name === set)?.bounds ?? {};
  const shown = (bound: WorkspaceBound, value: number): string =>
    bound === "storedBytes" ? formatBytes(value) : new Intl.NumberFormat(tag).format(value);
  // Bounds this form has no field for, of the workspace's own, are kept as they are.
  const others = Object.fromEntries(
    Object.entries(limits.own?.bounds ?? {}).filter(
      ([name]) => !Object.values(BOUND_OF).includes(name),
    ),
  );
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (wrong.length > 0 || untilProblem !== undefined) {
      return;
    }
    props.onSubmit({
      set,
      bounds: {
        ...others,
        ...Object.fromEntries(
          given.map((bound) => [BOUND_OF[bound], boundOf(bound, typed[bound]) ?? 0]),
        ),
      },
      // An end nobody touched stays the moment it was, whatever moment of a day that is.
      until: until === "" ? null : until === opened ? (limits.own?.until ?? until) : until,
    });
  };
  return (
    <Pane title={words.title}>
      {limits.own?.ended === true && <Callout tone="warning">{words.ended}</Callout>}
      <form className="sc-form" aria-label={words.title} onSubmit={submit}>
        <Field label={words.set} problem={undefined} hint={words.setHint}>
          {(field) => (
            <select
              {...field}
              className="sc-input"
              value={set}
              onChange={(event) => setSet(event.target.value)}
            >
              {!limits.known && <option value={limits.set}>{words.unknownSet(limits.set)}</option>}
              {props.sets.map(({ name }) => (
                <option key={name} value={name}>
                  {name === "default" ? words.setDefault : name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <section className="sc-form-part" aria-label={words.own}>
          <h3 className="sc-subtitle">{words.own}</h3>
          <p className="sc-settings-hint">{words.ownHint}</p>
          <div className="sc-operator-bounds">
            {WORKSPACE_BOUNDS.map((bound) => {
              const value = ofSet[BOUND_OF[bound]];
              return (
                <Field
                  key={bound}
                  label={own(words.bounds, bound) ?? bound}
                  problem={wrong.includes(bound) ? words.numberWrong : undefined}
                  hint={value === undefined ? words.noneOfSet : words.ofSet(shown(bound, value))}
                >
                  {(field) => (
                    <input
                      {...field}
                      className="sc-input"
                      inputMode="decimal"
                      autoComplete="off"
                      value={typed[bound]}
                      onChange={(event) =>
                        setTyped((last) => ({ ...last, [bound]: event.target.value }))
                      }
                    />
                  )}
                </Field>
              );
            })}
            <Field label={words.until} problem={untilProblem} hint={words.untilHint}>
              {(field) => (
                <input
                  {...field}
                  className="sc-input"
                  type="date"
                  value={until}
                  onChange={(event) => setUntil(event.target.value)}
                />
              )}
            </Field>
          </div>
        </section>
        <FormEnd busy={props.busy} error={props.error} submit={words.save}>
          {props.saved && (
            <span className="sc-note" role="status">
              {words.saved}
            </span>
          )}
        </FormEnd>
      </form>
    </Pane>
  );
}

/** What a form of these ends with: what went wrong, and its button. */
export function FormEnd(props: {
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly submit: string;
  /** Whether what it does cannot be undone. */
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

/** Whether a workspace is served, and the button that suspends it or opens it again. */
export function StandingPane(props: {
  readonly suspended: boolean;
  /** Its heading, for the focus to go to where it takes the place of what was pressed. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (state: OperatorStanding["state"]) => void;
}) {
  const { suspend, resume } = useFrontWords().one.standing;
  const words = props.suspended ? resume : suspend;
  return (
    <Pane title={words.title} lead={words.body} heading={props.heading}>
      <form
        className="sc-form"
        aria-label={words.title}
        onSubmit={(event) => {
          event.preventDefault();
          props.onSubmit(props.suspended ? "active" : "suspended");
        }}
      >
        <FormEnd busy={props.busy} error={props.error} submit={words.submit} />
      </form>
    </Pane>
  );
}

/** The taking away of a workspace for good, asked for with its short name typed again. */
export function RemovalForm(props: {
  readonly slug: string;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onSubmit: (confirm: string) => void;
}) {
  const { removal: words, facts } = useFrontWords().one;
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
            props.onSubmit(typed.trim());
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

/** A workspace that is being taken away: that it goes on by itself, or what stopped it and the button that goes on. */
export function RemovalUnderWay(props: {
  readonly removing: NonNullable<OperatorWorkspace["removing"]>;
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly onGoOn: () => void;
  /** Its heading, for the focus to go to where it takes the place of what was pressed. */
  readonly heading?: Ref<HTMLHeadingElement> | undefined;
}) {
  const words = useFrontWords().one.removal;
  const { stopped, why } = props.removing;
  return (
    <Pane title={words.going} lead={stopped ? undefined : words.goingBody} heading={props.heading}>
      {stopped && (
        <Callout
          tone="danger"
          title={words.stopped}
          action={
            <Button variant="danger" disabled={props.busy} onClick={props.onGoOn}>
              {words.goOn}
            </Button>
          }
        >
          {why !== null && <p>{why}</p>}
          <p>{words.stoppedBody}</p>
        </Callout>
      )}
      {props.error !== undefined && <Callout tone="danger">{props.error}</Callout>}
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
      <FormEnd busy={props.busy} error={props.error} submit={words.submit} />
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

/** What was done to the workspaces, the newest first: who, what, and what it was before and after. */
export function OperatorRecordRows(props: {
  readonly acts: readonly OperatorAct[];
  /** Where a workspace's page is; left out where the record is one workspace's. */
  readonly hrefOf?: ((slug: string) => string) | undefined;
}) {
  const words = useFrontWords().record;
  const detailsOf = useDetails();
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
