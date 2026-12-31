import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  HOSTED_DRIVERS,
  type HostedDriver,
  namesPlace,
  type RestAgentHosting,
  worksInCloud,
} from "../agent-hosting.js";
import { type AgentMoveTo, cloudDriverOf, moveChange, type RestAgentMove } from "../agent-move.js";
import {
  type AgentSettings,
  cloudSessionAddress,
  type RestAgentSettingsInput,
} from "../agent-settings.js";
import {
  environmentAddress,
  environmentPasted,
  repositoryPasted,
  sessionPasted,
} from "../cloud-place.js";
import { useWords } from "../i18n/index.js";
import type { RestProductSignIns } from "../product-sign-in.js";
import { agentHref } from "../router.js";
import { hasLogin } from "../schemas.js";
import { CLOUD_SETUP } from "../setup-guide.js";
import { CloudPlace } from "./agent-cloud-place.js";
import { AgentHostingLine } from "./agent-hosting.js";
import { AgentMove, type AgentMoveProps, AgentMoveSaid } from "./agent-move.js";
import { Field } from "./field.js";
import { type Step, StepForm, StepList, StepParts, StepPress } from "./step-list.js";
import { Button, Callout, LinkButton, shownName, Time } from "./ui.js";

// Setting an agent account up to work in its product's cloud, on one page (ADR-0393): five steps
// in order, each said done by what the console holds of it, so that a person leaves at any of
// them, on this page or by closing it, and goes on where they were. A person does what nobody
// else can: links the product, makes an empty repository and a place at the product's page, and
// says the first word. The agent there does the rest by one line (`setup-cloud.ts`), and it is
// what it then says of itself at the console that this page reads. An account at work on a
// machine is asked to move at the first of them, and goes by itself once it is ready and has its
// place (ADR-0392, `agent-move.tsx`).

/** The steps, in the order they are taken: its product, that one's sign-in, its desk, the place it works at, a word and its answer. */
export const CLOUD_STEPS = ["where", "sign_in", "desk", "place", "first"] as const;
export type CloudStep = (typeof CLOUD_STEPS)[number];

/**
 * How the account stands as the page is opened: it is to work in the cloud (`here`), no runner
 * was ever heard of it (`fresh`), or it works on a machine, and goes on there until it has a
 * place in the cloud (`moves`).
 */
export type CloudStanding = "here" | "fresh" | "moves";

export interface CloudSetup {
  readonly standing: CloudStanding;
  /** The product the steps are of. */
  readonly driver: HostedDriver;
  readonly done: ReadonlySet<CloudStep>;
  /** The first step that asks something of a person; nothing once none does. */
  readonly next: CloudStep | undefined;
}

/**
 * How far an account is: read off what the console holds and nothing else, but for the product
 * `picked` on the page and that its repository was `made`. The desk is done once the agent said
 * where it is, and not by its answering: one that found no repository there answers too. Until
 * then it is the agent's to do, and holds nobody up who made the repository, or who moves one and
 * named the repository it has.
 */
export function cloudSetupOf(of: {
  readonly settings: AgentSettings;
  /** Whether a runner of it was ever heard from. */
  readonly heard: boolean;
  readonly signIns: Pick<RestProductSignIns, "items" | "linking">;
  /** Whether it has finished a turn with this product in its cloud. */
  readonly answered: boolean;
  /** The last move asked for of it (ADR-0392). */
  readonly move: Pick<RestAgentMove, "to" | "driver" | "stands"> | null;
  readonly picked?: HostedDriver | undefined;
  readonly made?: boolean | undefined;
}): CloudSetup {
  const { settings, heard, signIns } = of;
  const kept = settings.driver;
  const here = settings.runs === "hosted" && worksInCloud(kept);
  const standing = here ? "here" : heard && settings.runs !== "hosted" ? "moves" : "fresh";
  const move = of.move?.to === "cloud" && of.move.stands !== "moved" ? of.move : undefined;
  // What is linked or being linked says which product was chosen before the page was left.
  const linked = [...signIns.items, ...(signIns.linking === null ? [] : [signIns.linking])]
    .map((item) => item.driver)
    .find(worksInCloud);
  const driver: HostedDriver = here
    ? kept
    : ((worksInCloud(move?.driver) ? move?.driver : undefined) ??
      of.picked ??
      (worksInCloud(kept) ? kept : undefined) ??
      linked ??
      (heard || kept !== undefined ? cloudDriverOf(kept) : undefined) ??
      HOSTED_DRIVERS[0]);
  const { cloud } = settings;
  const placed = namesPlace(driver, cloud);
  const stands: Readonly<Record<CloudStep, boolean>> = {
    where: here || (standing === "moves" && move !== undefined),
    sign_in: signIns.items.some((item) => item.driver === driver && item.standing === "good"),
    desk: cloud?.repository !== undefined,
    // One on a machine names it before it goes there, or had it before it left the cloud.
    place: placed && standing !== "fresh",
    first: here && of.answered,
  };
  return {
    standing,
    driver,
    done: new Set(CLOUD_STEPS.filter((step) => stands[step])),
    next: CLOUD_STEPS.find(
      (step) => !stands[step] && !(step === "desk" && (of.made === true || stands.place)),
    ),
  };
}

