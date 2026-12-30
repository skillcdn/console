import { type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import {
  HOSTED_DRIVERS,
  type HostedDriver,
  namesPlace,
  type RestAgentHosting,
  worksInCloud,
} from "../agent-hosting.js";
import { cloudDriverOf, moveChange, staysBehind } from "../agent-move.js";
import {
  type AgentSettings,
  cloudSessionAddress,
  type RestAgentSettingsInput,
} from "../agent-settings.js";
import { environmentPasted, repositoryPasted, sessionPasted } from "../cloud-place.js";
import { useWords } from "../i18n/index.js";
import type { RestProductSignIns } from "../product-sign-in.js";
import { agentHref } from "../router.js";
import { hasLogin } from "../schemas.js";
import { SETUP_INSTALL } from "../setup-guide.js";
import { AgentHostingLine } from "./agent-hosting.js";
import { Field } from "./field.js";
import { Line } from "./setup.js";
import { type Step, StepList } from "./step-list.js";
import { Button, Callout, CopyButton, LinkButton } from "./ui.js";

// Setting an agent account up to work in its product's cloud, on one page (ADR-0393): five steps
// in order, each said done by what the console holds of it, so that a person leaves at any of
// them, on this page or by closing it, and goes on where they were. An account at work on a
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
  /** The first step that is not done; nothing once all are. */
  readonly next: CloudStep | undefined;
}

/**
 * How far an account is: read off what the console holds and nothing else, but for the product
 * `picked` on the page and that whoever moves one `wentOn` past what stays on its machine.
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
    desk: cloud?.repository !== undefined || placed,
    // One on a machine may name the place it had before it left the cloud: it is not there yet.
    place: here && placed,
    first: here && of.answered,
  };
  return {
    standing,
    driver,
    done: new Set(CLOUD_STEPS.filter((step) => stands[step])),
    next: CLOUD_STEPS.find((step) => !stands[step]),
  };
}

/** Where a person says which of their repositories an app may see, at the git host. */
const APPS_AT_THE_HOST = "https://github.com/settings/installations";
/** An address that is good on the reader's own computer alone, which nothing at a provider reaches. */
const NEAR_ONLY = /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/i;
/** The form for a new repository, private and called as the desk is, at the git host. */
const newRepositoryAt = (handle: string): string =>
  `https://github.com/new?name=desk-${encodeURIComponent(handle)}&visibility=private`;

/** Where each product is told of the place an account works at. */
const PRODUCT_PAGES: Readonly<Record<HostedDriver, string>> = {
  "codex-cloud": "https://chatgpt.com/codex/settings/environments",
  "claude-cloud": "https://claude.ai/code",
};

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
  /** The files of its desk with a product, by their path in it, as `awayDeskFiles` writes them. */
  readonly files: (driver: HostedDriver) => ReadonlyMap<string, string>;
  /** The console's host, which the place it works at has to reach. */
  readonly host: string;
  /** Whether a sign-in made for an environment of the account's is good, or it is not known yet. */
  readonly environments: boolean;
  readonly busy?: boolean | undefined;
  /** The sign-in of a product, with the way to link it. */
  readonly signIn: (driver: HostedDriver) => ReactNode;
  /** The sign-ins of its environments, with the way to make one, shown this once. */
  readonly environment: ReactNode;
  /** Its conversation, with the box a word is written in. */
  readonly talk: ReactNode;
  /** The way to give it a login, for whoever may; left out for anybody else. */
  readonly giveLogin?: ReactNode;
  /** Changes its settings, the keys said and no other; answers whether they were taken. */
  readonly onChange: (settings: RestAgentSettingsInput["settings"]) => Promise<boolean>;
  /** Tells the account to look at its machine; answers whether it was told. */
  /** The console's address, which a command for the account names. */
  readonly origin: string;
  readonly onAsk: (text: string) => Promise<boolean>;
  /** Hands over all files of the desk with a product at once. */
  readonly onArchive: (driver: HostedDriver) => void;
}

