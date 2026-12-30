import { type ReactNode, StrictMode, useCallback, useEffect, useMemo, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { RestPerson } from "./api.js";
import {
  LimitsForm,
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
} from "./components/operator.js";
import { PageBoundary, ScreenBoundary } from "./components/page-boundary.js";
import { Pager, ShowMore } from "./components/paged.js";
import { type Brand, Ground, type NavItem, Shell } from "./components/shell.js";
import { SignInPane, SignInWays } from "./components/sign-in.js";
import { Button, Callout, EmptyState, LinkButton, Spinner } from "./components/ui.js";
import { createFrontClient, type FrontClient } from "./front-client.js";
import {
  FRONT_PAGES,
  type FrontMe,
  frontLoginPath,
  type OperatorAct,
  type OperatorFigures,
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
  | { readonly name: "operator" }
  | { readonly name: "new" }
  | { readonly name: "record" }
  | { readonly name: "workspace"; readonly slug: string }
  | { readonly name: "nothing" };

/** Which page an address of the front door is. */
export function matchFrontPage(pathname: string): FrontRoute {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (path === FRONT_PAGES.root) {
    return { name: "root" };
  }
  if (path === FRONT_PAGES.operator) {
    return { name: "operator" };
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

/** A read on its way, or one that failed with the way to try again; what it answered, once it did. */
function Answered<T>(props: {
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
    <EmptyState title={words.nothingHere.title} />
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

function NewWorkspacePage(props: OperatorPageProps & { readonly search: string }) {
  const words = useFrontWords().make;
  const { client, keeper, go } = props;
  const { busy, error, act } = useAction();
  // What a new host is made of comes with the list, the one read that says it.
  const read = useCallback((signal: AbortSignal) => client.workspaces({}, signal), [client]);
  const list = useRead(keeper, read);
  const from = useMemo(() => {
    const asked = new URLSearchParams(props.search);
    const of = (name: string) => asked.get(name) ?? undefined;
    return { slug: of("slug"), name: of("name"), host: of("host") };
  }, [props.search]);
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
                  () => client.make(asked),
                  ({ workspace }) => go(FRONT_PAGES.operatorWorkspace(workspace.slug)),
                )
              }
            />
          </section>
        )}
      </Answered>
    </>
  );
}

/** The numbers of one workspace: what it holds, its runners, and what goes wrong in it. */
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
          <OperatorTroubles figures={value} />
          <OperatorRunners figures={value} />
        </>
      )}
    </Answered>
  );
}

