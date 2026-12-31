// How much of anything the console takes in. Every text a person or an agent writes is bounded
// at the edge (AGENTS.md, rule 2); these are the bounds, shared by the server that enforces them
// and the pages that say so before a request is made.

/** A task's title, a decision's question: one line. */
export const MAX_TITLE_LENGTH = 200;
export const MAX_QUESTION_LENGTH = 500;
/** A body in Markdown: a task's, or the context of a decision. */
export const MAX_BODY_LENGTH = 20_000;
/**
 * How much of a change to a task's body its event keeps (ADR-0257): the most characters of the
 * diff, and of one line of it.
 */
export const MAX_BODY_DIFF_LENGTH = 2000;
export const MAX_BODY_DIFF_LINE_LENGTH = 200;
/** The links of a task: a repository, a pull request, a document. */
export const MAX_LINKS = 20;
/** How many people may be at work on one task at a time (ADR-0037): a crew, not a mailing list. */
export const MAX_WORKERS = 20;
/** How many people one decision may be addressed to (ADR-0057): the approvers of a team, any of whom may answer. */
export const MAX_DECIDERS = 10;
/** How many tiles a person keeps at a width of their front page, and how many they took off it (ADR-0061). */
export const MAX_HOME_TILES = 200;
/** How far down the front page a tile may stand, in rows. */
export const MAX_HOME_ROW = 1000;
export const MAX_LINK_LABEL_LENGTH = 120;
export const MAX_URL_LENGTH = 2048;
/**
 * A line the workspace says to whoever is not in (ADR-0346): what the sign-in page tells someone
 * who cannot sign in, and whom to ask about what the console keeps. Read by anyone, so short.
 */
export const MAX_WORKSPACE_LINE_LENGTH = 200;
/** What the workspace is called, on its pages and at its sign-in. */
export const MAX_WORKSPACE_NAME_LENGTH = 100;
/**
 * How far back an agent account's transcript is read through the console (ADR-0230), in days:
 * by whoever supervises the account and administers nothing, the account itself among them,
 * and by an administrator. The policy's windows, which the page of what the console keeps says.
 */
export const TRANSCRIPT_READ_DAYS = 7;
export const TRANSCRIPT_CONSOLE_DAYS = 30;
/** The options of a decision, and how a person words each. */
export const MIN_OPTIONS = 2;
export const MAX_OPTIONS = 10;
export const MAX_OPTION_LABEL_LENGTH = 120;
/** What a person adds to an answer. */
export const MAX_NOTE_LENGTH = 2000;
/** How many tasks or decisions one listing answers with. A board is read whole, for now. */
export const LIST_LIMIT = 500;
/** How many rows of each of its lists a project's glance answers with (ADR-0107): more than a tile of any size holds. */
export const GLANCE_ROWS = 20;
/** How many events one page of the feed carries. */
export const EVENTS_PAGE_LIMIT = 100;
/** The longest a reader of the names of what changed says it heard nothing (ADR-0316): one away for longer says this. */
export const SECONDS_AWAY_AT_MOST = 366 * 86_400;
/**
 * The most a listing counts where counting every one would ask too much of each (ADR-0275): a
 * `total` of this many reads as this many or more. The notifications alone are counted so.
 */
export const COUNT_LIMIT = 500;
/** What an agent calls itself when it takes a task: its kind, where it runs. One line. */
export const MAX_AGENT_LENGTH = 80;
/** What an agent says when it ends a run. Markdown. */
export const MAX_SUMMARY_LENGTH = 2000;
/** How many reports, and how many artifacts, one run may carry. */
export const MAX_REPORTS_PER_RUN = 500;
export const MAX_ARTIFACTS_PER_RUN = 50;
/** How many comments one task carries, and how many files one comment carries, together within `MAX_FILE_BYTES`. */
export const MAX_COMMENTS_PER_TASK = 500;
export const MAX_FILES_PER_COMMENT = 10;
/** How many calls one comment keeps (ADR-0338): each `@` with a member's name after it, a spelling once. */
export const MAX_COMMENT_MENTIONS = 50;
/** How many files one decision carries, put on it when it is raised (ADR-0055), together within `MAX_FILE_BYTES`. */
export const MAX_FILES_PER_DECISION = 10;
/** A file a run hands in: how many bytes, and its name, one line without a path. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILE_NAME_LENGTH = 200;
/**
 * The sizes a preview of a picture comes in (ADR-0287): its longer side at most this many pixels.
 * A preview is asked by one of them and no other, so that each picture has few previews to make
 * and keep.
 */
