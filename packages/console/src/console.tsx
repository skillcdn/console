import {
  type ComponentType,
  type ReactNode,
  StrictMode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createRoot, type Root } from "react-dom/client";
import { agentMachines, machinesWorthShowing } from "./agent-machines.js";
import { AgentPage, AgentsNeedingYou } from "./agent-page.js";
import {
  ApiError,
  type ConsoleClient,
  createClient,
  type FileUpload,
  OPEN_TASK_STATES,
  PROJECT_RULES_TEMPLATE,
  type RestAgent,
  type RestAgentProposal,
  type RestAnswerInput,
  type RestComment,
  type RestDecision,
  type RestDecisionInput,
  type RestDecisionPatch,
  type RestErased,
  type RestEvent,
  type RestGoalInput,
  type RestHome,
  type RestListing,
  type RestMe,
  type RestMember,
  type RestMemberDirectories,
  type RestMyDecisions,
  type RestNotices,
  type RestNotification,
  type RestNotificationSettings,
  type RestNotifications,
  type RestPackNote,
  type RestPackNotes,
  type RestPerson,
  type RestPlugin,
  type RestProject,
  type RestProjectInput,
  type RestProjectPatch,
  type RestProjectRules,
  type RestReachedDecision,
  type RestRules,
  type RestRun,
  type RestSessions,
  type RestTask,
  type RestTaskFollow,
  type RestTaskInput,
  type RestToken,
  type RestTokenCreated,
  type RestWorkBrief,
  type RestWorkspaceUsage,
  RULES_PATH,
  RULES_TITLE,
  type TaskState,
  unseenSince,
  type WeekStart,
} from "./api.js";
import { AVATAR_SETS, type AvatarSet } from "./avatar.js";
import { HostingSection } from "./components/agent-hosting.js";
import {
  AgentAccountCounts,
  AgentAccountForm,
  type AgentAccountFormProps,
  AgentAccountList,
  type AgentAccountListProps,
  AgentMachineList,
  agentAccountGroups,
} from "./components/agents.js";
import { Board, BoardFilters, type BoardProps, byDue, filterTasks } from "./components/board.js";
import { Calendar, type CalendarProps, Workload } from "./components/calendar.js";
import { CategoryList, type CategoryListProps } from "./components/categories.js";
import { saveLaid } from "./components/changed.js";
import { ConnectWords } from "./components/connect.js";
import { DecisionForm } from "./components/decision-form.js";
import {
  type DecisionAddressing,
  DecisionCard,
  DecisionList,
  type DecisionListProps,
} from "./components/decision-list.js";
import { DeskWords } from "./components/desk.js";
import { EventFeed, type EventFeedProps } from "./components/event-feed.js";
import { GoalForm, GoalList, type GoalListProps, GoalView, goalMonth } from "./components/goals.js";
import { HomeGrid, type HomeGridProps } from "./components/home.js";
import { MemberDirectories } from "./components/member-directory.js";
import {
  decisionsPageOf,
  MyDecisions,
  ReachedDecision,
  recordPageOf,
} from "./components/my-decisions.js";
import { NotificationSettings, NotificationsMenu } from "./components/notifications.js";
import { PackTokenWays } from "./components/pack-token.js";
import { PageBoundary, ScreenBoundary } from "./components/page-boundary.js";
import { PAGE_SIZE, RECORD_PAGE_SIZE, restOf, ShowMore, useMoreWords } from "./components/paged.js";
import {
  ErasedNote,
  ListingForm,
  PeopleList,
  type PeopleListProps,
  supervisedBy,
  TeamForm,
  TeamList,
  type TeamListProps,
} from "./components/people.js";
import { PluginFrame } from "./components/plugin-frame.js";
import {
  PluginNotices,
  type PluginNoticesProps,
  pluginNoticesToShow,
} from "./components/plugin-notices.js";
import { PluginSettingsList, PluginSettingsView } from "./components/plugin-settings.js";
import {
  MemberList,
  type MemberListProps,
  ProjectForm,
  ProjectMark,
} from "./components/projects.js";
import { type RemotePictureSrc, RemotePicturesContext } from "./components/remote-pictures.js";
import { GoalTimeline } from "./components/roadmap.js";
import { RulesForm, RulesView } from "./components/rules.js";
import { SessionList, type SessionListProps } from "./components/sessions.js";
import {
  type Brand,
  Ground,
  HeadNotice,
  type NavItem,
  Shell,
  type ShellProps,
} from "./components/shell.js";
import { SignIn, type SignInProps } from "./components/sign-in.js";
import {
  SkillKeeperLine,
  SkillList,
  type SkillListProps,
  SkillNoteList,
} from "./components/skills.js";
import { refusesReviewer, TaskForm } from "./components/task-form.js";
import { TaskList } from "./components/task-list.js";
import { TaskView, type TaskViewProps } from "./components/task-view.js";
import { NewToken, TokenForm, TokenList, type TokenListProps } from "./components/tokens.js";
import {
  AvatarSetsContext,
  Badge,
  Button,
  Callout,
  CategoryBadge,
  cx,
  EmptyState,
  LinkButton,
  PersonChip,
  personName,
  Spinner,
  StateBadge,
  Time,
} from "./components/ui.js";
import { WhatIsKept } from "./components/what-is-kept.js";
import { WorkList, type WorkListProps } from "./components/work.js";
import {
  peopleVisibilityOf,
  WorkspaceServicesForm,
  WorkspaceServicesView,
  WorkspaceSettingsForm,
  WorkspaceSettingsView,
  WorkspaceSkillsForm,
  WorkspaceUsageView,
  weekStartOf,
} from "./components/workspace.js";
import { ConnectPage } from "./connect-page.js";
import {
  type ConsoleActions,
  type ConsoleData,
  type KeptList,
  lastEventOf,
  useConsoleData,
} from "./data.js";
import { monthOf, today } from "./dates.js";
import { DocsPage, WriteRefused } from "./docs-page.js";
import { homeTiles } from "./home-tiles.js";
import {
  browserPack,
  chooseLanguage,
  DEFAULT_LANGUAGES,
  LanguageContext,
  type LanguagePack,
  type Messages,
  useLanguage,
  useWords,
} from "./i18n/index.js";
import { shownForReviewOf } from "./judge.js";
import { type Kept, keeperOf } from "./kept.js";
import { COUNT_LIMIT, ERASURE_WAIT_DAYS, LIST_LIMIT } from "./limits.js";
import { noticeOfAccount, noticeOfEvent, noticePage } from "./own-notices.js";
import { type PersonaName, proposeAgents } from "./persona.js";
import { pluginNavItems, pluginPagesAt, pluginWordOf } from "./plugin-nav.js";
import {
  type AgentsView,
  agentHref,
  agentsHref,
  agentWorkHref,
  boardHref,
  calendarHref,
  customPageHref,
  decisionHref,
  decisionsHref,
  docHref,
  type GoalTaskView,
  goalHref,
  matchRoute,
  myDecisionHref,
  type Navigation,
  newDecisionHref,
  newGoalHref,
  newTaskHref,
  PATHS,
  personAgentsHref,
  personWorkHref,
  pluginHref,
  pluginSettingsHref,
  projectHref,
  projectSettingsHref,
  type Route,
  roadmapHref,
  settingsHref,
  signInFailureOf,
  taskHref,
  withoutSignInParam,
  workHref,
} from "./router.js";
import { projectPath } from "./routes.js";
import { SetupPage } from "./setup-page.js";
import { currentTab, tabTitle } from "./tab-title.js";
import {
  type Act,
  AddressContext,
  errorWords,
  ofJobTitle,
  saysGone,
  useAction,
  VisitContext,
} from "./use-action.js";
import { useGlances } from "./use-glances.js";
import { useFollowLinks, useNavigation } from "./use-navigation.js";
import { goneFor, type Read, useRead } from "./use-read.js";

// The composition of the default console: the pages assembled from the components, with the
// places a team may replace named. The UI the image serves is this, with the default config.
// The front page is the projects; a project's pages are under its key, every form has an
// address, and the history is one entry per step (ADR-0010). The pages speak the person's
// language, from the packs the console is given (ADR-0012).

/** The components a custom console may replace, each with the props the default one takes. */
export interface ConsoleComponents {
  readonly Shell: ComponentType<ShellProps>;
  readonly Board: ComponentType<BoardProps>;
  readonly TaskView: ComponentType<TaskViewProps>;
  readonly DecisionList: ComponentType<DecisionListProps>;
  readonly EventFeed: ComponentType<EventFeedProps>;
  readonly SignIn: ComponentType<SignInProps>;
  readonly TokenList: ComponentType<TokenListProps>;
  readonly AgentAccountList: ComponentType<AgentAccountListProps>;
  readonly AgentAccountForm: ComponentType<AgentAccountFormProps>;
  readonly SessionList: ComponentType<SessionListProps>;
  readonly PeopleList: ComponentType<PeopleListProps>;
  readonly TeamList: ComponentType<TeamListProps>;
  readonly SkillList: ComponentType<SkillListProps>;
  readonly PluginNotices: ComponentType<PluginNoticesProps>;
  readonly HomeGrid: ComponentType<HomeGridProps>;
  readonly MemberList: ComponentType<MemberListProps>;
  readonly Calendar: ComponentType<CalendarProps>;
  readonly GoalList: ComponentType<GoalListProps>;
  readonly WorkList: ComponentType<WorkListProps>;
  readonly CategoryList: ComponentType<CategoryListProps>;
}

export const DEFAULT_COMPONENTS: ConsoleComponents = {
  Shell,
  Board,
  TaskView,
  DecisionList,
  EventFeed,
  SignIn,
  TokenList,
  AgentAccountList,
  AgentAccountForm,
  SessionList,
  PeopleList,
  TeamList,
  SkillList,
  PluginNotices,
  HomeGrid,
  MemberList,
  Calendar,
  GoalList,
  WorkList,
  CategoryList,
};

/**
 * A page a console adds of its own, shown as a tab beside the console's: on the workspace, or
 * on every project. The address is `/pages/<key>`, or `/projects/<project>/pages/<key>`.
 */
export interface CustomPage {
  /** What the address says, and what tells the page apart: lowercase letters, digits and hyphens. */
  readonly key: string;
  /** What the tab says: one word for every language, or a word by language tag, `en` standing in for a tag without one. */
  readonly label: string | Readonly<Record<string, string>>;
  /** Where the tab is: among the workspace's pages, or among each project's. */
  readonly level: "workspace" | "project";
  /** Whether the page takes the whole width of the window, as the board does. */
  readonly wide?: boolean | undefined;
  /** What the page shows, given what the default pages are given. */
  readonly render: (context: CustomPageContext) => ReactNode;
}

/** What a page of a console's own is given: the data the default pages read, and the means they use. */
export interface CustomPageContext {
  /** The workspace and, on a project, the project the page is on, kept current; with the actions. */
  readonly data: ConsoleData;
  /** The project the page is on, or nothing on the workspace. */
  readonly project: RestProject | undefined;
  /** The client, for what the data does not carry. */
  readonly client: ConsoleClient;
  readonly navigation: Navigation;
  /**
   * The query of the address the page is at, as the browser has it (`?view=figures`), or `""`:
   * how a page of one's own is shown is said by its address, as every page's is (ADR-0010).
   */
  readonly search: string;
  /** The words of the language the pages speak, and its tag. */
  readonly words: Messages;
  readonly language: string;
}

/** What the tab of a page of one's own says in a language: its word for the tag, for the language alone, for English, or the first it has. */
export function customPageLabel(page: CustomPage, tag: string): string {
  if (typeof page.label === "string") {
    return page.label;
  }
  const language = tag.split("-")[0] ?? tag;
  return (
    page.label[tag] ??
    page.label[language] ??
    page.label.en ??
    Object.values(page.label)[0] ??
    page.key
  );
}

export interface ConsoleConfig {
  /** The origin of the console's API. Left out, the page's own origin. */
  readonly baseUrl?: string | undefined;
  /** What the board is called before the server says; the server's name wins once it answers. */
  readonly title?: string | undefined;
  /** The components to use in place of the default ones. */
  readonly components?: Partial<ConsoleComponents> | undefined;
  /** The languages the pages speak, the first being the one spoken when nothing else decides; the package's when left out. */
  readonly languages?: readonly LanguagePack[] | undefined;
  /** The marks beside the name (ADR-0013); none shows the name alone. A custom console brings its own. */
  readonly brand?: Brand | undefined;
  /** The client to talk to the server with; made from `baseUrl` when left out. For tests. */
  readonly client?: ConsoleClient | undefined;
  /** Pages of the console's own, as tabs beside the default ones. */
  readonly pages?: readonly CustomPage[] | undefined;
  /**
   * What an agent account's persona is proposed and drawn from (ADR-0084), in place of the
   * package's: the names a new account is proposed, in each language, and the sets of shapes the
   * avatars are drawn from on this console's pages. A set keeps its version for good; a console
   * that brings shapes of its own gives them versions the package does not use.
   */
  readonly persona?:
    | {
        readonly names?: readonly PersonaName[] | undefined;
        readonly avatarSets?: readonly AvatarSet[] | undefined;
      }
    | undefined;
}

export interface ConsoleApp {
  /** The whole console as one component, for a custom page to place. */
  readonly App: ComponentType<{ readonly initialPath?: string | undefined }>;
  /** Renders the console into `container`. Returns the way to take it down again. */
  mount(container: Element): () => void;
}

/** The key of the project a route is on, or nothing. */
/** The files chosen or pasted on a page, as the client sends them: each by its name, its bytes and its type where the browser knows one. */
const uploadsOf = (files: readonly File[]): FileUpload[] =>
  files.map((file) => ({
    name: file.name,
    bytes: file,
    ...(file.type === "" ? {} : { contentType: file.type }),
  }));

/** Whether an address is one of these pages, which a link to it then opens in place. */
const isPage = (pathname: string, search: string): boolean =>
  matchRoute(pathname, search).name !== "not-found";

const projectOf = (route: Route): string | undefined =>
  "project" in route ? route.project : undefined;

/**
 * Whether the console holds a token rather than a browser's session: a person's own console,
 * served from their machine with what the command keeps (ADR-0014), a token or the command's own
 * session (ADR-0084), which is held to what a token may ask. The API says so with `me.agent`,
 * and with `me.session`.
 */
function holdsToken(data: ConsoleData): boolean {
  return data.me !== undefined && (data.me.agent !== null || data.me.session?.kind === "command");
}

/**
 * The language to keep for a person the pages see for the first time (ADR-0065): the one their
 * browser asks for, so that a plugin or an agent can write for them while they are away. Nothing
 * for a person who has a language, for nobody, and where the pages only fall back on a language.
 */
export function languageToKeep(
  me: RestMe | undefined,
  browser: readonly string[],
  packs: readonly LanguagePack[],
): string | undefined {
  return me?.person !== null && me?.person !== undefined && me.language === null
    ? browserPack(browser, packs)?.tag
    : undefined;
}

/**
 * The pages a console that holds a token does not offer: the tokens themselves, and the
 * approval of an agent's connection, which makes one; the browsers signed in; a person's own
 * doing on the console's own pages, signed in. Everything else a person may do, their agent may
 * (ADR-0021).
 */
export function onlyOnOwnPages(route: Route): boolean {
  return (
    route.name === "sessions" ||
    route.name === "new-token" ||
    route.name === "person-agents" ||
    route.name === "connect"
  );
}

function NotWithToken() {
  const words = useWords().common.notWithToken;
  return <EmptyState title={words.title} body={words.body} />;
}

export function ProjectsPage(props: {
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly client: ConsoleClient;
  readonly language: string;
  /** Whether the form for a new project is open: the page is at its address. */
  readonly making: boolean;
  /**
   * What broke or is about to end for the reader (ADR-0404); left out while it is asked for. The
   * page is drawn once it is known, since it stands over everything else of it, which would move
   * under the pointer as it came.
   */
  readonly notices: Read<RestNotices> | undefined;
}) {
  const words = useWords().projects;
  const homeWords = useWords().home;
  const loading = useWords().common.loading;
  const { data, components, navigation, client, language, notices } = props;
  const me = data.me;
  // The person arranges the page (ADR-0061): the projects and the widgets, tiles on one grid.
  const [arranging, setArranging] = useState(false);
  const { busy, error, act } = useAction();
  const href = (project: RestProject) => projectHref(project.key);
  const glances = useGlances(data.actions.keep, client);
  // What waits in each project is read with the projects, which the front page says it shows.
  const { shows } = data.actions;
  useEffect(() => shows("projects"), [shows]);
  // A project is made by an administrator (ADR-0045): a member sees the list alone, the form's
  // address included.
  const administrator = data.me?.person?.role === "admin";
  const making = props.making && administrator;
  // Whoever is in no project is told so (ADR-0348): over the tiles where the page has some, a
  // plugin's widgets, and in their place where it has none. An administrator sees every
  // project, so that none for one is none at all, and the way to make the first.
  const none = noProjectWords(words.empty, administrator);
  const tiles = homeShows(data.plugins, me?.home);
  if (notices === undefined) {
    return <Spinner label={loading} />;
  }
  return (
    <>
      {!arranging && (
        <components.PluginNotices
          notices={pluginNoticesToShow(data.plugins)}
          own={notices.value?.items}
          ownMore={notices.value?.more}
          onCloseOwn={(notice) =>
            act(async () => {
              await client.closeNotice(notice);
              await notices.now();
            })
          }
          href={({ plugin, notice }) =>
            notice.page === null
              ? undefined
              : // The page is told by its path which of several it is opened for.
                pluginHref(
                  plugin.key,
                  notice.page,
                  undefined,
                  notice.item === "" ? "" : `/${encodeURIComponent(notice.item)}`,
                )
          }
          nameOf={(texts) => pluginWordOf(texts, language)}
          busy={busy}
          onClose={({ plugin, notice }) =>
            act(async () => {
              await client.plugin(plugin.key).closeNotice(notice);
              await data.actions.refreshPlugins();
            })
          }
        />
      )}
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
        {!arranging && (
          <div className="sc-page-actions">
            {me !== undefined && me.person !== null && (
              <Button size="sm" variant="ghost" onClick={() => setArranging(true)}>
                {homeWords.edit}
              </Button>
            )}
            {administrator && !making && (
              <LinkButton href={PATHS.newProject} variant="primary">
                {words.newProject}
              </LinkButton>
            )}
          </div>
        )}
      </div>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {making && (
        <section className="sc-panel sc-panel-form sc-panel-form-lead" aria-label={words.form.aria}>
          <ProjectForm
            busy={busy}
            skillsSource={data.me?.workspace.skills.source}
            organizationAddress={data.me?.workspace.skills.address ?? null}
            onSubmit={(input, icon) =>
              void act(
                () =>
                  data.actions.createProject(
                    input as RestProjectInput,
                    icon instanceof File ? uploadOf(icon) : undefined,
                  ),
                (made) => navigation.replace(projectHref(made.key)),
              )
            }
            onCancel={() => navigation.back(PATHS.projects)}
          />
        </section>
      )}
      {saysNoProjectOverTiles({ projects: data.projects.length, tiles, arranging, making }) && (
        <Callout
          title={none.title}
          action={
            administrator ? (
              <LinkButton href={PATHS.newProject}>{words.newProject}</LinkButton>
            ) : undefined
          }
        >
          {none.body}
        </Callout>
      )}
      <components.HomeGrid
        projects={data.projects}
        plugins={data.plugins}
        home={me?.home}
        editing={arranging}
        onSave={(home) => data.actions.updateMe({ home })}
        onDone={() => setArranging(false)}
        projectHref={href}
        onOpen={(project) => navigation.go(href(project))}
        glances={glances.read}
        onGlance={glances.want}
        nameOf={(name) => pluginWordOf(name, language)}
        renderWidget={(tile, size) =>
          me === undefined ? null : (
            <PluginFrame
              plugin={tile.plugin}
              widget={tile.widget.key}
              size={size}
              me={me}
              language={language}
              client={client}
              navigation={navigation}
              title={pluginWordOf(tile.widget.name, language)}
            />
          )
        }
        empty={
          // The form for the first project says it already.
          making ? undefined : (
            <EmptyState
              title={none.title}
              body={none.body}
              action={
                administrator ? (
                  <LinkButton href={PATHS.newProject}>{words.newProject}</LinkButton>
                ) : undefined
              }
            />
          )
        }
      />
    </>
  );
}

/**
 * What the front page says where it shows no project (ADR-0348): to an administrator, who sees
 * every project, that there is none yet; to anyone else that they are in none, and how one
 * comes to stand there.
 */
export function noProjectWords(
  words: Messages["projects"]["empty"],
  administrator: boolean,
): { readonly title: string; readonly body: string } {
  return administrator
    ? { title: words.title, body: words.body }
    : { title: words.titleMember, body: words.bodyMember };
}

/**
 * Whether the front page says over its tiles that no project is there (ADR-0348): where it shows
 * none and has tiles of another kind, a plugin's widgets, under which the words would be lost.
 * Not while its person arranges the page, whose grid is then theirs to move with nothing over
 * it, nor beside the form of the first project, which says it already. With no tile at all the
 * grid says it in the tiles' place.
 */
export function saysNoProjectOverTiles(page: {
  readonly projects: number;
  readonly tiles: boolean;
  readonly arranging: boolean;
  readonly making: boolean;
}): boolean {
  return page.projects === 0 && page.tiles && !page.arranging && !page.making;
}

/** Whether the front page shows a tile that is no project: a widget of a plugin that is on, which the person did not take off. */
export function homeShows(
  plugins: readonly RestPlugin[],
  home: RestHome | null | undefined,
): boolean {
  const hidden = home?.hidden ?? [];
  return homeTiles(plugins, []).some((tile) => !hidden.includes(tile.id));
}

/**
 * Whether a person is shown the way to connect an agent where they look at a board (ADR-0348):
 * someone signed in on the pages themselves, a person, with no agent connected, which holds a
 * token of theirs, and no agent account to look after. Whoever has either knows the way, and
 * whoever closed the line wants none.
 */
export function connectsNoAgent(input: {
  readonly me: RestPerson | undefined;
  readonly viaToken: boolean;
  readonly tokens: number;
  readonly managed: number;
  readonly closed: boolean;
}): boolean {
  return (
    !input.closed &&
    input.me !== undefined &&
    input.me.kind !== "agent" &&
    !input.viaToken &&
    input.tokens === 0 &&
    input.managed === 0
  );
}

/**
 * The line over a board on connecting an agent (ADR-0348), with the button that closes it for
 * good. The button goes with the line: the focus goes on to the page's first control where it
 * stands on nothing then, and whoever went elsewhere on the page meanwhile stays there.
 */
