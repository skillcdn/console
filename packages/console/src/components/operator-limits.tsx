import { type FormEvent, useState } from "react";
import { WORKSPACE_BOUNDS, type WorkspaceBound } from "../api.js";
import type { OperatorLimits, OperatorWorkspace, OperatorWorkspaces } from "../front-door.js";
import { useFrontWords } from "../i18n/front.js";
import { Field } from "./field.js";
import { BOUND_OF, FormEnd, own, Pane, useBoundWords } from "./operator.js";
import { Button, Callout } from "./ui.js";

// Where an operator says what a workspace is held to (ADR-0367). The form is of the limits as
// they were read: it follows what is read until somebody types in it, says so where they were
// changed under what was typed, and sends back as it was read whatever nobody touched.

type Limits = OperatorWorkspace["limits"];

const GB = 1024 ** 3;

/** What stands in the form's fields. */
export interface TypedLimits {
  readonly set: string;
  readonly bounds: Readonly<Record<WorkspaceBound, string>>;
  /** The last day its own bounds hold, or empty for without an end. */
  readonly until: string;
}

/** Files are written in GB with three decimals, and fewer than a thousandth of one with what tells how many they are. */
const inGb = (bytes: number): string =>
  new Intl.NumberFormat("en-US", {
    useGrouping: false,
    ...(bytes / GB < 0.001 ? { maximumSignificantDigits: 4 } : { maximumFractionDigits: 3 }),
  }).format(bytes / GB);

/** A bound as the form writes it: files in GB, the rest as they are counted. */
const writtenOf = (bound: WorkspaceBound, value: number | undefined): string =>
  value === undefined ? "" : bound === "storedBytes" ? inGb(value) : String(value);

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

/** The bounds of its own that hold: one that is over is none, and stands in no field. */
const holding = ({ own: said }: Limits): NonNullable<Limits["own"]> | undefined =>
  said === null || said.ended ? undefined : said;

/** The fields as the limits that were read fill them. */
export function limitsTyped(limits: Limits): TypedLimits {
  const said = holding(limits);
  return {
    set: limits.set,
    bounds: Object.fromEntries(
      WORKSPACE_BOUNDS.map((bound) => [bound, writtenOf(bound, said?.bounds[BOUND_OF[bound]])]),
    ) as Record<WorkspaceBound, string>,
    until: lastDayOf(said?.until),
  };
}

/** Bounds of its own the form has no field for: a workspace may have any an operator types at the server. */
const withoutField = (bounds: Readonly<Record<string, number>>): [string, number][] =>
  Object.entries(bounds).filter(([name]) => !Object.values(BOUND_OF).includes(name));

/**
 * What the form asks, of the limits it was drawn from and what stands in it now, or what is wrong
 * in it. A field nobody changed is sent as it was read and never as it is written, which says
 * bytes in fewer digits than they have; bounds without a field are sent as they are, and an end
 * is theirs as well.
 */
export function limitsAsked(
  from: Limits,
  typed: TypedLimits,
):
  | { readonly asked: Omit<OperatorLimits, "workspace"> }
  | { readonly wrong: readonly WorkspaceBound[]; readonly endsNothing: boolean } {
  const said = holding(from);
  const read = limitsTyped(from);
  const given = WORKSPACE_BOUNDS.filter((bound) => typed.bounds[bound].trim() !== "");
  const values = given.map((bound) => ({
    bound,
    value:
      typed.bounds[bound] === read.bounds[bound]
        ? said?.bounds[BOUND_OF[bound]]
        : boundOf(bound, typed.bounds[bound]),
  }));
  const wrong = values.flatMap(({ bound, value }) => (value === undefined ? [bound] : []));
  const others = withoutField(said?.bounds ?? {});
  const endsNothing =
    typed.until !== "" &&
    given.length === 0 &&
    others.length === 0 &&
    (said?.unread ?? []).length === 0;
  if (wrong.length > 0 || endsNothing) {
    return { wrong, endsNothing };
  }
  return {
    asked: {
      from: from.mark,
      set: typed.set,
      bounds: Object.fromEntries([
        ...others,
        ...values.map(({ bound, value }) => [BOUND_OF[bound], value ?? 0] as const),
      ]),
      // An end nobody touched stays the moment it was, whatever moment of a day that is.
      until:
        typed.until === ""
          ? null
          : typed.until === read.until
            ? (said?.until ?? null)
            : typed.until,
    },
  };
}

const isAsRead = (typed: TypedLimits, from: Limits): boolean => {
  const read = limitsTyped(from);
  return (
    typed.set === read.set &&
    typed.until === read.until &&
    WORKSPACE_BOUNDS.every((bound) => typed.bounds[bound] === read.bounds[bound])
  );
};

/** What somebody typed over the limits as they were read, or what a save answered until the page has read it too. */
interface Mine {
  readonly from: Limits;
  readonly typed: TypedLimits;
  /** What the page showed as the save was answered: the form follows it again once that is another. */
  readonly savedOver?: Limits;
}