/** The form for a new repository, private and called as the desk is, at the git host. */
const newRepositoryAt = (name: string): string =>
  `https://github.com/new?name=${encodeURIComponent(name)}&visibility=private`;

/**
 * The repositories people made for accounts, by the handle, until the agent said where its desk
 * is: whoever leaves the steps for another page of the console and comes back is asked for
 * nothing twice. The console is told of one by the agent alone and the browser keeps none, so a
 * page that is loaded anew asks for it again.
 */
const broughtRepositories = new Map<string, string>();

/** A way out of the console, in a window of its own, so that the page stays where it is. */
function Away(props: { readonly href: string; readonly children: ReactNode }) {
  return (
    <a href={props.href} target="_blank" rel="noopener noreferrer">
      {props.children}
    </a>
  );
}

/** What a person brings back from a page of a provider's: one field, read before it is sent. */
function Brought(props: {
  readonly label: string;
  /** What is kept of it already. */
  readonly kept: string;
  readonly read: (text: string) => string | undefined;
  readonly problem: string;
  readonly hint?: string | undefined;
  readonly save: string;
  /** Whether what is kept already may be sent as it is: an account that moves takes a place it had. */
  readonly again?: boolean | undefined;
  readonly busy: boolean;
  readonly onKeep: (value: string) => Promise<boolean>;
}) {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [typing, setTyping] = useState(false);
  const text = typed ?? props.kept;
  const value = props.read(text);
  const send = (event: FormEvent) => {
    event.preventDefault();
    if (value !== undefined && !props.busy) {
      // What was typed stays until the console took it, and what it keeps stands in its place then.
      void props.onKeep(value).then((taken) => taken && setTyped(undefined));
    }
  };
  return (
    <form className="sc-agent-invitation" onSubmit={send}>
      <Field
        label={props.label}
        problem={text.trim() === "" || value !== undefined || typing ? undefined : props.problem}
        hint={props.hint}
      >
        {(field) => (
          <input
            {...field}
            className="sc-input"
            value={text}
            maxLength={400}
            autoComplete="off"
            spellCheck={false}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            onChange={(event) => setTyped(event.target.value)}
          />
        )}
      </Field>
      <div className="sc-agent-invitation-actions">
        <Button
          type="submit"
          disabled={
            props.busy || value === undefined || (value === props.kept && props.again !== true)
          }
        >
          {props.save}
        </Button>
      </div>
    </form>
  );
}

