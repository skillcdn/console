import {
  type ReactNode,
  type RefObject,
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RestPerson } from "./api.js";
import { ApiError } from "./client.js";
import {
  InvitationRows,
  InvitedForm,
  InviteForm,
  OnlyThis,
  useInvitationNamed,
  WorkspaceLinks,
} from "./components/front.js";
import {
  ClosingForm,
  DeletionPane,
  DeletionUnderWay,
  MakingSteps,
  NewWorkspaceForm,
  OneWordForm,
  OperatorFacts,
  OperatorRecordRows,
  OperatorRunners,
  OperatorTroubles,
  OperatorUsage,
  OperatorWorkspaceRows,
  Pane,
  StandingBadge,
  StandingPane,
  TakingIn,
} from "./components/operator.js";
import { LimitsForm } from "./components/operator-limits.js";
import { PageBoundary, ScreenBoundary } from "./components/page-boundary.js";
import { Pager, ShowMore, useRun } from "./components/paged.js";
import { type Brand, Ground, type NavItem, Shell } from "./components/shell.js";
import { Said, useHeadingOf } from "./components/shown-now.js";
import { SignInPane, SignInWays } from "./components/sign-in.js";
import { Button, Callout, EmptyState, LinkButton, Spinner } from "./components/ui.js";
import { AnsweredInPlaceError, createFrontClient, type FrontClient } from "./front-client.js";
import {
  FRONT_PAGES,
  type FrontInvitation,
  type FrontMe,
  type FrontNewWorkspace,
  type FrontSignIn,
  frontLoginPath,
  INVITATION_CODE,
  INVITATION_PARAM,
  MAKING_STEPS,
  type OperatorAct,
  type OperatorFigures,
  type OperatorInvitation,
  type OperatorMadeInvitation,
  type OperatorNewWorkspace,
  type OperatorRecord,
  type OperatorStanding,
  type OperatorWorkspace,
} from "./front-door.js";
import { useFrontWords } from "./i18n/front.js";
import {
  browserPack,
  DEFAULT_LANGUAGES,
  ENGLISH,
  LanguageContext,
  useWords,
} from "./i18n/index.js";
import { createKeeper, type Keeper } from "./kept.js";
import { MAX_LOGIN_LENGTH } from "./limits.js";
import { signInFailureOf } from "./router.js";
import { tabTitle } from "./tab-title.js";
import { AddressContext, saysGone, useAction, VisitContext } from "./use-action.js";
import { useFollowLinks, useNavigation } from "./use-navigation.js";
import { useRead } from "./use-read.js";

// The front door's own pages (ADR-0367, ADR-0368), of a deployment that holds several
// workspaces: the origin of PUBLIC_URL, which is no workspace's. An entry of its own beside the
// console's, so that no page of a workspace, nor of a console installed by itself, carries it.

export type { Brand } from "./components/shell.js";
export {
  createFrontClient,
  type FrontClient,
  type FrontClientOptions,
} from "./front-client.js";

export interface FrontDoorPagesConfig {
  readonly brand?: Brand | undefined;
  /** What asks the front door; the page's own origin, where left out. */
  readonly fetch?: typeof globalThis.fetch | undefined;
}

type FrontRoute =
  | { readonly name: "root" }
  | { readonly name: "mine" }
  | { readonly name: "invited" }
  | { readonly name: "operator" }
  | { readonly name: "new" }
  | { readonly name: "invitations" }
  | { readonly name: "record" }
  | { readonly name: "workspace"; readonly slug: string }
  | { readonly name: "nothing" };

/** Which page an address of the front door is. */
export function matchFrontPage(pathname: string): FrontRoute {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === FRONT_PAGES.root) {
    return { name: "root" };
  }
  if (path === FRONT_PAGES.workspaces) {
    return { name: "mine" };
  }
  if (path === FRONT_PAGES.new) {
    return { name: "invited" };
  }
  if (path === FRONT_PAGES.operator) {
    return { name: "operator" };
  }
  if (path === FRONT_PAGES.operatorInvitations) {
    return { name: "invitations" };
  }
  if (path === FRONT_PAGES.operatorNew) {
    return { name: "new" };
  }
  if (path === FRONT_PAGES.operatorRecord) {
    return { name: "record" };
  }
  const slug = /^\/operator\/w\/([a-z0-9-]{1,40})$/.exec(path)?.[1];
  return slug === undefined ? { name: "nothing" } : { name: "workspace", slug };
}
const isFrontPage = (pathname: string): boolean => matchFrontPage(pathname).name !== "nothing";

/** The workspaces a page of the list holds, as the front door pages them. */
const LIST_PAGE = 50;
/** How many workspaces' numbers a list asks for at once. */
const FIGURES_AT_ONCE = 4;
/** How soon a making is looked at again while somebody watches it. */
const MAKING_LOOK_MS = 2_000;
/** How many of its acts a workspace's own page shows. */
const ACTS_SHOWN = 5;

/** What the head's menu shows of the operator: a login, and no member of anything. */
const headPersonOf = (login: string): RestPerson => ({
  id: "00000000-0000-4000-8000-000000000000",
  login,
  name: null,
  avatar: null,
  role: "admin",
  status: "active",
  source: "listed",
  deactivatedAt: null,
  managerId: null,
  language: null,
  kind: "person",
  handle: null,
  title: null,
  avatarParts: null,
});

