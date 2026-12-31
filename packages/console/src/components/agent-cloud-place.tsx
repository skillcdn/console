import type { ReactNode } from "react";
import type { HostedDriver } from "../agent-hosting.js";
import { ENVIRONMENT_PAGES } from "../cloud-place.js";
import { useWords } from "../i18n/index.js";
import { CLOUD_SCRIPT, CLOUD_SETUP } from "../setup-guide.js";
import { Line } from "./setup.js";
import { StepForm, type StepPart, StepParts, StepPress } from "./step-list.js";
import { Callout, LinkButton } from "./ui.js";

// The place an account works at in its product's cloud, made by a person at that product's page
// (ADR-0393): what is pressed there and filled in, row by row and by the labels the page has, for
// whoever has the two side by side. A product changes its pages by itself; what each row of
// theirs was seen as is in docs/specs/runner.

/** Where a person lets Claude Code's app see a repository, at the git host: Codex lists what it sees and asks for more itself. */
const CLAUDE_AT_THE_HOST = "https://github.com/apps/claude/installations/new";
/** An address that is good on the reader's own computer alone, which nothing at a provider reaches. */
const NEAR_ONLY = /^(?:(?:[a-z0-9-]+\.)*localhost|127(?:\.\d+){3}|\[::1\])(?::\d+)?$/i;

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

export interface CloudPlaceProps {
  readonly driver: HostedDriver;
  /** What the environment is called, and the repository was to be made with. */
  readonly called: string;
  /** The repository of its desk, once it is known. */
  readonly repository: string | undefined;
  /** The first word of its session. */
  readonly word: string;
  /** The console's host, which the place has to reach. */
  readonly host: string;
  /** Whether it works on a machine still, and moves once it is ready. */
  readonly moves: boolean;
  /** The variables of its environment, made by one press and shown this once. */
  readonly variables: ReactNode;
  /** The field its place is named in, with what is said beside it. */
  readonly brought: ReactNode;
}

/** What to allow where not every site is: the console's domain, which has no port, and the registries. */
const domainOf = (host: string): string => host.replace(/:\d+$/, "");