export const PREVIEW_EDGES = [512, 1024, 1600, 2048] as const;
export type PreviewEdge = (typeof PREVIEW_EDGES)[number];
/** Whether a number is one of the sizes a preview comes in. */
export function isPreviewEdge(edge: unknown): edge is PreviewEdge {
  return PREVIEW_EDGES.some((known) => known === edge);
}
/** The most bytes a preview of a size is: a byte a pixel of the square on its side, 4 MiB at 2048. */
export function previewBytesAtMost(edge: PreviewEdge): number {
  return edge * edge;
}
/** What a person calls a token: the agent it is for, where it runs. One line. */
export const MAX_TOKEN_NAME_LENGTH = 80;
/** A login at a git host, or an address at a Workspace, as an administrator lists one. */
export const MAX_LOGIN_LENGTH = 254;
/** A member's title (ADR-0084): one line that says what they do. */
export const MAX_PERSON_TITLE_LENGTH = 80;
/** An agent account's handle (ADR-0084): what the pages and the command call it by, as long as a login at a git host may be. */
export const MIN_HANDLE_LENGTH = 2;
export const MAX_HANDLE_LENGTH = 39;
/** An agent account's name, in any language: one line. */
export const MAX_PERSON_NAME_LENGTH = 80;
/** A secret of an agent account's store (ADR-0087): its name, its value in bytes of UTF-8, and how many one account keeps. */
export const MAX_AGENT_SECRET_NAME_LENGTH = 64;
export const MAX_AGENT_SECRET_BYTES = 8 * 1024;
export const MAX_AGENT_SECRETS = 200;
/** The host a secret belongs to (ADR-0208): a name with a port, as a browser says a page's host. */
export const MAX_SECRET_HOST_LENGTH = 260;
/**
 * A secret a member offers an agent account (ADR-0169): what it is for, in a line; how many
 * offers wait for one account at once, and how many of them one member's; how long one waits
 * before it is gone; and how many the account's record of them keeps once they no longer wait.
 */
export const MAX_SECRET_OFFER_NOTE_LENGTH = 200;
/** How many texts an account asks about at once before it says them at a messenger (ADR-0398): the words, and a thread's name. */
export const MAX_AGENT_WORDS = 10;
export const MAX_SECRET_OFFERS_WAITING = 20;
export const MAX_SECRET_OFFERS_BY_ONE = 5;
export const SECRET_OFFER_DAYS = 7;
export const MAX_SECRET_OFFERS_KEPT = 200;
/** How many sign-ins one account may have approved at once (ADR-0331). */
export const MAX_SECRET_APPROVALS = 50;
/** What a signal says to an agent (ADR-0085): a few paragraphs. */
export const MAX_SIGNAL_LENGTH = 8000;
/** What a wake a runner raises itself is about, in a line: a thread at a messenger, say. */
export const MAX_SIGNAL_KEY_LENGTH = 200;
/**
 * What a product's own session reports of one turn through the console (ADR-0383): so many
 * bytes as JSON, so many events, and so many characters of each event's text. A report is a
 * turn's end and what it read, with as much of what the agent did as fits; the rest of a long
 * turn is at the product's own page.
 */
export const MAX_REPORT_BYTES = 48 * 1024;
export const MAX_REPORT_EVENTS = 200;
export const MAX_REPORT_TEXT_LENGTH = 2000;
/** How many ranges of signals a report says that its turn read, of each kind: one that read more says of none. */
export const MAX_REPORT_RANGES = 200;
/** A line a runner says of its machine, its product, a model or a level of effort; and how many of those a product offers. */
export const MAX_RUNNER_LINE_LENGTH = 120;
export const MAX_RUNNER_OFFERS = 50;
/** The most a program's name is, as a runner says it of a process that lasts (ADR-0293), and how many such processes it names. */
export const MAX_RUNNER_PROGRAM_LENGTH = 40;
export const MAX_RUNNER_LASTING = 20;
/** How many wake sources a runner says it keeps beside the console's own. */
export const MAX_RUNNER_SOURCES = 10;
/** How many places of one source it says apart, those that take the account no more first. */
export const MAX_RUNNER_PLACES = 20;
/** The most a runner counts of the conversations a wake source gathers from (ADR-0216): a count past it is said as this many. */
export const MAX_RUNNER_GATHER_COUNT = 9999;
/**
 * The jobs a runner runs by itself (ADR-0295): how many a desk names, the minutes between two
 * runs of one at the least and at the most, how much of a job's command its runner says in a
 * line, and the most it counts of the runs it skipped.
 */