/** What every page of an operator's is given. */
interface OperatorPageProps {
  readonly client: FrontClient;
  readonly keeper: Keeper;
  readonly go: (href: string) => void;
}

/** The way on from an operator's page that is about nothing any more. */
function ToTheList() {
  return <LinkButton href={FRONT_PAGES.operator}>{useFrontWords().one.back}</LinkButton>;
}

/** The way on from a page that is nobody's, or shows nothing to whoever came: their own workspaces. */
function ToTheirs(props: { readonly href?: string }) {
  return (
    <LinkButton href={props.href ?? FRONT_PAGES.workspaces}>{useFrontWords().root.mine}</LinkButton>
  );
}

/** A read on its way, or one that failed with the way to try again; what it answered, once it did. */
function Answered<T>(props: {
  readonly read: ReturnType<typeof useRead<T>>;
  /** What is said of it to whoever does not see it change, empty while there is nothing; left out where it does not. */
  readonly said?: string | undefined;
  readonly children: (value: T) => ReactNode;
}) {
  const { said, ...answered } = props;
  return said === undefined ? (
    <AnswerOf {...answered} />
  ) : (
    <>
      <Said>{said}</Said>
      <AnswerOf {...answered} />
    </>
  );
}

function AnswerOf<T>(props: {
  readonly read: ReturnType<typeof useRead<T>>;
  readonly children: (value: T) => ReactNode;
}) {
  const words = useFrontWords();
  const { common } = useWords();
  const { value, failed, again } = props.read;
  if (value !== undefined) {
    return props.children(value);
  }
  if (failed === undefined) {
    return <Spinner label={common.loading} />;
  }
  return saysGone(failed) ? (
    <EmptyState title={words.nothingHere.title} action={<ToTheList />} />
  ) : (
    <Callout
      tone="danger"
      title={words.couldNotReach}
      action={<Button onClick={again}>{common.tryAgain}</Button>}
    />
  );
}

/** The numbers of the workspaces of a list, asked for a few at a time as the list stands. */
function useFiguresOf(
  client: FrontClient,
  workspaces: readonly OperatorWorkspace[],
): ReadonlyMap<string, OperatorFigures> {
  const [figures, setFigures] = useState<ReadonlyMap<string, OperatorFigures>>(new Map());
  const asked = workspaces
    .filter(({ state }) => state === "active" || state === "suspended")
    .map(({ slug }) => slug)
    .join(" ");
  useEffect(() => {
    const gone = new AbortController();
    const left = asked.split(" ").filter((slug) => slug !== "");
    const next = async (): Promise<void> => {
      for (let slug = left.shift(); slug !== undefined; slug = left.shift()) {
        const named = slug;
        const answer = await client.figures(named, gone.signal).catch(() => undefined);
        if (gone.signal.aborted) {
          return;
        }
        if (answer !== undefined) {
          setFigures((last) => new Map(last).set(named, answer));
        }
      }
    };
    for (let n = 0; n < FIGURES_AT_ONCE; n += 1) {
      void next();
    }
    return () => gone.abort();
  }, [client, asked]);
  return figures;
}

function WorkspacesPage(props: OperatorPageProps & { readonly search: string }) {
  const words = useFrontWords().list;
  const { client, keeper, go } = props;
  const asked = new URLSearchParams(props.search);
  const sought = asked.get("q") ?? "";
  const page = Math.max(1, Math.trunc(Number(asked.get("page") ?? "1")) || 1);
  const read = useCallback(
    (signal: AbortSignal) =>
      client.workspaces({ words: sought, from: (page - 1) * LIST_PAGE }, signal),
    [client, sought, page],
  );
  const list = useRead(keeper, read);
  const figures = useFiguresOf(client, list.value?.items ?? []);
  const hrefOf = (q: string, to: number): string => {
    const query = new URLSearchParams({
      ...(q === "" ? {} : { q }),
      ...(to === 1 ? {} : { page: String(to) }),
    });
    return query.size === 0 ? FRONT_PAGES.operator : `${FRONT_PAGES.operator}?${query}`;
  };
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
        <div className="sc-page-actions">
          <LinkButton href={FRONT_PAGES.operatorNew} variant="primary">
            {words.make}
          </LinkButton>
        </div>
      </div>
      <Answered read={list}>
        {({ items, total }) => (
          <div className="sc-operator-panes">
            {(sought !== "" || total > 10) && (
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  const typed = new FormData(event.currentTarget).get("q");
                  go(hrefOf(typeof typed === "string" ? typed.trim() : "", 1));
                }}
              >
                <input
                  key={sought}
                  className="sc-input"
                  type="search"
                  name="q"
                  maxLength={100}
                  defaultValue={sought}
                  aria-label={words.search}
                  placeholder={words.searchHint}
                />
              </form>
            )}
            {items.length > 0 ? (
              <OperatorWorkspaceRows
                workspaces={items}
                figures={figures}
                hrefOf={FRONT_PAGES.operatorWorkspace}
              />
            ) : sought === "" ? (
              <EmptyState
                title={words.none.title}
                body={words.none.body}
                action={<LinkButton href={FRONT_PAGES.operatorNew}>{words.make}</LinkButton>}
              />
            ) : (
              <EmptyState title={words.noneFound} />
            )}
            <Pager
              page={page}
              pages={Math.max(1, Math.ceil(total / LIST_PAGE))}
              total={total}
              pageSize={LIST_PAGE}
              pageHref={(to) => hrefOf(sought, to)}
            />
          </div>
        )}
      </Answered>
    </>
  );
}

