// What plugin code is handed (docs/specs/plugins/context.md, "The context"): every call on `ctx` is
// a message to the console, which decides it by the capabilities consented to and, for a person's
// call, by the person's roles and the console's own policy. These are the types; the host builds
// the object in the plugin's thread, and `@skillcdn/console/plugin/testing` builds one in memory.
import type { TaskFilter } from "../client.js";
import type { PreviewEdge } from "../limits.js";
import type {
  RestComment,
  RestDecision,
  RestDocument,
  RestDocumentSummary,
  RestMember,
  RestNotificationSettings,
  RestPerson,
  RestProject,
  RestRun,
  RestTask,
  RestTaskInput,
  RestTaskPatch,
  RestTeam,
} from "../schemas.js";
import type { NamedService } from "../services.js";
import type { PeopleVisibility, WeekStart } from "../vocabulary.js";
import type { PluginFileHandle } from "./args.js";
import type { Localized } from "./manifest.js";

/** A schema as the Standard Schema interface spells one: what every build of zod implements, so that a plugin's own copy validates its records. */
export interface RecordSchema<T = unknown> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => RecordSchemaResult<T> | Promise<RecordSchemaResult<T>>;
    readonly types?: { readonly input: unknown; readonly output: T } | undefined;
  };
}

export type RecordSchemaResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | {
      readonly issues: readonly {
        readonly message: string;
        readonly path?: readonly (PropertyKey | { readonly key: PropertyKey })[] | undefined;
      }[];
    };

/** The data a record of a collection holds, from its schema. */
export type RecordData<S> = S extends RecordSchema<infer T> ? T : never;

/**
 * How long a collection keeps a record: `days` after the moment `by` names, `createdAt` or
 * `updatedAt` of the record, or an indexed field of its data that holds a day or an instant as
 * ISO 8601 text; then the console removes the record, with its versions, links and files.
 */
export interface CollectionRetention {
  readonly days: number;
  readonly by: string;
}

/** A collection as `defineCollection` yields it: the name, the schema, and what the console indexes and who reads. */
export interface CollectionDefinition<S extends RecordSchema = RecordSchema> {
  readonly name: string;
  readonly schema: S;
  readonly indexes: readonly string[];
  readonly search: readonly string[];
  readonly owner: string | null;
  readonly project: "none" | "optional" | "required";
  readonly read: readonly string[];
  readonly readOwn: readonly string[];
  readonly history: boolean;
  /** How long a record is kept, or `null` for as long as the plugin is. */
  readonly retention: CollectionRetention | null;
}

export interface PluginRecord<T = Record<string, unknown>> {
  readonly id: string;
  readonly collection: string;
  /** The id of the project the record is linked to, or none. */
  readonly project: string | null;
  /** The id of the person the record is about, where the collection has an `owner`. */
  readonly owner: string | null;
  readonly data: T;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** The person who caused the write, or none for the console. */
  readonly createdBy: string | null;
  readonly updatedBy: string | null;
  readonly archivedAt: string | null;
}

export interface RecordVersion<T = Record<string, unknown>> {
  readonly version: number;
  readonly data: T;
  readonly at: string;
  readonly by: string | null;
}

export type WhereScalar = string | number | boolean | null;

/** One condition on an indexed field: equal, one of, within bounds, or present at all. */
export type WhereValue =
  | WhereScalar
  | { readonly in: readonly WhereScalar[] }
  | {
      readonly gte?: WhereScalar;
      readonly gt?: WhereScalar;
      readonly lte?: WhereScalar;
      readonly lt?: WhereScalar;
    }
  | { readonly exists: boolean };

export type Where = Readonly<Record<string, WhereValue>>;

export interface RecordOrder {
  readonly field: string;
  readonly descending?: boolean;
}

export interface RecordQuery {
  readonly where?: Where;
  readonly order?: RecordOrder;
  /** Up to the list bound; the bound when left out. */
  readonly limit?: number;
  /** The cursor the last page answered with. */
  readonly after?: string;
  /** The key of a project the records are linked to. */
  readonly project?: string;
  /** Archived records too; left out, they are not listed. */
  readonly archived?: boolean;
}

export interface RecordPage<T> {
  readonly items: readonly PluginRecord<T>[];
  /** The cursor for the next page, or none when this was the last. */
  readonly after: string | null;
}

export interface RecordAggregation {
  readonly where?: Where;
  /** Up to two indexed fields. */
  readonly groupBy?: readonly string[];
  readonly count?: boolean;
  readonly sum?: readonly string[];
  readonly min?: readonly string[];
  readonly max?: readonly string[];
}

export interface RecordAggregate {
  readonly group: Readonly<Record<string, WhereScalar>>;
  readonly count?: number;
  readonly sum?: Readonly<Record<string, number>>;
  readonly min?: Readonly<Record<string, WhereScalar>>;
  readonly max?: Readonly<Record<string, WhereScalar>>;
}

/** What a record may be linked to: an item of the board, a project, or a record of any plugin. */
export type LinkTarget =
  | { readonly kind: "task" | "decision" | "document" | "run" | "project"; readonly id: string }
  | {
      readonly kind: "record";
      readonly plugin?: string;
      readonly collection: string;
      readonly id: string;
    };

export interface RecordFile {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly bytes: number;
  readonly sha256: string;
  readonly createdAt: string;
}