function ConnectLine(props: {
  readonly shown: boolean;
  /** Closes the line; whether that was done. */
  readonly onClose: (() => Promise<boolean>) | undefined;
}) {
  const words = useWords().board.connect;
  const { shown, onClose } = props;
  const closing = useRef(false);
  useEffect(() => {
    if (shown || !closing.current) {
      return;
    }
    closing.current = false;
    if (document.activeElement === null || document.activeElement === document.body) {
      document.querySelector<HTMLElement>("main :is(button, a[href])")?.focus();
    }
  }, [shown]);
  if (!shown) {
    return null;
  }
  const close = async (closed: () => Promise<boolean>) => {
    closing.current = true;
    if (!(await closed())) {
      closing.current = false;
    }
  };
  return (
    <div className="sc-board-line">
      <p className="sc-lead">
        {words.body} <a href={agentsHref("connected")}>{words.link}</a>
      </p>
      {onClose !== undefined && (
        <Button
          variant="ghost"
          size="sm"
          className="sc-button-glyph"
          aria-label={words.close}
          title={words.close}
          onClick={() => void close(onClose)}
        >
          ×
        </Button>
      )}
    </div>
  );
}

/**
 * The view the agents' page opens on where its address names none (ADR-0348): the accounts for
 * whoever has any to look at, their own or, an administrator, anyone's, and the connected agents
 * for whoever has none, which is where the way to connect one is said. A console held through
 * a token lists no tokens, and opens on the accounts.
 */
export function agentsViewOpened(input: {
  /** How many accounts whoever looks manages, and how many somebody else does, which an administrator is shown under them. */
  readonly managed: number;
  readonly others: number;
  readonly viaToken: boolean;
}): AgentsView {
  return input.managed + input.others === 0 && !input.viaToken ? "connected" : "mine";
}

/**
 * A plugin's page (ADR-0054): the sub-tabs of its pages at the level, where it has several, above
 * the frame of the one shown, the first when the address names none. Nothing for a plugin the
 * person has no page of, or that is not on the project.
 */
function PluginPage(props: {
  readonly route: Extract<Route, { name: "plugin" }>;
  readonly data: ConsoleData;
  readonly project: RestProject | undefined;
  readonly client: ConsoleClient;
  readonly language: string;
  readonly navigation: Navigation;
}) {
  const words = useWords();
  const { route, data, project, client, language, navigation } = props;
  const plugin = data.plugins.find(
    (candidate) => candidate.key === route.plugin && candidate.state === "enabled",
  );
  const bound =
    route.level === "workspace" ||
    data.projectPlugins.some((candidate) => candidate.key === route.plugin);
  const pages = plugin === undefined ? [] : pluginPagesAt(plugin, route.level);
  const page = route.page === undefined ? pages[0] : pages.find((p) => p.key === route.page);
  if (plugin === undefined || !bound || page === undefined || data.me === undefined) {
    return <EmptyState title={words.plugins.noPage.title} body={words.plugins.noPage.body} />;
  }
  const projectKey = route.level === "project" ? route.project : undefined;
  return (
    <>
      {pages.length > 1 && (
        <nav className="sc-page-tabs" aria-label={pluginWordOf(plugin.name, language)}>
          {pages.map((candidate) => (
            <a
              key={candidate.key}
              href={pluginHref(plugin.key, candidate.key, projectKey)}
              className={candidate.key === page.key ? "sc-tab sc-tab-current" : "sc-tab"}
              aria-current={candidate.key === page.key ? "page" : undefined}
            >
              {pluginWordOf(candidate.name, language)}
            </a>
          ))}
        </nav>
      )}
      <PluginFrame
        key={`${plugin.key}:${page.key}:${projectKey ?? ""}`}
        plugin={plugin}
        page={page.key}
        project={project}
        path={route.rest}
        me={data.me}
        language={language}
        client={client}
        navigation={navigation}
        events={project === undefined ? undefined : data.events}
        title={words.plugins.frame(pluginWordOf(page.name, language))}
      />
    </>
  );
}

/**
 * The plugins' settings (docs/specs/plugins/roles-and-settings.md, "The settings pages"): the list,
 * or one plugin whole; for an administrator.
 */
function PluginSettingsPage(props: {
  readonly plugin: string | undefined;
  readonly data: ConsoleData;
  readonly client: ConsoleClient;
  readonly language: string;
  readonly navigation: Navigation;
}) {
  const words = useWords();
  const { data, client, language, navigation } = props;
  const settings = words.plugins.settings;
  if (data.me?.person?.role !== "admin") {
    return <NothingHere />;
  }
  if (props.plugin === undefined) {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{settings.title}</h1>
        </div>
        <ListsShown data={data} lists={["plugins"]} />
        <PluginSettingsList
          plugins={data.plugins}
          language={language}
          href={(plugin) => pluginSettingsHref(plugin.key)}
        />
      </>
    );
  }
  return (
    <OnePluginSettings
      plugin={props.plugin}
      data={data}
      client={client}
      language={language}
      navigation={navigation}
    />
  );
}

/**
 * One plugin's settings, kept as they stand while they are shown (ADR-0304), so that what
 * another administrator changes meanwhile is on the page, and under what is changed here.
 */
function OnePluginSettings(props: {
  readonly plugin: string;
  readonly data: ConsoleData;
  readonly client: ConsoleClient;
  readonly language: string;
  readonly navigation: Navigation;
}) {
  const words = useWords();
  const { plugin, data, client, language, navigation } = props;
  const read = useCallback(
    (signal: AbortSignal) => client.plugin(plugin).get(signal),
    [client, plugin],
  );
  const { value: detail, failed, now } = useRead(data.actions, read, { on: "plugins" });
  if (detail === undefined && failed !== undefined) {
    return (
      <EmptyState
        title={words.common.somethingWentWrong}
        body={errorWords(failed, words.common.somethingWentWrong, words)}
      />
    );
  }
  if (detail === undefined) {
    return (
      <div className="sc-loading">
        <Spinner label={words.common.loading} />
      </div>
    );
  }
  return (
    <PluginSettingsView
      detail={detail}
      projects={data.projects}
      people={data.people}
      plugins={data.plugins}
      teams={data.teams}
      language={language}
      client={client}
      // A read that fails after a change is the view's to say, over the plugin as it was read:
      // the change was taken, and the page is not put in its place as if it had failed.
      onChanged={now}
      onPurged={() => navigation.replace(pluginSettingsHref())}
    />
  );
}

/**
 * The tasks put away, a row each: its number and title, how it stood and since when it is put
 * away, and the way to bring it back. An archived project's are read, and none is brought back
 * (ADR-0193): the console would refuse it.
 */