function NewWorkspacePage(
  props: OperatorPageProps & {
    readonly search: string;
    /** Told of the one it began, whose own page is gone on to. */
    readonly onBegun: (slug: string) => void;
  },
) {
  const words = useFrontWords().make;
  const { client, keeper, go } = props;
  const { busy, error, code, act } = useAction();
  // What a new host is made of comes with the list, the one read that says it.
  const read = useCallback((signal: AbortSignal) => client.workspaces({}, signal), [client]);
  const list = useRead(keeper, read);
  const from = useMemo(() => {
    const asked = new URLSearchParams(props.search);
    const of = (name: string) => asked.get(name) ?? undefined;
    return {
      goesOnWith: of("workspace"),
      slug: of("slug"),
      name: of("name"),
      host: of("host"),
    };
  }, [props.search]);
  const { goesOnWith, slug } = from;
  /** Whether the one this page goes on with is still there, once it is half made no more. */
  const [there, setThere] = useState(false);
  const make = async (asked: OperatorNewWorkspace) => {
    try {
      return await client.make(asked);
    } catch (failure) {
      if (goesOnWith !== undefined && slug !== undefined) {
        const now = await client.workspace(slug).catch(() => undefined);
        setThere(now?.workspace.id === goesOnWith);
      }
      throw failure;
    }
  };
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
      </div>
      <Answered read={list}>
        {({ hostPattern }) => (
          <section className="sc-panel sc-panel-form" aria-label={words.title}>
            <NewWorkspaceForm
              hostPattern={hostPattern}
              from={from}
              busy={busy}
              error={error}
              onSubmit={(asked) =>
                void act(
                  () => make(asked),
                  ({ workspace }) => {
                    props.onBegun(workspace.slug);
                    go(FRONT_PAGES.operatorWorkspace(workspace.slug));
                  },
                )
              }
            >
              {code === "workspace.changed_meanwhile" &&
                (there && slug !== undefined ? (
                  <LinkButton href={FRONT_PAGES.operatorWorkspace(slug)}>{words.seeIt}</LinkButton>
                ) : (
                  <ToTheList />
                ))}
            </NewWorkspaceForm>
          </section>
        )}
      </Answered>
    </>
  );
}

/** What is said of a making as it goes from step to step, by the words whoever watches it reads. */
function stepSaid(
  title: string,
  steps: Readonly<Record<string, string>>,
  step: string | null,
): string {
  const at = step ?? MAKING_STEPS[0];
  return `${title}: ${Object.hasOwn(steps, at) ? steps[at] : at}`;
}

/** The numbers of one workspace: what it holds, its runners, and what goes wrong in it; of one that is closed, what it holds alone, since nothing goes on there. */
function Figures(props: OperatorPageProps & { readonly workspace: OperatorWorkspace }) {
  const { client, keeper, workspace } = props;
  const { slug } = workspace;
  const read = useCallback((signal: AbortSignal) => client.figures(slug, signal), [client, slug]);
  const figures = useRead(keeper, read);
  return (
    <Answered read={figures}>
      {(value) => (
        <>
          <OperatorUsage workspace={workspace} figures={value} />
          {workspace.closed === null && (
            <>
              <OperatorTroubles figures={value} />
              <OperatorRunners figures={value} />
            </>
          )}
        </>
      )}
    </Answered>
  );
}