export interface RecordFiles {
  /** A handle a command received or a page uploaded, kept on the record; `files` capability. */
  attach(
    handle: PluginFileHandle | string,
    options?: { readonly name?: string; readonly type?: string },
  ): Promise<RecordFile>;
  list(): Promise<readonly RecordFile[]>;
  remove(fileId: string): Promise<void>;
}

/** A plugin's records of one collection. */
export interface PluginRecords<T = Record<string, unknown>> {
  create(
    data: T,
    options?: { readonly project?: string; readonly owner?: string },
  ): Promise<PluginRecord<T>>;
  /** The record, or none when there is no such record in this collection. */
  get(id: string): Promise<PluginRecord<T> | null>;
  /** The fields given replace those of the record; `baseVersion` refuses with `plugin.conflict` when the record moved on. */
  update(
    id: string,
    patch: Partial<T>,
    options?: { readonly baseVersion?: number },
  ): Promise<PluginRecord<T>>;
  /** Puts the record away: out of the lists, with everything kept of it, until `restore`. */
  archive(id: string): Promise<void>;
  restore(id: string): Promise<void>;
  /**
   * Removes the record for good, archived or not: its versions, its files, its links and those of
   * other records to it. How a plugin forgets a person it is told was erased, since what an
   * `update` takes out of a record stays in the version before.
   */
  remove(id: string): Promise<void>;
  list(query?: RecordQuery): Promise<RecordPage<T>>;
  search(
    words: string,
    options?: Pick<RecordQuery, "where" | "limit" | "project">,
  ): Promise<RecordPage<T>>;
  aggregate(aggregation: RecordAggregation): Promise<readonly RecordAggregate[]>;
  versions(id: string): Promise<readonly RecordVersion<T>[]>;
  link(id: string, target: LinkTarget): Promise<void>;
  unlink(id: string, target: LinkTarget): Promise<void>;
  links(id: string): Promise<readonly LinkTarget[]>;
  files(id: string): RecordFiles;
}

export interface PluginInfo {
  readonly key: string;
  readonly version: string;
  readonly dataVersion: number;
  /** The settings as the administrator set them, by key, without the secrets. */
  readonly settings: Readonly<Record<string, unknown>>;
  /**
   * The capabilities the plugin holds: those it requires, and the optional ones an administrator
   * turned on (ADR-0060), so that it offers what it can do. One it does not hold is refused.
   */
  readonly capabilities: readonly string[];
  /** The board project, or none. */
  readonly board: { readonly id: string; readonly key: string } | null;
  /** The projects the plugin is on: all, or their keys. */
  readonly projects: "all" | readonly string[];
  /** The roles other plugins granted to this one (ADR-0072), by their key, so that a plugin says what it lacks. */
  readonly grants: readonly PluginGrantHeld[];
}

/** A role of another plugin, held by this one. */
export interface PluginGrantHeld {
  readonly plugin: string;
  readonly role: string;
}

export interface CallerPerson {
  readonly id: string;
  readonly login: string;
  readonly name: string | null;
  readonly language: string;
  readonly admin: boolean;
}

