import { type ReactNode, useCallback, useState } from "react";
import type { RestAgentEnvironment, RestAgentEnvironmentMade } from "./agent-environment.js";
import type { HostedDriver } from "./agent-hosting.js";
import { settingsSaid } from "./agent-settings.js";
import { isUnheard } from "./agent-state.js";
import { finishedWith } from "./agent-turns.js";
import type { ConsoleClient } from "./client.js";
import { AgentCloud } from "./components/agent-cloud.js";
import { AgentEnvironments, PlaceVariables } from "./components/agent-environments.js";
import { ProductSignInPanel } from "./components/product-sign-in.js";
import { Callout, Spinner } from "./components/ui.js";
import { useWords } from "./i18n/index.js";
import { keeperOf } from "./kept.js";
import type { RestProductSignIns } from "./product-sign-in.js";
import type { RestAgent } from "./schemas.js";
import { useAction } from "./use-action.js";
import { useRead } from "./use-read.js";

// What the page of an account in its product's cloud reads and changes (ADR-0393): the sign-in of
// its product and those of its environments, here and on its settings alike, and the one page
// that sets it up.

/** The sign-in of its product (ADR-0387), linked and taken away by whoever may. */
export function KeptProductSignIn(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly signIns: RestProductSignIns;
  readonly driver: string;
  readonly links: boolean;
  readonly unlinks: boolean;
  /** Told once one was changed, or was refused: what the console has of them is read again. */
  readonly onChanged: () => void;
}) {
  const { client, handle, onChanged } = props;
  const { busy, error, act } = useAction();
  const change = (work: () => Promise<unknown>): Promise<boolean> =>
    act(() => work().finally(onChanged));
  return (
    <>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <ProductSignInPanel
        handle={handle}
        signIns={props.signIns}
        driver={props.driver}
        links={props.links}
        unlinks={props.unlinks}
        busy={busy}
        onBegin={(driver) =>
          void change(() => client.linkProductSignIn(handle, { driver: driver as HostedDriver }))
        }
        onCode={(code) => change(() => client.answerProductSignIn(handle, { code }))}
        onStop={() => void change(() => client.stopProductSignIn(handle))}
        onFile={(driver, text) =>
          change(() => client.keepProductSignIn(handle, { driver: driver as HostedDriver, text }))
        }
        onUnlink={(driver) => void change(() => client.unlinkProductSignIn(handle, driver))}
      />
    </>
  );
}

/** The sign-ins of its environments (ADR-0390): the one just made is shown until its reader is done with it. */
export function KeptEnvironments(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly environments: readonly RestAgentEnvironment[];
  readonly changes: boolean;
  readonly onChanged: () => void;
}) {
  const { client, handle, onChanged } = props;
  const { busy, error, act } = useAction();
  const [made, setMade] = useState<RestAgentEnvironmentMade | undefined>(undefined);
  const change = (work: () => Promise<unknown>) => void act(() => work().finally(onChanged));
  return (
    <>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <AgentEnvironments
        environments={props.environments}
        changes={props.changes}
        made={made}
        busy={busy}
        onMake={(input) =>
          change(async () => setMade(await client.makeAgentEnvironment(handle, input)))
        }
        onDone={() => setMade(undefined)}
        onEnd={(environment) =>
          change(async () => {
            await client.endAgentEnvironment(handle, environment.id);
            // What it was made with is good for nothing now.
            setMade((shown) => (shown?.environment.id === environment.id ? undefined : shown));
          })
        }
      />
    </>
  );
}

/**
 * The variables of the one place an account is set up at, by one press: a sign-in of its command
 * called as its desk is. One that was made before and never used is ended as another is made,
 * and one that is at work stays good beside it.
 */
function KeptVariables(props: {
  readonly client: ConsoleClient;
  readonly handle: string;
  readonly environments: readonly RestAgentEnvironment[];
  readonly changes: boolean;
  readonly onChanged: () => void;
}) {
  const { client, handle, environments, onChanged } = props;
  const { busy, error, act } = useAction();
  const [made, setMade] = useState<RestAgentEnvironmentMade | undefined>(undefined);
  const name = `desk-${handle}`;
  return (
    <>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <PlaceVariables
        environments={environments}
        changes={props.changes}
        made={made}
        busy={busy}
        onMake={() =>
          void act(() =>
            (async () => {
              const unused = environments.filter(
                (environment) => environment.name === name && environment.lastUsedAt === null,
              );
              for (const { id } of unused) {
                await client.endAgentEnvironment(handle, id);
              }
              setMade(await client.makeAgentEnvironment(handle, { name }));
            })().finally(onChanged),
          )
        }
      />
    </>
  );
}

/** How many of an account's last turns, and of its last sessions, are looked through for one it finished in the cloud. */
const LAST_LOOKED_AT = 20;