export function ArchivedTaskRows(props: {
  readonly project: RestProject;
  readonly items: readonly RestTask[];
  readonly busy: boolean;
  readonly onRestore: (task: RestTask) => void;
}) {
  const archive = useWords().archive;
  const { project, items, busy, onRestore } = props;
  const read = isArchived(project);
  return (
    <ul className="sc-task-rows" aria-label={archive.title}>
      {items.map((task) => (
        <li key={task.id} className="sc-task-row">
          <a className="sc-task-row-title" href={taskHref(project.key, task.number)}>
            <span className="sc-card-number">#{task.number}</span> {task.title}
          </a>
          <span className="sc-task-row-meta">
            <StateBadge state={task.state} />
            {task.archivedAt !== null && (
              <span className="sc-muted">
                {archive.since} <Time iso={task.archivedAt} />
              </span>
            )}
            {!read && (
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => onRestore(task)}>
                {archive.restore}
              </Button>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** A read that failed, kept for the page to say: what was caught, whatever it is. */
interface Unread {
  readonly failure: unknown;
}

/**
 * What a page shows of something it reads by itself, beside what the console's data holds: that
 * it is being read, what was read, and, where the last read failed, that it could not be read,
 * over what was read before. A failure left unsaid reads as a wait without end, or as nothing
 * there.
 */
export function ReadPart<T>(props: {
  /** What was read; nothing until the first read answered. */
  readonly value: T | undefined;
  /** What went wrong with the last read, in the reader's words; nothing where it answered. */
  readonly problem: string | undefined;
  /** What is said while nothing was read yet. */
  readonly loading: string;
  readonly children: (value: T) => ReactNode;
}) {
  const { value, problem } = props;
  return (
    <>
      {problem !== undefined && <Callout tone="danger">{problem}</Callout>}
      {value === undefined
        ? problem === undefined && <Spinner label={props.loading} />
        : props.children(value)}
    </>
  );
}

const CHANGES_THE_ARCHIVE: readonly RestEvent["kind"][] = [
  "task.archived",
  "task.restored",
  "task.updated",
];

/**
 * The archive of the board (ADR-0029): the tasks put away, newest first, a page at a time from
 * the server, each brought back from here by whoever may work in the project.
 */
function ArchivePage(props: { readonly project: RestProject; readonly data: ConsoleData }) {
  const words = useWords();
  const { project, data } = props;
  const key = project.key;
  const { busy, error, act } = useAction();
  const [items, setItems] = useState<readonly RestTask[]>([]);
  // How many are put away past those shown, as the console counts them (ADR-0275).
  const [rest, setRest] = useState<number | undefined>(0);
  const [loaded, setLoaded] = useState(false);
  // A read that failed, the first page's or one for more: said, and gone with the next that answers.
  const [unread, setUnread] = useState<Unread>();
  const { archivedTasks } = data.actions;
  // The first page, read again whenever something was put away or brought back, or was changed.
  const heard = lastEventOf(data, ({ kind }) => CHANGES_THE_ARCHIVE.includes(kind));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the feed's last event is what triggers the read
  useEffect(() => {
    const controller = new AbortController();
    archivedTasks({ limit: PAGE_SIZE, offset: 0 }, controller.signal)
      .then((page) => {
        if (!controller.signal.aborted) {
          setItems(page.items);
          setRest(restOf({ total: page.total, more: page.more, held: page.items.length }));
          setLoaded(true);
          setUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [archivedTasks, heard]);
  const onMore = () =>
    void archivedTasks({ limit: PAGE_SIZE, offset: items.length })
      .then((page) => {
        setItems((current) => [...current, ...page.items]);
        setRest(
          restOf({
            total: page.total,
            more: page.more,
            held: items.length + page.items.length,
          }),
        );
        setUnread(undefined);
      })
      // The way to more stays: a read that failed is not the archive's end.
      .catch((failure: unknown) => setUnread({ failure }));
  const archive = words.archive;
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{archive.title}</h1>
        <LinkButton href={projectHref(key)}>{words.nav.board}</LinkButton>
      </div>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <ReadPart
        value={loaded ? items : undefined}
        problem={
          unread === undefined ? undefined : errorWords(unread.failure, archive.couldNotLoad, words)
        }
        loading={archive.loading}
      >
        {(read) =>
          read.length === 0 ? (
            <EmptyState title={archive.empty.title} body={archive.empty.body} />
          ) : (
            <>
              <ArchivedTaskRows
                project={project}
                items={read}
                busy={busy}
                onRestore={(task) =>
                  void act(async () => {
                    await data.actions.restoreTask(task.id);
                    setItems((current) => current.filter((candidate) => candidate.id !== task.id));
                  })
                }
              />
              <ShowMore rest={rest} onMore={onMore} />
            </>
          )
        }
      </ReadPart>
    </>
  );
}

/** The parts of a task's page that are read beside the task, in the order the page has them. */
const TASK_PARTS = ["follow", "parent", "comments", "history"] as const;
type TaskPart = (typeof TASK_PARTS)[number];

/**
 * Over a task's page, which of the parts read beside the task could not be read. Left unsaid, a
 * discussion that was not read reads as one nobody wrote in, and what happened as nothing.
 * Nothing where every part was read.
 */
export function TaskPartsUnread(props: {
  /** The parts whose last read failed. */
  readonly unread: Readonly<Partial<Record<TaskPart, boolean>>>;
}) {
  const words = useWords().task;
  const named = TASK_PARTS.filter((part) => props.unread[part] === true).map(
    (part) => words.parts[part],
  );
  return named.length === 0 ? null : <Callout tone="danger">{words.notRead(named)}</Callout>;
}

/**
 * In a task's place, where none is shown: that there is no such task, with the way back to the
 * board, or that the task could not be read, which is another thing, with the way to read it
 * again.
 */
export function TaskMissing(props: {
  /** Whether the console said there is none; else the read failed. */
  readonly gone: boolean;
  readonly boardHref: string;
  readonly onAgain: () => void;
}) {
  const words = useWords();
  return props.gone ? (
    <EmptyState
      title={words.task.noSuch.title}
      body={words.task.noSuch.body}
      action={<LinkButton href={props.boardHref}>{words.nav.board}</LinkButton>}
    />
  ) : (
    <Callout
      tone="danger"
      action={
        <Button size="sm" onClick={props.onAgain}>
          {words.common.tryAgain}
        </Button>
      }
    >
      {words.task.couldNotLoad}
    </Callout>
  );
}

/**
 * In a project's place, where it was not loaded: that there is no such project, which the
 * console answers alike for one the reader may not see, with the way to the projects; or that it
 * could not be read, which says nothing of whether it is there, with the way to read it again.
 */
export function ProjectMissing(props: {
  /** Whether the console said there is none; else a read of the project's failed. */
  readonly gone: boolean;
  readonly onAgain: () => void;
}) {
  const words = useWords();
  return props.gone ? (
    <EmptyState
      title={words.common.noSuchProject.title}
      body={words.common.noSuchProject.body}
      action={<LinkButton href={PATHS.projects}>{words.nav.projects}</LinkButton>}
    />
  ) : (
    <Callout
      tone="danger"
      action={
        <Button size="sm" onClick={props.onAgain}>
          {words.common.tryAgain}
        </Button>
      }
    >
      {words.common.couldNotReadProject}
    </Callout>
  );
}

function TaskPage(props: {
  readonly route: Extract<Route, { name: "task" }>;
  readonly project: RestProject;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly busy: boolean;
  readonly error: string | undefined;
  readonly act: Act;
  /** Runs a change whose failure its form says in its place: the verdict, a comment. */
  readonly send: <T>(work: () => Promise<T>) => Promise<T>;
}) {
  const words = useWords();
  const { route, project, data, components, navigation, busy, error, act, send } = props;
  const key = project.key;
  // An archived project's task is read (ADR-0193): nothing on its page changes it, and nothing
  // the console would refuse is offered there.
  const archived = isArchived(project);
  const current =
    route.number === undefined
      ? data.tasks.find((candidate) => candidate.id === route.id)
      : data.tasks.find((candidate) => candidate.number === route.number);
  // A task put away is not among the board's (ADR-0029): it is asked for by itself.
  const [fetched, setFetched] = useState<RestTask | undefined>(undefined);
  // The task asked for by itself that was not shown, by what was asked for: whether the console
  // said there is none, or the read failed, which is said as that and is asked again.
  const [missing, setMissing] = useState<
    { readonly wanted: string; readonly gone: boolean } | undefined
  >(undefined);
  const [asked, setAsked] = useState(0);
  const { fetchTask } = data.actions;
  const wanted =
    current === undefined && data.projectLoaded
      ? route.number === undefined
        ? route.id
        : String(route.number)
      : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `asked` is the trigger
  useEffect(() => {
    if (wanted === undefined) {
      return;
    }
    const controller = new AbortController();
    fetchTask(wanted, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setFetched(found);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setMissing({ wanted, gone: saysGone(failure) });
        }
      });
    return () => controller.abort();
  }, [wanted, fetchTask, asked]);
  const task =
    current ??
    (fetched !== undefined && (fetched.id === route.id || fetched.number === route.number)
      ? fetched
      : undefined);
  // The parts read beside the task whose last read failed, each by what was asked for: the
  // task's id, or the id of the task it is part of. A failure is said of what it was read for
  // alone, and is gone with the next read of the part that answers.
  const [unread, setUnread] = useState<Readonly<Partial<Record<TaskPart, string>>>>({});
  const settle = useCallback(
    (part: TaskPart, failedFor: string | undefined) =>
      setUnread((current) =>
        current[part] === failedFor ? current : { ...current, [part]: failedFor },
      ),
    [],
  );
  // What the reader is told of this task (ADR-0157): read with it, and kept with the task it is
  // of, since the answer to a press may come once the page went on to another.
  const { taskFollow, followTask } = data.actions;
  const [followOf, setFollowOf] = useState<
    { readonly task: string; readonly follow: RestTaskFollow } | undefined
  >(undefined);
  const followed = task?.id;
  const follow = followOf !== undefined && followOf.task === followed ? followOf.follow : undefined;
  useEffect(() => {
    if (followed === undefined) {
      return;
    }
    const controller = new AbortController();
    taskFollow(followed, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setFollowOf({ task: followed, follow: found });
          settle("follow", undefined);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          settle("follow", followed);
        }
      });
    return () => controller.abort();
  }, [followed, taskFollow, settle]);
  // The task this one is part of: among the board's, or asked for by itself when it was put away.
  const parentId = task?.parentId ?? null;
  const parentOnBoard =
    parentId === null ? undefined : data.tasks.find((candidate) => candidate.id === parentId);
  const [parentFetched, setParentFetched] = useState<RestTask | undefined>(undefined);
  const parentWanted =
    parentId !== null && parentOnBoard === undefined && data.projectLoaded ? parentId : undefined;
  useEffect(() => {
    if (parentWanted === undefined) {
      return;
    }
    const controller = new AbortController();
    fetchTask(parentWanted, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setParentFetched(found);
          settle("parent", undefined);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          settle("parent", parentWanted);
        }
      });
    return () => controller.abort();
  }, [parentWanted, fetchTask, settle]);
  const parent = parentOnBoard ?? (parentFetched?.id === parentId ? parentFetched : undefined);
  // What happened to the task as its page shows it: the newest page, the pages before it when
  // the reader asks, and from then on what happens to it, read as the feed tells of it; a task
  // that has lived long is never read whole to be shown.
  const [history, setHistory] = useState<
    | {
        readonly task: string;
        readonly items: readonly RestEvent[];
        /** How many happened before the items, as the console counts them (ADR-0275). */
        readonly earlier: number | undefined;
      }
    | undefined
  >(undefined);
  const heldHistory = useRef(history);
  heldHistory.current = history;
  // The discussion as the page shows it (ADR-0024): the words, the runs on the task with their
  // reports and the decisions about it, read for the task alone, together, and said not to have
  // been read together. The project's runs and its record of decisions are never read for it.
  const [thread, setThread] = useState<
    | {
        readonly task: string;
        readonly comments: readonly RestComment[];
        readonly runs: readonly RestRun[];
        readonly decisions: readonly RestDecision[];
      }
    | undefined
  >(undefined);
  const { taskHistory, taskHistoryAfter, taskComments, taskRuns, taskDecisions } = data.actions;
  const taskId = task?.id;
  const number = task?.number;
  // A task named by its id is shown at its number's address.
  useEffect(() => {
    if (route.id !== undefined && number !== undefined) {
      navigation.replace(taskHref(key, number, route.form));
    }
  }, [route.id, route.form, number, key, navigation]);
  /** The task the page is on, for what is asked once an earlier one's change was taken. */
  const onTask = useRef(taskId);
  onTask.current = taskId;
  /** How many times the discussion was asked for: the answer to the last asking alone is shown, whichever comes in last. */
  const threadAsked = useRef(0);
  /**
   * Reads the discussion, on what happened to the task and once the page changed something in it:
   * a word taken into it, a decision raised, answered or addressed, a run given up. That is
   * another request: where it fails, the discussion is said not to have been read, and what was
   * sent stands taken all the same, so that its form is emptied and nothing is sent twice.
   * A task the page has gone on from is not asked of: it is read as it is come to again, and
   * its answer would stand in the way of the one the page is on.
   */
  const readThread = useCallback(
    async (of: string, signal?: AbortSignal): Promise<void> => {
      if (of !== onTask.current) {
        return;
      }
      threadAsked.current += 1;
      const turn = threadAsked.current;
      const last = () => turn === threadAsked.current && signal?.aborted !== true;
      try {
        const [comments, runs, decisions] = await Promise.all([
          taskComments(of, signal),
          taskRuns(of, signal),
          taskDecisions(of, signal),
        ]);
        if (last()) {
          setThread({ task: of, comments, runs, decisions });
          settle("comments", undefined);
        }
      } catch {
        if (last()) {
          settle("comments", of);
        }
      }
    },
    [taskComments, taskRuns, taskDecisions, settle],
  );
  // Everything that happened to the task and its discussion, asked for again whenever the feed
  // brings something that happened to it: what happens elsewhere in the project changes neither.
  const heard = lastEventOf(data, (event) => event.taskId === taskId);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the task's last event is the trigger
  useEffect(() => {
    if (taskId === undefined) {
      return;
    }
    const controller = new AbortController();
    const held = heldHistory.current?.task === taskId ? heldHistory.current : undefined;
    const last = held?.items.at(-1)?.id;
    (held === undefined || last === undefined
      ? taskHistory(taskId, undefined, controller.signal).then((page) => () => ({
          task: taskId,
          items: page.items,
          earlier: page.earlier,
        }))
      : taskHistoryAfter(taskId, last, controller.signal).then(
          (heardOf) => (current: typeof history) =>
            current?.task === taskId
              ? {
                  ...current,
                  items: [
                    ...current.items,
                    ...heardOf.filter((event) => event.id > (current.items.at(-1)?.id ?? 0)),
                  ],
                }
              : current,
        )
    )
      .then((next) => {
        if (!controller.signal.aborted) {
          setHistory(next);
          settle("history", undefined);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          settle("history", taskId);
        }
      });
    void readThread(taskId, controller.signal);
    return () => controller.abort();
  }, [taskId, taskHistory, taskHistoryAfter, readThread, heard, settle]);
  /** The page of what happened before what the page holds, put before it; a read that failed is said as the history's. */
  const readEarlierHistory = async (): Promise<void> => {
    const held = heldHistory.current;
    const first = held?.items[0]?.id;
    if (taskId === undefined || held?.task !== taskId || first === undefined) {
      return;
    }
    await taskHistory(taskId, first).then(
      (page) => {
        setHistory((current) =>
          current?.task === taskId
            ? {
                ...current,
                items: [
                  ...page.items.filter((event) => event.id < (current.items[0]?.id ?? first)),
                  ...current.items,
                ],
                earlier: page.earlier,
              }
            : current,
        );
        settle("history", undefined);
      },
      () => settle("history", taskId),
    );
  };
  if (task === undefined) {
    if (wanted !== undefined && missing?.wanted !== wanted) {
      return <Spinner label={words.common.loading} />;
    }
    return (
      <TaskMissing
        gone={missing === undefined || missing.gone}
        boardHref={projectHref(key)}
        onAgain={() => {
          setMissing(undefined);
          setAsked((count) => count + 1);
        }}
      />
    );
  }
  const here = taskHref(key, task.number);
  const reviewers = reviewersOf(data.members, data.people);
  const said = thread?.task === task.id ? thread : undefined;
  return (
    <>
      <TaskPartsUnread
        unread={{
          follow: unread.follow === task.id,
          parent: parent === undefined && parentId !== null && unread.parent === parentId,
          comments: unread.comments === task.id,
          history: unread.history === task.id,
        }}
      />
      <components.TaskView
        task={task}
        people={data.people.filter(inWorkspace)}
        reviewers={reviewers}
        // Whoever may judge a task of the project may work in it, which is whom words may name.
        nameable={reviewers.filter((person) => person.id !== data.me?.person?.id)}
        agentHref={(handle) => agentHref(handle)}
        tasks={data.tasks}
        parent={parent}
        findTasks={data.actions.findTasks}
        findGoals={data.actions.findGoals}
        decisions={said?.decisions ?? []}
        runs={said?.runs ?? []}
        comments={said?.comments}
        history={history?.task === task.id ? history.items : undefined}
        earlierHistory={history?.task === task.id ? history.earlier : undefined}
        onEarlierHistory={
          history?.task === task.id && history.earlier !== 0 ? readEarlierHistory : undefined
        }
        categories={data.categories}
        goals={data.goals}
        taskHref={(candidate) => taskHref(key, candidate.number)}
        decisionHref={(decisionId) => decisionHref(key, decisionId)}
        goalHref={(goalId) => goalHref(key, goalId)}
        fileHref={(fileId) => projectPath(key, "files", fileId)}
        docHref={(path) => docHref(key, path)}
        form={route.form}
        // An archived project's task is read (ADR-0193): its forms are shown at no address, so
        // nothing here leads to one.
        formHref={archived ? undefined : (form) => taskHref(key, task.number, form)}
        onCancel={() => navigation.back(here)}
        busy={busy}
        error={error}
        onChange={(target, patch, laidOn = () => patch) =>
          void act(
            () =>
              saveLaid(
                () => fetchTask(target.id),
                laidOn,
                (changed) => data.actions.updateTask(target.id, changed),
              ),
            () => navigation.replace(here),
          )
        }
        onMove={
          archived
            ? undefined
            : (target, state) => void act(() => data.actions.updateTask(target.id, { state }))
        }
        onRaiseDecision={(input, files) =>
          void act(
            async () => {
              await data.actions.raiseDecision(input, uploadsOf(files));
              await readThread(task.id);
            },
            () => navigation.replace(here),
          )
        }
        onAnswer={(decision, input) =>
          void act(async () => {
            // Read again after a refusal too: the decision may ask something else by now.
            await data.actions
              .answerDecision(decision.id, input)
              .finally(() => readThread(task.id));
          })
        }
        onUpdateDecision={(decision, patch) =>
          void act(async () => {
            await data.actions.updateDecision(decision.id, patch);
            await readThread(task.id);
          })
        }
        addressing={{
          people: data.members.map((member) => member.person),
          me: data.me?.person ?? undefined,
          onAddress: (decision, deciders) =>
            void act(async () => {
              await data.actions.addressDecision(
                decision.id,
                deciders.map((person) => person.id),
              );
              await readThread(task.id);
            }),
        }}
        onAbandonRun={(run) =>
          void act(async () => {
            await data.actions.abandonRun(run.id);
            await readThread(task.id);
          })
        }
        follow={
          follow === undefined
            ? undefined
            : {
                on: follow.on,
                busy,
                onChange: (on) =>
                  void act(async () => {
                    const found = await followTask(task.id, on);
                    setFollowOf((held) =>
                      held === undefined || held.task === task.id
                        ? { task: task.id, follow: found }
                        : held,
                    );
                  }),
              }
        }
        onArchive={
          archived
            ? undefined
            : (target) =>
                void act(
                  () => data.actions.archiveTask(target.id),
                  () => navigation.go(projectHref(key, "archive")),
                )
        }
        onRestore={
          archived
            ? undefined
            : (target) =>
                void act(async () => {
                  const restored = await data.actions.restoreTask(target.id);
                  // Another task may be on the page by now, read for it: it stays.
                  setFetched((held) =>
                    held === undefined || held.id === target.id ? restored : held,
                  );
                })
        }
        // The verdict is given by whoever may change the task's state (ADR-0215), which the
        // console says is anyone who sees the project while it is in use: nobody in an archived
        // one (ADR-0193). The task as it now stands is the board's; the discussion is read again
        // for the words. It is under the page's busy state, as every change is, and its refusal
        // is the form's to say.
        onVerdict={
          archived
            ? undefined
            : (input) =>
                send(async () => {
                  await data.actions.giveVerdict(task.id, input);
                  await readThread(task.id);
                })
        }
        // Answered once the console took it, and failed with what it refused, which the form
        // says at the words it keeps. Nothing is said in an archived project.
        onComment={
          archived
            ? undefined
            : (draft) =>
                send(async () => {
                  await data.actions.comment(task.id, {
                    body: draft.body,
                    files: uploadsOf(draft.files),
                  });
                  await readThread(task.id);
                })
        }
      />
    </>
  );
}

/**
 * The record of a project's decisions, the answered, as its page shows it: a page of it read from
 * the console, with how many it holds, and read again whenever a decision of the project changes;
 * never every decision ever made at once. A page past the end goes to the last; a read that
 * failed is said over the page, which still shows the decisions that wait.
 */
function DecisionRecordRead(props: {
  readonly data: ConsoleData;
  /** The page asked for by the address, from 1; the first when left out. */
  readonly page: number | undefined;
  /** Goes to the last page, where the one asked for is past the end. */
  readonly onPastEnd: (last: number) => void;
  /** The page read last, which stands while the next is read, so that turning a page moves nothing. */
  readonly children: (
    record:
      | { readonly page: number; readonly items: readonly RestDecision[]; readonly total: number }
      | undefined,
  ) => ReactNode;
}) {
  const words = useWords();
  const { data, onPastEnd } = props;
  const page = props.page ?? 1;
  const [read, setRead] = useState<
    | { readonly page: number; readonly items: readonly RestDecision[]; readonly total: number }
    | undefined
  >(undefined);
  const [unread, setUnread] = useState<Unread>();
  const { decisionRecord } = data.actions;
  const heard = lastEventOf(data, (event) => event.decisionId !== null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the last decision's event is the trigger
  useEffect(() => {
    const controller = new AbortController();
    decisionRecord(page, controller.signal)
      .then((found) => {
        if (controller.signal.aborted) {
          return;
        }
        setUnread(undefined);
        const last = Math.max(1, Math.ceil(found.total / RECORD_PAGE_SIZE));
        if (page > last) {
          onPastEnd(last);
          return;
        }
        setRead({ page, ...found });
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [decisionRecord, page, heard]);
  return (
    <>
      {unread !== undefined && (
        <Callout tone="danger">
          {errorWords(unread.failure, words.decisions.recordNotRead, words)}
        </Callout>
      )}
      {props.children(read)}
    </>
  );
}

/**
 * One decision of a project, as its page shows it: one that waits as the project holds it, and
 * any other read by itself from the console, again whenever something happens to it. That there
 * is none is said apart from a read that failed.
 */
function OneDecisionRead(props: {
  readonly id: string;
  readonly data: ConsoleData;
  readonly children: (decision: RestDecision) => ReactNode;
}) {
  const words = useWords();
  const { id, data } = props;
  const waiting = data.decisions.find((candidate) => candidate.id === id);
  const [read, setRead] = useState<RestDecision | undefined>(undefined);
  const [unread, setUnread] = useState<
    { readonly id: string; readonly gone: boolean; readonly failure: unknown } | undefined
  >(undefined);
  const { fetchDecision } = data.actions;
  const wanted = waiting === undefined && data.projectLoaded ? id : undefined;
  const heard = lastEventOf(data, (event) => event.decisionId === id);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the decision's last event is the trigger
  useEffect(() => {
    if (wanted === undefined) {
      return;
    }
    const controller = new AbortController();
    fetchDecision(wanted, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setRead(found);
          setUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUnread({ id: wanted, gone: saysGone(failure), failure });
        }
      });
    return () => controller.abort();
  }, [wanted, fetchDecision, heard]);
  const decision = waiting ?? (read?.id === id ? read : undefined);
  const missing = unread?.id === id ? unread : undefined;
  if (decision !== undefined) {
    return (
      <>
        {missing !== undefined && !missing.gone && (
          <Callout tone="danger">
            {errorWords(missing.failure, words.decisions.notRead, words)}
          </Callout>
        )}
        {props.children(decision)}
      </>
    );
  }
  if (missing?.gone === true) {
    return <EmptyState title={words.decisions.noSuch.title} body={words.decisions.noSuch.body} />;
  }
  if (missing !== undefined) {
    return (
      <Callout tone="danger">{errorWords(missing.failure, words.decisions.notRead, words)}</Callout>
    );
  }
  return <Spinner label={words.decisions.loading} />;
}

function ProjectPage(props: {
  readonly route: Route;
  readonly project: RestProject;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly client: ConsoleClient;
  readonly language: string;
}) {
  const words = useWords();
  const { route, project, data, components, navigation } = props;
  const { busy, error, act, send } = useAction();
  const tasksById = useMemo(() => new Map(data.tasks.map((task) => [task.id, task])), [data.tasks]);
  const key = project.key;
  const href = (task: { readonly number: number }) => taskHref(key, task.number);
  const toDoc = (path: string) => docHref(key, path);
  // What an owner changes and a new task are offered on a project in use alone: an archived one
  // is read (ADR-0193), and whatever else is tried on its pages is answered in words.
  const archived = isArchived(project);
  const owner = project.role === "owner" && !archived;
  // The way from a card to its task's form, which an archived project shows at no address.
  const editHref = archived ? undefined : (task: RestTask) => taskHref(key, task.number, "edit");
  const onEdit = archived
    ? undefined
    : (task: RestTask) => navigation.go(taskHref(key, task.number, "edit"));

  const onMove = (task: RestTask, state: TaskState) =>
    void act(() => data.actions.updateTask(task.id, { state }));
  const onAnswer = (decision: RestDecision, input: RestAnswerInput) =>
    void act(() => data.actions.answerDecision(decision.id, input));
  const onUpdate = (decision: RestDecision, patch: RestDecisionPatch) =>
    void act(() => data.actions.updateDecision(decision.id, patch));
  // Whom a waiting decision is for, said anew (ADR-0096), by anyone who may work here: the
  // people to name are the project's members, as where a decision is raised.
  const addressing: DecisionAddressing = {
    people: data.members.map((member) => member.person),
    me: data.me?.person ?? undefined,
    onAddress: (decision, deciders) =>
      void act(() =>
        data.actions.addressDecision(
          decision.id,
          deciders.map((person) => person.id),
        ),
      ),
  };

  if (route.name === "board") {
    const me = data.me?.person ?? undefined;
    const shown = filterTasks(data.tasks, route.filter, me, words.people.removed);
    const toConnect =
      !archived &&
      connectsNoAgent({
        me,
        viaToken: holdsToken(data),
        tokens: data.tokens.length,
        managed: agentAccountGroups(data.agents, me, data.people).managed.length,
        closed: data.me?.agentLineClosed === true,
      });
    return (
      <>
        <div className="sc-page-head">
          <div className="sc-page-heading">
            <h1 className="sc-page-title">{project.name}</h1>
            {project.description.length > 0 && (
              <p className="sc-page-lead" title={project.description}>
                {project.description}
              </p>
            )}
          </div>
          <div className="sc-page-actions">
            <LinkButton href={projectHref(key, "archive")}>{words.board.archive}</LinkButton>
            {!archived && (
              <LinkButton href={newTaskHref(key)} variant="primary">
                {words.board.writeTask}
              </LinkButton>
            )}
          </div>
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <ConnectLine
          shown={toConnect}
          onClose={
            // A console that does not say whether it is closed could not keep that it is.
            data.me?.agentLineClosed === undefined
              ? undefined
              : () => act(() => data.actions.updateMe({ agentLineClosed: true }))
          }
        />
        {data.tasks.length > 0 && (
          <BoardFilters
            filter={route.filter}
            categories={data.categories}
            goals={data.goals}
            people={data.people.filter(inWorkspace)}
            me={me}
            shown={shown.length}
            total={data.tasks.length}
            onChange={(filter) => navigation.replace(boardHref(key, filter))}
          />
        )}
        <components.Board
          tasks={shown}
          taskHref={href}
          onOpen={(task) => navigation.go(href(task))}
          onMove={onMove}
          editHref={editHref}
          onEdit={onEdit}
          onArchive={(task) => void act(() => data.actions.archiveTask(task.id))}
          empty={
            data.tasks.length === 0 ? (
              <EmptyState
                title={words.board.empty.title}
                body={words.board.empty.body}
                action={
                  archived ? undefined : (
                    <LinkButton href={newTaskHref(key)}>{words.board.writeTask}</LinkButton>
                  )
                }
              />
            ) : undefined
          }
        />
      </>
    );
  }
  // A form opened by its address on an archived project: the notice over the page says why
  // there is none. That only an owner sets a goal would be untrue of its owner, and a form that
  // is drawn is written in before the console refuses what it holds.
  if (archived && writesAt(route)) {
    return null;
  }
  if (route.name === "new-task") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.task.newTitle}</h1>
        </div>
        {error !== undefined && !refusesReviewer(error, words) && (
          <Callout tone="danger">{error}</Callout>
        )}
        <section className="sc-panel sc-panel-form" aria-label={words.task.newAria}>
          <TaskForm
            people={data.people.filter(inWorkspace)}
            reviewers={reviewersOf(data.members, data.people)}
            // What the console refused of the reviewer is said at its field, by the form.
            error={refusesReviewer(error, words) ? error : undefined}
            findTasks={data.actions.findTasks}
            categories={data.categories}
            findGoals={data.actions.findGoals}
            busy={busy}
            onSubmit={(input) =>
              void act(
                () => data.actions.createTask(input as RestTaskInput),
                (made) => navigation.replace(taskHref(key, made.number)),
              )
            }
            onCancel={() => navigation.back(projectHref(key))}
          />
        </section>
      </>
    );
  }
  if (route.name === "task") {
    return (
      <TaskPage
        route={route}
        project={project}
        data={data}
        components={components}
        navigation={navigation}
        busy={busy}
        error={error}
        act={act}
        send={send}
      />
    );
  }
  if (route.name === "calendar") {
    const now = today();
    const month = route.month ?? monthOf(now);
    const me = data.me?.person ?? undefined;
    const shown = filterTasks(data.tasks, route.filter, me, words.people.removed);
    const open = shown.filter((task) => OPEN_TASK_STATES.includes(task.state));
    const overdue = open.filter((task) => task.dueOn !== null && task.dueOn < now).sort(byDue);
    const unscheduled = open.filter((task) => task.dueOn === null).sort(byDue);
    const calendar = words.calendar;
    // Narrowed to a member, the calendar holds what they work on and what they review
    // (ADR-0253): a task they do not work on is there for its review, and says so.
    const whose = route.filter.mine === true ? me?.id : route.filter.person;
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{calendar.title}</h1>
          {!archived && (
            <LinkButton href={newTaskHref(key)} variant="primary">
              {words.board.writeTask}
            </LinkButton>
          )}
        </div>
        {data.tasks.length > 0 && (
          <BoardFilters
            filter={route.filter}
            categories={data.categories}
            goals={data.goals}
            people={data.people.filter(inWorkspace)}
            me={me}
            shown={shown.length}
            total={data.tasks.length}
            onChange={(filter) => navigation.replace(calendarHref(key, route.month, filter))}
          />
        )}
        <components.Calendar
          tasks={shown}
          month={month}
          today={now}
          weekStart={weekStartOf(data.me?.workspace)}
          categories={data.categories}
          goals={data.goals}
          taskHref={href}
          goalHref={(goal) => goalHref(key, goal.id)}
          monthHref={(wanted) => calendarHref(key, wanted, route.filter)}
          reviewOf={whose === undefined ? undefined : (task) => shownForReviewOf(task, whose)}
        />
        <div className="sc-calendar-below">
          <section className="sc-task-section" aria-label={calendar.overdue}>
            <h2 className="sc-section-title">
              {calendar.overdue} <span className="sc-column-count">{overdue.length}</span>
            </h2>
            <TaskList
              tasks={overdue}
              taskHref={href}
              today={now}
              showState
              empty={<p className="sc-muted">{calendar.nothingOverdue}</p>}
            />
          </section>
          {open.length > 0 && (
            <section className="sc-task-section" aria-label={calendar.workload.title}>
              <h2 className="sc-section-title">{calendar.workload.title}</h2>
              <Workload
                tasks={shown}
                today={now}
                weekStart={weekStartOf(data.me?.workspace)}
                personHref={(person) =>
                  boardHref(key, person === undefined ? {} : { person: person.id })
                }
              />
            </section>
          )}
          <section className="sc-task-section" aria-label={calendar.unscheduled}>
            <h2 className="sc-section-title">
              {calendar.unscheduled} <span className="sc-column-count">{unscheduled.length}</span>
            </h2>
            <TaskList
              tasks={unscheduled}
              taskHref={href}
              today={now}
              showState
              empty={<p className="sc-muted">{calendar.allScheduled}</p>}
            />
          </section>
        </div>
      </>
    );
  }
  if (route.name === "roadmap" || route.name === "new-goal") {
    const roadmap = words.roadmap;
    const making = route.name === "new-goal";
    if (making && !owner) {
      return <EmptyState title={roadmap.onlyOwner.title} body={roadmap.onlyOwner.body} />;
    }
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{roadmap.title}</h1>
          {!making && owner && (
            <LinkButton href={newGoalHref(key)} variant="primary">
              {roadmap.setGoal}
            </LinkButton>
          )}
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        {making && (
          <section className="sc-panel sc-panel-form" aria-label={roadmap.setGoalAria}>
            <GoalForm
              categories={data.categories}
              busy={busy}
              onSubmit={(input) =>
                void act(
                  () => data.actions.createGoal(input as RestGoalInput),
                  (made) => navigation.replace(goalHref(key, made.id)),
                )
              }
              onCancel={() => navigation.back(projectHref(key, "roadmap"))}
            />
          </section>
        )}
        {data.goals.length > 0 && (
          <GoalTimeline
            goals={data.goals}
            from={
              route.name === "roadmap" && route.from !== undefined ? route.from : monthOf(today())
            }
            today={today()}
            categories={data.categories}
            goalHref={(goal) => goalHref(key, goal.id)}
            fromHref={(month) => roadmapHref(key, month)}
          />
        )}
        <components.GoalList
          goals={data.goals}
          goalHref={(goal) => goalHref(key, goal.id)}
          empty={
            <EmptyState
              title={roadmap.empty.title}
              body={roadmap.empty.body}
              action={
                owner ? (
                  <LinkButton href={newGoalHref(key)}>{roadmap.setGoal}</LinkButton>
                ) : undefined
              }
            />
          }
        />
      </>
    );
  }
  if (route.name === "goal") {
    const roadmap = words.roadmap;
    const goal = data.goals.find((candidate) => candidate.id === route.id);
    const here = goalHref(key, route.id);
    if (goal === undefined) {
      return (
        <EmptyState
          title={roadmap.noSuch.title}
          body={roadmap.noSuch.body}
          action={<LinkButton href={projectHref(key, "roadmap")}>{roadmap.all}</LinkButton>}
        />
      );
    }
    if (route.form === "edit") {
      if (!owner) {
        return <EmptyState title={roadmap.onlyOwner.title} body={roadmap.onlyOwner.body} />;
      }
      return (
        <>
          <div className="sc-page-head">
            <h1 className="sc-page-title">{goal.title}</h1>
          </div>
          {error !== undefined && <Callout tone="danger">{error}</Callout>}
          <section className="sc-panel sc-panel-form" aria-label={roadmap.editAria}>
            <GoalForm
              goal={goal}
              categories={data.categories}
              busy={busy}
              onSubmit={(input) =>
                void act(
                  () => data.actions.updateGoal(goal.id, input),
                  () => navigation.replace(here),
                )
              }
              onCancel={() => navigation.back(here)}
            />
          </section>
        </>
      );
    }
    const now = today();
    const towards = data.tasks.filter((task) => task.goalId === goal.id);
    const month = route.month ?? goalMonth(goal, now);
    const viewHref = (view: GoalTaskView) => goalHref(key, goal.id, { view });
    return (
      <>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <GoalView
          goal={goal}
          allHref={projectHref(key, "roadmap")}
          tasks={data.tasks}
          taskHref={href}
          docHref={toDoc}
          today={now}
          editHref={owner ? goalHref(key, goal.id, { form: "edit" }) : undefined}
          onMove={
            owner
              ? (target, state) =>
                  void act(async () => {
                    await data.actions.updateGoal(target.id, { state });
                    // A goal closed takes its done and dropped tasks to the archive, if the person says so (ADR-0029).
                    const closed = towards.filter(
                      (task) => !OPEN_TASK_STATES.includes(task.state),
                    ).length;
                    if (
                      (state === "done" || state === "dropped") &&
                      closed > 0 &&
                      window.confirm(roadmap.archiveAsk(closed))
                    ) {
                      await data.actions.archiveGoalTasks(target.id);
                    }
                  })
              : undefined
          }
          onArchiveTasks={
            owner && towards.some((task) => !OPEN_TASK_STATES.includes(task.state))
              ? () => void act(() => data.actions.archiveGoalTasks(goal.id))
              : undefined
          }
          busy={busy}
          view={route.view}
          viewHref={viewHref}
          board={
            <components.Board
              tasks={towards}
              taskHref={href}
              onOpen={(task) => navigation.go(href(task))}
              onMove={onMove}
              today={now}
              editHref={editHref}
              onEdit={onEdit}
              onArchive={(task) => void act(() => data.actions.archiveTask(task.id))}
              empty={
                towards.length === 0 ? <p className="sc-muted">{roadmap.noTasks}</p> : undefined
              }
            />
          }
          calendar={
            <components.Calendar
              tasks={towards}
              month={month}
              today={now}
              weekStart={weekStartOf(data.me?.workspace)}
              categories={data.categories}
              goals={[goal]}
              taskHref={href}
              goalHref={(target) => goalHref(key, target.id)}
              monthHref={(wanted) => goalHref(key, goal.id, { view: "calendar", month: wanted })}
            />
          }
        />
      </>
    );
  }
  if (route.name === "docs") {
    return (
      <DocsPage
        project={project}
        path={route.path}
        view={route.view}
        data={data}
        navigation={navigation}
      />
    );
  }
  if (route.name === "decisions") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.decisions.title}</h1>
          {!archived && (
            <LinkButton href={newDecisionHref(key)} variant="primary">
              {words.decisions.raise}
            </LinkButton>
          )}
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <DecisionRecordRead
          data={data}
          page={route.page}
          onPastEnd={(last) => navigation.replace(decisionsHref(key, last))}
        >
          {(record) => (
            <components.DecisionList
              decisions={data.decisions}
              record={record}
              tasks={tasksById}
              taskHref={href}
              docHref={toDoc}
              fileHref={(fileId) => projectPath(key, "files", fileId)}
              decisionHref={(decision) => decisionHref(key, decision.id)}
              page={record?.page ?? route.page}
              pageHref={(page) => decisionsHref(key, page)}
              onAnswer={onAnswer}
              onUpdate={onUpdate}
              addressing={addressing}
              busy={busy}
              empty={
                <EmptyState title={words.decisions.empty.title} body={words.decisions.empty.body} />
              }
            />
          )}
        </DecisionRecordRead>
      </>
    );
  }
  if (route.name === "new-decision") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.decisions.raise}</h1>
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <section className="sc-panel sc-panel-form" aria-label={words.decisions.raiseAria}>
          <DecisionForm
            findTasks={data.actions.findTasks}
            deciders={data.members.map((member) => member.person)}
            me={data.me?.person ?? undefined}
            busy={busy}
            onSubmit={(input: RestDecisionInput, files: readonly File[]) =>
              void act(
                () => data.actions.raiseDecision(input, uploadsOf(files)),
                (made) => navigation.replace(decisionHref(key, made.id)),
              )
            }
            onCancel={() => navigation.back(projectHref(key, "decisions"))}
          />
        </section>
      </>
    );
  }
  if (route.name === "decision") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.decisions.one}</h1>
          <LinkButton href={projectHref(key, "decisions")}>{words.decisions.all}</LinkButton>
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <OneDecisionRead id={route.id} data={data}>
          {(decision) => (
            <DecisionCard
              decision={decision}
              task={decision.taskId === null ? undefined : tasksById.get(decision.taskId)}
              taskHref={href}
              docHref={toDoc}
              fileHref={(fileId) => projectPath(key, "files", fileId)}
              onAnswer={onAnswer}
              onUpdate={onUpdate}
              addressing={addressing}
              busy={busy}
            />
          )}
        </OneDecisionRead>
      </>
    );
  }
  if (route.name === "archive") {
    return <ArchivePage project={project} data={data} />;
  }
  if (route.name === "feed") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.feed.title}</h1>
        </div>
        {/* The feed names its own region; the pane it stands on is no second one of that name. */}
        <div className="sc-panel">
          <components.EventFeed
            events={data.events}
            href={(event) => {
              const task = event.taskId === null ? undefined : tasksById.get(event.taskId);
              if (task !== undefined) {
                return href(task);
              }
              if (event.decisionId !== null) {
                return decisionHref(key, event.decisionId);
              }
              if (event.goalId !== null) {
                return goalHref(key, event.goalId);
              }
              // The rules are a page shown on the settings, not among the documents (ADR-0023).
              if (event.data.path === RULES_PATH) {
                return projectSettingsHref(key);
              }
              return event.data.path === undefined ? undefined : toDoc(event.data.path);
            }}
            empty={<EmptyState title={words.feed.empty} />}
          />
        </div>
      </>
    );
  }
  if (route.name === "skills") {
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.nav.skills}</h1>
          <div className="sc-page-actions">
            <LinkButton href={PATHS.skillNotes}>{words.skills.notes.title}</LinkButton>
          </div>
        </div>
        <components.SkillList skills={data.skills} />
      </>
    );
  }
  if (route.name === "members") {
    const me = data.me?.person ?? undefined;
    const configures = owner;
    const members = words.projects.members;
    // In a project open to the workspace everyone is a member already (ADR-0035): the list is
    // everyone, nobody is added or removed, and an owner is made from a row. Where the People
    // page shows a member only whom they share a project with, an owner lists someone the list
    // does not show by their login.
    const open = project.visibility === "workspace";
    const narrowed =
      peopleVisibilityOf(data.me?.workspace) === "shared_projects" && me?.role !== "admin";
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{members.title}</h1>
        </div>
        {open && <p className="sc-lead">{members.open}</p>}
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <components.MemberList
          members={data.members}
          people={data.people.filter(inWorkspace)}
          me={me}
          open={open}
          busy={busy}
          onAdd={
            configures && !open
              ? (input) => void act(() => data.actions.addMember(input))
              : undefined
          }
          lookup={
            configures && !open && narrowed ? (login) => data.actions.findPerson(login) : undefined
          }
          onChangeRole={
            configures
              ? (member, role) =>
                  void act(() => data.actions.updateMember(member.person.id, { role }))
              : undefined
          }
          onRemove={
            configures && !open
              ? (member) => void act(() => data.actions.removeMember(member.person.id))
              : undefined
          }
          workHref={owner ? (member) => personWorkHref(member.person.id) : undefined}
          empty={
            <EmptyState
              title={members.empty.title}
              body={
                project.visibility === "workspace" ? members.empty.workspace : members.empty.private
              }
            />
          }
        />
      </>
    );
  }
  if (route.name === "settings") {
    return (
      <ProjectSettingsPage
        route={route}
        project={project}
        data={data}
        client={props.client}
        navigation={navigation}
      />
    );
  }
  if (route.name === "plugin") {
    return (
      <PluginPage
        route={route}
        data={data}
        project={project}
        client={props.client}
        language={props.language}
        navigation={navigation}
      />
    );
  }
  return <NothingHere />;
}

