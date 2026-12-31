// What a member is told of what happens on the board (ADR-0157): the kinds of it, what each
// member is told where they chose nothing, and how one event becomes at most one notification
// for one member. The console decides who is told and keeps the record; carrying it out of the
// console, to a messenger say, is a plugin's, of what the console made and no more: a kind a
// member turned off is carried by nobody, and which of the kinds they have on a plugin carries
// is that plugin's to offer and to keep, on a page and in a store of its own; the console
// keeps no setting of a plugin's. The rules that name whom an event concerns are the worker's
// (`apps/console`), which reads the board; what is here needs no database, and is read by the
// pages and the command as the console reads it.

/**
 * What a notification is of, as the member reads why they are told:
 *
 * - `assigned`: a task was given to them, as its owner or as someone at work on it;
 * - `ready`: a task they are at work on is ready to begin, and not planned for a later day;
 * - `review`: a task is up for review and its verdict is theirs, as its reviewer or, where it
 *   names none who may work in its project, as its owner; or a task they are at work on, or
 *   own and do not judge, came out of review (ADR-0215);
 * - `moved`: a task they own went from one state to another;
 * - `changed`: the title, the body or the days of a task of theirs changed;
 * - `mentioned`: someone named them in a comment, on whatever task they may work on (ADR-0338);
 * - `commented`: someone wrote on a task of theirs;
 * - `archived`: a task of theirs was put away;
 * - `decision`: a decision waits for them;
 * - `answered`: a decision they raised was answered;
 * - `agent`: an agent account that reports to them stands otherwise: it stopped, was refused,
 *   failed or is not heard from, or runs again after; or it raised a decision for them, which
 *   is how an account tells its manager of what it will not do by itself (ADR-0158);
 * - `plugin`: a plugin has something to say to them (ADR-0337), an account to link before it is
 *   of use to them, a connection that broke, told once for each occasion of it;
 * - `added`: they were put in a project (ADR-0348), listed as its member or its owner, which
 *   is how someone new learns that there is somewhere to work;
 * - `skills`: notes wait on the organization's skills, which they keep (ADR-0178): told at the
 *   hour of the keeper's round, by the conditions of a round, to a keeper no runner of this
 *   console's wakes for it;
 * - `workspace`: who is in can not be checked as the deployment says (ADR-0243), told to the
 *   administrators: the organization at the git host or the Workspace's directory at Google
 *   has not been read for hours, or its grant was taken back, and is read again after; or the
 *   Workspace's directory is not connected, so that its accounts are vouched for at sign-in
 *   alone (ADR-0242); or a plugin does not work, or the workspace is nearly full (ADR-0404);
 * - `joined`: someone came in (ADR-0404), told to the administrators, many within minutes at once.
 */
