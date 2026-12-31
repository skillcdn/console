// What a custom console is built from (docs/architecture.md, "The package and custom consoles"):
// the schemas and the client of the console's API, the components, and the composition of the
// default console. The first layer is also on its own at `@skillcdn/console/api`, for a server or
// a script that wants none of the pages. The styles are `@skillcdn/console/console.css`.

export * from "./api.js";
export * from "./charts.js";
export {
  AgentAccountForm,
  type AgentAccountFormProps,
  AgentAccountList,
  type AgentAccountListProps,
  agentAccountGroups,
  avatarPngBlob,
  memberSignedInAs,
  suggestLogin,
} from "./components/agents.js";
export {
  Board,
  BoardFilters,
  type BoardFiltersProps,
  type BoardProps,
  byDue,
  columnStateOf,
  FOLDED_STATES,
  filterTasks,
  TaskCard,
} from "./components/board.js";
export {
  Calendar,
  type CalendarProps,
  daysOf,
  type TaskDays,
  Week,
  type WeekProps,
  type WeekSegment,
  Workload,
  type WorkloadProps,
  type WorkloadRow,
  weekSegments,
  workloadOf,
} from "./components/calendar.js";
export { CategoryList, type CategoryListProps } from "./components/categories.js";
export {
  BarList,
  type BarListProps,
  type BarRow,
  Chart,
  type ChartProps,
  type ChartSeries,
  type FigureRow,
  FigureTable,
  type FigureTableProps,
  Legend,
  type LegendItem,
  type LegendProps,
  ShareBar,
  type ShareBarProps,
  type SharePartItem,
  Sparkline,
  type SparklineProps,
  Stat,
  type StatChange,
  type StatProps,
  Stats,
} from "./components/charts.js";
export {
  CommentCard,
  type CommentCardProps,
  type CommentDraft,
  CommentForm,
  type CommentFormProps,
  TaskThread,
  type TaskThreadProps,
  type ThreadItem,
  threadOf,
} from "./components/comments.js";
export {
  ConnectApproval,
  type ConnectApprovalProps,
  ConnectCodeForm,
  type ConnectCodeFormProps,
  ConnectWords,
  type ConnectWordsProps,
} from "./components/connect.js";
export { DecisionForm, type DecisionFormProps } from "./components/decision-form.js";
export {
  type DecisionAddressing,
  DecisionCard,
  type DecisionCardProps,
  DecisionList,
  type DecisionListProps,
  DecisionLog,
  type DecisionLogProps,
} from "./components/decision-list.js";
export {
  DESK_VIEWS,
  DeskArchive,
  type DeskArchiveProps,
  DeskFiguresView,
  type DeskFiguresViewProps,
  DeskStanding,
  type DeskStandingProps,
  type DeskView,
  DeskViews,
  DeskWords,
  type DeskWordsProps,
} from "./components/desk.js";
export {
  DeskCollectionResults,
  type DeskCollectionResultsProps,
  DeskCollections,
  type DeskCollectionsProps,
  DeskCollectionView,
  type DeskCollectionViewProps,
  type DeskFile,
  DeskItemView,
  type DeskItemViewProps,
  DeskNoRecords,
  DeskRecordCrumbs,
  DeskRecordProblems,
  DeskRecordsUnread,
  metricWords,
  ratioWords,
} from "./components/desk-records.js";
export {
  DocumentCrumbs,
  DocumentFiles,
  type DocumentFilesProps,
  DocumentForm,
  type DocumentFormProps,
  DocumentList,
  type DocumentListProps,
  DocumentSearch,
  type DocumentSearchProps,
  DocumentView,
  type DocumentViewProps,
  FolderView,
  type FolderViewProps,
} from "./components/documents.js";
export { describeEvent, EventFeed, type EventFeedProps } from "./components/event-feed.js";
export { isPicture } from "./components/files.js";
export {
  GoalForm,
  type GoalFormProps,
  GoalList,
  type GoalListProps,
  GoalView,
  type GoalViewProps,
  goalMonth,
} from "./components/goals.js";
export {
  HomeGrid,
  type HomeGridProps,
  type ProjectGlance,
  ProjectTile,
  type ProjectTileProps,
} from "./components/home.js";
export {
  Icon,
  IconPicker,
  type IconPickerProps,
  type IconProps,
  type IconSize,
} from "./components/icon.js";
export { Markdown, type MarkdownProps } from "./components/markdown.js";
export { MyDecisions, type MyDecisionsProps } from "./components/my-decisions.js";
export {
  NotificationSettings,
  type NotificationSettingsProps,
  NotificationsMenu,
  type NotificationsMenuProps,
  TaskBell,
  type TaskBellProps,
} from "./components/notifications.js";
export {
  PackConnect,
  type PackConnectProps,
  type PackConnectState,
} from "./components/pack-connect.js";
export { PackTokenWays, type PackTokenWaysProps } from "./components/pack-token.js";
export {
  PAGE_SIZE,
  Pager,
  pageOf,
  RECORD_PAGE_SIZE,
  restOf,
  SHORT_PAGE_SIZE,
  ShowMore,
  useMoreWords,
  usePaged,
} from "./components/paged.js";
export {
  ErasedNote,
  ListingForm,
  type ListingFormProps,
  PeopleList,
  type PeopleListProps,
  supervisedBy,
  TeamForm,
  type TeamFormProps,
  TeamList,
  type TeamListProps,
} from "./components/people.js";
export {
  PICKER_PAGE_LIMIT,
  Picker,
  type PickerPage,
  type PickerProps,
  type PickerSearch,
} from "./components/picker.js";
export {
  boundView,
  Lightbox,
  type LightboxProps,
  LONG_PICTURE,
  MAX_SCALE,
  openingView,
  type Picture,
  PictureOverlay,
  type PictureOverlayProps,
  type PictureSize,
  type PictureState,
  PictureThumb,
  type PictureThumbProps,
  type PictureView,
  panBy,
  usePicture,
  wheelFactor,
  wholeScale,
  ZOOM_STEP,
  zoomAround,
} from "./components/pictures.js";
export {
  BridgeRefusal,
  PluginFrame,
  type PluginFrameProps,
  performBridgeCall,
  readTheme,
} from "./components/plugin-frame.js";
export {
  type NoticeToShow,
  PluginNotices,
  type PluginNoticesProps,
  pluginNoticesToShow,
} from "./components/plugin-notices.js";
export {
  keyOf,
  MemberList,
  type MemberListProps,
  PackTokenForm,
  type PackTokenFormProps,
  PROJECT_ROLE_LABELS,
  ProjectForm,
  type ProjectFormProps,
  ProjectMark,
  ProjectRoleBadge,
  VISIBILITY_LABELS,
} from "./components/projects.js";
export {
  DEFAULT_TIMELINE_MONTHS,
  GoalTimeline,
  type GoalTimelineProps,
  type TimelineBar,
  timelineBars,
} from "./components/roadmap.js";
export {
  RulesForm,
  type RulesFormProps,
  RulesView,
  type RulesViewProps,
} from "./components/rules.js";
export {
  RUN_STATUS_LABELS,
  RunCard,
  type RunCardProps,
  RunList,
  type RunListProps,
  RunStatusBadge,
} from "./components/runs.js";
export {
  goalsSearch,
  listSearch,
  peopleSearch,
  projectsSearch,
} from "./components/searches.js";
export { SessionList, type SessionListProps } from "./components/sessions.js";
export {
  AgentHandOver,
  type AgentHandOverProps,
  AgentInvitationPanel,
  type AgentInvitationPanelProps,
  AgentStartSteps,
  type AgentStartStepsProps,
  handOverTo,
  SetupGuideView,
  type SetupGuideViewProps,
} from "./components/setup.js";
export {
  type Brand,
  HeadNotice,
  type HeadNoticeProps,
  isPlainClick,
  type LanguageChoice,
  type NavItem,
  Shell,
  type ShellProps,
} from "./components/shell.js";
export { SignIn, type SignInHelp, type SignInProps } from "./components/sign-in.js";
export {
  SkillKeeperLine,
  type SkillKeeperLineProps,
  SkillList,
  type SkillListProps,
  SkillNoteList,
  type SkillNoteListProps,
} from "./components/skills.js";
export {
  type GoalSearch,
  goalLabel,
  TaskForm,
  type TaskFormProps,
  type TaskSearch,
  taskLabel,
} from "./components/task-form.js";
export { TaskList, type TaskListProps } from "./components/task-list.js";
export { JudgeMark, TaskPeople } from "./components/task-people.js";
export { TaskView, type TaskViewProps } from "./components/task-view.js";
export {
  NewToken,
  type NewTokenProps,
  TokenForm,
  type TokenFormProps,
  TokenList,
  type TokenListProps,
} from "./components/tokens.js";
export {
  Avatar,
  AvatarPicture,
  AvatarSetsContext,
  Badge,
  Button,
  Callout,
  CategoryBadge,
  Chip,
  CopyButton,
  cx,
  Day,
  DueBadge,
  EmptyState,
  formatBytes,
  formatInstant,
  GoalStateBadge,
  KindMark,
  LinkButton,
  Meter,
  PersonChip,
  PersonOption,
  PRIORITY_LABELS,
  PriorityBadge,
  ProgressBar,
  personName,
  ROLE_LABELS,
  RoleBadge,
  Spinner,
  STATE_LABELS,
  StateBadge,
  shownName,
  Time,
  Workers,
} from "./components/ui.js";
export { VerdictForm, type VerdictFormProps } from "./components/verdict.js";
export { WhatIsKept, type WhatIsKeptProps } from "./components/what-is-kept.js";
export { WorkList, type WorkListProps } from "./components/work.js";
export {
  DEFAULT_PEOPLE_VISIBILITY,
  peopleVisibilityOf,
  timeZoneOf,
  WorkspaceServicesForm,
  type WorkspaceServicesFormProps,
  WorkspaceServicesView,
  WorkspaceSettingsForm,
  type WorkspaceSettingsFormProps,
  WorkspaceSettingsView,
  type WorkspaceSettingsViewProps,
  WorkspaceSkillsForm,
  type WorkspaceSkillsFormProps,
  WorkspaceUsageView,
  weekStartOf,
} from "./components/workspace.js";
export { ConnectPage, type ConnectPageProps } from "./connect-page.js";
export {
  type ConsoleApp,
  type ConsoleComponents,
  type ConsoleConfig,
  type CustomPage,
  type CustomPageContext,
  createConsole,
  customPageLabel,
  DEFAULT_COMPONENTS,
} from "./console.js";
export { type ConsoleActions, type ConsoleData, type KeptList, useConsoleData } from "./data.js";
export {
  addDays,
  addMonths,
  dateOf,
  dayOf,
  daysBetween,
  firstDayOfWeek,
  formatDay,
  formatDays,
  formatMonth,
  formatWeekday,
  type GridDay,
  isDay,
  isMonth,
  monthGrid,
  monthOf,
  today,
  weekdays,
  weekOf,
} from "./dates.js";
export {
  DESK_ENDINGS,
  DESK_PROJECTS,
  DESK_RUNS,
  DESK_STATES,
  DESK_TASKS,
  DESK_WEEKS,
  type DeskCategory,
  type DeskEnding,
  type DeskFigures,
  type DeskHistory,
  type DeskProject,
  type DeskReader,
  type DeskRun,
  type DeskTask,
  type DeskWeek,
  figuresOf,
  readHistory,
  readOpenRuns,
  standingOf,
  withHistory,
} from "./desk.js";
export {
  DESK_PAGE_KEY,
  DeskPage,
  type DeskPageProps,
  deskHref,
  deskPage,
  deskViewOf,
} from "./desk-page.js";
export {
  bestItems,
  type CollectionRecords,
  type CollectionResults,
  type CollectionSummary,
  type FieldValue,
  fieldsOf,
  figuresOfRows,
  filePath,
  fileSrc,
  httpsLink,
  itemResults,
  lastMadeOn,
  type MetricFigure,
  previewPath,
  previewSrc,
  probeFile,
  type RatioFigure,
  RECORD_BEST,
  RECORD_WEEKS,
  RECORDS_BASE,
  type RecordFileState,
  type RecordProblem,
  type RecordsAddress,
  type RecordsOverview,
  type RecordsReader,
  readCollection,
  readDeskRecords,
  recordsAddressOf,
  recordsQuery,
  resultsOf,
  statusCounts,
} from "./desk-records.js";
export { DeskRecords, type DeskRecordsProps } from "./desk-records-page.js";
export { DocsPage, type DocsPageProps } from "./docs-page.js";
export {
  GLANCE_REM,
  type GlanceList,
  glanceFit,
  glanceProjects,
  isGlanceSize,
} from "./home-tiles.js";
export {
  chooseLanguage,
  DEFAULT_LANGUAGES,
  ENGLISH,
  KOREAN,
  LanguageContext,
  type LanguagePack,
  type Messages,
  packFor,
  useLanguage,
  useWords,
} from "./i18n/index.js";
export {
  awaitsVerdictOf,
  hasPartIn,
  judgeOf,
  judgeShownOf,
  reviewsTask,
  shownForReviewOf,
} from "./judge.js";
export { KEPT_AGAIN_MS, type Kept, type KeptOptions } from "./kept.js";
export {
  AGENTS_VIEWS,
  type AgentsView,
  type AgentTab,
  agentApprovalHref,
  agentHref,
  agentSettingsHref,
  agentsHref,
  agentWorkHref,
  type BoardFilter,
  boardHref,
  calendarHref,
  connectHref,
  customPageHref,
  type DocsView,
  decisionHref,
  decisionsHref,
  docHref,
  GOAL_TASK_VIEWS,
  type GoalPageOptions,
  type GoalTaskView,
  goalHref,
  matchRoute,
  type Navigation,
  newDecisionHref,
  newGoalHref,
  newTaskHref,
  PATHS,
  type ProjectPage,
  personAgentsHref,
  personWorkHref,
  pluginHref,
  pluginSettingsHref,
  projectHref,
  projectSettingsHref,
  type Route,
  roadmapHref,
  type SecretApprovalAsked,
  settingsHref,
  setupHref,
  signInFailureOf,
  type TaskFormKind,
  taskHref,
  withoutSignInParam,
  workHref,
} from "./router.js";
export { CONSOLE_TOKENS } from "./tokens.js";
export { errorWords, saysGone, useAction, wordsForFailure } from "./use-action.js";
export { useGlances } from "./use-glances.js";
export { KEPT_FIGURES, type KeptFate, type KeptFigures, type KeptRow } from "./what-is-kept.js";