function ClaudePlace(props: CloudPlaceProps) {
  const all = useWords().agents.page.cloud;
  const words = all.place;
  const its = words.claude;
  const { called, repository, word } = props;
  const parts: StepPart[] = [
    {
      key: "make",
      title: its.make,
      at: its.at,
      body: (
        <>
          <div>
            <LinkButton href={ENVIRONMENT_PAGES["claude-cloud"]} away>
              {its.open}
            </LinkButton>
          </div>
          <StepPress path={its.path} />
          <StepForm
            fields={[
              { name: its.name, copy: called },
              {
                name: its.repository,
                copy: repository ?? called,
                more: (
                  <details>
                    <summary className="sc-agent-hand-over-fold sc-note">{words.unlisted}</summary>
                    <p>
                      {words.let}{" "}
                      <a href={CLAUDE_AT_THE_HOST} target="_blank" rel="noopener noreferrer">
                        {words.app}
                      </a>
                    </p>
                  </details>
                ),
              },
              {
                name: its.network,
                set: its.full,
                more: (
                  <details>
                    <summary className="sc-agent-hand-over-fold sc-note">{words.narrow}</summary>
                    <StepForm
                      fields={[
                        { name: its.network, set: its.narrow.limited },
                        { name: its.narrow.managers, set: words.on },
                        { name: its.narrow.domains, copy: domainOf(props.host) },
                      ]}
                    />
                  </details>
                ),
              },
              { name: its.script, copy: CLOUD_SCRIPT },
              { name: words.variables, more: props.variables },
            ]}
          />
          <StepPress path={its.add} />
        </>
      ),
    },
    {
      key: "begin",
      title: its.begin,
      at: its.at,
      // A session that begins without its repository finds no desk, and nothing to write one into.
      body:
        repository === undefined ? (
          <p className="sc-note">{words.deskFirst}</p>
        ) : (
          <>
            <div>
              <LinkButton href={newSessionAt({ word, environment: called, repository })} away>
                {its.start}
              </LinkButton>
            </div>
            <StepForm
              at={its.under}
              fields={[
                { name: its.repository, shown: repository.replace(/^.*\//, "") },
                { name: its.environment, shown: called },
              ]}
            />
            <p>{its.send}</p>
          </>
        ),
    },
  ];
  if (props.moves) {
    parts.push({ key: "connect", title: its.connect, at: words.here, body: props.brought });
  }
  return (
    <>
      <StepParts parts={parts} />
      {!props.moves && (
        <>
          <p className="sc-note">{words.goesOn}</p>
          <details>
            <summary className="sc-agent-hand-over-fold sc-note">{words.otherwise}</summary>
            <div className="sc-agent-invitation">
              <p>{words.word}</p>
              <Line text={word} />
              <p>{words.address}</p>
              {props.brought}
            </div>
          </details>
        </>
      )}
    </>
  );
}

function CodexPlace(props: CloudPlaceProps) {
  const all = useWords().agents.page.cloud;
  const words = all.place;
  const its = words.codex;
  return (
    <StepParts
      parts={[
        {
          key: "make",
          title: its.make,
          at: its.at,
          body: (
            <>
              <div>
                <LinkButton href={ENVIRONMENT_PAGES["codex-cloud"]} away>
                  {its.open}
                </LinkButton>
              </div>
              <StepPress path={its.path} />
              <StepForm
                fields={[{ name: its.repository, copy: props.repository ?? props.called }]}
              />
              <StepPress path={its.start} />
            </>
          ),
        },
        {
          key: "fill",
          title: its.fill,
          at: its.at,
          body: (
            <>
              <StepForm
                at={its.pane}
                fields={[
                  {
                    name: its.network,
                    which: its.unrestricted,
                    set: words.on,
                    more: (
                      <details>
                        <summary className="sc-agent-hand-over-fold sc-note">
                          {words.narrow}
                        </summary>
                        <StepForm
                          fields={[
                            { name: its.unrestricted, set: words.off },
                            { name: its.narrow.managers, set: words.on },
                            { name: its.narrow.domains, copy: domainOf(props.host) },
                          ]}
                        />
                      </details>
                    ),
                  },
                  {
                    name: words.variables,
                    more: (
                      <>
                        <StepPress path={its.manage} />
                        {props.variables}
                        <p className="sc-note">{its.secret}</p>
                      </>
                    ),
                  },
                ]}
              />
              <StepPress path={its.apply} />
            </>
          ),
        },
        {
          key: "install",
          title: its.install,
          at: its.at,
          body: (
            <>
              <p className="sc-note">{its.say}</p>
              <Line text={words.tell(CLOUD_SETUP, all.first.does(props.repository))} />
            </>
          ),
        },
        {
          key: "publish",
          title: its.publish,
          at: its.at,
          body: (
            <>
              <p className="sc-note">{its.appears}</p>
              <StepPress path={its.save} />
            </>
          ),
        },
        {
          key: "connect",
          title: its.connect,
          at: its.at,
          // The name of what was published stands in one address alone, and nowhere on the machine.
          body: (
            <>
              <div>
                <LinkButton href={ENVIRONMENT_PAGES["codex-cloud"]} away>
                  {its.open}
                </LinkButton>
              </div>
              <StepPress
                path={[props.repository?.replace(/^.*\//, "") ?? props.called, "···", its.edit]}
              />
              <p className="sc-note">{its.copy}</p>
              {props.brought}
            </>
          ),
        },
      ]}
    />
  );
}

/** The things to do at the product's page, and what is brought back from it. */
export function CloudPlace(props: CloudPlaceProps) {
  const words = useWords().agents.page.cloud.place;
  return (
    <div className="sc-agent-cloud-do">
      {NEAR_ONLY.test(props.host) && <Callout tone="warning">{words.nearOnly}</Callout>}
      {props.driver === "codex-cloud" ? <CodexPlace {...props} /> : <ClaudePlace {...props} />}
    </div>
  );
}