export const MAX_RUNNER_JOBS = 10;
export const MIN_RUNNER_JOB_EVERY = 1;
export const MAX_RUNNER_JOB_EVERY = 24 * 60;
export const MAX_RUNNER_JOB_COMMAND_LENGTH = 200;
export const MAX_RUNNER_JOB_SKIPPED = 9999;
/** How many windows of its product's allowance a runner says, and how long a window's name is (ADR-0156). */
export const MAX_RUNNER_USAGE_WINDOWS = 8;
export const MAX_USAGE_WINDOW_NAME_LENGTH = 40;
/** How long the name of a kind of notification may be, as a request names one (ADR-0157). */
export const MAX_NOTIFICATION_KIND_LENGTH = 40;
/** How many wakes an agent account keeps for itself for later at a time, and how far ahead one may be (ADR-0145). */
export const MAX_OWN_WAKES = 20;
export const MAX_OWN_WAKE_DAYS = 31;
/** What a wake to come is called where the account names none. */
export const OWN_WAKE_KEY = "wake";
/** The most hours that lie between two times of a wake that comes again (ADR-0397); the least is one. */
export const MAX_WAKE_EVERY_HOURS = MAX_OWN_WAKE_DAYS * 24;
/**
 * Where an agent account listens by its own word (ADR-0190, ADR-0216, ADR-0323): how many
 * conversations it leaves out of what is gathered for it, where one more is refused; and how
 * many threads, and how many conversations it follows, its word of is kept, the oldest let go
 * of where one more is said.
 */
export const MAX_AGENT_LISTENED = 50;
export const MAX_AGENT_FOLLOWED = 100;
export const MAX_AGENT_CONVERSATIONS_FOLLOWED = 100;
/**
 * Of how many writers at its messengers an agent account's word is kept, of how it takes what
 * they say to it (ADR-0355): one more is refused, since a word let go of by itself would have
 * someone the account left wake it again. And how many writers a runner names as those who
 * wrote most in a day.
 */
export const MAX_AGENT_WRITERS = 200;
/**
 * How many messages written before the one that woke an agent account its wake carries at the
 * most (ADR-0163), whoever wrote them: what the page of what the console keeps says too.
 */
export const MAX_SAID_BEFORE = 10;
/**
 * How many who wrote to an agent account from outside its runner keeps by name, the latest
 * (ADR-0354): what the page of what the console keeps says too, of an account that runs there.
 */
export const MAX_OUTSIDERS_KEPT = 150;
/**
 * How long a mark stands for a writer whose words were removed, so that no count a runner says
 * brings them back (ADR-0354), in days: past the turn of the day they wrote on, everywhere.
 */
export const REMOVED_WRITER_DAYS = 2;
/** How long after its end an invitation to make a workspace is kept, and the account that used it and never signed in there (ADR-0368), in days. */
export const INVITATION_KEPT_DAYS = 30;
/** How long after it was asked for the erasure of a member begins, in days (ADR-0406): until then it is called off. */
export const ERASURE_WAIT_DAYS = 7;
/** How long a workspace is kept closed before it may be deleted for good, in days (ADR-0370). */
export const WORKSPACE_CLOSED_DAYS = 30;
/** How long after its end a token is kept with what it was called, so that its end is said that long, over a weekend too (ADR-0404), in days. */
export const ENDED_TOKEN_DAYS = 3;
export const MAX_RUNNER_OUTSIDE_NAMED = 3;
/** How many signals one page of an account's record carries when none is asked for, and the most it may. */
/** How many files a supervisor sends with one tell, pictures among them, together within `MAX_FILE_BYTES`. */
export const MAX_SIGNAL_ATTACHMENTS = 8;
export const SIGNALS_PAGE_LIMIT = 50;
export const MAX_SIGNALS_PAGE_LIMIT = 200;
/** A batch of a transcript's events (ADR-0086): how many events, and how many bytes, one request carries. */
export const MAX_TRANSCRIPT_BATCH = 100;
export const MAX_TRANSCRIPT_BATCH_BYTES = 2 * 1024 * 1024;
/** What a person reads of one event, in bytes of UTF-8, and how much of it the row keeps: the whole of a longer text is in the blob store. */
export const MAX_TRANSCRIPT_TEXT_BYTES = 256 * 1024;
export const TRANSCRIPT_INLINE_BYTES = 16 * 1024;
/** The facts about a block: how many, how long the name of one, and how long one that is a text. */
export const MAX_TRANSCRIPT_FACTS = 32;
export const MAX_TRANSCRIPT_FACT_NAME_LENGTH = 64;
export const MAX_TRANSCRIPT_FACT_LENGTH = 1000;
/** How many pictures one event carries, and how many a session hands in within a minute. */
export const MAX_TRANSCRIPT_ATTACHMENTS = 8;
export const MAX_TRANSCRIPT_FILES_PER_MINUTE = 60;
/**
 * What an agent account's runner writes in an hour, counted over the hour before each write
 * (ADR-0132): the events one session's transcript takes, the sessions an account begins, the
 * wakes its runner raises itself, and the changes of its state the workspace's feed is told
 * by its runner. Each far above what work is, and what a product that fails again and again,
 * or a wake source that repeats itself, meets.
 */