export interface AgentCloudProps {
  readonly handle: string;
  /** The login the account signs in with, `@` and its handle where it has none. */
  readonly login: string;
  readonly settings: AgentSettings;
  /** Whether a runner of the account was ever heard from. */
  readonly heard: boolean;
  readonly hosting: RestAgentHosting;
  readonly signIns: RestProductSignIns;
  /** Whether the account has finished a turn with its product in the cloud. */
  readonly answered: boolean;
  /** The console's host, which the place it works at has to reach. */
  readonly host: string;
  /** Whether a sign-in made for an environment of the account's is good, or it is not known yet. */
  readonly environments: boolean;
  readonly busy?: boolean | undefined;
  /** The sign-in of a product, with the way to link it. */
  readonly signIn: (driver: HostedDriver) => ReactNode;
  /** The variables of its environment, made by one press and shown this once. */
  readonly variables: ReactNode;
  /** Its conversation, with the box a word is written in. */
  readonly talk: ReactNode;
  /** The way to give it a login, for whoever may; left out for anybody else. */
  readonly giveLogin?: ReactNode;
  /** The last move asked for of it; `null` where none is. */
  readonly move: RestAgentMove | null;
  /** Why it does nothing it is asked for now, where that is so. */
  readonly idle: AgentMoveProps["idle"];
  /** Asks it to get ready and to move, or calls that off. */
  readonly onMove: (to: AgentMoveTo, driver: string | undefined) => Promise<boolean>;
  readonly onCallOff: () => Promise<boolean>;
  /** Changes its settings, the keys said and no other; answers whether they were taken. */
  readonly onChange: (settings: RestAgentSettingsInput["settings"]) => Promise<boolean>;
  /** Tells the account something, in the words of whoever pressed; answers whether it was told. */
  readonly onAsk: (text: string) => Promise<boolean>;
}