export interface AgentCloudPageProps {
  readonly client: ConsoleClient;
  readonly agent: RestAgent;
  readonly handle: string;
  /** The name of what says that something of the account changed (ADR-0316). */
  readonly on: string;
  /** Its conversation, with the box a word is written in. */
  readonly talk: ReactNode;
  /** The way to give the account a login, for whoever may. */
  readonly giveLogin?: ReactNode;
  readonly onChanged: () => void;
}

/** An account set up in its product's cloud, on one page (ADR-0393). */
export function AgentCloudPage(props: AgentCloudPageProps) {
  const all = useWords();
  const words = all.agents.page;
  const { client, agent, handle, on } = props;
  const { busy, error, act } = useAction();
  const keeper = keeperOf(client);
  const readSettings = useCallback(
    (signal: AbortSignal) => client.agentSettings(handle, signal),
    [client, handle],
  );
  const readHosting = useCallback(
    (signal: AbortSignal) => client.agentHosting(handle, signal),
    [client, handle],
  );
  const readSignIns = useCallback(
    (signal: AbortSignal) => client.productSignIns(handle, signal),
    [client, handle],
  );
  const readEnvironments = useCallback(
    (signal: AbortSignal) => client.agentEnvironments(handle, signal),
    [client, handle],
  );
  // Whether it has answered: a turn it finished, in any session with its product in the cloud.
  // The one that is open says nothing of it: it begins anew with every release and every rest.
  const readAnswered = useCallback(
    async (signal: AbortSignal) => {
      const last = { limit: LAST_LOOKED_AT };
      const [sessions, turns] = await Promise.all([
        client.agentSessions(handle, last, signal),
        client.agentTurns(handle, last, signal),
      ]);
      return finishedWith(sessions.items, turns.items);
    },
    [client, handle],
  );
  const readMove = useCallback(
    (signal: AbortSignal) => client.agentMove(handle, signal),
    [client, handle],
  );
  const move = useRead(keeper, readMove, { on });
  const settings = useRead(keeper, readSettings, { on });
  const hosting = useRead(keeper, readHosting, { on });
  const signIns = useRead(keeper, readSignIns, { on });
  const environments = useRead(keeper, readEnvironments, { on });
  const answered = useRead(keeper, readAnswered, { on });
  const kept = settings.value;
  if (
    kept === undefined ||
    hosting.value === undefined ||
    signIns.value === undefined ||
    move.value === undefined
  ) {
    const failed = [settings, hosting, signIns, move].some((read) => read.failed !== undefined);
    return failed ? (
      <Callout tone="danger">{words.live.couldNotLoad}</Callout>
    ) : (
      <div className="sc-loading">
        <Spinner label={words.loading} />
      </div>
    );
  }
  const { person } = agent;
  const here = typeof window === "undefined" ? undefined : window.location;
  const found = signIns.value;
  return (
    <>
      {error !== undefined && (
        <Callout tone="danger" intoView>
          {error}
        </Callout>
      )}
      <AgentCloud
        handle={handle}
        login={person.login}
        settings={kept.settings}
        heard={agent.state !== null && agent.state !== undefined}
        hosting={hosting.value}
        signIns={found}
        answered={answered.value?.has(kept.settings.driver ?? "") === true}
        host={here?.host ?? ""}
        move={move.value.move}
        unheard={isUnheard(agent.state)}
        environments={
          environments.value?.items.some((environment) => environment.standing === "good") ?? true
        }
        busy={busy}
        signIn={(driver) => (
          <KeptProductSignIn
            client={client}
            handle={handle}
            signIns={found}
            driver={driver}
            links={found.changes && hosting.value?.up === true}
            unlinks={found.changes}
            onChanged={signIns.again}
          />
        )}
        variables={
          environments.value === undefined ? (
            environments.failed !== undefined && (
              <Callout tone="danger">{words.live.couldNotLoad}</Callout>
            )
          ) : (
            <KeptVariables
              client={client}
              handle={handle}
              environments={environments.value.items}
              changes={environments.value.changes}
              onChanged={environments.again}
            />
          )
        }
        talk={props.talk}
        giveLogin={props.giveLogin}
        onChange={(said) =>
          act(async () => {
            // Refused where the settings were said anew since this page read them, in another
            // window say: it then shows them as they are, with what was typed still in its field.
            await client.setAgentSettings(handle, settingsSaid(kept, said)).finally(() => {
              settings.again();
              hosting.again();
              move.again();
            });
            props.onChanged();
          })
        }
        onAsk={(text) =>
          act(async () => {
            await client.sendSignal(handle, { kind: "tell", text });
          })
        }
        onMove={(to, driver) =>
          act(() => client.askAgentMove(handle, { to, driver }).finally(move.again))
        }
        onCallOff={() => act(() => client.callOffAgentMove(handle).finally(move.again))}
      />
    </>
  );
}