function WorkspacePage(props: OperatorPageProps & { readonly slug: string }) {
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
  const host = useAction();
  const administrator = useAction();
  const [done, setDone] = useState<{ readonly of: string; readonly said: string }>();
  const { again } = one;
  const making = one.value?.workspace.making ?? null;
  const goesOn = making !== null && !making.stopped;
  useEffect(() => {
    if (!goesOn) {
      return;
    }
    const looking = setInterval(again, MAKING_LOOK_MS);
    return () => clearInterval(looking);
  }, [goesOn, again]);
  return (
    <Answered read={one}>
      {({ workspace, sets }) => {
        const served = workspace.state === "active" || workspace.state === "suspended";
        return (
          <>
            <p className="sc-doc-crumbs">
              <a href={FRONT_PAGES.operator}>{words.back}</a>
            </p>
            <div className="sc-page-head">
              <div className="sc-page-heading">
                <h1 className="sc-page-title">{workspace.name}</h1>
                <StandingBadge workspace={workspace} />
              </div>
              {served && (
                <div className="sc-page-actions">
                  <LinkButton href={workspace.url}>{words.open}</LinkButton>
                </div>
              )}
            </div>
            <div className="sc-operator-panes">
              {workspace.making !== null && (
                <MakingSteps
                  making={workspace.making}
                  goOnHref={`${FRONT_PAGES.operatorNew}?${new URLSearchParams({
                    slug: workspace.slug,
                    name: workspace.name,
                    host: workspace.host,
                  })}`}
                />
              )}
              <OperatorFacts workspace={workspace} />
              {served && <Figures {...props} workspace={workspace} />}
              {served && (
                <LimitsForm
                  workspace={workspace}
                  sets={sets}
                  busy={limits.busy}
                  error={limits.error}
                  saved={done?.of === "limits" && limits.error === undefined}
                  onSubmit={(asked) =>
                    void limits.act(
                      () => client.setLimits(slug, asked),
                      () => setDone({ of: "limits", said: words.limits.saved }),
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
                  done={done?.of === "administrator" ? done.said : undefined}
                  onSubmit={(login) =>
                    void administrator.act(
                      () => client.nameAdministrator(slug, login),
                      () => setDone({ of: "administrator", said: words.administrator.done(login) }),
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
                  done={done?.of === "host" ? done.said : undefined}
                  onSubmit={(typed) =>
                    void host.act(
                      () => client.setHost(slug, typed),
                      () => setDone({ of: "host", said: words.host.done }),
                    )
                  }
                />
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
  const [more, setMore] = useState<{
    readonly items: readonly OperatorAct[];
    readonly next: string | null;
  }>();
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
        {({ items, next }) => {
          const left = more === undefined ? next : more.next;
          return (
            <div className="sc-operator-panes">
              <OperatorRecordRows
                acts={[...items, ...(more?.items ?? [])]}
                hrefOf={workspace === undefined ? FRONT_PAGES.operatorWorkspace : undefined}
              />
              {error !== undefined && <Callout tone="danger">{error}</Callout>}
              <ShowMore
                rest={left === null ? 0 : undefined}
                busy={busy}
                onMore={() =>
                  void act(
                    () => client.record({ workspace, before: left ?? undefined }),
                    (page) =>
                      setMore((last) => ({
                        items: [...(last?.items ?? []), ...page.items],
                        next: page.next,
                      })),
                  )
                }
              />
            </div>
          );
        }}
      </Answered>
    </>
  );
}

/** Where an operator signs in: in place of each of their pages while nobody has. */
function OperatorSignIn(props: {
  readonly me: FrontMe;
  readonly brand: Brand | undefined;
  readonly search: string;
}) {
  const words = useFrontWords().signIn;
  const failure = signInFailureOf(props.search);
  return (
    <SignInPane brand={props.brand} title={words.title} lead={words.lead}>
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
            href: frontLoginPath(key, "operator"),
            label: words.with(label),
            going: words.going(label),
          }))}
        />
      )}
    </SignInPane>
  );
}

/** What this address is, for whoever comes to it. */
function RootPage(props: {
  readonly me: FrontMe | undefined;
  readonly brand: Brand | undefined;
  readonly search: string;
}) {
  const words = useFrontWords();
  const failure = signInFailureOf(props.search);
  return (
    <SignInPane brand={props.brand} title={words.root.title} lead={words.root.lead}>
      {failure !== undefined && <Callout>{words.signIn.failure[failure]}</Callout>}
      {props.me?.operator !== undefined && props.me.operator !== null && (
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
  const operator = me.value?.operator ?? null;
  const nav: readonly NavItem[] = [
    {
      href: FRONT_PAGES.operator,
      label: words.tabs.workspaces,
      current: route.name !== "record",
    },
    {
      href: FRONT_PAGES.operatorRecord,
      label: words.tabs.record,
      current: route.name === "record",
    },
  ];
  const here =
    route.name === "new"
      ? words.make.title
      : route.name === "record"
        ? words.record.title
        : route.name === "workspace"
          ? route.slug
          : route.name === "nothing"
            ? words.nothingHere.title
            : undefined;
  const tab = tabTitle([here, words.title]);
  useEffect(() => {
    document.title = tab;
  }, [tab]);
  const address = `${location.pathname}${location.search}`;

  let content: ReactNode;
  if (route.name === "nothing") {
    content = (
      <Ground>
        <EmptyState title={words.nothingHere.title} body={words.nothingHere.body} />
      </Ground>
    );
  } else if (route.name === "root") {
    content = (
      <Ground>
        <RootPage me={me.value} brand={brand} search={location.search} />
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
  } else if (operator === null) {
    content = (
      <Ground>
        <OperatorSignIn me={me.value} brand={brand} search={location.search} />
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
        <PageBoundary address={address}>
          {route.name === "operator" ? (
            <WorkspacesPage {...page} search={location.search} />
          ) : route.name === "new" ? (
            <NewWorkspacePage key={location.search} {...page} search={location.search} />
          ) : route.name === "record" ? (
            <RecordPage key={location.search} {...page} search={location.search} />
          ) : (
            <WorkspacePage key={route.slug} {...page} slug={route.slug} />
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