export const NOTIFICATION_KINDS = [
  "assigned",
  "ready",
  "review",
  "moved",
  "changed",
  "mentioned",
  "commented",
  "archived",
  "decision",
  "answered",
  "agent",
  "plugin",
  "added",
  "skills",
  "workspace",
  "joined",
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/**
 * What a member made of one task for themselves, as it is kept: its notifications turned on
 * where their settings would tell them nothing of it (`following`, told of everything on it),
 * or turned off where their settings would tell them (`muted`, told of none of its news, and
 * still told where a comment names them: `notificationKindFor`). A member who left a task as
 * their settings have it keeps nothing: see `taskFollowToKeep`.
 */
export const TASK_FOLLOW_STATES = ["following", "muted"] as const;
export type TaskFollowState = (typeof TASK_FOLLOW_STATES)[number];

/** Which kinds a member is told of, each on or off. */
export type NotificationKinds = Readonly<Record<NotificationKind, boolean>>;

const kinds = (on: readonly NotificationKind[]): NotificationKinds =>
  Object.fromEntries(NOTIFICATION_KINDS.map((kind) => [kind, on.includes(kind)])) as Record<
    NotificationKind,
    boolean
  >;

/**
 * What a member is told of where they chose nothing. A person is told of what waits for them
 * and for nobody else: the agent accounts that report to them, a decision addressed to them,
 * a task up for their verdict (ADR-0215), and a comment that names them (ADR-0338), since work
 * stands still until they answer; the kind of a review tells them of the verdict on a task of
 * theirs too, a pass or a drop among it; what a plugin has to say to them (ADR-0337), told once;
 * that they were put in a project (ADR-0348), which nothing on a page they look at says;
 * that notes wait on the skills they keep (ADR-0178), which nobody else answers;
 * and, to an administrator, who is in that can no longer be checked (ADR-0243), which waits for
 * one of them to act, and who came in (ADR-0404). Of nothing else until they turn it on: what else happens to their own work
 * is on the board when they look, and a notification they did not ask for is noise. An agent
 * account is told of what asks something of it, a task to begin, a task up for its verdict or
 * back from one, a comment, one that names it on whatever task (ADR-0338), a decision that waits
 * for it, an answer to one it raised, what a plugin has to say to it, a project it was put in:
 * nobody attends an agent account, so that what it is not told of it does not learn of. An
 * account that administers is told of who is in as every administrator is: it may be the only
 * one (ADR-0180), and what it cannot do itself, a grant at Google's own page, it asks a person
 * for. Of the notes on the skills it keeps its round wakes it (ADR-0262), and a notification
 * tells one that has no runner at this console (ADR-0394).
 */
export const NOTIFICATION_DEFAULTS: Readonly<Record<"person" | "agent", NotificationKinds>> = {
  person: kinds([
    "review",
    "mentioned",
    "decision",
    "agent",
    "plugin",
    "added",
    "skills",
    "workspace",
    "joined",
  ]),
  agent: kinds([
    "ready",
    "review",
    "mentioned",
    "commented",
    "decision",
    "answered",
    "agent",
    "plugin",
    "added",
    "skills",
    "workspace",
    "joined",
  ]),
};

/** What a member chose, as it is kept: only what they chose, so that what they did not follows the defaults. */
export interface ChosenNotifications {
  readonly kinds?: Readonly<Partial<Record<NotificationKind, boolean>>> | undefined;
  /** The projects they are told nothing of, by their ids. */
  readonly projectsOff?: readonly string[] | undefined;
  /** Whether they are told of what an agent of their own did as them. */
  readonly ownAgents?: boolean | undefined;
}

/** What a member is told of: their choices over the defaults of what they are. */
export interface NotificationSettings {
  readonly kinds: NotificationKinds;
  readonly projectsOff: readonly string[];
  readonly ownAgents: boolean;
}

/** A member's settings from what they chose, `null` or nothing for a member who chose nothing. */
export function notificationSettingsOf(
  member: "person" | "agent",
  chosen: ChosenNotifications | null | undefined,
): NotificationSettings {
  const defaults = NOTIFICATION_DEFAULTS[member];
  return {
    kinds: Object.fromEntries(
      NOTIFICATION_KINDS.map((kind) => {
        const said = chosen?.kinds?.[kind];
        return [kind, typeof said === "boolean" ? said : defaults[kind]];
      }),
    ) as Record<NotificationKind, boolean>,
    projectsOff: [...(chosen?.projectsOff ?? [])],
    ownAgents: chosen?.ownAgents === true,
  };
}

/**
 * The kinds a task goes on telling a member under by what they are to it: its owner of where
 * it goes and of what is said and changed on it, whoever is at work on it of its being ready
 * and of the same, either of its review, and its reviewer (ADR-0215) of its review alone.
 * Being given a task (`assigned`) is said once, when it is given, and being named in a comment
 * (`mentioned`) is said to whoever is named, whatever they are to the task: neither is what a
 * task still tells. Held equal to the worker's rules by its test (`apps/console`,
 * `notifications.int.test.ts`).
 */
export const TASK_KINDS_OF: Readonly<
  Record<"owner" | "worker" | "reviewer", readonly NotificationKind[]>
> = {
  owner: ["review", "moved", "changed", "commented", "archived"],
  worker: ["review", "ready", "changed", "commented", "archived"],
  reviewer: ["review"],
};

/**
 * Whether a task tells a member anything where they chose nothing of it: they own it, are at
 * work on it or are named its reviewer, have one of the kinds on that it tells such a member
 * under, and did not turn its project off. It is what a task's bell shows before anyone
 * touched it.
 */
export function taskToldByDefault(input: {
  readonly settings: NotificationSettings;
  readonly owner: boolean;
  readonly worker: boolean;
  /** Whether the task names them its reviewer (ADR-0215); nobody's where left out. */
  readonly reviewer?: boolean | undefined;
  readonly projectId: string;
}): boolean {
  const { settings } = input;
  if (settings.projectsOff.includes(input.projectId)) {
    return false;
  }
  const on = (kinds: readonly NotificationKind[]): boolean =>
    kinds.some((kind) => settings.kinds[kind]);
  return (
    (input.owner && on(TASK_KINDS_OF.owner)) ||
    (input.worker && on(TASK_KINDS_OF.worker)) ||
    (input.reviewer === true && on(TASK_KINDS_OF.reviewer))
  );
}

/** Whether a task tells a member anything, by what they chose of it over what their settings say. */
export const taskTold = (chosen: TaskFollowState | undefined, usual: boolean): boolean =>
  chosen === undefined ? usual : chosen === "following";

/**
 * What is kept when a member turns a task's notifications on or off: nothing where that is
 * what their settings say already, so that a task turned off and on again is told as before,
 * by their kinds; `following` where they turn on a task their settings would be silent of,
 * which then tells them of everything on it, since no kind of theirs would; `muted` where
 * they turn off one their settings would tell them of.
 */
export const taskFollowToKeep = (on: boolean, usual: boolean): TaskFollowState | undefined =>
  on === usual ? undefined : on ? "following" : "muted";

/**
 * The kind an event is told to one member under, or nothing where they are told nothing of it.
 * `candidates` are the kinds the event is to the member by what they are to the thing, the one
 * that says most first: a task made ready that they are at work on is `ready` before it is
 * `assigned`.
 *
 * - A task whose notifications they turned off (`muted`) tells them none of its news, whatever
 *   they are to it. A comment that names them still does (ADR-0338), as their settings have it:
 *   what they turned off is the task, and not being called.
 * - A task whose notifications they turned on themselves (`following`) tells them everything,
 *   under the first kind, whatever their settings: it is the member saying so of that one task.
 * - Otherwise they are told under the first kind they have on, and of nothing in a project
 *   they turned off.
 *
 * `follow` is theirs of the task the event is of; nothing for an event of no task.
 */
export function notificationKindFor(input: {
  readonly candidates: readonly NotificationKind[];
  readonly settings: NotificationSettings;
  readonly follow: TaskFollowState | undefined;
  /** The project the event is of, by its id; nothing for an event of the workspace itself. */
  readonly projectId: string | undefined;
}): NotificationKind | undefined {
  const { settings, follow } = input;
  const candidates =
    follow === "muted" ? input.candidates.filter((kind) => kind === "mentioned") : input.candidates;
  if (follow === "following") {
    return candidates[0];
  }
  if (input.projectId !== undefined && settings.projectsOff.includes(input.projectId)) {
    return undefined;
  }
  return candidates.find((kind) => settings.kinds[kind]);
}

/**
 * Whether what an agent account is told under a kind waits (ADR-0214): it is put on the
 * account's record as a signal that begins no turn, and read with whatever wakes the account
 * next. A turn reads the account's whole conversation again, so one is begun only by what asks
 * something of the account; the rest is news, true when it is read and as true an hour later.
 *
 * - `ready`, `mentioned`, `commented`, `decision` and `answered` ask: work to begin, words to
 *   read and maybe answer, a question that waits, the answer to one the account waits on. But
 *   where `ready` says that the console ended the member's own run on the task, not heard from
 *   (`asksNothing`), it is news (ADR-0299): the member knows the work, and a turn begun for it
 *   would take the task, fall silent and be begun again, every twelve hours.
 * - `review` asks: a verdict to give, or work that came back. But where the task came out of
 *   review with nothing left for the member to do (`asksNothing`), passed or dropped, or back
 *   to work that is another's, it is news.
 * - Whatever the kind, what is told with words that name the member (`named`) asks (ADR-0338).
 * - `moved`, `changed` and `archived` are news of a task the account goes on with or is done with.
 *   But a move that ends the work on a task the account follows on purpose and is nothing else
 *   to (`ends`: up for review, done or dropped) asks: the end is what it followed the task for
 *   (ADR-0234).
 * - `assigned` is news but where the task is also the account's to begin now (`toBegin`): told
 *   so to whoever has `ready` off.
 * - `agent` asks, but where it says what the account under one will get over by itself
 *   (`asksNothing`): it runs again, or stopped at a limit its runner waits out.
 * - `plugin` asks where the notice names a command to see to it with, and is news where it is
 *   only read (`asksNothing`).
 * - `workspace` asks, but where it says that a directory is read again, or that the workspace
 *   holds nearly as much of a thing as it may (`asksNothing`): the refusal at the bound itself
 *   is told to whoever adds.
 * - `joined` is news: whoever came in is there when the account next looks.
 * - `added` is news (ADR-0348): the project is there to work in when the account next looks,
 *   and whatever is given to it there is told by itself.
 *
 * A person's notification is the same whichever: nothing wakes a person.
 */
export function notificationWaits(
  kind: NotificationKind,
  of: {
    readonly toBegin?: boolean | undefined;
    readonly asksNothing?: boolean | undefined;
    readonly ends?: boolean | undefined;
    readonly named?: boolean | undefined;
  } = {},
): boolean {
  if (of.named === true) {
    return false;
  }
  switch (kind) {
    case "moved":
      return of.ends !== true;
    case "changed":
    case "archived":
    case "added":
    case "joined":
      return true;
    case "assigned":
      return of.toBegin !== true;
    case "ready":
    case "review":
    case "agent":
    case "plugin":
    case "workspace":
      return of.asksNothing === true;
    default:
      return false;
  }
}

/**
 * The moment from which a member's list shows what is new, kept from one opening of it to the
 * next until its rows were shown: the moment the first of them read something at. An opening
 * whose answer never arrived, the list closed and opened again before it or the listing
 * failed, read the notifications all the same, so that the next opening reads nothing and
 * would show nothing as new: what it shows as new is what was read at the kept moment on.
 */
export const unseenSince = (
  kept: string | undefined,
  read: { readonly read: number; readonly at: string },
): string | undefined => kept ?? (read.read > 0 ? read.at : undefined);

/** How many notifications a listing answers at once, and at most. */
export const NOTIFICATIONS_PAGE = 50;
export const MAX_NOTIFICATIONS_PAGE = 200;
/** How many notifications one request marks as read by their ids. */
export const MAX_NOTIFICATIONS_READ = 200;
/** How many projects a member may turn off. */
export const MAX_NOTIFICATION_PROJECTS_OFF = 200;
/** For how many days a notification is kept (the record is the feed's; this is the member's list of it). */
export const NOTIFICATIONS_KEPT_DAYS = 90;