/** Where a workspace is put in a set of limits, and given limits of its own. */
export function LimitsForm(props: {
  readonly workspace: OperatorWorkspace;
  readonly sets: OperatorWorkspaces["sets"];
  readonly busy: boolean;
  readonly error?: string | undefined;
  readonly saved: boolean;
  /** Asks for the limits; `took` is told what they are then. */
  readonly onSubmit: (
    limits: Omit<OperatorLimits, "workspace">,
    took: (limits: Limits) => void,
  ) => void;
}) {
  const words = useFrontWords().one.limits;
  const { called, shown } = useBoundWords();
  const boundSaid = (bound: string, most: number): string =>
    `${called(bound)} ${shown(bound, most)}`;
  const now = props.workspace.limits;
  const [mine, setMine] = useState<Mine>();
  /** Whether the limits are shown as they are now since the last save was refused. */
  const [seen, setSeen] = useState(false);
  const isMine =
    mine !== undefined &&
    (mine.savedOver === undefined ? !isAsRead(mine.typed, mine.from) : mine.savedOver === now);
  const { from, typed } = isMine ? mine : { from: now, typed: limitsTyped(now) };
  const unsaved = isMine && mine.savedOver === undefined;
  const changed = unsaved && from.mark !== now.mark;
  const write = (part: Partial<TypedLimits>): void =>
    setMine({ from, typed: { ...typed, ...part } });

  const said = holding(from);
  const asks = limitsAsked(from, typed);
  const wrong = "asked" in asks ? [] : asks.wrong;
  const ofSet = props.sets.find((candidate) => candidate.name === typed.set)?.bounds ?? {};
  const listed = (bounds: readonly (readonly [string, number])[]): string =>
    bounds.map(([bound, most]) => boundSaid(bound, most)).join(", ");
  const over = now.own?.ended === true ? Object.entries(now.own.bounds) : [];
  const others = withoutField(said?.bounds ?? {});
  const unread = said?.unread ?? [];

  const submit = (event: FormEvent): void => {
    event.preventDefault();
    if (!("asked" in asks) || changed) {
      return;
    }
    setSeen(false);
    props.onSubmit(asks.asked, (answered) =>
      setMine((last) =>
        last === mine
          ? { from: answered, typed: limitsTyped(answered), savedOver: now }
          : // What was typed while it was being saved is typed over what was saved.
            { from: answered, typed: last?.typed ?? limitsTyped(answered) },
      ),
    );
  };
  return (
    <Pane title={words.title}>
      {now.own?.ended === true && (
        <Callout tone="warning">
          {over.length === 0 ? words.ended : `${words.ended} ${words.endedWere(listed(over))}`}
        </Callout>
      )}
      <form className="sc-form" aria-label={words.title} onSubmit={submit}>
        <Field label={words.set} problem={undefined} hint={words.setHint}>
          {(field) => (
            <select
              {...field}
              className="sc-input"
              value={typed.set}
              onChange={(event) => write({ set: event.target.value })}
            >
              {!from.known && <option value={from.set}>{words.unknownSet(from.set)}</option>}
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
                  hint={
                    value === undefined
                      ? words.noneOfSet
                      : words.ofSet(shown(BOUND_OF[bound], value))
                  }
                >
                  {(field) => (
                    <input
                      {...field}
                      className="sc-input"
                      inputMode="decimal"
                      autoComplete="off"
                      value={typed.bounds[bound]}
                      onChange={(event) =>
                        write({ bounds: { ...typed.bounds, [bound]: event.target.value } })
                      }
                    />
                  )}
                </Field>
              );
            })}
            <Field
              label={words.until}
              problem={!("asked" in asks) && asks.endsNothing ? words.untilNeedsBound : undefined}
              hint={words.untilHint}
            >
              {(field) => (
                <input
                  {...field}
                  className="sc-input"
                  type="date"
                  value={typed.until}
                  onChange={(event) => write({ until: event.target.value })}
                />
              )}
            </Field>
          </div>
          {others.length > 0 && <p className="sc-settings-hint">{words.others(listed(others))}</p>}
          {unread.length > 0 && (
            <p className="sc-settings-hint">{words.unread(unread.join(", "))}</p>
          )}
        </section>
        {changed && (
          <Callout
            tone="warning"
            action={
              <Button
                onClick={() => {
                  setMine(undefined);
                  setSeen(true);
                }}
              >
                {words.showNow}
              </Button>
            }
          >
            {words.changed}
          </Callout>
        )}
        <FormEnd
          busy={props.busy || changed}
          // Said by the callout above it, or of a form that is not shown any more.
          error={changed || seen ? undefined : props.error}
          submit={words.save}
        >
          {props.saved && !unsaved && (
            <span className="sc-note" role="status">
              {words.saved}
            </span>
          )}
        </FormEnd>
      </form>
    </Pane>
  );
}
