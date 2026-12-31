// The brand's marks, as main.tsx takes them (ADR-0013): the crumbs stand after the lockup.
import symbol from "@skillcdn/brand/symbol.svg";
import wordmark from "@skillcdn/brand/wordmark-black.svg";
import {
  Avatar,
  Badge,
  BarList,
  type BoardFilter,
  BoardFilters,
  Button,
  Calendar,
  Callout,
  CategoryBadge,
  Chart,
  Chip,
  CONSOLE_TOKENS,
  CopyButton,
  cx,
  Day,
  DocumentCrumbs,
  DueBadge,
  EmptyState,
  ENGLISH,
  FigureTable,
  filterTasks,
  formatBytes,
  GOAL_STATES,
  GoalStateBadge,
  ICON_GROUP_LIST,
  Icon,
  type IconName,
  IconPicker,
  KindMark,
  KOREAN,
  LanguageContext,
  Legend,
  LinkButton,
  listSearch,
  Markdown,
  Meter,
  NotificationSettings,
  NotificationsMenu,
  Pager,
  PersonChip,
  PersonOption,
  Picker,
  PriorityBadge,
  ProgressBar,
  ProjectMark,
  peopleSearch,
  type RestEvent,
  type RestNotification,
  type RestPerson,
  type RestTeam,
  RoleBadge,
  RUN_STATUSES,
  RunStatusBadge,
  ShareBar,
  ShowMore,
  Sparkline,
  Spinner,
  Stat,
  StateBadge,
  Stats,
  TASK_STATES,
  TaskBell,
  TaskList,
  TaskPeople,
  Time,
  useWords,
  Workers,
} from "@skillcdn/console";
import {
  Children,
  type CSSProperties,
  type FormEvent,
  isValidElement,
  type ReactElement,
  type ReactNode,
  StrictMode,
  useState,
} from "react";
import { createRoot } from "react-dom/client";
// The page stands on the console's own stylesheet and face, as main.tsx loads them.
import "@skillcdn/console/console.css";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";
// biome-ignore lint/correctness/useImportExtensions: the page's own stylesheet beside this file, not a module
import "./parts.css";
import {
  alice,
  bob,
  carol,
  categories,
  closeGoal,
  counts,
  DAYS,
  dave,
  ENTRIES,
  erin,
  erinsTasks,
  FIGURE,
  goals,
  HOURS,
  INVOICES,
  judgedByErin,
  juno,
  ledger,
  MONTH,
  mira,
  NOW,
  PORTRAIT,
  payrollProject,
  people,
  reconcile,
  SEAL,
  SUPPLIERS,
  TODAY,
  tasks,
  teams,
  WEEKS,
  WRITTEN_TEXT,
} from "./parts-data.js";

// Every part of the console's pages by itself (packages/console/src/styles/README.md, the
// catalogue): the tokens, then a section for each row of the catalogue, in its order, with the
// part in every variant, size and state it has. For whoever changes how the pages look: a part
// is looked at here, alone and whole, before the pages that use it. A page of the development
// server only (`pnpm dev`, at /parts): the build's input is index.html alone, and the image
// carries none of this. It asks nothing of the API and needs nobody signed in; what a component
// takes is invented (parts-data.ts). `pnpm check:styles` holds the sections to the catalogue.

// --- the page's own pieces ---------------------------------------------------------------------

const TODAY_NOON = "2026-03-12T12:00:00.000Z";
let noticed = 0;

/** A task's bell that turns as it is pressed. */
function BellSpecimen() {
  const [on, setOn] = useState(true);
  return <TaskBell on={on} onChange={setOn} />;
}

/** What a member is told of: each choice kept as it is made. */
function NotificationSettingsSpecimen() {
  const defaults = {
    assigned: false,
    ready: false,
    moved: false,
    changed: false,
    mentioned: true,
    commented: false,
    archived: false,
    decision: false,
    answered: false,
    agent: true,
  };
  const [kinds, setKinds] = useState<Record<string, boolean>>({
    ...defaults,
    commented: true,
    decision: true,
  });
  return (
    <NotificationSettings
      settings={{ kinds, defaults, projectsOff: [], ownAgents: false }}
      projects={[
        { key: "ledger", name: "Ledger" },
        { key: "ops", name: "Operations" },
      ]}
      onChange={(input) => {
        if (input.reset === true) {
          setKinds(defaults);
          return;
        }
        setKinds((before) => ({ ...before, ...input.kinds }));
      }}
    />
  );
}

/** A notification of an invented event: why the reader is told, what happened, and when they read it. */
function notice(
  kind: string,
  event: RestEvent["kind"],
  readAt: string | null,
  data: RestEvent["data"],
): RestNotification {
  noticed += 1;
  const agent = event === "agent.state_changed";
  return {
    id: `0195c0de-0000-7000-8000-${String(noticed).padStart(12, "0")}`,
    kind,
    followed: false,
    readAt,
    createdAt: NOW,
    event: {
      id: noticed,
      kind: event,
      actor: agent ? mira : bob,
      agent: null,
      projectId: null,
      taskId: null,
      decisionId: null,
      runId: null,
      documentId: null,
      goalId: null,
      plugin: null,
      via: null,
      data,
      createdAt: NOW,
    },
    project: agent ? null : { ...ledger, glyph: null, icon: null },
  };
}

interface PartProps {
  /** The part's name, as its row of the catalogue has it. Written first, a plain string: the check reads it from this file's text. */
  readonly name: string;
  /** The classes that are the part's own, as the row lists them. */
  readonly classes: string;
  /** What the part is for, in a line. */
  readonly use: string;
  /** What the part lies on in a real page: a pane, as most do, or the field itself, as a pane does. */
  readonly ground?: "pane" | "field";
  readonly children: ReactNode;
}

/** The picker with a choice of its own, so that choosing is seen. */
function IconChoice() {
  const [value, setValue] = useState<IconName | null>("calendar");
  return <IconPicker value={value} label="Icon" onChange={setValue} />;
}

/** One part's section: its name, its classes, what it is for, and the part itself below. */
function Part(props: PartProps) {
  const head = (
    <>
      <div className="sc-section-head">
        <h2 className="sc-section-title">{props.name}</h2>
        <code className="sc-muted">{props.classes}</code>
      </div>
      <p className="sc-muted">{props.use}</p>
    </>
  );
  if (props.ground === "field") {
    // A pane within a pane would be glass over glass: the head keeps the section's pane, and
    // the part lies under it on the field, where a real page has it.
    return (
      <section id={props.name} aria-label={props.name}>
        <div className="sc-panel">{head}</div>
        <div className="dev-specimens dev-specimens-field">{props.children}</div>
      </section>
    );
  }
  return (
    <section id={props.name} className="sc-panel" aria-label={props.name}>
      {head}
      <div className="dev-specimens">{props.children}</div>
    </section>
  );
}

/** One showing of a part: what is shown, in the small capitals, over the part; `row` for small things side by side. */
function Specimen(props: {
  readonly label: string;
  readonly row?: boolean;
  readonly children: ReactNode;
}) {
  return (
    <div className="dev-specimen">
      <p className="sc-eyebrow">{props.label}</p>
      {props.row === true ? <div className="dev-row">{props.children}</div> : props.children}
    </div>
  );
}

/** The header's bar, held still: what the crumbs, the person's menu and the tabs lie on. */
function HeaderBar(props: { readonly children: ReactNode }) {
  return <div className="sc-header dev-static">{props.children}</div>;
}

/** The caret of a menu's label and of a tab that opens a list, as the shell draws it: the pack's glyph at its smallest. */
function Caret() {
  return <Icon name="chevron-down" size="xs" className="sc-menu-caret" />;
}

/** A form here sends nothing anywhere. */
const stay = (event: FormEvent) => event.preventDefault();

const SIZES = ["xs", "sm", "md", "lg", "xl"] as const;

// --- the tokens --------------------------------------------------------------------------------

/** The tokens whose names begin so, in the order the package lists them. */
const tokens = (...prefixes: readonly string[]): readonly string[] =>
  CONSOLE_TOKENS.filter((name) => prefixes.some((prefix) => name.startsWith(prefix)));

// What a swatch is drawn with is the token it shows and the tokens around it, set on the
// element: this page's measure of a value, and no look of the page's own.
const colourOf = (name: string): CSSProperties => ({
  background: `var(${name})`,
  border: "var(--sc-border)",
  borderRadius: "var(--sc-radius-md)",
});
const radiusOf = (name: string): CSSProperties => ({
  background: "var(--sc-color-accent-subtle)",
  border: "var(--sc-border-strong)",
  borderRadius: `var(${name})`,
});
const shadowOf = (name: string): CSSProperties => ({
  background: "var(--sc-color-bg-raised)",
  borderRadius: "var(--sc-radius-lg)",
  boxShadow: `var(${name})`,
});
const spaceOf = (name: string): CSSProperties => ({
  width: `var(${name})`,
  background: "var(--sc-color-accent-solid)",
});

/** A token's name, as a key reads. */
function TokenName(props: { readonly name: string }) {
  return <code className="sc-project-key">{props.name}</code>;
}

function Swatches(props: {
  readonly names: readonly string[];
  readonly styleOf: (name: string) => CSSProperties;
  readonly shape?: boolean;
}) {
  return (
    <div className="dev-swatches">
      {props.names.map((name) => (
        <div key={name} className="dev-swatch">
          <span
            className={props.shape === true ? "dev-swatch-shape" : "dev-swatch-colour"}
            style={props.styleOf(name)}
          />
          <TokenName name={name} />
        </div>
      ))}
    </div>
  );
}

/** A scale of type: a row per step, set in it. */
function TypeScale(props: {
  readonly names: readonly string[];
  readonly styleOf: (name: string) => CSSProperties;
}) {
  return (
    <div className="dev-scale">
      {props.names.map((name) => (
        <div key={name} className="dev-scale-row">
          <TokenName name={name} />
          <span style={props.styleOf(name)}>Acme closes its books on the fifth</span>
        </div>
      ))}
    </div>
  );
}

/** The values every part reads (styles/tokens.css), by the names the package lists them under. */
function Tokens() {
  return (
    <section id="tokens" className="sc-panel" aria-label="tokens">
      <div className="sc-section-head">
        <h2 className="sc-section-title">tokens</h2>
        <code className="sc-muted">--sc-*</code>
      </div>
      <p className="sc-muted">
        Every value: the colours, the type, the space, the shape. A part reads them and writes none
        of its own.
      </p>
      <div className="dev-specimens">
        <Specimen label="Colours">
          <Swatches names={tokens("--sc-color-")} styleOf={colourOf} />
        </Specimen>
        <Specimen label="Colours of a series">
          <Swatches names={tokens("--sc-series-")} styleOf={colourOf} />
        </Specimen>
        <Specimen label="Type: the sizes">
          <TypeScale
            names={tokens("--sc-text-")}
            styleOf={(name) => ({ fontSize: `var(${name})` })}
          />
        </Specimen>
        <Specimen label="Type: the weights and the faces">
          <TypeScale
            names={tokens("--sc-weight-")}
            styleOf={(name) => ({ fontWeight: `var(${name})` })}
          />
          <TypeScale
            names={tokens("--sc-font-")}
            styleOf={(name) => ({ fontFamily: `var(${name})` })}
          />
        </Specimen>
        <Specimen label="Space">
          <div className="dev-scale">
            {tokens("--sc-space-").map((name) => (
              <div key={name} className="dev-scale-row">
                <TokenName name={name} />
                <span className="dev-measure" style={spaceOf(name)} />
              </div>
            ))}
          </div>
        </Specimen>
        <Specimen label="Radii">
          <Swatches names={tokens("--sc-radius-")} styleOf={radiusOf} shape />
        </Specimen>
        <Specimen label="Shadows">
          <Swatches
            names={tokens("--sc-shadow-", "--sc-glow", "--sc-glass-lift")}
            styleOf={shadowOf}
            shape
          />
        </Specimen>
      </div>
    </section>
  );
}

// --- specimens that hold a state of their own --------------------------------------------------