/** Whether a project is archived (ADR-0193). */
function isArchived(project: RestProject): boolean {
  return project.archivedAt !== null;
}

/**
 * Whether an address of a project is one of a form that writes in it: a task, a decision, a goal
 * or a page, written or changed. An archived project shows none of them (ADR-0193). What an
 * owner alone changes, the project's settings and its rules, is refused by its own page.
 */
function writesAt(route: Route): boolean {
  switch (route.name) {
    case "new-task":
    case "new-goal":
    case "new-decision":
      return true;
    case "task":
    case "goal":
      return route.form !== undefined;
    case "docs":
      return route.view.kind === "new" || route.view.kind === "edit";
    default:
      return false;
  }
}

/**
 * Over every page of an archived project (ADR-0193): that it is archived, which is why nothing
 * on the page can be changed, and, for an administrator, the way to restore it. Nothing over a
 * project in use.
 */
function ArchivedProjectNotice(props: {
  readonly project: RestProject;
  readonly data: ConsoleData;
}) {
  const settings = useWords().projects.settings;
  const { project, data } = props;
  const { busy, error, act } = useAction();
  if (!isArchived(project)) {
    return null;
  }
  return (
    <>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <Callout
        tone="warning"
        action={
          data.me?.person?.role === "admin" ? (
            <Button size="sm" disabled={busy} onClick={() => void act(data.actions.restoreProject)}>
              {settings.restore}
            </Button>
          ) : undefined
        }
      >
        {settings.archivedNotice}
      </Callout>
    </>
  );
}

/** The accounts the console runs itself (ADR-0380), read for an administrator; nothing where they cannot be. */
function HostedAccounts(props: { readonly client: ConsoleClient }) {
  const { client } = props;
  const read = useCallback((signal: AbortSignal) => client.hosting(signal), [client]);
  const { value } = useRead(keeperOf(client), read, { on: "agents" });
  return value === undefined ? null : <HostingSection hosting={value} />;
}

/**
 * A project's page as it is shown: the page at the address, the console's own or one a console
 * adds (`custom`, by the page's key), under the notice of an archived project (ADR-0193), which
 * stands over every page of one, whoever made the page.
 */
export function ProjectPages(props: {
  readonly route: Route;
  readonly project: RestProject;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly client: ConsoleClient;
  readonly language: string;
  readonly custom: (key: string) => ReactNode;
}) {
  const { route, project, data } = props;
  return (
    <>
      <ArchivedProjectNotice project={project} data={data} />
      {route.name === "custom" ? (
        props.custom(route.page)
      ) : (
        <ProjectPage
          route={route}
          project={project}
          data={data}
          components={props.components}
          navigation={props.navigation}
          client={props.client}
          language={props.language}
        />
      )}
    </>
  );
}

/**
 * A project's settings (ADR-0023): read by every member, so that everyone sees what the project
 * is and what its agents are asked; changed by an owner, on the forms at their own addresses.
 * An administrator archives the project here (ADR-0193); an archived one is restored from the
 * notice over its pages.
 */
function ProjectSettingsPage(props: {
  readonly route: Extract<Route, { name: "settings" }>;
  readonly project: RestProject;
  readonly data: ConsoleData;
  readonly client: ConsoleClient;
  readonly navigation: Navigation;
}) {
  const words = useWords();
  const { route, project, data, client, navigation } = props;
  const { busy, error, code, act } = useAction();
  const settings = words.projects.settings;
  const form = words.projects.form;
  const archived = isArchived(project);
  // The forms are an owner's on a project in use; an archived one is read, and written by nobody.
  const owner = project.role === "owner" && !archived;
  const key = project.key;
  const here = projectSettingsHref(key);
  const skills = data.me?.workspace.skills;
  const [rules, setRules] = useState<RestProjectRules | undefined>(undefined);
  // A read of the rules that failed, said in their place: left unsaid, it reads as a wait
  // without end over the project's rules and as no rules of the workspace under them.
  const [rulesUnread, setRulesUnread] = useState<Unread>();
  // The rules, asked for again whenever a page of the project was written, its own rules among
  // them, or the project itself changed.
  const heard = lastEventOf(data, ({ kind }) => /^(?:document|project)\./.test(kind));
  // biome-ignore lint/correctness/useExhaustiveDependencies: the feed's last event is the trigger
  useEffect(() => {
    const controller = new AbortController();
    data.actions
      .projectRules(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setRules(found);
          setRulesUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setRulesUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [data.actions, heard]);
  const rulesProblem =
    rulesUnread === undefined
      ? undefined
      : errorWords(rulesUnread.failure, words.rules.couldNotLoad, words);

  const administrator = data.me?.person?.role === "admin";
  const head = (
    <div className="sc-page-head">
      <h1 className="sc-page-title">{settings.title}</h1>
      {administrator && !archived && route.form === undefined && (
        <div className="sc-page-actions">
          <Button size="sm" disabled={busy} onClick={() => void act(data.actions.archiveProject)}>
            {settings.archive}
          </Button>
        </div>
      )}
    </div>
  );
  if (route.form === "edit") {
    if (!owner) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <section className="sc-panel sc-panel-form" aria-label={settings.aria}>
          <ProjectForm
            project={project}
            busy={busy}
            skillsSource={skills?.source}
            organizationAddress={skills?.address ?? null}
            onSubmit={(_input, icon, laidOn = () => ({})) =>
              void act(
                () =>
                  saveLaid(
                    () => client.project(key).get(),
                    (now): RestProjectPatch & { icon?: File | null } => ({
                      ...laidOn(now),
                      ...(icon === undefined ? {} : { icon }),
                    }),
                    ({ icon: mark, ...patch }) =>
                      data.actions.updateProject(patch, mark == null ? mark : uploadOf(mark)),
                  ),
                () => navigation.replace(here),
              )
            }
            onCancel={() => navigation.back(here)}
          />
        </section>
      </>
    );
  }
  if (route.form === "rules") {
    if (!owner) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && <WriteRefused said={error} code={code} pageHref={here} />}
        <section className="sc-panel sc-panel-form" aria-label={words.rules.projectRules}>
          <ReadPart value={rules} problem={rulesProblem} loading={words.rules.loading}>
            {(read) => (
              <RulesForm
                rules={read.project}
                scope="project"
                template={PROJECT_RULES_TEMPLATE}
                busy={busy}
                onSubmit={(input) =>
                  void act(
                    () =>
                      data.actions.writeDocument(RULES_PATH, {
                        title: RULES_TITLE,
                        body: input.body,
                        baseVersion: input.baseVersion,
                      }),
                    () => navigation.replace(here),
                  )
                }
                onCancel={() => navigation.back(here)}
              />
            )}
          </ReadPart>
        </section>
      </>
    );
  }
  if (route.form === "pack-token") {
    if (!owner) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <PackTokenWays
          title={settings.packToken}
          intro={words.projects.packToken.intro}
          set={project.packToken !== null}
          setAt={project.packToken?.setAt}
          busy={busy}
          onStart={data.actions.connectPackToken}
          poll={data.actions.packTokenConnection}
          claim={data.actions.claimPackTokenConnection}
          onCancelConnect={data.actions.cancelPackTokenConnection}
          onConnected={() => navigation.replace(here)}
          onSubmit={(token) =>
            void act(
              () => data.actions.setPackToken(token),
              () => navigation.replace(here),
            )
          }
          onRemove={
            project.packToken === null
              ? undefined
              : () =>
                  void act(
                    () => data.actions.removePackToken(),
                    () => navigation.replace(here),
                  )
          }
          onBack={() => navigation.back(here)}
        />
      </>
    );
  }
  return (
    <>
      {head}
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      <section className="sc-panel" aria-label={settings.aria}>
        <div className="sc-section-head">
          <h2 className="sc-section-title">{words.nav.projects}</h2>
          {owner && (
            <a
              className="sc-button sc-button-secondary sc-button-sm"
              href={projectSettingsHref(key, "edit")}
            >
              {words.common.edit}
            </a>
          )}
        </div>
        <dl className="sc-facts sc-facts-plain">
          <div>
            <dt>{form.name}</dt>
            <dd>{project.name}</dd>
          </div>
          <div>
            <dt>{form.key}</dt>
            <dd>
              <code className="sc-project-key">{project.key}</code>
            </dd>
          </div>
          <div>
            <dt>{form.whoIsMember}</dt>
            <dd>{words.vocabulary.visibility[project.visibility]}</dd>
          </div>
          <div>
            <dt>{form.skillsAddress}</dt>
            <dd>
              {project.skillsAddress !== null ? (
                <code>
                  {skills?.source ?? ""}
                  {project.skillsAddress}
                </code>
              ) : skills?.address != null ? (
                settings.organizationsSkills(skills.address)
              ) : (
                settings.noSkills
              )}
            </dd>
          </div>
          <div>
            <dt>{settings.packToken}</dt>
            <dd>
              {project.packToken === null ? (
                <span className="sc-muted">{settings.packTokenNone}</span>
              ) : (
                <>
                  {settings.packTokenSet} <Time iso={project.packToken.setAt} />
                </>
              )}
              {owner && (
                <>
                  {" "}
                  <a href={projectSettingsHref(key, "pack-token")}>
                    {project.packToken === null ? settings.packTokenAdd : settings.packTokenEdit}
                  </a>
                </>
              )}
            </dd>
          </div>
          <div>
            <dt>{form.symbol}</dt>
            <dd>
              <ProjectMark project={project} size="sm" />
            </dd>
          </div>
          {project.description.length > 0 && (
            <div className="sc-facts-wide">
              <dt>{form.description}</dt>
              <dd>{project.description}</dd>
            </div>
          )}
        </dl>
      </section>
      <section className="sc-panel" aria-label={words.rules.projectRules}>
        <h2 className="sc-section-title">{words.rules.projectRules}</h2>
        <ReadPart value={rules} problem={rulesProblem} loading={words.rules.loading}>
          {(read) => (
            <RulesView
              rules={read.project}
              scope="project"
              docHref={(path) => docHref(key, path)}
              editHref={owner ? projectSettingsHref(key, "rules") : undefined}
              onArchive={
                owner
                  ? () =>
                      void act(async () => {
                        await data.actions.archiveDocument(RULES_PATH);
                        setRules(await data.actions.projectRules());
                      })
                  : undefined
              }
              busy={busy}
            />
          )}
        </ReadPart>
      </section>
      <section className="sc-panel" aria-label={words.rules.workspaceRules}>
        <div className="sc-section-head">
          <h2 className="sc-section-title">{words.rules.workspaceRules}</h2>
          <a className="sc-muted" href={settingsHref()}>
            {words.rules.onWorkspaceSettings}
          </a>
        </div>
        {/* Read with the project's, in the one answer: the same failure is said of both. */}
        {rules === undefined ? (
          rulesProblem !== undefined && <Callout tone="danger">{rulesProblem}</Callout>
        ) : (
          <RulesView rules={rules.workspace} scope="workspace" folded />
        )}
      </section>
    </>
  );
}

/**
 * The views of the settings: the workspace's, read by everyone; what the person chose to be
 * told of (ADR-0157), their own; and the browsers the person is signed in on (board #309),
 * which a console that holds a token does not offer, and so does not name.
 */
function SettingsViews(props: {
  readonly on: "workspace" | "notifications" | "sessions" | "categories" | "skill-notes";
}) {
  const words = useWords();
  const settings = words.settings;
  const views = settings.views;
  return (
    <nav className="sc-subtabs sc-settings-views" aria-label={views.aria}>
      <a
        className={cx("sc-tab", props.on === "workspace" && "sc-tab-current")}
        href={PATHS.settings}
        aria-current={props.on === "workspace" ? "page" : undefined}
      >
        {views.workspace}
      </a>
      <a
        className={cx("sc-tab", props.on === "notifications" && "sc-tab-current")}
        href={PATHS.notificationSettings}
        aria-current={props.on === "notifications" ? "page" : undefined}
      >
        {views.notifications}
      </a>
      <a
        className={cx("sc-tab", props.on === "sessions" && "sc-tab-current")}
        href={PATHS.sessions}
        aria-current={props.on === "sessions" ? "page" : undefined}
      >
        {views.sessions}
      </a>
      <a
        className={cx("sc-tab", props.on === "categories" && "sc-tab-current")}
        href={PATHS.categories}
        aria-current={props.on === "categories" ? "page" : undefined}
      >
        {settings.categories}
      </a>
      <a
        className={cx("sc-tab", props.on === "skill-notes" && "sc-tab-current")}
        href={PATHS.skillNotes}
        aria-current={props.on === "skill-notes" ? "page" : undefined}
      >
        {/* The view's one name, which its page and the way to it from the skills say too. */}
        {words.skills.notes.title}
      </a>
    </nav>
  );
}

/**
 * What is left of the notes past a page read from `offset`. The listing says no `more`: what it
 * counts says whether there is.
 */
export function notesLeftAfter(
  page: Pick<RestPackNotes, "items" | "total">,
  offset: number,
): number | undefined {
  const held = offset + page.items.length;
  return restOf({ total: page.total, more: page.total > held, held });
}

/**
 * The notes on the skills (ADR-0178), a view of the settings: what a run showed a skill to
 * lack, as the console answers them to whoever opens the page, everyone's to whoever keeps the
 * skills and to an administrator, their own to anyone else; with the way to close an open one,
 * which the same people may. The open ones, the oldest first; the closed ones with them on
 * asking.
 */
function SkillNotesPage(props: { readonly data: ConsoleData }) {
  const words = useWords();
  const said = words.skills.notes;
  const { data } = props;
  const { packNotes, closePackNote } = data.actions;
  const administrator = data.me?.person?.role === "admin";
  const [closed, setClosed] = useState(false);
  const [found, setFound] = useState<RestPackNotes | undefined>(undefined);
  const [notes, setNotes] = useState<readonly RestPackNote[]>([]);
  // How many the console holds past those read, as it counts them (ADR-0275).
  const [rest, setRest] = useState<number | undefined>(0);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { busy, error, act } = useAction();
  const moreWords = useMoreWords();
  const state = closed ? "all" : "open";
  useEffect(() => {
    const controller = new AbortController();
    setProblem(undefined);
    packNotes({ state, limit: RECORD_PAGE_SIZE }, controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) {
          setFound(answer);
          setNotes(answer.items);
          setRest(notesLeftAfter(answer, 0));
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setProblem(errorWords(failure, said.couldNotLoad, words));
        }
      });
    return () => controller.abort();
  }, [packNotes, state, said.couldNotLoad, words]);
  const readMore = () =>
    void act(async () => {
      // A note closed here is still shown, and is no longer among the open ones the console counts from.
      const offset = closed ? notes.length : notes.filter((note) => note.state === "open").length;
      const page = await packNotes({ state, limit: RECORD_PAGE_SIZE, offset });
      setNotes((current) => [...current, ...page.items]);
      setRest(notesLeftAfter(page, offset));
    });
  const shownProblem = problem ?? error;
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.settings.title}</h1>
      </div>
      {!holdsToken(data) && <SettingsViews on="skill-notes" />}
      {shownProblem !== undefined && <Callout tone="danger">{shownProblem}</Callout>}
      {found === undefined ? (
        shownProblem === undefined && (
          <div className="sc-loading">
            <Spinner label={said.loading} />
          </div>
        )
      ) : (
        <section className="sc-panel" aria-label={said.title}>
          <div className="sc-section-head">
            <h2 className="sc-section-title">
              {said.title} <span className="sc-column-count">{found.open}</span>
            </h2>
            {administrator && (
              <a
                className="sc-button sc-button-secondary sc-button-sm"
                href={settingsHref("skills")}
              >
                {words.common.edit}
              </a>
            )}
          </div>
          <div className="sc-skill-notes-lead">
            <p className="sc-settings-hint">
              <SkillKeeperLine kept={found.kept} keeper={found.keeper} />
            </p>
            <p className="sc-settings-hint">{found.everyones ? said.everyones : said.own}</p>
            <p className="sc-settings-hint">{found.everyones ? said.closing : said.closingOwn}</p>
            <label className="sc-check">
              <input
                type="checkbox"
                checked={closed}
                // Not while the rest of the list there is read, which would be put under the other's.
                disabled={busy}
                onChange={(event) => setClosed(event.target.checked)}
              />
              {said.showClosed}
            </label>
          </div>
          {notes.length === 0 ? (
            <EmptyState title={said.empty.title} body={said.empty.body} />
          ) : (
            <SkillNoteList
              notes={notes}
              busy={busy}
              // Whoever the console answers everyone's notes keeps the skills, or administers.
              keeps={found.everyones}
              onClose={(id, input) =>
                void act(async () => {
                  const note = await closePackNote(id, input);
                  setNotes((current) => current.map((one) => (one.id === id ? note : one)));
                  setFound((current) =>
                    current === undefined
                      ? current
                      : { ...current, open: Math.max(0, current.open - 1) },
                  );
                })
              }
            />
          )}
          {(rest === undefined || rest > 0) && (
            <div className="sc-skill-notes-more">
              <Button variant="ghost" size="sm" disabled={busy} onClick={readMore}>
                {moreWords(rest, RECORD_PAGE_SIZE)}
              </Button>
            </div>
          )}
        </section>
      )}
    </>
  );
}

/**
 * The browsers whoever is signed in is signed in on (board #309), and their past sign-ins
 * (ADR-0256): read when the page opens, and again once one of them, or all the others, are
 * signed out, which is then among the past ones.
 */