export const MAX_TRANSCRIPT_EVENTS_PER_HOUR = 60_000;
export const MAX_AGENT_SESSIONS_PER_HOUR = 60;
export const MAX_RUNNER_WAKES_PER_HOUR = 600;
/** How many days ahead of the end of its product's sign-in whom an agent account reports to is told (ADR-0261). */
export const SIGN_IN_TOLD_DAYS = 3;
/** How many wakes an agent account raises for itself within an hour, those kept for later among them when they are raised (ADR-0145). */
export const MAX_OWN_WAKES_PER_HOUR = 30;
/** How many reports of its turns an agent account's own session sends within an hour (ADR-0383). */
export const MAX_AGENT_REPORTS_PER_HOUR = 600;
/** How many times an agent account begins a new conversation for itself within an hour (ADR-0154). */
export const MAX_OWN_RESETS_PER_HOUR = 6;
export const MAX_AGENT_STATE_CHANGES_PER_HOUR = 20;
/** How many events one page of a session carries when none is asked for, and the most it may. */
export const TRANSCRIPT_PAGE_LIMIT = 100;
export const MAX_TRANSCRIPT_PAGE_LIMIT = 500;
/** How many sessions one page of an account's carries when none is asked for, and the most it may. */
export const SESSIONS_PAGE_LIMIT = 50;
export const MAX_SESSIONS_PAGE_LIMIT = 200;
/** How many turns one page of an account's carries when none is asked for, and the most it may (ADR-0233). */
export const TURNS_PAGE_LIMIT = 50;
export const MAX_TURNS_PAGE_LIMIT = 200;
/** Why an event was sealed, in a line. */
export const MAX_SEAL_REASON_LENGTH = 500;
/** How many days an invitation to set an agent account up is good for (ADR-0088). */
export const INVITATION_DAYS = 7;
/** The accounts an agent account holds elsewhere (ADR-0089): how many it records, and how long what it is called at one is. */
export const MAX_AGENT_ELSEWHERE = 20;
export const MAX_ELSEWHERE_NAME_LENGTH = 200;
/** When an agent account's day starts, in the workspace's time zone, where the account says no other hour (ADR-0085). */
export const DEFAULT_DAY_START = "09:00";
/**
 * A note a member leaves on the pack (ADR-0178): what it says, in a few sentences; what is said
 * of what became of it; the path it is on; how many one member has open at once, and how many
 * they leave within an hour, whatever became of them, which is the bound a script that leaves
 * and takes back in a loop meets; and how many a page of the list carries when none is asked
 * for, and the most it may.
 */