function Pickers() {
  const [found, setFound] = useState<RestPerson | undefined>(undefined);
  const [chosen, setChosen] = useState<RestPerson | undefined>(bob);
  const [manager, setManager] = useState<RestPerson | undefined>(alice);
  const [nobody, setNobody] = useState<RestPerson | undefined>(undefined);
  const [kept, setKept] = useState<RestPerson | undefined>(alice);
  const [keptQuiet, setKeptQuiet] = useState<RestPerson | undefined>(bob);
  const search = peopleSearch(people);
  const person = (candidate: RestPerson) => <PersonChip person={candidate} />;
  const option = (candidate: RestPerson) => <PersonOption person={candidate} />;
  return (
    <>
      <Specimen label="The field: enter it, and it lists what the words find">
        <div className="dev-fields">
          <Picker
            value={found}
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="A worker"
            placeholder="Find a person"
            onChange={setFound}
          />
          <Picker
            value={undefined}
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            label="A worker, not to be changed"
            placeholder="Find a person"
            disabled
            onChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen label="Chosen, with the way to clear it; and a choice held until it is read back">
        <div className="dev-fields">
          <Picker
            value={chosen}
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="A worker"
            placeholder="Find a person"
            onChange={setChosen}
          />
          <Picker
            value={undefined}
            held="The February close"
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            label="A goal"
            placeholder="Any goal"
            onChange={() => undefined}
          />
        </div>
      </Specimen>
      <Specimen label="Quiet: a fact changed in place, chosen and not">
        <div className="dev-fields">
          <Picker
            className="sc-picker-quiet"
            value={manager}
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="The manager"
            placeholder="Nobody"
            onChange={setManager}
          />
          <Picker
            className="sc-picker-quiet"
            value={nobody}
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="The manager"
            placeholder="Nobody"
            onChange={setNobody}
          />
        </div>
      </Specimen>
      <Specimen label="Required: the press opens the field over what stands, and what stood stands again unless another is chosen">
        <div className="dev-fields">
          <Picker
            value={kept}
            required
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="The manager of an agent account"
            placeholder={kept === undefined ? "Find a person" : (kept.name ?? kept.login)}
            onChange={(candidate) => setKept(candidate ?? kept)}
          />
          <Picker
            className="sc-picker-quiet"
            value={keptQuiet}
            required
            search={search}
            keyOf={(candidate) => candidate.id}
            render={person}
            renderOption={option}
            label="The manager of an agent account"
            placeholder={
              keptQuiet === undefined ? "Find a person" : (keptQuiet.name ?? keptQuiet.login)
            }
            onChange={(candidate) => setKeptQuiet(candidate ?? keptQuiet)}
          />
        </div>
      </Specimen>
      <Specimen label="Add: the way to one more, at the end of a row of chips">
        <TeamChips />
      </Specimen>
      <Specimen label="The list, as it opens under the field">
        <div className="dev-narrow">
          {/* The list of the picker above, written out: open over the page it would hide what follows. */}
          <div className="sc-picker-list dev-static">
            <div className="sc-picker-option sc-picker-option-active">
              <PersonOption person={alice} />
            </div>
            <div className="sc-picker-option">
              <PersonOption person={bob} />
            </div>
            <div className="sc-picker-option">
              <PersonOption person={mira} />
            </div>
            <div className="sc-picker-note">
              <button type="button" className="sc-button sc-button-ghost sc-button-sm">
                Show more
              </button>
            </div>
          </div>
        </div>
      </Specimen>
      <Specimen label="The list, with nothing found">
        <div className="dev-narrow">
          <div className="sc-picker-list dev-static">
            <div className="sc-picker-note sc-muted">Nothing matches</div>
          </div>
        </div>
      </Specimen>
    </>
  );
}

/** A row of chips a person adds to and takes from: the teams someone is in. */
function TeamChips() {
  const [joined, setJoined] = useState<readonly RestTeam[]>(teams.slice(0, 2));
  const toJoin = teams.filter((team) => !joined.includes(team));
  return (
    <div className="sc-chips">
      {joined.map((team) => (
        <Chip
          key={team.id}
          onRemove={() => setJoined(joined.filter((held) => held !== team))}
          removeLabel={`Remove: ${team.name}`}
        >
          {team.name}
        </Chip>
      ))}
      {toJoin.length > 0 && (
        <Picker<RestTeam>
          className="sc-picker-add"
          value={undefined}
          search={listSearch(toJoin, (team, typed) => team.name.toLowerCase().includes(typed))}
          keyOf={(team) => team.id}
          render={(team) => team.name}
          label="Add to a team"
          placeholder="Add to a team"
          onChange={(team) => {
            if (team !== undefined) {
              setJoined([...joined, team]);
            }
          }}
        />
      )}
    </div>
  );
}

function Pagers() {
  const [page, setPage] = useState(1);
  const [rest, setRest] = useState(130);
  return (
    <>
      <Specimen label="Turned by pages: no step before the first, none after the last">
        <Pager page={page} pages={5} total={92} pageSize={20} onPage={setPage} />
      </Specimen>
      <Specimen label="Each page an address">
        <Pager page={3} pages={5} total={92} pageSize={20} pageHref={() => "#pager"} />
      </Specimen>
      <Specimen label="Grown by a page at a time">
        <ShowMore rest={rest} onMore={() => setRest((left) => (left > 50 ? left - 50 : 130))} />
      </Specimen>
    </>
  );
}

function Filters() {
  const [filter, setFilter] = useState<BoardFilter>({ category: "bookkeeping" });
  return (
    <BoardFilters
      filter={filter}
      categories={categories}
      goals={goals}
      people={people}
      me={alice}
      shown={filterTasks(tasks, filter, alice).length}
      total={tasks.length}
      onChange={setFilter}
    />
  );
}

/** A member as a card of the people's page, with what stands in its facts and at its foot. */
function PersonCard(props: {
  readonly person: RestPerson;
  readonly you?: boolean;
  readonly out?: boolean;
  readonly note: string;
  readonly children: ReactNode;
}) {
  const { person } = props;
  return (
    <li className={cx("sc-person-card", props.out === true && "sc-person-card-out")}>
      <div className="sc-person-card-head">
        <Avatar person={person} size="lg" />
        <div className="sc-person-card-who">
          <span className="sc-person-card-name">
            <a className="sc-person-card-link" href="#person">
              {person.name ?? person.login}
            </a>
            {person.kind === "agent" && <Badge>Agent</Badge>}
            {props.you === true && <span className="sc-person-you">you</span>}
          </span>
          {typeof person.title === "string" && (
            <span className="sc-person-card-title">{person.title}</span>
          )}
          <span className="sc-person-card-note">{props.note}</span>
        </div>
      </div>
      <dl className="sc-person-facts">{props.children}</dl>
      <div className="sc-person-card-ways">
        <a className="sc-button sc-button-ghost sc-button-sm" href="#person">
          Work
        </a>
        <a className="sc-button sc-button-ghost sc-button-sm" href="#person">
          Agents
        </a>
        <Button variant="ghost" size="sm">
          {props.out === true ? "Let back in" : "Deactivate"}
        </Button>
      </div>
    </li>
  );
}

function PersonCards() {
  const [manager, setManager] = useState<RestPerson | undefined>(alice);
  return (
    <ul className="sc-people">
      <PersonCard person={alice} you note="alice · Member of acme">
        <div className="sc-person-fact">
          <dt>Role</dt>
          <dd>
            <RoleBadge role={alice.role} />
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Manager</dt>
          <dd>
            <span className="sc-muted">Nobody</span>
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Work email</dt>
          <dd>
            <span className="sc-person-email">alice@acme.test</span>
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Direct reports</dt>
          <dd>
            <span className="sc-person-reports">
              <span className="sc-workers">
                {[bob, carol, erin].map((report) => (
                  <Avatar key={report.id} person={report} size="sm" />
                ))}
              </span>
              <span className="sc-muted">4 people</span>
            </span>
          </dd>
        </div>
      </PersonCard>
      <PersonCard person={bob} note="bob · Member of acme">
        <div className="sc-person-fact">
          <dt>Title</dt>
          <dd>
            <input
              className="sc-input sc-input-quiet"
              aria-label="Title of Bob Arroyo"
              defaultValue="Accountant"
              placeholder="Nobody"
            />
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Role</dt>
          <dd>
            <select
              className="sc-input sc-input-quiet"
              aria-label="Role of Bob Arroyo"
              defaultValue="member"
            >
              <option value="admin">Administrator</option>
              <option value="member">Member</option>
            </select>
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Manager</dt>
          <dd>
            <Picker
              className="sc-picker-quiet"
              value={manager}
              search={peopleSearch(people.filter((candidate) => candidate !== bob))}
              keyOf={(candidate) => candidate.id}
              render={(candidate) => <PersonChip person={candidate} />}
              renderOption={(candidate) => <PersonOption person={candidate} />}
              label="Manager of Bob Arroyo"
              placeholder="Nobody"
              onChange={setManager}
            />
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Teams</dt>
          <dd>
            <TeamChips />
          </dd>
        </div>
      </PersonCard>
      <PersonCard person={mira} note="@mira · Listed by an administrator">
        <div className="sc-person-fact">
          <dt>Role</dt>
          <dd>
            <RoleBadge role={mira.role} />
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Manager</dt>
          <dd>
            <PersonChip person={alice} />
          </dd>
        </div>
      </PersonCard>
      <PersonCard person={juno} out note="@juno · Out since Feb 20">
        <div className="sc-person-fact">
          <dt>Role</dt>
          <dd>
            <RoleBadge role={juno.role} />
          </dd>
        </div>
        <div className="sc-person-fact">
          <dt>Manager</dt>
          <dd>
            <PersonChip person={bob} />
          </dd>
        </div>
      </PersonCard>
    </ul>
  );
}

/** The panel of the person's menu, as the shell writes it. */
function MenuPanel(props: { readonly className?: string }) {
  return (
    <div className={cx("sc-menu-panel", props.className)}>
      <p className="sc-menu-who">
        <span>Alice Lindqvist</span>
        <span className="sc-muted">alice</span>
      </p>
      <nav className="sc-menu-list" aria-label="Workspace">
        <a className="sc-menu-link" href="#menu" aria-current="page">
          Projects
        </a>
        <a className="sc-menu-link" href="#menu">
          My work
        </a>
        <a className="sc-menu-link" href="#menu">
          People
        </a>
        <p className="sc-menu-heading">Plugins</p>
        <a className="sc-menu-link" href="#menu">
          Leave
        </a>
        <a className="sc-menu-link" href="#menu">
          Expenses
        </a>
      </nav>
      <fieldset className="sc-menu-languages">
        <legend className="sc-menu-heading">Language</legend>
        <button type="button" className="sc-menu-link sc-menu-chosen" aria-pressed="true">
          {ENGLISH.label}
        </button>
        <button type="button" lang={KOREAN.tag} className="sc-menu-link" aria-pressed="false">
          {KOREAN.label}
        </button>
      </fieldset>
      <button type="button" className="sc-menu-link sc-menu-out">
        Sign out
      </button>
    </div>
  );
}

/** One task's page, laid out as the task view lays it out. */
function Detail() {
  const words = useWords();
  const task = reconcile;
  return (
    <div className="sc-task">
      <header className="sc-task-header">
        <div className="sc-task-heading">
          <h3 className="sc-task-title">
            <span className="sc-card-number">#{task.number}</span> {task.title}
          </h3>
          <div className="sc-task-badges">
            <StateBadge state={task.state} />
            {task.category !== null && <CategoryBadge category={task.category} />}
            <PriorityBadge priority={task.priority} />
            {task.dueOn !== null && (
              <DueBadge dueOn={task.dueOn} state={task.state} today={TODAY} />
            )}
          </div>
        </div>
        <div className="sc-task-actions">
          <a className="sc-button sc-button-secondary" href="#detail">
            Edit
          </a>
          <a className="sc-button sc-button-secondary" href="#detail">
            Raise a decision
          </a>
          <Button variant="secondary">Archive</Button>
        </div>
      </header>
      <div className="sc-task-body">
        <div className="sc-task-main">
          <Markdown
            source={
              "The close is three differences away. Each is in the ledger, and the closing checklist says what a closed month needs.\n\n- The bank statement of the 27th, imported twice\n- A card payment with no account"
            }
          />
          <section className="sc-task-section" aria-label="Links">
            <h4 className="sc-section-title">Links</h4>
            <ul className="sc-link-list">
              {task.links.map((link) => (
                <li key={link.url}>
                  <a href="#detail">{link.label ?? link.url}</a>
                </li>
              ))}
            </ul>
          </section>
          <section className="sc-task-section" aria-label="Discussion">
            <h4 className="sc-section-title">Discussion</h4>
            <p className="sc-muted">Nothing was said about this task yet.</p>
          </section>
        </div>
        <aside className="sc-task-aside" aria-label="Facts">
          <dl className="sc-facts">
            <div>
              <dt>State</dt>
              <dd>
                <select className="sc-input" aria-label="State" defaultValue={task.state}>
                  {TASK_STATES.map((state) => (
                    <option key={state} value={state}>
                      {words.vocabulary.state[state]}
                    </option>
                  ))}
                </select>
              </dd>
            </div>
            <div>
              <dt>Priority</dt>
              <dd>{words.vocabulary.priority[task.priority]}</dd>
            </div>
            {task.category !== null && (
              <div>
                <dt>Category</dt>
                <dd>
                  <CategoryBadge category={task.category} />
                </dd>
              </div>
            )}
            <div>
              <dt>Goal</dt>
              <dd>
                <a href="#detail">{closeGoal.title}</a>
              </dd>
            </div>
            <div>
              <dt>Owner</dt>
              <dd>
                <PersonChip person={task.owner} />
              </dd>
            </div>
            <div>
              <dt>Workers</dt>
              <dd>
                <ul className="sc-worker-list">
                  {task.workers.map((worker) => (
                    <li key={worker.id}>
                      <PersonChip person={worker} />
                    </li>
                  ))}
                </ul>
              </dd>
            </div>
            <div>
              <dt>Written</dt>
              <dd>
                <Time iso={task.createdAt} />
              </dd>
            </div>
          </dl>
          <section className="sc-task-section" aria-label="Part of it">
            <h4 className="sc-section-title">Part of it</h4>
            <p className="sc-muted">No task is part of this one.</p>
          </section>
        </aside>
      </div>
    </div>
  );
}

