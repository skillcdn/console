import { useState } from "react";
import {
  MAX_ENVIRONMENT_DAYS,
  type RestAgentEnvironment,
  type RestAgentEnvironmentInput,
  type RestAgentEnvironmentMade,
} from "../agent-environment.js";
import { useWords } from "../i18n/index.js";
import { StepForm } from "./step-list.js";
import { TokenForm } from "./tokens.js";
import { Button, Callout, CopyButton, shownName, Time } from "./ui.js";

// Where an agent account's product works away from every machine (docs/specs/runner/a-desk-away.md),
// on the account's page: the environments its command is signed in at, the one just made with
// what is put there, shown this once, and the way to make another and to end one.

export interface AgentEnvironmentsProps {
  readonly environments: readonly RestAgentEnvironment[];
  /** Whether the reader may make one and end one: whoever supervises the account, on the console's own pages. */
  readonly changes: boolean;
  /** The one just made, until the reader is done with it. */
  readonly made?: RestAgentEnvironmentMade | undefined;
  readonly busy?: boolean | undefined;
  readonly onMake: (input: RestAgentEnvironmentInput) => void;
  readonly onDone: () => void;
  readonly onEnd: (environment: RestAgentEnvironment) => void;
}

/**
 * The variables, as an environment's page takes them, a line each: the command's sign-in, and
 * the word that has it, a program of Node.js, go through the proxy by which such a machine
 * reaches anything. Where there is no proxy that word says nothing. Node.js 22 warns of it in two
 * lines at every start of every program, before any line of one runs, and the last word keeps
 * that from what an agent reads of each command.
 */
export const environmentLines = (made: Pick<RestAgentEnvironmentMade, "url" | "secret">): string =>
  `CONSOLE_URL=${made.url}\nCONSOLE_TOKEN=${made.secret}\nNODE_USE_ENV_PROXY=1\nNODE_NO_WARNINGS=1`;

/** Nothing of a secret but what it is one of: people send pictures of a page that shows one. */
const covered = (secret: string): string =>
  `${/^[a-z]{1,8}_[a-z]{1,8}_/.exec(secret)?.[0] ?? ""}••••••`;

/**
 * The variables to copy, with the secret among them covered until somebody asks to see it: what
 * is copied is the whole of them either way.
 */
function Variables(props: { readonly made: RestAgentEnvironmentMade }) {
  const { common, agents } = useWords();
  const [shown, setShown] = useState(false);
  const { made } = props;
  return (
    <div className="sc-step-value">
      <pre>{environmentLines(shown ? made : { url: made.url, secret: covered(made.secret) })}</pre>
      <span className="sc-step-value-ways">
        <Button size="sm" variant="ghost" onClick={() => setShown(!shown)}>
          {shown ? common.cover : common.uncover}
        </Button>
        <CopyButton
          text={environmentLines(made)}
          of={agents.page.cloud.place.variables}
          size="sm"
        />
      </span>
    </div>
  );
}

/** What is put into the environment, this once. */
function JustMade(props: { readonly made: RestAgentEnvironmentMade; readonly onDone: () => void }) {
  const all = useWords();
  const words = all.agents.page.settings.environments;
  return (
    <Callout
      tone="warning"
      title={words.ready(props.made.environment.name)}
      action={
        <Button size="sm" variant="ghost" onClick={props.onDone}>
          {all.common.done}
        </Button>
      }
    >
      <p>{words.putThere}</p>
      <StepForm
        fields={[
          { name: all.agents.page.cloud.place.variables, more: <Variables made={props.made} /> },
        ]}
      />
      <p>{words.once}</p>
    </Callout>
  );
}

export interface PlaceVariablesProps {
  readonly environments: readonly RestAgentEnvironment[];
  readonly changes: boolean;
  /** Those just made, for as long as the page is open. */
  readonly made?: RestAgentEnvironmentMade | undefined;
  readonly busy?: boolean | undefined;
  readonly onMake: () => void;
}

/** The variables of the place an account is set up at (ADR-0393): made by one press, for whoever is at the product's page just then. */
export function PlaceVariables(props: PlaceVariablesProps) {
  const words = useWords().agents.page.cloud.place;
  const { made } = props;
  if (made !== undefined) {
    return (
      <>
        <Variables made={made} />
        <p className="sc-note">{words.once}</p>
      </>
    );
  }
  const good = props.environments.find((environment) => environment.standing === "good");
  return (
    <>
      <div className="sc-agent-invitation-actions">
        {good !== undefined && (
          <span className="sc-note">
            {words.made} <Time iso={good.createdAt} />
          </span>
        )}
        {props.changes && (
          <Button size="sm" disabled={props.busy === true} onClick={props.onMake}>
            {good === undefined ? words.make : words.again}
          </Button>
        )}
      </div>
      {good !== undefined && props.changes && <p className="sc-note">{words.anew}</p>}
    </>
  );
}

export function AgentEnvironments(props: AgentEnvironmentsProps) {
  const all = useWords();
  const words = all.agents.page.settings.environments;
  const busy = props.busy === true;
  return (
    <div className="sc-agent-invitation">
      <p>{words.intro}</p>
      {props.environments.length > 0 && (
        <dl
          className="sc-person-facts sc-agent-runner-facts sc-agent-held"
          aria-label={words.title}
        >
          {props.environments.map((environment) => (
            <div key={environment.id} className="sc-person-fact">
              <dt>{environment.name}</dt>
              <dd>
                <span>
                  {words.madeBy(shownName(environment.madeBy, all.people.removed))}
                  {" · "}
                  {environment.lastUsedAt === null ? (
                    words.neverUsed
                  ) : (
                    <>
                      {words.lastUsed} <Time iso={environment.lastUsedAt} />
                    </>
                  )}
                  {" · "}
                  {environment.standing === "left" ? (
                    words.off
                  ) : (
                    <>
                      {words.until} <Time iso={environment.expiresAt} precision="day" />
                    </>
                  )}
                </span>
                {props.changes && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => props.onEnd(environment)}
                  >
                    {words.end}
                  </Button>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {props.environments.some((environment) => environment.standing === "left") && (
        <Callout tone="danger">{words.left}</Callout>
      )}
      {props.made !== undefined ? (
        <JustMade made={props.made} onDone={props.onDone} />
      ) : (
        props.changes && (
          <TokenForm
            daysAtMost={MAX_ENVIRONMENT_DAYS}
            busy={busy}
            namePlaceholder={words.namePlaceholder}
            submitLabel={words.make}
            onSubmit={({ name, expiresInDays }) =>
              props.onMake({ name, ...(expiresInDays == null ? {} : { days: expiresInDays }) })
            }
          />
        )
      )}
    </div>
  );
}