function WorkspacePage(
  props: OperatorPageProps & {
    readonly slug: string;
    /** Whether it was gone on to from the form that began it. */
    readonly begun: boolean;
    /** Told that it is gone, as the list is gone on to. */
    readonly onGone: (slug: string) => void;
  },
) {
  const front = useFrontWords();
  const words = front.one;
  const { client, keeper, slug } = props;
  const read = useCallback((signal: AbortSignal) => client.workspace(slug, signal), [client, slug]);
  const one = useRead(keeper, read);
  const readActs = useCallback(
    (signal: AbortSignal) => client.record({ workspace: slug }, signal),
    [client, slug],
  );
  const record = useRead(keeper, readActs);
  const limits = useAction();
  const name = useAction();
  const host = useAction();
  const administrator = useAction();
  const standing = useAction();
  const closing = useAction();
  const [done, setDone] = useState<{ readonly of: string; readonly said: string }>();
  /** What the last change said once it was done, for as long as none after it in its form failed. */
  const saidOf = (form: string, error: string | undefined): string | undefined =>
    done?.of === form && error === undefined ? done.said : undefined;
  const { again } = one;
  const making = one.value?.workspace.making ?? null;
  const removing = one.value?.workspace.removing ?? null;
  // A deletion that stopped is gone on with at the server, where this page hears nothing of it.
  const goesOn = (making !== null && !making.stopped) || removing !== null;
  useEffect(() => {
    if (!goesOn) {
      return;
    }
    const looking = setInterval(again, MAKING_LOOK_MS);
    return () => clearInterval(looking);
  }, [goesOn, again]);
  // One that was being taken away and is not there any more is gone: the list is what is left.
  const wasGoing = useRef(false);
  const gone = saysGone(one.failed);
  const { go, onGone } = props;
  /** Runs a change of one of the forms. Where it is refused the workspace is read again, since it may be another by now than the page shows. */
  const change = <T,>(
    form: ReturnType<typeof useAction>,
    work: () => Promise<T>,
    then?: (answer: T) => void,
  ): void =>
    void form.act(work, then).then((went) => {
      if (!went) {
        again();
      }
    });
  const stand = (
    form: ReturnType<typeof useAction>,
    workspace: OperatorWorkspace,
    asked: OperatorStanding["state"],
  ): void =>
    change(
      form,
      () => client.setStanding(workspace, asked),
      () => setDone({ of: "standing", said: front.state[asked] }),
    );
  useEffect(() => {
    if (removing !== null) {
      wasGoing.current = true;
    }
    if (gone && wasGoing.current) {
      onGone(slug);
      go(FRONT_PAGES.operator);
    }
  }, [removing, gone, go, onGone, slug]);
  // Somebody saw it being made, and is told once it is.
  const [watched, setWatched] = useState(false);
  if (making !== null && !watched) {
    setWatched(true);
  }
  const state = one.value?.workspace.state;
  const heading = useHeadingOf(state, props.begun ? "asked for" : undefined);
  /** Where it stands, as far as this page changed it: what stopped is said by its own alert. */
  const now = (): string => {
    if (making !== null) {
      const { title, steps } = words.making;
      return making.stopped ? "" : stepSaid(title, steps, making.step);
    }
    if (removing !== null) {
      return removing.stopped ? "" : words.deletion.going;
    }
    return watched && state === "active"
      ? front.invited.ready.title(one.value?.workspace.name ?? slug)
      : (saidOf("standing", standing.error) ?? "");
  };
  if (gone && one.value === undefined) {
    return <OnlyThis title={front.nothingHere.title} action={<ToTheList />} />;
  }
  return (
    <Answered read={one} said={now()}>
      {({ workspace, sets }) => {
        const { state } = workspace;
        const served = state === "active" || state === "suspended";
        const kept = served || state === "closed";
        // Beside the button that changed it, where one did; else at the head of the page.
        const byStanding = done?.of === "standing";
        return (
          <>
            <p className="sc-doc-crumbs">
              <a href={FRONT_PAGES.operator}>{words.back}</a>
            </p>
            <div className="sc-page-head">
              <div className="sc-page-heading">
                <h1
                  ref={served && !byStanding ? heading : undefined}
                  tabIndex={-1}
                  className="sc-page-title"
                >
                  {workspace.name}
                </h1>
                <StandingBadge workspace={workspace} />
              </div>
              {served && (
                <div className="sc-page-actions">
                  <LinkButton href={workspace.url}>{words.open}</LinkButton>
                </div>
              )}
            </div>
            {/* What was typed for one workspace is not left standing for the next of its short name. */}
            <div key={workspace.id} className="sc-operator-panes">
              {workspace.making !== null && (
                <MakingSteps
                  heading={heading}
                  making={workspace.making}
                  stopped={workspace.making.invited ? words.making.stoppedInvited : undefined}
                  goOn={
                    <LinkButton
                      variant="primary"
                      href={`${FRONT_PAGES.operatorNew}?${new URLSearchParams({
                        workspace: workspace.id,
                        slug: workspace.slug,
                        name: workspace.name,
                        host: workspace.host,
                      })}`}
                    >
                      {words.making.goOn}
                    </LinkButton>
                  }
                />
              )}
              {workspace.takingIn !== null && <TakingIn words={workspace.takingIn} />}
              {workspace.removing !== null && (
                <DeletionUnderWay heading={heading} slug={slug} removing={workspace.removing} />
              )}
              <OperatorFacts workspace={workspace} />
              {kept && <Figures {...props} workspace={workspace} />}
              {served && (
                <LimitsForm
                  workspace={workspace}
                  sets={sets}
                  busy={limits.busy}
                  error={limits.error}
                  saved={saidOf("limits", limits.error) !== undefined}
                  onSubmit={(asked, took) =>
                    change(
                      limits,
                      () => client.setLimits(workspace, asked),
                      (answer) => {
                        setDone({ of: "limits", said: words.limits.saved });
                        took(answer.workspace.limits);
                      },
                    )
                  }
                />
              )}
              {workspace.state === "active" && (
                <OneWordForm
                  title={words.administrator.title}
                  body={words.administrator.body}
                  label={words.administrator.login}
                  submit={words.administrator.submit}
                  atMost={MAX_LOGIN_LENGTH}
                  busy={administrator.busy}
                  error={administrator.error}
                  done={saidOf("administrator", administrator.error)}
                  onSubmit={(login) =>
                    change(
                      administrator,
                      () => client.nameAdministrator(workspace, login),
                      () => setDone({ of: "administrator", said: words.administrator.done(login) }),
                    )
                  }
                />
              )}
              {served && (
                <OneWordForm
                  title={words.name.title}
                  body={words.name.body}
                  label={words.name.name}
                  submit={words.name.submit}
                  placeholder={workspace.name}
                  atMost={100}
                  busy={name.busy}
                  error={name.error}
                  done={saidOf("name", name.error)}
                  onSubmit={(typed) =>
                    change(
                      name,
                      () => client.setName(workspace, typed),
                      () => setDone({ of: "name", said: words.name.done }),
                    )
                  }
                />
              )}
              {served && (
                <OneWordForm
                  title={words.host.title}
                  body={words.host.body}
                  label={words.host.host}
                  submit={words.host.submit}
                  placeholder={workspace.host}
                  atMost={253}
                  busy={host.busy}
                  error={host.error}
                  done={saidOf("host", host.error)}
                  onSubmit={(typed) =>
                    change(
                      host,
                      () => client.setHost(workspace, typed),
                      () => setDone({ of: "host", said: words.host.done }),
                    )
                  }
                />
              )}
              {(state === "active" || state === "suspended" || state === "closed") && (
                <StandingPane
                  name={workspace.name}
                  heading={byStanding || state === "closed" ? heading : undefined}
                  state={state}
                  busy={standing.busy}
                  error={standing.error}
                  onSubmit={(asked) => stand(standing, workspace, asked)}
                />
              )}
              {served && (
                <ClosingForm
                  slug={slug}
                  busy={closing.busy}
                  error={closing.error}
                  onSubmit={() => stand(closing, workspace, "closed")}
                />
              )}
              {(workspace.closed !== null || workspace.making?.stopped === true) && (
                <DeletionPane workspace={workspace} />
              )}
              <Pane
                title={words.record.title}
                end={
                  <a href={`${FRONT_PAGES.operatorRecord}?workspace=${encodeURIComponent(slug)}`}>
                    {words.record.all}
                  </a>
                }
              >
                <Answered read={record}>
                  {({ items }) => <OperatorRecordRows acts={items.slice(0, ACTS_SHOWN)} />}
                </Answered>
              </Pane>
            </div>
          </>
        );
      }}
    </Answered>
  );
}