// --- the page ----------------------------------------------------------------------------------

/** The agent a person acted through, in the words of the page's language. */
function ThroughAnAgent() {
  const words = useWords();
  return (
    <span>
      <PersonChip person={bob} />
      <span className="sc-feed-agent" title="desk">
        {words.feed.as("desk")}
      </span>
    </span>
  );
}

/**
 * The sections, in the catalogue's order. Each is a `Part` written at this level, its name
 * first, and nowhere else: the list at the page's side reads the names from here, and the check
 * reads them from this text.
 */
const sections: ReactElement<{ readonly children: ReactNode }> = (
  <>
    <Part
      name="button"
      classes="sc-button*"
      use="Anything pressed. Primary is the one act of a form or a page, secondary the act beside it, ghost an act among content, danger what takes something away; small in a row or a head; a glyph alone where it is pressed to turn something on or off."
    >
      <Specimen label="The variants" row>
        <Button variant="primary">Save the task</Button>
        <Button variant="secondary">Cancel</Button>
        <Button variant="ghost">Remove</Button>
        <Button variant="danger">Delete the project</Button>
      </Specimen>
      <Specimen label="Small" row>
        <Button variant="primary" size="sm">
          Save the task
        </Button>
        <Button variant="secondary" size="sm">
          Cancel
        </Button>
        <Button variant="ghost" size="sm">
          Remove
        </Button>
        <Button variant="danger" size="sm">
          Delete the project
        </Button>
      </Specimen>
      <Specimen label="Not to be pressed now" row>
        <Button variant="primary" disabled>
          Save the task
        </Button>
        <Button variant="secondary" disabled>
          Cancel
        </Button>
        <Button variant="ghost" disabled>
          Remove
        </Button>
        <Button variant="danger" disabled>
          Delete the project
        </Button>
        <span className="sc-button sc-button-secondary sc-button-sm" aria-disabled="true">
          Previous
        </span>
      </Specimen>
      <Specimen
        label="A glyph alone, pressed to turn something on or off: a task's bell, on and off"
        row
      >
        <BellSpecimen />
        <TaskBell on={false} onChange={() => undefined} />
      </Specimen>
      <Specimen label="A link that reads as a button" row>
        <LinkButton href="#button" variant="primary">
          Write a task
        </LinkButton>
        <LinkButton href="#button">Archive</LinkButton>
      </Specimen>
      <Specimen label="Copies a text, and says so once it has" row>
        <CopyButton text="console login --url https://console.acme.test" />
        <CopyButton text="console login --url https://console.acme.test" size="sm" />
      </Specimen>
    </Part>

    <Part
      name="input"
      classes="sc-input*, sc-textarea*"
      use="What is typed into or chosen from: a line, a select, a text area. Quiet is a fact changed in place, which reads as its value until the pointer or the focus is on it; a group puts a fixed word before a field; one marked aria-invalid holds what will not be taken."
    >
      <Specimen label="A line: filled, empty, not to be changed, and in its kinds">
        <div className="dev-fields">
          <input
            className="sc-input"
            aria-label="A title"
            defaultValue="Reconcile the three differences"
          />
          <input
            className="sc-input"
            aria-label="An empty title"
            placeholder="What is to be done"
          />
          <input
            className="sc-input"
            aria-label="A closed month"
            defaultValue="February"
            disabled
          />
          <input className="sc-input" type="search" aria-label="Words" placeholder="Words" />
          <input className="sc-input" type="date" aria-label="A day" defaultValue={TODAY} />
          <input className="sc-input" type="number" aria-label="A number" defaultValue={12} />
        </div>
      </Specimen>
      <Specimen label="A select">
        <div className="dev-fields">
          <select className="sc-input" aria-label="Priority" defaultValue="high">
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <select className="sc-input" aria-label="A category, not to be changed" disabled>
            <option>Bookkeeping</option>
          </select>
        </div>
      </Specimen>
      <Specimen label="A text area">
        <textarea
          className="sc-input sc-textarea"
          aria-label="What the task is"
          rows={4}
          defaultValue={
            "The bank statement of the 27th was imported twice.\nTake the second import out, then match the card payment."
          }
        />
      </Specimen>
      <Specimen label="A file">
        <div className="dev-narrow">
          <input className="sc-input sc-input-file" type="file" aria-label="An image" />
        </div>
      </Specimen>
      <Specimen label="Quiet: a fact changed in place">
        <div className="dev-fields">
          <input
            className="sc-input sc-input-quiet"
            aria-label="A title, changed in place"
            defaultValue="Accountant"
          />
          <div>
            <select
              className="sc-input sc-input-quiet"
              aria-label="A role, changed in place"
              defaultValue="member"
            >
              <option value="admin">Administrator</option>
              <option value="member">Member</option>
            </select>
          </div>
        </div>
      </Specimen>
      <Specimen label="A group: a fixed word before the field">
        <div className="dev-narrow">
          <span className="sc-input-group">
            <span className="sc-input-prefix">skills.acme.test/</span>
            <input className="sc-input" aria-label="The skills' address" placeholder="ledger" />
          </span>
        </div>
      </Specimen>
      <Specimen label="Wrong: what it holds will not be taken">
        <div className="dev-fields">
          <input
            className="sc-input"
            aria-label="A domain written wrong"
            aria-invalid="true"
            defaultValue="acme"
          />
          <select
            className="sc-input"
            aria-label="A reviewer the console refused"
            aria-invalid="true"
            defaultValue="bob"
          >
            <option value="bob">Bob</option>
          </select>
        </div>
      </Specimen>
    </Part>

    <Part
      name="form"
      classes="sc-form*, sc-field*, sc-check*, sc-member-form"
      use="A form: a field under its label with a hint, fields side by side, parts under headings, its buttons, what went wrong, a tick with its words, a small form on one line."
    >
      <Specimen label="A form in parts">
        <form className="sc-form" aria-label="A task" onSubmit={stay}>
          <section className="sc-form-part" aria-label="What">
            <h3 className="sc-section-title">What</h3>
            <label className="sc-field">
              <span className="sc-field-label">Title</span>
              <input className="sc-input" defaultValue="Check the March payroll" />
              <span className="sc-field-hint">A line that says what is done once it is done.</span>
            </label>
            <div className="sc-field">
              <label className="sc-field-label" htmlFor="dev-form-payslips">
                Payslips from
              </label>
              <input
                id="dev-form-payslips"
                className="sc-input"
                aria-invalid="true"
                aria-describedby="dev-form-payslips-wrong dev-form-payslips-hint"
                defaultValue="acme"
              />
              <span id="dev-form-payslips-wrong" className="sc-form-error" role="alert">
                The domain alone, written as acme.example.
              </span>
              <span id="dev-form-payslips-hint" className="sc-field-hint">
                The domain the payslips are sent from.
              </span>
            </div>
            <div className="sc-field-row">
              <label className="sc-field">
                <span className="sc-field-label">Priority</span>
                <select className="sc-input" defaultValue="normal">
                  <option value="low">Low</option>
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
              </label>
              <label className="sc-field">
                <span className="sc-field-label">Begins</span>
                <input className="sc-input" type="date" defaultValue="2026-03-16" />
              </label>
              <label className="sc-field">
                <span className="sc-field-label">Due</span>
                <input className="sc-input" type="date" defaultValue="2026-03-13" />
              </label>
            </div>
          </section>
          <section className="sc-form-part" aria-label="Who">
            <div className="sc-section-head">
              <h3 className="sc-section-title">Who</h3>
              <Button size="sm">Suggest again</Button>
            </div>
            <label className="sc-check">
              <input type="checkbox" defaultChecked />
              Tell the workers when it changes
            </label>
            <ul className="sc-check-list" aria-label="Who may see it">
              <li>
                <label className="sc-check">
                  <input type="radio" name="dev-form-who" defaultChecked />
                  Everyone at Acme
                </label>
              </li>
              <li>
                <label className="sc-check">
                  <input type="radio" name="dev-form-who" />
                  The members of the project
                </label>
              </li>
              <li>
                <label className="sc-check">
                  <input type="radio" name="dev-form-who" disabled />
                  Nobody yet
                </label>
              </li>
            </ul>
          </section>
          <p className="sc-form-error" role="alert">
            The due day is before the day the work begins.
          </p>
          <div className="sc-form-actions">
            <Button type="submit" variant="primary">
              Save the task
            </Button>
            <Button>Cancel</Button>
          </div>
        </form>
      </Specimen>
      <Specimen label="A label beside its field">
        <div className="dev-row">
          <label className="sc-field sc-field-inline">
            <span className="sc-field-label">Role</span>
            <select className="sc-input" defaultValue="member">
              <option value="owner">Owner</option>
              <option value="member">Member</option>
            </select>
          </label>
        </div>
      </Specimen>
      <Specimen label="A small form on one line">
        <form className="sc-form sc-member-form" aria-label="A category" onSubmit={stay}>
          <div className="sc-field-row">
            <label className="sc-field">
              <span className="sc-field-label">Name</span>
              <input className="sc-input" defaultValue="Travel" />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">Key</span>
              <input className="sc-input" defaultValue="travel" />
            </label>
            <label className="sc-field">
              <span className="sc-field-label">Colour</span>
              <select className="sc-input" defaultValue="teal">
                <option value="teal">Teal</option>
                <option value="pink">Pink</option>
              </select>
            </label>
            <div className="sc-form-actions">
              <Button type="submit" variant="primary">
                Add
              </Button>
            </div>
          </div>
        </form>
      </Specimen>
    </Part>

    <Part
      name="files"
      classes="sc-file*, sc-chosen*"
      use="Files to choose, and the ones chosen with the way to take each out."
    >
      <Specimen label="Chosen, and the way to choose more">
        <div className="sc-field">
          <span className="sc-field-label">Files</span>
          <ul className="sc-chosen-files" aria-label="Files">
            {[
              { name: "statement-february.pdf", size: 184_320 },
              { name: "differences.csv", size: 2_150 },
            ].map((file) => (
              <li key={file.name} className="sc-chosen-file">
                <span>{file.name}</span> <span className="sc-muted">{formatBytes(file.size)}</span>{" "}
                <Button variant="ghost" size="sm" aria-label={`Remove ${file.name}`}>
                  ×
                </Button>
              </li>
            ))}
          </ul>
          <div className="dev-row">
            <label className="sc-button sc-button-ghost sc-button-sm sc-file-choice">
              Choose files
              <input className="sc-file-input" type="file" multiple />
            </label>
            <label className="sc-button sc-button-secondary sc-file-choice">
              Attach a file
              <input className="sc-file-input" type="file" />
            </label>
          </div>
          <p className="sc-field-hint">Up to five files, each of 10 MB or less.</p>
        </div>
      </Specimen>
    </Part>

    <Part
      name="toggle"
      classes="sc-toggle*"
      use="One choice among a few, each a chip, the chosen one filled."
    >
      <Specimen label="Chosen, not chosen, and not to be changed">
        <fieldset className="sc-toggle-chips" aria-label="The days Acme works">
          {["Mon", "Tue", "Wed", "Thu", "Fri"].map((day) => (
            <label key={day} className="sc-toggle-chip">
              <input type="checkbox" defaultChecked={day !== "Wed"} />
              {day}
            </label>
          ))}
          <label className="sc-toggle-chip">
            <input type="checkbox" disabled />
            Sat
          </label>
          <label className="sc-toggle-chip">
            <input type="checkbox" defaultChecked disabled />
            Sun
          </label>
        </fieldset>
      </Specimen>
    </Part>

    <Part
      name="picker"
      classes="sc-picker*, sc-person-option*"
      use="One thing chosen out of a listing that is searched: a person, a project, a goal, a task. Quiet where it is a fact changed in place, add at the end of a row of chips."
    >
      <Pickers />
    </Part>

    <Part
      name="menu"
      classes="sc-menu*"
      use="What opens from a button over the page: the person's menu, a card's, and the notifications under their bell."
    >
      <Specimen label="At the header's end: press it, and it opens over the page">
        <HeaderBar>
          <div className="sc-header-inner">
            <div className="sc-header-end">
              <details className="sc-menu">
                <summary className="sc-menu-summary" aria-label="The menu of Alice Lindqvist">
                  <Avatar person={alice} size="sm" />
                  <span className="sc-person-login">Alice Lindqvist</span>
                  <Caret />
                </summary>
                <MenuPanel />
              </details>
            </div>
          </div>
        </HeaderBar>
      </Specimen>
      <Specimen label="The panel, open">
        <div className="sc-menu">
          <MenuPanel className="dev-static" />
        </div>
      </Specimen>
      <Specimen label="Opened from a glyph alone, with a dot while something is new: press the bell, and what the member is told of opens under it, three new and two seen before">
        <HeaderBar>
          <div className="sc-header-inner">
            <div className="sc-header-end">
              <NotificationsMenu
                unread={3}
                notifications={[
                  notice("mentioned", "task.commented", null, {
                    number: 11,
                    title: "Send the February statements",
                    excerpt: "@alice, are the statements of the second account in?",
                  }),
                  notice("commented", "task.commented", null, {
                    number: 14,
                    title: "Reconcile the three differences of the February close",
                    excerpt: "The third one is the bank's, I wrote to them this morning.",
                  }),
                  notice("decision", "decision.raised", TODAY_NOON, {
                    question: "Which of the two statements is the one we file?",
                  }),
                  notice("moved", "task.moved", "2026-03-11T08:00:00.000Z", {
                    number: 9,
                    title: "Fix the bank statement import that fails",
                    from: "in_progress",
                    to: "in_review",
                  }),
                  notice("agent", "agent.state_changed", "2026-03-11T08:00:00.000Z", {
                    login: "acme-mira",
                    handle: "mira",
                    state: "stopped",
                    was: "running",
                    detail: "stopped",
                  }),
                ]}
                since={TODAY_NOON}
                href={() => "#menu"}
                settingsHref="#menu"
                more
                onMore={() => undefined}
                onOpen={() => undefined}
                onNavigate={() => undefined}
              />
            </div>
          </div>
        </HeaderBar>
      </Specimen>
      <Specimen label="With nothing new, and nothing in it yet">
        <HeaderBar>
          <div className="sc-header-inner">
            <div className="sc-header-end">
              <NotificationsMenu
                unread={0}
                notifications={[]}
                href={() => undefined}
                settingsHref="#menu"
                onOpen={() => undefined}
                onNavigate={() => undefined}
              />
            </div>
          </div>
        </HeaderBar>
      </Specimen>
    </Part>

    <Part
      name="tabs"
      classes="sc-tab*, sc-tabs*, sc-subtabs*"
      use="The pages of a project, and the views of one page, the current one marked."
    >
      <Specimen label="The pages of a project, under the header: one current, one with a count, one too long, one that opens a list">
        <HeaderBar>
          <nav className="sc-tabs" aria-label="The pages of a project">
            <div className="sc-tabs-inner">
              <a className="sc-tab sc-tab-current" href="#tabs" aria-current="page">
                <span className="sc-tab-label">Board</span>
              </a>
              <a className="sc-tab" href="#tabs">
                <span className="sc-tab-label">Calendar</span>
              </a>
              <a className="sc-tab" href="#tabs">
                <span className="sc-tab-label">Decisions</span>
                <span className="sc-nav-count">3</span>
              </a>
              <a
                className="sc-tab"
                href="#tabs"
                title="The reports of the quarter, by account and by vendor"
              >
                <span className="sc-tab-label">
                  The reports of the quarter, by account and by vendor
                </span>
              </a>
              <div className="sc-tab-group">
                <button type="button" className="sc-tab sc-tab-summary" aria-expanded="false">
                  <span className="sc-tab-label">Plugins</span>
                  <Caret />
                </button>
              </div>
            </div>
          </nav>
        </HeaderBar>
      </Specimen>
      <Specimen label="The list a tab opens">
        <div className="sc-menu-panel sc-tab-group-panel dev-static">
          <div className="sc-menu-list">
            <a className="sc-menu-link sc-group-link" href="#tabs" aria-current="page">
              Leave
            </a>
            <a className="sc-menu-link sc-group-link" href="#tabs">
              Expenses
            </a>
          </div>
        </div>
      </Specimen>
      <Specimen label="The views of one page, each with how many it holds">
        <nav className="sc-subtabs" aria-label="The views of the people's page">
          <a className="sc-tab sc-tab-current" href="#tabs" aria-current="page">
            People
            <span className="sc-tab-count">6</span>
          </a>
          <a className="sc-tab" href="#tabs">
            Teams
            <span className="sc-tab-count">3</span>
          </a>
          <a className="sc-tab" href="#tabs">
            Agents
          </a>
        </nav>
      </Specimen>
    </Part>

    <Part
      name="pager"
      classes="sc-pager*, sc-show*"
      use={'A long list a page at a time: turned by pages, or grown by "show more".'}
    >
      <Pagers />
    </Part>

    <Part
      name="badge"
      classes="sc-badge*, sc-kind*"
      use="A state or a kind in a word. The tone is the meaning: neutral, accent, success, warning, point, danger. Nothing stands before its words but the dot of one that is live."
    >
      <Specimen label="The tones of a plain badge" row>
        <Badge tone="neutral">Private</Badge>
        <Badge tone="accent">Owner</Badge>
        <Badge tone="success">Connected</Badge>
        <Badge tone="warning">Expires soon</Badge>
        <Badge tone="point">Yours</Badge>
        <Badge tone="danger">Revoked</Badge>
        <RoleBadge role={alice.role} />
        <RoleBadge role={bob.role} />
      </Specimen>
      <Specimen label="The state of a task" row>
        {TASK_STATES.map((state) => (
          <StateBadge key={state} state={state} />
        ))}
      </Specimen>
      <Specimen label="The state of a goal, and of a run" row>
        {GOAL_STATES.map((state) => (
          <GoalStateBadge key={state} state={state} />
        ))}
        {RUN_STATUSES.map((status) => (
          <RunStatusBadge key={status} status={status} />
        ))}
      </Specimen>
      <Specimen label="A priority: low, high, urgent" row>
        <PriorityBadge priority="low" />
        <PriorityBadge priority="high" />
        <PriorityBadge priority="urgent" />
      </Specimen>
      <Specimen
        label="A due day: late, today, tomorrow, within the week, further off, and of a task that is over"
        row
      >
        <DueBadge dueOn="2026-03-06" state="in_progress" today={TODAY} />
        <DueBadge dueOn={TODAY} state="ready" today={TODAY} />
        <DueBadge dueOn="2026-03-13" state="ready" today={TODAY} />
        <DueBadge dueOn="2026-03-18" state="ready" today={TODAY} />
        <DueBadge dueOn="2026-03-27" state="ready" today={TODAY} />
        <DueBadge dueOn="2026-03-04" state="done" today={TODAY} />
      </Specimen>
      <Specimen label="A count" row>
        <Badge tone="warning" kind="count">
          2 decisions
        </Badge>
        <Badge tone="point" kind="count">
          12
        </Badge>
        <Badge tone="neutral" kind="count">
          0
        </Badge>
      </Specimen>
      <Specimen label="Live: at work this moment" row>
        <Badge tone="accent" kind="state" live>
          Running
        </Badge>
        <Badge tone="success" live>
          Online
        </Badge>
        <Badge tone="warning" live>
          Waiting
        </Badge>
      </Specimen>
      <Specimen label="What a member is, where it is no person" row>
        <KindMark person={mira} />
        <PersonChip person={mira} />
      </Specimen>
    </Part>

    <Part
      name="category"
      classes="sc-category-swatch, sc-category-<hue>"
      use="A colour that tells things apart: a category, a kind. The hue's class sets the fill, the line and the mark, which a badge, a bar or a dot reads. The only colours that are not tones."
    >
      <Specimen label="As a badge, in each hue" row>
        {categories.map((category) => (
          <CategoryBadge key={category.key} category={category} />
        ))}
      </Specimen>
      <Specimen label="As a swatch beside its name" row>
        {categories.map((category) => (
          <span key={category.key} className="dev-pair">
            <span
              className={cx("sc-category-swatch", `sc-category-${category.color}`)}
              aria-hidden="true"
            />
            {category.name}
          </span>
        ))}
      </Specimen>
      <Specimen label="As a project's mark" row>
        {categories.map((category) => (
          <ProjectMark
            key={category.key}
            project={{
              key: category.key,
              name: category.name,
              color: category.color,
              symbol: null,
            }}
          />
        ))}
      </Specimen>
    </Part>

    <Part
      name="chip"
      classes="sc-chip*, sc-chips*"
      use="A thing named among others in a row: a person, a team, an item, with the way to take it out. A row a person adds to and takes from is the chips."
    >
      <Specimen label="Read, taken out, and not to be changed" row>
        <Chip>Finance</Chip>
        <Chip onRemove={() => undefined} removeLabel="Remove: Finance">
          Finance
        </Chip>
        <Chip onRemove={() => undefined} removeLabel="Remove: Finance" disabled>
          Finance
        </Chip>
      </Specimen>
      <Specimen label="A person in a chip" row>
        <Chip>
          <PersonChip person={alice} />
        </Chip>
        <Chip onRemove={() => undefined} removeLabel="Remove: Mira">
          <PersonChip person={mira} />
        </Chip>
      </Specimen>
      <Specimen label="A name too long for its row">
        <div className="dev-narrow">
          <div className="sc-chips">
            <Chip onRemove={() => undefined}>
              The people who close the books of every month before the fifth working day
            </Chip>
          </div>
        </div>
      </Specimen>
      <Specimen label="A row added to and taken from">
        <TeamChips />
      </Specimen>
      <Specimen label="Items typed one by one">
        <div className="dev-narrow">
          <div className="sc-chips">
            <Chip onRemove={() => undefined}>invoices@acme.test</Chip>
            <Chip onRemove={() => undefined}>payroll@acme.test</Chip>
            <div className="sc-chip-input">
              <input className="sc-input" aria-label="An address" placeholder="Add one" />
              <Button size="sm">Add</Button>
            </div>
          </div>
        </div>
      </Specimen>
    </Part>

    <Part name="avatar" classes="sc-avatar*" use="A person's or an agent's picture, xs to xl.">
      <Specimen label="A person with no picture: the initial of the name" row>
        {SIZES.map((size) => (
          <Avatar key={size} person={alice} size={size} />
        ))}
      </Specimen>
      <Specimen label="A person's picture" row>
        {SIZES.map((size) => (
          <img key={size} className={cx("sc-avatar", `sc-avatar-${size}`)} src={PORTRAIT} alt="" />
        ))}
      </Specimen>
      <Specimen label="An agent account: drawn from its parts, a soft square" row>
        {SIZES.map((size) => (
          <Avatar key={size} person={mira} size={size} />
        ))}
        <Avatar person={juno} size="lg" />
      </Specimen>
    </Part>

    <Part
      name="person"
      classes="sc-person*, sc-people*"
      use="A person: by name in a line, as a row of a list, as a card with their facts, cards in a grid."
      ground="field"
    >
      <Specimen
        label="By name in a line: with a name, with a login alone, an agent account, and larger"
        row
      >
        <PersonChip person={alice} />
        <PersonChip person={carol} />
        <PersonChip person={mira} />
        <PersonChip person={bob} size="md" />
      </Specimen>
      <Specimen label="As a row of a list: the reader, one whose role is changed">
        <ul className="sc-people">
          <li className="sc-person-row">
            <PersonChip person={alice} size="md" />
            <span className="sc-person-you">you</span>
            <span className="sc-person-name">
              alice
              <span className="sc-muted">
                {" "}
                since <Time iso={NOW} precision="day" />
              </span>
            </span>
            <Badge tone="accent">Owner</Badge>
          </li>
          <li className="sc-person-row">
            <PersonChip person={bob} size="md" />
            <span className="sc-person-name">
              bob
              <span className="sc-muted">
                {" "}
                since <Time iso={NOW} precision="day" />
              </span>
            </span>
            <label className="sc-field sc-field-inline">
              <span className="sc-visually-hidden">Role of Bob Arroyo</span>
              <select className="sc-input" defaultValue="member">
                <option value="owner">Owner</option>
                <option value="member">Member</option>
              </select>
            </label>
          </li>
        </ul>
      </Specimen>
      <Specimen label="Those who are out, a line each: one who left, one who is to be erased">
        <ul className="sc-people sc-people-out">
          <li className="sc-person-row sc-person-row-out">
            <PersonChip person={dave} size="md" />
            <span className="sc-person-name">
              dave ·{" "}
              <span className="sc-person-note">
                Left the organization <Time iso="2026-02-20T09:00:00.000Z" />
              </span>
            </span>
            <span className="sc-person-ways">
              <Button size="sm" variant="ghost">
                Erase
              </Button>
            </span>
          </li>
          <li className="sc-person-row sc-person-row-out">
            <PersonChip person={bob} size="md" />
            <span className="sc-person-name">
              bob ·{" "}
              <span className="sc-person-note">
                Deactivated <Time iso="2026-02-20T09:00:00.000Z" />
              </span>
            </span>
            <Badge tone="warning">Will be erased on Feb 27</Badge>
            <span className="sc-person-ways">
              <Button size="sm">Cancel erasure</Button>
              <Button size="sm">Reactivate</Button>
              <Button size="sm" variant="ghost">
                Erase now
              </Button>
            </span>
          </li>
        </ul>
      </Specimen>
      <Specimen label="As cards in a grid: facts read, facts changed in place, an agent account, an account that is out">
        <PersonCards />
      </Specimen>
    </Part>

    <Part
      name="workers"
      classes="sc-workers*, sc-worker*"
      use="The people at work on one thing, as pictures side by side with a count of the rest; and apart from them who judges it, behind the pack's stamp."
    >
      <Specimen label="One, a few, and more than are shown" row>
        <Workers workers={[bob]} />
        <Workers workers={[bob, mira, carol]} />
        <Workers workers={[erin, bob, alice, mira, carol, juno]} />
      </Specimen>
      <Specimen label="Smallest, as on a day of the calendar" row>
        <Workers workers={[bob, mira]} size="xs" shown={2} />
        <Workers workers={[erin, bob, alice, mira]} size="xs" shown={2} />
      </Specimen>
      <Specimen label="With who judges the task: a reviewer named, and nobody at work yet" row>
        <span>
          <TaskPeople
            task={{ workers: [mira, juno], owner: alice, reviewer: bob, state: "ready" }}
          />
        </span>
        <span>
          <TaskPeople task={{ workers: [], owner: alice, reviewer: carol, state: "ready" }} />
        </span>
      </Specimen>
      <Specimen label="By name, one under the other">
        <ul className="sc-worker-list">
          {[bob, mira, carol].map((worker) => (
            <li key={worker.id}>
              <PersonChip person={worker} />
            </li>
          ))}
        </ul>
      </Specimen>
    </Part>

    <Part
      name="mark"
      classes="sc-mark*"
      use="A project's mark: its image, or its symbol or an icon of the pack on its colour; sm, md, lg."
    >
      <Specimen label="The sizes: the first letter of the name on a colour chosen from the key" row>
        <ProjectMark project={ledger} size="sm" />
        <ProjectMark project={ledger} size="md" />
        <ProjectMark project={ledger} size="lg" />
      </Specimen>
      <Specimen label="A symbol and a colour of its own" row>
        <ProjectMark project={payrollProject} size="sm" />
        <ProjectMark project={payrollProject} size="md" />
        <ProjectMark project={payrollProject} size="lg" />
      </Specimen>
      <Specimen label="The project's own image" row>
        <ProjectMark project={ledger} size="sm" iconSrc={SEAL} />
        <ProjectMark project={ledger} size="md" iconSrc={SEAL} />
        <ProjectMark project={ledger} size="lg" iconSrc={SEAL} />
      </Specimen>
      <Specimen label="An icon of the pack in the symbol's place" row>
        <ProjectMark project={{ ...payrollProject, glyph: "finance" }} size="sm" />
        <ProjectMark project={{ ...payrollProject, glyph: "finance" }} size="md" />
        <ProjectMark project={{ ...payrollProject, glyph: "finance" }} size="lg" />
      </Specimen>
      <Specimen label="Before a name" row>
        <span>
          <ProjectMark project={ledger} size="sm" />
          Ledger
        </span>
      </Specimen>
    </Part>

    <Part
      name="icon"
      classes="sc-icon*"
      use="A glyph of the icon pack by its name, in the colour of the text it stands in, one part of it tinted in the accent; and the way to choose one."
    >
      <Specimen
        label="The sizes: xs a caret, its lines alone; sm in a line of text, md by itself, lg in an empty state"
        row
      >
        <Icon name="calendar" size="xs" />
        <Icon name="calendar" size="sm" />
        <Icon name="calendar" size="md" />
        <Icon name="calendar" size="lg" />
      </Specimen>
      <Specimen
        label="In a line of text, in the text's colour, its lines alone (sc-icon-plain)"
        row
      >
        <span>
          <Icon name="clock" size="sm" className="sc-icon-plain" /> Due on Friday
        </span>
        <span className="sc-muted">
          <Icon name="lock" size="sm" className="sc-icon-plain" /> Only those listed
        </span>
        <Button variant="secondary" size="sm">
          <Icon name="folder" size="sm" /> Open the folder
        </Button>
        <Button variant="primary" size="sm">
          <Icon name="document" size="sm" /> New document
        </Button>
      </Specimen>
      <Specimen
        label="In a place of a tone of its own, its lines alone: a danger button, a callout and a badge of a tone"
        row
      >
        <Button variant="danger" size="sm">
          <Icon name="trash" size="sm" /> Delete the project
        </Button>
        <Badge tone="warning">
          <Icon name="clock" size="sm" /> Late
        </Badge>
        <Callout tone="warning" action={<Icon name="lock" size="md" />}>
          Only an administrator turns this on.
        </Callout>
      </Specimen>
      {ICON_GROUP_LIST.map((group) => (
        <Specimen key={group.key} label={`The pack: ${group.key}`}>
          <div className="dev-icons">
            {group.icons.map((name) => (
              <div key={name} className="dev-icon">
                <span className="dev-row">
                  <Icon name={name} size="sm" />
                  <Icon name={name} size="md" />
                  <Icon name={name} size="lg" />
                </span>
                <code className="sc-muted">{name}</code>
              </div>
            ))}
          </div>
        </Specimen>
      ))}
      <Specimen label="Choosing one: the field, and the pack under it">
        <div className="dev-narrow">
          <IconChoice />
        </div>
      </Specimen>
    </Part>

    <Part
      name="eyebrow"
      classes="sc-eyebrow*"
      use="The small capitals over a group. The one label of that kind."
    >
      <Specimen label="Over a group">
        <div>
          <h3 className="sc-eyebrow">Tasks at work</h3>
          <p>Reconcile the three differences of the February close</p>
          <p>Fix the bank statement import that fails</p>
        </div>
      </Specimen>
    </Part>

    <Part
      name="progress"
      classes="sc-progress*"
      use="How much of something is done and at work, as a bar with its count; and how much is used of something that runs out, a meter."
    >
      <Specimen label="Some done and some at work, all done, none begun, and nothing to do">
        <div className="dev-fields">
          <ProgressBar counts={closeGoal.taskCounts} />
          <ProgressBar counts={counts({ done: 8 })} />
          <ProgressBar counts={counts({ idea: 1, ready: 3 })} />
          <ProgressBar counts={counts()} />
        </div>
      </Specimen>
      <Specimen label="The bar alone, where a row beside it says the figures">
        <div className="dev-narrow">
          <ProgressBar counts={closeGoal.taskCounts} words={false} />
        </div>
      </Specimen>
      <Specimen label="A meter: room left, near the end, at it, a sliver, nothing used, and a share nobody said">
        <div className="dev-narrow dev-fields">
          <Meter label="5 hours" note="resets 2:50 PM" share={0.42} figure="42%" />
          <Meter label="Week" note="resets Fri 9:00 AM" share={0.86} figure="86%" tone="warning" />
          <Meter label="Week, the large model" share={1} figure="100%" tone="danger" />
          <Meter label="Storage" share={0.004} figure="0%" />
          <Meter label="Seats" share={0} figure="0%" />
          <Meter
            label="Requests"
            note="resets Mon 9:00 AM"
            figure="Near its limit"
            tone="warning"
          />
        </div>
      </Specimen>
    </Part>

    <Part
      name="count"
      classes="sc-column-count, sc-nav-count, sc-nav-dot"
      use="A number beside a title or a tab; and a dot where something is new and how many says nothing more."
    >
      <Specimen label="Beside a title">
        <h3 className="sc-section-title">
          Late <span className="sc-column-count">3</span>
        </h3>
        <h3 className="sc-section-title">
          With no day yet <span className="sc-column-count">128</span>
        </h3>
      </Specimen>
      <Specimen label="Beside a tab: what waits" row>
        <a className="sc-tab" href="#count">
          <span className="sc-tab-label">Decisions</span>
          <span className="sc-nav-count">3</span>
        </a>
        <a className="sc-tab" href="#count">
          <span className="sc-tab-label">My work</span>
          <span className="sc-nav-count">24</span>
        </a>
      </Specimen>
      <Specimen label="A dot where something is new and how many says nothing more" row>
        <span className="dev-row">
          Something new <span className="sc-nav-dot" role="img" aria-label="New" />
        </span>
      </Specimen>
    </Part>

    <Part
      name="text"
      classes="sc-muted, sc-lead, sc-note, sc-small, sc-fine, sc-fine-faint, sc-name, sc-subtitle, sc-time, sc-loading, sc-project-key, sc-card-number, sc-feed-agent, sc-visually-hidden"
      use="The tones of a line of text: quiet, the sentence under a title, a line that says more about what it stands by and the same a size down, a smaller line in the text's own colour, the fine print and fainter still, the name of the thing a row is about, the title of a group inside a pane, a moment, a key or a number in the mono face, the agent a person acted through, and what only a screen reader is told."
    >
      <Specimen label="Quiet">
        <p className="sc-muted">Nothing more was written about this task.</p>
      </Specimen>
      <Specimen label="The sentence under a title">
        <p className="sc-lead">
          Everyone at Acme sees this project and may work in it. The members listed below are its
          owners.
        </p>
      </Specimen>
      <Specimen label="A name, with a line that says more about it and the fine print under both">
        <p className="sc-name">Deploy key for the staging site</p>
        <p className="sc-note">Reads the repository and nothing else. Made for the release job.</p>
        <p className="sc-fine">Made by Alice Lindqvist, last used three days ago</p>
      </Specimen>
      <Specimen label="Smaller, in the text's own colour; and fine print fainter still" row>
        <span className="sc-small">Owner of the project</span>
        <span className="sc-fine-faint">platform</span>
        <span className="sc-fine-faint">4 more</span>
      </Specimen>
      <Specimen label="The title of a group inside a pane">
        <h3 className="sc-subtitle">What this plugin may do</h3>
        <p className="sc-note">Each capability is granted by an administrator.</p>
      </Specimen>
      <Specimen
        label="A moment: to the minute, the day alone, the hour of today, another day's hour; and a day"
        row
      >
        <Time iso={NOW} />
        <Time iso={NOW} precision="day" />
        <Time iso={NOW} precision="clock" against={NOW} />
        <Time iso="2026-03-02T08:15:00.000Z" precision="clock" against={NOW} />
        <Day day={TODAY} />
      </Specimen>
      <Specimen label="A key and a number, in the mono face" row>
        <code className="sc-project-key">LEDGER</code>
        <span className="sc-card-number">#12</span>
      </Specimen>
      <Specimen label="The agent a person acted through" row>
        <ThroughAnAgent />
      </Specimen>
      <Specimen label="Where a page waits">
        <div className="sc-loading dev-loading">
          <Spinner label="Loading" />
        </div>
      </Specimen>
      <Specimen label="What only a screen reader is told">
        <p>
          Three decisions
          <span className="sc-visually-hidden"> wait for an answer from Alice Lindqvist</span>{" "}
          <span className="sc-muted">(the rest of the sentence is said, not shown)</span>
        </p>
      </Specimen>
    </Part>

    <Part
      name="prose"
      classes="sc-prose*"
      use="What people and agents wrote, rendered: headings, lists, tables, code, pictures."
    >
      <Specimen label="A text with everything in it; a picture that did not come with it stays words">
        <Markdown
          source={WRITTEN_TEXT}
          fileSrc={(source) => (source === "figure.svg" ? FIGURE : undefined)}
        />
      </Specimen>
      <Specimen label="What an agent said in a session: a picture named in it is not read, and stays a link to it">
        <Markdown
          source="The form at a phone's width, **after** the change: ![a picture of the sign-up form](https://preview.acme.test/sign-up-390.png)"
          picturesAsLinks
        />
      </Specimen>
    </Part>

    <Part
      name="code"
      classes="sc-code*, sc-copyable*"
      use="A code or a command shown to be read or copied."
    >
      <Specimen label="Commands to read">
        <pre className="sc-code">
          npm install -g @skillcdn/console{"\n"}console login --url https://console.acme.test
          {"\n"}console use LEDGER
        </pre>
      </Specimen>
      <Specimen label="A text to copy, with the way to copy it in its corner">
        <div className="sc-copyable">
          <pre className="sc-code">
            Connect to the console at https://console.acme.test and work the board of the project
            LEDGER.
          </pre>
          <CopyButton
            text="Connect to the console at https://console.acme.test and work the board of the project LEDGER."
            size="sm"
          />
        </div>
      </Specimen>
      <Specimen label="A code typed in, and a code shown" row>
        <input className="sc-input sc-code-input" aria-label="The code" defaultValue="ABCD-EFGH" />
        <span>
          Your agent showed <code className="sc-code-shown">ABCD-EFGH</code>
        </span>
      </Specimen>
    </Part>

    <Part
      name="panel"
      classes="sc-panel*"
      use="A pane of the page: every section of a page is one."
      ground="field"
    >
      <Specimen label="A pane">
        <section className="sc-panel" aria-label="Members">
          <h3 className="sc-section-title">Members</h3>
          <p>Everyone at Acme sees this project and may work in it.</p>
        </section>
      </Specimen>
      <Specimen label="Small panes, one of many in a list: a run, a comment">
        <div className="dev-narrow">
          <article className="sc-panel sc-panel-small" aria-label="A run">
            <p className="sc-name">Ledger agent</p>
            <p className="sc-note">Reconciled the February statements; two differences left.</p>
          </article>
          <article className="sc-panel sc-panel-small" aria-label="A comment">
            <p className="sc-name">Maria Silva</p>
            <p className="sc-note">The second difference is the bank's fee, booked in March.</p>
          </article>
        </div>
      </Specimen>
      <Specimen label="A pane that holds a form: as wide as a form is comfortable to fill in">
        <section className="sc-panel sc-panel-form" aria-label="A new goal">
          <form className="sc-form" aria-label="A new goal" onSubmit={stay}>
            <label className="sc-field">
              <span className="sc-field-label">Title</span>
              <input className="sc-input" defaultValue="The March close" />
            </label>
            <div className="sc-form-actions">
              <Button type="submit" variant="primary">
                Set the goal
              </Button>
            </div>
          </form>
        </section>
      </Specimen>
    </Part>

    <Part
      name="sheet"
      classes="sc-sheet*"
      use="A white card laid on a pane: a row of a list, a thing to choose, a note."
    >
      <Specimen label="Sheets as rows: small, large, raised, and one that leads somewhere">
        <div className="dev-narrow">
          <div className="sc-sheet dev-padded">
            <span className="sc-name">Finance</span>
            <span className="sc-fine">Used by 4 projects</span>
          </div>
          <div className="sc-sheet sc-sheet-large dev-padded">
            <span className="sc-name">Connect with a token</span>
            <span className="sc-note">Paste it where your agent asks for the pack.</span>
          </div>
          <div className="sc-sheet sc-sheet-large sc-sheet-raised sc-sheet-hover dev-padded">
            <span className="sc-name">Month-end close checklist</span>
            <span className="sc-fine">Edited yesterday</span>
          </div>
        </div>
      </Specimen>
    </Part>

    <Part
      name="divider"
      classes="sc-divider*, sc-divided"
      use="The hairline between things: over an element, under it, or between the things of a list."
    >
      <Specimen label="A divided list, and a line over a part of a card">
        <div className="dev-narrow">
          <ul className="sc-divided sc-small dev-list">
            <li className="dev-padded">Version 3, today</li>
            <li className="dev-padded">Version 2, yesterday</li>
            <li className="dev-padded">Version 1, last week</li>
          </ul>
          <p className="sc-divider sc-fine-faint dev-padded">/gh/acme/skills/ledger</p>
        </div>
      </Specimen>
    </Part>

    <Part
      name="page"
      classes="sc-page*, sc-section*"
      use="A page's head, with its title, its lead and its actions, and a section's."
      ground="field"
    >
      <Specimen label="A page's head: the title, a word about it, the ways the page offers">
        <div className="sc-page-head">
          <div className="sc-page-heading">
            <h3 className="sc-page-title">Ledger</h3>
            <p className="sc-page-lead">
              The books of Acme: every month closed by the fifth working day of the next.
            </p>
          </div>
          <div className="sc-page-actions">
            <LinkButton href="#page">Archive</LinkButton>
            <LinkButton href="#page" variant="primary">
              Write a task
            </LinkButton>
          </div>
        </div>
      </Specimen>
      <Specimen label="A head with one way alone, and one with none">
        <div className="sc-page-head">
          <h3 className="sc-page-title">Calendar</h3>
          <LinkButton href="#page" variant="primary">
            Write a task
          </LinkButton>
        </div>
        <div className="sc-page-head">
          <h3 className="sc-page-title">Settings</h3>
        </div>
      </Specimen>
      <Specimen label="The pages of a plugin, a row under the header's tabs">
        <div className="dev-flush">
          <nav className="sc-page-tabs" aria-label="The pages of a plugin">
            <a className="sc-tab sc-tab-current" href="#page" aria-current="page">
              Requests
            </a>
            <a className="sc-tab" href="#page">
              Balances
            </a>
            <a className="sc-tab" href="#page">
              Settings
            </a>
          </nav>
        </div>
      </Specimen>
      <Specimen label="A section's title, and one with something beside it">
        <section className="sc-panel" aria-label="The project's rules">
          <h3 className="sc-section-title">The project's rules</h3>
          <p className="sc-muted">No rules were written for this project yet.</p>
        </section>
        <section className="sc-panel" aria-label="The workspace's rules">
          <div className="sc-section-head">
            <h3 className="sc-section-title">The workspace's rules</h3>
            <a className="sc-muted" href="#page">
              On the workspace's settings
            </a>
          </div>
          <p className="sc-muted">An agent asks before it deletes anything.</p>
        </section>
      </Specimen>
    </Part>

    <Part
      name="facts"
      classes="sc-facts*"
      use="Facts as names and values: in a pane's column, bare, on one line."
      ground="field"
    >
      <Specimen label="A pane of its own, each fact under its name">
        <dl className="sc-facts">
          <div>
            <dt>State</dt>
            <dd>
              <StateBadge state="in_progress" />
            </dd>
          </div>
          <div>
            <dt>Priority</dt>
            <dd>High</dd>
          </div>
          <div>
            <dt>Owner</dt>
            <dd>
              <PersonChip person={alice} />
            </dd>
          </div>
          <div>
            <dt>Due</dt>
            <dd>
              <Day day="2026-03-13" />
            </dd>
          </div>
          <div className="sc-facts-wide">
            <dt>Description</dt>
            <dd>The close of February, with the three differences the ledger still shows.</dd>
          </div>
        </dl>
      </Specimen>
      <Specimen label="Bare, inside a pane: a row per fact, the name beside the value">
        <section className="sc-panel" aria-label="The project">
          <dl className="sc-facts sc-facts-plain">
            <div>
              <dt>Name</dt>
              <dd>Ledger</dd>
            </div>
            <div>
              <dt>Key</dt>
              <dd>
                <code className="sc-project-key">LEDGER</code>
              </dd>
            </div>
            <div>
              <dt>Who is a member</dt>
              <dd>Everyone at Acme</dd>
            </div>
            <div>
              <dt>Mark</dt>
              <dd>
                <ProjectMark project={ledger} size="sm" />
              </dd>
            </div>
            <div className="sc-facts-wide">
              <dt>Description</dt>
              <dd>The books of Acme: every month closed by the fifth working day of the next.</dd>
            </div>
          </dl>
        </section>
      </Specimen>
      <Specimen label="On one line, a hairline between them">
        <dl className="sc-facts-row">
          <div>
            <dt>State</dt>
            <dd>
              <select className="sc-input" aria-label="State" defaultValue="active">
                <option value="planned">Planned</option>
                <option value="active">Active</option>
                <option value="done">Done</option>
              </select>
            </dd>
          </div>
          <div>
            <dt>Category</dt>
            <dd>
              {closeGoal.category !== null && <CategoryBadge category={closeGoal.category} />}
            </dd>
          </div>
          <div>
            <dt>Begins</dt>
            <dd>
              <Day day="2026-03-02" />
            </dd>
          </div>
          <div>
            <dt>Target</dt>
            <dd>
              <span className="sc-muted">No day yet</span>
            </dd>
          </div>
        </dl>
      </Specimen>
    </Part>

    <Part
      name="callout"
      classes="sc-callout*"
      use="A note that must be read: plain, a warning, a danger."
    >
      <Specimen label="Plain, with a title">
        <Callout title="An agent connects with a code">
          Tell your agent the address of this console. It shows a code, and you approve it here.
        </Callout>
      </Specimen>
      <Specimen label="A warning, with something to do">
        <Callout
          tone="warning"
          title="This project has no skills yet"
          action={<LinkButton href="#callout">Add them</LinkButton>}
        >
          <p>
            An agent working here reads the organization's skills until the project has its own.
          </p>
          <p>Whoever owns the project sets their address.</p>
        </Callout>
      </Specimen>
      <Specimen label="A danger, in a line">
        <Callout tone="danger">
          The task was not saved: its due day is before the day the work begins.
        </Callout>
      </Specimen>
    </Part>

    <Part
      name="empty"
      classes="sc-empty*"
      use="Where there is nothing yet: what would be here and the way to make the first."
    >
      <Specimen label="With the way to the first">
        <EmptyState
          title="No tasks yet"
          body="A task says what is to be done, in a line. Write the first, or have your agent write it."
          action={
            <LinkButton href="#empty" variant="primary">
              Write a task
            </LinkButton>
          }
        />
      </Specimen>
      <Specimen label="In a line">
        <EmptyState title="Nothing is due this month" />
      </Specimen>
    </Part>

    <Part name="spinner" classes="sc-spinner*" use="Something is on its way.">
      <Specimen label="Turning" row>
        <Spinner label="Loading" />
        <span className="sc-muted">Reading the rules</span>
      </Specimen>
    </Part>

    <Part
      name="steps"
      classes="sc-steps*, sc-step*"
      use="Steps done in order, each with its mark, the next one pointed out."
    >
      <Specimen label="One done, the next to do, and one after it">
        <ol className="sc-steps" aria-label="Setting Acme up">
          <li className="sc-step sc-step-done">
            <span className="sc-step-mark" aria-hidden="true">
              1
            </span>
            <div className="sc-step-what">
              <span className="sc-step-title">
                Name the workspace
                <Badge tone="success">Done</Badge>
              </span>
              <p className="sc-step-body">It is called Acme on every page.</p>
            </div>
          </li>
          <li className="sc-step sc-step-next" aria-current="step">
            <span className="sc-step-mark" aria-hidden="true">
              2
            </span>
            <div className="sc-step-what">
              <span className="sc-step-title">Connect your agent</span>
              <p className="sc-step-body">
                Say this to the agent you work with. It shows a code, and you approve it here.
              </p>
              <pre className="sc-code">Connect to the console at https://console.acme.test</pre>
            </div>
          </li>
          <li className="sc-step">
            <span className="sc-step-mark" aria-hidden="true">
              3
            </span>
            <div className="sc-step-what">
              <span className="sc-step-title">Write the first task</span>
              <p className="sc-step-body">A line that says what is done once it is done.</p>
            </div>
          </li>
        </ol>
      </Specimen>
      <Specimen label="What is done inside a step, for whoever has another page open beside this one">
        <ol className="sc-step-parts">
          <li className="sc-step-part">
            <span className="sc-step-part-mark" aria-hidden="true">
              1
            </span>
            <div className="sc-step-part-what">
              <span className="sc-step-part-title">
                Make the environment
                <span className="sc-note">Codex</span>
              </span>
              <div>
                <LinkButton href="#steps">Open its environments</LinkButton>
              </div>
              <p>
                Press <strong>Environments</strong>
                <span className="sc-muted"> › </span>
                <strong>Create environment</strong>
              </p>
              <div className="sc-step-form">
                <dl>
                  <div className="sc-step-field">
                    <dt>Name</dt>
                    <dd>
                      <div className="sc-step-value">
                        <code>desk-acme</code>
                        <CopyButton text="desk-acme" size="sm" />
                      </div>
                    </dd>
                  </div>
                  <div className="sc-step-field">
                    <dt>Network access</dt>
                    <dd>
                      <span>
                        Every site <strong>On</strong>
                      </span>
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          </li>
          <li className="sc-step-part">
            <span className="sc-step-part-mark" aria-hidden="true">
              2
            </span>
            <div className="sc-step-part-what">
              <span className="sc-step-part-title">
                Bring its address
                <span className="sc-note">this page</span>
              </span>
              <p className="sc-note">What is brought back is asked for here.</p>
            </div>
          </li>
        </ol>
      </Specimen>
    </Part>

    <Part
      name="settings"
      classes="sc-settings*"
      use="Settings as rows: a label, its control, a hint."
    >
      <Specimen label="What a member is told of: each kind a choice, each project, and their own agents">
        <NotificationSettingsSpecimen />
      </Specimen>
      <Specimen label="Read: a row per setting, its name beside its value">
        <dl className="sc-settings-list">
          <div className="sc-settings-item">
            <dt>Name</dt>
            <dd>Acme</dd>
          </div>
          <div className="sc-settings-item">
            <dt>Console</dt>
            <dd>
              0.8.1
              <span className="sc-settings-note">takes the command from 0.8.0 on</span>
            </dd>
          </div>
          <div className="sc-settings-item">
            <dt>Weeks begin on</dt>
            <dd>Monday</dd>
          </div>
        </dl>
      </Specimen>
      <Specimen label="Changed: the name and the hint beside a control, a group under its title, the buttons under a line">
        <form className="sc-form sc-settings-form" aria-label="Settings" onSubmit={stay}>
          <div className="sc-settings-row">
            <div>
              <label className="sc-settings-label" htmlFor="dev-settings-name">
                Name *
              </label>
              <p className="sc-settings-hint">What the workspace is called on every page.</p>
            </div>
            <div className="sc-settings-control">
              <input id="dev-settings-name" className="sc-input" defaultValue="Acme" />
            </div>
          </div>
          <div className="sc-settings-row">
            <div>
              <label className="sc-settings-label" htmlFor="dev-settings-week">
                Weeks begin on
              </label>
              <p className="sc-settings-hint">The first day of a week on every calendar.</p>
            </div>
            <div className="sc-settings-control">
              <select id="dev-settings-week" className="sc-input" defaultValue="monday">
                <option value="monday">Monday</option>
                <option value="sunday">Sunday</option>
              </select>
            </div>
          </div>
          <section className="sc-settings-group" aria-label="Reminders">
            <h3 className="sc-settings-group-title sc-subtitle">Reminders</h3>
            <p className="sc-settings-hint">What Acme is told, and on which days.</p>
            <div className="sc-settings-row">
              <div>
                <p className="sc-settings-label">Days</p>
                <p className="sc-settings-hint">A reminder is sent on these days alone.</p>
              </div>
              <div className="sc-settings-control">
                <fieldset className="sc-toggle-chips" aria-label="Days">
                  {["Mon", "Wed", "Fri"].map((day) => (
                    <label key={day} className="sc-toggle-chip">
                      <input type="checkbox" defaultChecked={day !== "Wed"} />
                      {day}
                    </label>
                  ))}
                </fieldset>
              </div>
            </div>
            <div className="sc-settings-row">
              <div>
                <p className="sc-settings-label">The report of the week</p>
                <p className="sc-settings-hint">Everything the workspace did, as a file.</p>
              </div>
              <div className="sc-settings-control">
                <LinkButton href="#settings">Take the report</LinkButton>
              </div>
            </div>
          </section>
          <div className="sc-form-actions">
            <Button type="submit" variant="primary">
              Save
            </Button>
          </div>
        </form>
      </Specimen>
    </Part>

    <Part
      name="rows"
      classes="sc-task-row*, sc-task-rows*"
      use="A list as rows, each a link with a title and what is said of it at the end."
    >
      <Specimen label="Tasks, each with its project, its state and what is said of it">
        <TaskList
          tasks={tasks.slice(0, 5)}
          taskHref={() => "#rows"}
          projectOf={() => "Ledger"}
          today={TODAY}
          label="The tasks of the week"
          showState
        />
      </Specimen>
      <Specimen label="Tasks of one project, grouped by their state elsewhere">
        <TaskList
          tasks={tasks.slice(5, 8)}
          taskHref={() => "#rows"}
          today={TODAY}
          label="Tasks with a day further off"
        />
      </Specimen>
    </Part>

    <Part
      name="detail"
      classes="sc-task-header, sc-task-heading, sc-task-parent, sc-task-title, sc-task-badges, sc-task-actions, sc-task-main, sc-task-body, sc-task-aside, sc-task-section"
      use="A page about one thing: its head with the title, the badges and the actions, a main column and an aside. A task, a goal and a document are laid out by it."
      ground="field"
    >
      <Specimen label="A task: the head, the text in a column for reading, the facts beside it">
        <Detail />
      </Specimen>
    </Part>

    <Part
      name="calendar"
      classes="sc-calendar*"
      use="A month as a grid of days, with bars across days, dots, a legend and a head. A task up for review is open, off its workers' hands; one shown for its review is the pack's stamp, inked while the verdict is its judge's."
      ground="field"
    >
      <Specimen label="A month: bars across days and weeks, tasks on their day, goals on their target, a late task, a task up for review, open, a day with more than it shows, today, and two tasks with no day of their plan on the days they were worked; press a day's number for its list">
        <Calendar
          tasks={tasks}
          month={MONTH}
          today={TODAY}
          categories={categories}
          goals={goals}
          taskHref={() => "#calendar"}
          goalHref={() => "#calendar"}
          monthHref={() => "#calendar"}
        />
      </Specimen>
      <Specimen label="Narrowed to one member: what she works on, a task up for review open, and two she judges, the stamp inked on the one whose verdict is hers now">
        <Calendar
          tasks={erinsTasks}
          month={MONTH}
          today={TODAY}
          categories={categories}
          taskHref={() => "#calendar"}
          monthHref={() => "#calendar"}
          reviewOf={judgedByErin}
        />
      </Specimen>
    </Part>

    <Part
      name="crumbs"
      classes="sc-crumb*, sc-doc-crumbs*"
      use="The way down to where the page is, each step a link."
    >
      <Specimen label="In the header, after the brand: the workspace, then the project">
        <HeaderBar>
          <div className="sc-header-inner">
            <a className="sc-brand" href="#crumbs" aria-label="Acme">
              <img className="sc-brand-symbol" src={symbol} alt="" />
              <img className="sc-brand-wordmark" src={wordmark} alt="" />
            </a>
            <span className="sc-crumb">
              <span className="sc-crumb-separator" aria-hidden="true">
                /
              </span>
              <a className="sc-crumb-link" href="#crumbs">
                Acme
              </a>
            </span>
            <span className="sc-crumb">
              <span className="sc-crumb-separator" aria-hidden="true">
                /
              </span>
              <a className="sc-crumb-link" href="#crumbs">
                <ProjectMark project={ledger} size="sm" />
                Ledger
              </a>
            </span>
          </div>
        </HeaderBar>
      </Specimen>
      <Specimen label="The folders above a document; and with the last a link too">
        <DocumentCrumbs path="finance/close/february" folderHref={() => "#crumbs"} />
        <DocumentCrumbs path="finance/close/february" folderHref={() => "#crumbs"} last />
      </Specimen>
    </Part>

    <Part name="links" classes="sc-link*" use="Links as a list, or one with what it leads to.">
      <Specimen label="As a list, each with what is said of it">
        <ul className="sc-link-list">
          <li>
            <a href="#links">The close in the ledger</a>
          </li>
          <li>
            <a href="#links">statement-february.pdf</a>{" "}
            <span className="sc-muted">{formatBytes(184_320)}, by </span>
            <PersonChip person={bob} />
          </li>
        </ul>
      </Specimen>
      <Specimen label="One being written: where it leads, what it is called, the way to take it out">
        <div className="sc-link-row">
          <input
            className="sc-input"
            type="url"
            aria-label="Where the link leads"
            placeholder="https://"
          />
          <input className="sc-input" aria-label="What it is called" placeholder="What it is" />
          <Button variant="ghost" size="sm">
            Remove
          </Button>
        </div>
      </Specimen>
    </Part>

    <Part
      name="filters"
      classes="sc-filters*"
      use="What narrows a page: a row of choices with the count of what is left."
      ground="field"
    >
      <Specimen label="The board's: words, a category, a goal, a person, what is left, and the way back to everything">
        <Filters />
      </Specimen>
    </Part>

    <Part
      name="frame"
      classes="sc-plugin-frame*"
      use="Where a plugin's page or widget is shown: the box, and the frame in it."
    >
      <Specimen label="The box, as tall as the plugin's page says; a stand-in where the frame is">
        <div className="sc-plugin-frame-box dev-frame">
          <div className="sc-plugin-frame">
            <EmptyState
              title="A plugin's page"
              body="The plugin's own document is drawn here, in a frame of the box's size."
            />
          </div>
        </div>
      </Specimen>
      <Specimen label="Until the page has drawn">
        <div className="sc-plugin-frame-box sc-plugin-frame-loading dev-frame">
          <div className="sc-plugin-frame" />
          <div className="sc-plugin-frame-wait">
            <Spinner label="Loading" />
          </div>
        </div>
      </Specimen>
      <Specimen label="With nothing to show">
        <p className="sc-plugin-frame-unavailable">This can't be shown right now.</p>
      </Specimen>
    </Part>

    <Part
      name="series"
      classes="sc-series-1 to sc-series-6, sc-series-rest"
      use="The colour a series is drawn in: one of six, told apart pair by pair, and the neutral for what is past them. Marks wear them, never words."
    >
      <Specimen label="The six in their order, and what is past them">
        <Legend
          items={[
            { name: "sc-series-1" },
            { name: "sc-series-2" },
            { name: "sc-series-3" },
            { name: "sc-series-4" },
            { name: "sc-series-5" },
            { name: "sc-series-6" },
            { name: "sc-series-rest", series: 6 },
          ]}
        />
      </Specimen>
      <Specimen label="Side by side, as the parts of a whole are: each beside the next">
        <ShareBar
          label="The six colours and the neutral, in equal parts"
          language="en"
          parts={[
            { name: "One", value: 1 },
            { name: "Two", value: 1 },
            { name: "Three", value: 1 },
            { name: "Four", value: 1 },
            { name: "Five", value: 1 },
            { name: "Six", value: 1 },
            { name: "The rest", value: 1 },
          ]}
        />
      </Specimen>
      <Specimen label="Crossing, as lines do: any one beside any other">
        <Chart
          title="Six series as lines that cross"
          kind="line"
          language="en"
          points={WEEKS}
          series={[
            { name: "One", values: [10, 22, 34, 46, 58, 70, 82, 94] },
            { name: "Two", values: [94, 82, 70, 58, 46, 34, 22, 10] },
            { name: "Three", values: [50, 62, 40, 70, 30, 78, 24, 86] },
            { name: "Four", values: [30, 30, 54, 54, 76, 76, 54, 54] },
            { name: "Five", values: [70, 44, 86, 26, 66, 46, 90, 36] },
            { name: "Six", values: [20, 36, 22, 40, 24, 44, 40, 20] },
          ]}
        />
      </Specimen>
    </Part>

    <Part
      name="legend"
      classes="sc-legend*"
      use="The key of a chart: each series' colour beside its name. There for two series or more; one series is named by the chart's title."
    >
      <Specimen label="For what is filled: columns, bars, the parts of a whole">
        <Legend items={[{ name: "Sent" }, { name: "Paid" }, { name: "Disputed" }]} />
      </Specimen>
      <Specimen label="For lines">
        <Legend mark="line" items={[{ name: "Sent" }, { name: "Paid" }, { name: "Disputed" }]} />
      </Specimen>
      <Specimen label="With each one's figure, and a name too long for a line">
        <div className="dev-narrow">
          <Legend
            items={[
              { name: "Reconciling", words: "46 h · 43%" },
              { name: "Payroll", words: "28 h · 26%" },
              {
                name: "Everything that was asked of the team and belongs to none of the others",
                words: "33 h · 31%",
              },
            ]}
          />
        </div>
      </Specimen>
    </Part>

    <Part
      name="stat"
      classes="sc-stat*, sc-stats"
      use="A figure: a number under its name and, where there is one, how it changed and the run it came by."
    >
      <Specimen label="A row of figures: one alone; one that rose, which is good; one that rose, which is bad; one that did not move; one with its run">
        <Stats label="The close in figures">
          <Stat label="Invoices sent" value="473" />
          <Stat
            label="Paid on time"
            value="86%"
            change={{ words: "+4 points", against: "than last month", tone: "good" }}
          />
          <Stat
            label="Disputed"
            value="27"
            change={{ words: "+9", against: "than last month", tone: "bad" }}
          />
          <Stat
            label="Days to close"
            value="6"
            change={{ words: "0", against: "than last month" }}
          />
          <Stat
            label="Sent this week"
            value="83"
            change={{ words: "+17", against: "than last week", tone: "good" }}
            trend={INVOICES.sent}
          />
        </Stats>
      </Specimen>
      <Specimen label="A long name and a long figure, and one figure by itself">
        <Stats>
          <Stat
            label="Outstanding across every entity of the group, converted at the day's rate"
            value="1,284,930,455.20"
            change={{ words: "-2.4%", against: "than the quarter before the last one closed" }}
          />
          <Stat label="Open" value="12" />
        </Stats>
      </Specimen>
    </Part>

    <Part
      name="spark"
      classes="sc-spark*"
      use="A sparkline: the run of a figure with no axis, its last amount the dot."
    >
      <Specimen label="A run; a run that fell; one amount; amounts that are all one; nothing yet">
        <div className="dev-fields">
          <Sparkline values={INVOICES.sent} label="Invoices sent by week: 42, then up to 83" />
          <Sparkline values={[...INVOICES.sent].reverse()} series={2} />
          <Sparkline values={[12]} />
          <Sparkline values={[7, 7, 7, 7]} />
          <Sparkline values={[]} />
        </div>
      </Specimen>
    </Part>

    <Part
      name="bars"
      classes="sc-bars*"
      use="A list of bars: a ranking or a comparison, each row a name, its figure and its bar."
    >
      <Specimen label="A ranking">
        <BarList label="Paid to each supplier this quarter" ranked language="en" rows={SUPPLIERS} />
      </Specimen>
      <Specimen label="A name too long for a line, an amount beside one far larger, one of nothing, and one with none">
        <BarList
          label="Amounts of very different size"
          language="en"
          rows={[
            {
              label:
                "Consolidated Paper and Packaging of the Lower Valley, Incorporated, formerly Valley Paper",
              value: 1_204_500,
            },
            { label: "Quay Street Print", value: 3 },
            { label: "Halden Office Supply", value: 0 },
            { label: "A supplier with no figure yet", value: undefined },
          ]}
        />
      </Specimen>
      <Specimen label="Names that lead somewhere, what is said after one, figures in the page's own words, each against a whole">
        <BarList
          label="How far each close is"
          language="en"
          whole={100}
          rows={[
            {
              label: "Close February",
              href: "#bars",
              note: <Badge tone="accent">In progress</Badge>,
              value: 72,
              words: "72%",
            },
            { label: "Payroll for March", href: "#bars", value: 35, words: "35%" },
            {
              label: "The audit's questions",
              href: "#bars",
              note: <Badge tone="success">Done</Badge>,
              value: 100,
              words: "100%",
              series: 5,
            },
          ]}
        />
      </Specimen>
      <Specimen label="In a narrow box, as on a phone">
        <div className="dev-narrow">
          <BarList label="Paid to each supplier, narrow" language="en" rows={SUPPLIERS} />
        </div>
      </Specimen>
    </Part>

    <Part
      name="share"
      classes="sc-share*"
      use="A share: one whole in its parts, as one bar, with each part's name, amount and share under it."
    >
      <Specimen label="A whole in three parts">
        <ShareBar
          label="How the invoices of the quarter stand"
          language="en"
          parts={[
            { name: "Paid", value: 409 },
            { name: "Waiting", value: 37 },
            { name: "Disputed", value: 27 },
          ]}
        />
      </Specimen>
      <Specimen label="Six parts and the rest folded into one, with figures in the page's own words">
        <ShareBar
          label="Where the hours of the close went"
          language="en"
          parts={HOURS.map((part) => ({ ...part, words: `${part.value} h` }))}
        />
      </Specimen>
      <Specimen label="One part that is the whole; a part far smaller than the other; nothing yet">
        <ShareBar label="All of one kind" language="en" parts={[{ name: "Paid", value: 12 }]} />
        <ShareBar
          label="A part far smaller than the other"
          language="en"
          parts={[
            { name: "Paid", value: 99_940 },
            { name: "Disputed", value: 60 },
          ]}
        />
        <ShareBar
          label="Nothing yet"
          language="en"
          parts={[
            { name: "Paid", value: 0 },
            { name: "Waiting", value: 0 },
          ]}
        />
      </Specimen>
      <Specimen label="In a narrow box, as on a phone">
        <div className="dev-narrow">
          <ShareBar
            label="Where the hours went, narrow"
            language="en"
            parts={HOURS.map((part) => ({ ...part, words: `${part.value} h` }))}
          />
        </div>
      </Specimen>
    </Part>

    <Part
      name="chart"
      classes="sc-chart*"
      use="A chart over time: columns, or lines, of one to a few series against one scale, with the axis and the marks a reader needs. A point under the pointer is washed and shows its tooltip, its name and its figures, at once."
    >
      <Specimen label="Columns of one series: no legend, the heading names it">
        <Chart
          title="Invoices sent by week"
          language="en"
          points={WEEKS}
          series={[{ name: "Sent", values: INVOICES.sent }]}
        />
      </Specimen>
      <Specimen label="Columns of two series, side by side">
        <Chart
          title="Invoices sent and paid by week"
          language="en"
          points={WEEKS}
          series={[
            { name: "Sent", values: INVOICES.sent },
            { name: "Paid", values: INVOICES.paid },
          ]}
        />
      </Specimen>
      <Specimen label="Columns of two series, stacked: the parts of one count">
        <Chart
          title="Invoices paid and disputed by week, stacked"
          language="en"
          points={WEEKS}
          stacked
          series={[
            { name: "Paid", values: INVOICES.paid },
            { name: "Disputed", values: INVOICES.disputed },
          ]}
        />
      </Specimen>
      <Specimen label="Lines of three series">
        <Chart
          title="Invoices sent, paid and disputed by week"
          kind="line"
          language="en"
          points={WEEKS}
          series={[
            { name: "Sent", values: INVOICES.sent },
            { name: "Paid", values: INVOICES.paid },
            { name: "Disputed", values: INVOICES.disputed },
          ]}
        />
      </Specimen>
      <Specimen label="Thirty points: the columns thin, and the names are as many as fit">
        <Chart
          title="Entries posted by day"
          language="en"
          points={DAYS}
          series={[{ name: "Entries", values: ENTRIES }]}
        />
        <Chart
          title="Entries posted by day, as a line"
          kind="line"
          language="en"
          points={DAYS}
          series={[{ name: "Entries", values: ENTRIES }]}
        />
      </Specimen>
      <Specimen label="One point: a column, and a line that is a dot">
        <div className="dev-fields">
          <Chart
            title="One week, as a column"
            language="en"
            points={["Mar 9"]}
            series={[{ name: "Sent", values: [83] }]}
          />
          <Chart
            title="One week, as a line"
            kind="line"
            language="en"
            points={["Mar 9"]}
            series={[{ name: "Sent", values: [83] }]}
          />
        </div>
      </Specimen>
      <Specimen label="Amounts of very different size; amounts below zero">
        <div className="dev-fields">
          <Chart
            title="Amounts of very different size"
            language="en"
            points={WEEKS.slice(4)}
            series={[{ name: "Posted", values: [3, 1_204_500, 18, 640_000] }]}
          />
          <Chart
            title="What came in less what went out, by week"
            language="en"
            points={WEEKS.slice(2)}
            series={[{ name: "Net", values: [1200, -800, 450, -1600, 2100, -150] }]}
          />
        </div>
      </Specimen>
      <Specimen label="Lines with points that have no amount: a gap is a gap, and an amount alone is a dot">
        <Chart
          title="Hours logged by week, where they were logged"
          kind="line"
          language="en"
          points={WEEKS}
          series={[
            { name: "Close", values: [12, 18, undefined, undefined, 22, 26, 31, 29] },
            { name: "Audit", values: [undefined, 6, undefined, 9, undefined, undefined, 14, 11] },
          ]}
        />
      </Specimen>
      <Specimen label="Short, where it stands among other things; and long names for the points">
        <div className="dev-fields">
          <Chart
            title="Invoices sent by week, short"
            size="short"
            language="en"
            points={WEEKS}
            series={[{ name: "Sent", values: INVOICES.sent }]}
          />
          <Chart
            title="Invoices sent by fortnight"
            size="short"
            language="en"
            points={["Jan 19 to Feb 1", "Feb 2 to Feb 15", "Feb 16 to Mar 1", "Mar 2 to Mar 15"]}
            series={[{ name: "Sent", values: [93, 102, 129, 149] }]}
          />
        </div>
      </Specimen>
      <Specimen label="Nothing yet: the words the page gives stand in its place">
        <Chart
          title="Invoices sent by week"
          language="en"
          points={WEEKS}
          series={[{ name: "Sent", values: [] }]}
          empty="No figures are recorded yet."
        />
      </Specimen>
      <Specimen label="In a narrow box, as on a phone">
        <div className="dev-narrow">
          <Chart
            title="Invoices sent and paid by week, narrow"
            language="en"
            points={WEEKS}
            series={[
              { name: "Sent", values: INVOICES.sent },
              { name: "Paid", values: INVOICES.paid },
            ]}
          />
        </div>
      </Specimen>
    </Part>

    <Part
      name="figures"
      classes="sc-figures*"
      use="A table of figures: rows by columns, the names at the start and the numbers lined up at the end. What a chart shows, to be read exactly."
    >
      <Specimen label="With its caption shown, and what the rows come to">
        <FigureTable
          caption="Invoices by week"
          captionShown
          language="en"
          columns={["Week", "Sent", "Paid", "Disputed"]}
          rows={WEEKS.map((week, index) => ({
            label: week,
            values: [INVOICES.sent[index], INVOICES.paid[index], INVOICES.disputed[index]],
          }))}
          foot={{ label: "In all", values: [473, 409, 27] }}
        />
      </Specimen>
      <Specimen label="A long name, a figure in the page's own words, numbers of very different size, and one that is missing">
        <FigureTable
          caption="Paid to each supplier"
          language="en"
          columns={["Supplier", "Invoices", "Paid", "Share"]}
          rows={[
            {
              label:
                "Consolidated Paper and Packaging of the Lower Valley, Incorporated, formerly Valley Paper",
              values: [1204, 1_204_500.5, "92%"],
            },
            { label: "Quay Street Print", values: [3, 12.75, "under 1%"] },
            { label: "A supplier with no figure yet", values: [0, undefined, undefined] },
          ]}
        />
      </Specimen>
      <Specimen label="Its heads not shown, where a table above shows them: said, and their cells keep the columns' widths">
        <FigureTable
          caption="Invoices by week, the second half"
          columnsShown={false}
          language="en"
          columns={["Week", "Sent", "Paid", "Disputed"]}
          rows={WEEKS.slice(4).map((week, index) => ({
            label: week,
            values: [
              INVOICES.sent[index + 4],
              INVOICES.paid[index + 4],
              INVOICES.disputed[index + 4],
            ],
          }))}
        />
      </Specimen>
      <Specimen label="More columns than a narrow box has room for: it scrolls in its box">
        <div className="dev-narrow">
          <FigureTable
            caption="Invoices sent by week, by entity"
            language="en"
            columns={["Entity", ...WEEKS]}
            rows={[
              { label: "Acme Holdings", values: INVOICES.sent },
              { label: "Acme Logistics", values: INVOICES.paid },
            ]}
          />
        </div>
      </Specimen>
    </Part>
  </>
);