export function AgentCloud(props: AgentCloudProps) {
  const all = useWords();
  const words = all.agents.page.cloud;
  const products: Readonly<Record<string, string>> = all.agents.page.settings.runs.drivers;
  const { handle, settings, hosting, onChange } = props;
  const busy = props.busy === true;
  const [picked, setPicked] = useState<HostedDriver | undefined>(undefined);
  const [wentOn, setWentOn] = useState(false);
  const [asked, setAsked] = useState(false);
  const [left, setLeft] = useState(false);
  const setup = cloudSetupOf({ ...props, picked, wentOn });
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
  /** What stays where the account leaves, in words. */
  const stays = (to: "cloud" | "machine") => {
    const said = words.left[to === "cloud" ? "machine" : "cloud"];
    const settled = moveChange(settings, to, to === "cloud" ? { driver: chosen } : {});
    return settled === undefined ? undefined : (
      <ul className="sc-agent-cloud-left">
        {staysBehind(settings, settled).map((what) => (
          <li key={what}>{said[what]}</li>
        ))}
      </ul>
    );
  };
  const { repository } = cloud ?? {};
  const its = repository ?? words.place.itsRepository;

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
      {moves && (
        <>
          <p>{words.where.stays}:</p>
          {stays("cloud")}
          <p>{words.where.look}</p>
        </>
      )}
      <div className="sc-agent-invitation-actions">
        {moves ? (
          <>
            <Button
              variant="primary"
              disabled={wentOn}
              onClick={() => {
                pressed.current = true;
                setWentOn(true);
              }}
            >
              {words.where.goOn}
            </Button>
            <Button
              disabled={busy || asked}
              onClick={() => void props.onAsk(words.where.text(props.origin)).then(setAsked)}
            >
              {words.where.ask}
            </Button>
          </>
        ) : (
          <Button
            variant={standing === "fresh" ? "primary" : "secondary"}
            disabled={busy || (standing === "here" && chosen === driver)}
            onClick={() => void go("cloud", { driver: chosen })}
          >
            {standing === "fresh" ? words.where.choose : words.where.change}
          </Button>
        )}
      </div>
      {asked && (
        <p role="status">
          {words.where.asked} <a href={agentHref(handle)}>{words.toItsPage}</a>
        </p>
      )}
    </div>
  );

  const files = (
    <ul className="sc-divided sc-agent-secret-list">
      {[...props.files(driver)].map(([path, text]) => (
        <li key={path} className="sc-small sc-agent-secret">
          <code>{path}</code>
          <CopyButton text={text} size="sm" />
        </li>
      ))}
    </ul>
  );
  const desk = (
    <ol className="sc-setup-steps">
      {!moves && (
        <li>
          <p>{words.desk.make}</p>
          <Away href={newRepositoryAt(handle)}>{words.desk.form}</Away>
        </li>
      )}
      <li>
        <p>{words.desk.reach}</p>
        <Away href={APPS_AT_THE_HOST}>{words.desk.apps}</Away>
      </li>
      <li>
        <p>{moves ? words.desk.compare : words.desk.files}</p>
        {files}
        {!moves && (
          <>
            <Button size="sm" onClick={() => props.onArchive(driver)}>
              {words.desk.archive}
            </Button>
            <p>{words.desk.upload}</p>
          </>
        )}
      </li>
      <li>
        <Brought
          label={words.desk.address}
          kept={repository ?? ""}
          read={repositoryPasted}
          problem={words.desk.problem}
          save={words.desk.save}
          busy={busy}
          onKeep={(value) => change({ cloud: { ...cloud, repository: value } })}
        />
      </li>
    </ol>
  );

  const key = driver === "codex-cloud" ? "environment" : "session";
  const place = (
    <ol className="sc-setup-steps">
      <li>
        <p>{words.place.make[driver]?.(its)}</p>
        <Away href={PRODUCT_PAGES[driver]}>{words.place.open[driver]}</Away>
      </li>
      <li>
        <p>{words.place.script[driver]}</p>
        <Line text={SETUP_INSTALL} />
      </li>
      <li>
        <p>{words.place.variables[driver]}</p>
        {props.environment}
      </li>
      <li>
        <p>{words.place.network}</p>
        <Line text={props.host} />
        {NEAR_ONLY.test(props.host) && <Callout tone="warning">{words.place.nearOnly}</Callout>}
      </li>
      <li>
        <p>{words.place.last[driver]?.(its)}</p>
        <Brought
          // What was pasted of one product is nothing of another's.
          key={driver}
          label={words.place.fields[driver] ?? ""}
          kept={cloud?.[key] ?? ""}
          read={key === "environment" ? environmentPasted : sessionPasted}
          problem={words.place.problems[driver] ?? ""}
          save={moves ? words.place.move : words.place.save}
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
          onKeep={(value) => go("cloud", { driver, cloud: { [key]: value } })}
        />
        {!props.environments && !done.has("place") && (
          <Callout tone="warning">{words.place.unsigned}</Callout>
        )}
      </li>
    </ol>
  );

  const session = cloudSessionAddress(cloud?.session);
  const before = CLOUD_STEPS.slice(0, -1).every((step) => done.has(step));
  const said: Readonly<Record<CloudStep, Omit<Step, "key" | "done">>> = {
    where: {
      title: words.where.title,
      body:
        standing === "here" ? (
          <>
            {words.where.done(products[driver] ?? driver)}{" "}
            <AgentHostingLine hosting={hosting} driver={driver} />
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
      body: done.has("sign_in") ? words.signIn.done : words.signIn.body,
      more: props.signIn(driver),
    },
    desk: {
      title: words.desk.title,
      body:
        repository !== undefined ? (
          <>
            {words.desk.done(repository)}{" "}
            <Away href={`https://github.com/${repository}`}>{words.desk.open}</Away>{" "}
            {!moves && words.desk.unseen}
          </>
        ) : done.has("desk") ? (
          words.desk.named
        ) : moves ? (
          words.desk.along
        ) : (
          words.desk.body
        ),
      more: desk,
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
      more: before ? props.talk : undefined,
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
      {next === undefined && (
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
        <details>
          <summary className="sc-agent-hand-over-fold sc-note">{words.back.title}</summary>
          <div className="sc-agent-invitation">
            <p>{words.back.stays}:</p>
            {stays("machine")}
            {hasLogin(props.login) ? (
              <div className="sc-agent-invitation-actions">
                <Button
                  disabled={busy}
                  onClick={() => void go("machine", {}).then((taken) => setLeft(taken))}
                >
                  {words.back.press}
                </Button>
              </div>
            ) : (
              (props.giveLogin ?? <p>{words.back.administrator}</p>)
            )}
          </div>
        </details>
      )}
    </div>
  );
}