function SessionsPage(props: {
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
}) {
  const words = useWords();
  const { data, components } = props;
  const { busy, error, act } = useAction();
  const [sessions, setSessions] = useState<RestSessions | undefined>(undefined);
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const read = data.actions.sessions;
  useEffect(() => {
    const controller = new AbortController();
    read(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setSessions(found);
        }
      })
      .catch((caught: unknown) => {
        if (!controller.signal.aborted) {
          setFailure(errorWords(caught, words.common.somethingWentWrong, words));
        }
      });
    return () => controller.abort();
  }, [read, words]);
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.settings.title}</h1>
      </div>
      <SettingsViews on="sessions" />
      {(error ?? failure) !== undefined && <Callout tone="danger">{error ?? failure}</Callout>}
      {sessions === undefined ? (
        failure === undefined && (
          <div className="sc-loading">
            <Spinner label={words.sessions.loading} />
          </div>
        )
      ) : (
        <components.SessionList
          sessions={sessions.items}
          idleDays={sessions.idleDays}
          past={sessions.past}
          historyDays={sessions.historyDays}
          busy={busy}
          onEnd={(session) =>
            void act(async () => {
              // Read again whether it went or not: one ended from elsewhere, or whose time
              // ended, is not found, and its row goes all the same.
              try {
                await data.actions.endSession(session.id);
              } finally {
                setSessions(await read());
              }
            })
          }
          onEndOthers={() =>
            void act(async () => {
              try {
                await data.actions.endOtherSessions();
              } finally {
                setSessions(await read());
              }
            })
          }
        />
      )}
    </>
  );
}

/**
 * The archived projects the person may see (ADR-0193), on the workspace's settings: each a way
 * to its pages, where an administrator restores it. Nothing where there is none; where they
 * could not be read, that is said, so that a failure never reads as none.
 */