function RecordPage(props: OperatorPageProps & { readonly search: string }) {
  const words = useFrontWords().record;
  const { client, keeper } = props;
  const workspace = new URLSearchParams(props.search).get("workspace") ?? undefined;
  const read = useCallback(
    (signal: AbortSignal) => client.record({ workspace }, signal),
    [client, workspace],
  );
  const first = useRead(keeper, read);
  const { busy, error, act } = useAction();
  const { run, more } = useRun<OperatorAct, OperatorRecord>(first.value);
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
      </div>
      <p className="sc-lead">
        {words.lead}
        {workspace !== undefined && ` ${words.of(workspace)}`}
      </p>
      <Answered read={first}>
        {(newest) => {
          const { items, last } = run ?? { items: newest.items, last: newest };
          return (
            <div className="sc-operator-panes">
              <OperatorRecordRows
                acts={items}
                hrefOf={workspace === undefined ? FRONT_PAGES.operatorWorkspace : undefined}
              />
              {error !== undefined && <Callout tone="danger">{error}</Callout>}
              <ShowMore
                rest={last.next === null ? 0 : undefined}
                busy={busy}
                onMore={() =>
                  void act(() => client.record({ workspace, before: last.next ?? undefined }), more)
                }
              />
            </div>
          );
        }}
      </Answered>
    </>
  );
}

/** Who may make a workspace: the links an operator handed out, and the making of one. */
function InvitationsPage(props: OperatorPageProps) {
  const words = useFrontWords().invite;
  const { client, keeper } = props;
  const [pages, setPages] = useState(1);
  const read = useCallback(
    async (signal: AbortSignal) => ({ ...(await client.invitations(pages, signal)), pages }),
    [client, pages],
  );
  const list = useRead(keeper, read);
  const making = useAction();
  const taking = useAction();
  const [made, setMade] = useState<OperatorMadeInvitation>();
  const named = useInvitationNamed();
  /** The one that was taken back here, as it was answered: its row may be on a later page by now. */
  const [taken, setTaken] = useState<OperatorInvitation>();
  const stands = list.value?.items.some(
    ({ id, standing }) => id === taken?.id && standing === "open",
  );
  // The focus is on the button that was pressed until the list was read again without it.
  const heading = useHeadingOf(stands === false ? taken?.id : undefined, "none");
  const { again } = list;
  const takeBack = (one: OperatorInvitation): void => {
    // What is said of the one before goes first, so that the next is said anew.
    setTaken(undefined);
    void taking
      .act(
        () => client.takeBack(one.id),
        () => setTaken(one),
      )
      .then((went) => {
        // Where it is not taken back the list says what became of it.
        if (!went) {
          again();
        }
      });
  };
  /** Whether the one just made opens for nobody any more, as was answered here or its row says. */
  const over =
    made !== undefined &&
    (made.invitation.id === taken?.id ||
      list.value?.items.some(
        ({ id, standing }) => id === made.invitation.id && standing !== "open",
      ));
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
      </div>
      <p className="sc-lead">{words.lead}</p>
      <Answered read={list}>
        {({ items, next, sets, possible, pages: shown }) => (
          <div className="sc-operator-panes">
            {possible ? (
              <InviteForm
                sets={sets}
                busy={making.busy}
                error={making.error}
                made={made}
                over={over}
                onSubmit={(asked) => void making.act(() => client.invite(asked), setMade)}
              />
            ) : (
              <Callout tone="warning" title={words.impossible.title}>
                {words.impossible.body}
              </Callout>
            )}
            <Pane title={words.list} heading={heading}>
              <div role="status">
                {taken !== undefined && (
                  <Callout inRegion>{words.takenBack(...named(taken))}</Callout>
                )}
              </div>
              {taking.error !== undefined && <Callout tone="danger">{taking.error}</Callout>}
              <InvitationRows
                items={items}
                hrefOf={FRONT_PAGES.operatorWorkspace}
                busy={taking.busy}
                onTakeBack={takeBack}
              />
              <ShowMore
                rest={next === null ? 0 : undefined}
                busy={shown !== pages && list.failed === undefined}
                onMore={() => setPages(shown + 1)}
              />
            </Pane>
          </div>
        )}
      </Answered>
    </>
  );
}