export function AgentCloud(props: AgentCloudProps) {
  const all = useWords();
  const words = all.agents.page.cloud;
  const products: Readonly<Record<string, string>> = all.agents.page.settings.runs.drivers;
  const { handle, settings, hosting, onChange } = props;
  const busy = props.busy === true;
  const [picked, setPicked] = useState<HostedDriver | undefined>(undefined);
  const [left, setLeft] = useState(false);
  /** The repository that was made for it, by the address a person brought. */
  const [made, setMade] = useState(() => broughtRepositories.get(handle));
  const [asked, setAsked] = useState(false);
  const setup = cloudSetupOf({ ...props, picked, made: made !== undefined });
  const { standing, driver, done, next } = setup;
  const { cloud } = settings;
  const moves = standing === "moves";
  const chosen = picked ?? driver;
  // A step that is done folds under the press that did it: who pressed it goes on at the next.
  const list = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `next` is the trigger, moved on by what the console holds
  useEffect(() => {
    if (pressed.current) {
      pressed.current = false;
      list.current?.querySelector<HTMLElement>('[aria-current="step"] summary')?.focus();
    }
  }, [next]);
  const change = async (said: RestAgentSettingsInput["settings"]): Promise<boolean> => {
    pressed.current = true;
    const taken = await onChange(said);
    if (!taken) {
      pressed.current = false;
    }
    return taken;
  };
  const go = (to: "cloud" | "machine", said: Parameters<typeof moveChange>[2]) => {
    const settled = moveChange(settings, to, said);
    return settled === undefined ? Promise.resolve(false) : change(settled);
  };
  const { move } = props;
  const going = moves && done.has("where");
  /** The move itself, the one way or the other. */
  const moving = (to: AgentMoveTo, held?: ReactNode) => (
    <AgentMove
      to={to}
      move={move}
      idle={props.idle}
      environments={props.environments}
      busy={busy}
      held={held}
      onAsk={() => {
        pressed.current = true;
        void props.onMove(to, to === "cloud" ? driver : undefined).then((taken) => {
          pressed.current &&= taken;
        });
      }}
      onNow={() => void go(to, to === "cloud" ? { driver } : {}).then((taken) => setLeft(taken))}
      onCallOff={() => void props.onCallOff()}
    />
  );
  // The agent's own word stands in the place of what a person brought.
  const named = cloud?.repository;
  const repository = named ?? made;
  useEffect(() => {
    if (named !== undefined) {
      broughtRepositories.delete(handle);
    }
  }, [named, handle]);
  // What the repository and the environment are made with: one name for what is one desk.
  const called = `desk-${handle}`;
  const word = words.first.word(CLOUD_SETUP, words.first.does(repository));
  const ask = async (): Promise<void> => setAsked(await props.onAsk(word));

  const where = (
    <div className="sc-agent-invitation">
      <Field label={words.where.product} problem={undefined}>
        {(field) => (
          <select
            {...field}
            className="sc-input"
            value={chosen}
            disabled={busy || going}
            onChange={(event) => setPicked(event.target.value as HostedDriver)}
          >
            {HOSTED_DRIVERS.map((name) => (
              <option key={name} value={name}>
                {products[name]}
              </option>
            ))}
          </select>
        )}
      </Field>
      {moves ? (
        moving("cloud", hosting.up ? undefined : <p className="sc-note">{words.down}</p>)
      ) : (
        <div className="sc-agent-invitation-actions">
          <Button
            variant={standing === "fresh" ? "primary" : "secondary"}
            disabled={busy || (standing === "here" && chosen === driver)}
            onClick={() => void go("cloud", { driver: chosen })}
          >
            {standing === "fresh" ? words.where.choose : words.where.change}
          </Button>
        </div>
      )}
    </div>
  );

  const bring = (
    <Brought
      label={words.desk.address}
      hint={moves ? undefined : words.desk.hint}
      kept={repository ?? ""}
      read={repositoryPasted}
      problem={words.desk.problem}
      save={moves ? words.place.save : words.desk.made}
      again
      busy={busy}
      onKeep={(value) => {
        // Brought anew it moves nobody on: the next step is the next one still.
        pressed.current = made === undefined;
        broughtRepositories.set(handle, value);
        setMade(value);
        return Promise.resolve(true);
      }}
    />
  );
  // One that moves keeps the desk it has, and nobody makes it another.
  const desk = moves ? (
    bring
  ) : (
    <StepParts
      parts={[
        {
          key: "make",
          title: words.desk.make,
          at: "GitHub",
          body: (
            <>
              <div>
                <LinkButton href={newRepositoryAt(called)} away>
                  {words.desk.form}
                </LinkButton>
              </div>
              <StepForm
                fields={[
                  {
                    name: words.desk.readme,
                    set: words.desk.on,
                    more: <p className="sc-note">{words.desk.rest}</p>,
                  },
                ]}
              />
              <StepPress path={words.desk.create} />
            </>
          ),
        },
        { key: "bring", title: words.desk.bring, at: words.place.here, body: bring },
      ]}
    />
  );

  const key = driver === "codex-cloud" ? "environment" : "session";
  const brought = (
    <>
      <Brought
        // What was pasted of one product is nothing of another's.
        key={driver}
        label={words.place.fields[driver] ?? ""}
        kept={cloud?.[key] ?? ""}
        read={key === "environment" ? environmentPasted : sessionPasted}
        problem={words.place.problems[driver] ?? ""}
        save={key === "environment" && !moves ? words.place.begin : words.place.save}
        again={standing === "fresh"}
        busy={busy}
        onKeep={async (value) => {
          // One at work on a machine goes by itself once it is ready: here its place is named.
          if (moves) {
            return await change({ cloud: { ...cloud, [key]: value } });
          }
          const taken = await go("cloud", { driver, cloud: { [key]: value } });
          // A session was begun with the first word at the product's page. In an environment
          // nobody has said it yet, and the agent begins with it.
          if (taken && key === "environment" && !done.has("desk")) {
            await ask();
          }
          return taken;
        }}
      />
      {!props.environments && !done.has("place") && moves && (
        <Callout tone="warning">{words.place.unsigned}</Callout>
      )}
    </>
  );
  const place =
    // Its environment is made with the repository it has, and nobody here knows its name.
    moves && repository === undefined ? (
      <p className="sc-note">{words.place.deskFirst}</p>
    ) : (
      <CloudPlace
        driver={driver}
        called={called}
        repository={repository}
        word={word}
        host={props.host}
        moves={moves}
        variables={props.variables}
        brought={brought}
      />
    );

  const at =
    key === "environment"
      ? environmentAddress(cloud?.environment)
      : cloudSessionAddress(cloud?.session);
  // One on a machine answers from there until it moved, however far its place is.
  const before = !moves && (["where", "sign_in", "place"] as const).every((step) => done.has(step));
  const signedIn = props.signIns.items.find((item) => item.driver === driver);
  // What keeps it from its work and is none of the steps: those say it themselves, sooner than
  // the console looks again.
  const heldUp = before && ![null, "sign_in", "place"].includes(hosting.waits);
  const said: Readonly<Record<CloudStep, Omit<Step, "key" | "done">>> = {
    where: {
      title: words.where.title,
      body:
        standing === "here" ? (
          <>
            {words.where.done(products[driver] ?? driver)}{" "}
            {heldUp && <AgentHostingLine hosting={hosting} driver={driver} />}
          </>
        ) : moves ? (
          words.where.moves
        ) : (
          words.where.body
        ),
      more: where,
    },
    sign_in: {
      title: words.signIn.title,
      body:
        done.has("sign_in") && signedIn !== undefined ? (
          <>
            {all.agents.page.settings.signIn.linked(
              shownName(signedIn.linkedBy, all.people.removed),
            )}{" "}
            <Time iso={signedIn.linkedAt} precision="day" /> · {words.signIn.while}
          </>
        ) : (
          words.signIn.body
        ),
      more: props.signIn(driver),
    },
    desk: {
      title: words.desk.title,
      body:
        cloud?.repository !== undefined ? (
          <>
            {words.desk.done}{" "}
            <Away href={`https://github.com/${cloud.repository}`}>{cloud.repository}</Away>
          </>
        ) : done.has("first") ? (
          words.desk.lacking
        ) : moves ? (
          words.desk.along
        ) : next !== "desk" && done.has("sign_in") ? (
          words.desk.waits
        ) : (
          words.desk.body
        ),
      more: done.has("desk") ? undefined : desk,
    },
    place: {
      title: words.place.titles[driver] ?? "",
      body: done.has("place") ? (
        <>
          {words.place.done[driver]}{" "}
          {at !== undefined && <Away href={at}>{words.place.openThere}</Away>}
          {/* The step is folded by now, and what is said in it is read by nobody. */}
          {!props.environments && <strong> {words.place.unsigned}</strong>}
        </>
      ) : (
        words.place.bodies[driver]
      ),
      more: place,
    },
    first: {
      title: words.first.title,
      body: done.has("first")
        ? words.first.done
        : before
          ? words.first.body
          : moves
            ? words.first.moves
            : words.first.before,
      // Nothing is written to one that would not begin; what was said stands on its page.
      more: before ? (
        <>
          {named === undefined && (
            <div className="sc-agent-invitation-actions">
              <Button size="sm" disabled={busy} onClick={() => void ask()}>
                {words.first.ask}
              </Button>
              {asked && <span role="status">{words.first.asked}</span>}
            </div>
          )}
          {props.talk}
        </>
      ) : undefined,
    },
  };
  const steps: readonly Step[] = CLOUD_STEPS.map((step) => {
    const { more, ...rest } = said[step];
    return {
      key: step,
      done: done.has(step),
      ...rest,
      // Folded and still there: what was typed, and a sign-in that is shown once, outlive the step.
      more:
        moves && step === "where"
          ? more
          : more !== undefined &&
            more !== null && (
              <details open={step === next || (step === "first" && next === undefined)}>
                <summary className="sc-agent-hand-over-fold sc-note">{words.toDo}</summary>
                {more}
              </details>
            ),
    };
  });
  return (
    <div className="sc-agent-start">
      <p>{words.intro}</p>
      {!hosting.up && <Callout tone="danger">{words.down}</Callout>}
      {!props.signIns.changes && <Callout tone="warning">{words.viaToken}</Callout>}
      {left && standing !== "here" && (
        <Callout>
          {words.back.moved} <a href={agentHref(handle, "settings")}>{words.besides.goOn}</a>
        </Callout>
      )}
      {next === undefined && done.has("desk") && (
        <Callout
          title={words.ready}
          action={<LinkButton href={agentHref(handle)}>{words.toItsPage}</LinkButton>}
        />
      )}
      <div ref={list}>
        <StepList
          label={words.title}
          steps={steps}
          next={next === undefined ? -1 : CLOUD_STEPS.indexOf(next)}
          done={all.agents.page.start.done}
        />
      </div>
      <div>
        <h3 className="sc-subtitle">{words.besides.title}</h3>
        <p className="sc-field-hint">
          {words.besides.body} <a href={agentHref(handle, "settings")}>{words.besides.goOn}</a>
        </p>
      </div>
      {move?.stands === "moved" && (move.to === "cloud") === (standing === "here") && (
        <AgentMoveSaid move={move} />
      )}
      {standing === "here" && (
        // Open for as long as it is asked to go: whoever comes back reads how far it is.
        <details open={move?.to === "machine" && move.stands !== "moved"}>
          <summary className="sc-agent-hand-over-fold sc-note">{words.back.title}</summary>
          {moving(
            "machine",
            hasLogin(props.login)
              ? undefined
              : (props.giveLogin ?? <p>{words.back.administrator}</p>),
          )}
        </details>
      )}
    </div>
  );
}
