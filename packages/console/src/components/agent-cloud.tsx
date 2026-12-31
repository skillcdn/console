import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  HOSTED_DRIVERS,
  type HostedDriver,
  namesPlace,
  type RestAgentHosting,
  worksInCloud,
} from "../agent-hosting.js";
import { cloudDriverOf, moveChange } from "../agent-move.js";
import {
  type AgentSettings,
  cloudSessionAddress,
  type RestAgentSettingsInput,
} from "../agent-settings.js";
import {
  ENVIRONMENT_PAGES,
  environmentPasted,
  repositoryPasted,
  sessionPasted,
} from "../cloud-place.js";
import { useWords } from "../i18n/index.js";
import type { RestProductSignIns } from "../product-sign-in.js";
import { agentHref } from "../router.js";
import { CLOUD_SCRIPT, CLOUD_SETUP } from "../setup-guide.js";
import { CloudMove, CloudMoveBack } from "./agent-cloud-move.js";
import { AgentHostingLine } from "./agent-hosting.js";
import { Field } from "./field.js";
import { Line } from "./setup.js";
import { type Step, StepList } from "./step-list.js";
import { Button, Callout, LinkButton, shownName, Time } from "./ui.js";

// Setting an agent account up to work in its product's cloud, on one page (ADR-0393): five steps
// in order, each said done by what the console holds of it, so that a person leaves at any of
// them, on this page or by closing it, and goes on where they were. A person does what nobody
// else can: links the product, makes an empty repository and a place at the product's page, and
// says the first word. The agent there does the rest by one line (`setup-cloud.ts`), and it is
// what it then says of itself at the console that this page reads. An account at work on a
// machine moves by the same steps, and by one change of its settings at the fourth (ADR-0392).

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
 * `picked` on the page, that whoever moves one `wentOn` past what stays on its machine, and
 * that its repository was `made`. The desk is done once the agent said so: until then it is the
 * agent's to do, and holds nobody up who made the repository.
 */