/** The names of the sections, read from the sections themselves: the list never names a part the page lacks. */
const names: readonly string[] = Children.toArray(sections.props.children).flatMap((child) =>
  isValidElement<PartProps>(child) && child.type === Part ? [child.props.name] : [],
);

function PartsPage() {
  const korean = new URLSearchParams(window.location.search).get("lang") === KOREAN.tag;
  const pack = korean ? KOREAN : ENGLISH;
  const other = korean ? ENGLISH : KOREAN;
  // The stylesheet reads the page's language from the document (a label's lift, the tracking).
  document.documentElement.lang = pack.tag;
  const here = window.location.pathname;
  return (
    <LanguageContext.Provider value={pack}>
      <div className="sc-shell">
        <main className="sc-main">
          <div className="sc-page-head">
            <div className="sc-page-heading">
              <h1 className="sc-page-title">Parts</h1>
              <p className="sc-page-lead">
                The tokens and every part of the console's pages, each by itself.
              </p>
            </div>
            <div className="sc-page-actions">
              <a
                className="sc-button sc-button-secondary"
                href={korean ? here : `${here}?lang=${KOREAN.tag}`}
                lang={other.tag}
              >
                {other.label}
              </a>
            </div>
          </div>
          <div className="dev-page">
            <nav className="sc-panel dev-index" aria-label="The parts">
              <div className="sc-menu">
                <div className="sc-menu-list dev-index-list">
                  {["tokens", ...names].map((name) => (
                    <a key={name} className="sc-menu-link" href={`#${name}`}>
                      {name}
                    </a>
                  ))}
                </div>
              </div>
            </nav>
            <div className="dev-sections">
              <Tokens />
              {sections}
            </div>
          </div>
        </main>
      </div>
    </LanguageContext.Provider>
  );
}

const container = document.getElementById("root");
if (container === null) {
  throw new Error("the page has no #root element");
}
createRoot(container).render(
  <StrictMode>
    <PartsPage />
  </StrictMode>,
);