export function ArchivedProjects(props: {
  readonly projects: readonly RestProject[];
  /** What went wrong reading them, in the reader's words; nothing where they were read. */
  readonly problem: string | undefined;
}) {
  const settings = useWords().projects.settings;
  const { projects, problem } = props;
  if (projects.length === 0 && problem === undefined) {
    return null;
  }
  return (
    <section className="sc-panel" aria-label={settings.archivedProjects}>
      <h2 className="sc-section-title">{settings.archivedProjects}</h2>
      {problem !== undefined && <Callout tone="danger">{problem}</Callout>}
      {projects.length > 0 && (
        <ul className="sc-link-list">
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectMark project={project} size="sm" />
              <a href={projectSettingsHref(project.key)}>{project.name}</a>
              <code className="sc-project-key">{project.key}</code>
              {project.archivedAt !== null && (
                <span className="sc-muted">
                  {settings.archived} <Time iso={project.archivedAt} precision="day" />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The workspace's settings (ADR-0023, ADR-0120): its rules, the console's own with what an
 * administrator adds for the organization under them; its categories, kept on their own page;
 * and where its skills come from, which whoever runs the console set. Read by everyone; what
 * is added to the rules is written by an administrator.
 */
function WorkspaceSettingsPage(props: {
  readonly form: "rules" | "workspace" | "services" | "pack-token" | "skills" | undefined;
  readonly data: ConsoleData;
  readonly client: ConsoleClient;
  readonly navigation: Navigation;
  readonly language: string;
  /** How an attempt to connect the Workspace's directory came back (ADR-0242), and the project Google named. */
  readonly directory?: string | undefined;
  readonly project?: string | undefined;
}) {
  const words = useWords();
  const { form, data, client, navigation, language } = props;
  const { busy, error, code, act } = useAction();
  const administrator = data.me?.person?.role === "admin";
  // How who is in is read (ADR-0242, ADR-0243): an administrator's to see and to act on.
  const [directories, setDirectories] = useState<RestMemberDirectories | undefined>(undefined);
  const [directoriesUnread, setDirectoriesUnread] = useState<Unread>();
  useEffect(() => {
    if (!administrator || form !== undefined) {
      return;
    }
    const controller = new AbortController();
    data.actions
      .memberDirectories(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setDirectories(found);
          setDirectoriesUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setDirectoriesUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [data.actions, administrator, form]);
  // What the workspace holds against what it may (ADR-0365): an administrator's to read.
  const [usage, setUsage] = useState<RestWorkspaceUsage | undefined>(undefined);
  const [usageUnread, setUsageUnread] = useState<Unread>();
  useEffect(() => {
    if (!administrator || form !== undefined) {
      return;
    }
    const controller = new AbortController();
    data.actions
      .workspaceUsage(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setUsage(found);
          setUsageUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUsageUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [data.actions, administrator, form]);
  const workspace = data.me?.workspace;
  const skills = workspace?.skills;
  const [rules, setRules] = useState<RestRules | undefined>(undefined);
  // A read of the rules that failed, said in their place: left unsaid, it reads as a wait
  // without end.
  const [rulesUnread, setRulesUnread] = useState<Unread>();
  useEffect(() => {
    const controller = new AbortController();
    data.actions
      .rules(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setRules(found);
          setRulesUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setRulesUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [data.actions]);
  const rulesProblem =
    rulesUnread === undefined
      ? undefined
      : errorWords(rulesUnread.failure, words.rules.couldNotLoad, words);
  // The archived projects the person may see (ADR-0193), each a way to its pages, where an
  // administrator restores it: nothing else on the pages lists one.
  const [archivedProjects, setArchivedProjects] = useState<readonly RestProject[]>([]);
  // A read that failed is kept and said: left unsaid, it would read as no archived project.
  const [archivedUnread, setArchivedUnread] = useState<{ readonly failure: unknown }>();
  useEffect(() => {
    const controller = new AbortController();
    data.actions
      .archivedProjects(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setArchivedProjects(found);
          setArchivedUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setArchivedUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [data.actions]);
  // Who keeps the skills and how many notes wait (ADR-0178), as the console says them to
  // whoever asks: a keeper the reader may not see is not named.
  const [kept, setKept] = useState<RestPackNotes | undefined>(undefined);
  // A read of them that failed is said under the skills: left unsaid, the rows are not there,
  // as on a console that keeps no notes.
  const [keptUnread, setKeptUnread] = useState<Unread>();
  const readNotes = data.actions.packNotes;
  useEffect(() => {
    const controller = new AbortController();
    readNotes({ state: "open", limit: 1 }, controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setKept(found);
          setKeptUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setKeptUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [readNotes]);

  const head = (
    <div className="sc-page-head">
      <h1 className="sc-page-title">{words.settings.title}</h1>
    </div>
  );
  if (form === "skills") {
    if (!administrator || workspace === undefined) {
      return <NothingHere />;
    }
    const keeperId = workspace.skills.keeperId ?? null;
    return (
      <>
        {head}
        {error !== undefined && (
          <Callout tone="danger" intoView>
            {error}
          </Callout>
        )}
        <section className="sc-panel sc-panel-form" aria-label={words.settings.skillsKeeper.aria}>
          <h2 className="sc-section-title">{words.settings.skillsKeeper.aria}</h2>
          <WorkspaceSkillsForm
            // The people arrive after the page: the form begins again with who keeps the skills.
            key={data.loaded ? "loaded" : "loading"}
            keeper={
              keeperId === null ? undefined : data.people.find((person) => person.id === keeperId)
            }
            roundAt={workspace.skills.roundAt ?? null}
            people={data.people}
            busy={busy}
            onSubmit={(patch) =>
              void act(
                async () => {
                  await data.actions.updateWorkspace(patch);
                  // The panel says who keeps the skills as the console answers it: asked again.
                  setKept(await readNotes({ state: "open", limit: 1 }));
                },
                () => navigation.replace(PATHS.settings),
              )
            }
            onCancel={() => navigation.back(PATHS.settings)}
          />
        </section>
      </>
    );
  }
  if (form === "rules") {
    if (!administrator) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && <WriteRefused said={error} code={code} pageHref={PATHS.settings} />}
        <section className="sc-panel sc-panel-form" aria-label={words.rules.title}>
          <ReadPart value={rules} problem={rulesProblem} loading={words.rules.loading}>
            {(read) => (
              <RulesForm
                rules={read}
                scope="workspace"
                template=""
                busy={busy}
                onSubmit={(input) =>
                  void act(
                    async () => {
                      setRules(
                        await data.actions.writeRules({
                          body: input.body,
                          baseVersion: input.baseVersion,
                        }),
                      );
                    },
                    () => navigation.replace(PATHS.settings),
                  )
                }
                onCancel={() => navigation.back(PATHS.settings)}
              />
            )}
          </ReadPart>
        </section>
      </>
    );
  }
  if (form === "pack-token") {
    if (!administrator || workspace === undefined) {
      return <NothingHere />;
    }
    const held = workspace.skills.packToken ?? null;
    return (
      <>
        {head}
        {error !== undefined && (
          <Callout tone="danger" intoView>
            {error}
          </Callout>
        )}
        <PackTokenWays
          title={words.settings.skillsToken}
          intro={words.settings.skillsTokenIntro}
          set={held !== null}
          setAt={held?.setAt}
          busy={busy}
          onStart={data.actions.connectWorkspacePackToken}
          poll={data.actions.workspacePackTokenConnection}
          claim={data.actions.claimWorkspacePackTokenConnection}
          onCancelConnect={data.actions.cancelWorkspacePackTokenConnection}
          onConnected={() => navigation.replace(PATHS.settings)}
          onSubmit={(token) =>
            void act(
              () => data.actions.setWorkspacePackToken(token),
              () => navigation.replace(PATHS.settings),
            )
          }
          onRemove={
            held === null
              ? undefined
              : () =>
                  void act(
                    () => data.actions.removeWorkspacePackToken(),
                    () => navigation.replace(PATHS.settings),
                  )
          }
          onBack={() => navigation.back(PATHS.settings)}
        />
      </>
    );
  }
  if (form === "services") {
    if (!administrator || workspace === undefined) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && (
          <Callout tone="danger" intoView>
            {error}
          </Callout>
        )}
        <section className="sc-panel sc-panel-form" aria-label={words.settings.services.aria}>
          <div className="sc-section-head">
            <h2 className="sc-section-title">{words.settings.services.title}</h2>
          </div>
          <p className="sc-settings-hint">{words.settings.services.intro}</p>
          <WorkspaceServicesForm
            workspace={workspace}
            signIn={data.me?.signIn}
            busy={busy}
            onSubmit={(_patch, laidOn) =>
              void act(
                () =>
                  saveLaid(
                    async () => (await client.me()).workspace,
                    laidOn,
                    data.actions.updateWorkspace,
                  ),
                () => navigation.replace(PATHS.settings),
              )
            }
            onCancel={() => navigation.back(PATHS.settings)}
          />
        </section>
      </>
    );
  }
  if (form === "workspace") {
    if (!administrator || workspace === undefined) {
      return <NothingHere />;
    }
    return (
      <>
        {head}
        {error !== undefined && (
          <Callout tone="danger" intoView>
            {error}
          </Callout>
        )}
        <section className="sc-panel sc-panel-form" aria-label={words.settings.workspace.aria}>
          <h2 className="sc-section-title">{words.settings.workspace.title}</h2>
          <WorkspaceSettingsForm
            workspace={workspace}
            busy={busy}
            onSubmit={(patch) =>
              void act(
                () => data.actions.updateWorkspace(patch),
                () => navigation.replace(PATHS.settings),
              )
            }
            onCancel={() => navigation.back(PATHS.settings)}
          />
        </section>
      </>
    );
  }
  return (
    <>
      {head}
      {!holdsToken(data) && <SettingsViews on="workspace" />}
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {workspace !== undefined && (
        <section className="sc-panel" aria-label={words.settings.workspace.aria}>
          <div className="sc-section-head">
            <h2 className="sc-section-title">{words.settings.workspace.title}</h2>
            {administrator && (
              <a
                className="sc-button sc-button-secondary sc-button-sm"
                href={settingsHref("workspace")}
              >
                {words.common.edit}
              </a>
            )}
          </div>
          <WorkspaceSettingsView workspace={workspace} console={data.me?.console} />
        </section>
      )}
      {workspace !== undefined && (
        <section className="sc-panel" aria-label={words.settings.services.aria}>
          <div className="sc-section-head">
            <h2 className="sc-section-title">{words.settings.services.title}</h2>
            {administrator && (
              <a
                className="sc-button sc-button-secondary sc-button-sm"
                href={settingsHref("services")}
              >
                {words.common.edit}
              </a>
            )}
          </div>
          <p className="sc-settings-hint">{words.settings.services.intro}</p>
          <WorkspaceServicesView workspace={workspace} />
        </section>
      )}
      {administrator && directoriesUnread !== undefined && (
        <Callout tone="danger">
          {errorWords(directoriesUnread.failure, words.settings.directory.notLoaded, words)}
        </Callout>
      )}
      {administrator &&
        directories !== undefined &&
        (directories.organization !== null || directories.google !== null) && (
          <MemberDirectories
            directories={directories}
            people={data.people}
            attempt={props.directory}
            project={props.project}
            busy={busy}
            onRead={() =>
              void act(async () => {
                setDirectories(await data.actions.readMemberDirectories());
              })
            }
            onDisconnect={() =>
              void act(async () => {
                setDirectories(await data.actions.disconnectWorkspaceDirectory());
              })
            }
          />
        )}
      {administrator && (
        <section className="sc-panel" aria-label={words.settings.usage.title}>
          <h2 className="sc-section-title">{words.settings.usage.title}</h2>
          <p className="sc-settings-hint">{words.settings.usage.intro}</p>
          <ReadPart
            value={usage}
            problem={
              usageUnread === undefined
                ? undefined
                : errorWords(usageUnread.failure, words.settings.usage.notLoaded, words)
            }
            loading={words.settings.usage.loading}
          >
            {(read) => <WorkspaceUsageView usage={read} />}
          </ReadPart>
        </section>
      )}
      <section className="sc-panel" aria-label={words.rules.title}>
        <h2 className="sc-section-title">{words.rules.title}</h2>
        <ReadPart value={rules} problem={rulesProblem} loading={words.rules.loading}>
          {(read) => (
            <RulesView
              rules={read}
              scope="workspace"
              editHref={administrator ? settingsHref("rules") : undefined}
              onArchive={
                administrator
                  ? () =>
                      void act(async () => {
                        setRules(await data.actions.archiveRules());
                      })
                  : undefined
              }
              busy={busy}
            />
          )}
        </ReadPart>
      </section>
      {administrator && (
        <section className="sc-panel" aria-label={words.plugins.settings.title}>
          <h2 className="sc-section-title">{words.plugins.settings.title}</h2>
          {data.plugins.length === 0 ? (
            <p className="sc-settings-hint">{words.plugins.settings.empty.body}</p>
          ) : (
            <PluginSettingsList
              plugins={data.plugins}
              language={language}
              href={(plugin) => pluginSettingsHref(plugin.key)}
            />
          )}
        </section>
      )}
      <ArchivedProjects
        projects={archivedProjects}
        problem={
          archivedUnread === undefined
            ? undefined
            : errorWords(
                archivedUnread.failure,
                words.projects.settings.archivedProjectsNotRead,
                words,
              )
        }
      />
      <section className="sc-panel" aria-label={words.settings.categories}>
        <h2 className="sc-section-title">{words.settings.categories}</h2>
        {data.categories.length > 0 && (
          <p className="sc-category-chips">
            {data.categories.map((category) => (
              <CategoryBadge key={category.key} category={category} />
            ))}
          </p>
        )}
        <LinkButton href={PATHS.categories}>{words.settings.manageCategories}</LinkButton>
      </section>
      {skills !== undefined && (
        <section className="sc-panel" aria-label={words.settings.skills}>
          <div className="sc-section-head">
            <h2 className="sc-section-title">{words.settings.skills}</h2>
            {administrator && (
              <a
                className="sc-button sc-button-secondary sc-button-sm"
                href={settingsHref("skills")}
              >
                {words.common.edit}
              </a>
            )}
          </div>
          {keptUnread !== undefined && (
            <Callout tone="danger">
              {errorWords(keptUnread.failure, words.skills.notes.couldNotLoad, words)}
            </Callout>
          )}
          <dl className="sc-facts sc-facts-plain">
            <div>
              <dt>{words.settings.skillsSource}</dt>
              <dd>
                <a href={skills.source} target="_blank" rel="noopener noreferrer">
                  {skills.source}
                </a>
              </dd>
            </div>
            <div>
              <dt>{words.settings.skillsAddress}</dt>
              <dd>
                {skills.address === null ? (
                  words.settings.noSkillsAddress
                ) : (
                  <a
                    href={`${skills.source}${skills.address}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <code>{skills.address}</code>
                  </a>
                )}
              </dd>
            </div>
            {skills.address !== null && (
              <div>
                <dt>{words.settings.skillsToken}</dt>
                <dd>
                  {skills.packToken == null ? (
                    <span className="sc-muted">{words.projects.settings.packTokenNone}</span>
                  ) : (
                    <>
                      {words.projects.settings.packTokenSet} <Time iso={skills.packToken.setAt} />
                    </>
                  )}
                  {administrator && (
                    <>
                      {" "}
                      <a href={settingsHref("pack-token")}>
                        {skills.packToken == null
                          ? words.projects.settings.packTokenAdd
                          : words.projects.settings.packTokenEdit}
                      </a>
                    </>
                  )}
                </dd>
              </div>
            )}
            {kept !== undefined && (
              <>
                <div>
                  <dt>{words.settings.skillsKeeper.keeper}</dt>
                  <dd>
                    {!kept.kept ? (
                      words.settings.skillsKeeper.nobodyReads
                    ) : kept.keeper === null ? (
                      words.settings.skillsKeeper.unseen
                    ) : (
                      <PersonChip person={kept.keeper} />
                    )}
                  </dd>
                </div>
                {kept.kept && (
                  <div>
                    <dt>{words.settings.skillsKeeper.round}</dt>
                    <dd>{kept.roundAt ?? words.settings.skillsKeeper.noRound}</dd>
                  </div>
                )}
                <div>
                  <dt>{words.settings.skillsKeeper.notes}</dt>
                  <dd>
                    <a href={PATHS.skillNotes}>
                      {kept.everyones
                        ? words.settings.skillsKeeper.open(kept.open)
                        : words.settings.skillsKeeper.openOwn(kept.open)}
                    </a>
                  </dd>
                </div>
              </>
            )}
          </dl>
          <p className="sc-muted">{words.settings.skillsFromConfiguration}</p>
        </section>
      )}
    </>
  );
}

/** A file a person chose, as the client sends it: its name, its bytes and the type the browser says. */
/** Whether a person is in: who a picker of workers and of members offers (ADR-0022). */
const inWorkspace = (person: { readonly status: "active" | "deactivated" }): boolean =>
  person.status === "active";

/**
 * Who may be named to judge a task of the project the page is on (ADR-0215), as the console
 * holds a reviewer to it: whoever may work in the project, which is its members who are in and
 * the administrators. What the form offers is what the console takes; one it refuses all the
 * same, a member taken out meanwhile, is said at the field.
 */
export function reviewersOf(
  members: readonly RestMember[],
  people: readonly RestPerson[],
): readonly RestPerson[] {
  const listed = members.map((member) => member.person).filter(inWorkspace);
  const among = new Set(listed.map((person) => person.id));
  return [
    ...listed,
    ...people.filter(
      (person) => person.role === "admin" && inWorkspace(person) && !among.has(person.id),
    ),
  ];
}

const uploadOf = (file: File): FileUpload => ({
  name: file.name,
  bytes: file,
  ...(file.type === "" ? {} : { contentType: file.type }),
});

/** What is asked for as it is drawn, so that what the asking throws is held by the boundary around it. */
function Asked(props: { readonly render: () => ReactNode }) {
  return props.render();
}

function NothingHere() {
  const words = useWords();
  return (
    <EmptyState
      title={words.common.nothingHere.title}
      body={words.common.nothingHere.body}
      action={<LinkButton href={PATHS.projects}>{words.nav.projects}</LinkButton>}
    />
  );
}

/** One person's agents, for an administrator: read on their own, and taken away from here. */
function PersonAgentsPage(props: {
  readonly id: string;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
}) {
  const words = useWords();
  const { id, data, components } = props;
  const me = data.me?.person ?? undefined;
  const administrator = me?.role === "admin";
  const person = data.people.find((candidate) => candidate.id === id);
  const [tokens, setTokens] = useState<readonly RestToken[] | undefined>(undefined);
  // A read that failed, said in the list's place: left unsaid, it reads as a wait without end.
  const [unread, setUnread] = useState<Unread>();
  const [generation, setGeneration] = useState(0);
  const { busy, error, act } = useAction();
  const { personTokens } = data.actions;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `generation` is the trigger
  useEffect(() => {
    if (!administrator) {
      return;
    }
    const controller = new AbortController();
    personTokens(id, controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) {
          setTokens(answer.items);
          setUnread(undefined);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUnread({ failure });
        }
      });
    return () => controller.abort();
  }, [id, administrator, personTokens, generation]);
  if (!administrator) {
    return (
      <EmptyState
        title={words.people.onlyAdmin.title}
        body={words.people.onlyAdmin.body}
        action={<LinkButton href={PATHS.agents}>{words.nav.agents}</LinkButton>}
      />
    );
  }
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">
          {words.people.agentsOf(person === undefined ? "?" : personName(person))}
        </h1>
        <LinkButton href={PATHS.people}>{words.nav.people}</LinkButton>
      </div>
      {error !== undefined && <Callout tone="danger">{error}</Callout>}
      {unread !== undefined && (
        <Callout tone="danger">
          {errorWords(unread.failure, words.people.couldNotLoadAgents, words)}
        </Callout>
      )}
      {tokens === undefined ? (
        unread === undefined && (
          <div className="sc-loading">
            <Spinner label={words.people.loadingAgents} />
          </div>
        )
      ) : (
        <components.TokenList
          tokens={tokens}
          busy={busy}
          consoleVersion={data.me?.console.version}
          onRevoke={(token) =>
            void act(async () => {
              await data.actions.revokePersonToken(id, token.id);
              setGeneration((current) => current + 1);
            })
          }
          empty={<EmptyState title={words.people.noAgent} />}
        />
      )}
    </>
  );
}

/** What a plate's page shows: the tasks, open and lately closed, and the decisions waiting on the person's own. */
interface Plate {
  readonly tasks: RestWorkBrief["tasks"];
  readonly closed: RestWorkBrief["closed"];
  /** What is up for the member's verdict (ADR-0215), where the console answers it: on their own plate, and on another's for whoever oversees them (ADR-0253). */
  readonly reviews: RestWorkBrief["reviews"];
  /** What names the member its reviewer and is not up for review yet, for the week (ADR-0253). */
  readonly reviewing: RestWorkBrief["reviewing"];
  readonly decisions?: RestWorkBrief["decisions"] | undefined;
}

/**
 * A plate, read when the page is opened: the person's own, or another person's for whoever
 * oversees them. The week at the top is the address's.
 */
/**
 * What a person's own pages showed last, by what each read: come back to, a page stands at once
 * with what it showed and reads again behind it, rather than wait on the server every time a
 * tab is pressed. Forgotten when the person signs out, or another signs in.
 */
const shownBefore = new Map<string, unknown>();

function rememberedAs<T>(key: string): T | undefined {
  return shownBefore.get(key) as T | undefined;
}

/** How long an answer asked for early stands for the page's own; past it, the page reads anew. */
const EARLY_FRESH_MS = 30_000;
/**
 * What the page the console opened on asked for along with who is signed in, by the name the
 * page takes it under: its own data a round trip sooner than once the person and the workspace
 * are known. Taken once, by the page it was asked for.
 */
const askedEarly = new Map<string, { readonly answer: Promise<unknown>; readonly at: number }>();
function askEarly(name: string, ask: () => Promise<unknown>): void {
  if (!askedEarly.has(name)) {
    const answer = ask();
    answer.catch(() => undefined);
    askedEarly.set(name, { answer, at: Date.now() });
  }
}
/** Whether something was asked for early under the name and is still fresh: its page opens with the console. */
function askedEarlyFor(name: string): boolean {
  const asked = askedEarly.get(name);
  return asked !== undefined && Date.now() - asked.at <= EARLY_FRESH_MS;
}
/** The answer asked for early under the name, once, while it is fresh; nothing otherwise. */
function takeEarly<T>(name: string): Promise<T> | undefined {
  const asked = askedEarly.get(name);
  askedEarly.delete(name);
  return asked !== undefined && Date.now() - asked.at <= EARLY_FRESH_MS
    ? (asked.answer as Promise<T>)
    : undefined;
}

/** What the notices of the front page are asked for early and remembered by. */
const NOTICES = "notices";
/** How long the front page waits for them before it is drawn without: a console that answers its lists and not these keeps nobody from their work. */
const NOTICES_AWAITED_MS = 1500;

/**
 * The front page with what broke or is about to end for the reader (ADR-0404), read as the page
 * opens and kept while it shows it. Come back to, it stands at once with what it showed.
 */
function FrontPage(props: Omit<Parameters<typeof ProjectsPage>[0], "notices">) {
  const { client, data } = props;
  const read = useCallback(
    async (signal: AbortSignal) => {
      try {
        const answer = await (takeEarly<RestNotices>(NOTICES)?.catch(() =>
          client.notices(signal),
        ) ?? client.notices(signal));
        shownBefore.set(NOTICES, answer);
        return answer;
      } catch (failure) {
        if (goneFor(failure)) {
          shownBefore.delete(NOTICES);
        }
        throw failure;
      }
    },
    [client],
  );
  const notices = useRead(data.actions, read, { on: "me" });
  const [late, setLate] = useState(false);
  useEffect(() => {
    const waited = setTimeout(() => setLate(true), NOTICES_AWAITED_MS);
    return () => clearTimeout(waited);
  }, []);
  const value = notices.value ?? rememberedAs<RestNotices>(NOTICES);
  const known = value !== undefined || notices.failed !== undefined || late;
  return <ProjectsPage {...props} notices={known ? { ...notices, value } : undefined} />;
}

function PlatePage(props: {
  readonly components: ConsoleComponents;
  /** Reads the plate; stable across renders, since the page reads again whenever it changes. */
  readonly load: (signal: AbortSignal) => Promise<Plate>;
  /** Keeps the plate current while the page shows it (ADR-0304). */
  readonly keep: ConsoleActions["keep"];
  /** What the plate is remembered by, with whose it is: come back to, the page shows it at once and reads again. */
  readonly remember: string;
  /** The name the plate was asked for under as the console opened (`askEarly`), where it was; taken once. */
  readonly early?: string | undefined;
  readonly title: string;
  /** Where the plate is a view of a page with a head of its own, an agent account's: no second head. */
  readonly headless?: boolean | undefined;
  /** A line under the title: what the member whose plate it is does (ADR-0084), where a title says. */
  readonly lead?: string | undefined;
  /** What stands beside the title: the way back, on another person's plate. */
  readonly aside?: ReactNode;
  /** What stands under the head and over the plate: the agents that need the person, on their own. */
  readonly under?: ReactNode;
  /** A day of the week shown at the top, from the address; today's week when it names none. */
  readonly week: string | undefined;
  readonly weekHref: (day: string) => string;
  readonly loading: string;
  readonly couldNotLoad: string;
  readonly empty: { readonly title: string; readonly body: string };
  /** What a refusal says where the plate may not be the asker's to see; the server's words otherwise. */
  readonly refused?: { readonly title: string; readonly body: string } | undefined;
  /** The day the week begins on, as the workspace says (ADR-0035). */
  readonly weekStart?: WeekStart | undefined;
  /** Whether the plate is another member's: what is up for a verdict is headed as theirs. */
  readonly theirs?: boolean | undefined;
}) {
  const words = useWords();
  const { components, load, keep, couldNotLoad, refused, remember, early } = props;
  const [plate, setPlate] = useState<Plate | undefined>(() => rememberedAs<Plate>(remember));
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [forbidden, setForbidden] = useState(false);
  useEffect(() => {
    setPlate(rememberedAs<Plate>(remember));
    setProblem(undefined);
    setForbidden(false);
    // What was asked for as the console opened is taken; else the plate is read now.
    let asked = early === undefined ? undefined : takeEarly<Plate>(early);
    let answered = false;
    // Kept while the page shows it: what is done elsewhere to a task or a decision on the
    // plate is on it without the page being opened again. What is the person's own says so at
    // once, and what happens in any project no more often than every half a minute.
    const kept = keep<Plate>({
      again: "told",
      on: ["me"],
      shownOn: ["project:"],
      read: (signal) => {
        const first = asked;
        asked = undefined;
        return first === undefined ? load(signal) : first.catch(() => load(signal));
      },
      take: (answer) => {
        answered = true;
        shownBefore.set(remember, answer);
        setPlate(answer);
        setProblem(undefined);
        setForbidden(false);
      },
      failed: (failure) => {
        const gone = goneFor(failure);
        if (gone) {
          shownBefore.delete(remember);
          setPlate(undefined);
        }
        if (
          refused !== undefined &&
          failure instanceof ApiError &&
          failure.code === "auth.forbidden"
        ) {
          setForbidden(true);
        } else if (gone || !answered) {
          // A later read that failed is the keeper's to try again, over what stands.
          setProblem(errorWords(failure, couldNotLoad, words));
        }
      },
    });
    kept.again().catch(() => undefined);
    kept.shown();
    return () => kept.stop();
  }, [load, keep, couldNotLoad, refused, remember, early, words]);
  return (
    <>
      {props.headless !== true && (
        <div className="sc-page-head">
          <h1 className="sc-page-title">{props.title}</h1>
          {props.lead !== undefined && <p className="sc-page-lead">{props.lead}</p>}
          {props.aside}
        </div>
      )}
      {props.under}
      {problem !== undefined && <Callout tone="danger">{problem}</Callout>}
      {forbidden && refused !== undefined ? (
        <EmptyState
          title={refused.title}
          body={refused.body}
          action={<LinkButton href={PATHS.work}>{words.nav.work}</LinkButton>}
        />
      ) : plate === undefined ? (
        problem === undefined && (
          <div className="sc-loading">
            <Spinner label={props.loading} />
          </div>
        )
      ) : plate.tasks.length === 0 &&
        plate.closed.length === 0 &&
        plate.reviews.length === 0 &&
        plate.reviewing.length === 0 &&
        (plate.decisions?.length ?? 0) === 0 ? (
        <EmptyState title={props.empty.title} body={props.empty.body} />
      ) : (
        <components.WorkList
          work={plate}
          week={props.week}
          weekStart={props.weekStart}
          theirs={props.theirs}
          taskHref={(projectKey, task) => taskHref(projectKey, task.number)}
          decisionHref={(projectKey, decisionId) => decisionHref(projectKey, decisionId)}
          weekHref={props.weekHref}
        />
      )}
    </>
  );
}

/**
 * One decision wherever it is (ADR-0068): in a project the person may see, or one that reaches
 * them from elsewhere, addressed to them, raised by them, or a plugin's addressed to someone
 * they manage; answered here where they may. The address a plugin's page sends a person to,
 * who may not be in the project the decision waits in.
 */
function MyDecisionPage(props: { readonly id: string; readonly data: ConsoleData }) {
  const words = useWords();
  const { id, data } = props;
  const { reachDecision, answerReachedDecision, addressDecisionIn, membersOf } = data.actions;
  const [reached, setReached] = useState<RestReachedDecision | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { busy, error, act } = useAction();
  const couldNotLoad = words.myDecisions.couldNotLoad;
  useEffect(() => {
    const controller = new AbortController();
    setReached(undefined);
    setProblem(undefined);
    reachDecision(id, controller.signal).then(
      (found) => {
        if (!controller.signal.aborted) {
          setReached(found);
        }
      },
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setProblem(errorWords(failure, couldNotLoad, words));
        }
      },
    );
    return () => controller.abort();
  }, [reachDecision, id, couldNotLoad, words]);
  const shown = problem ?? error;
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.decisions.one}</h1>
        <LinkButton href={PATHS.decisions}>{words.myDecisions.title}</LinkButton>
      </div>
      {shown !== undefined && <Callout tone="danger">{shown}</Callout>}
      {reached === undefined ? (
        shown === undefined && (
          <div className="sc-loading">
            <Spinner label={words.myDecisions.loading} />
          </div>
        )
      ) : (
        <ReachedDecision
          reached={reached}
          onAnswer={(_decision, input) =>
            void act(async () => {
              const show = (decision: RestDecision) =>
                setReached((current) =>
                  current === undefined ? current : { ...current, decision },
                );
              try {
                show(await answerReachedDecision(id, input));
              } catch (failure) {
                // Refused, since it asks something else by now: shown, to be answered anew.
                if (failure instanceof ApiError && failure.decision !== undefined) {
                  show(failure.decision);
                }
                throw failure;
              }
            })
          }
          addressing={{
            people: () => membersOf(reached.project.key),
            me: data.me?.person ?? undefined,
            onAddress: (_decision, deciders) =>
              void act(async () => {
                const addressed = await addressDecisionIn(
                  reached.project.key,
                  id,
                  deciders.map((person) => person.id),
                );
                setReached((current) =>
                  current === undefined ? current : { ...current, decision: addressed },
                );
              }),
          }}
          busy={busy}
        />
      )}
    </>
  );
}

/** What is on the person's own plate, across their projects. */
/** One part of a person's decisions, read a page at a time, as the page shows it. */
interface DecisionsRead {
  readonly items: RestMyDecisions["items"] | undefined;
  /** How many the console holds past those read, as it counts them (ADR-0275). */
  readonly rest: number | undefined;
  readonly busy: boolean;
  readonly problem: string | undefined;
  readonly readMore: () => void;
  /** Reads the part again now, as far as the page holds it: answered once it is shown, or could not be read. */
  readonly reload: () => Promise<void>;
}

/** The first page of a part of a person's decisions as it was shown last, remembered for the next time. */
interface RememberedDecisions {
  readonly items: RestMyDecisions["items"];
  readonly rest: number | undefined;
}

/**
 * The parts a person's decisions are read in (ADR-0291), each a list of its own at the console:
 * what waits for their answer, what they asked of someone else that still waits, and the
 * answered ones of each kind, which make the record.
 */
const DECISION_PARTS = {
  addressed: { raised: false, open: true },
  raised: { raised: true, open: true },
  answered: { raised: false, open: false },
  answeredRaised: { raised: true, open: false },
} as const;
type DecisionPart = keyof typeof DECISION_PARTS;

/**
 * How often the beat reads a part again (ADR-0304) where nothing tells the window what is the
 * person's own, by the name the number beside the tab is read again on too. What waits for
 * someone is what that number counts, and is read with every beat, as it is. The record of what
 * was answered only grows and is read as far as the page holds it, up to hundreds of rows:
 * every few minutes. Every part is read after a write of the window, so that a decision
 * answered here is in the record at once.
 */
export const DECISION_PART_PACE: Readonly<Record<DecisionPart, "told" | "seldom">> = {
  addressed: "told",
  raised: "told",
  answered: "seldom",
  answeredRaised: "seldom",
};

/**
 * A part of a person's decisions once its beginning was read again, `limit` long: the answer
 * where it is the whole part, and else the answer with what the page held past it, each
 * decision once, so that a part a press grew is not cut back by a read behind it.
 */
export function decisionsReadAgain(
  before: RestMyDecisions["items"] | undefined,
  page: RestMyDecisions,
  limit: number,
): RememberedDecisions {
  if (!page.more) {
    return { items: page.items, rest: 0 };
  }
  const read = new Set(page.items.map((item) => item.decision.id));
  const items = [
    ...page.items,
    ...(before ?? []).slice(limit).filter((item) => !read.has(item.decision.id)),
  ];
  const more = page.total > items.length;
  return { items, rest: restOf({ total: page.total, more, held: items.length }) };
}

/**
 * One part of a person's decisions (ADR-0042), read a page at a time and kept while its page
 * shows it (ADR-0304): read again, as far as the page holds it, after every write of the window,
 * when the window comes back into view and with the beat, at the moment the count beside My
 * decisions is, so that the two agree.
 */
function useMyDecisions(
  actions: Pick<ConsoleActions, "myDecisions" | "keep">,
  part: DecisionPart,
  couldNotLoad: string,
  /** Whose they are: what the part showed last is remembered by the part and its person. */
  whose: string,
): DecisionsRead {
  const { myDecisions, keep } = actions;
  const words = useWords();
  const remember = `decisions:${whose}:${part}`;
  const [shown, setShown] = useState<RememberedDecisions | undefined>(() =>
    rememberedAs<RememberedDecisions>(remember),
  );
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  /** What the page holds of the part, for a read behind it to go as far. */
  const holds = useRef<RememberedDecisions | undefined>(shown);
  const kept = useRef<Kept | undefined>(undefined);
  useEffect(() => {
    const put = (next: RememberedDecisions | undefined) => {
      holds.current = next;
      setShown(next);
    };
    put(rememberedAs<RememberedDecisions>(remember));
    setProblem(undefined);
    // The first page may have been asked for as the console opened: taken, else read now.
    let early = takeEarly<RestMyDecisions>(`decisions:${part}`);
    let answered = false;
    const one = keep<{ readonly page: RestMyDecisions; readonly limit: number }>({
      read: async (signal) => {
        const limit = Math.min(
          Math.max(holds.current?.items.length ?? 0, RECORD_PAGE_SIZE),
          LIST_LIMIT,
        );
        const ask = () => myDecisions({ ...DECISION_PARTS[part], limit, offset: 0 }, signal);
        const asked = limit === RECORD_PAGE_SIZE ? early : undefined;
        early = undefined;
        return { page: asked === undefined ? await ask() : await asked.catch(ask), limit };
      },
      take: ({ page, limit }) => {
        answered = true;
        const next = decisionsReadAgain(holds.current?.items, page, limit);
        shownBefore.set(remember, next);
        put(next);
        setProblem(undefined);
      },
      failed: (failure) => {
        const gone = goneFor(failure);
        if (gone) {
          put(undefined);
        }
        if (gone || !answered) {
          setProblem(errorWords(failure, couldNotLoad, words));
        }
      },
      again: DECISION_PART_PACE[part],
      on: ["me"],
    });
    kept.current = one;
    setBusy(true);
    one
      .again()
      .catch(() => undefined)
      .finally(() => {
        if (kept.current === one) {
          setBusy(false);
        }
      });
    return () => {
      one.stop();
      if (kept.current === one) {
        kept.current = undefined;
      }
    };
  }, [keep, myDecisions, part, couldNotLoad, remember, words]);
  const readMore = useCallback(() => {
    const mine = kept.current;
    const offset = holds.current?.items.length ?? 0;
    setBusy(true);
    myDecisions({ ...DECISION_PARTS[part], limit: RECORD_PAGE_SIZE, offset })
      .then(
        (page) => {
          if (kept.current !== mine) {
            return;
          }
          // A part that moved between two reads answers a decision a second time: each is shown once.
          const before = holds.current?.items ?? [];
          const held = new Set(before.map((item) => item.decision.id));
          const next = {
            items: [...before, ...page.items.filter((item) => !held.has(item.decision.id))],
            rest: restOf({
              total: page.total,
              more: page.more,
              held: offset + page.items.length,
            }),
          };
          holds.current = next;
          shownBefore.set(remember, next);
          setShown(next);
        },
        (failure: unknown) => {
          if (kept.current === mine) {
            setProblem(errorWords(failure, couldNotLoad, words));
          }
        },
      )
      .finally(() => {
        if (kept.current === mine) {
          setBusy(false);
        }
      });
  }, [myDecisions, part, couldNotLoad, remember, words]);
  const reload = useCallback(async () => {
    await kept.current?.again();
  }, []);
  return {
    items: shown?.items,
    rest: shown === undefined ? 0 : shown.rest,
    busy,
    problem,
    readMore,
    reload,
  };
}

/**
 * The bell in the page's head (ADR-0157): the person's notifications open under it, the
 * newest first. Opening the list reads all of it at one moment, so that the mark on the bell
 * goes; what was read at that moment is shown as new this once, and as seen from the next
 * opening on.
 */
function NotificationsBell(props: {
  readonly data: ConsoleData;
  readonly onNavigate: (href: string) => void;
}) {
  const words = useWords();
  const said = words.notifications;
  const language = useLanguage().tag;
  const { data } = props;
  const { notifications, readNotifications } = data.actions;
  const [items, setItems] = useState<RestNotifications["items"] | undefined>(undefined);
  // How many the person has past those read, as the console counts them, and whether that is
  // at least so many: a count the console stopped at its limit (ADR-0275).
  const [rest, setRest] = useState<number | undefined>(0);
  const [atLeast, setAtLeast] = useState(false);
  const [since, setSince] = useState<string | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  // The opening whose answer is shown: one that answers after a later one began is let go.
  const turn = useRef(0);
  // The moment an opening read something at whose rows were never shown (`unseenSince`).
  const unseen = useRef<string | undefined>(undefined);
  const open = useCallback(async () => {
    turn.current += 1;
    const mine = turn.current;
    setProblem(undefined);
    try {
      // Read first, then listed: what the list answers as read at that moment is what was
      // new, and one that arrives between the two is not read yet, and new all the same.
      const read = await readNotifications({ all: true });
      unseen.current = unseenSince(unseen.current, read);
      const page = await notifications({ limit: RECORD_PAGE_SIZE, offset: 0 });
      if (mine !== turn.current) {
        return;
      }
      setSince(unseen.current ?? read.at);
      unseen.current = undefined;
      setItems(page.items);
      const counted = page.total === COUNT_LIMIT;
      setAtLeast(counted);
      setRest(restOf({ total: page.total, more: page.more, held: page.items.length }));
    } catch (failure: unknown) {
      if (mine === turn.current) {
        setProblem(errorWords(failure, said.couldNotLoad, words));
      }
    }
  }, [notifications, readNotifications, said.couldNotLoad, words]);
  const readMore = useCallback(async () => {
    const mine = turn.current;
    try {
      const offset = items?.length ?? 0;
      const page = await notifications({ limit: RECORD_PAGE_SIZE, offset });
      if (mine !== turn.current) {
        return;
      }
      // A list that moved between two reads, by what arrived meanwhile, answers a row a second
      // time: each is shown once.
      setItems((before) => {
        const shown = new Set((before ?? []).map((one) => one.id));
        return [...(before ?? []), ...page.items.filter((one) => !shown.has(one.id))];
      });
      const counted = page.total === COUNT_LIMIT;
      setAtLeast(counted);
      setRest(
        restOf({
          total: page.total,
          more: page.more,
          held: offset + page.items.length,
        }),
      );
    } catch {
      // The rows that are shown stay: more is still offered, and asked for again by a press.
    }
  }, [notifications, items]);
  const visible = (key: string) => data.projects.some((project) => project.key === key);
  /** Where what a notification is of is read: the task, the decision, the agent account, the settings. */
  const hrefOf = (notification: RestNotification): string | undefined => {
    const { event, project } = notification;
    // To the page whoever carries it out of the console leads to.
    const own = noticeOfEvent(event) ?? noticeOfAccount(event);
    if (own !== undefined) {
      return noticePage(own);
    }
    if (event.kind === "workspace.directory_changed" || event.kind === "workspace.bound_near") {
      // How who is in is read (ADR-0243) and what the workspace holds (ADR-0365) are on its settings.
      return PATHS.settings;
    }
    if (event.kind === "workspace.notes_waiting") {
      return PATHS.skillNotes;
    }
    if (event.kind === "plugin.notified") {
      // A notice is seen to on the plugin's page (ADR-0337), while the reader has it, and one
      // that is only read is on the front page while it stands.
      const plugin = data.plugins.find((one) => one.key === event.plugin);
      const { key, page } = event.data.notice ?? {};
      if (page !== undefined) {
        return plugin?.pages.some((one) => one.key === page)
          ? pluginHref(plugin.key, page)
          : undefined;
      }
      return plugin?.notices?.some((one) => one.key === key) ? PATHS.projects : undefined;
    }
    if (event.decisionId !== null) {
      return project !== null && visible(project.key)
        ? decisionHref(project.key, event.decisionId)
        : myDecisionHref(event.decisionId);
    }
    if (project !== null && event.data.number !== undefined) {
      return visible(project.key) ? taskHref(project.key, event.data.number) : undefined;
    }
    if (project !== null && event.kind === "project.member_added") {
      // Put in a project (ADR-0348): the way to it, while it is theirs to see.
      return visible(project.key) ? projectHref(project.key) : undefined;
    }
    return event.data.handle === undefined ? undefined : agentHref(event.data.handle);
  };
  return (
    <NotificationsMenu
      unread={data.me?.notifications?.unread ?? 0}
      notifications={items}
      since={since}
      problem={problem}
      href={hrefOf}
      pluginName={(key) => {
        const plugin = data.plugins.find((one) => one.key === key);
        return plugin === undefined ? undefined : pluginWordOf(plugin.name, language);
      }}
      settingsHref={PATHS.notificationSettings}
      more={rest === undefined || rest > 0}
      rest={rest}
      restAtLeast={atLeast}
      onMore={() => void readMore()}
      onOpen={() => void open()}
      onNavigate={props.onNavigate}
    />
  );
}

/**
 * What the person chose to be told of (ADR-0157): a view of the settings, their own. Each
 * choice is kept as it is made.
 */
function NotificationSettingsPage(props: { readonly data: ConsoleData }) {
  const words = useWords();
  const said = words.notifications;
  const { data } = props;
  const { notificationSettings, updateNotificationSettings } = data.actions;
  const [settings, setSettings] = useState<RestNotificationSettings | undefined>(undefined);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const { busy, error, act } = useAction();
  useEffect(() => {
    const controller = new AbortController();
    setProblem(undefined);
    notificationSettings(controller.signal)
      .then((found) => {
        if (!controller.signal.aborted) {
          setSettings(found);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setProblem(errorWords(failure, said.couldNotLoad, words));
        }
      });
    return () => controller.abort();
  }, [notificationSettings, said.couldNotLoad, words]);
  const shownProblem = problem ?? error;
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.settings.title}</h1>
      </div>
      {!holdsToken(data) && <SettingsViews on="notifications" />}
      {shownProblem !== undefined && <Callout tone="danger">{shownProblem}</Callout>}
      {settings === undefined ? (
        shownProblem === undefined && (
          <div className="sc-loading">
            <Spinner label={said.loading} />
          </div>
        )
      ) : (
        <section className="sc-panel" aria-label={said.settings.title}>
          <NotificationSettings
            settings={settings}
            projects={data.projects.map((project) => ({ key: project.key, name: project.name }))}
            agent={data.me?.person?.kind === "agent"}
            busy={busy}
            onChange={(input) =>
              void act(async () => {
                setSettings(await updateNotificationSettings(input));
              })
            }
          />
        </section>
      )}
    </>
  );
}

/**
 * A person's decisions (ADR-0042), laid out as a project's decisions page is: those waiting for
 * their answer, answered here, those they asked of others, and the record of both. Each part is
 * read as a list of its own (ADR-0291), so that its number is how many there are of it and its
 * way to more reads on in it; the record is the answered ones of both kinds, two lists read as
 * one.
 */
function MyDecisionsPage(props: { readonly data: ConsoleData }) {
  const words = useWords();
  const { answerReachedDecision, addressDecisionIn, membersOf, refreshMe } = props.data.actions;
  const whose = props.data.me?.person?.id ?? "";
  const { couldNotLoad } = words.myDecisions;
  // The number beside the tab was read up to a beat ago, and the parts are read as the page
  // opens: after a decision answered elsewhere the page would list none under a 1 for up to
  // half a minute. Who is signed in is asked for with the parts, so that the two agree from
  // the first look (ADR-0304); not where the page opens with the console, which asked for
  // both at one moment.
  const [withConsole] = useState(() => askedEarlyFor("decisions:addressed"));
  useEffect(() => {
    if (!withConsole) {
      refreshMe().catch(() => undefined);
    }
  }, [withConsole, refreshMe]);
  const addressed = useMyDecisions(props.data.actions, "addressed", couldNotLoad, whose);
  const raised = useMyDecisions(props.data.actions, "raised", couldNotLoad, whose);
  const answered = useMyDecisions(props.data.actions, "answered", couldNotLoad, whose);
  const answeredRaised = useMyDecisions(props.data.actions, "answeredRaised", couldNotLoad, whose);
  const parts = [addressed, raised, answered, answeredRaised];
  const { busy, error, act } = useAction();
  const problem = parts.find((one) => one.problem !== undefined)?.problem ?? error;
  // An answer, or a change of whom one is for, moves a decision from one part to another. The
  // parts are read again after it as after every write (ADR-0304): this only waits until they
  // are shown, so that a decision answered is not pressed twice. A read that fails is the
  // keeper's to try again, and no failure of the answer.
  const reload = () => Promise.all(parts.map((one) => one.reload().catch(() => undefined)));
  // Answered at the decision's own address (ADR-0068), so that one that reaches the person from a
  // project they are not in, a plugin's up the reporting line or one they were named in before
  // they left it, is answered here as it is read here.
  const onAnswer = (_projectKey: string, decision: RestDecision, input: RestAnswerInput) =>
    void act(async () => {
      // Read again after a refusal too: the decision may ask something else by now.
      await answerReachedDecision(decision.id, input).finally(reload);
    });
  const held = (read: DecisionsRead) => ({
    items: read.items ?? [],
    rest: read.rest,
    onMore: read.readMore,
  });
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.myDecisions.title}</h1>
      </div>
      {problem !== undefined && <Callout tone="danger">{problem}</Callout>}
      {parts.some((one) => one.items === undefined) ? (
        problem === undefined && (
          <div className="sc-loading">
            <Spinner label={words.myDecisions.loading} />
          </div>
        )
      ) : parts.every((one) => one.items?.length === 0) ? (
        <EmptyState title={words.myDecisions.empty.title} body={words.myDecisions.empty.body} />
      ) : (
        <MyDecisions
          addressed={decisionsPageOf(held(addressed))}
          raised={decisionsPageOf(held(raised))}
          record={recordPageOf([held(answered), held(answeredRaised)])}
          decisionHref={(projectKey, decisionId) =>
            props.data.projects.some((project) => project.key === projectKey)
              ? decisionHref(projectKey, decisionId)
              : myDecisionHref(decisionId)
          }
          onAnswer={onAnswer}
          addressing={(projectKey) => ({
            people: () => membersOf(projectKey),
            me: props.data.me?.person ?? undefined,
            onAddress: (decision, deciders) =>
              void act(async () => {
                await addressDecisionIn(
                  projectKey,
                  decision.id,
                  deciders.map((person) => person.id),
                );
                await reload();
              }),
          })}
          busy={busy || parts.some((one) => one.busy)}
        />
      )}
    </>
  );
}

/**
 * Says which lists of the workspace the page it stands on shows (ADR-0304): while it stands, one
 * nothing tells the window of is read every half a minute, and not every few minutes. A window
 * nobody looks at asks nothing.
 */
function ListsShown(props: { readonly data: ConsoleData; readonly lists: readonly KeptList[] }) {
  const { shows } = props.data.actions;
  const named = props.lists.join(" ");
  useEffect(() => {
    const leave = (named.split(" ") as KeptList[]).map((list) => shows(list));
    return () => {
      for (const one of leave) {
        one();
      }
    };
  }, [shows, named]);
  return null;
}

function WorkPage(props: {
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly week: string | undefined;
}) {
  const words = useWords();
  const { plate } = props.data.actions;
  return (
    <PlatePage
      components={props.components}
      under={
        <>
          <ListsShown data={props.data} lists={["agents"]} />
          <AgentsNeedingYou agents={props.data.agents} me={props.data.me?.person?.id} />
        </>
      }
      load={plate}
      keep={props.data.actions.keep}
      remember={`work:${props.data.me?.person?.id ?? ""}`}
      early="work"
      title={words.work.title}
      week={props.week}
      weekStart={weekStartOf(props.data.me?.workspace)}
      weekHref={workHref}
      loading={words.work.loading}
      couldNotLoad={words.work.couldNotLoad}
      empty={words.work.empty}
    />
  );
}

/** Another person's plate, for whoever oversees them: an administrator, or an owner of a project they are in. */
function PersonWorkPage(props: {
  readonly id: string;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly week: string | undefined;
}) {
  const words = useWords();
  const { id, data } = props;
  const person = data.people.find((candidate) => candidate.id === id);
  const name = person === undefined ? "?" : personName(person);
  const { personPlate } = data.actions;
  const load = useCallback((signal: AbortSignal) => personPlate(id, signal), [personPlate, id]);
  return (
    <PlatePage
      components={props.components}
      load={load}
      keep={data.actions.keep}
      remember={`work:${data.me?.person?.id ?? ""}:${id}`}
      title={words.people.workOf(name)}
      lead={person?.title ?? undefined}
      aside={<LinkButton href={PATHS.people}>{words.nav.people}</LinkButton>}
      week={props.week}
      weekStart={weekStartOf(data.me?.workspace)}
      weekHref={(day) => personWorkHref(id, day)}
      loading={words.people.loadingWork}
      couldNotLoad={words.people.couldNotLoadWork}
      empty={{ title: words.people.noWork.title(name), body: words.people.noWork.body }}
      refused={words.people.notOverseen}
      theirs
    />
  );
}

/** An agent account's plate on its own page (ADR-0084): its work as a member's, for whoever oversees it. */
function AgentWork(props: {
  readonly agent: RestAgent;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly week: string | undefined;
}) {
  const words = useWords();
  const { agent, data } = props;
  const { id } = agent.person;
  const handle = agent.person.handle ?? "";
  const name = personName(agent.person);
  const { personPlate } = data.actions;
  const load = useCallback((signal: AbortSignal) => personPlate(id, signal), [personPlate, id]);
  return (
    <PlatePage
      components={props.components}
      load={load}
      keep={data.actions.keep}
      remember={`work:${data.me?.person?.id ?? ""}:${id}`}
      title={words.people.workOf(name)}
      headless
      week={props.week}
      weekStart={weekStartOf(data.me?.workspace)}
      weekHref={(day) => agentWorkHref(handle, day)}
      loading={words.people.loadingWork}
      couldNotLoad={words.people.couldNotLoadWork}
      empty={{ title: words.people.noWork.title(name), body: words.people.noWork.body }}
      refused={words.people.notOverseen}
      theirs
    />
  );
}

/** Seeds of the page's own for personas proposed here: twelve characters nobody chose, each. */
function freshSeeds(count: number): string[] {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const bytes = crypto.getRandomValues(new Uint8Array(count * 12));
  return Array.from({ length: count }, (_, index) =>
    Array.from(
      bytes.subarray(index * 12, (index + 1) * 12),
      (byte) => alphabet[byte % alphabet.length],
    ).join(""),
  );
}

/** How many personas the form proposes at a time. */
const PROPOSALS_SHOWN = 4;

/**
 * "Add an agent account" (ADR-0084), for an administrator: a few personas proposed, by the
 * console, or from the names a console of one's own brings; the form; and back to the accounts
 * once one is made.
 */
function NewAgentPage(props: {
  readonly client: ConsoleClient;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly language: string;
  readonly names: readonly PersonaName[] | undefined;
  readonly avatarSets: readonly AvatarSet[] | undefined;
}) {
  const words = useWords();
  const accounts = words.agents.accounts;
  const { data, components, navigation, language, names, avatarSets } = props;
  const { busy, error, act } = useAction();
  const [proposals, setProposals] = useState<readonly RestAgentProposal[]>([]);
  /** Whether the proposals asked for last could not be read: the form says so, and is filled in by hand. */
  const [proposalsFailed, setProposalsFailed] = useState(false);
  const [round, setRound] = useState(0);
  const { agentProposals } = data.actions;
  const taken = data.agents.map((agent) => agent.person.handle ?? "").join(" ");
  const me = data.me?.person ?? undefined;
  const administrator = me?.role === "admin";
  // Whether the console runs accounts itself, by which the form offers a product's cloud: where
  // that cannot be read, a machine alone.
  const { client } = props;
  const readHosting = useCallback(
    (signal: AbortSignal) => (administrator ? client.hosting(signal) : Promise.resolve(undefined)),
    [client, administrator],
  );
  const hosting = useRead(keeperOf(client), readHosting);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `round` is the trigger, rolled again by the form
  useEffect(() => {
    if (!administrator) {
      return;
    }
    if (names !== undefined) {
      // A console that brings names of its own proposes from them here, as the console does.
      setProposals(
        proposeAgents(freshSeeds(PROPOSALS_SHOWN), {
          names,
          lang: language,
          taken: taken.split(" "),
          sets: avatarSets,
        }),
      );
      return;
    }
    const controller = new AbortController();
    setProposalsFailed(false);
    agentProposals(PROPOSALS_SHOWN, language, controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) {
          setProposals(answer.items);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setProposalsFailed(true);
        }
      });
    return () => controller.abort();
  }, [round, administrator, names, avatarSets, language, taken, agentProposals]);
  return (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{accounts.add}</h1>
      </div>
      {!administrator ? (
        <Callout tone="warning">{words.errors["auth.forbidden"]}</Callout>
      ) : (
        <section className="sc-panel sc-panel-form" aria-label={accounts.add}>
          <components.AgentAccountForm
            proposals={proposals}
            proposalsFailed={proposalsFailed}
            onRoll={() => setRound((current) => current + 1)}
            providers={data.me?.signIn ?? []}
            workspace={data.me?.workspace}
            people={data.people}
            me={me}
            cloud={hosting.value?.up === true}
            busy={busy}
            error={error}
            onSubmit={(input) =>
              void act(
                () => data.actions.createAgent(input).catch(ofJobTitle),
                // To the account's page, which says what is next: the invitation that leads a
                // machine to it, made there, or the steps into its product's cloud.
                () =>
                  navigation.replace(
                    input.settings?.runs === "hosted"
                      ? agentHref(input.handle, "cloud")
                      : agentHref(input.handle),
                  ),
              )
            }
            onCancel={() => navigation.back(PATHS.agents)}
          />
        </section>
      )}
    </>
  );
}

function WorkspacePage(props: {
  readonly route: Route;
  readonly data: ConsoleData;
  readonly components: ConsoleComponents;
  readonly navigation: Navigation;
  readonly client: ConsoleClient;
  readonly language: string;
  /** The names and the shapes a console of one's own proposes and draws agent accounts with (ADR-0084). */
  readonly persona?: ConsoleConfig["persona"];
}) {
  const words = useWords();
  const { route, data, components, navigation, client, language, persona } = props;
  const [fresh, setFresh] = useState<RestTokenCreated | undefined>(undefined);
  // What the last erasure answered (ADR-0352): the one place a page says how it stands.
  const [erased, setErased] = useState<RestErased | undefined>(undefined);
  // The last listing made: where it called an erasure off (ADR-0406), their row says it no longer.
  const [letIn, setLetIn] = useState<RestListing | undefined>(undefined);
  const { busy, error, act } = useAction();
  if (route.name === "plugin" && route.level === "workspace") {
    return (
      <PluginPage
        route={route}
        data={data}
        project={undefined}
        client={client}
        language={language}
        navigation={navigation}
      />
    );
  }
  if (route.name === "plugins-settings") {
    return (
      <PluginSettingsPage
        // Of its own for each plugin: what a change of one answers is laid on no other.
        key={route.plugin ?? ""}
        plugin={route.plugin}
        data={data}
        client={client}
        language={language}
        navigation={navigation}
      />
    );
  }

  if (route.name === "work") {
    return <WorkPage data={data} components={components} week={route.week} />;
  }
  if (route.name === "my-decisions") {
    return <MyDecisionsPage data={data} />;
  }
  if (route.name === "my-decision") {
    return (
      <MyDecisionPage
        // Of its own for each decision: the answer to a press on one is laid on no other.
        key={route.id}
        id={route.id}
        data={data}
      />
    );
  }
  if (route.name === "notification-settings") {
    return <NotificationSettingsPage data={data} />;
  }
  if (route.name === "skill-notes") {
    return <SkillNotesPage data={data} />;
  }
  if (route.name === "person-work") {
    return <PersonWorkPage id={route.id} data={data} components={components} week={route.week} />;
  }
  if (route.name === "sessions") {
    return <SessionsPage data={data} components={components} />;
  }
  if (route.name === "workspace-settings") {
    return (
      <WorkspaceSettingsPage
        form={route.form}
        data={data}
        client={client}
        navigation={navigation}
        language={language}
        directory={route.directory}
        project={route.googleProject}
      />
    );
  }
  if (route.name === "categories") {
    const me = data.me?.person ?? undefined;
    const administrator = me?.role === "admin";
    const categories = words.categories;
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.settings.title}</h1>
        </div>
        <ListsShown data={data} lists={["categories"]} />
        {!holdsToken(data) && <SettingsViews on="categories" />}
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        <components.CategoryList
          categories={data.categories}
          busy={busy}
          onAdd={
            administrator
              ? // Answered with whether the console took it: the form keeps what was typed where not.
                (input) => act(() => data.actions.createCategory(input))
              : undefined
          }
          onChange={
            administrator
              ? (category, patch) =>
                  void act(() => data.actions.updateCategory(category.key, patch))
              : undefined
          }
          onRemove={
            administrator
              ? (category) => void act(() => data.actions.removeCategory(category.key))
              : undefined
          }
          empty={<EmptyState title={categories.empty.title} body={categories.empty.body} />}
        />
      </>
    );
  }

  if (
    route.name === "people" ||
    route.name === "new-listing" ||
    route.name === "teams" ||
    route.name === "new-team"
  ) {
    const me = data.me?.person ?? undefined;
    const administrator = me?.role === "admin";
    // The people and the teams (ADR-0073) are two views of one page, each with its form.
    const onTeams = route.name === "teams" || route.name === "new-team";
    const making = route.name === "new-listing" && administrator;
    const makingTeam = route.name === "new-team" && administrator;
    // An owner sees the work of the people in their projects; the console refuses the rest.
    const oversees = administrator || data.projects.some((project) => project.role === "owner");
    // The list is what the policy shows (ADR-0035): everyone, or the people one shares a project with.
    const narrowed = peopleVisibilityOf(data.me?.workspace) === "shared_projects" && !administrator;
    // Said for as long as it is so: the listing waits for them, and nobody asked for the erasure again.
    const calledOff =
      letIn?.erasureCalledOff === true &&
      data.listed.some(({ id }) => id === letIn.id) &&
      !data.people.some(
        ({ login, eraseAt }) =>
          eraseAt !== undefined && login.toLowerCase() === letIn.login.toLowerCase(),
      );
    const views = words.people.views;
    const inCount = data.people.filter((person) => person.status === "active").length;
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{words.people.title}</h1>
          {administrator && !onTeams && !making && (
            <LinkButton href={PATHS.newListing} variant="primary">
              {words.people.letIn}
            </LinkButton>
          )}
          {administrator && onTeams && !makingTeam && (
            <LinkButton href={PATHS.newTeam} variant="primary">
              {words.teams.newTeam}
            </LinkButton>
          )}
        </div>
        <nav className="sc-subtabs sc-people-views" aria-label={views.aria}>
          <a
            className={cx("sc-tab", !onTeams && "sc-tab-current")}
            href={PATHS.people}
            aria-current={onTeams ? undefined : "page"}
          >
            {views.people}
            <span className="sc-tab-count">{inCount}</span>
          </a>
          <a
            className={cx("sc-tab", onTeams && "sc-tab-current")}
            href={PATHS.teams}
            aria-current={onTeams ? "page" : undefined}
          >
            {views.teams}
            <span className="sc-tab-count">{data.teams.length}</span>
          </a>
        </nav>
        <ListsShown data={data} lists={["people", "teams", "agents"]} />
        {narrowed && <p className="sc-lead">{words.people.narrowed}</p>}
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        {erased !== undefined && !onTeams && (
          <ErasedNote
            erased={erased}
            settingsHref={PATHS.settings}
            onDone={() => setErased(undefined)}
          />
        )}
        {calledOff && !onTeams && (
          <Callout
            title={words.people.erasureCalledOff(letIn.login)}
            action={<Button onClick={() => setLetIn(undefined)}>{words.common.done}</Button>}
          />
        )}
        {makingTeam && (
          <section
            className="sc-panel sc-panel-form sc-panel-form-lead"
            aria-label={words.teams.newAria}
          >
            <TeamForm
              busy={busy}
              onSubmit={(input) =>
                void act(
                  () => data.actions.createTeam(input),
                  () => navigation.replace(PATHS.teams),
                )
              }
              onCancel={() => navigation.back(PATHS.teams)}
            />
          </section>
        )}
        {onTeams && (
          <components.TeamList
            teams={data.teams}
            people={data.people}
            busy={busy}
            onRename={
              administrator
                ? (team, name) => void act(() => data.actions.renameTeam(team.key, { name }))
                : undefined
            }
            onRemove={
              administrator
                ? (team) => {
                    // The roles granted to the team go with it: asked first, as nothing brings them back.
                    if (window.confirm(words.teams.removeAsk(team.name))) {
                      void act(() => data.actions.removeTeam(team.key));
                    }
                  }
                : undefined
            }
            onAddMember={
              administrator
                ? (team, person) => void act(() => data.actions.addTeamMember(team.key, person.id))
                : undefined
            }
            onRemoveMember={
              administrator
                ? (team, person) =>
                    void act(() => data.actions.removeTeamMember(team.key, person.id))
                : undefined
            }
          />
        )}
        {making && (
          <section
            className="sc-panel sc-panel-form sc-panel-form-lead"
            aria-label={words.people.letInAria}
          >
            <ListingForm
              providers={data.me?.signIn ?? []}
              busy={busy}
              onSubmit={(input) =>
                void act(
                  () => data.actions.createListing(input),
                  (made) => {
                    setLetIn(made);
                    navigation.replace(PATHS.people);
                  },
                )
              }
              onCancel={() => navigation.back(PATHS.people)}
            />
          </section>
        )}
        {!onTeams && (
          <components.PeopleList
            people={data.people}
            listed={data.listed}
            organization={data.organization}
            me={me}
            busy={busy}
            onChangeRole={
              administrator
                ? (person, role) => void act(() => data.actions.updatePerson(person.id, { role }))
                : undefined
            }
            onChangeStatus={
              administrator
                ? (person, status) =>
                    void act(() => data.actions.updatePerson(person.id, { status }))
                : undefined
            }
            onErase={
              administrator
                ? (person, now) => {
                    // What says who they were goes for good: asked first, by their name, and at
                    // once only for what they are called by, typed on their row.
                    if (
                      now ||
                      window.confirm(words.people.eraseAsk(personName(person), ERASURE_WAIT_DAYS))
                    ) {
                      void act(
                        () => data.actions.erasePerson(person.id, now ? { now } : {}),
                        setErased,
                      );
                    }
                  }
                : undefined
            }
            onCallOffErasure={
              administrator
                ? (person) => void act(() => data.actions.callOffErasure(person.id))
                : undefined
            }
            mayErase={(person) => me === undefined || !supervisedBy(person, me, data.people)}
            onChangeManager={
              administrator
                ? (person, managerId) =>
                    void act(() => data.actions.updatePerson(person.id, { managerId }))
                : undefined
            }
            onChangeEmail={
              administrator
                ? (person, email) => void act(() => data.actions.updatePerson(person.id, { email }))
                : undefined
            }
            onChangeTitle={(person, title) =>
              void act(() => data.actions.updatePerson(person.id, { title }).catch(ofJobTitle))
            }
            mayChangeTitle={(person) => administrator || supervisedBy(me, person, data.people)}
            onUnlist={
              administrator
                ? (listing) => void act(() => data.actions.removeListing(listing.id))
                : undefined
            }
            teams={data.teams}
            onJoinTeam={
              administrator
                ? (person, team) => void act(() => data.actions.addTeamMember(team.key, person.id))
                : undefined
            }
            onLeaveTeam={
              administrator
                ? (person, team) =>
                    void act(() => data.actions.removeTeamMember(team.key, person.id))
                : undefined
            }
            workHref={oversees ? (person) => personWorkHref(person.id) : undefined}
            agentsHref={administrator ? (person) => personAgentsHref(person.id) : undefined}
            agentHref={(person) => agentHref(person.handle ?? "")}
            agents={data.agents}
          />
        )}
      </>
    );
  }
  if (route.name === "person-agents") {
    return (
      <PersonAgentsPage
        // Of its own for each member: what is one's is shown under no other's name.
        key={route.id}
        id={route.id}
        data={data}
        components={components}
      />
    );
  }
  if (route.name === "connect") {
    return <ConnectPage code={route.code} data={data} navigation={navigation} />;
  }
  if (route.name === "agent") {
    return (
      <>
        <ListsShown data={data} lists={["agents"]} />
        <AgentPage
          // Keyed by the account, so that going from one account to another by the browser's
          // history begins a page of its own: no name, title or hours of the one in the other's fields.
          key={route.handle}
          handle={route.handle}
          tab={route.tab}
          session={route.session}
          approval={route.approval}
          change={route.change}
          client={client}
          viaToken={holdsToken(data)}
          providers={data.me?.signIn}
          services={data.me?.workspace.services}
          workspace={data.me?.workspace}
          me={data.me?.person?.id}
          administrator={data.me?.person?.role === "admin"}
          agents={data.agents}
          people={data.people}
          work={(agent) => (
            <AgentWork agent={agent} data={data} components={components} week={route.week} />
          )}
        />
      </>
    );
  }
  if (route.name === "new-agent") {
    return (
      <NewAgentPage
        client={client}
        data={data}
        components={components}
        navigation={navigation}
        language={language}
        names={persona?.names}
        avatarSets={persona?.avatarSets}
      />
    );
  }
  if (route.name === "agents" || route.name === "new-token") {
    const agents = words.agents;
    const accounts = agents.accounts;
    const making = route.name === "new-token";
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    const me = data.me?.person ?? undefined;
    const administrator = me?.role === "admin";
    // A console held through a token shows no tokens: the agents that act as a person are
    // listed where that person is signed in.
    const viaToken = holdsToken(data);
    // The agent accounts (ADR-0084) whoever is looking manages, theirs to look after, and
    // under them, for an administrator, the ones someone else manages.
    const { managed: mine, others } = agentAccountGroups(data.agents, me, data.people);
    const view: AgentsView = making
      ? "connected"
      : (route.view ?? agentsViewOpened({ managed: mine.length, others: others.length, viaToken }));
    // The machines under them are an administrator's, whom alone the console answers what a
    // machine has (ADR-0293).
    const machines = administrator ? agentMachines(data.agents) : [];
    const views: readonly {
      readonly view: AgentsView;
      readonly label: string;
      readonly count: number;
    }[] = [
      { view: "mine", label: agents.views.mine, count: mine.length },
      ...(viaToken
        ? []
        : [
            {
              view: "connected" as const,
              label: agents.views.connected,
              count: data.tokens.length,
            },
          ]),
    ];
    if (view === "connected" && viaToken) {
      return <NothingHere />;
    }
    return (
      <>
        <div className="sc-page-head">
          <h1 className="sc-page-title">{agents.title}</h1>
          {view !== "connected" && administrator && (
            <LinkButton href={PATHS.newAgent} variant="primary">
              {accounts.add}
            </LinkButton>
          )}
          {view === "connected" && !making && (
            <LinkButton href={PATHS.newToken} variant="primary">
              {agents.makeByHand}
            </LinkButton>
          )}
        </div>
        <div className="sc-agents-bar">
          <nav className="sc-subtabs" aria-label={agents.views.aria}>
            {views.map((one) => (
              <a
                key={one.view}
                className={cx("sc-tab", one.view === view && "sc-tab-current")}
                href={agentsHref(one.view)}
                aria-current={one.view === view ? "page" : undefined}
              >
                {one.label}
                <span className="sc-tab-count">{one.count}</span>
              </a>
            ))}
          </nav>
          {/* Of those the view beside it counts; the others have their own at their heading. */}
          {view !== "connected" && <AgentAccountCounts agents={mine} />}
        </div>
        {error !== undefined && <Callout tone="danger">{error}</Callout>}
        {view !== "connected" ? (
          <>
            <ListsShown data={data} lists={["agents"]} />
            <section className="sc-people-group" aria-label={agents.views.mine}>
              <p className="sc-lead">{accounts.intro}</p>
              <components.AgentAccountList
                agents={mine}
                me={me}
                busy={busy}
                href={(agent) => agentHref(agent.person.handle ?? "")}
                empty={
                  others.length > 0 ? (
                    // The accounts under this say that there are some: a line is enough here.
                    <p className="sc-field-hint">{accounts.mineEmpty.title}</p>
                  ) : administrator ? (
                    <EmptyState title={accounts.empty.title} body={accounts.empty.body} />
                  ) : (
                    <EmptyState
                      title={accounts.mineEmpty.title}
                      body={accounts.mineEmpty.body}
                      action={<LinkButton href={PATHS.people}>{words.nav.people}</LinkButton>}
                    />
                  )
                }
              />
            </section>
            {others.length > 0 && (
              <section className="sc-people-group" aria-label={accounts.others}>
                <div className="sc-section-head">
                  <h2 className="sc-section-title">
                    {accounts.others}
                    <Badge kind="count">{others.length}</Badge>
                  </h2>
                  <AgentAccountCounts agents={others} />
                </div>
                <p className="sc-lead">{accounts.othersIntro}</p>
                <components.AgentAccountList
                  agents={others}
                  me={me}
                  busy={busy}
                  href={(agent) => agentHref(agent.person.handle ?? "")}
                />
              </section>
            )}
            {administrator && <HostedAccounts client={client} />}
            {machinesWorthShowing(machines) && (
              <section className="sc-people-group" aria-label={accounts.machines.title}>
                <h2 className="sc-section-title">
                  {accounts.machines.title}
                  <Badge kind="count">{machines.length}</Badge>
                </h2>
                <p className="sc-lead">{accounts.machines.intro}</p>
                <AgentMachineList
                  machines={machines}
                  href={(agent) => agentHref(agent.person.handle ?? "")}
                />
              </section>
            )}
          </>
        ) : (
          <section aria-label={agents.views.connected}>
            <ListsShown data={data} lists={["tokens"]} />
            <p className="sc-lead">{accounts.yoursIntro}</p>
            {fresh !== undefined && (
              <NewToken
                token={fresh.token}
                secret={fresh.secret}
                onDone={() => setFresh(undefined)}
              />
            )}
            {making && (
              <section
                className="sc-panel sc-panel-form sc-panel-form-lead"
                aria-label={agents.makeAria}
              >
                <TokenForm
                  daysAtMost={data.me?.workspace.tokenDaysAtMost}
                  busy={busy}
                  onSubmit={(input) =>
                    void act(
                      async () => {
                        setFresh(await data.actions.createToken(input));
                      },
                      () => navigation.replace(agentsHref("connected")),
                    )
                  }
                  onCancel={() => navigation.back(agentsHref("connected"))}
                />
              </section>
            )}
            <components.TokenList
              tokens={data.tokens}
              busy={busy}
              consoleVersion={data.me?.console.version}
              onRevoke={(token) => void act(() => data.actions.revokeToken(token.id))}
              empty={<EmptyState title={agents.empty.title} body={agents.empty.body} />}
            />
            <ConnectWords origin={origin} />
            <DeskWords origin={origin} />
          </section>
        )}
      </>
    );
  }
  return <NothingHere />;
}

export function createConsole(config: ConsoleConfig = {}): ConsoleApp {
  const components: ConsoleComponents = { ...DEFAULT_COMPONENTS, ...config.components };
  const client = config.client ?? createClient({ baseUrl: config.baseUrl ?? "" });
  /** Where the pages read a picture from elsewhere (ADR-0048): through this client's console. */
  const pictureSrc: RemotePictureSrc = (url) => client.pictureUrl(url);
  const fallbackTitle = config.title ?? "Console";
  const languages = config.languages ?? DEFAULT_LANGUAGES;
  const pages = config.pages ?? [];
  /** The shapes the avatars of agent accounts are drawn from here (ADR-0084): the package's, unless this console brings its own. */
  const avatarSets = config.persona?.avatarSets ?? AVATAR_SETS;

  // biome-ignore lint/correctness/noComponentHookFactories: createConsole runs once, when a console is built, never during a render; App is that console's one root component, closing over its config.
  function App(props: { readonly initialPath?: string | undefined }) {
    const { location, visit, navigation } = useNavigation(props.initialPath);
    const address = `${location.pathname}${location.search}`;
    useFollowLinks(navigation, isPage);
    const route = useMemo(
      () => matchRoute(location.pathname, location.search),
      [location.pathname, location.search],
    );
    const projectKey = projectOf(route);
    const data = useConsoleData(client, projectKey);
    // The page the console opens on asks for its own data along with who is signed in, which
    // useConsoleData asks for in the same breath, rather than once that answer has come: a
    // round trip fewer before the page stands.
    // biome-ignore lint/correctness/useExhaustiveDependencies: the page the console opened on, once
    useEffect(() => {
      if (route.name === "projects" || route.name === "new-project") {
        askEarly(NOTICES, () => client.notices());
      } else if (route.name === "work") {
        askEarly("work", () => client.plate());
      } else if (route.name === "my-decisions") {
        for (const part of Object.keys(DECISION_PARTS) as DecisionPart[]) {
          askEarly(`decisions:${part}`, () =>
            client.myDecisions({ ...DECISION_PARTS[part], limit: RECORD_PAGE_SIZE, offset: 0 }),
          );
        }
      }
    }, []);
    // What was read for one person is there for no other to come upon.
    const whose = data.me?.person?.id;
    useEffect(() => {
      if (whose === undefined) {
        return;
      }
      return () => {
        shownBefore.clear();
        askedEarly.clear();
      };
    }, [whose]);
    const failure = signInFailureOf(location.search);
    const title = data.me?.workspace.name ?? fallbackTitle;
    const viaToken = holdsToken(data);
    // The language: the person's own, else the browser's, else the workspace's (ADR-0081), else
    // the first the console speaks.
    const chosen = data.me?.language;
    const fallback = data.me?.workspace.language;
    const pack = useMemo(
      () =>
        chooseLanguage(
          chosen,
          typeof navigator === "undefined" ? [] : navigator.languages,
          languages,
          fallback,
        ),
      [chosen, fallback],
    );
    const words = pack.messages;

    const toKeep = languageToKeep(
      data.me,
      typeof navigator === "undefined" ? [] : navigator.languages,
      languages,
    );
    useEffect(() => {
      if (toKeep !== undefined) {
        void data.actions.updateMe({ language: toKeep }).catch(() => undefined);
      }
    }, [toKeep, data.actions]);

    useEffect(() => {
      if (typeof document !== "undefined") {
        document.documentElement.lang = pack.tag;
      }
    }, [pack.tag]);

    /** The tab the page shown is under, once the tabs are known. */
    let here: string | undefined;
    let content: React.ReactNode;
    // The shell waits for the workspace's lists as it waits for who is asking: its tabs name the
    // plugins, and tabs drawn before those are known move under the pointer when they arrive.
    // A list that could not be read is said as who is asking is, with the way to try again;
    // the console tries by itself meanwhile (ADR-0304), and the pages stand once it answered.
    const listsToCome = data.me !== undefined && data.me.person !== null && !data.loaded;
    if (data.me === undefined || listsToCome) {
      content = (
        <Ground>
          <div className="sc-loading">
            {data.error === undefined ? (
              <Spinner label={words.common.loading} />
            ) : (
              <Callout
                tone="danger"
                title={words.common.couldNotReach}
                action={<Button onClick={data.reload}>{words.common.tryAgain}</Button>}
              >
                {errorWords(data.failure, data.error, words)}
              </Callout>
            )}
          </div>
        </Ground>
      );
    } else if (route.name === "setup") {
      // What an invitation's code opens is read without a sign-in (ADR-0088): the guide, and
      // nothing else of the console.
      content = (
        <Ground>
          <SetupPage client={client} code={route.code} />
        </Ground>
      );
    } else if (data.me.person === null && route.name === "kept") {
      // What the console keeps is read before signing in (ADR-0347), by whoever is asked to; the
      // way on from it is the sign-in page, which any address but this one shows them.
      here = words.kept.title;
      content = (
        <Ground>
          <WhatIsKept
            contact={data.me.workspace.contact}
            policyLink={data.me.workspace.policyLink}
            operated={data.me.workspacesUrl !== undefined}
            signIn={{ href: PATHS.projects, workspace: title }}
          />
        </Ground>
      );
    } else if (data.me.person === null) {
      content = (
        <Ground>
          <components.SignIn
            title={title}
            brand={config.brand}
            providers={data.me.signIn}
            returnTo={withoutSignInParam(location.pathname, location.search)}
            failure={failure}
            help={{ note: data.me.workspace.signInNote, link: data.me.workspace.signInLink }}
            keptHref={PATHS.kept}
          />
        </Ground>
      );
    } else {
      const project = data.project;
      const waiting = data.decisions.filter((decision) => decision.answer === null).length;
      const workspaceNav: NavItem[] = [
        {
          href: PATHS.projects,
          label: words.nav.projects,
          current: route.name === "projects" || route.name === "new-project",
        },
        { href: PATHS.work, label: words.nav.work, current: route.name === "work" },
        {
          href: PATHS.decisions,
          label: words.nav.myDecisions,
          current: route.name === "my-decisions" || route.name === "my-decision",
          count: data.me?.decisions?.waiting,
        },
        {
          href: PATHS.people,
          label: words.nav.people,
          current:
            route.name === "people" ||
            route.name === "new-listing" ||
            route.name === "teams" ||
            route.name === "new-team" ||
            route.name === "person-agents",
        },
        {
          href: PATHS.agents,
          label: words.nav.agents,
          current:
            route.name === "agents" ||
            route.name === "new-token" ||
            route.name === "new-agent" ||
            route.name === "agent",
        },
        ...pages
          .filter((candidate) => candidate.level === "workspace")
          .map((candidate) => ({
            href: customPageHref(candidate.key),
            label: customPageLabel(candidate, pack.tag),
            current:
              route.name === "custom" &&
              route.level === "workspace" &&
              route.page === candidate.key,
          })),
        // The plugins' tabs (ADR-0054): the groups that hold a plugin the person has a page of.
        ...pluginNavItems({
          plugins: data.plugins,
          level: "workspace",
          current: {
            plugin:
              route.name === "plugin" && route.level === "workspace" ? route.plugin : undefined,
          },
          words,
          language: pack.tag,
        }),
        // The settings are read by everyone: the rules every agent follows, the categories and
        // what the colours mean, where the skills come from, the plugins; kept by an
        // administrator. Last, after the organization's own tabs and the plugins'.
        {
          href: PATHS.settings,
          label: words.nav.settings,
          current:
            route.name === "workspace-settings" ||
            route.name === "notification-settings" ||
            route.name === "skill-notes" ||
            route.name === "sessions" ||
            route.name === "categories" ||
            route.name === "plugins-settings",
        },
      ];
      const nav: NavItem[] =
        projectKey === undefined
          ? workspaceNav
          : [
              {
                href: projectHref(projectKey),
                label: words.nav.board,
                current:
                  route.name === "board" ||
                  route.name === "task" ||
                  route.name === "new-task" ||
                  route.name === "archive",
              },
              {
                href: projectHref(projectKey, "roadmap"),
                label: words.nav.roadmap,
                current:
                  route.name === "roadmap" || route.name === "goal" || route.name === "new-goal",
              },
              {
                href: projectHref(projectKey, "calendar"),
                label: words.nav.calendar,
                current: route.name === "calendar",
              },
              {
                href: projectHref(projectKey, "docs"),
                label: words.nav.docs,
                current: route.name === "docs",
              },
              {
                href: projectHref(projectKey, "decisions"),
                label: words.nav.decisions,
                current:
                  route.name === "decisions" ||
                  route.name === "decision" ||
                  route.name === "new-decision",
                count: waiting,
              },
              {
                href: projectHref(projectKey, "feed"),
                label: words.nav.feed,
                current: route.name === "feed",
              },
              {
                href: projectHref(projectKey, "skills"),
                label: words.nav.skills,
                current: route.name === "skills",
              },
              {
                href: projectHref(projectKey, "members"),
                label: words.nav.members,
                current: route.name === "members",
              },
              ...pages
                .filter((candidate) => candidate.level === "project")
                .map((candidate) => ({
                  href: customPageHref(candidate.key, projectKey),
                  label: customPageLabel(candidate, pack.tag),
                  current:
                    route.name === "custom" &&
                    route.level === "project" &&
                    route.page === candidate.key,
                })),
              ...pluginNavItems({
                plugins: data.plugins,
                level: "project",
                project: { key: projectKey, plugins: data.projectPlugins },
                current: {
                  plugin:
                    route.name === "plugin" && route.level === "project" ? route.plugin : undefined,
                },
                words,
                language: pack.tag,
              }),
              // Read by every member: what the project is, and what its agents are asked
              // (ADR-0023). Last, after the organization's own tabs and the plugins'.
              {
                href: projectHref(projectKey, "settings"),
                label: words.nav.settings,
                current: route.name === "settings",
              },
            ];
      here = route.name === "kept" ? words.kept.title : currentTab(nav);
      /** A page of the console's own at the address, or nothing there. */
      const customPageOf = (key: string, level: CustomPage["level"]): ReactNode => {
        const found = pages.find((candidate) => candidate.key === key && candidate.level === level);
        return found === undefined ? (
          <NothingHere />
        ) : (
          // Asked within the page's boundary, and not here, where what it throws is the screen's.
          <Asked
            key={`${level} ${key}`}
            render={() =>
              found.render({
                data,
                project,
                client,
                navigation,
                search: location.search,
                words,
                language: pack.tag,
              })
            }
          />
        );
      };
      let page: ReactNode;
      if (!data.loaded) {
        page = (
          <div className="sc-loading">
            <Spinner label={words.common.loadingWorkspace} />
          </div>
        );
      } else if (viaToken && onlyOnOwnPages(route)) {
        page = <NotWithToken />;
      } else if (route.name === "kept") {
        page = (
          <WhatIsKept
            contact={data.me.workspace.contact}
            policyLink={data.me.workspace.policyLink}
            operated={data.me.workspacesUrl !== undefined}
          />
        );
      } else if (route.name === "projects" || route.name === "new-project") {
        page = (
          <FrontPage
            data={data}
            components={components}
            navigation={navigation}
            client={client}
            language={pack.tag}
            making={route.name === "new-project"}
          />
        );
      } else if (route.name === "custom" && route.level === "workspace") {
        page = customPageOf(route.page, "workspace");
      } else if (projectKey === undefined) {
        page = (
          <WorkspacePage
            route={route}
            data={data}
            components={components}
            navigation={navigation}
            client={client}
            language={pack.tag}
            persona={config.persona}
          />
        );
      } else if (data.projectError !== undefined) {
        page = (
          <ProjectMissing
            gone={data.projectFailure === undefined || saysGone(data.projectFailure)}
            onAgain={data.reload}
          />
        );
      } else if (!data.projectLoaded || project === undefined) {
        page = (
          <div className="sc-loading">
            <Spinner label={words.common.loadingProject} />
          </div>
        );
      } else {
        page = (
          <ProjectPages
            route={route}
            project={project}
            data={data}
            components={components}
            navigation={navigation}
            client={client}
            language={pack.tag}
            custom={(key) => customPageOf(key, "project")}
          />
        );
      }
      const signInAgain = (
        <Button variant="primary" onClick={() => data.actions.signInAgain()}>
          {words.common.signedOut.signIn}
        </Button>
      );
      content = (
        <components.Shell
          title={title}
          brand={config.brand}
          project={
            projectKey === undefined
              ? undefined
              : {
                  name: project?.name ?? projectKey,
                  href: projectHref(projectKey),
                  mark:
                    project === undefined ? undefined : <ProjectMark project={project} size="sm" />,
                }
          }
          nav={nav}
          menu={[
            ...workspaceNav,
            // What the console keeps (ADR-0347), reached from every page: after the workspace's own.
            { href: PATHS.kept, label: words.kept.title, current: route.name === "kept" },
            // The others whoever is here is in, of a deployment that holds several (ADR-0368).
            ...(data.me.workspacesUrl === undefined
              ? []
              : [{ href: data.me.workspacesUrl, label: words.shell.workspaces, current: false }]),
          ]}
          languages={languages.map((candidate) => ({
            tag: candidate.tag,
            label: candidate.label,
            current: candidate.tag === pack.tag,
          }))}
          onLanguage={(tag) => void data.actions.updateMe({ language: tag }).catch(() => undefined)}
          person={data.me.person}
          live={projectKey === undefined ? undefined : data.live}
          notice={
            data.sessionEnded === true ? (
              <HeadNotice
                key="signed-out"
                label={words.common.signedOut.mark}
                tone="warning"
                title={words.common.signedOut.title}
                body={words.common.signedOut.body}
                action={signInAgain}
                narrow
              />
            ) : data.newVersion !== undefined && !viaToken ? (
              // Never by itself: what a person has typed and not sent goes with the page. The
              // pages of a console served on a token are the machine's own and stay as they are.
              <HeadNotice
                key="new-version"
                label={words.common.newVersion.mark}
                tone="accent"
                title={words.common.newVersion.title}
                body={words.common.newVersion.body}
                action={
                  <Button variant="primary" onClick={() => globalThis.location.reload()}>
                    {words.common.newVersion.open}
                  </Button>
                }
              />
            ) : undefined
          }
          notifications={
            <NotificationsBell data={data} onNavigate={(href) => navigation.go(href)} />
          }
          wide={
            route.name === "board" ||
            route.name === "calendar" ||
            (route.name === "goal" && route.form === undefined) ||
            (route.name === "custom" &&
              pages.some((candidate) => candidate.key === route.page && candidate.wide === true)) ||
            (route.name === "plugin" &&
              data.plugins.some(
                (candidate) =>
                  candidate.key === route.plugin &&
                  pluginPagesAt(candidate, route.level).some(
                    (candidate, index) =>
                      candidate.wide &&
                      (route.page === undefined ? index === 0 : candidate.key === route.page),
                  ),
              ))
          }
          onNavigate={(href) => navigation.go(href)}
          onSignOut={viaToken ? undefined : () => void data.actions.signOut()}
        >
          {data.sessionEnded === true && (
            // The session ended elsewhere: the page stays under these words with what was
            // typed into it, which the sign-in page in its place would take along.
            <div className="sc-signed-out">
              <Callout tone="warning" title={words.common.signedOut.title} action={signInAgain}>
                {words.common.signedOut.body}
              </Callout>
            </div>
          )}
          <PageBoundary address={address}>{page}</PageBoundary>
        </components.Shell>
      );
    }
    // The browser's tab is called after the page it shows. It is said again at every address,
    // not only when the words change: a plugin's page may name the tab itself (the frame's
    // `title`), and that name must not outlive the page.
    const tab = tabTitle([here, data.project?.name, title]);
    // biome-ignore lint/correctness/useExhaustiveDependencies: the address is why it is said again
    useEffect(() => {
      if (typeof document !== "undefined") {
        document.title = tab;
      }
    }, [tab, address]);
    return (
      <LanguageContext.Provider value={pack}>
        <AddressContext.Provider value={address}>
          <VisitContext.Provider value={visit}>
            <RemotePicturesContext.Provider value={pictureSrc}>
              <AvatarSetsContext.Provider value={avatarSets}>{content}</AvatarSetsContext.Provider>
            </RemotePicturesContext.Provider>
          </VisitContext.Provider>
        </AddressContext.Provider>
      </LanguageContext.Provider>
    );
  }

  return {
    App,
    mount(container) {
      const root: Root = createRoot(container);
      root.render(
        <StrictMode>
          <ScreenBoundary languages={languages}>
            <App />
          </ScreenBoundary>
        </StrictMode>,
      );
      return () => root.unmount();
    },
  };
}