/** Where somebody says who they are: in place of a page that is theirs, while nobody has. */
function SignInFirst(props: {
  readonly me: FrontMe;
  readonly brand: Brand | undefined;
  readonly search: string;
  readonly title: string;
  readonly lead: string;
  readonly reason: FrontSignIn;
  /** The invitation they came with, which they come back to. */
  readonly code?: string | undefined;
  readonly heading: RefObject<HTMLHeadingElement | null>;
}) {
  const words = useFrontWords().signIn;
  const failure = signInFailureOf(props.search);
  return (
    <SignInPane brand={props.brand} title={props.title} lead={props.lead} heading={props.heading}>
      {failure !== undefined && (
        <Callout tone={failure === "refused" ? "warning" : "info"}>
          {words.failure[failure]}
        </Callout>
      )}
      {props.me.signIn.length === 0 ? (
        <Callout tone="warning">{words.none}</Callout>
      ) : (
        <SignInWays
          ways={props.me.signIn.map(({ key, label }) => ({
            key,
            href: frontLoginPath(key, props.reason, props.code),
            label: words.with(label),
            going: words.going(label),
          }))}
        />
      )}
    </SignInPane>
  );
}

/** What the pages of a visitor are given: the client, and who the provider said they are. */
interface VisitorPageProps {
  readonly client: FrontClient;
  readonly keeper: Keeper;
  readonly brand: Brand | undefined;
  readonly login: string;
  /** Has the front door forget them, to sign in with another account. */
  readonly onLeave: () => void;
}

/** The workspaces of whoever is there, each a link to its own sign-in. */
function MinePage(props: VisitorPageProps) {
  const words = useFrontWords().mine;
  const { client } = props;
  const read = useCallback((signal: AbortSignal) => client.mine(signal), [client]);
  const list = useRead(props.keeper, read);
  return (
    <SignInPane brand={props.brand} title={words.title} lead={words.as(props.login)}>
      <Answered read={list}>
        {({ workspaces }) =>
          workspaces.length === 0 ? (
            <EmptyState title={words.none.title} body={words.none.body} />
          ) : (
            <WorkspaceLinks workspaces={workspaces} />
          )
        }
      </Answered>
      <Button variant="ghost" onClick={props.onLeave}>
        {words.another}
      </Button>
    </SignInPane>
  );
}

/** The making of a workspace by an invitation: the form, the steps while it is made, and the way in once it is. */
function InvitedPage(props: VisitorPageProps & { readonly code: string }) {
  const front = useFrontWords();
  const words = front.invited;
  const { client, code, login } = props;
  const read = useCallback(
    (signal: AbortSignal) => client.invitation(code, signal),
    [client, code],
  );
  const opened = useRead(props.keeper, read);
  const { busy, error, act } = useAction();
  const { again } = opened;
  const making = opened.value?.workspace?.making ?? null;
  const goesOn = making !== null && !making.stopped;
  useEffect(() => {
    if (!goesOn) {
      return;
    }
    const looking = setInterval(again, MAKING_LOOK_MS);
    return () => clearInterval(looking);
  }, [goesOn, again]);
  const make = (asked: Omit<FrontNewWorkspace, "code">) =>
    void act(() => client.makeMine({ code, ...asked }));
  const made = opened.value?.workspace ?? null;
  const gone = saysGone(opened.failed) || made?.state === "deleting";
  const heading = useHeadingOf(
    gone
      ? "gone"
      : opened.value === undefined
        ? undefined
        : made === null
          ? "form"
          : made.making === null
            ? "ready"
            : "making",
  );
  if (gone) {
    return (
      <SignInPane
        brand={props.brand}
        title={words.unknown.title}
        lead={words.unknown.body(login)}
        heading={heading}
      >
        <Button onClick={props.onLeave}>{front.mine.another}</Button>
        <ToTheirs />
      </SignInPane>
    );
  }
  const formOf = (invitation: FrontInvitation): ReactNode => (
    <section className="sc-panel sc-panel-form sc-front-visit" aria-label={words.title}>
      <h1 className="sc-page-title">{words.title}</h1>
      <p className="sc-lead">{words.lead(login)}</p>
      <InvitedForm hostPattern={invitation.hostPattern} busy={busy} error={error} onSubmit={make} />
    </section>
  );
  /** The step under way and the end; what stopped is said by its own alert. */
  const said =
    made === null || making?.stopped === true
      ? ""
      : making === null
        ? words.ready.title(made.name)
        : stepSaid(front.one.making.title, words.steps, making.step);
  return (
    <Answered read={opened} said={said}>
      {(invitation) =>
        made === null ? (
          formOf(invitation)
        ) : made.making === null ? (
          <SignInPane
            brand={props.brand}
            title={words.ready.title(made.name)}
            lead={words.ready.body}
            heading={heading}
          >
            <p className="sc-note">{made.host}</p>
            <LinkButton href={made.url} variant="primary">
              {words.ready.open}
            </LinkButton>
          </SignInPane>
        ) : (
          <div className="sc-operator-panes sc-front-visit">
            <h1 ref={heading} tabIndex={-1} className="sc-page-title">
              {made.name}
            </h1>
            {error !== undefined && <Callout tone="danger">{error}</Callout>}
            <MakingSteps
              making={made.making}
              steps={words.steps}
              stopped={words.stopped}
              goOn={
                <Button variant="primary" disabled={busy} onClick={() => make({})}>
                  {front.one.making.goOn}
                </Button>
              }
            />
          </div>
        )
      }
    </Answered>
  );
}