export interface CallerProject {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

/** Who a command, a query or a person's endpoint acts as, and with which roles in this plugin. */
export interface PersonCaller {
  readonly kind: "person";
  readonly person: CallerPerson;
  /** The agent's name where a token acts, or none for a person on the pages. */
  readonly agent: string | null;
  readonly roles: readonly string[];
  /** The caller's open run in the board project, if any; `null` where the plugin has no board project. */
  readonly run: { readonly id: string; readonly taskNumber: number | null } | null;
  /** The project the call is on, if any: one the plugin acts in only where it is placed on it (ADR-0080). */
  readonly project: CallerProject | null;
}

/** The console itself: a job, a hook, an upgrade or a webhook, with every role. */
export interface ConsoleCaller {
  readonly kind: "console";
  readonly roles: readonly string[];
  readonly project: CallerProject | null;
}

/**
 * Another plugin, calling with the roles granted to it (ADR-0072): from its own job, hook or
 * webhook, as itself; or for a person who did something elsewhere, with `for`, and then with the
 * roles the plugin and the person both hold, in the person's language. A plugin that knows only
 * `person` and `console` refuses the kind, which fails safe.
 */
export interface PluginAsCaller {
  readonly kind: "plugin";
  /** The calling plugin's key. */
  readonly plugin: string;
  readonly roles: readonly string[];
  /** The person the plugin acts for, or `null` when it acts as itself; never an administrator by that. */
  readonly for: CallerPerson | null;
  /** The project the call is on, if any: the one the person's own call was on. */
  readonly project: CallerProject | null;
}

export type PluginCaller = PersonCaller | ConsoleCaller | PluginAsCaller;

export interface PluginWorkspace {
  readonly name: string;
  /**
   * The language for whoever has none of their own (ADR-0081): the workspace's, else `en`, as
   * `languageSet` says, so that what a plugin writes to someone who never opened the pages, in a
   * decision, a task or a message elsewhere, is in the organization's language.
   */
  readonly language: string;
  /** Whether an administrator set the workspace's language: `false` where it is English because nobody said otherwise. */
  readonly languageSet: boolean;
  /** The languages the console speaks, `language` first. */
  readonly languages: readonly string[];
  /** The zone the workspace's times of day are read in; `UTC` where none is set, as `timeZoneSet` says. */
  readonly timeZone: string;
  /**
   * Whether an administrator set the time zone: `false` where the workspace runs on UTC because
   * nobody said otherwise, so that a plugin that reads a time of day says so, instead of taking
   * UTC for a choice.
   */
  readonly timeZoneSet: boolean;
  /** The day the week begins on (ADR-0035): `auto` leaves it to the device of whoever reads. */
  readonly weekStart: WeekStart;
  /**
   * Whether the console shows every member to every member (ADR-0035): `everyone`, or
   * `shared_projects`, where a member sees those they share a project with, themselves and the
   * administrators. Where it is `shared_projects`, "everyone" is more than any one member sees:
   * a plugin that holds the whole directory reads the people its caller may see with
   * `seenByCaller` (ADR-0168), and says to an administrator whom a notice to everyone reaches.
   */
  readonly peopleVisibility: PeopleVisibility;
  /**
   * The console's public origin (`PUBLIC_URL`), for a link to the console in what a plugin
   * writes elsewhere; `null` where the deployment names none.
   */
  readonly url: string | null;
  /**
   * The services the workspace names for its agents, as every member reads them (ADR-0089): each
   * with what it is to them (`identity`, `git`, `messenger`), its `kind` (`discord`) and its
   * parameters (`server`), which are identifiers and never a secret. A messenger's plugin sees by
   * it whether the workspace there it serves is the one the agents are sent to.
   */
  readonly services: readonly NamedService[];
  readonly categories: readonly {
    readonly key: string;
    readonly name: string;
    readonly color: string;
  }[];
}

/**
 * An answer given for a person (ADR-0072): one of the options, by its key or by its label, or
 * the person's own words where none of the options is it, one of the three, and a note.
 */
export interface DecisionAnswer {
  readonly optionKey?: string;
  readonly option?: string;
  /**
   * The person's own answer, as they typed it elsewhere: one line, within
   * `MAX_OPTION_LABEL_LENGTH`, held as `POST .../decisions/<id>/answer` holds `own`. It becomes
   * one more option of the decision, marked `own` and chosen, and the answered event names it
   * as `option` with no `optionKey`.
   */
  readonly own?: string;
  readonly note?: string;
}

export interface DecisionAsk {
  /** In the language of whoever is to answer, as `people.get` says it (ADR-0065). */
  readonly question: string;
  readonly body?: string;
  /**
   * The options, each a label and optionally a key (spelled as a plugin's key is, each once),
   * which the answered event carries back as `optionKey`, so that the plugin reads the answer
   * without comparing labels.
   */
  readonly options: readonly { readonly label: string; readonly key?: string }[];
  /**
   * Who is to answer: an active person of the workspace. When left out, whoever the call is made
   * as: a person themselves, for an agent account whoever answers for it (ADR-0042), and the
   * administrator who enabled the plugin where it asks of its own accord.
   */
  readonly deciderId?: string;
  /** Several to answer (ADR-0057), in place of `deciderId`: any of them may, and the first answer ends it; up to MAX_DECIDERS. */
  readonly deciderIds?: readonly string[];
  readonly taskId?: string;
  /** The record the decision is for, by which the plugin maps the answer back. */
  readonly about: { readonly collection: string; readonly id: string };
}

/** An account at a messenger said to be a member's (ADR-0164): the messenger by its name, the workspace there and the account by the messenger's ids. */
export interface PluginMessengerAccount {
  /** What `list` reads on from. */
  readonly id: string;
  readonly personId: string;
  readonly messenger: string;
  readonly workspace: string;
  readonly account: string;
  /** When it was said, an instant as text. */
  readonly since: string;
}

/**
 * What a read of people, or of the teams' members, takes beside what it names (ADR-0168).
 *
 * `seenByCaller: true` answers among the people the caller may see, as the console's own
 * listing of people shows that member (ADR-0035), whatever the plugin holds. A plugin with
 * `people:read` alone reads so already; one with `people:read:all`, which opens the whole
 * directory to its hooks and jobs, reads everyone in a person's call too unless it asks for
 * this, and so shows a member people the console keeps from them where its people are kept
 * apart (`peopleVisibility` of the workspace). The view is a person's: the caller's own, their
 * agent's, an agent account's, or that of the person a plugin acts for, as a member. A hook, a
 * job and a plugin calling as itself have no caller, and the read is refused
 * (`plugin.forbidden`), never answered with everyone. Refused as `plugin.invalid_args` where it
 * is neither `true` nor `false`.
 */
export interface PeopleReadOptions {
  readonly seenByCaller?: boolean;
}

/** The console's board, as a plugin reaches it with the `board:*` capabilities, each read the caller's own. */
/** A file put on a decision as a plugin reads it (`ctx.console.decisions.file`): what the decision says of it, and its bytes. */
export interface DecisionFile {
  readonly id: string;
  readonly name: string;
  /** As whoever put it there said: never sniffed, and no promise of what the bytes are. */
  readonly contentType: string;
  readonly size: number;
  readonly sha256: string;
  readonly bytes: Uint8Array;
}

/**
 * A picture's preview as a plugin reads it (`file` of `ctx.console.decisions`, `comments` and
 * `runs`, with `preview`): drawn by the console from the picture's bytes (ADR-0287), its longer
 * side the size asked for at most, upright, with the picture's colour profile and nothing else of
 * what was written beside it.
 */
export interface PicturePreview {
  /** What the bytes are, read from them: a PNG, or a JPEG. */
  readonly contentType: "image/png" | "image/jpeg";
  readonly width: number;
  readonly height: number;
  /** Within `previewBytesAtMost` of the size asked for. */
  readonly bytes: Uint8Array;
}

/** One of the manifest's notices as it stands in this console (`ctx.console.notices.list`). */
export interface PluginNoticeStanding {
  readonly key: string;
  /** Whether it stands, as `show` and `clear` left it, for whoever it is for; one shown by name, for anyone still, which it does not once each of them closed it. */
  readonly shown: boolean;
}

/** What came of a notice as it was shown. */
export interface PluginNoticeAnswer {
  /**
   * How many items of the notice, of all the members it was shown to, stand no more, since more
   * than `MAX_NOTICE_ITEMS` would have: a plugin that would have them seen says how many there are
   * in one notice, and shows them on its page.
   */
  readonly gaveWay: number;
}

/** What a plugin says as it shows a notice (`ctx.console.notices.show`). */
export interface PluginNoticeShown {
  /**
   * Which of several things it is about, by the plugin's own id: a document, a connection. Each
   * item stands beside the others, says what it was shown with, is closed and is over on its own,
   * `MAX_NOTICE_ITEMS` at once for a member, of more the one shown first giving way. Left out, the
   * notice says one thing at a time, and what it is shown with next takes the place of that. It
   * goes to whoever the notice is shown to, as `occasion` does: the button of the notice leads to
   * its page with the item after it, which the page's frame has as its `path`.
   */
  readonly item?: string | undefined;
  /**
   * Whom it is shown to, up to `MAX_NOTICE_PEOPLE` ids a call, for a notice for those it names:
   * beside whoever it was shown to before, each with what they were shown it with. For one for
   * everyone or the administrators: whom it stands for again, after it was cleared for them, and
   * then nothing else is said, but which `item`.
   */
  readonly people?: readonly string[] | undefined;
  /**
   * What it is about this time, a year or the plugin's own id of what happened say. Shown again
   * for the same occasion, or for none, it is the same notice: whoever closed it is not shown it
   * again and nobody is told of it twice. Another occasion makes it anew. It goes to whoever the
   * notice is shown to, though no page shows it, so it holds nothing they may not read.
   */
  readonly occasion?: string | undefined;
  /** What stands in its description, by name: a text or a number for each `{name}` it holds, and no other. A text is put on one line, of a long one the first `MAX_NOTICE_VALUE_LENGTH` characters are shown, and of an empty one an ellipsis. */
  readonly values?: Readonly<Record<string, string | number>> | undefined;
  /** Until when it stands where nothing clears it before, a moment as ISO 8601 writes one with its offset. */
  readonly until?: string | undefined;
}

export interface PluginConsole {
  workspace(): Promise<PluginWorkspace>;
  people: {
    list(options?: { readonly q?: string } & PeopleReadOptions): Promise<readonly RestPerson[]>;
    get(id: string, options?: PeopleReadOptions): Promise<RestPerson | null>;
    /**
     * The active people a role of the plugin was granted to, by name, through a project or with
     * everyone, and everyone for `defaultRole` (ADR-0063); for a role that follows the reporting
     * line, whoever manages someone besides (ADR-0068). An administrator holds every role, and is
     * listed only where they were granted it or manage someone.
     */
    granted(role: string, options?: PeopleReadOptions): Promise<readonly RestPerson[]>;
  };
  /**
   * Which account at a messenger is a member's (ADR-0164), with `people:accounts`: said by a
   * plugin that matched the member to the account by something the messenger and the console
   * both hold, an address say, and never by a name or by what a message says. An agent account's
   * wake from that messenger says by it who wrote, and whether a supervisor of the account did,
   * whose word there instructs it; so a plugin says an account only as surely as it would let
   * that person instruct, and takes it back when the match no longer holds. What a plugin said
   * is its own to list and to take back, and counts while the plugin is enabled and holds the
   * capability.
   */
  accounts: {
    /** What this plugin said of a workspace of a messenger, in the order it was said: a page, and `after` to read on from where there is more. */
    list(where: {
      readonly messenger: string;
      readonly workspace: string;
      readonly after?: string;
      readonly limit?: number;
    }): Promise<{
      readonly items: readonly PluginMessengerAccount[];
      readonly after: string | null;
    }>;
    /**
     * Says that the account is the person's. What this plugin said before of the account, or of
     * the person in that workspace, gives way; what another plugin said of either stands
     * (`plugin.conflict`). The person is active (`plugin.not_found` otherwise).
     */
    put(account: {
      readonly personId: string;
      readonly messenger: string;
      readonly workspace: string;
      readonly account: string;
    }): Promise<PluginMessengerAccount>;
    /** Takes back what this plugin said of the person's account in that workspace; whether it had said one. */
    remove(account: {
      readonly personId: string;
      readonly messenger: string;
      readonly workspace: string;
    }): Promise<boolean>;
  };
  /**
   * The notices the manifest declares (ADR-0337): what the plugin has to say to a member on the
   * console's front page. The plugin says when one is there and when it is over, for everyone it
   * is for or for some; the rest is the console's: it shows it to whoever it is for, who joined
   * later among them, and tells them of it once, until it is cleared or they close it. Each call
   * may be made again to no effect, and a key the manifest does not declare is
   * `plugin.invalid_args`. Any call of the plugin's may make them, a person's, a job's or a
   * webhook's: they say what the plugin knows, and change nothing the caller owns.
   */
  notices: {
    /** Every notice the manifest declares, and whether each stands here. */
    list(): Promise<readonly PluginNoticeStanding[]>;
    /** The notice stands, for everyone it is for or for the people named, and says these values. */
    show(notice: string, shown?: PluginNoticeShown): Promise<PluginNoticeAnswer>;
    /**
     * It is over: for everyone, or for the `people` named, who did what it asks, up to
     * `MAX_NOTICE_PEOPLE` ids, one of nobody here passed over; of the `item` named, or of every
     * one that stands. Of a notice for everyone that does not stand yet, `people` says who has
     * nothing to do in it, for the `occasion`, and the `item` where there is one, it will be shown
     * for: a plugin first says who did a thing already, and shows the notice after. While it
     * stands, a `clear` for an `occasion` that is not the one it stands for changes nothing, so
     * that what is over late does not take back what was shown since; one that names none is of
     * whichever stands, and where none does, of the last each of the `people` knows. A plugin
     * that began to name the occasions of a notice goes on naming them.
     */
    clear(
      notice: string,
      whose?: {
        readonly item?: string | undefined;
        readonly people?: readonly string[] | undefined;
        readonly occasion?: string | undefined;
      },
    ): Promise<void>;
  };
  /**
   * What the caller chose to be told of (ADR-0165), for a plugin that carries notifications
   * elsewhere (`notifications:read`) to show beside its own choice: a kind that is off in the
   * console makes no notification to carry. A member's own call reads their own, a person's,
   * their agent's or an agent account's, and any other caller is `plugin.forbidden`, a hook, a
   * job and a call a plugin makes for someone among them. `projectsOff` names those the plugin is on.
   */
  notifications: {
    settings(): Promise<RestNotificationSettings>;
  };
  /**
   * The teams of the workspace (ADR-0073): a name and its members, among the people the caller
   * may see; among everyone with `people:read:all`, unless `seenByCaller` asks for the caller's
   * own view (ADR-0168).
   */
  teams: {
    list(options?: PeopleReadOptions): Promise<readonly RestTeam[]>;
    /** One team by its key (ADR-0074), what a grant and a person's `teams` name it by. */
    get(key: string, options?: PeopleReadOptions): Promise<RestTeam | null>;
  };
  projects: {
    list(): Promise<readonly RestProject[]>;
    get(key: string): Promise<RestProject | null>;
    members(key: string): Promise<readonly RestMember[]>;
  };
  tasks: {
    list(project: string, filter?: TaskFilter): Promise<readonly RestTask[]>;
    get(project: string, number: number): Promise<RestTask | null>;
    create(project: string, task: RestTaskInput): Promise<RestTask>;
    update(project: string, number: number, patch: RestTaskPatch): Promise<RestTask>;
    comment(project: string, number: number, body: string): Promise<RestComment>;
  };
  decisions: {
    list(project: string): Promise<readonly RestDecision[]>;
    get(id: string): Promise<RestDecision | null>;
    /**
     * Raises a decision in a project the plugin reaches, its board project or one it is placed on
     * (`board:decisions`); for a person, one they may see, or the board project whether they see
     * it or not, where whoever may use the plugin is a requester (ADR-0080): the decision reaches
     * them as its raiser, and nothing else of the project opens to them.
     */
    ask(project: string, decision: DecisionAsk): Promise<RestDecision>;
    /**
     * Answers a decision for a person who answered elsewhere (ADR-0072), with `people:act`: one on
     * the person's own plate, addressed to them or a plugin's addressed to someone they manage, up
     * the reporting line (ADR-0068), and `plugin.forbidden` for any other, whatever they
     * administer or are a member of. The answer is theirs, through this plugin. A plugin answers
     * no decision itself.
     */
    answer(id: string, answer: DecisionAnswer, as: { readonly for: string }): Promise<RestDecision>;
    /**
     * One file put on a decision (ADR-0055), with its bytes: by the decision's id and the id of
     * one of its `files`, as `get` lists them. For a call that may read the decision
     * (`board:read`), and `null` otherwise, as for a file that is not that decision's. A file is
     * within `MAX_FILE_BYTES`, and `get` says each one's `size` and `contentType` before any is
     * read.
     */
    file(decisionId: string, fileId: string): Promise<DecisionFile | null>;
    /**
     * The file's preview at a size of `PREVIEW_EDGES`, for a page or a message that shows the
     * picture and not its bytes: a PNG or a JPEG whatever the picture was, its longer side the
     * size at most. `null` as above, and for a file no preview is drawn of: not a PNG or a JPEG
     * by its bytes, too large to draw, or a console too busy drawing others just now, which a
     * later call may find otherwise. A size outside the list is `plugin.invalid_args`.
     */
    file(
      decisionId: string,
      fileId: string,
      options: { readonly preview: PreviewEdge },
    ): Promise<PicturePreview | null>;
  };
  documents: {
    list(project: string, folder?: string): Promise<readonly RestDocumentSummary[]>;
    read(project: string, path: string): Promise<RestDocument | null>;
    /**
     * Under `plugins/<key>/`; anywhere else is `plugin.forbidden`. With `baseVersion`, the version
     * the page was read at, or `0` where no page may stand there yet, a write over a page that
     * moved on is refused as `plugin.invalid_args`, `document.conflict` first in its message; over
     * one that was put away, whatever version is named, `document.archived` is.
     */
    write(
      project: string,
      path: string,
      document: { readonly title: string; readonly body: string; readonly baseVersion?: number },
    ): Promise<RestDocument>;
  };
  runs: {
    list(project: string): Promise<readonly RestRun[]>;
    get(id: string): Promise<RestRun | null>;
    /**
     * The preview of a picture a run's closing words name, as an image or a link: by the run's id
     * and the id of one of its `artifacts`, at a size of `PREVIEW_EDGES`, as a decision's picture
     * is previewed. For a call that may read the run, and `null` otherwise, as for a file that is
     * not that run's, one its `summary` does not name (`placesFile`) and one no preview is drawn
     * of. The file itself is read by no call: without `preview`, `plugin.invalid_args`.
     */
    file(
      runId: string,
      fileId: string,
      options: { readonly preview: PreviewEdge },
    ): Promise<PicturePreview | null>;
  };
  /**
   * One comment of a task by its id (`board:read`), which a `task.commented` and the
   * `task.moved` of a verdict given with words name as `data.commentId`: its words whole, who
   * wrote them and the files put in it by name, where the event holds the first line alone
   * (`excerpt`). `null` for a comment of a project the plugin is not on, and in a person's call
   * of one they may not see, as an item named by its id is read.
   */
  comments: {
    get(id: string): Promise<RestComment | null>;
    /**
     * The preview of a picture put in a comment: by the comment's id and the id of one of its
     * `files`, at a size of `PREVIEW_EDGES`, as a decision's picture is previewed. For a call that
     * may read the comment, and `null` otherwise, as for a file that is not that comment's and one
     * no preview is drawn of. The file itself is read by no call: without `preview`,
     * `plugin.invalid_args`.
     */
    file(
      commentId: string,
      fileId: string,
      options: { readonly preview: PreviewEdge },
    ): Promise<PicturePreview | null>;
  };
}

export interface PluginSqlResult<Row> {
  readonly rows: readonly Row[];
  readonly rowCount: number;
}

export interface PluginSqlClient {
  query<Row = Record<string, unknown>>(
    text: string,
    params?: readonly unknown[],
  ): Promise<PluginSqlResult<Row>>;
}

/** SQL on the plugin's own schema and role, with `storage:sql`. */
export interface PluginSql extends PluginSqlClient {
  transaction<T>(work: (tx: PluginSqlClient) => Promise<T>): Promise<T>;
}

/**
 * Where the console puts a secret into an outbound request: a header, as `Authorization: Bearer`,
 * the `authorization` header under a scheme the plugin names (`authorization:Bot`, ADR-0328: a
 * letter, then letters, digits or `-`, 32 at the most, written as spelled; never `Basic`), a
 * query parameter, as basic authentication (`user:password`), or a field of a JSON or a form
 * body.
 */
export type SecretPlacement =
  | `header:${string}`
  | "bearer"
  | `authorization:${string}`
  | `query:${string}`
  | "basic"
  | `body:${string}`;

/** One secret setting and where it goes; for a keyed one (ADR-0111), the key whose value goes. */
export interface SecretUse {
  readonly name: string;
  /** The key of a keyed secret, and of no other. */
  readonly key?: string | undefined;
  readonly as: SecretPlacement;
}

/**
 * A value of the answer to seal as a secret setting (ADR-0070): the path to it in the answer's
 * JSON (`$.access_token`, `$.credentials.signing_secret`, `$.items.0.token`), and, where it
 * expires, how long it lasts, in seconds or as a path to the seconds (`$.expires_in`). The
 * console seals the value and hands the plugin the answer with `"[sealed]"` in its place. A
 * keyed secret (ADR-0111) is sealed under `key`: a path into the same answer (`$.team.id`), or
 * the key itself.
 */
export type SecretSeal =
  | string
  | {
      readonly path: string;
      readonly expiresIn?: number | string | undefined;
      /** For a keyed secret, and no other: the key, or the path to it in the answer. */
      readonly key?: string | undefined;
    };

/**
 * What became of a value `seal` named (ADR-0070). `sealed`: sealed as the setting, the answer
 * saying `"[sealed]"` in its place. `absent`: nothing at the path (no such key, `null` or an
 * empty string); nothing sealed, nothing taken out. `not_a_string`, `too_long` and `echoed`: a
 * value that is no string, is over the bound of a secret (4,096 characters), or holds a secret
 * the request carried from another setting or key; `no_key`, for a keyed secret (ADR-0111), a
 * key the answer does not hold where the seal names a path, or holds not as a key is spelled;
 * `too_many`, a key the secret does not keep yet, where it keeps as many as its `max`: never
 * sealed and never handed over, the answer saying `"[withheld]"` in its place. A value that is
 * `too_long` is looked for nowhere else in the answer. `not_json`: an answer that is no JSON
 * object or array, whose body is withheld whole. Only `sealed` changed the setting.
 */
export type SealOutcome =
  "sealed" | "absent" | "not_a_string" | "too_long" | "echoed" | "no_key" | "too_many" | "not_json";

/**
 * What became of a value `withhold` named (ADR-0264). `withheld`: a string, never handed over,
 * the answer saying `"[withheld]"` in its place and wherever else it held it. `not_a_string`: a
 * value that is no string, `"[withheld]"` in its place, and looked for nowhere else; `too_long`:
 * a string over the bound of a secret (4,096 characters), the same. `absent`: nothing at the path
 * (no such key, `null` or an empty string); nothing taken out. `not_json`: an answer that is no
 * JSON object or array, whose body is withheld whole.
 */
export type WithholdOutcome = "withheld" | "not_a_string" | "too_long" | "absent" | "not_json";

export interface PluginFetchInit {
  /** `GET` unless said; `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` or `OPTIONS`, and no other. */
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  /**
   * A string, sent as UTF-8, or bytes, sent as they are: `MAX_PLUGIN_OUTBOUND_BYTES` at most, as
   * an answer (ADR-0284).
   */
  readonly body?: string | Uint8Array;
  /** A secret setting, put where `as` says. */
  readonly secret?: SecretUse;
  /** Several, where a request carries more than one: a client secret in the body and a token as a bearer, say. */
  readonly secrets?: readonly SecretUse[];
  /** Values of the answer to seal as secret settings, by the setting's name, never handed to the plugin. */
  readonly seal?: Readonly<Record<string, SecretSeal>>;
  /**
   * Values of the answer the plugin is never to read and the console keeps nowhere (ADR-0264):
   * five paths at most into the answer's JSON, each spelled as `seal` spells one
   * (`$.credentials.verification_token`). A path `seal` names as its value too is refused.
   */
  readonly withhold?: readonly string[];
}

/**
 * An outbound answer, whole: the host reads it to the bound before handing it over, a redirect as
 * it is, never followed. Every form of a secret the request carried, and of a value sealed or
 * withheld, is taken out of its headers and its body first, `"[withheld]"` in its place.
 */
export interface PluginFetchResponse {
  readonly status: number;
  readonly headers: Readonly<Record<string, string>>;
  readonly bytes: Uint8Array;
  /** What became of each value `seal` named, by the setting's name; there where the request named `seal`. */
  readonly sealed?: Readonly<Record<string, SealOutcome>>;
  /** What became of each value `withhold` named, by its path; there where the request named `withhold`. */
  readonly withheld?: Readonly<Record<string, WithholdOutcome>>;
  text(): string;
  json(): unknown;
}

/** How a secret stands: whether it is set and not expired, when it expires, and where it came from. */
export interface SecretStatus {
  /** Set, and not past its expiry. */
  readonly set: boolean;
  readonly setAt: string | null;
  /** When it expires, or `null` for a secret that does not. */
  readonly expiresAt: string | null;
  /** `administrator` for one an administrator set; the host of the answer it was sealed from otherwise; `null` while unset. */
  readonly source: string | null;
}

/** How the value of a keyed secret under one key stands (ADR-0111). */
export interface SecretKeyStatus extends SecretStatus {
  readonly key: string;
}

export interface PluginSecrets {
  /**
   * Whether the secret is set and not past its expiry; for a keyed one, its value under `key`,
   * and without a key the value it kept from before it was keyed, which `move` puts under one.
   */
  has(name: string, key?: string): Promise<boolean>;
  /**
   * How the secret stands, for a settings page to say and a job to decide whether to renew it;
   * for a keyed one, its value under `key`, or without a key the value of before it was keyed.
   */
  status(name: string, key?: string): Promise<SecretStatus>;
  /** The keys a keyed secret keeps a value under, each with how it stands, in the order of the keys. */
  keys(name: string): Promise<readonly SecretKeyStatus[]>;
  /**
   * Forgets the value of a keyed secret under `key`, where what the key stood for is gone: an
   * installation removed at the service, say. Answers whether there was one.
   */
  forget(name: string, key: string): Promise<boolean>;
  /**
   * Puts the value a keyed secret kept from before it was keyed under `key`, in place of what the
   * key held: an upgrade's way to keep a token through the change. Answers whether there was one.
   */
  move(name: string, key: string): Promise<boolean>;
  /** Signs with the secret; refused for a secret declared `use: "verify"`, which signs nothing, and for a keyed one. */
  sign(name: string, payload: string | Uint8Array, algorithm: "hmac-sha256"): Promise<string>;
  verify(
    name: string,
    payload: string | Uint8Array,
    signature: string,
    algorithm: "hmac-sha256",
  ): Promise<boolean>;
}

export interface OtherPlugin {
  readonly version: string;
  readonly api: Readonly<Record<string, (input: unknown) => Promise<unknown>>>;
  /**
   * The same plugin, called for a person who did something elsewhere (ADR-0072): with the roles
   * this plugin and the person both hold in it, in the person's language, what it reads of the
   * console the person's as a member's, whatever they administer, recorded as theirs through this
   * plugin. Needs `people:act`; the person is active, or the call is `plugin.not_found`.
   */
  for(personId: string): OtherPlugin;
}

/** The plugin's own endpoints, as a service elsewhere is told to call them. */
export interface PluginEndpoints {
  /**
   * The full address of an endpoint the plugin defines, under the console's public origin, to
   * register a callback or a webhook with a service elsewhere; `plugin.not_found` for a name the
   * plugin does not define, `plugin.unavailable` where the console has no public address.
   */
  url(name: string): Promise<string>;
}

export interface PluginLog {
  info(message: string, fields?: Readonly<Record<string, unknown>>): void;
  warn(message: string, fields?: Readonly<Record<string, unknown>>): void;
  error(message: string, fields?: Readonly<Record<string, unknown>>): void;
}

/** Everything a plugin does to the console: one object, handed to every function the plugin defines. */
export interface PluginContext {
  readonly plugin: PluginInfo;
  readonly caller: PluginCaller;
  /** The records of a collection, typed by its definition, or by name. */
  records<S extends RecordSchema>(
    collection: CollectionDefinition<S>,
  ): PluginRecords<RecordData<S>>;
  records(collection: string): PluginRecords<Record<string, unknown>>;
  readonly sql: PluginSql;
  readonly console: PluginConsole;
  readonly events: { emit(kind: string, data: unknown): Promise<void> };
  fetch(url: string, init?: PluginFetchInit): Promise<PluginFetchResponse>;
  readonly secrets: PluginSecrets;
  readonly plugins: { get(key: string): Promise<OtherPlugin> };
  readonly endpoints: PluginEndpoints;
  readonly log: PluginLog;
  now(): Date;
  /** The caller's language; the workspace's where the console itself calls. */
  readonly language: string;
  /** Fires when the call's time is up; the thread is ended soon after. */
  readonly signal: AbortSignal;
}

/** An event a hook receives: the console's, of the plugin's board projects, or another plugin's. */
export interface PluginHookEvent {
  readonly source: "console" | "plugin";
  /**
   * The event's id, one per event across both streams (`console:<number>` or `plugin:<number>`):
   * delivery is at least once, so a hook that must not act twice keeps the ids it acted on and
   * passes over one it has seen.
   */
  readonly id: string;
  /** Which delivery of the event this is: 1 the first time, more after a failure and its retries. */
  readonly attempt: number;
  /** `console:<kind>` or `plugin:<key>:<kind>`, as the hook was named. */
  readonly kind: string;
  readonly at: string;
  /** The plugin that emitted or caused it, or none. */
  readonly plugin: string | null;
  readonly project: { readonly id: string; readonly key: string } | null;
  /**
   * What the event carries. Of a console event, with `notifications:read`, `told` is among it
   * (ADR-0157): whom the console told of the event, each `{ personId, kind, woken, followed }`,
   * the kind one of `NOTIFICATION_KINDS`, `woken` where the console told the member itself, by
   * a wake of its agent account, so that whoever carries notifications elsewhere carries that
   * one to nobody, and `followed` where they are told because they turned that task's
   * notifications on themselves, whatever their kinds. The list is the same for every plugin
   * handed it, and the most there is to send: which of it a plugin sends is its own setting.
   * With the same capability `console:workspace.notified` carries `notice` (`PluginHookNotice`),
   * and so do `console:agent.state_changed` and `console:agent.move_changed` where they tell
   * something of an account: that it was stopped, runs again or moved, or needs a hand first.
   */
  readonly data: unknown;
}

/**
 * What the console itself told members of (ADR-0404), as a hook with `notifications:read` is
 * handed it in `data.notice` of `console:workspace.notified`: that something broke or is about to
 * end, that it is mended, or that somebody came in; and of `console:agent.state_changed` and
 * `console:agent.move_changed`, that an agent account was stopped, runs again, moved or needs a
 * hand before it does. It is said whole, in every language of the console's, so that whoever
 * carries it needs no words of its own for it, nor for the next one.
 */
export interface PluginHookNotice {
  /** Which notice (`NOTICE_KEYS`; a later console may add one), and of which thing: the two are the same when it is over. */
  readonly key: string;
  readonly item: string;
  /** `stands` until it is mended, `over` once it is, or `news`, which is said once: it ends nothing that stands, and no `over` is its end. */
  readonly state: string;
  /** `warning`, `todo` or `info`; always `info` for what is `over`, whatever it was while it stood. */
  readonly tone: string;
  /** What it is called, its sentence, and the word of the way to it, by language; the moments in the sentence are the workspace's. */
  readonly name: Localized;
  readonly description: Localized;
  readonly action: Localized;
  /** The page it is mended on, a path of the console's address; `null` where there is none. */
  readonly page: string | null;
}

/** One member the console told of an event, as a hook with `notifications:read` is handed them in `data.told`. */
export interface PluginHookTold {
  readonly personId: string;
  /** Why they were told, one of `NOTIFICATION_KINDS`. */
  readonly kind: string;
  /** Whether the console told the member itself, by a wake of its agent account. */
  readonly woken: boolean;
  /**
   * Whether they are told because they turned the task's notifications on themselves: of
   * everything on it, under a kind they may have off for every other task. A plugin that keeps
   * a member's choice by kind tells by this that the member asked for this one task.
   */
  readonly followed: boolean;
}

/** What an endpoint receives: the request, bounded, with the headers the definition named. */
export interface EndpointRequest {
  readonly method: string;
  /** What followed the endpoint's name. */
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: string;
}

export interface EndpointResponse {
  readonly status: number;
  readonly headers?: Readonly<
    Partial<Record<"content-type" | "location" | "cache-control", string>>
  >;
  readonly body?: string | Readonly<Record<string, unknown>> | readonly unknown[];
}