export const MAX_PACK_NOTE_LENGTH = 1200;
export const MAX_PACK_NOTE_OUTCOME_LENGTH = 600;
export const MAX_PACK_NOTE_PATH_LENGTH = 300;
export const MAX_PACK_NOTES_OPEN_BY_ONE = 50;
export const MAX_PACK_NOTES_PER_HOUR = 60;
export const PACK_NOTES_PAGE_LIMIT = 50;
export const MAX_PACK_NOTES_PAGE_LIMIT = 200;
/** The hour of the round of whoever keeps the pack, in the workspace's time zone, where the workspace says no other (ADR-0178). */
export const DEFAULT_PACK_ROUND = "03:00";
/** A service a workspace names (ADR-0089): how many parameters one has beside its kind, and how long one is. */
export const MAX_SERVICE_PARAMETERS = 8;
export const MAX_SERVICE_VALUE_LENGTH = 200;
/** How many messengers a workspace names (ADR-0324). */
export const MAX_MESSENGERS = 5;
/** A team's name (ADR-0073). */
export const MAX_TEAM_NAME_LENGTH = 60;
/** A team's key (ADR-0074), as long as a project's may be: the two are one set of names. */
export const MAX_TEAM_KEY_LENGTH = 40;
/** How many teams one workspace may hold. */
export const MAX_TEAMS = 200;
/** How long a token may be good for, in days, and how long one is when nothing is said. */
export const MAX_TOKEN_DAYS = 365;
export const DEFAULT_TOKEN_DAYS = 90;
/** How many tokens one person may hold at a time. */
export const MAX_TOKENS_PER_PERSON = 25;
/** How long a secret a client presents in a body may be: a token or a connection's secret is far shorter. */
export const MAX_SECRET_LENGTH = 200;
/** How long a language tag may be: the longest a browser sends is far shorter. */
export const MAX_LANGUAGE_TAG_LENGTH = 35;
/** A project's key, what paths and the command say: lowercase letters, digits and hyphens. */
export const MAX_PROJECT_KEY_LENGTH = 40;
/** A project's name, one line, and its description, a paragraph. */
export const MAX_PROJECT_NAME_LENGTH = 100;
export const MAX_PROJECT_DESCRIPTION_LENGTH = 500;
/** The address of a project's skills, as the standard spells one; the console checks it as one. */
export const MAX_SKILLS_ADDRESS_LENGTH = 2048;
/** A document's path: segments of lowercase letters, digits and hyphens, separated by slashes. */
export const MAX_DOCUMENT_PATH_LENGTH = 200;
export const MAX_DOCUMENT_SEGMENT_LENGTH = 64;
/** A document's body: a page of Markdown. */
export const MAX_DOCUMENT_LENGTH = 64_000;
/** The rules of a board, the workspace's or a project's (ADR-0023): kept short, since every agent reads them. */
export const MAX_RULES_LENGTH = 12_000;
/** How many versions one document keeps, and how many files attach to one. */
export const MAX_VERSIONS_PER_DOCUMENT = 500;
export const MAX_FILES_PER_DOCUMENT = 50;
/** The words a search of the documents takes. */
export const MAX_SEARCH_LENGTH = 200;
/** A category of tasks (ADR-0019): its key, what the command and filters say, and its name. */
export const MAX_CATEGORY_KEY_LENGTH = 40;
export const MAX_CATEGORY_NAME_LENGTH = 60;
/** How many categories one workspace may have: a vocabulary, not a tag cloud. */
export const MAX_CATEGORIES = 50;
/** A project's mark: a letter or two, or a symbol, shown on its colour; counted in code units. */
export const MAX_PROJECT_SYMBOL_LENGTH = 8;
/** How large a project's own image for its mark may be, in bytes. */
export const MAX_PROJECT_ICON_BYTES = 512 * 1024;
/** How many items a listing answers with when none is asked for, and the most one may ask for. */
export const DEFAULT_PAGE_LIMIT = 50;
/**
 * How many projects one workspace holds, how many tasks, goals, decisions and pages one project
 * holds, and how many runs one task carries, those put away included: bounds a runaway script
 * meets and real work does not.
 */
export const MAX_PROJECTS_PER_WORKSPACE = 500;
export const MAX_TASKS_PER_PROJECT = 20_000;
export const MAX_GOALS_PER_PROJECT = 1_000;
export const MAX_DECISIONS_PER_PROJECT = 20_000;
export const MAX_DOCUMENTS_PER_PROJECT = 5_000;
export const MAX_RUNS_PER_TASK = 500;
/**
 * How many streams one person holds at once, and how many one process holds for everyone of a
 * workspace: a window holds one while it is looked at (ADR-0316), and one more where it shows an
 * agent account's session as it runs. A process that serves several workspaces holds so many for
 * each of them.
 */
export const MAX_STREAMS_PER_PERSON = 20;
export const MAX_STREAMS = 1_000;
/** How many of a person's past sign-ins their sessions page lists, the last ended first (ADR-0256). */
export const PAST_SIGN_INS_LISTED = 50;