/**
 * What the address is where it is a workspace's that does not answer: the server shows this page
 * there in place of its refusal, which the first read of the page then says. Nothing at the
 * front door's own address, where that read is answered.
 */
function awayOf(failed: unknown): "nowhere" | "shortly" | "closed" | undefined {
  if (!(failed instanceof ApiError)) {
    return undefined;
  }
  if (failed.code === "workspace.closed") {
    return "closed";
  }
  return failed.status === 404 ? "nowhere" : failed.status === 503 ? "shortly" : undefined;
}

/** What this address is, for whoever comes to it. */
function RootPage(props: {
  readonly me: FrontMe;
  readonly brand: Brand | undefined;
  readonly search: string;
}) {
  const words = useFrontWords();
  const failure = signInFailureOf(props.search);
  return (
    <SignInPane brand={props.brand} title={words.root.title} lead={words.root.lead}>
      {failure !== undefined && <Callout>{words.signIn.failure[failure]}</Callout>}
      <LinkButton href={FRONT_PAGES.workspaces} variant="primary">
        {words.root.mine}
      </LinkButton>
      {props.me.operator !== null && (
        <LinkButton href={FRONT_PAGES.operator}>{words.root.operate}</LinkButton>
      )}
    </SignInPane>
  );
}

/** What every page is drawn with: the client and what keeps its answers, made once with the pages. */
interface Drawn {
  readonly brand: Brand | undefined;
  readonly client: FrontClient;
  readonly keeper: Keeper;
  /** Told that a request was answered as nobody's: whoever was signed in is so no more. */
  readonly nobody: { told: () => void };
}

/** What the browser's tab says of a page beside the pages' own name. */
function titleOf(route: FrontRoute, words: ReturnType<typeof useFrontWords>): string | undefined {
  switch (route.name) {
    case "mine":
      return words.mine.title;
    case "invited":
      return words.invited.title;
    case "new":
      return words.make.title;
    case "invitations":
      return words.invite.title;
    case "record":
      return words.record.title;
    case "workspace":
      return route.slug;
    case "nothing":
      return words.nothingHere.title;
    default:
      return undefined;
  }
}