export function cloudSetupOf(of: {
  readonly settings: AgentSettings;
  /** Whether a runner of it was ever heard from. */
  readonly heard: boolean;
  readonly signIns: Pick<RestProductSignIns, "items" | "linking">;
  /** Whether it has finished a turn with this product in its cloud. */
  readonly answered: boolean;
  readonly picked?: HostedDriver | undefined;
  readonly wentOn?: boolean | undefined;
  readonly made?: boolean | undefined;
}): CloudSetup {
  const { settings, heard, signIns } = of;
  const kept = settings.driver;
  const here = settings.runs === "hosted" && worksInCloud(kept);
  const standing = here ? "here" : heard && settings.runs !== "hosted" ? "moves" : "fresh";
  // What is linked or being linked says which product was chosen before the page was left.
  const linked = [...signIns.items, ...(signIns.linking === null ? [] : [signIns.linking])]
    .map((item) => item.driver)
    .find(worksInCloud);
  const driver: HostedDriver = here
    ? kept
    : (of.picked ??
      (worksInCloud(kept) ? kept : undefined) ??
      linked ??
      (heard || kept !== undefined ? cloudDriverOf(kept) : undefined) ??
      HOSTED_DRIVERS[0]);
  const { cloud } = settings;
  const placed = namesPlace(driver, cloud);
  const stands: Readonly<Record<CloudStep, boolean>> = {
    where: here || (standing === "moves" && of.wentOn === true),
    sign_in: signIns.items.some((item) => item.driver === driver && item.standing === "good"),
    desk: cloud?.repository !== undefined,
    // One on a machine may name the place it had before it left the cloud: it is not there yet.
    place: here && placed,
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

/** Where a person lets Claude Code's app see a repository, at the git host: Codex lists what it sees and asks for more itself. */
const CLAUDE_AT_THE_HOST = "https://github.com/apps/claude/installations/new";
/** An address that is good on the reader's own computer alone, which nothing at a provider reaches. */
const NEAR_ONLY = /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/i;
/** The form for a new repository, private and called as the desk is, at the git host. */
const newRepositoryAt = (name: string): string =>
  `https://github.com/new?name=${encodeURIComponent(name)}&visibility=private`;

/**
 * A new session of Claude Code, whose page takes the first message, the environment and the
 * repository with its address, as its documentation says: so that nobody begins in the
 * environment that is there already, which reaches no console.
 */
const newSessionAt = (of: {
  readonly word: string;
  readonly environment: string;
  readonly repository: string;
}): string =>
  [
    `https://claude.ai/code?prompt=${encodeURIComponent(of.word)}`,
    `environment=${encodeURIComponent(of.environment)}`,
    `repositories=${encodeURIComponent(of.repository).replace("%2F", "/")}`,
  ].join("&");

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
  /** Why it is not taken now, beside what was typed. */
  readonly held?: ReactNode;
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
      {props.held}
      <div className="sc-agent-invitation-actions">
        <Button
          type="submit"
          disabled={
            props.busy ||
            props.held !== undefined ||
            value === undefined ||
            (value === props.kept && props.again !== true)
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
  /** Changes its settings, the keys said and no other; answers whether they were taken. */
  readonly onChange: (settings: RestAgentSettingsInput["settings"]) => Promise<boolean>;
  /** The console's address, which a command for the account names. */
  readonly origin: string;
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
  const [wentOn, setWentOn] = useState(false);
  const [left, setLeft] = useState(false);
  /** The repository that was made for it, by the address a person brought. */
  const [made, setMade] = useState(() => broughtRepositories.get(handle));
  const [asked, setAsked] = useState(false);
  const setup = cloudSetupOf({ ...props, picked, wentOn, made: made !== undefined });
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
  const word = words.first.word(CLOUD_SETUP);
  const ask = async (): Promise<void> => setAsked(await props.onAsk(word));

  const where = (
    <div className="sc-agent-invitation">
      <Field label={words.where.product} problem={undefined}>
        {(field) => (
          <select
            {...field}
            className="sc-input"
            value={chosen}
            disabled={busy}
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
        <CloudMove
          handle={handle}
          settings={settings}
          origin={props.origin}
          driver={chosen}
          busy={busy}
          wentOn={wentOn}
          onGoOn={() => {
            pressed.current = true;
            setWentOn(true);
          }}
          onAsk={props.onAsk}
        />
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

  const desk = (
    <ol className="sc-setup-steps">
      {!moves && (
        <li>
          <p>{words.desk.make}</p>
          <Away href={newRepositoryAt(called)}>{words.desk.form}</Away>
        </li>
      )}
      <li>
        <Brought
          label={words.desk.address}
          hint={words.desk.hint}
          kept={repository ?? ""}
          read={repositoryPasted}
          problem={words.desk.problem}
          save={moves ? words.where.goOn : words.desk.made}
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
      </li>
    </ol>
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
        save={
          moves ? words.place.move : key === "environment" ? words.place.begin : words.place.save
        }
        again={standing !== "here"}
        busy={busy}
        // One at work on a machine is not taken from it before it can begin here.
        held={
          moves && !done.has("sign_in") ? (
            <p className="sc-note">{words.place.signInFirst}</p>
          ) : moves && !hosting.up ? (
            <p className="sc-note">{words.down}</p>
          ) : undefined
        }
        onKeep={async (value) => {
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
  /** What a step at the product's page hands over, under its words. */
  const handed: Readonly<Record<string, ReactNode>> = {
    open: <Away href={ENVIRONMENT_PAGES[driver]}>{words.place.open[driver]}</Away>,
    name: <Line text={called} />,
    repository: (
      <p className="sc-note">
        {words.place.unlisted} <Away href={CLAUDE_AT_THE_HOST}>{words.place.app}</Away>
      </p>
    ),
    script: <Line text={CLOUD_SCRIPT} />,
    variables: props.variables,
    network: NEAR_ONLY.test(props.host) ? (
      <Callout tone="warning">{words.place.nearOnly}</Callout>
    ) : (
      <details>
        <summary className="sc-agent-hand-over-fold sc-note">{words.place.narrow}</summary>
        <p>{words.place.narrowly[driver]}</p>
        {/* A domain is what is allowed there, and no port. */}
        <Line text={props.host.replace(/:\d+$/, "")} />
      </details>
    ),
    tell: <Line text={words.place.tell(CLOUD_SETUP)} />,
    last:
      key === "environment" ? (
        brought
      ) : (
        <>
          {/* A session that begins without its repository finds no desk, and nothing it could write one into. */}
          {repository === undefined ? (
            <p className="sc-note">{words.place.deskFirst}</p>
          ) : (
            <Away href={newSessionAt({ word, environment: called, repository })}>
              {words.place.start}
            </Away>
          )}
          {moves ? (
            brought
          ) : (
            <>
              <p>{words.place.goesOn}</p>
              <details>
                <summary className="sc-agent-hand-over-fold sc-note">
                  {words.place.otherwise}
                </summary>
                <p>{words.place.word}</p>
                <Line text={word} />
                <p>{words.place.address}</p>
                {brought}
              </details>
            </>
          )}
        </>
      ),
  };
  const place = (
    <ol className="sc-setup-steps">
      {words.place.steps[driver]?.({ repository: repository ?? called, named: called }).map(
        ([step, text]) => (
          <li key={step}>
            <p>{text}</p>
            {handed[step]}
          </li>
        ),
      )}
    </ol>
  );

  const session = cloudSessionAddress(cloud?.session);
  const before = (["where", "sign_in", "place"] as const).every((step) => done.has(step));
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
        ) : props.answered && done.has("place") ? (
          words.desk.lacking
        ) : next !== "desk" && done.has("sign_in") ? (
          words.desk.waits
        ) : moves ? (
          words.desk.along
        ) : (
          words.desk.body
        ),
      more: done.has("desk") ? undefined : desk,
    },
    place: {
      title: words.place.titles[driver] ?? "",
      body: done.has("place") ? (
        <>
          {words.place.done[driver]?.(cloud?.environment ?? "")}{" "}
          {session !== undefined && <Away href={session}>{words.place.openSession}</Away>}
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
      body: done.has("first") ? words.first.done : before ? words.first.body : words.first.before,
      // Nothing is written to one that would not begin; what was said stands on its page.
      more: before ? (
        <>
          {!done.has("desk") && (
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
      more: more !== undefined && more !== null && (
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
      {standing === "here" && (
        <CloudMoveBack
          login={props.login}
          settings={settings}
          busy={busy}
          giveLogin={props.giveLogin}
          onMove={() => void go("machine", {}).then((taken) => setLeft(taken))}
        />
      )}
    </div>
  );
}
