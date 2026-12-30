import {
  MAX_ENVIRONMENT_DAYS,
  type RestAgentEnvironment,
  type RestAgentEnvironmentInput,
  type RestAgentEnvironmentMade,
} from "../agent-environment.js";
import { useWords } from "../i18n/index.js";
import { TokenForm } from "./tokens.js";
import { Button, Callout, CopyButton, shownName, Time } from "./ui.js";

// Where an agent account's product works away from every machine (docs/specs/runner/a-desk-away.md),
// on the account's page: the environments its command is signed in at, the one just made with
// what is put there, shown this once, and the way to make another and to end one.

export interface AgentEnvironmentsProps {
  readonly environments: readonly RestAgentEnvironment[];
  /** Whether the reader may make one and end one: a person who supervises the account, on the console's own pages. */
  readonly changes: boolean;
  /** The one just made, until the reader is done with it. */
  readonly made?: RestAgentEnvironmentMade | undefined;
  readonly busy?: boolean | undefined;
  readonly onMake: (input: RestAgentEnvironmentInput) => void;
  readonly onDone: () => void;
  readonly onEnd: (environment: RestAgentEnvironment) => void;
}

/** The pair of variables, as an environment's page takes them: a line each. */
export const environmentLines = (made: Pick<RestAgentEnvironmentMade, "url" | "secret">): string =>
  `CONSOLE_URL=${made.url}\nCONSOLE_TOKEN=${made.secret}`;

/** What is put into the environment, this once. */
function JustMade(props: { readonly made: RestAgentEnvironmentMade; readonly onDone: () => void }) {
  const all = useWords();
  const words = all.agents.page.settings.environments;
  const lines = environmentLines(props.made);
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
      <div className="sc-copyable">
        <pre className="sc-code">{lines}</pre>
        <CopyButton text={lines} size="sm" />
      </div>
      <p>{words.once}</p>
    </Callout>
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