function Pages(props: Drawn) {
  const { brand, client, keeper, nobody } = props;
  const { location, visit, navigation } = useNavigation(undefined);
  useFollowLinks(navigation, isFrontPage);
  const words = useFrontWords();
  const { common } = useWords();
  const route = matchFrontPage(location.pathname);
  const readMe = useCallback((signal: AbortSignal) => client.me(signal), [client]);
  const me = useRead(keeper, readMe);
  const { again } = me;
  useEffect(() => {
    nobody.told = again;
    return () => {
      nobody.told = () => undefined;
    };
  }, [again, nobody]);
  const page = { client, keeper, go: navigation.go };
  const visiting = {
    client,
    keeper,
    brand,
    onLeave: () => void client.leave().then(again, again),
  };
  const operator = me.value?.operator ?? null;
  /** Whoever the page is for: the operator, or whoever the provider said is here. */
  const theirs = route.name === "mine" || route.name === "invited" ? "visitor" : "operator";
  const signIn = useHeadingOf(
    me.value === undefined ? undefined : me.value[theirs] === null ? "sign in" : "in",
  );
  /** The workspace the form of a new one began, and what became of one that was taken away. */
  const [begun, setBegun] = useState<string>();
  const [ended, setEnded] = useState<string>();
  const onGone = useCallback((slug: string) => setEnded(words.one.deletion.done(slug)), [words]);
  const nav: readonly NavItem[] = [
    {
      href: FRONT_PAGES.operator,
      label: words.tabs.workspaces,
      current: route.name !== "record" && route.name !== "invitations",
    },
    {
      href: FRONT_PAGES.operatorInvitations,
      label: words.tabs.invitations,
      current: route.name === "invitations",
    },
    {
      href: FRONT_PAGES.operatorRecord,
      label: words.tabs.record,
      current: route.name === "record",
    },
  ];
  const away = awayOf(me.failed);
  // A workspace that could not be reached and now answers, with a page of its own or that it has
  // nothing at this path, which is the front door's: the browser goes to it.
  const waited = useRef(false);
  const status = me.failed instanceof ApiError ? me.failed.status : undefined;
  useEffect(() => {
    if (status === 503) {
      waited.current = true;
    } else if (waited.current && (status === 200 || status === 404)) {
      window.location.reload();
    }
  }, [status]);
  const here = away === undefined ? titleOf(route, words) : words.away[away].title;
  const tab = tabTitle([here, words.title]);
  useEffect(() => {
    document.title = tab;
  }, [tab]);
  const address = `${location.pathname}${location.search}`;

  let content: ReactNode;
  if (away !== undefined) {
    content = (
      <Ground>
        <OnlyThis
          title={words.away[away].title}
          body={words.away[away].body}
          action={
            <>
              {away === "shortly" && <Button onClick={again}>{common.tryAgain}</Button>}
              {me.failed instanceof AnsweredInPlaceError && (
                <ToTheirs href={me.failed.workspacesUrl} />
              )}
            </>
          }
        />
      </Ground>
    );
  } else if (me.value === undefined) {
    content = (
      <Ground>
        {me.failed === undefined ? (
          <Spinner label={common.loading} />
        ) : (
          <Callout
            tone="danger"
            title={words.couldNotReach}
            action={<Button onClick={again}>{common.tryAgain}</Button>}
          />
        )}
      </Ground>
    );
  } else if (route.name === "nothing") {
    content = (
      <Ground>
        <OnlyThis
          title={words.nothingHere.title}
          body={words.nothingHere.body}
          action={
            operator !== null && location.pathname.startsWith(`${FRONT_PAGES.operator}/`) ? (
              <ToTheList />
            ) : (
              <ToTheirs />
            )
          }
        />
      </Ground>
    );
  } else if (route.name === "root") {
    content = (
      <Ground>
        <RootPage me={me.value} brand={brand} search={location.search} />
      </Ground>
    );
  } else if (route.name === "mine" || route.name === "invited") {
    const code = new URLSearchParams(location.search).get(INVITATION_PARAM) ?? "";
    const { visitor } = me.value;
    content = (
      <Ground>
        {route.name === "invited" && !INVITATION_CODE.test(code) ? (
          <OnlyThis
            title={words.invited.noCode.title}
            body={words.invited.noCode.body}
            action={<ToTheirs />}
          />
        ) : visitor === null ? (
          <SignInFirst
            heading={signIn}
            me={me.value}
            brand={brand}
            search={location.search}
            {...(route.name === "mine"
              ? { title: words.mine.title, lead: words.mine.signIn, reason: "workspaces" as const }
              : {
                  title: words.invited.title,
                  lead: words.invited.signIn,
                  reason: "invitation" as const,
                  code,
                })}
          />
        ) : route.name === "mine" ? (
          <MinePage key={visitor.login} {...visiting} login={visitor.login} />
        ) : (
          <InvitedPage
            key={`${visitor.login} ${code}`}
            {...visiting}
            login={visitor.login}
            code={code}
          />
        )}
      </Ground>
    );
  } else if (operator === null) {
    content = (
      <Ground>
        <SignInFirst
          heading={signIn}
          me={me.value}
          brand={brand}
          search={location.search}
          title={words.signIn.title}
          lead={words.signIn.lead}
          reason="operator"
        />
      </Ground>
    );
  } else {
    content = (
      <Shell
        title={words.title}
        brand={brand}
        nav={nav}
        person={headPersonOf(operator.login)}
        onNavigate={(href) => navigation.go(href)}
        onSignOut={() => void client.signOut().then(again, again)}
      >
        <Said>{ended}</Said>
        <PageBoundary address={address}>
          {route.name === "operator" ? (
            <WorkspacesPage {...page} search={location.search} />
          ) : route.name === "new" ? (
            <NewWorkspacePage
              key={location.search}
              {...page}
              search={location.search}
              onBegun={setBegun}
            />
          ) : route.name === "invitations" ? (
            <InvitationsPage {...page} />
          ) : route.name === "record" ? (
            <RecordPage key={location.search} {...page} search={location.search} />
          ) : (
            <WorkspacePage
              key={route.slug}
              {...page}
              slug={route.slug}
              begun={route.slug === begun}
              onGone={onGone}
            />
          )}
        </PageBoundary>
      </Shell>
    );
  }
  return (
    <AddressContext.Provider value={address}>
      <VisitContext.Provider value={visit}>{content}</VisitContext.Provider>
    </AddressContext.Provider>
  );
}

function FrontDoorApp(props: Drawn) {
  const pack = useMemo(
    () =>
      browserPack(typeof navigator === "undefined" ? [] : navigator.languages, DEFAULT_LANGUAGES) ??
      ENGLISH,
    [],
  );
  useEffect(() => {
    document.documentElement.lang = pack.tag;
  }, [pack.tag]);
  return (
    <LanguageContext.Provider value={pack}>
      <Pages {...props} />
    </LanguageContext.Provider>
  );
}

/** Renders the front door's pages into `container`. Returns the way to take them down again. */
export function mountFrontDoorPages(
  container: Element,
  config: FrontDoorPagesConfig = {},
): () => void {
  const keeper = createKeeper();
  const nobody = { told: (): void => undefined };
  const client = createFrontClient({
    fetch: config.fetch,
    refused: () => nobody.told(),
    wrote: (path) => keeper.wrote({ path }),
  });
  const root: Root = createRoot(container);
  root.render(
    <StrictMode>
      <ScreenBoundary languages={DEFAULT_LANGUAGES}>
        <FrontDoorApp brand={config.brand} client={client} keeper={keeper} nobody={nobody} />
      </ScreenBoundary>
    </StrictMode>,
  );
  return () => root.unmount();
}
