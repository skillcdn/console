import type { NoticeOf } from "../own-notices.js";
import type { SignInFailure } from "../routes.js";
import type {
  CategoryColor,
  GoalState,
  MembershipSource,
  PackConnectEnding,
  PeopleVisibility,
  PersonRole,
  PersonStatus,
  ProjectRole,
  ProjectVisibility,
  ProviderKey,
  RunStatus,
  SignInEnd,
  SkillsStatus,
  TaskPriority,
  TaskState,
  WeekStart,
} from "../vocabulary.js";

// Every word the default console shows, in English: the source of the keys every other pack
// carries (ADR-0012). Sentences with parts are functions of their parts, so that another
// language orders them its own way. Nothing here is HTML: the components place the words.

/** How many of something, said in words: the count and the noun, one or many. */
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

/** What the feed says after a name, as a sentence of its own: a notice of what the feed tells too keeps no second one. */
const asTheFeed = ({ who, said }: NoticeOf): string => `${who} ${said}.`;

/**
 * What no removal reaches, a member's (ADR-0352) or that of someone outside (ADR-0357): one list
 * for both rows of the page of what is kept, in the order of the specification's ("What no
 * removal reaches" in docs/specs/rest/erasing-a-member.md). `first` is what one of the two
 * leaves besides.
 */
const notReached = (first: string): string =>
  `Not reached: ${first}the months of a transcript that were moved out of the console's database, the backups and copies whoever runs this console keeps, the console's log, and what lies outside the console: the agent's own machine, the messenger and the model's provider. Where a backup is put back, what was removed since is there again until it is removed once more.`;

export const en = {
  tag: "en",
  label: "English",

  vocabulary: {
    /** The states of a plugin (docs/specs/plugins/host-and-lifecycle.md, "Lifecycle"). */
    pluginState: {
      installed: "Installed",
      enabled: "Enabled",
      needs_consent: "Needs consent",
      disabled: "Disabled",
      failed: "Failed",
      orphaned: "Orphaned",
    } as Record<string, string>,
    state: {
      idea: "Idea",
      ready: "Ready",
      in_progress: "In progress",
      in_review: "In review",
      done: "Done",
      dropped: "Dropped",
    } satisfies Record<TaskState, string>,
    priority: {
      low: "Low",
      normal: "Normal",
      high: "High",
      urgent: "Urgent",
    } satisfies Record<TaskPriority, string>,
    role: { admin: "Administrator", member: "Member" } satisfies Record<PersonRole, string>,
    status: { active: "Active", deactivated: "Deactivated" } satisfies Record<PersonStatus, string>,
    projectRole: { owner: "Owner", member: "Member" } satisfies Record<ProjectRole, string>,
    visibility: {
      workspace: "Open: everyone of the workspace",
      private: "Private: only those listed",
    } satisfies Record<ProjectVisibility, string>,
    peopleVisibility: {
      everyone: "Everyone of the workspace",
      shared_projects: "Only the people one shares a project with",
    } satisfies Record<PeopleVisibility, string>,
    weekStart: {
      auto: "System default",
      monday: "Monday",
      sunday: "Sunday",
    } satisfies Record<WeekStart, string>,
    runStatus: {
      running: "Open",
      waiting: "Waiting for a decision",
      finished: "Finished",
      failed: "Failed",
      abandoned: "Abandoned",
    } satisfies Record<RunStatus, string>,
    goalState: {
      planned: "Planned",
      active: "Active",
      done: "Reached",
      dropped: "Dropped",
    } satisfies Record<GoalState, string>,
    categoryColor: {
      gray: "Gray",
      blue: "Blue",
      green: "Green",
      orange: "Orange",
      pink: "Pink",
      purple: "Purple",
      teal: "Teal",
      yellow: "Yellow",
    } satisfies Record<CategoryColor, string>,
  },

  common: {
    cancel: "Cancel",
    save: "Save",
    remove: "Remove",
    /** Asked before a secret goes, an agent account's or a plugin's. */
    removeSecretAsk: (name: string) =>
      `Remove ${name}? The console keeps no copy of its value. Whoever needs it again has to put it in again.`,
    change: "Change",
    edit: "Edit",
    done: "Done",
    /** In a figure's place, where there is one to know and nobody said it (ADR-0391): never a zero and never nothing. */
    notKnown: "Not known",
    /** Said right under the key of a new project, team or category that will not do. */
    key: {
      problem: "Lowercase letters, digits and hyphens, with a letter or a digit first and last.",
      reserved: "The console uses this word itself. Choose another.",
    },
    loading: "Loading",
    tryAgain: "Try again",
    somethingWentWrong: "Something went wrong. Try again.",
    /** What a text was refused for: a character nobody sees, by its code point, and where it is, counted from one, in the field `fields` names, if any. */
    unseenCharacter: (codePoint: string, line: number, at: number, field: string | undefined) =>
      `There is a character that does not show (${codePoint}) ${field === undefined ? "" : `in ${field}, `}at character ${at}${line === 1 ? "" : ` of line ${line}`}. Remove it and try again.`,
    /** Why the console ended what ran of a plugin, within `pluginEnded` here and that of the feed. */
    pluginEnd: {
      memory: (mb: number | undefined) =>
        mb === undefined
          ? "it held more memory than it may"
          : `it held more than the ${mb} MB of memory it may`,
      time: (seconds: number | undefined) =>
        seconds === undefined
          ? "a call ran past its time"
          : seconds < 120
            ? `a call ran past its ${seconds} seconds`
            : `a call ran past its ${Math.round(seconds / 60)} minutes`,
      stray: (seconds: number | undefined) =>
        seconds === undefined
          ? "it worked on with nothing to answer"
          : `it worked on for ${seconds} seconds with nothing to answer`,
      itself: "it crashed or stopped by itself",
    },
    pluginEnded: (why: string) =>
      `The plugin was ended: ${why}. If this goes on, tell whoever makes the plugin.`,
    /** Of the last administrator, who stays: who is named one too and never signed in, by handle or login. */
    administratorsWaiting: (names: readonly string[]) =>
      `The workspace needs an administrator who has signed in. ${names.join(", ")} never did.`,
    /** What a page calls a field people write, by its path in what is sent, within the sentence above. */
    fields: {
      title: "the title",
      jobTitle: "the job title",
      body: "the text",
      text: "the text",
      words: "the comment",
      question: "the question",
      option: (n: number) => `option ${n}`,
      own: "the answer",
      note: "the note",
      outcome: "what followed",
      name: "the name",
      description: "the description",
      "file.name": "the name of the file",
      "link.label": "the name of a link",
      "link.url": "a link",
    },
    couldNotReach: "The console could not be reached",
    loadingWorkspace: "Loading the workspace",
    loadingProject: "Loading the project",
    /** Over a page whose session ended elsewhere: the page stays, so that what was typed can be copied. */
    signedOut: {
      title: "You are signed out",
      body: "Nothing more can be saved from this page. Copy what you were writing, then sign in again.",
      signIn: "Sign in",
      /** The same in the page's head on a phone, where the words over the page are scrolled past. */
      mark: "Signed out",
    },
    /** In the page's head, once the console moved to another version than the page was opened on. */
    newVersion: {
      mark: "New version",
      title: "The console has a new version",
      body: "This page is still the version before. Save or copy what you are writing, then open the new one.",
      open: "Open the new version",
    },
    /** Said in the place of a page that broke as it was drawn; `first` where nothing is left around it. */
    notShown: {
      title: "This page could not be shown",
      body: "Something on it could not be drawn. What is kept has not changed. Load it again, and if this comes back, tell whoever runs this console.",
      again: "Load it again",
      first: "Go to the front page",
    },
    nothingHere: {
      title: "There is nothing at this address",
      body: "The link may be wrong, or what it led to is gone.",
    },
    noSuchProject: {
      title: "No such project",
      body: "It may not exist, or it is not yours to see. The projects you may work in are on the front page.",
    },
    /** In a project's place, where a read of it failed: which says nothing of whether there is one. */
    couldNotReadProject: "The project could not be read.",
    notWithToken: {
      title: "Done on the console's own pages",
      body: "This console holds a token, which acts as you on the board, configuring included. Agents are connected, and tokens made and removed, on the organization's console, signed in.",
    },
    you: "(you)",
    nobody: "Nobody",
    nothing: "Nothing",
    language: "Language",
    copy: "Copy",
    copied: "Copied",
    /** Around what is pressed on another page, by its labels there: before them or after them, as a language has it. */
    press: { before: "Press", after: "" },
    /** A secret that is covered, seen at a press, and covered again. */
    uncover: "Show",
    cover: "Hide",
    /** A place where a client was, its parts given from the smallest (a city) to the largest (a country). */
    place: (smallToLarge: readonly string[]) => smallToLarge.join(", "),
    showMore: (n: number, of: number) => `Show ${n} more of ${of}`,
    /** The same where the console counted no further than a limit: `of` or more are left. */
    showMoreOfAtLeast: (n: number, of: number) => `Show ${n} more of ${of}+`,
    /** The way to more where there is more and how much is not known. */
    more: "Show more",
    pager: {
      label: "Pages",
      previous: "Previous page",
      next: "Next page",
      range: (from: number, to: number, of: number) => `${from}-${to} of ${of}`,
    },
    picker: {
      nothingFound: "Nothing matches",
      searching: "Searching",
    },
  },

  /**
   * What a failure says, by the code the server answers with. The server's own message is English
   * and for programs; the pages read the code here, and a test holds every code the server can
   * answer to having its words.
   */
  errors: {
    internal: "Something went wrong on the console. Try again later.",
    invalid_response: "The console gave an answer that could not be read.",
    network: "The console could not be reached.",
    no_project: "This page is on no project.",
    not_found: "There is nothing at this address.",
    "auth.another_person": "Another account is signed in on this browser now. Nothing was saved.",
    "auth.deactivated": "This account has been deactivated.",
    "auth.forbidden": "You don't have permission to do this.",
    "auth.forbidden_origin": "This request must come from the console's own pages.",
    "auth.invalid_token": "The token is not valid. It may have expired or been removed.",
    "auth.not_admitted": "This account has not been added to the console. Ask an administrator.",
    "auth.required": "Sign in to continue.",
    "auth.session_required": "This can only be done signed in on the console's own pages.",
    "category.in_use": "Tasks or goals use this category. Move them to another one first.",
    "category.key_taken": "A category with this key already exists.",
    "category.not_found": "The category was not found.",
    "category.too_many": "The workspace has as many categories as it can hold.",
    "client.outdated": "This command is too old for the console. Update it.",
    "client.too_new": "This command is too new for the console.",
    "comment.empty": "Write something or attach a file.",
    "comment.too_many": "The task has as many comments as it can hold.",
    "comment.too_many_files": "The comment has too many files.",
    "connect.agent_account_only":
      "This command asks to sign in as an agent account itself. Open this page signed in as that account. To connect an agent of your own, run the command again without --self.",
    "connect.approved": "This connection has already been approved.",
    "connect.not_found": "No connection is waiting under this code.",
    "connect.too_many":
      "Too many of the connections you approved are not finished yet. Try again in a few minutes.",
    "credentials.unavailable": "The console's credentials could not be read. Try again later.",
    "decision.answered": "This decision has already been answered.",
    "decision.changed_meanwhile":
      "The question was changed after you read it. Read it again, then answer.",
    "decision.invalid_decider": "The person named to decide can't work in this project.",
    "decision.invalid_run": "The run is not the asker's, or it has ended.",
    "decision.invalid_task": "The task is not in this project.",
    "decision.for_supervisors":
      "Only a supervisor of the agent account that asked, or someone they named, can answer this.",
    "decision.not_yours_to_relay":
      "Only the agent account that asked can say whose answer it was given.",
    "decision.no_such_option": "That option is not one of the decision's.",
    "decision.not_found": "The decision was not found.",
    "decision.too_many": "The project has as many decisions as it can hold.",
    "decision.too_many_deciders": "Too many people were named to decide.",
    "decision.plugin_addressed": "A plugin raised this decision, and says itself who decides it.",
    "decision.too_many_files": "The decision has too many files.",
    "document.archived": "This page is archived.",
    "document.conflict":
      "The page changed while you were writing. Load it again and redo your change.",
    "document.invalid_path": "That is not a path a page can have.",
    "document.not_found": "The page was not found.",
    "document.too_many": "The project has as many pages as it can hold.",
    "document.too_many_files": "The page has as many files as it can hold.",
    "document.too_many_versions": "The page has as many versions as it can hold.",
    "document.version_not_found": "The page has no such version.",
    "feed.too_many": "Too many live views are open. Close a tab and try again.",
    "feed.unsettled": "The feed cannot be read yet. Try again in a moment.",
    "file.not_found": "The file was not found.",
    "file.not_served": "This file is not served.",
    "file.not_text": "This file can't be read as text.",
    "file.store_unavailable": "Files can't be reached right now. Try again later.",
    "file.too_large": "The file is too large.",
    "file.unreadable_picture":
      "This picture can't be read to its end. Save it again as a picture and send that.",
    "goal.invalid_category": "The category is not one of the workspace's.",
    "goal.invalid_dates": "The target day is before the start.",
    "goal.not_found": "The goal was not found.",
    "goal.too_many": "The project has as many goals as it can hold.",
    "index.failed": "The pack could not be read.",
    "index.indexing": "The pack is still being read. Try again in a moment.",
    "listing.exists": "This login has already been added, or is already a member.",
    "listing.not_found": "This login is not on the list.",
    "listing.unknown_host": "Nobody signs in through that provider here.",
    "member.exists": "This person is already in the project.",
    "member.invalid_person": "This person is not in the workspace.",
    "member.not_found": "This person is not in the project.",
    "member.open_project": "The project is open to the workspace, so everyone is already a member.",
    "mount.ref_not_found": "That version of the pack was not found.",
    "mount.repo_not_found": "The pack was not found.",
    "person.email_taken": "That address is another person's in this workspace.",
    "team.not_found": "The team was not found.",
    "team.name_taken": "A team of that name is there already.",
    "team.key_taken": "A team or a project of that key is there already.",
    "team.too_many": "The workspace holds as many teams as one may.",
    "team.invalid_member": "Only an active person of the workspace is put in a team.",
    "team.not_a_member": "The person is not in the team.",
    "person.invalid_manager":
      "A manager must be another active person, and not one of this person's own team.",
    "person.last_admin": "The workspace needs at least one administrator.",
    "person.still_in": "They are still in. Deactivate them first, then erase.",
    "outsider.is_member": "That account is a member's. Erase the member instead.",
    "outsider.is_place": "That ID is a conversation's. Give the account ID of whoever wrote.",
    "person.manager_required":
      "An agent account always has a manager. Name another; the manager is never taken away.",
    "agent.too_many_accounts": "The account records as many accounts held elsewhere as one may.",
    "agent.too_many_listens":
      "The account leaves as many conversations out of what is gathered for it as it may. It puts one back first.",
    "agent.too_many_writers":
      "The account said how it takes as many writers as it may. It takes its word of one back first.",
    "agent.setting_own": "Which secrets a session is handed is the account's own to say.",
    "agent.setting_supervised":
      "What bounds cost, and where the account runs, is for a supervisor of the account to say.",
    "agent.settings_changed":
      "The settings were changed since they were read. See how they are now, and make the change again.",
    "agent.settings_too_large": "An account's settings name a few things: these are too many.",
    "agent.no_hosting":
      "This console runs no agent account itself. Whoever operates it can start the role that does; until then the account runs on a machine.",
    "agent.no_move": "Nobody asks the account to move now, or it moved already.",
    "agent.sign_in_not_begun":
      "No sign-in that you began waits for a code. Begin one again on the account's page.",
    "agent.sign_in_not_linked": "No sign-in of that product is linked for this account.",
    "agent.sign_in_unread":
      "That is not a sign-in of the product. Make a new one for this agent on a machine, as the account's page shows, and bring all of the file it leaves.",
    "agent.environment_not_found":
      "The account is signed in at no such environment: it was ended, or its day has passed.",
    "agent.too_many_environments":
      "The account is signed in at as many environments as it may be. End one that is not used.",
    "setup.not_found":
      "No setup has that code: it was never made, its day has passed, or the account's command has signed in already.",
    "secret.not_found": "The account keeps no secret of that name.",
    "secret.too_many": "The account keeps as many secrets as one may.",
    "secret.too_large": "A secret's value is at most 8 KiB.",
    "secret.unreadable":
      "The value cannot be opened with this deployment's key. Whoever has it sets it again.",
    "secret.own_session":
      "The secret store is read by the account itself, signed in, not with a token it made.",
    "secret.exists":
      "The account keeps a secret of that name already. It takes the offer under another name, or in its place where it says so.",
    "secret.in_words":
      "This holds a secret of the agent's or a sign-in, so nothing was saved or sent. Take it out and try again.",
    "secret.offer_not_found": "No such offer waits for the account.",
    "secret.too_many_offers":
      "As many offers wait for the account as may. One is taken, left or runs out first.",
    "secret.offer_own": "An account sets a secret of its own itself.",
    "secret.approval_elsewhere": "The secret is for another address than the one to approve.",
    "secret.approval_not_found": "That approval was revoked already.",
    "secret.too_many_approvals":
      "The account has as many approved sign-ins as one may. Revoke one first.",
    "agent.own_command":
      "This is asked by the account itself: its runner, on the command signed in as the account.",
    "signal.not_offered": "The model or the effort is none of those the agent's product offers.",
    "transcript.away": "The month the session is kept under is put away.",
    "transcript.event_not_found": "The event was not found.",
    "transcript.gap": "The events of a session are numbered one after another.",
    "transcript.out_of_order": "The events of a batch are numbered in order, none twice.",
    "transcript.session_not_found": "The session was not found.",
    "transcript.session_over": "The session is over: nothing more is added to it.",
    "transcript.too_fast": "The session hands in pictures faster than it may.",
    "transcript.too_many": "The session took as many events within the hour as one may.",
    "transcript.too_many_sessions": "The account began as many sessions within the hour as it may.",
    "signal.too_many": "The account's runner raised as many wakes within the hour as it may.",
    "agent.too_many_reports":
      "The account's session reported as many turns within the hour as it may.",
    "wake.too_many": "The account keeps as many wakes for later as it may.",
    "wake.comes_again": "A wake that comes again has that name.",
    "agent.stopped":
      "A supervisor stopped the agent: it begins no conversation for itself until a supervisor starts it again.",
    "wake.not_found": "The account keeps no wake of that name.",
    "transcript.unknown_file": "An event names a picture that was not handed in to its session.",
    "agent.not_found": "The agent account was not found.",
    "agent.handle_taken": "Another agent account has this handle.",
    "agent.exists": "This login is an agent account already.",
    "agent.login_is_member":
      "A member signs in with this login already. Nothing was changed: write the login of the agent's own account, or say that this member is to become the agent account.",
    "agent.invalid_manager":
      "A manager must be another active member, and not one who reports to this account.",
    "agent.login_taken": "Another member signs in with that login already. Name another.",
    "agent.has_login": "This agent account has a login already, and it stays as it is.",
    "agent.no_login": "This agent account has no login yet, and a machine signs in with one.",
    "agent.unknown_host": "Nobody signs in through that provider here.",
    "note.closed": "The note is closed already.",
    "note.not_found": "The note was not found.",
    "note.too_many":
      "You have as many notes open on the skills as one may, or left as many within the hour. Whoever keeps the skills closes some first, and an hour passes by itself.",
    "person.not_found": "The person was not found.",
    "person.of_organization": "The organization decides who is in. This can't be changed here.",
    "picture.refused": "This picture can't be shown.",
    "picture.unavailable": "The picture could not be fetched. Try again later.",
    "plugin.conflict": "This has already been done, or something changed in the meantime.",
    "plugin.disabled": "The plugin is off.",
    "plugin.failed": "The plugin ran into a problem.",
    "plugin.forbidden": "The plugin can't do this.",
    "plugin.invalid_args": "Check what you entered and try again.",
    "plugin.needs_consent": "An administrator must first agree to what the plugin asks.",
    "plugin.not_found": "The plugin was not found.",
    "plugin.rate_limited": "The plugin is sending too many requests. Try again in a moment.",
    "plugin.required_by": "Another plugin needs this one. Turn that one off first.",
    "plugin.requires": "This plugin needs another plugin that is not on.",
    "plugin.secret_unset": "A secret the plugin needs is not set, or has expired.",
    "plugin.timeout": "The plugin took too long to answer.",
    "plugin.too_many": "The plugin has reached a limit.",
    "plugin.unavailable": "The plugin can't be reached right now.",
    "project.archived":
      "This project is archived, so nothing can be written in it until an administrator restores it.",
    "project.invalid_address": "That is not the address of a pack.",
    "project.invalid_icon": "That file can't be used as the project's image.",
    "project.key_taken": "A project or a team with this key already exists.",
    "project.no_icon": "The project has no image.",
    "project.not_found": "The project was not found.",
    "project.pack_connect_refused": "SkillCDN refused the connection.",
    "project.pack_token_refused": "SkillCDN doesn't serve the pack to this token.",
    "project.too_many":
      "The workspace has as many projects as it can hold, those put away counted. Only whoever runs the console can make room for more.",
    "project.too_many_bytes":
      "The project's files have used up the room it has. Leave a link to the file instead.",
    "request.invalid": "Check what you entered and try again.",
    "request.limited": "Too many requests in a short time. Try again in a moment.",
    "request.too_large": "That is too large to send.",
    "request.too_slow": "That took too long to read. Ask for less at once, or try again shortly.",
    "run.not_found": "The run was not found.",
    "run.not_yours": "This run is another person's.",
    "run.over": "This run has ended.",
    "run.task_closed": "The task is done or dropped.",
    "run.task_not_found": "The task is not in this project.",
    "run.too_many": "The task has been taken as many times as it can be.",
    "run.too_many_artifacts": "The run has as many results as it can hold.",
    "run.too_many_reports": "The run has as many reports as it can hold.",
    "skills.unavailable": "SkillCDN could not be reached. Try again later.",
    "task.invalid_category": "The category is not one of the workspace's.",
    "task.invalid_dates": "The due day is before the start.",
    "task.invalid_goal": "The goal is not in this project.",
    "task.invalid_parent": "The parent is not a task of this project, or would make a loop.",
    "task.invalid_reviewer": "A reviewer must be someone who can work in the project.",
    "task.invalid_worker": "A worker must be someone who can work in the project.",
    "task.not_found": "The task was not found.",
    "task.not_in_review": "The task is not up for review.",
    "task.too_many": "The project has as many tasks as it can hold.",
    "token.expiry_at_most": "A token can't last that many days here.",
    "token.not_found": "The token was not found.",
    "session.not_found": "The session was not found.",
    "invitation.label_invalid":
      "Lowercase letters, digits and hyphens, with a letter or a digit first and last.",
    "invitation.label_taken": "That address is taken. Choose another.",
    "invitation.name_invalid": "A name is 1 to 100 characters.",
    "invitation.no_address": "Addresses for new workspaces are not set up in this deployment yet.",
    "invitation.no_room":
      "There is no room for another workspace here now. Tell whoever invited you.",
    "invitation.not_now": "The workspace could not be made now. Try again in a minute.",
    "invitation.not_open":
      "Nothing was changed: this invitation was used or taken back already. The list says which, an older one behind “Show more”.",
    "invitation.too_many": "Too many invitations were tried. Wait a minute, and try again.",
    "invitation.unknown": "This invitation is over, was used, or is for another account.",
    "visitor.required": "Sign in to continue.",
    "operator.required": "Sign in as an operator to continue.",
    "sign_in.expired": "The sign-in took too long or was finished in another browser. Try again.",
    "token.too_many": "You have as many tokens as you can hold. Remove one first.",
    "workspace.administrator_refused":
      "They could not be named from here. An administrator of the workspace can do it on its People page.",
    "workspace.another_under_way":
      "Another workspace is being made or deleted. Try again in a minute or two.",
    "workspace.being_opened": "It is being opened already. Look at it again in a moment.",
    "workspace.bound_invalid": "A limit is a whole number, nought or more.",
    "workspace.changed_meanwhile": "It was changed meanwhile. Look at it again first.",
    "workspace.closed":
      "This workspace is closed. Ask whoever runs the console to have it opened again.",
    "workspace.end_of_nothing": "An end needs a limit of the workspace's own.",
    "workspace.end_past": "That day is over. Choose a later one.",
    "workspace.host_front": "That is this deployment's own address. Choose another.",
    "workspace.host_invalid": "Give one address, as team.example.com, without a port.",
    "workspace.host_needed": "Give the workspace an address.",
    "workspace.host_taken": "Another workspace has that address.",
    "workspace.keeper_not_found": "Nobody who is in has that id: the skills are kept by a member.",
    "workspace.login_git_host_only":
      "People sign in here at the git host alone. Give a login there.",
    "workspace.login_google_only": "People sign in here with Google alone. Give an address there.",
    "workspace.login_invalid": "A login at the git host, or a whole email address at Google.",
    "workspace.not_made": "The workspace could not be begun. The deployment's log says why.",
    "workspace.not_served": "Nothing can be changed in it while it is not served.",
    "workspace.pack_connect_refused": "SkillCDN refused the connection.",
    "workspace.identity_unavailable":
      "Nobody signs in to this console through that service: the identity service is one people sign in through here.",
    "workspace.pack_token_refused": "SkillCDN doesn't serve the pack to this token.",
    "workspace.set_unknown": "The deployment names no such set of limits.",
    "workspace.slug_invalid":
      "A short name is lowercase letters, digits and hyphens, forty at most, with a letter or a digit first and last.",
    "workspace.slug_taken": "Another workspace has that short name.",
    "workspace.suspended":
      "This workspace is suspended: it can be read, and nothing in it can be changed.",
    "workspace.too_many_agents":
      "The workspace has as many agent accounts as it can hold. Once an administrator deactivates one, there is room for another.",
    "workspace.too_many_bytes":
      "The workspace's files have used up the room it has. Leave a link to the file instead, and tell an administrator.",
    "workspace.too_many_people":
      "The workspace has as many people as it can hold. Once an administrator deactivates someone, there is room for another.",
    "workspace.too_many_plugins":
      "The workspace has as many plugins on as it can hold. Turn one off first.",
    "workspace.unavailable": "This workspace cannot be reached for now. Try again shortly.",
  },
  nav: {
    projects: "Projects",
    work: "My work",
    myDecisions: "My decisions",
    people: "People",
    agents: "Agents",
    board: "Board",
    roadmap: "Roadmap",
    calendar: "Calendar",
    docs: "Docs",
    decisions: "Decisions",
    feed: "Feed",
    skills: "Skills",
    members: "Members",
    settings: "Settings",
    plugins: "Plugins",
    /**
     * The groups of tabs the console knows (docs/specs/plugins/tabs-widgets-and-look.md, "Tabs,
     * sub-tabs and addresses").
     */
    pluginGroups: {
      people: "People",
      customers: "Customers",
      money: "Money",
      operations: "Operations",
      marketing: "Marketing",
      engineering: "Engineering",
      reports: "Reports",
    } as Record<string, string>,
  },

  plugins: {
    frame: (name: string) => `${name}, a plugin's page`,
    noPage: {
      title: "Nothing here",
      body: "This plugin has no page you may see, or it is not on this project.",
    },
    settings: {
      title: "Plugins",
      empty: {
        title: "No plugins",
        body: "None is installed. Whoever runs the console installs them: ask them for the one you need.",
      },
      none: "Plugins cannot be installed yet: whoever runs the console names no directory for them.",
      about: "About",
      problems: "Why it cannot run",
      problemsRunning: "Problems",
      hasProblems: "Problem",
      nothing: "None",
      capabilities: "Capabilities",
      required: "Required",
      requiredHint: "The plugin can't work without these, so they stay on.",
      optional: "Optional",
      optionalHint: "Turn on what you want it to use. You can change this later.",
      newCapability: "New",
      board: "Board project",
      boardHint: "Where its decisions, tasks and pages go.",
      boardNone: "None",
      boardCreate: "A new project",
      boardChoose: "An existing project",
      boardKey: "Key",
      boardName: "Name",
      boardDescription: "Description",
      projects: "Projects",
      projectsAll: "Every project",
      projectsSome: "Some projects",
      settingsForm: "Settings",
      /** Over the plugin, where it could not be read again after a change the console took. */
      unread: "The change was made, and the plugin could not be read again since.",
      secretSet: (when: string) => `Set ${when}`,
      secretSealedFrom: (host: string, when: string) => `Received from ${host} ${when}`,
      secretExpires: (when: string) => `expires ${when}`,
      secretExpired: (when: string) => `expired ${when}`,
      secretHosts: (hosts: string) => `Sent to ${hosts} only.`,
      secretUnset: "Not set",
      secretNew: "New value",
      /** A secret kept per key (ADR-0111): how many keys hold a value, of how many it may keep. */
      secretKeys: (count: number, max: number) => `${count} of ${max} keys hold a value.`,
      secretKeysNone: "No key holds a value yet.",
      secretKeyNew: "Key",
      secretKeyRemove: (key: string) => `Remove the value under ${key}`,
      enable: "Enable",
      disable: "Disable",
      roles: "Roles",
      rolesNone: "No roles: every member may use it.",
      roleDefault: "Default",
      everyMember: "Every member",
      roleManagers: "Reporting line",
      whoeverManages: "Whoever someone reports to",
      grantEveryone: "Everyone",
      grantMembersOf: (project: string) => `Members of ${project}`,
      grantPeople: "People",
      grantProjects: "Members of a project",
      grantWhom: "Grant to…",
      grantPlugins: "Plugins",
      grantTeams: "Teams",
      grantTeam: (team: string) => `The team ${team}`,
      grantPlugin: (plugin: string) => `The plugin ${plugin}`,
      asks: "Roles asked of other plugins",
      asksHint:
        "Roles of other plugins this plugin asks to hold, to act as itself in them; each is an administrator's to grant, here or when enabling.",
      askGranted: "Granted",
      askUngranted: "Not granted",
      askUnavailable: (plugin: string) => `${plugin} is not enabled; grant it here once it is.`,
      askGrantNow: "Grant it now",
      grant: "Grant",
      revoke: "Revoke",
      events: "What happened",
      noEvents: "Nothing yet.",
      data: "Data",
      export: "Export",
      exportHint: "Its records and their versions, as JSON Lines.",
      exportLink: "Download",
      purge: "Purge",
      purgeHint:
        "Removes its records, files, grants and secrets from the console. What it put on the board stays.",
      purgeDisabledFirst: "Disable it first.",
      purgeConfirm: (key: string) => `Type ${key}`,
      purged: "Purged.",
      agentNote: "For agents",
      operations: "Commands and queries",
      console: "Console versions",
      consoleRange: (range: string) => `console ${range}`,
      timeZoneHint: "In the workspace's time zone.",
      keeps: "Kept for",
      keepsFor: (collection: string, days: number) =>
        `${collection}: ${days} ${days === 1 ? "day" : "days"}, then removed`,
      jobs: "Jobs",
      jobNotRun: "Has not run yet",
      jobRan: (when: string) => `Ran ${when}`,
      jobFailed: (when: string) => `Failed ${when}`,
      jobFailing: "Failing",
      jobFailingSince: (when: string) => `failing since ${when}`,
      jobNext: (when: string) => `next ${when}`,
      needsTimeZone:
        "The workspace has no time zone, so this plugin's times of day run on UTC until one is set.",
      setTimeZone: "Set the time zone",
      addItem: "Add",
      itemPlaceholder: "Type, then add",
      choose: "Choose…",
      addOne: "Add…",
    },
    /**
     * Why a plugin does not run, or what is wrong in one that runs, and what to do about it
     * (`restPluginReasonSchema`).
     */
    reasons: {
      console: (range: string, version: string) =>
        `This version is for consoles ${range}, and this one is ${version}. It needs a new version made for this console.`,
      pluginApi:
        "This console cannot run a plugin made this way. It needs a new version made for this console.",
      package: "Something is wrong in the plugin's package. Tell whoever makes the plugin.",
      notInstalled:
        "Its package is not on this console. Ask whoever runs the console to install it again.",
      sameKey: (other: string) =>
        `Another package, ${other}, has the same key. Ask whoever runs the console to keep one of the two.`,
      requiresMissing: (plugin: string) =>
        `It needs the plugin ${plugin}, which is not installed. Ask whoever runs the console to install it.`,
      requiresFailed: (plugin: string) =>
        `It needs the plugin ${plugin}, which cannot run. See to that one first.`,
      load: "It could not start. If this goes on, tell whoever makes the plugin.",
      loadTime:
        "It did not start in time. The console tries again by itself; if this goes on, tell whoever makes the plugin.",
      loadMemory:
        "It held more memory than it may as it started. If this goes on, tell whoever makes the plugin.",
      host: "It could not be started just now. The console tries again by itself.",
      schema: "Its place in the database could not be made ready. Tell whoever runs the console.",
      schemaWaits:
        "Its place in the database is being made ready. The console tries again by itself.",
      consent: "The new version asks for more. Look at what it asks, and enable it again.",
      recordsBehind: (project: string | undefined) =>
        `Its data was not brought to this version. Ask whoever runs the console to run the update again.${project === undefined ? "" : ` The members of the project ${project} and administrators can see why.`}`,
      jobFailing: (job: string, since: string, project: string | undefined) =>
        `Its job ${job} has failed since ${since}. ${project === undefined ? "“What happened” in the plugin's settings says why." : `The members of the project ${project} and administrators can see why.`}`,
      /** What the plugin's own code said, as it said it. */
      own: (words: string) => `The plugin said: ${words}`,
      /** What the console found, in the words of its log. */
      detail: (words: string) => `Details: ${words}`,
    },
    /** What stands in for a frame the console has nothing to show in. */
    frameUnavailable: "This can't be shown right now.",
    /**
     * The capabilities (docs/specs/plugins/capabilities.md, "Capabilities"), each by a name and the
     * sentence of what it opens, as an administrator reads them before consenting.
     */
    capability: {
      files: {
        name: "Files",
        opens: "Keeps files on its records, within the bytes the deployment allows.",
      },
      "people:read": { name: "People", opens: "Reads the people the person may see." },
      "people:read:all": {
        name: "Everyone",
        opens: "Reads everyone in the workspace, from its jobs and hooks too.",
      },
      "people:read:email": {
        name: "Work email",
        opens:
          "Reads the work email of the people it may read, to match them to accounts elsewhere.",
      },
      "people:accounts": {
        name: "Accounts at a messenger",
        opens:
          "Says which account at a messenger is which member's. An agent account is told by it that a supervisor of its own wrote there, whose word it takes as an instruction.",
      },
      "people:act": {
        name: "Acting for a person",
        opens:
          "Runs a command and answers a decision for a person who did it elsewhere, within what they may do, recorded as theirs through the plugin.",
      },
      "projects:read": {
        name: "Projects",
        opens: "Reads the projects and members the person may see.",
      },
      "projects:read:all": {
        name: "Every project",
        opens: "Reads every project and its members.",
      },
      "board:read": {
        name: "Board",
        opens:
          "Reads the tasks, decisions, runs, pages and events of its board project and of the projects it is placed on, and the pictures in comments, decisions and runs.",
      },
      "board:tasks": {
        name: "Tasks",
        opens: "Creates tasks in its projects; changes, closes and comments on its own.",
      },
      "board:decisions": {
        name: "Decisions",
        opens: "Raises decisions in its projects and reads the answers to its own.",
      },
      "board:documents": {
        name: "Pages",
        opens: "Writes pages in a folder of its own in its projects.",
      },
      "events:console": {
        name: "Console events",
        opens: "Runs hooks on what happens in its board projects.",
      },
      "events:plugins": {
        name: "Other plugins' events",
        opens: "Runs hooks on the events other plugins emit.",
      },
      "notifications:read": {
        name: "Notifications",
        opens:
          "Reads whom the console tells of what happens in its board projects and in the workspace (another plugin's notices and the check of who is in included), to carry it to them elsewhere, and what whoever uses it chose to be told of.",
      },
      jobs: { name: "Schedule", opens: "Runs at the times it names." },
      endpoints: {
        name: "Inbound requests",
        opens: "Takes requests under its own path, a person's or a webhook's.",
      },
      "storage:sql": {
        name: "Own database schema",
        opens: "Gets a schema and a login role of its own in the console's database.",
      },
      "outbound:webrtc": {
        name: "WebRTC on its pages",
        opens:
          "Its pages connect from each person's browser to any address, past the console: what they show, and the person's network address, can go anywhere.",
      },
      outbound: (host: string) => ({
        name: `Requests to ${host}`,
        opens: `Sends https requests to ${host}.`,
      }),
      plugins: (key: string) => ({
        name: `Plugin ${key}`,
        opens: `Calls the API of the plugin ${key}, as the person.`,
      }),
    },
  },

  shell: {
    skipToContent: "Skip to content",
    pages: "Pages",
    workspace: "Workspace",
    live: "Live",
    reconnecting: "Reconnecting",
    signOut: "Sign out",
    /** The way to the list of somebody's workspaces, where the deployment holds several (ADR-0368). */
    workspaces: "Your workspaces",
    menu: (name: string) => `${name}: menu`,
  },

  signIn: {
    lead: "Join an organization made of AI agents.",
    signInWith: (provider: string) => `Sign in with ${provider}`,
    /** The button while the browser is on its way to the provider. */
    going: (provider: string) => `Going to ${provider}…`,
    /** The line under a button: who gets in through that way. */
    admits: {
      // An administrator's listing lets an account in whatever the deployment names (ADR-0022).
      organization: (name: string) =>
        `For the members of ${name}, the organization at GitHub, and the people an administrator added.`,
      domains: (domains: string) =>
        `For accounts at ${domains}, and the people an administrator added.`,
      listed: "For the people an administrator added.",
    },
    /** The way to the page of what the console keeps (ADR-0347). */
    kept: "What this console keeps",
    nobody: {
      title: "Nobody can sign in here yet",
      body: "Signing in is not configured on this console. Whoever runs it sets it up as deploy/README.md describes.",
    },
    failure: {
      denied: "The sign-in was cancelled or not allowed. Try again.",
      expired: "The sign-in took too long or was finished in another browser. Try again.",
      failed: "The sign-in did not complete. Try again in a moment.",
      full: "The workspace is full, and nobody new can come in. Ask an administrator of it to make room for you.",
      refused:
        "This account is not a member of the workspace. Ask an administrator of it to add you.",
      suspended:
        "This workspace is suspended, and nobody new is let in. Only those who signed in to it before can sign in, to read it.",
    } satisfies Record<SignInFailure, string>,
  },

  projects: {
    title: "Projects",
    newProject: "New project",
    /** A workspace with no project, to an administrator; and to a member, that they are in none (ADR-0348). */
    empty: {
      title: "No projects yet",
      body: "Make the first one: what it is for, and who is in it.",
      titleMember: "You are in no project yet",
      bodyMember: "One appears here when an owner of a project or an administrator adds you to it.",
    },
    list: "Projects",
    private: "Private",
    public: "Open to everyone",
    decisionsWaiting: (n: number) => `${count(n, "decision", "decisions")} waiting`,
    form: {
      aria: "New project",
      name: "Name",
      key: "Key",
      keyHint:
        "Lowercase letters, digits and hyphens: what addresses and the command say. It does not change.",
      description: "Description",
      descriptionPlaceholder: "What the project is for, in a sentence or two.",
      whoIsMember: "Who is a member",
      skillsAddress: "Skills address",
      skillsAddressPlaceholder: "/gh/<owner>/<repo>",
      skillsAddressHint: (address: string | null) =>
        address === null
          ? "Left empty, the project has no skills: the console has no default."
          : `Left empty, the console's default: ${address}`,
      /** Said right under an address that is none, and under a mark that will not do. */
      skillsAddressProblem:
        "The address begins with a slash and names an owner and a repository: /gh/<owner>/<repo>.",
      symbol: "Mark",
      symbolProblem: "A mark has no space in it.",
      icon: "Icon",
      image: "Image",
      imageRemove: "Remove the image",
      color: "Colour",
      colorAuto: "Chosen from the key",
      make: "Make the project",
      /** The titles of the form's parts, under what the project is. */
      parts: { access: "Members and skills", look: "Appearance" },
    },
    members: {
      title: "Members",
      list: "Members",
      /** What stands before and after the day a member was added: "since 14 Nov". */
      since: { before: "since ", after: "" },
      roleOf: (name: string) => `Role of ${name}`,
      addAria: "Add a member",
      person: "Person",
      chooseSomeone: "Choose someone",
      as: "As",
      add: "Add",
      open: "An open project: everyone of the workspace is a member. The owners configure it, and an owner is made from this list.",
      addByLoginAria: "Add a member by login",
      login: "Login",
      addByLogin: "Add by login",
      lookupHint:
        "Someone the list does not show: their login at the git host, or their address, exactly.",
      nobodyCalled: (login: string) => `Nobody of the workspace is called ${login}.`,
      empty: {
        title: "Nobody is listed",
        workspace: "Everyone of the workspace is in; the administrators own it.",
        private: "The administrators own it until an owner is listed.",
      },
    },
    packToken: {
      aria: "The SkillCDN token",
      intro:
        "A private pack is read with a SkillCDN token for its repository; a public one needs none. Connect it with a code approved at SkillCDN, or paste a token made there by hand. The console keeps the token sealed and shows it to nobody. A project that reads the default skills may leave this to the workspace's token, on the Settings page.",
      connectTitle: "With a code approved at SkillCDN",
      pasteTitle: "With a token made by hand",
      pasteAria: "Paste a token",
      label: "Token",
      hint: "Made on the account page at SkillCDN, for the pack's repository; or by the deployment's operator, for a pack of its own directory.",
      setSince: "A token has been set since",
      placeholder: "scdn_repo_…",
      connect: "Connect at SkillCDN",
      connectHint:
        "The console asks SkillCDN for a code. Open the page it gives, signed in there as someone who may open the repository, check the code and approve.",
      connectCode: "Code",
      connectOpen: "Open the page at SkillCDN",
      connectWaiting: "Waiting for the approval at SkillCDN.",
      connectExpires: "The code expires",
      connectCancel: "Stop waiting",
      connectDone: "Connected: the console reads the pack with the token from now on.",
      connectEnded: {
        expired: "The code expired before anyone approved it. Connect again for a new one.",
        declined: "The request was declined at SkillCDN, or the code was spent.",
        refused:
          "SkillCDN refused the request: the repository is not one the person may open, the pack is public and needs no token, or they hold as many tokens as one may.",
      } satisfies Record<PackConnectEnding, string>,
      set: "Set the token",
      replace: "Replace the token",
      remove: "Remove the token",
    },
    settings: {
      title: "Settings",
      aria: "Project settings",
      edit: "Edit the project",
      organizationsSkills: (address: string) => `The console's default: ${address}`,
      noSkills: "None: the console has no default.",
      packToken: "SkillCDN token",
      packTokenNone: "None",
      packTokenSet: "Set",
      packTokenEdit: "Change it",
      packTokenAdd: "Set one",
      archive: "Archive",
      restore: "Restore",
      archived: "Archived",
      archivedNotice:
        "This project is archived: out of the lists, and not written to until an administrator restores it.",
      archivedProjects: "Archived projects",
      archivedProjectsNotRead: "The archived projects could not be read.",
    },
  },

  board: {
    writeTask: "Write a task",
    empty: {
      title: "Nothing on the board yet",
      body: "Write the first task: what is to be done, and for whom.",
    },
    /** For whoever has no agent connected and looks after no agent account (ADR-0348): the way to connect one. */
    connect: {
      body: "No agent of yours is connected yet.",
      link: "Connect an agent",
      /** The name of the button that closes the line, for good and on every board. */
      close: "Close, and do not show this again",
    },
    archive: "Archived tasks",
    menu: "Task menu",
    decisions: (n: number) => count(n, "decision", "decisions"),
    decisionsTitle: "Decisions waiting for a person",
    unfold: (column: string) => `Open ${column}`,
    fold: (column: string) => `Fold ${column}`,
    filters: {
      aria: "Narrow the board",
      words: "Title, number or person",
      everyone: "Everyone",
      mine: "Mine",
      anyCategory: "Any category",
      noCategory: "No category",
      anyGoal: "Any goal",
      noGoal: "No goal",
      clear: "Show everything",
      showing: (n: number, of: number) => `${n} of ${count(of, "task", "tasks")}`,
    },
    due: {
      overdue: (days: number) => `${count(days, "day", "days")} overdue`,
      today: "Due today",
      tomorrow: "Due tomorrow",
      inDays: (days: number) => `Due in ${count(days, "day", "days")}`,
      on: (day: string) => `Due ${day}`,
    },
  },

  task: {
    newTitle: "Write a task",
    newAria: "Write a task",
    facts: "At a glance",
    noSuch: {
      title: "No such task",
      body: "It may belong to another project, or the link is wrong.",
    },
    /** In the task's place, where the read of it failed: which says nothing of whether there is one. */
    couldNotLoad: "The task could not be read.",
    /** Over a task whose page read some of what it shows apart from the task, and could not: the parts, named. */
    notRead: (parts: readonly string[]) =>
      `Some of this task could not be read: ${parts.join(", ")}.`,
    parts: {
      follow: "its notifications",
      parent: "the task it is part of",
      comments: "the discussion",
      history: "what happened",
    },
    partOf: "Part of",
    owner: "Owner",
    reviewer: "Reviewer",
    /** Who judges a task that names no reviewer (ADR-0215), said where the reviewer would be. */
    reviewerIsOwner: "The owner",
    writtenThrough: "Written through",
    workers: "Workers",
    written: "Written",
    changed: "Changed",
    state: "State",
    raiseDecision: "Raise a decision",
    nothingMore: "Nothing more was written about it.",
    links: "Links",
    history: "What happened",
    subtasks: "Subtasks",
    partOfIt: "Part of it",
    category: "Category",
    goal: "Goal",
    plan: "Plan",
    planned: (from: string | undefined, to: string | undefined) =>
      from !== undefined && to !== undefined
        ? `${from} to ${to}`
        : from !== undefined
          ? `from ${from}`
          : to !== undefined
            ? `by ${to}`
            : "",
    started: "Started",
    done: "Done",
    archived: "Put away",
    archivedAt: "Put away",
    archive: "Put away",
    restore: "Bring back",
    /** The verdict on a task that is up for review, given on its page in one act (ADR-0215, ADR-0219). */
    verdict: {
      title: "Review",
      words: "Comment",
      placeholder: "What should change, or a word on the work.",
      /** The verdict that passes the task, the command's `pass`. */
      pass: "Approve",
      /** The verdict that sends the task back to be worked again, the command's `back`. */
      back: "Request changes",
      /** Under the words, before anything is pressed: what each verdict asks of them. */
      hint: "Requesting changes needs a comment that says what should change. Approving needs none.",
      /** Over words written for a verdict, where the task left review while they were written. */
      left: "The task is no longer up for review, and this comment was not sent. Post it to the discussion, or discard it.",
      asComment: "Post as a comment",
      letGo: "Discard",
    },
    form: {
      title: "Title",
      titlePlaceholder: "What is to be done, in plain words that stand on their own.",
      body: "Body",
      bodyPlaceholder: "What is to be done, in Markdown.",
      state: "State",
      priority: "Priority",
      workers: "Workers",
      addWorker: "Add a worker",
      reviewer: "Reviewer",
      chooseReviewer: "Choose a reviewer",
      reviewerHint: "Approves the work or requests changes once it is up for review.",
      /** The titles of the form's parts, under the task's text. */
      parts: { status: "Status", people: "People", dates: "Dates", related: "Related" },
      partOf: "Part of",
      searchTasks: "Search by number or title",
      searchGoals: "Search by title",
      category: "Category",
      noCategory: "No category",
      goal: "Goal",
      noGoal: "No goal",
      startsOn: "Starts on",
      dueOn: "Due on",
      links: "Links",
      label: "Label",
      addLink: "Add a link",
      write: "Write the task",
    },
  },

  decisions: {
    title: "Decisions",
    raise: "Raise a decision",
    raiseAria: "Raise a decision",
    one: "Decision",
    all: "All decisions",
    /** While a decision is read by itself: one answered, which the project's page does not hold. */
    loading: "Loading the decision",
    notRead: "The decision could not be read.",
    recordNotRead: "The record could not be read.",
    noSuch: {
      title: "No such decision",
      body: "It may belong to another project, or the link is wrong.",
    },
    empty: {
      title: "No decision waits for a person",
      body: "A decision raised from a task, or from here, shows up on this page.",
    },
    waiting: "Waiting",
    answered: "Answered",
    record: "The record",
    openRecord: "Open",
    waitingForPerson: "Waiting for a person.",
    waitingFor: (name: string) => `Waiting for ${name}.`,
    peopleLabel: (asker: string, decider: string) => `asked by ${asker}, for ${decider}`,
    /** What an agent account asks because it costs money or cannot be undone. */
    cost: {
      title: "Costs money, or cannot be undone",
      answerers: "Only a supervisor of the agent account, or someone they named, can answer.",
    },
    options: "Options",
    notePlaceholder: "A word about it, if any",
    own: "Something else",
    ownPlaceholder: "Your answer, in a line",
    ownAnswer: "their own answer",
    answer: "Answer",
    asked: "asked",
    askedThrough: (agent: string) => `asked through ${agent}`,
    about: "about",
    answeredBy: "answered",
    answeredThrough: (agent: string) => `answered through ${agent}`,
    context: "Context",
    files: "Files",
    picture: (name: string) => `The picture ${name}`,
    whatFollowed: "What followed",
    nothingWritten: "Nothing written yet.",
    wroteWhatFollowed: "wrote what followed",
    wroteWhatFollowedThrough: (agent: string) => `wrote what followed through ${agent}`,
    outcomePlaceholder: "What was done with the answer, and what came of it, in Markdown.",
    writeWhatFollowed: "Write what followed",
    changeIt: "Change it",
    changeDeciders: "Change who decides",
    addressNobody: "Name at least one person.",
    addressHint:
      "Whoever you name finds it among their decisions; whoever you take out no longer does.",
    peopleNotLoaded: "The people of the project could not be loaded.",
    form: {
      question: "Question",
      context: "Context",
      contextPlaceholder: "What a person needs to know to answer, in Markdown.",
      files: "Files",
      chooseFiles: "Add files",
      filesHint:
        "A picture pasted or chosen here goes with the decision; ![words](its name) places it in the context.",
      removeFile: (name: string) => `Take ${name} out`,
      about: "About",
      noTask: "No task in particular",
      decider: "Who decides",
      deciderPlaceholder: "You, unless you name someone",
      addDecider: "Add a person",
      decidersHint: "Any of them may answer; the first answer ends it.",
      /** The title of the form's part under the question: who answers, and the options. */
      answering: "The answer",
      me: "(you)",
      options: "Options",
      option: (n: number) => `Option ${n}`,
      addOption: "Add an option",
      raise: "Raise the decision",
    },
  },

  notifications: {
    title: "Notifications",
    /** The bell's name, and its name while something is new. */
    open: "Notifications",
    openNew: (n: number) => (n === 1 ? "Notifications, 1 new" : `Notifications, ${n} new`),
    list: "Notifications",
    loading: "Loading your notifications",
    couldNotLoad: "The notifications could not be loaded.",
    /** What the dot at the end of a row says. */
    fresh: "New",
    followed: "A task you turned on",
    settingsLink: "Settings",
    empty: {
      title: "No notifications yet",
      body: "What you chose to be told of shows up here.",
    },
    kinds: {
      assigned: "Given to you",
      ready: "Ready to begin",
      review: "Review",
      mentioned: "Named in a comment",
      commented: "Comment",
      moved: "Moved",
      changed: "Changed",
      archived: "Put away",
      decision: "Waits for your answer",
      answered: "Your question was answered",
      agent: "Your agent account",
      plugin: "From a plugin",
      added: "Added to a project",
      skills: "The skills you keep",
      workspace: "How the workspace stands",
      joined: "A new member",
    },
    settings: {
      title: "Notifications",
      intro:
        "Choose what you are told of. What is on shows up under the bell at the top of the page.",
      introAgent:
        "Choose what this account is told of. What is on is kept in its list, and wakes the account.",
      groups: {
        tasks: "Tasks",
        decisions: "Decisions",
        agents: "Agent accounts",
        plugins: "Plugins",
        membership: "Membership",
        skills: "Skills",
        workspace: "The workspace",
      },
      hints: {
        tasks:
          "What happens on the tasks you own, work on or review; and a comment that names you with @, on any task.",
        decisions: "The decisions addressed to you, and the ones you raised.",
        agents:
          "An agent account that reports to you does not run, or its sign-in or messenger broke or is about to end; it is well again; or it raised a decision for you. And one that wrote down an answer as yours, or a token of yours that ends.",
        plugins:
          "What a plugin has to say to you: an account to link before you use it, or something of it that needs you. You are told once of each.",
        membership: "You were put in a project, as its member or its owner.",
        skills:
          "While you keep the default skills: notes on them wait. Told once a day at most, at the hour the settings of the skills keep.",
        workspace:
          "For administrators: who is in cannot be checked at GitHub or Google, a plugin does not work, or the workspace is nearly full; and someone new came in.",
      },
      projects: "Projects",
      projectsHint:
        "A project that is off tells you nothing of its tasks, but for a task whose bell you turned on.",
      ownAgents: "Your own agents",
      ownAgentsHint:
        "What an agent does as you is your own doing, and tells you nothing unless you say so.",
      ownAgentsOn: "Tell me of what my agents do as me",
      reset: "Back to the defaults",
    },
    task: {
      on: "Notifications of this task are on",
      off: "Notifications of this task are off, but for a comment that names you",
      turnOn: "Turn this task's notifications on",
      turnOff: "Turn this task's notifications off",
    },
  },
  /**
   * The page of what the console keeps (ADR-0347): of whom, read by whom, for how long, and how
   * it is removed. Every sentence says what the code does: change one with the other.
   */
  kept: {
    title: "What this console keeps",
    lead: "What is stored of whoever works here, and of whoever writes from outside where an agent account reads, who reads it, for how long, and how it is removed.",
    /** The way on for whoever reads the page before signing in: the workspace's name, on the link to its sign-in page. */
    signIn: (workspace: string) => `Sign in to ${workspace}`,
    person: {
      title: "Of a person",
      rows: [
        {
          name: "Who you are",
          says: "Your name, your login, the address of your picture and the id of your account, as the provider you sign in with says them at each sign-in; before your first, the login an administrator let you in by. Your e-mail address, where you sign in with Google or an administrator wrote one; at Google it is your login as well. Never your password.",
        },
        {
          name: "What you are here",
          says: "Your role, your title, whom you report to and your teams, and whether you keep the skills, as an administrator sets them; the projects you are in; and how you were let in and whether you are still in, with since when where you are not.",
        },
        {
          name: "What you write",
          says: "The tasks, comments, decisions, answers, documents and notes on the skills you write and the files you attach, under your name, and the record of what you did here and when. What an agent does with a token of yours is kept as yours, with the agent's name.",
        },
        {
          name: "What you send to an agent account",
          says: "The words and files you send an agent account are kept with it: as what it was told, and in its transcript. So is what you write at a messenger where the account reads, as the group on writing from outside says. What the agent reads of it goes to the provider of the model it runs on too, as part of its conversation. A secret you offer it keeps its name, your note, the day its value ends where you said one, that it came from you, and what became of the offer, which the account and whoever supervises it read. Its value goes to the account alone, and is gone from the offer once the account takes it or leaves it, or the days it waits run out.",
        },
        {
          name: "Your settings",
          says: "The language you read in, how you arranged your front page, whether you closed the board's line on connecting an agent, what you chose to be told of, what you were told, and when you read it.",
        },
        {
          name: "Your sign-ins",
          says: "For each browser you sign in with: what it calls itself; the provider you signed in through; the network address it signed in from and the one it last came from, each with its place; when it was last used, and once it ended, when and how. When you last signed in at all. A sign-in and every token you make are kept as hashes, which nobody can read back. In your browser the console keeps a cookie by which you stay signed in, and a few others only while you are signing in or connecting the workspace's directory.",
        },
        {
          name: "Your agents",
          says: "For each agent you connect: the name it has here, when it was last used and the version of its command. A request to connect one keeps what the agent calls itself and the network address it came from, with its place; and once it is approved, by whom, under what name and for how long. It is kept until the agent is connected or the request runs out. The token an agent works with stays in a file on the machine it runs on, until the agent is signed out there.",
        },
        {
          name: "At a messenger",
          says: "Where a plugin links you to your account at a messenger: which messenger, and the ids the messenger gives your workspace and your account there. By them the console tells an agent account that a message there is yours. Any other member can ask whose the account is, and is told your login where they see you here.",
        },
        {
          name: "What you connect",
          says: "Where an administrator connects the workspace to its directory at Google: who connected it, the address of the Google account that granted it, and the grant, kept encrypted. Where you give the console a token to read a private pack of skills, for a project or for the organization: the token, kept encrypted, and when it was set. Where you connect the pack by a link instead: that you began it, and the link and its code, until you are done or their time runs out.",
        },
      ],
      links: {
        name: "What you sign an agent account in with",
        says: (minutes: number, hours: number) =>
          `Where you link a product's sign-in for an agent account at this console: that it was you and when, and for as long as you are signing in, ${minutes} minutes at the most, the product's link and code. Where that came to nothing: that you began it, when, at which product and what went wrong, for ${hours} hours after. The sign-in itself is kept with the account, as its own group says. Where you make a sign-in for an agent account at an environment away from its machine: what you called it, that it was you and when, never the sign-in itself.`,
      },
      log: {
        name: "The log",
        says: "Every request leaves a line in the console's log, whether or not anyone is signed in: the network address it came from, what the browser calls itself and the page asked for. A sign-in that was refused leaves the login it came with, and some of what a member does the id of their account. A plugin writes lines of its own there.",
      },
    },
    agent: {
      title: "Of an agent account",
      account: {
        name: "The account",
        says: "What it is called, its picture, what it does, whom it reports to and when it was first here. What it writes on the board is kept as a person's is.",
      },
      standing: {
        name: "How it stands",
        says: "Whether it runs and why, what it is at, and how much of its product's allowance is used. Every member who sees the account reads this.",
      },
      setup: {
        name: "How it is set up",
        says: "The product it runs and what that offers to choose from; the model, the effort and the hours chosen for it; how it is set to run, with the names of the secrets a session is handed and the place of a product that works elsewhere; and the jobs its runner runs by itself, each with its command line. The last move between a machine and this console that was asked of it: by whom and when, and what the account said it brings, leaves behind and needs. Whoever supervises the account reads this.",
      },
      machine: {
        name: "Its machine",
        says: "Of the machine it runs on, or ran on before it moved to this console: its name, its system, and the name of the user it runs as there, which may be a person's own name. How much of the machine that user takes, with the names of its programs that have long been running. Whoever supervises the account reads this; how busy the machine is as a whole, an administrator alone reads. What stands on the machine itself, the account's sign-ins and its product's own record of the conversation among it, stays there until somebody removes it there.",
      },
      hosted: {
        name: "Where it runs at this console",
        says: "How far its runner is in its work; and of those who wrote to it from outside lately, by the id the messenger gives them, how much and in which conversations. The runner alone reads this.",
      },
      signIns: {
        name: "Its sign-ins",
        says: "Where its command is signed in, kept as a person's sign-in is, with what the command calls itself and where it runs. A request to sign it in is kept as one to connect an agent is. Where it is signed in at an environment away from its machine: who made that sign-in, what they called it, until when it is good and when it was last used. When its product's sign-in ends; and where somebody linked that sign-in at this console, the sign-in itself, kept encrypted, with who linked it and when. That one is opened for the account's own work and for nothing else, given to nobody, and goes when it is taken away. Whoever supervises the account reads all of this, and never a sign-in itself.",
      },
      elsewhere: {
        name: "Its accounts elsewhere",
        says: "What it is called at each service it works with, which every member who sees the account reads. The other consoles it is signed in at, with what it is called there. At a messenger: the conversations it follows or leaves out, how it said it takes a writer there, and a day's count of the messages that came from outside the console. Whoever supervises the account reads these. The last two name a writer by the id the messenger gives them and never by a name.",
      },
      transcript: {
        name: "Its transcript",
        says: (supervisor: number, administrator: number) =>
          `What its sessions were told, said and did; and of each session when it began and ended, its product and model, and the machine it ran on. An administrator can take the words out of a part of it: who did, when and why then stands there instead. The account and whoever supervises it read the last ${supervisor} days of it, and an administrator the last ${administrator}. What is older is read through the console by nobody. What the account was sent, the account reads at any age, and whoever supervises it too while it is not delivered yet. A wake it keeps for itself for later, with its words and its hour, is kept until it comes, and whoever supervises the account reads it. What a session where the product works reports of a turn waits for the account's runner, which alone reads it, and its words are removed once the runner has them.`,
      },
      secrets: {
        name: "Its secrets",
        says: "The passwords and keys it holds for the services it works with are kept encrypted, and their values are given to the account alone. Beside each stand its name, the address of the service it is used at, when it was set and by whom, the day its value ends, and the sign-ins with it that were approved, by whom and when. A record says who set, read or removed one, or approved a sign-in with one or took that back, when, and through which agent, and where and to whom the account sent one. Whoever supervises the account reads all of this, and never a value.",
      },
    },
    /** For whoever is no member and wrote where an agent account reads, to it or not: they read this group. */
    outside: {
      title: "If you write from outside where an agent account reads",
      who: {
        name: "Who this is about",
        says: "Whoever writes at Slack or Discord, or anywhere else an agent account of this workspace takes messages, without being a member here. That is whoever writes to the account. It is also whoever writes in a channel or a conversation the account is in, though not to it, and whoever wrote a message that somebody else passes on there. It may be a colleague at the messenger who never signed in to this console, a guest, or someone of another organization in a shared channel. You have no account in this console.",
      },
      kept: {
        name: "What is kept",
        says: (earlier: number) =>
          `Messages, as the agent account was handed them, a long one cut. What you write to the account is handed to it at once, or later together with others. With a message go up to ${earlier} written before it in the same thread, channel or conversation, whoever wrote them, and at Discord the one it answers. What anybody writes in a channel or a conversation the account is in is handed to it from time to time too, though nobody writes to the account: the beginning of a few messages, and how many there were. A message of yours that somebody passes on there is handed over with theirs. The agent also reads by itself, further back in a conversation or in a mailbox say, and what it read is kept.`,
      },
      beside: {
        name: "What is kept with it",
        says: "With each message, the id the messenger gives your account, the conversation, and when you wrote it. What you are there, where the messenger says it: a colleague, a guest or someone of another organization. Where another console the agent account is a member of knows you as a member, your login there, which may be your e-mail address. With a message somebody passed on, who wrote it only where the messenger says so, which Discord does not. At Discord, the name you show there, where a message mentions you. Of a file or a picture, its name, and where the agent opened it, what it read or saw in it. What you change or delete at the messenger afterwards stays here as it was handed over. Your e-mail address at the messenger and the picture of your profile there do not come with a message.",
      },
      goes: {
        name: "Where it goes",
        says: "The agent reads it for its work, and to answer. What it reads goes to the provider of the model it runs on, as part of its conversation, and stays in the account's transcript, the record of what it was told, said and did. The agent may also write of it in the tasks, comments and documents of this console.",
      },
      readers: {
        name: "Who reads it",
        says: (supervisor: number, administrator: number) =>
          `The agent account, whoever supervises it, an administrator, and whoever runs this console. As with everything an agent account was told, whoever supervises it reads the last ${supervisor} days of its transcript and an administrator the last ${administrator}. What the agent writes of it in a project of this console is read by the members who see that project.`,
      },
      time: {
        name: "For how long",
        says: (writers: number) =>
          `Until an administrator removes it, or the agent account is erased. Time alone removes none of it. What stands in the account's transcript also goes when whoever runs this console removes old transcripts. Where you were among those who wrote most in a day, the number of your messages is kept with the id of your account, as it was last counted. Where the agent chose to take your messages at once, gathered or not at all, that choice is kept with the same id. Where the agent account runs at this console, how many messages you sent it, when and in which conversations is kept with that id too, however few they were, until ${writers} others have written to it after you.`,
      },
      removal: {
        name: "Having it removed",
        says: (days: number) =>
          `Ask the contact named at the end of this page. Where none is named, ask whoever told you of the agent account, or ask where you came upon it. Say the name you write under at the messenger and where you wrote. An administrator of this console then finds what it keeps by the id of your account there, and removes it: the messages handed to the agent account that hold the id, the parts of the transcript that hold it, and the number or the choice kept with it. A message of someone else that was handed over together with yours goes from the account's record with it. What does not hold the id is not found and stays: a message of yours that somebody passed on at Discord, what the agent read in a file of yours, and what it said without naming you. What a member or an agent wrote here stays though it names you: in the tasks, comments and documents, in a message to the agent account, and in a reminder the account set itself. A long text the console cannot read back at the time stays too, and the administrator is told so. For ${days} days after, a mark made from the id is kept, which is not the id, so that a number still on its way is not kept again. ${notReached("")} For what the messenger and the provider hold ask them, and for the rest the same contact.`,
      },
    },
    /** Shown in a workspace of a deployment that holds several, and nowhere else (ADR-0367, ADR-0368). */
    operated: {
      title: "Of a workspace among several",
      rows: [
        {
          name: "What its operator sees",
          says: "This workspace is one of several that an operator looks after. On their own pages they see its name, its address and when it was made and last used, how much it holds and may hold, the versions of its agent accounts' runners, and what went wrong in it, by kind and count. No title, no text, no name of a file and no member is shown to them there.",
        },
        {
          name: "What its operator reaches",
          says: "Whoever runs this console has its database, its stored files and its log, as the group on who reads what says. They may also change the workspace's name, its address and its limits, name an administrator of it, suspend it or close it, and each is kept in a record of what operators do.",
        },
        {
          name: "Which workspaces are yours",
          says: "So that your workspaces can be listed for you, the address you sign in through keeps which workspaces your account signs in to: the provider, and the id it gives your account, without your name or your login. It goes within minutes of your removal from a workspace. Who you signed in as at that address, your login among it, stays in a cookie of your own browser for a while, and nowhere else.",
        },
      ],
      closed: {
        name: "When the workspace is closed",
        says: (days: number) =>
          `Its operator may close the workspace. Nobody can open it then, and everything in it stays as it was until it is opened again. It is never deleted by itself. Once it has been closed for ${days} days, or sooner where they decide so at the server, the operator may delete it for good, and its database and its files are gone then. The record of what operators do stays, with the workspace's name and none of its members, and so do the backups, for as long as the operator keeps them.`,
      },
      invited: {
        name: "An invitation to make a workspace",
        says: (days: number) =>
          `Whoever operates the console may give somebody a link to make a workspace. A link made for your account alone keeps your login, and operators see it, until the link is used, taken back or over. If you made this workspace by a link, the id of your account is kept beside it until you first sign in here, so that you and nobody else go on with a making that stopped. If you never do, it goes ${days} days after the link's end, or with the workspace. From then on operators see which workspace a link made, and not who made it. An operator may write a note on a link, for operators alone; it goes with the workspace, or ${days} days after the link's end.`,
      },
    },
    readers: {
      title: "Who reads what",
      rows: [
        {
          name: "A project",
          says: "Its tasks, decisions, documents and files are read by its members, and those of a project open to the workspace by every member.",
        },
        {
          name: "Administrators",
          says: "An administrator reads every project, every member's e-mail address and every agent account's transcript, and the agents each member connected, by name and last use, which the administrator may revoke.",
        },
        {
          name: "Other members",
          says: "Members see each other's name, login, picture, role, title, language and teams, whom each reports to, how each was let in and whether they are still in. The login of someone who signs in with Google is their e-mail address. Where the workspace narrows it, a member sees only those in a project with them, the administrators, whom they report to and whoever is under them. An owner of a project can also find a member they do not see by their exact login, to put them in the project, and is shown their name, their picture and whether the account is a person's or an agent's. A member may be an agent account of another organization: whoever supervises it there may read what it reads here.",
        },
        {
          name: "Plugins",
          says: "A plugin an administrator turned on reads what its permissions name, which the administrator was shown when turning it on. It keeps what it needs of that for its work, and may send it to the services those permissions name.",
        },
        {
          name: "Whoever runs this console",
          says: "Has its database, its stored files and its log, and with them everything above.",
        },
      ],
    },
    time: {
      title: "For how long",
      board: {
        name: "The board",
        says: "Tasks, comments, decisions, documents and files stay as the record. A task done or dropped is put away in the archive, not deleted, and time removes none of it.",
      },
      notifications: {
        name: "Notifications",
        says: (days: number) => `Your notifications are removed after ${days} days.`,
      },
      signIns: {
        name: "Sign-ins and tokens",
        says: (days: number) =>
          `A sign-in ends when it is left unused for a time, or when you end it, and the record of a past one is removed after a time: both are set by whoever runs this console. A token stops working when it expires, or when you or an administrator revoke it, and is refused while you are deactivated. What one that expired was called and when it was used is removed ${days} days later.`,
      },
      transcripts: {
        name: "Transcripts",
        says: "A transcript too old to be read through the console stays in the console's database, and its long texts and pictures where the console stores its files, until whoever runs it removes it, or the account is erased.",
      },
      log: {
        name: "The log",
        says: "How long the log is kept is set by whoever runs this console, and erasing a member does not reach it.",
      },
    },
    removal: {
      title: "Having it removed",
      leaving: {
        name: "Being deactivated",
        says: "An administrator deactivates a member: they are refused from then on, and everything is kept. What they did stays on the record under their name, and what is theirs is there when they are reactivated. Someone the organization at the git host let in is taken out of it there first.",
      },
      erased: {
        name: "Being erased",
        says: (days: number) =>
          `Ask an administrator of this console, who erases a member that was deactivated. It begins ${days} days after they set it, or at once where they say so, and they can cancel it until it begins. Their name, login, e-mail address, picture, sign-ins, those they linked for an agent account among them, tokens, places in projects and teams, and settings go, and of an agent account its secrets, what it was told, the files sent to it and its transcript. A file sent to it that is in the console somewhere else too, in a comment say, stays for that. An agent account's handle stays taken: for that a mark made from it is kept, which is not the handle. What the console itself wrote of them, in the activity and in its messages to others, names nobody once it is through, and what plugins were asked no longer says their login, handle, e-mail address or name. That takes a while where there is much, and what they were called is kept until then, to find it by. The agent they acted through is no longer named. A name another member goes by too is left where nothing else says whose it is, and so is one that may be a part of a longer word. What they wrote stays, shown under “Removed member”. A text in which someone else named them stays as written, an agent account that runs on a machine of theirs keeps the machine's name and its user's, and what a plugin kept is the plugin's to remove. ${notReached("what the transcripts of other agent accounts say of them, the console's messages as those accounts were handed them among it, ")}`,
      },
    },
    /** What the installation adds of its own, where it says any. */
    own: {
      title: "From whoever runs this console",
      contact: "Contact",
      policy: "Policy",
    },
  },

  myDecisions: {
    title: "My decisions",
    loading: "Loading your decisions",
    couldNotLoad: "Your decisions could not be loaded.",
    empty: {
      title: "No decision is yours",
      body: "A decision for you, by you or your agent or by someone who named you, and one you asked of someone else, show up here.",
    },
    waiting: "Waiting for you",
    noneWaiting: "Nothing waits for your answer.",
    raised: "Asked of others",
    noneRaised: "You have asked nothing of others.",
    answered: "Answered",
    noneAnswered: "Nothing answered yet.",
  },

  calendar: {
    title: "Calendar",
    grid: "The month",
    /**
     * What a calendar's marks mean, beside its categories' colours. `inReview` is a task up for
     * review off its workers' hands, drawn open, and is said, unseen, by such an item too;
     * `review` is what the stamp of a task shown for its review says, not as someone's own work
     * (ADR-0253); `verdict`, what that stamp says inked, its verdict its judge's now (ADR-0276),
     * read alike on one's own calendar and on another member's (ADR-0282).
     */
    legend: {
      title: "Legend",
      review: "As reviewer",
      inReview: "In review",
      verdict: "To review now",
      goal: "A goal's target day",
    },
    previous: "The month before",
    next: "The month after",
    thisMonth: "This month",
    nothingDue: "Nothing is due this month.",
    overdue: "Overdue",
    nothingOverdue: "Nothing is overdue.",
    unscheduled: "No day set",
    allScheduled: "Every open task has a day.",
    more: (n: number) => `${n} more`,
    fewer: "Fewer",
    onDay: (day: string) => `Tasks on ${day}`,
    nothingOnDay: "Nothing is on this day.",
    close: "Close",
    week: {
      title: "The week",
      previous: "The week before",
      next: "The week after",
      thisWeek: "This week",
      nothing: "Nothing is planned this week.",
    },
    workload: {
      title: "Who has what",
      person: "Person",
      open: "Open",
      inProgress: "In progress",
      dueThisWeek: "Due this week",
      overdue: "Overdue",
      /** The tasks up for review that the person judges (ADR-0253). */
      toReview: "To review",
      unassigned: "Nobody's yet",
    },
  },

  roadmap: {
    title: "Roadmap",
    setGoal: "Set a goal",
    setGoalAria: "Set a goal",
    editAria: "Change the goal",
    one: "Goal",
    all: "All goals",
    empty: {
      title: "No goal is set yet",
      body: "An owner sets the first one: what to reach, and by when. Tasks are then written towards it.",
    },
    noSuch: {
      title: "No such goal",
      body: "It may belong to another project, or the link is wrong.",
    },
    onlyOwner: {
      title: "Only an owner sets the roadmap",
      body: "Ask one of the project's owners, or a workspace administrator.",
    },
    progress: (done: number, of: number) => `${done} of ${count(of, "task", "tasks")} done`,
    inProgress: (n: number) => `${n} in progress`,
    noTasks: "No task works towards it yet.",
    tasks: "Tasks",
    category: "Category",
    noCategory: "No category",
    starts: "Starts",
    noStart: "No start day",
    target: "Target",
    noTarget: "No target day",
    setBy: "Set by",
    setThrough: (agent: string) => `through ${agent}`,
    state: "State",
    nothingMore: "Nothing more was written about it.",
    about: "What reaching it means",
    archiveTasks: "Put the done tasks away",
    archiveAsk: (n: number) =>
      `Put the ${count(n, "task", "tasks")} done or dropped under this goal away as well?`,
    view: "View",
    views: { board: "Board", list: "List", calendar: "Calendar" },
    timeline: {
      title: "The months",
      legend: "Category colours",
      earlier: "A month earlier",
      later: "A month later",
      thisMonth: "This month",
      today: "Today",
      nothing: "No goal is planned in these months.",
      noDays: "No day set",
    },
    form: {
      title: "Title",
      body: "What reaching it means",
      bodyPlaceholder: "What is true once the goal is reached, in Markdown.",
      state: "State",
      category: "Category",
      noCategory: "No category",
      startsOn: "Start day",
      dueOn: "Target day",
      set: "Set the goal",
      /** The titles of the form's parts, under the goal's text. */
      parts: { status: "Status", dates: "Dates" },
    },
  },

  work: {
    title: "My work",
    loading: "Loading your work",
    couldNotLoad: "Your work could not be loaded.",
    empty: {
      title: "Nothing is on your plate",
      body: "A task you work on or review, in any project you may see, shows up here.",
    },
    overdue: "Overdue",
    thisWeek: "Due this week",
    later: "Later",
    noDay: "No day set",
    /** The tasks in review that the reader judges (ADR-0215), over the decisions. */
    reviews: "Up for your review",
    /** The same on another member's work, for whoever oversees them (ADR-0253). */
    reviewsOfTheirs: "Up for their review",
    decisions: "Decisions waiting for you",
    noDecisions: "No decision waits for your answer.",
    inProject: (project: string) => `in ${project}`,
  },

  /** The pages of a desk (ADR-0116, ADR-0117): a member's own, beside the console's, in a console of their own. */
  desk: {
    tab: "Records and work",
    title: "Records and work",
    lead: "What you made and what became of it, and your work on the board.",
    loading: "Loading your desk",
    couldNotLoad: "Your desk could not be read from the console.",
    /** Where a person may see more projects than a visit reads. */
    projectsRead: (read: number, of: number) =>
      `Read from ${read} of your ${of} projects, by name.`,
    views: {
      aria: "Views of the desk",
      records: "Records",
      now: "On the board",
      figures: "Board figures",
      archive: "Board archive",
    },
    /** What a desk keeps (ADR-0117): what its member made and what became of it. */
    records: {
      loading: "Reading your records",
      /** In the records' place, where the read of them failed: which is no desk without records. */
      couldNotLoad: "The records could not be read.",
      /** In the collections' place, where the file that names them could not be read. */
      collectionsUnread: "Which collections the records hold could not be read.",
      /** In the items' place, and for an item asked for, where the file that holds them could not be read. */
      itemsUnread: "Its items could not be read.",
      none: {
        title: "No records here yet",
        body: "A record is what you made and what became of it: a collection of items, each with its files, where it was used and how it did. Records are files under records/ in your desk, which an agent working there writes; the first one shows up here.",
      },
      noCollections: "The records name no collection yet.",
      collections: "Collections",
      crumb: "Records",
      items: (count: number) => (count === 1 ? "1 item" : `${count} items`),
      lastMade: "last made",
      noPreview: "The preview could not be shown.",
      noSuchCollection: {
        title: "No such collection",
        body: "The records hold no collection of this name.",
      },
      noSuchItem: {
        title: "No such item",
        body: "The collection holds no item of this name.",
      },
      showItems: "Items",
      showResults: "Results",
      narrow: "Status",
      everyStatus: "Every status",
      shown: (shown: number, of: number) => `${shown} of ${of}`,
      noItems: "Nothing is recorded here yet.",
      noneOfStatus: "No item has this status.",
      madeOn: "Made on",
      about: "About it",
      note: "Note",
      links: "Links",
      task: "Task",
      taskOf: (project: string, number: number) => `#${number} in ${project}`,
      files: "Files",
      download: "Download",
      open: "Open",
      reading: "Asking for the file",
      notFetched: "Kept with git LFS and not fetched on this machine.",
      refused: "The server would not give this file.",
      unreadable: "This file could not be read.",
      uses: "Where it was used",
      noUses: "No use is recorded.",
      results: "Results",
      inAll: "In all",
      byWeek: "By week",
      byDay: "By day",
      day: "Day",
      best: "What did best",
      bestBy: "By",
      noMetrics: "This collection keeps no figures.",
      noRows: "No figures are recorded yet.",
      noFigures: {
        title: "No figures here yet",
        body: "A figure is a row of this collection's metrics.json: an item, a day and what it came to that day. An agent working in your desk writes them; the first one shows up here.",
      },
      noValue: "none",
      seconds: (amount: string) => `${amount} s`,
      percent: (amount: string) => `${amount}%`,
      problems: {
        title: "Some records could not be read",
        unreadable: (file: string) => `records/${file} could not be read.`,
        tooLarge: (file: string) => `records/${file} is larger than the pages read.`,
        notJson: (file: string) => `records/${file} is not JSON.`,
        notAsFormat: (file: string, at: string) =>
          at === ""
            ? `records/${file} is not as the format says.`
            : `records/${file} is not as the format says, at ${at}.`,
        left: (count: number) =>
          count === 1 ? "1 entry is left out." : `${count} entries are left out.`,
        check: "console desk check, run in the desk, says each thing that is wrong.",
      },
    },
    now: {
      empty: {
        title: "Nothing stands open",
        body: "A task you work on, a decision that waits for your answer and a run of yours that is open show up here.",
      },
      decisions: "Decisions waiting for you",
      runs: "Open runs",
      noRuns: "No run of yours is open.",
    },
    figures: {
      /** The stretch the figures count, over them. */
      lead: (weeks: number) => (weeks === 1 ? "This week" : `The last ${weeks} weeks`),
      tasksDone: "Tasks done",
      /** A run's ending as the name of a figure: how many ended so. */
      ended: {
        finished: "Runs finished",
        failed: "Runs failed",
        abandoned: "Runs abandoned",
      },
      weeks: "Done by week",
      byProject: "By project",
      byCategory: "By category",
      noCategory: "No category",
      none: "Nothing in these weeks.",
      done: (count: number) => `${count} done`,
      runsCount: (count: number) => (count === 1 ? "1 run" : `${count} runs`),
      partial: (tasks: number, runs: number) =>
        `Counted from the latest ${tasks} tasks and ${runs} runs of each project.`,
      empty: {
        title: "Nothing closed in these weeks",
        body: (weeks: number) =>
          `A task of yours that was done and a run of yours that ended ${weeks === 1 ? "this week" : `in the last ${weeks} weeks`} are counted here.`,
      },
    },
    archive: {
      search: "Find in the archive",
      placeholder: "Words of a title, or a number",
      find: "Find",
      tasks: "Tasks",
      runs: "Runs",
      putAway: "Put away",
      nothing:
        "Nothing is closed yet: a task you worked on that is done, dropped or put away, and a run of yours that ended, show up here.",
      nothingFound: "Nothing found by these words.",
      older: "Read older ones",
    },
    /** The first of a desk's own pages, as its shell has it until its member says what it shows (ADR-0122). */
    mine: {
      tab: "Desk",
      title: "This page is yours",
      body: "Tell your agent what you want to keep and to see here, and it builds this page from that.",
    },
    /** On the Agents page: a desk of a person's own, and what to tell an agent for one (ADR-0121, ADR-0122). */
    command: {
      title: "A desk of your own",
      line: "A place of your own to work with your agent, kept at your git account. Tell your agent, in its own chat:",
      quote: (origin: string) =>
        `Run these in order, doing what each one says before the next:\nnpm install -g @skillcdn/console\nconsole login --url ${origin}\nconsole desk --url ${origin}`,
    },
  },

  categories: {
    title: "Categories",
    list: "Categories",
    add: "Add a category",
    addAria: "Add a category",
    empty: {
      title: "No categories",
      body: "An administrator adds the first one here.",
    },
    form: {
      name: "Name",
      key: "Key",
      keyHint:
        "Lowercase letters, digits and hyphens: what the command and the filters say. It does not change.",
      color: "Colour",
      add: "Add",
    },
    nameOf: (key: string) => `Name of ${key}`,
    colorOf: (key: string) => `Colour of ${key}`,
  },

  settings: {
    title: "Settings",
    views: {
      aria: "Settings",
      workspace: "Workspace",
      notifications: "Notifications",
      sessions: "Sessions",
    },
    categories: "Categories",
    manageCategories: "Manage the categories",
    skills: "Skills",
    skillsSource: "Served by SkillCDN at",
    skillsAddress: "Default skills",
    noSkillsAddress: "No address: each project names its own, or has none.",
    skillsFromConfiguration:
      "The default is for every project that names no address of its own, which its settings take. Whoever runs the console sets the default, and where the skills are read from.",
    usage: {
      title: "What the workspace holds",
      intro:
        "What is in this workspace now, and how much of each it may hold where whoever runs the console set a bound.",
      loading: "Reading what the workspace holds",
      notLoaded: "What the workspace holds could not be read.",
      bounds: {
        projects: "Projects",
        people: "People",
        agentAccounts: "Agent accounts",
        storedBytes: "Files",
        plugins: "Plugins that are on",
      },
      of: (used: string, limit: string) => `${used} of ${limit}`,
      near: "Nearly full",
      full: "Full",
      fullNote:
        "Where people, agent accounts or plugins are full, one has to be deactivated or turned off before another is added.",
      fullKeptNote:
        "Projects and the files in them cannot be deleted here, and projects put away are counted. Where they are full, ask whoever runs the console for more room.",
    },
    directory: {
      title: "Who is in",
      intro:
        "Where the console checks who may stay signed in. Every ten minutes it reads the directory, deactivates whoever left and lets back in whoever returned.",
      organization: (name: string) => `The organization ${name} at GitHub`,
      google: (domain: string) => `Google Workspace ${domain}`,
      readAt: "Last read",
      members: (n: number) => (n === 1 ? "1 member" : `${n} members`),
      notRead: "Not read yet",
      failingSince: "Not read since",
      account: "Granted by",
      connectedBy: "Connected by",
      unconnected:
        "Not connected. The domain's accounts are checked only when they sign in: someone suspended or deleted in the Workspace keeps their sessions and tokens here. Connect it with the Google account of a Workspace administrator who can see the users.",
      connect: "Connect",
      reconnect: "Connect again",
      read: "Read now",
      disconnect: "Disconnect",
      connected: "Connected. The directory was read, and is read every ten minutes from now on.",
      disconnected:
        "Disconnected. The domain's accounts are checked only when they sign in until it is connected again.",
      notLoaded: "How who is in is read could not be loaded.",
      enableApi: "Turn on the Admin SDK API",
      failures: {
        gh: {
          unreachable:
            "GitHub could not be reached. Nothing changed; it is read again in ten minutes.",
          refused:
            "GitHub refused the console's GitHub App. Check that the app is still installed on the organization, with read access to its members.",
          empty: "GitHub listed nobody, which is a reading gone wrong: nothing changed.",
          invalid:
            "GitHub answered something unexpected. Nothing changed; it is read again in ten minutes.",
        },
        google: {
          unreachable:
            "Google could not be reached. Nothing changed; it is read again in ten minutes.",
          refused: "Google refused the grant. Connect again.",
          revoked:
            "The grant was taken back at Google: the account that gave it was removed or lost its role, or the console's access was removed. Connect again.",
          api_off:
            "The Admin SDK API is off in the Google Cloud project of the console's OAuth client. Turn it on, wait a few minutes, then connect again.",
          not_admin:
            "That Google account may not see the Workspace's users. Connect with the account of an administrator who can: a super admin, or a role that reads users.",
          domain:
            "The domain is not one of that account's Workspace. Connect with an account of the domain's Workspace.",
          empty: "Google listed nobody, which is a reading gone wrong: nothing changed.",
          invalid:
            "Google answered something unexpected. Nothing changed; it is read again in ten minutes.",
          denied: "Nothing was connected: the permission was not given at Google.",
          scope:
            "Nothing was connected: tick the permission to see the domain's users on Google's page, then connect again.",
          no_refresh:
            "Google handed over no lasting grant. Remove the console's access in that Google account's settings, then connect again.",
          expired: "The attempt took too long, or began in another tab. Connect again.",
        },
      } as {
        readonly gh: Readonly<Record<string, string>>;
        readonly google: Readonly<Record<string, string>>;
      },
    },
    skillsKeeper: {
      aria: "Who keeps the skills",
      keeper: "Kept by",
      keeperHint:
        "The member who reads and closes everyone's notes on the skills, a person or an agent account. With nobody named, the administrators read them.",
      nobody: "Nobody",
      nobodyReads: "Nobody: the administrators read the notes.",
      unseen: "A member",
      round: "Round",
      roundHint:
        "The hour, in the workspace's time zone, at which the keeper hears that notes are open: a person by a notification, an agent account by being woken. Left empty, neither.",
      noRound: "None",
      notes: "Notes",
      open: (count: number) => (count === 0 ? "None open" : `${count} open`),
      openOwn: (count: number) => (count === 0 ? "None of yours open" : `${count} of yours open`),
      save: "Save",
    },
    skillsToken: "SkillCDN token",
    skillsTokenIntro:
      "Every project that names no address of its own, and holds no token of its own, reads the default skills with this token; a public pack needs none. Connect it with a code approved at SkillCDN, or paste a token made there by hand. The console keeps the token sealed and shows it to nobody.",
    services: {
      title: "Services",
      aria: "The services agents work with",
      intro:
        "What the agents' accounts are made at. A name at a service is put together from the organization's short name, an agent's handle and the domain.",
      handle: "Short name",
      handleHint: "The organization's short name, in small letters, digits and hyphens: acme.",
      domain: "Domain",
      domainHint: "Its mail and web domain: acme.example.",
      none: "Not set",
      roles: { identity: "Sign-in", git: "Git host", messenger: "Messenger" },
      roleHints: {
        identity:
          "What an agent account signs in to this console through: one of the ways people sign in here.",
        git: "Where an agent's git account and its desk are made.",
        messenger: "Where agents talk with people and are woken from. Add each messenger they use.",
      },
      addMessenger: "Add a messenger",
      otherMessenger: "Another messenger",
      /** The button that takes a messenger off the list, said whole to who cannot see its card. */
      remove: (name: string) => `Remove ${name}`,
      noService: "None",
      other: "Another",
      otherKind: "Its name, in small letters",
      parameters: {
        organization: "Organization",
        account: "Account name",
        workspace: "Workspace address",
        server: "Server ID",
        group: "Group",
        host: "Host, where it is not gitlab.com",
        form: "Form of account",
      },
      forms: {
        user: "A person's account",
        service: "A service account",
      },
      /** How a value is found, said under its field where it is not read off a page. */
      parameterHints: {
        form: "A service account is the host's own form for a machine, and signs in at no page.",
        server:
          "Paste the link of any channel or message in the server (right-click it, or press and hold, then Copy Link). Left empty, agents are not told which server it is.",
        workspace: "The link of any channel or message there works too.",
      },
      accountHint: "A name of your own is written with {workspace}, {agent} and {domain}.",
      /** Said before it where the name cannot be put together yet, by which of the names above is missing. */
      accountWaits: {
        workspace: "An agent has a name there once the short name above is set.",
        domain: "An agent has a name there once the domain above is set.",
      },
      example: (name: string) => `An agent called mira is ${name} there.`,
      /** What a service's values are called where they are shown as they stand. */
      shown: {
        organization: "organization",
        account: "account name",
        workspace: "workspace",
        server: "server",
        group: "group",
        host: "host",
        form: "form of account",
      },
      shownForms: { user: "a person's account", service: "a service account" },
      /** Why the form will not save, said under what is wrong. */
      problems: {
        handle:
          "2 to 39 small letters, digits and hyphens, with a letter or a digit first and last.",
        domain: "The domain alone, written as acme.example.",
        kind: "Small letters, digits and hyphens, with a letter first.",
        parameters: "More values than a service takes, or one whose name is no word.",
        role: (role: string) => `This service cannot be named for ${role}.`,
        unknown: (name: string) => `This service takes no ${name}.`,
        /** What a value may be, by the field it stands in: said right under it, so without its label. */
        spelling: {
          organization:
            "Up to 39 letters, digits and hyphens, with a letter or a digit first and last: acme.",
          account: "Letters, digits and . _ - @ only, with {workspace}, {agent} and {domain}.",
          workspace: "Its address, acme.slack.com, or the link of a channel or message there.",
          server: "The link of a channel or message in the server, or its ID of 17 to 19 digits.",
          group: "Its path alone: acme, or acme/platform.",
          host: "The domain alone, without https://: gitlab.acme.example.",
          form: "One of the forms in the list.",
        },
        invitation:
          "An invitation does not say which server it is for. Paste the link of a channel or message in the server.",
        twice: (name: string) => `${name} is named above already: a messenger is named once.`,
        /** Said of a save that is not sent: somebody else added `names` while the form was open. */
        noRoom: (names: string, most: number) =>
          `Somebody else added ${names} meanwhile, and a workspace has ${most} messengers at most. Remove one, then save again.`,
      },
    },
    workspace: {
      title: "Workspace",
      aria: "Workspace settings",
      name: "Name",
      nameHint: "Shown on every page and at sign-in.",
      /** At the field, where somebody else named it while the form was open. */
      nameNow: (name: string) => `It is called ${name} by now.`,
      consoleVersion: "Console version",
      consoleTakes: (range: string) => `Takes the console command ${range}`,
      language: "Default language",
      languageHint:
        "For whoever has not chosen a language: the pages speak it to someone whose browser asks for none the console speaks, and plugins write in it to someone who has never opened the pages, in a decision, a task or a chat. Everyone who chose a language keeps their own.",
      languageNone: "Not set: English",
      peopleVisibility: "Member visibility",
      peopleVisibilityHint:
        "Whom a member sees on the People page and in the pickers: everyone of the workspace, or only the people they share a project with. An administrator always sees everyone, and a project open to the workspace has everyone in it.",
      weekStart: "The week begins on",
      weekStartHint:
        "For the calendars, My work and the agents' weekly briefing. System default follows each person's device, with the briefing on Monday.",
      timeZone: "Time zone",
      timeZoneHint:
        "The console command and the agents print moments in this zone. The pages show them in each device's own. None: the command prints them in UTC.",
      timeZoneNone: "None",
      timeZoneDevice: (zone: string) => `This device: ${zone}`,
      timeZoneUseDevice: (zone: string) => `Use this device's: ${zone}`,
      /** What the workspace says to whoever is not in (ADR-0346, ADR-0347): anyone reads these. */
      signInNote: "Sign-in page note",
      signInNoteHint:
        "One line for whoever cannot sign in: how to ask to be let in. Shown under the sign-in buttons, and to an account that was refused.",
      signInLink: "Sign-in page link",
      signInLinkHint: "An https address the note leads to.",
      contact: "Contact",
      contactHint:
        "Whom to ask about what this console keeps. Shown on the page of that name, which anyone can read.",
      policyLink: "Policy",
      policyLinkHint: "The https address of your own policy, shown on the same page.",
      lineNone: "None",
      addressProblem:
        "An address that begins with https://, its host in letters, digits, hyphens and dots, with no space and no user name or password in it",
      lineProblem: {
        unseen: "Words a reader can see",
        hidden:
          "Only characters that show. An emoji joined from several holds one that does not: use a plain one",
      },
      save: "Save the settings",
    },
  },

  rules: {
    title: "Rules",
    loading: "Loading the rules",
    couldNotLoad: "The rules could not be read.",
    console: "The console's rules always hold here. They change with the console's version.",
    added: "What this organization adds",
    nothingAdded: "This organization adds nothing to them yet.",
    add: "Add to the rules",
    read: "Read the rules",
    readConsole: "Read the console's rules",
    none: "This project adds no rules of its own; the workspace's hold.",
    write: "Write this project's rules",
    projectRules: "This project's rules",
    workspaceRules: "The workspace's rules",
    onWorkspaceSettings: "Changed on the workspace's Settings page.",
    form: {
      body: "Rules",
      hint: (max: number) =>
        `Markdown, up to ${max} characters, read by every agent that works here, with the workspace's rules: what differs in this project and nothing else. Where its work lives, the skills to load first, its pages' folders, who decides what, its language where it is another. {language} stands for the language of the person the agent works for. Nothing secret, such as a token or a password.`,
      hintAdded: (max: number) =>
        `Markdown, up to ${max} characters, read by every agent with the console's rules: what this organization asks besides. It holds where it differs from them, except for what they say never happens. {language} stands for the language of the person the agent works for. Nothing secret, such as a token or a password.`,
      save: "Save the rules",
    },
  },

  feed: {
    title: "Feed",
    list: "What happened",
    empty: "Nothing happened yet",
    console: "The console",
    operator: "Whoever runs this console",
    as: (agent: string) => `as ${agent}`,
    asTitle: "The agent the person acted through",
    via: (plugin: string) => `through ${plugin}`,
    viaTitle: "The plugin that acted for the person",
    thePlugin: (plugin: string) => `the plugin ${plugin}`,
    aTask: "a task",
    aPlugin: "a plugin",
    aTeam: "a team",
    theTeam: (team: string) => `the team ${team}`,
    /** After the sentence of a board's event a plugin caused (ADR-0052). */
    throughPlugin: (plugin: string) => `through the plugin ${plugin}`,
    everyone: "everyone",
    membersOf: (project: string) => `the members of ${project}`,
    outcome: {
      ok: "done",
      refused: "refused",
      waiting: "waiting for a decision",
      failed: "failed",
    } as Readonly<Record<string, string>>,
    aProject: "a project",
    someone: "someone",
    removedMember: "a removed member",
    something: "something",
    aQuestion: "a question",
    aFile: "a file",
    aGoal: "a goal",
    aCategory: "a category",
    thePage: (name: string) => `the page ${name}`.trimEnd(),
    role: {
      admin: "an administrator",
      owner: "an owner",
      member: "a member",
      other: "something",
    },
    field: {
      title: "the title",
      body: "the body",
      priority: "the priority",
      workers: "the workers",
      reviewer: "the reviewer",
      parentId: "what it is part of",
      links: "the links",
      name: "the name",
      description: "the description",
      visibility: "who is a member",
      skillsAddress: "the skills address",
      outcome: "what followed",
      category: "the category",
      goalId: "the goal",
      startsOn: "the start",
      dueOn: "the due date",
      state: "the state",
      color: "the colour",
      peopleVisibility: "the member visibility",
      weekStart: "the first day of the week",
      timeZone: "the time zone",
      language: "the default language",
      packToken: "the SkillCDN token",
      archived: "whether it is archived",
    } as Readonly<Record<string, string>>,
    /** What changed of a member, for `person.updated`: where a word differs from a task's or a project's. */
    personField: {
      title: "the title",
      name: "the name",
      login: "the login",
      avatar: "the avatar",
      kind: "the kind of account",
      account: "the account at a messenger",
      settings: "the settings",
      sign_in: "the product's sign-in",
      environments: "the environments it is signed in at",
    } as Readonly<Record<string, string>>,
    event: {
      personJoined: () => "joined the board",
      workspaceUpdated: (fields: string) => `changed ${fields} of the workspace`,
      roleChanged: (login: string, role: string) => `made ${login} ${role}`,
      personListed: (login: string) => `added ${login}`,
      personUnlisted: (login: string) => `took ${login} off the list`,
      personDeactivated: (login: string) => `deactivated ${login}`,
      personReactivated: (login: string) => `reactivated ${login}`,
      erasureAsked: (login: string, day: string | undefined) =>
        day === undefined
          ? `scheduled the erasure of ${login}`
          : `scheduled the erasure of ${login} for ${day}`,
      erasureCalledOff: (login: string) => `canceled the erasure of ${login}`,
      personErased: () => "erased a member",
      managerChanged: (login: string, manager: string) => `set ${login}'s manager to ${manager}`,
      managerCleared: (login: string) => `cleared ${login}'s manager`,
      emailChanged: (login: string) => `changed ${login}'s work email`,
      emailCleared: (login: string) => `cleared ${login}'s work email`,
      accountLinked: (login: string, messenger: string, account: string) =>
        `said that the account ${account} at ${messenger} is ${login}'s`,
      accountUnlinked: (login: string, messenger: string, account: string) =>
        `said that the account ${account} at ${messenger} is ${login}'s no longer`,
      personUpdated: (fields: string, login: string) => `changed ${fields} of ${login}`,
      /** How an agent account stands now (ADR-0085): said by the account itself, or of `agent` by another. */
      agentRunning: (agent: string | undefined) =>
        agent === undefined ? "is running" : `found ${agent} running`,
      agentStopped: (agent: string | undefined) =>
        agent === undefined ? "stopped" : `found ${agent} stopped`,
      agentRefused: (agent: string | undefined) =>
        agent === undefined
          ? "was refused by its model, and waits"
          : `found ${agent} refused by its model`,
      agentFailed: (agent: string | undefined) =>
        agent === undefined ? "cannot go on, and waits" : `found ${agent} unable to go on`,
      agentUnheard: (agent: string | undefined) =>
        agent === undefined ? "is not heard from" : `has not heard from ${agent}`,
      /** The end of an agent account's sign-in to its product is close (ADR-0261): said by the account itself, or of `agent` by another, with the day where one is known. */
      agentSignInEnding: (agent: string | undefined, day: string | undefined) => {
        const ends = day === undefined ? "soon" : `on ${day}`;
        return agent === undefined
          ? `says its sign-in to its product ends ${ends}`
          : `says the sign-in of ${agent} to its product ends ${ends}`;
      },
      /** A product's sign-in that a person linked for an agent account at the console is no longer good (ADR-0389). */
      agentSignInEnded: (agent: string | undefined) =>
        agent === undefined
          ? "says its sign-in to its product has ended"
          : `says the sign-in of ${agent} to its product has ended`,
      /** A move of an agent account that somebody asked for (ADR-0392): what became of it, said by the account itself or of `agent` by another. */
      agentMove: (
        change: string | undefined,
        agent: string | undefined,
        to: "cloud" | "machine",
      ) => {
        const there = to === "cloud" ? "its product's cloud" : "a machine";
        const its = agent ?? "itself";
        return change === "help"
          ? `needs a hand before it moves to ${there}`
          : change === "place"
            ? `is ready to move to ${there}, and something it needs there is missing`
            : change === "moved"
              ? `moved ${its} to ${there}`
              : change === "called_off"
                ? `called off the move of ${its} to ${there}`
                : `asked ${its} to move to ${there}`;
      },
      /** How who is in is read (ADR-0242, ADR-0243), of the organization at GitHub or the Google Workspace directory. */
      directoryConnected: () => "connected the Google Workspace directory",
      directoryDisconnected: () => "disconnected the Google Workspace directory",
      directoryUnconnected: () =>
        "checks the Google Workspace accounts only when they sign in: its directory is not connected",
      directoryFailing: (directory: string) => `has not read ${directory} for hours`,
      directoryRevoked: (directory: string) =>
        `lost the grant to read ${directory}, which is to be connected again`,
      directoryRead: (directory: string) => `read ${directory} again`,
      theOrganization: "the organization at GitHub",
      theWorkspace: "the Google Workspace directory",
      /** What the workspace holds came near what it may (ADR-0365): which, by its name here. */
      boundNear: (bound: string) =>
        `found that the workspace holds nearly as many ${bound} as it may`,
      bounds: {
        projects: "projects",
        people: "people",
        agentAccounts: "agent accounts",
        storedBytes: "bytes of files",
        plugins: "plugins turned on",
      },
      /** The round of a keeper of the skills no runner here wakes (ADR-0178). */
      notesWaiting: () => "found notes waiting for whoever keeps the skills",
      teamCreated: (team: string) => `made the team ${team}`,
      teamRenamed: (from: string, team: string) => `renamed the team ${from} to ${team}`,
      teamRemoved: (team: string) => `deleted the team ${team}`,
      teamMemberAdded: (login: string, team: string) => `put ${login} in the team ${team}`,
      teamMemberRemoved: (login: string, team: string) => `took ${login} out of the team ${team}`,
      projectCreated: (project: string) => `made the project ${project}`,
      projectUpdated: (fields: string, project: string) =>
        `changed ${fields} of the project ${project}`,
      projectArchived: (project: string) => `archived the project ${project}`,
      projectRestored: (project: string) => `restored the project ${project}`,
      memberAdded: (login: string, project: string, role: string) =>
        `added ${login} to ${project} as ${role}`,
      memberChanged: (login: string, role: string, project: string) =>
        `made ${login} ${role} of ${project}`,
      memberRemoved: (login: string, project: string) => `removed ${login} from ${project}`,
      categoryCreated: (category: string) => `made the category ${category}`,
      categoryUpdated: (fields: string, category: string) =>
        `changed ${fields} of the category ${category}`,
      categoryRemoved: (category: string) => `removed the category ${category}`,
      goalCreated: (goal: string) => `set the goal ${goal}`,
      goalUpdated: (fields: string, goal: string) => `changed ${fields} of the goal ${goal}`,
      taskCreated: (task: string) => `wrote ${task}`,
      taskMoved: (task: string, from: string, to: string) => `moved ${task} from ${from} to ${to}`,
      taskUpdated: (fields: string, task: string) => `changed ${fields} of ${task}`,
      taskCommented: (task: string, excerpt: string | undefined) =>
        `commented on ${task}${excerpt === undefined || excerpt === "" ? "" : `: ${excerpt}`}`,
      taskArchived: (task: string) => `put ${task} away`,
      taskRestored: (task: string) => `brought ${task} back`,
      decisionRaised: (question: string) => `asked: ${question}`,
      decisionAnswered: (question: string, option: string) => `answered "${question}": ${option}`,
      /** An answer a member gave an agent account elsewhere, which the account wrote down. */
      decisionRelayed: (question: string, option: string, member: string) =>
        `wrote down ${member}'s answer to "${question}": ${option}`,
      decisionAddressed: (question: string, deciders: string) =>
        `passed the decision "${question}" to ${deciders}`,
      decisionUpdated: (fields: string, question: string) =>
        `wrote ${fields} of the decision "${question}"`,
      runStarted: (task: string) => `started on ${task}`,
      runReported: (task: string, excerpt: string | undefined) =>
        `reported on ${task}${excerpt === undefined ? "" : `: ${excerpt}`}`,
      runHandedIn: (label: string, task: string) => `handed in ${label} on ${task}`,
      runTakenOver: (task: string, agent: string) => `took over ${task} from ${agent}`,
      runFinished: (task: string) => `finished ${task}`,
      runFailed: (task: string) => `failed on ${task}`,
      runAbandoned: (task: string) => `gave up on ${task}`,
      runUnheard: (task: string, agent: string) =>
        `ended the run of ${agent} on ${task}, not heard from for too long`,
      documentWritten: (page: string, version: number | undefined) =>
        `wrote ${page}${version === undefined ? "" : `, version ${version}`}`,
      documentArchived: (page: string) => `archived ${page}`,
      documentRestored: (page: string) => `restored ${page}`,
      fileAttached: (label: string, page: string) => `attached ${label} to ${page}`,
      pluginEnabled: (plugin: string) => `enabled the plugin ${plugin}`,
      pluginDisabled: (plugin: string) => `disabled the plugin ${plugin}`,
      pluginConsented: (plugin: string) => `changed the capabilities of the plugin ${plugin}`,
      pluginConfigured: (fields: string, plugin: string) =>
        `changed ${fields} of the plugin ${plugin}`,
      pluginSealed: (fields: string, plugin: string, host: string) =>
        `stored ${fields} of the plugin ${plugin}, received from ${host}`,
      pluginGranted: (role: string, who: string, plugin: string) =>
        `gave ${who} the role ${role} in the plugin ${plugin}`,
      pluginRevoked: (role: string, who: string, plugin: string) =>
        `took the role ${role} from ${who} in the plugin ${plugin}`,
      pluginUpgraded: (plugin: string, version: string) =>
        `brought the plugin ${plugin} to ${version}`,
      pluginCommand: (command: string, plugin: string, outcome: string) =>
        `ran ${command} of the plugin ${plugin}: ${outcome}`,
      /** A notice of a plugin the console told members of (ADR-0337): its name by language. */
      pluginNotified: (plugin: string, notice: Readonly<Record<string, string>>) =>
        `told members of a notice of the plugin ${plugin}: ${notice.en ?? ""}`,
      pluginPurged: (plugin: string) => `purged the plugin ${plugin}: everything it kept is gone`,
      pluginRecovered: (plugin: string) => `the plugin ${plugin} works again`,
      pluginFailed: (plugin: string, problem: string) => `the plugin ${plugin} failed: ${problem}`,
      /** A plugin was ended: why, in the words of `common.pluginEnd`, and the job it was in, or the hook, whose event is skipped then. */
      pluginEnded: (
        plugin: string,
        why: string,
        during: { readonly kind: string; readonly name: string } | undefined,
      ) =>
        `the plugin ${plugin} was ended${during?.kind === "job" ? ` in its job ${during.name}` : during?.kind === "hook" ? `, and an event (${during.name}) was skipped` : ""}: ${why}. If this goes on, tell whoever makes the plugin`,
      /** An event of a kind this page has no words for: the console is newer. */
      unknown: (kind: string) => `did something this page has no words for yet: ${kind}`,
    },
  },

  archive: {
    title: "Archived tasks",
    loading: "Loading the archive",
    couldNotLoad: "The archived tasks could not be read.",
    empty: {
      title: "Nothing is put away",
      body: "A task is put away from its page or its card, with its goal once the goal is closed, or by the console a while after it was done or dropped.",
    },
    since: "put away",
    restore: "Bring back",
  },

  runs: {
    for: "for",
    since: "since",
    until: "until",
    lastHeard: "last heard",
    markAbandoned: "Mark abandoned",
    waitingForDecision: "Waiting for a decision",
    answerIt: "answer it",
    reports: "Reports",
    handedIn: "Handed in",
    picture: (name: string) => `The picture ${name}`,
    label: (agent: string, name: string) => `${agent} for ${name}`,
  },

  comments: {
    title: "Discussion",
    empty: "Nothing was said yet.",
    one: "Comment",
    write: "Write a comment",
    placeholder: "A word in the discussion, in Markdown.",
    files: "Files",
    chooseFiles: "Add files",
    /** What the list offered as an `@` is typed is called, and what the form says of it. */
    people: "Who to name",
    nameHint: "@ and a name tells that member.",
    hint: "A picture pasted or chosen here goes with the comment; ![words](its name) places it in the text.",
    removeFile: (name: string) => `Take ${name} out`,
    picture: (name: string) => `The picture ${name}`,
    label: (name: string) => `A comment by ${name}`,
  },
  icons: {
    none: "No icon",
    search: "Find an icon",
    nothingFound: "No icon by those words",
    // What a group of the pack is called: by the key `groups.json` gives it.
    groups: {
      actions: "Actions",
      directions: "Directions",
      people: "People and organization",
      work: "Work",
      office: "Dates and office",
      files: "Text and files",
      messages: "Messages",
      states: "States and marks",
      tools: "Settings and tools",
      devices: "Devices",
    },
    // The words a glyph is also found by, beside its name. A glyph without a line here is
    // found by its name alone; one added here is added to every other pack.
    words: {
      plus: "add new create",
      minus: "remove subtract less",
      close: "x cancel dismiss",
      check: "done tick yes ok confirm",
      edit: "pencil write change rename",
      trash: "delete remove bin",
      copy: "duplicate clipboard",
      search: "find magnifier look",
      filter: "funnel narrow",
      sort: "order arrange",
      refresh: "reload sync again update",
      undo: "back revert",
      redo: "again forward",
      download: "save get",
      upload: "put attach",
      "external-link": "open new window outside",
      send: "paper plane message submit",
      more: "menu dots ellipsis",
      "more-vertical": "menu dots",
      "arrow-up": "north top",
      "arrow-down": "south bottom",
      "arrow-left": "back previous west",
      "arrow-right": "forward next east",
      "chevron-up": "caret fold",
      "chevron-down": "caret open dropdown",
      "chevron-left": "caret back previous",
      "chevron-right": "caret forward next",
      collapse: "fold close shrink",
      expand: "unfold open grow",
      person: "user member account profile",
      people: "users members group",
      agent: "ai robot bot assistant",
      team: "organization hierarchy structure department",
      admin: "administrator shield security owner",
      task: "todo checkbox work item",
      decision: "choice fork branch question",
      run: "play start session",
      goal: "target aim objective",
      calendar: "date day schedule month",
      clock: "time hour due history",
      flag: "mark priority milestone",
      board: "kanban columns",
      list: "rows items bullets",
      chart: "bars graph statistics figures",
      document: "page doc text note",
      file: "blank page",
      folder: "directory group",
      image: "picture photo",
      video: "film camera recording",
      attachment: "paperclip file attach",
      link: "chain url address",
      comment: "speech bubble discussion reply talk",
      code: "brackets developer source",
      "list-numbered": "ordered numbers steps",
      quote: "citation blockquote",
      mail: "email envelope letter",
      bookmark: "save keep favourite",
      info: "information about note",
      warning: "caution alert triangle",
      error: "failed problem cross",
      success: "done passed ok",
      lock: "private closed secure",
      unlock: "open public",
      eye: "show visible watch view",
      "eye-off": "hide hidden invisible",
      "bell-off": "notification mute silent quiet off",
      bell: "notification alert remind",
      star: "favourite rate important",
      spark: "ai sparkle magic new",
      settings: "gear cog preferences configure",
      plugin: "plug extension connect",
      key: "password credential access",
      token: "secret password credential",
      skill: "book guide manual knowledge",
      pack: "box package cube bundle",
      home: "house front start",
      project: "briefcase work portfolio",
      globe: "world web language public internet",
      desktop: "computer monitor screen",
      handheld: "phone mobile device",
      server: "machine host database rack",
      leave: "holiday vacation sun day off",
      notice: "announcement megaphone news",
      approval: "stamp sign approve",
      messenger: "chat conversation talk messages",
      finance: "money cash payment budget accounting",
      customer: "contact card client",
    } as Readonly<Record<string, string>>,
  },
  /** A text somebody wrote, as it is drawn. */
  prose: {
    misses: "Some words of this text are not shown here. See the original",
  },
  pictures: {
    open: (name: string) => `Open the picture ${name}`,
    label: (name: string) => `The picture ${name}, large`,
    close: "Close",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Fit to the screen",
    file: "Open the file itself",
    hint: "Zoom with the wheel, the buttons or two fingers; drag to move; Escape closes.",
  },

  skills: {
    loading: "Loading the skills",
    list: "Skills",
    noAddress: {
      title: "No skills address yet",
      body: "A project names a repository served by SkillCDN in its settings. Whoever runs the console can name one for every project that names none.",
    },
    servedBy: "Served by",
    at: "at",
    connect:
      "An agent reads these with the console command (console skill <path>), or through its own MCP connection to this address, which a person makes once:",
    connectLink: "how, on the address's page at SkillCDN",
    fromMachine: "Read from a directory on the console's machine, at",
    connectLocal:
      "An agent reads these with the console command (console skill <path>); the pack is on the console's machine and nowhere else.",
    localStatus: {
      not_found:
        "No pack is served from the console's machine at this address: whoever runs the console puts it in the packs directory, as <owner>/<name>.",
      unavailable: "The pack could not be read from the console's machine. Look again later.",
    } as Partial<Record<SkillsStatus, string>>,
    status: {
      indexing: "SkillCDN is still indexing the repository. Look again in a moment.",
      failed: "SkillCDN could not index the repository. What it found is on the address's page.",
      not_found:
        "SkillCDN does not serve this address to the console: there is nothing there, or the pack is private and no SkillCDN token reads it, the project's own or the workspace's. An owner connects one on the Settings page, with a code approved at SkillCDN.",
      token_invalid:
        "The SkillCDN token the pack is read with no longer works at SkillCDN: it expired, was removed, or its maker lost the repository. An owner sets a new one on the Settings page.",
      unavailable: "SkillCDN could not be reached. The skills are as they were; look again later.",
    },
    none: {
      title: "No skills at this address",
      body: "The repository is served, and SkillCDN found no skill in it.",
    },
    notes: {
      title: "Skill notes",
      loading: "Loading the notes",
      couldNotLoad: "The notes could not be read.",
      keptBy: "The skills are kept by",
      keptUnseen: "A member keeps the skills.",
      keptByNobody: "Nobody keeps the skills: the administrators read the notes.",
      everyones: "Everyone's notes, the oldest first.",
      own: "Your notes and those your agents left in your name, the oldest first. Whoever keeps the skills reads everyone's.",
      closing:
        "A note is closed once, with what became of it: Done where what it asked for is in the skills or before a person as a proposal, Drop where nothing follows.",
      closingOwn: "A note taken back is closed for good, and stands as dropped.",
      showClosed: "Show the closed ones too",
      empty: {
        title: "No open notes",
        body: "An agent leaves one where a run showed a skill wrong or lacking, or where no skill fit the job.",
      },
      noSkill: "A job no skill fit",
      someone: "A member",
      project: (key: string) => `from ${key}`,
      state: { open: "Open", done: "Done", dropped: "Dropped" },
      closedBy: (name: string) => `closed by ${name}`,
      closeAria: "Close the note",
      outcome: "What became of it",
      outcomePlaceholder: "In a sentence or two",
      done: "Done",
      drop: "Drop",
      takeBack: "Take back",
    },
  },

  docs: {
    title: "Docs",
    newPage: "New page",
    newPageAria: "New page",
    facts: "About this page",
    editPageAria: "Edit the page",
    writeIt: "Write it",
    found: "Pages found",
    searchLabel: "Find pages",
    searchPlaceholder: "Find pages by their words",
    find: "Find",
    searching: "Searching",
    loading: "Loading the documents",
    pagesWith: (words: string) => `Pages with "${words}"`,
    noPageHasWords: "No page has these words",
    couldNotLoad: "The documents could not be loaded.",
    searchFailed: "The search did not go.",
    emptyRoot: {
      title: "No pages yet",
      body: "Write the first one: what the project rests on, in Markdown, at a path of its own.",
    },
    /** The same place in an archived project, which is written in by nobody (ADR-0193). */
    emptyArchived: {
      title: "No pages",
      body: "No page was written in this project before it was archived.",
    },
    /** Over the form of a new page, where one stands at its path; beside it, and over any page that moved on, the way to it. */
    taken:
      "There is a page at this path already. Open it and add your words there, or choose another path.",
    openPage: "Open the page",
    emptyPath: {
      title: "No page at this path",
      body: "Nothing is written here yet, and no folder of that name holds a page.",
    },
    folders: "Folders",
    pages: "Pages",
    archived: "Archived",
    version: (n: number) => `v${n}`,
    versionWord: "version",
    writtenBy: "written by",
    author: "Written by",
    versionOf: (n: number, of: number) => `Version ${n} of ${of}`,
    showLatest: "Show the latest",
    /** Over the latest version, shown where an earlier one the address asks for could not be read. */
    versionCouldNotLoad: (n: number) => `Version ${n} could not be read. The latest is shown.`,
    /** The same, where the page has no version of that number. */
    noSuchVersion: (n: number) => `This page has no version ${n}. The latest is shown.`,
    /** Under Versions, where the list of them could not be read. */
    versionsCouldNotLoad: "The versions could not be read.",
    archivedNotice: "This page is archived: out of the folders and the search, and not written to.",
    archive: "Archive",
    restore: "Restore",
    nothingOnPage: "Nothing is written on this page yet.",
    refersTo: "Refers to",
    noPageThereYet: "no page there yet",
    referredToBy: "Referred to by",
    decisionPrefix: "Decision: ",
    files: "Files",
    fileToAttach: "A file to attach",
    chooseFile: "Choose a file",
    noFileChosen: "No file chosen",
    labelPlaceholder: "What to call it, if not its name",
    attach: "Attach",
    by: "by",
    versions: "Versions",
    asAgentTitle: "The agent the person wrote it through",
    form: {
      path: "Path",
      pathHint:
        "Lowercase letters, digits and hyphens, with slashes between folders. It does not change once written.",
      title: "Title",
      body: "Body",
      bodyPlaceholder:
        "Markdown. A link to another page's path, such as guides/onboarding, refers to that page.",
      pictures: "Pictures",
      addPictures: "Add pictures",
      pictureHint:
        "A picture pasted or chosen here is attached to the page once it is written; ![words](its name) places it in the text.",
      removeFile: (name: string) => `Take ${name} out`,
      write: "Write the page",
      writeVersion: "Write a new version",
    },
  },

  /**
   * What the console itself says is broken, about to end or new (ADR-0404), by the notice's key
   * and by what it is of: what it is called, and the sentence, which carriers send as it is.
   */
  notices: {
    list: "To look at",
    /** When it began, after the sentence. */
    since: (moment: string) => `Since ${moment}.`,
    hosting: {
      action: "Open the agent accounts",
      over: {
        name: "The console runs agent accounts again",
        says: () =>
          "The console runs its agent accounts again. What waited for them comes in order.",
      },
      away: {
        name: "The console runs no agent accounts now",
        says: () =>
          "What runs agent accounts at the console is not there, so none of those there works. What comes for them waits. Whoever operates the console starts it.",
      },
    },
    account: {
      action: "Open the account",
      over: {
        name: "An agent account runs again",
        says: ({ who }: NoticeOf) => `${who} runs again.`,
      },
      waits: {
        name: "An agent account does not start at the console",
        says: ({ who }: NoticeOf) => `${who} does not start at the console. Its settings say why.`,
      },
      unheard: {
        name: "An agent account is not heard from",
        says: ({ who, atConsole }: NoticeOf) =>
          atConsole
            ? `${who} is not heard from. Start it again on its page.`
            : `${who} is not heard from. See whether its machine is on and its runner runs there.`,
      },
      model_refused: {
        name: "An agent account cannot use its model",
        says: ({ who }: NoticeOf) =>
          `${who}: its product refused the model it is set to. Choose another in its settings.`,
      },
      start: {
        name: "An agent account did not start",
        says: ({ who }: NoticeOf) => `${who}: its product does not start.`,
      },
      crashed: {
        name: "An agent account stopped",
        says: ({ who }: NoticeOf) => `${who}: its product ended unexpectedly.`,
      },
      usage_limit: {
        name: "An agent account is at its usage limit",
        says: ({ who, window, until }: NoticeOf) =>
          `${who} is at its product's usage limit${window === undefined ? "" : `, ${window}`}. It goes on by itself${until === undefined ? "" : ` at ${until}`}.`,
      },
      cut_again: {
        name: "An agent account's work is cut again and again",
        says: ({ who }: NoticeOf) =>
          `${who}: its work was cut each time its runner went on with it, so the runner no longer does by itself. A message to the account has it try again at once.`,
      },
      other: {
        name: "An agent account does not run",
        says: ({ who }: NoticeOf) => `${who} does not run.`,
      },
      stopped: { name: "An agent account was stopped", says: asTheFeed },
      was_cut: { name: "An agent account's work was cut", says: asTheFeed },
      move_help: { name: "An agent account needs a hand to move", says: asTheFeed },
      move_place: { name: "Something is missing where an agent account moves to", says: asTheFeed },
      move_moved: { name: "An agent account moved", says: asTheFeed },
      move_called_off: { name: "An agent account's move was called off", says: asTheFeed },
    },
    sign_in: {
      action: "Open its settings",
      over: {
        name: "An agent account is signed in again",
        says: ({ who }: NoticeOf) => `${who}: the sign-in of its product is good again.`,
      },
      ending: {
        name: "An agent account's sign-in ends soon",
        says: ({ who, atConsole, until }: NoticeOf) =>
          atConsole
            ? `${who}: the sign-in you linked for its product ends ${until ?? "soon"}. Link it again before then, and it works on without a pause.`
            : `${who}: the sign-in of its product ends ${until ?? "soon"}. The account renews it itself, and asks you for a step only a person can take.`,
      },
      ended: {
        name: "An agent account's sign-in ended",
        says: ({ who, atConsole }: NoticeOf) =>
          atConsole
            ? `${who}: the sign-in linked for its product ended. Link one again; what comes meanwhile waits in order.`
            : `${who}: its product is not signed in. Sign it in again on its machine.`,
      },
      left: {
        name: "An agent account's sign-in is good no more",
        says: ({ who }: NoticeOf) =>
          `${who}: whoever linked its product's sign-in does not supervise the account any more. Link one of yours.`,
      },
    },
    environment: {
      action: "Open its settings",
      over: {
        name: "A cloud environment is signed in again",
        says: ({ who }: NoticeOf) => `${who}: its cloud environment has a sign-in that is good.`,
      },
      ending: {
        name: "A cloud environment's sign-in ends soon",
        says: ({ who, name, until }: NoticeOf) =>
          `${who}: the sign-in of its cloud environment${name === "" ? "" : ` “${name}”`} ends ${until ?? "soon"}. Make a new one before then.`,
      },
      ended: {
        name: "A cloud environment's sign-in ended",
        says: ({ who, name }: NoticeOf) =>
          `${who}: the sign-in of its cloud environment${name === "" ? "" : ` “${name}”`} ended. Make a new one to have it work there again.`,
      },
      left: {
        name: "A cloud environment's sign-in is good no more",
        says: ({ who, name }: NoticeOf) =>
          `${who}: whoever made the sign-in of its cloud environment${name === "" ? "" : ` “${name}”`} does not supervise the account any more. Make a new one.`,
      },
    },
    token: {
      action: "Open the connected agents",
      ending: {
        name: "A token of yours ends soon",
        says: ({ name, until }: NoticeOf) =>
          `The token${name === "" ? "" : ` “${name}”`} an agent acts as you with ends ${until ?? "soon"}. Connect the agent again before then, or make another token.`,
      },
      ended: {
        name: "A token of yours ended",
        says: ({ name }: NoticeOf) =>
          `The token${name === "" ? "" : ` “${name}”`} an agent acted as you with ended, so the console refuses it. Connect the agent again, or make another token.`,
      },
    },
    console_sign_in: {
      action: "Open its settings",
      over: {
        name: "Another console takes an agent account again",
        says: ({ who }: NoticeOf) =>
          `${who} is signed in again at another console that had refused it.`,
      },
      signed_out: {
        name: "Another console refuses an agent account",
        says: ({ who, name }: NoticeOf) =>
          name === ""
            ? `Another console does not take ${who}'s sign-in. What waits there does not reach the account. Its settings say which.`
            : `Another console (${name}) does not take ${who}'s sign-in. What waits there does not reach the account. Sign it in there again.`,
      },
    },
    wake_source: {
      action: "Open its settings",
      over: {
        name: "An agent account's messenger is connected again",
        says: ({ who, name }: NoticeOf) => `${who} listens at ${name} again.`,
      },
      no_token: {
        name: "An agent account's messenger has no token",
        says: ({ who, name }: NoticeOf) =>
          `${who} does not listen at ${name}: its secrets hold no token for it.`,
      },
      not_a_token: {
        name: "An agent account's messenger token is wrong",
        says: ({ who, name }: NoticeOf) =>
          `${who} does not listen at ${name}: what its secrets hold for it is no token. Put the right one in its place.`,
      },
      token_refused: {
        name: "An agent account's messenger token is refused",
        says: ({ who, name }: NoticeOf) =>
          `${who} does not listen at ${name}, which refuses its token. Put a new one in its secrets.`,
      },
      intent_off: {
        name: "An agent account cannot read its messenger",
        says: ({ who, name }: NoticeOf) =>
          `${who} does not listen at ${name}: its app there may not read what messages say. Turn that on in the app's settings at ${name}.`,
      },
      other: {
        name: "An agent account's messenger is not connected",
        says: ({ who, name }: NoticeOf) => `${who} does not listen at ${name}: it cannot connect.`,
      },
    },
    directory: {
      action: "Open the settings",
      /** What is read of who is in, by the provider whose it is. */
      which: { google: "the Google Workspace directory", gh: "the organization at the git host" },
      over: {
        name: "Who is in is checked again",
        says: ({ name }: NoticeOf) => `The console reads ${name} again.`,
      },
      failing: {
        name: "Who is in cannot be checked",
        says: ({ name }: NoticeOf) =>
          `The console cannot read ${name}, so it does not see who leaves.`,
      },
      revoked: {
        name: "Who is in cannot be checked",
        says: ({ name }: NoticeOf) =>
          `The console may not read ${name} any more, so it does not see who leaves. Connect it again.`,
      },
      unconnected: {
        name: "Who leaves is not seen",
        says: ({ name }: NoticeOf) =>
          `The console is not connected to ${name}, so it does not see who leaves. Connect it.`,
      },
    },
    plugin: {
      action: "Open the plugin",
      over: {
        name: "A plugin works again",
        says: ({ name }: NoticeOf) => `${name} works again.`,
      },
      failed: {
        name: "A plugin does not work",
        says: ({ name, why }: NoticeOf) =>
          `${name} does not work.${why === undefined ? "" : ` ${why}`}`,
      },
      needs_consent: {
        name: "A plugin is off until you allow it",
        says: ({ name }: NoticeOf) =>
          `${name}: its new version asks for more than it was allowed, and is off until an administrator allows it.`,
      },
      behind: {
        name: "A plugin's update did not finish",
        says: ({ name }: NoticeOf) =>
          `${name}: its records were not brought to its new version, so parts of it may not work. Its page says why.`,
      },
      job: {
        name: "A plugin's job fails",
        says: ({ name }: NoticeOf) => `${name}: a job of it fails each time it runs.`,
      },
      missing: {
        name: "A plugin is gone",
        says: ({ name }: NoticeOf) => `${name} is on, and this version of the console has it not.`,
      },
    },
    bound: {
      action: "Open the settings",
      near: {
        name: "The workspace is nearly full",
        says: ({ name }: NoticeOf) => `The workspace is past 80% of its limit on ${name}.`,
      },
    },
    joined: {
      action: "See who is in",
      joined: {
        name: "A new member came in",
        says: ({ who }: NoticeOf) => `${who} came in.`,
      },
      several: {
        name: "New members came in",
        says: ({ who, count }: NoticeOf) => `${who} and ${count - 1} more came in.`,
      },
    },
  },

  /** The front page as the person arranges it (ADR-0061). */
  home: {
    /** What the plugins have to say to the reader, over the tiles (ADR-0337). */
    notices: {
      list: "From your plugins",
      /** What a notice says, after the plugin that says it. */
      said: (plugin: string, about: string) => `${plugin} · ${about}`,
      /** The button of a notice whose plugin gives it no word of its own. */
      action: "Open",
      close: "Close",
      closeNamed: (notice: string) => `Close: ${notice}`,
      /** The way to those folded away. */
      more: (n: number) => `Show ${n} more`,
      /** Under all that are shown, where the console has more of them than it answers at once. */
      beyond: (n: number) => `${n} more after these.`,
    },
    edit: "Edit layout",
    hint: "Drag to move. Pick a size at the top right; × takes a tile off this page.",
    /** Puts the page back as it stands for someone who has arranged nothing, kept by Done (ADR-0109). */
    reset: "Reset to default",
    /** Closes the page up where it has gaps: each tile moved up into the room the others leave it, at the size it has, none further down (ADR-0147). */
    tidy: "Close the gaps",
    done: "Done",
    add: "Add",
    remove: "Remove from this page",
    size: "Size",
    /** The one button of a tile a cell wide, which opens the list of its sizes: the size it has. */
    sizeIs: (size: string) => `Size: ${size}`,
    sizes: {
      icon: "Icon",
      small: "Small",
      medium: "Medium",
      large: "Large",
      wide: "Wide",
      full: "Full",
    },
    /** A project's tile at a glance of its board (ADR-0105). */
    glance: {
      working: "In progress",
      review: "In review",
      decisions: "Decisions",
      tasks: "Tasks in progress",
      reviewTasks: "Waiting for review",
      roadmap: "Roadmap",
      more: (count: number) => `${count} more`,
      noTasks: "Nothing in progress",
      noGoals: "No goal ahead",
      done: (done: number, total: number) => `${done} of ${total} done`,
      /** What a tile at a glance is called for whoever cannot see it: the project and its three figures. */
      named: (project: string, key: string, working: number, review: number, decisions: number) =>
        `${project} (${key}). In progress ${working}, in review ${review}, decisions waiting ${decisions}.`,
      /** The same before its board is read. */
      namedAlone: (project: string, key: string, decisions: number) =>
        `${project} (${key}). Decisions waiting ${decisions}.`,
    },
  },

  /** The names an agent account is proposed (ADR-0084), by the handle each gives: spelled in every pack. */
  persona: {
    names: {
      mira: "Mira",
      juno: "Juno",
      vesta: "Vesta",
      ceres: "Ceres",
      pallas: "Pallas",
      hebe: "Hebe",
      flora: "Flora",
      metis: "Metis",
      thetis: "Thetis",
      themis: "Themis",
      thalia: "Thalia",
      leda: "Leda",
      nysa: "Nysa",
      leto: "Leto",
      klio: "Klio",
      dione: "Dione",
      thyra: "Thyra",
      elpis: "Elpis",
      erato: "Erato",
      niobe: "Niobe",
      arete: "Arete",
      tyche: "Tyche",
      sita: "Sita",
      nuwa: "Nuwa",
      siwa: "Siwa",
      ino: "Ino",
      urda: "Urda",
      kolga: "Kolga",
      iduna: "Iduna",
      zelia: "Zelia",
      lomia: "Lomia",
      sirona: "Sirona",
      polana: "Polana",
      atala: "Atala",
      atira: "Atira",
      hathor: "Hathor",
      bennu: "Bennu",
      ryugu: "Ryugu",
      palma: "Palma",
      bruna: "Bruna",
      io: "Io",
      rhea: "Rhea",
      selene: "Selene",
      thia: "Thia",
      ara: "Ara",
      lotis: "Lotis",
      nephele: "Nephele",
      pythia: "Pythia",
      pomona: "Pomona",
      bellona: "Bellona",
      fides: "Fides",
      danae: "Danae",
      klotho: "Klotho",
      semele: "Semele",
      hektor: "Hektor",
      irene: "Irene",
      psyche: "Psyche",
      kalliope: "Kalliope",
      circe: "Circe",
      daphne: "Daphne",
      hestia: "Hestia",
      melete: "Melete",
      cybele: "Cybele",
      feronia: "Feronia",
      thisbe: "Thisbe",
      undina: "Undina",
      arethusa: "Arethusa",
      klymene: "Klymene",
      camilla: "Camilla",
      hecuba: "Hecuba",
      lydia: "Lydia",
      amalthea: "Amalthea",
      peitho: "Peitho",
      lachesis: "Lachesis",
      antigone: "Antigone",
      adeona: "Adeona",
      lucina: "Lucina",
      erigone: "Erigone",
      loreley: "Loreley",
      rhodope: "Rhodope",
      ophelia: "Ophelia",
      baucis: "Baucis",
      phaedra: "Phaedra",
      ismene: "Ismene",
      philomela: "Philomela",
      penelope: "Penelope",
      callisto: "Callisto",
      bianca: "Bianca",
      agathe: "Agathe",
      honoria: "Honoria",
      hypatia: "Hypatia",
      vanadis: "Vanadis",
      mathilde: "Mathilde",
      anahita: "Anahita",
      clorinde: "Clorinde",
      clarissa: "Clarissa",
      roxane: "Roxane",
      leona: "Leona",
      gudrun: "Gudrun",
      ostara: "Ostara",
      melusina: "Melusina",
      xanthe: "Xanthe",
      diotima: "Diotima",
      gratia: "Gratia",
      signe: "Signe",
      saskia: "Saskia",
      egeria: "Egeria",
      melpomene: "Melpomene",
      armida: "Armida",
      pamina: "Pamina",
      suleika: "Suleika",
      kythera: "Kythera",
      dulcinea: "Dulcinea",
      sidonia: "Sidonia",
      thekla: "Thekla",
      tomyris: "Tomyris",
      charis: "Charis",
      moira: "Moira",
      berenike: "Berenike",
      amata: "Amata",
      merope: "Merope",
      vigdis: "Vigdis",
      azalea: "Azalea",
      reseda: "Reseda",
      tulipa: "Tulipa",
      arnica: "Arnica",
      sakuntala: "Sakuntala",
      nocturna: "Nocturna",
      elara: "Elara",
      carme: "Carme",
      ananke: "Ananke",
      sinope: "Sinope",
      mimas: "Mimas",
      telesto: "Telesto",
      phoebe: "Phoebe",
      narvi: "Narvi",
      umbriel: "Umbriel",
      rosalind: "Rosalind",
      belinda: "Belinda",
      cordelia: "Cordelia",
      nereid: "Nereid",
      namaka: "Namaka",
      sedna: "Sedna",
      haumea: "Haumea",
      adorea: "Adorea",
      belisana: "Belisana",
      petrina: "Petrina",
      lutetia: "Lutetia",
      tolosa: "Tolosa",
      timandra: "Timandra",
      valeska: "Valeska",
      mabella: "Mabella",
      sarema: "Sarema",
      zenobia: "Zenobia",
      leontina: "Leontina",
      cosette: "Cosette",
      begonia: "Begonia",
      angelica: "Angelica",
      rosina: "Rosina",
      priska: "Priska",
      betulia: "Betulia",
      halimede: "Halimede",
    },
  },
  people: {
    title: "People",
    list: "People",
    narrowed: "The people you share a project with, and the administrators.",
    roleOf: (name: string) => `Role of ${name}`,
    role: "Role",
    manager: "Manager",
    managerOf: (name: string) => `Manager of ${name}`,
    email: "Work email",
    emailOf: (name: string) => `Work email of ${name}`,
    jobTitle: "Title",
    titleOf: (name: string) => `Title of ${name}`,
    titleHint: "What they do, in a line.",
    agent: "Agent",
    agentHint: "An agent account: an agent that is a member of its own.",
    invited: "Invited, not signed in yet",
    emailHint:
      "Google's at sign-in; written here otherwise. Read by an administrator, the person, and a plugin allowed to.",
    team: "Direct reports",
    teams: "Teams",
    joinTeam: "Add to a team…",
    joinTeamOf: (name: string) => `Add ${name} to a team`,
    leaveTeam: (name: string, team: string) => `Take ${name} out of ${team}`,
    howMany: (count: number) => (count === 1 ? "1 person" : `${count} people`),
    views: { aria: "Members and teams", people: "Members", teams: "Teams" },
    sections: { people: "People", agents: "Agent accounts" },
    kindMark: { agent: "AI", agentTitle: "Agent account" },
    agentPage: "Its page",
    nobody: "None",
    letIn: "Add a person",
    letInAria: "Add a person",
    notSignedIn: "Added, not signed in yet",
    deactivated: "Deactivated",
    /** Under the heading of those who are out: what taking somebody out keeps, and what taking them back in gives back. */
    deactivatedKept:
      "Everything of theirs is kept. Reactivate them and they go on where they were.",
    deactivate: "Deactivate",
    reactivate: "Reactivate",
    erase: "Erase",
    /** On the row of a member whose erasure waits (ADR-0406), by the day it begins on. */
    erasedOn: (day: string) => `Will be erased on ${day}`,
    callOffErasure: "Cancel erasure",
    /** After somebody who waited to be erased was let in again by their login. */
    erasureCalledOff: (login: string) =>
      `The erasure of ${login} is canceled. When they sign in again, they go on where they were.`,
    eraseNow: "Erase now",
    eraseNowConfirm: (called: string) =>
      `To erase them now, type ${called}. This cannot be undone.`,
    eraseAsk: (name: string, days: number) =>
      `Erase ${name}? They are erased in ${days} days. Until then nothing is removed, and you can cancel it here.\n\nGoes then: their name, login, e-mail, picture, sign-ins, also those they linked for agent accounts, tokens and connections, and of an agent account its secrets and conversation records.\nStays: what they wrote, shown under “Removed member”.\n\nErasing keeps nobody out: the same account signing in again is a new member.`,
    removed: "Removed member",
    /** In place of the name of the agent an erased member acted through, after "as" and "through". */
    anAgent: "an agent",
    /** What the page says once a member was erased, and of what is left how it stands. */
    erased: {
      done: "Erased. What they wrote stays, shown under “Removed member”.",
      going: (id: string) =>
        `Not everything is gone yet: older activity may still name them for a while. The console goes on by itself until nothing is left. The member's id: ${id}`,
      sessionsLeft: (count: number) => `Conversation records still to be removed: ${count}`,
      monthsAway: (months: string) =>
        `The conversation records of ${months} are no longer in this console's database and were not reached. Remove them where they are kept.`,
      namesLeft:
        "A name that may be theirs was left in older activity: another member goes by it too, or it may be a part of a longer word.",
      linesLeft: (lines: string) =>
        `The same name or address stands in what the workspace tells anyone who reads it: ${lines}. See whether it means this member; the console does not change it.`,
      toSettings: "Look at it in the settings",
    },
    leftOrganization: "Left the organization",
    source: {
      organization: "Of the organization",
      domain: "Of the domain",
      /** Written down by a login, by an administrator or as a workspace was made: its first administrator too. */
      listed: "Added by their login",
    } satisfies Record<MembershipSource, string>,
    /** A person the organization let in, by the organization's name: never read as their own. */
    ofOrganization: (name: string) => `Member of ${name}`,
    /** A person a Workspace domain let in, by the domain of their login. */
    ofDomain: (domain: string) => `Account at ${domain}`,
    at: { gh: "at GitHub", google: "at Google" } satisfies Record<ProviderKey, string>,
    organization: (name: string) => `The organization ${name} at GitHub says who is in.`,
    organizationRead: "Last read",
    organizationNotRead: "Not read yet.",
    form: {
      login: "Login, or address",
      provider: "Signs in with",
      byShape: "As the login reads",
      hint: "A login at GitHub, or an address at Google. Whoever signs in with that account is in.",
      submit: "Add",
    },
    work: "Work",
    workOf: (name: string) => `Work of ${name}`,
    loadingWork: "Loading the work",
    couldNotLoadWork: "The work could not be loaded.",
    noWork: {
      title: (name: string) => `Nothing is on ${name}'s plate`,
      body: "An open task they work on or review, in a project you may see, shows up here.",
    },
    notOverseen: {
      title: "Not yours to see",
      body: "An administrator sees everyone's work; an owner sees the work of the people in their projects.",
    },
    agents: "Agents",
    agentsOf: (name: string) => `Agents of ${name}`,
    loadingAgents: "Loading the agents",
    couldNotLoadAgents: "The agents could not be read.",
    noAgent: "No agent is connected",
    onlyAdmin: {
      title: "Only an administrator sees another person's agents",
      body: "Your own are on your Agents page.",
    },
  },

  /** The teams of the workspace (ADR-0073), a view of the people page of their own. */
  teams: {
    list: "Teams",
    none: {
      title: "No teams yet",
      body: "A team puts people under one name: a plugin finds them by it, and a role of a plugin granted to the team is held by everyone in it.",
    },
    members: (count: number) => (count === 1 ? "1 member" : `${count} members`),
    nobody: "Nobody in it yet.",
    nameOf: (team: string) => `Name of the team ${team}`,
    keyTitle:
      "The team's key: what a grant, a plugin and the command call it by. It never changes.",
    addMember: "Add a person…",
    addMemberTo: (team: string) => `Add a person to ${team}`,
    removeMember: (name: string, team: string) => `Take ${name} out of ${team}`,
    remove: "Delete team",
    removeAsk: (team: string) =>
      `Delete the team ${team}? The roles of plugins granted to it go with it; its people stay.`,
    newTeam: "New team",
    newAria: "New team",
    form: {
      name: "Team name",
      key: "Key",
      keyHint:
        "Lowercase letters, digits and hyphens: what a grant, a plugin and the command call the team by. No other team and no project has it.",
      hint: "The name is what people read, and can change; the key stays. People are added on the team's card once it is made.",
      submit: "Make the team",
    },
  },

  agents: {
    title: "Agents",
    /** Where an agent account works (ADR-0391), and how one stands that works in its product's cloud. */
    place: {
      label: "Works",
      cloud: "In its product's cloud",
      byConsole: "In its product's cloud, run by this console",
      fromMachine: (machine: string) => `In its product's cloud, run from ${machine}`,
      title: "In the cloud",
      runner: "Run by",
      onMachine: "A machine",
      signIn: "Product sign-in",
      noSignIn: "None is linked: link one",
      signInOut: "It ended: link it again",
      endNotKnown: "· its end is not known",
      held: "Messages",
      noneHeld: "None waits",
      waiting: (count: number) =>
        count === 1 ? "1 waits to be handed over" : `${count} wait to be handed over`,
      session: "Conversation there",
      openSession: "Open it at the product's page",
    },
    views: {
      aria: "Views of the agents",
      mine: "Agent accounts you manage",
      connected: "Connected agents",
    },
    makeByHand: "Make a token by hand",
    makeAria: "Make a token",
    empty: {
      title: "No agent is connected yet",
      body: "Tell your agent to connect to this console, as below, and it shows up here.",
    },
    list: "Agents",
    connected: "Connected",
    doesNotExpire: "Does not expire",
    goodUntil: "Good until",
    notActive: "Not active yet",
    lastActive: "Last active",
    command: (version: string) => `console ${version}`,
    commandVerdict: {
      behind: "an update is available",
      ahead: "newer than this console",
      outdated: "must be updated",
      too_new: "too new for this console",
    },
    disconnect: "Disconnect",
    form: {
      name: "Name",
      namePlaceholder: "The agent it is for, and where it runs",
      goodFor: "Good for",
      days: (n: string) => `${n} days`,
      make: "Make the token",
    },
    fresh: {
      ready: (name: string) => `The token "${name}" is ready`,
      copyNow: "Copy it now: it is shown this once, and the console keeps only its hash.",
      useIt:
        "Sign the console command in with it, present it as a bearer token to the REST API, or give it to a console or a script of your own.",
      removeWhenDone: "It does not expire, so remove it here once it is no longer needed.",
      goodUntilBefore: "It is good until",
      goodUntilAfter: ", and you can remove it here at any time.",
    },
    /** The agent accounts (ADR-0084): agents that are members of their own. */
    page: {
      tabs: {
        aria: "Views of the agent",
        live: "Live",
        sessions: "Sessions",
        turns: "Turns",
        work: "Work",
        settings: "Settings",
      },
      loading: "Loading the agent",
      /** From an account just added to one at work: what is next, in order. */
      start: {
        title: "Getting it started",
        /** The setup handed to an agent (ADR-0336). */
        handOver: {
          intro:
            "Hand the setup to an agent: it takes it to the end, and asks you only for what takes a person.",
          to: "Whom to hand it to",
          press: (name: string) => `Hand it to ${name}`,
          handed: (name: string) => `Handed to ${name}`,
          follow: (name: string) => `What ${name} is doing`,
          again: "Hand it over again",
          say: "What to say to an agent of your own",
          /**
           * What whoever is handed it is told, in the reader's name: no invitation's code, and of
           * the account its handle alone, since its name and its title are somebody else's words.
           * An agent of the reader's own is named the console at every step, since its command may
           * go to another one, and is told how the command is had and signed in there.
           */
          text: (
            handle: string,
            own?: { readonly origin: string; readonly install: string; readonly login: string },
          ) => {
            const there = own === undefined ? "" : ` --url ${own.origin}`;
            return [
              `Set up the agent account @${handle} on the console${own === undefined ? "" : ` at ${own.origin}`}, to the end: until its runner is heard from.`,
              ...(own === undefined
                ? []
                : [
                    `Where the console command is missing: ${own.install}. Where it is not signed in there: ${own.login}`,
                  ]),
              `Go by the skill running-an-agent, beside the one console whoami${there} names. Make the invitation yourself: console agent invite ${handle} --out <file>${there}`,
              `Do everything you can yourself, and leave to @${handle} what its first message from the console has it do.`,
              "Ask me only for what takes a person: a sign-in to approve, a sign-up that asks for a person, something that costs.",
            ].join("\n");
          },
        },
        /** An account that is to run at the console (ADR-0380): no machine, and a sign-in of its product. */
        hosted: {
          says: "It works in its product's cloud, run by this console, with no machine. It is not at work yet.",
          goOn: "Go on with setting it up",
        },
        orHosted: {
          says: "This console runs agent accounts itself: with a product that works in the cloud, this one needs no machine and none of the steps below.",
          goOn: "Set it up in the cloud",
        },
        steps: "How far it is",
        stepsIntro:
          "Each step is marked done as the console sees it. By hand, take them in this order.",
        done: "Done",
        account: {
          title: "The account it signs in with",
          /**
           * Until it has signed in, by where it signs in: a Workspace makes its own addresses; a
           * git host gives a login to whoever asks first, and there the words go by what the
           * first sign-in is held to (ADR-0126).
           */
          at: {
            google: (login: string, provider: string) =>
              `${login}, at ${provider}. It is made there where it is not yet, and what it signs in with is asked for once, on its machine.`,
            gh: {
              account: (login: string, provider: string) =>
                `${login}, at ${provider}. Confirmed there: that account alone is let in as this one, whatever it is called by then. What it signs in with is asked for once, on its machine.`,
              member: (login: string, provider: string) =>
                `${login}, at ${provider}. Not confirmed: the organization there has no member called so, or could not be asked. It is let in once it is a member there, and nobody else is under that login. What it signs in with is asked for once, on its machine.`,
              login: (login: string, provider: string) =>
                `${login}, at ${provider}. Not confirmed: the host was not asked which account that is. It has to be there already, an account the organization holds: until it has signed in here, whoever holds that login is let in as this account. What it signs in with is asked for once, on its machine.`,
            },
          },
          /** Of one made with none, for its product's cloud (ADR-0393). */
          none: "It has no login yet. On a machine it signs in to this console with one of its own, so it is given one first.",
          give: "Give it this login",
          notConfirmed: "Not confirmed",
          done: (login: string) => `It has signed in as ${login}.`,
        },
        invitation: {
          title: "An invitation",
          body: "One line that leads a machine to this account. Its code is no credential: it says which account a setup is for, and gives nobody the account.",
        },
        machine: {
          title: "On its machine",
          body: "In the agent's own OS account, say the line to its product, or run the command it names. It asks there for the account's sign-in, and goes on by itself.",
          done: "Its command is signed in as the account.",
        },
        runner: {
          title: "Its runner",
          body: "The setup starts it. Once it is heard from, this page shows what the agent is doing.",
          done: "Its runner is heard from.",
        },
      },
      /** Setting an account up to work in its product's cloud, on one page (ADR-0393). */
      cloud: {
        title: "Setting it up in the cloud",
        intro:
          "It works on its product's own computers and this console runs it, so it needs no machine. You make a place for it there once, and it does the rest itself. You can leave at any step and go on later.",
        ready: "It is set up, and has answered.",
        toItsPage: "Open its page",
        down: "This console does not run agent accounts now, so this one would not begin. Whoever operates the console starts its runner role. What is done here is kept.",
        viaToken:
          "Its sign-ins are linked and made by whoever supervises it, signed in at the console itself: open this page there.",
        toDo: "What to do",
        where: {
          title: "Its product",
          body: "Each product works at its own provider.",
          moves:
            "It works on a machine now, and goes on there until it is ready and has its place in the cloud, the fourth of these steps.",
          product: "Product",
          choose: "Let it work there",
          change: "Change the product",
          done: (product: string) => `It works with ${product}.`,
        },
        signIn: {
          title: "The sign-in of its product",
          body: "The account works with a sign-in of the product that you link here.",
          while: "used while they supervise the account",
        },
        desk: {
          title: "Its desk",
          body: "A private repository of its own, for whatever is to last. You make it empty, and the account puts everything into it itself.",
          /** Of one that works on a machine, and has its desk already. */
          along:
            "It keeps the desk it has, a repository at GitHub that your sign-in at the product reaches. It says which one as it gets ready, or you name it here.",
          make: "Make the repository",
          form: "Open the form at GitHub",
          /** What of GitHub's own form is not filled in, by its labels, which it has in English. */
          readme: "Add README",
          on: "On",
          rest: "The rest is filled in.",
          create: ["Create repository"] as readonly string[],
          bring: "Bring its address",
          address: "The repository's address",
          hint: "A repository you have already will do as well.",
          problem: "An address as https://github.com/owner/name, or owner/name.",
          made: "It is made",
          waits: "The account sets it up itself as it begins.",
          lacking:
            "The account answers there, and has not said which repository it works in. Read its answer, or have it set up its desk below. One at another git host than GitHub is not shown here.",
          done: "The account has set it up:",
        },
        place: {
          titles: {
            "codex-cloud": "Its environment",
            "claude-cloud": "Its session",
          } as Readonly<Record<string, string>>,
          bodies: {
            "codex-cloud":
              "An environment at Codex: from it the product makes the computer the account works on.",
            "claude-cloud":
              "A session at Claude Code, made once by you: it is the account's conversation there.",
          } as Readonly<Record<string, string>>,
          /** Of a row that is done on this page and at no product's. */
          here: "this page",
          /** What is done at Claude Code, by the labels its pages have. */
          claude: {
            at: "Claude Code",
            make: "Make the environment",
            open: "Open its settings",
            path: ["Cloud environments", "Add"] as readonly string[],
            name: "Name",
            repository: "Repository",
            network: "Network access",
            full: "Full",
            script: "Setup script",
            add: ["Add environment"] as readonly string[],
            begin: "Begin the session",
            start: "Open Claude Code there",
            under: "Under the message box it says:",
            environment: "Environment",
            send: "Send the message that is written there.",
            connect: "Bring the session's address",
            narrow: {
              limited: "Limited",
              managers: "Allow package managers",
              domains: "Allowed domains",
            },
          },
          /** And at Codex. */
          codex: {
            at: "Codex",
            make: "Make the environment",
            open: "Open its environments",
            path: ["Environments", "Create environment"] as readonly string[],
            repository: "Repository",
            start: ["Get started"] as readonly string[],
            fill: "Fill the environment in",
            pane: "At the right, under “Cloud environment”:",
            network: "Network access",
            unrestricted: "Allow unrestricted internet access",
            manage: ["Manage"] as readonly string[],
            secret: "As an HTTP secret the account could not read them.",
            apply: ["Apply to this chat"] as readonly string[],
            install: "Install the command",
            say: "Send this in the same chat:",
            publish: "Publish it",
            appears: "It is above the message box once the agent is done.",
            save: ["Save and publish"] as readonly string[],
            connect: "Connect it to the console",
            edit: "Edit",
            copy: "Copy the address of the page that opens, and paste it here.",
            narrow: {
              managers: "Allow package manager domains",
              domains: "Additional allowed domains",
            },
          },
          variables: "Environment variables",
          on: "On",
          off: "Off",
          /** For whoever does not open every site to an account: what the console is reached by. */
          narrow: "To let it reach some sites only",
          /** What Codex is told as it sets an environment up, with `first.does` in it. */
          tell: (line: string, does: string) =>
            `Run this line here, and keep it as the install script of this environment. ${does}\n\n${line}`,
          /** Of a repository Claude Code does not list: its app at the git host is let see it. */
          unlisted: "Is it not in the list?",
          let: "Let Claude's app at GitHub see it, then open the list again.",
          app: "Open Claude's app at GitHub",
          /** Of a console opened at an address of the reader's own computer. */
          nearOnly:
            "This address is good on one computer alone. The product's computers do not reach the console there, and no answer would come: go on at a console that is reached over the internet.",
          goesOn: "This page goes on by itself once the account has begun there.",
          otherwise: "If it does not",
          word: "Was the message not there? This is what it says:",
          address:
            "Has the account answered there, and this page does not go on? Bring its address:",
          make: "Make the variables",
          again: "Make them anew",
          anew: "If they are in the environment already, go on as they are. Made anew, those never used stop working, and the environment needs the new ones.",
          made: "Made, and shown once:",
          once: "They are shown this once. Put them into this environment and nowhere else: whoever has them acts as the account.",
          fields: {
            "codex-cloud": "The environment's address",
            "claude-cloud": "The session's address",
          } as Readonly<Record<string, string>>,
          problems: {
            "codex-cloud":
              "This is not the address of an environment. It is that of the page that opens at Codex by “Edit”, under the environment's “···”.",
            "claude-cloud": "An address as https://claude.ai/code/session_…",
          } as Readonly<Record<string, string>>,
          save: "Keep it",
          begin: "Keep it and begin",
          deskFirst: "Its desk comes first: bring the repository's address above.",
          done: {
            "codex-cloud": "It is connected.",
            "claude-cloud": "It is named.",
          } as Readonly<Record<string, string>>,
          openThere: "Open it at the product's page",
          unsigned:
            "No sign-in made for its environment is good now: without one the account does not reach the console from there.",
        },
        first: {
          title: "A first word",
          body: "The console begins it at once, so it may be at work already. Its answer comes here, and you can write to it below.",
          before: "Once the steps before this one are done.",
          moves: "Once it has moved.",
          done: "It has answered.",
          /** What the account is told first of all: the one line that sets its desk up. */
          word: (line: string, does: string) =>
            `Run this line in your terminal. ${does} Then tell me in a sentence or two what you did.\n\n${line}`,
          /**
           * What the line does, and that it is wanted: an agent that reads in it a push to a
           * default branch nobody spoke of stops, and asks for leave.
           */
          does: (repository: string | undefined) =>
            `It puts your files into this repository${repository === undefined ? "" : ` (${repository})`}, pushes them to its default branch and connects this place to the console. Do all of it as its output says, without asking me again.`,
          ask: "Have it set up its desk",
          asked: "It was asked. Its answer comes here.",
        },
        besides: {
          title: "A messenger, if you want one",
          body: "None is needed: you write to the account on its page. Where the workspace has one, the account asks for the bot it needs there.",
          goOn: "Its settings",
        },
        back: {
          title: "To have it work on a machine",
          moved:
            "It works on a machine now. Where none is set up for it, make its invitation under Settings.",
          administrator: "It has no login to sign in with there: an administrator gives it one.",
        },
      },
      /** Moving an account between a machine and its product's cloud (ADR-0392): it gets ready by itself. */
      move: {
        ask: {
          cloud: "Move it to the cloud",
          machine: "Move it to a machine",
        } as Readonly<Record<string, string>>,
        about:
          "The account gets ready by itself: it pushes its work, puts secrets into its store and writes down what it has to remember. It asks you only for what it cannot do. Once it is ready and has its place there, it moves by itself.",
        unheard: {
          cloud:
            "Its machine is not heard of. It gets ready once that is back. Moved at once, it leaves behind whatever is on that machine alone.",
          machine:
            "It is not heard of in the cloud. It gets ready once it is back. Moved at once, it leaves behind whatever was not pushed there.",
        } as Readonly<Record<string, string>>,
        stopped: {
          cloud:
            "It is stopped, and gets ready once it is restarted. Moved at once, it leaves behind whatever is on its machine alone.",
          machine:
            "It is stopped, and gets ready once it is restarted. Moved at once, it leaves behind whatever was not pushed there.",
        } as Readonly<Record<string, string>>,
        stands: { preparing: "Getting ready", help: "Needs help", ready: "Ready" },
        preparing: "It gathers what goes along.",
        /** Of one that worked on after it said that it is ready; the moment it said so follows. */
        again:
          "It worked on after it was ready, and looks again before it moves. Nothing was looked at since",
        helps: "It cannot do this by itself:",
        helped: "Done, go on",
        soon: "It moves in a moment.",
        readyBut: "It moves by itself once this is there.",
        lacks: "Still missing there:",
        /** What is missing where it goes, by what `agent-move.ts` calls it. */
        waits: {
          hosting:
            "This console does not run agent accounts now: whoever operates it starts its runner role",
          sign_in: "The sign-in of its product",
          place: "The place it works in",
          login: "A login of its own to sign in with there: an administrator gives it one",
          machine: "A machine that is set up for it: make its invitation under Settings",
        } as Readonly<Record<string, string>>,
        now: "Move it now",
        nowMeans: "Moved now, it leaves behind what it has not brought along yet.",
        environments:
          "The sign-in made for its environment stays good: end it under Settings once the account works on its machine.",
        callOff: "Call it off",
        /** What the account said of it, of one that is to move or that moved. */
        said: (moved: boolean): string =>
          moved ? "What went along and what stayed" : "What goes along and what stays",
        brought: (_moved: boolean): string => "It brought:",
        stays: (moved: boolean): string => (moved ? "This stayed behind:" : "This stays behind:"),
        /** Of one that moved: what it had asked a person for. */
        open: "It had asked for this, and nobody saw to it before it moved:",
      },
      notFound: {
        title: "No such agent account",
        body: "It is not there, or it is not yours to see.",
      },
      offers: {
        title: "Offered secrets",
        offerTitle: "Offer a secret",
        offerAria: "Offer a secret",
        intro: (name: string, days: number) =>
          `${name} is told, and takes it or leaves it. The value is typed here once, or taken from a file's text, and shown to nobody; an offer not taken is gone after ${days} days.`,
        waits: (name: string) => `${name} takes each or leaves it. Never a value.`,
        own: (origin: string) =>
          `Take one or leave one with your command: console secrets --offered --url ${origin}`,
        name: "Name",
        namePlaceholder: "mail.password",
        value: "Value",
        note: "What it is for",
        offer: "Offer",
        someone: "Someone who is gone",
        takenAs: (name: string) => `as ${name}`,
        state: { waiting: "Waiting", taken: "Taken", left: "Left", lapsed: "Ran out" },
      },
      /** What the name of a secret may be: said right under a field that holds another. */
      secretNameProblem:
        "Small letters, digits, dots, hyphens and underscores, with a letter or a digit first and last: git.token.",
      /** A secret's value taken from a file a person chose, and the day it ends on (ADR-0184). */
      secretFile: {
        choose: "Choose a file",
        remove: (name: string) => `Take ${name} out`,
        /** When the value itself ends, a token made for a time say: never, unless a day is chosen. */
        ends: "Value ends",
        endsNever: "Never",
        endsOnDay: "On a day",
        expiresOn: "Ends on",
        tooLarge: (most: string) =>
          `The file's text is longer than a secret's value may be: ${most} at the most.`,
        notText: "The file is no text. A secret's value is text, as a .env file's is.",
        empty: "The file holds nothing.",
        unread: "The file could not be read here. Choose it again.",
      },
      notSupervised: {
        title: "For its supervisors",
        body: "What an agent is doing is read by whom it reports to, those above them, and the administrators.",
      },
      state: {
        none: "No runner has been heard from yet",
        unset: "Not set up",
        /** Of an account this console is to run, which never began (ADR-0393): no runner is there to connect. */
        setting_up: "Being set up",
        notBegun: "It has not begun in its product's cloud yet.",
        /** What it waits for first, by the console's word for it. */
        nextSteps: {
          sign_in: "The next step is the sign-in of its product.",
          place: "The next step is its desk and the place it works at.",
        },
        running: "Running",
        /** Its runner runs it, and a turn or a sub-agent is under way (ADR-0332). */
        at_work: "At work",
        /** Its runner runs it, and nothing is under way. */
        free: "Free",
        /** Its work was cut, and its runner goes on with it by itself at the moment said (ADR-0321). */
        cut: "Interrupted",
        stopped: "Stopped",
        refused: "Refused",
        failed: "Failed",
        unheard: "Not heard from",
        /** What stands before and after the moment a state began, beside the state's badge: "since 14:02". */
        since: { before: "since ", after: "" },
        /**
         * The same where no badge stands beside the moment, with the state's own word, so that
         * the moment reads as the state's and not the reason's: "running since 14:02".
         */
        sinceAs: (state: string) => ({ before: `${state.toLowerCase()} since `, after: "" }),
        /** What stands before and after the moment a reason was said, after the reason: "a turn completed (14:02)". */
        reasonAt: { before: " (", after: ")" },
        /** What stands before and after the moment a state ends by itself, as when a usage limit resets: "until 03:30". */
        until: { before: "until ", after: "" },
        heard: "runner last heard from",
        reasons: {
          started: "its runner started",
          resumed: "it goes on",
          reset: "it began a new conversation",
          completed: "a turn completed",
          stop: "a supervisor stopped it",
          model_refused: "the model refused",
          sign_in: "its product is not signed in",
          start: "its product did not start",
          crashed: "its product crashed",
          usage_limit: "its product's usage limit is reached",
          was_cut: "its work was cut, and its runner goes on with it by itself",
          cut_again: "its work was cut each time it was brought back",
          no_heartbeat: "its runner is not heard from",
        },
        /** The reason `usage_limit` where its product said which window the limit stands in, by the name the usage shows (ADR-0232): "its product's usage limit is reached (5 hours)". */
        usageLimitIn: (window: string) => `its product's usage limit is reached (${window})`,
      },
      /** What an account its runner runs is at (ADR-0332), in two short lines on its card and in one at the head of its page. */
      work: {
        /** A length of time in its two largest parts: "3 days 2 h", "1 h 20 min", "42 min". */
        length: (days: number, hours: number, minutes: number) =>
          days > 0
            ? `${days === 1 ? "1 day" : `${days} days`}${hours === 0 ? "" : ` ${hours} h`}`
            : hours > 0
              ? `${hours} h${minutes === 0 ? "" : ` ${minutes} min`}`
              : `${minutes} min`,
        /** Under a minute since it began. */
        begun: "just started",
        going: (length: string) => `for ${length}`,
        subagents: (count: number) => (count === 1 ? "1 sub-agent" : `${count} sub-agents`),
        started: { before: "since ", after: "" },
        /** Under the sub-agents that go on past their turn. */
        turnEnded: { before: "its turn ended at ", after: "" },
        ended: "just finished",
        free: (length: string) => `nothing to do for ${length}`,
        /** Where nothing says since when. */
        freeNow: "nothing to do",
        lastTurn: { before: "last turn ended at ", after: "" },
        /** Work under way that nothing was heard of for a while. */
        quiet: (length: string) => `last active ${length} ago`,
        /** At the head of its page: since when its runner runs it. */
        runs: { before: "runner on since ", after: "" },
      },
      live: {
        transcript: "What the agent is doing",
        noSession: {
          title: "No session yet",
          body: "The next thing the agent is told begins one.",
        },
        last: "No session is open. This is the last one; the next thing it is told begins another.",
        notLive: "Not shown as it happens here: read again to see more.",
        /** The stream of an open session has been away for longer than a moment, and is being opened again. */
        lost: "The connection to the console was lost. What is new shows once it is back.",
        empty: "Nothing in this session yet.",
        away: "The events of this session are put away.",
        /** Above a session's events, what of it the reader does not read here (ADR-0230). */
        older: {
          administrators: "What is older than a week is kept for administrators.",
          away: "What is older than thirty days is put away.",
        },
        /** Where a session's record cannot hold each tool call as it is made (ADR-0391). */
        toolCalls: {
          unsaid: "This product does not say which tools were called, so none is shown here.",
          reported: "Tool calls appear once the turn they were made in has ended.",
        },
        couldNotLoad: "The session could not be read.",
        earlier: "Earlier events",
        now: "This session",
        whole: "Read it whole",
        cutAt: (size: string) => `The beginning of ${size}.`,
        /** What a mark in a text of the record stands for: how many characters nobody sees, and the first of them by its code point. */
        hidden: (count: number, codePoint: string) =>
          count === 1
            ? `A character that does not show, ${codePoint}`
            : `${count} characters that do not show, the first ${codePoint}`,
        sealed: (who: string, why: string) => `Sealed by ${who}: ${why}`,
        kinds: {
          wake: "Wake",
          person: "Told",
          assistant: "Said",
          thinking: "Thought",
          tool_call: "Tool",
          tool_result: "Result",
          permission: "Permission",
          status: "Status",
          error: "Error",
        },
        /** What a signal was, beside who sent it, where it was more than a tell. */
        signalKinds: {
          wake: "Wake",
          interrupt: "Interrupt",
          stop: "Stop",
          restart: "Restart",
          reset: "New conversation",
          set: "Model or effort",
        },
        /** What was answered where a tool asked before it ran. */
        answers: { allowed: "allowed", denied: "denied", cancelled: "cancelled" },
        /** What the facts beside a status, a wake or an error are called: the names a runner writes. */
        facts: {
          model: "model",
          effort: "effort",
          version: "version",
          mode: "mode",
          attempt: "attempt",
          source: "from",
          key: "about",
          by: "by",
          agent: "through",
          subtype: "kind",
          turn: "turn",
          tool: "tool",
          id: "call",
          files: "files",
          subagent: "sub-agent",
        },
        /**
         * The runner's own lines on a session's record (ADR-0012), by the name each carries: a
         * sentence, with what its facts say in it.
         */
        lines: {
          not_started: "The product could not be started.",
          /** Its command is not where the runner looks for programs. */
          not_found: (command: string | undefined) =>
            `The product could not be started: its command${command === undefined ? "" : ` ${command}`} was not found. Install it, or put its folder on the runner's PATH.`,
          /** The desk's file names none. */
          not_named:
            "The product could not be started: the account's driver is acp, and runner.json names no command for it. Say which program speaks the protocol there, as product.command.",
          /** Why, where the runner found it: the product's own reason stands under the `plain` one. */
          no_session: {
            plain: "The product did not open a session.",
            time: "The product did not open a session: it did not answer in time.",
            unnamed: "The product did not open a session: it answered without saying which.",
            /** Under a product whose session is made at its own page and named in the account's settings. */
            unset:
              "The product did not open a session: the account's settings name none, and none is made from here. Make one at the product's page, and say its address in the account's settings, as cloud.session.",
            /** Under a product that begins one in an environment made at its own page. */
            environment:
              "The product did not open a session: the account's settings name no environment that one begins in. Bring the environment's address on the account's page.",
            /** One of another product's, as a rule: what was there before the product was changed. */
            thread:
              "The product did not open a session: the one the account's settings name is not this product's. Take it out of the settings.",
            /** Under a product that begins one in an environment: it does not say why it began none. */
            refused: (page: string) =>
              `The product did not open a session in the environment the account's settings name. It may be gone, or not this account's to use. See whether it is still there: ${page}`,
            protocol: (theirs: string, ours: string) =>
              `The product did not open a session: it speaks version ${theirs} of the Agent Client Protocol, and the runner version ${ours}.`,
            old: (version: string, oldest: string) =>
              `The product did not open a session: it is version ${version}, and the runner needs ${oldest} or later. Update it, as it was installed.`,
            sandbox: (sandbox: string, asked: string) =>
              `The product did not open a session: its sandbox was to be ${sandbox}, which allows more than ${asked}, the one it was asked for.`,
          },
          not_signed_in: "The product is not signed in.",
          started: "The product started.",
          /** In another mode, or another sandbox, than it was asked for. */
          started_in_mode: (mode: string, asked: string) =>
            `The product started in the permission mode ${mode}, and not in ${asked} as it was asked.`,
          started_in_sandbox: (sandbox: string, asked: string, known: boolean) =>
            `The product started in ${known ? "the" : "a"} sandbox ${known ? sandbox : `the runner does not know, ${sandbox}`}, and not in ${asked} as it was asked.`,
          goes_on: "The product goes on with another model, or in another permission mode.",
          conversation_anew: "The conversation before could not be gone on with: a new one begins.",
          /** By an agent that goes on with none, whatever the runner asks. */
          conversation_each:
            "The agent keeps no conversation from one session to the next: a new one begins.",
          conversation_elsewhere:
            "The account's settings name another environment: a new conversation begins there.",
          compacted: (before: string | undefined) =>
            before === undefined
              ? "The product compacted the conversation."
              : `The product compacted the conversation, which was ${before} tokens long.`,
          not_compacted: "The conversation could not be compacted.",
          asking_again: "The product is asking the model again after a request that failed.",
          model_refused: "The model refused to answer.",
          turn_refused: "The product refused the turn.",
          turn_failed: "The turn ended with an error.",
          /** With how it ended as its system says it: `code 1`, `SIGKILL`. */
          process_ended: (exit: string) => `The product's process ended (${exit}).`,
          /** Before it answered as what it was started as, a command as it is typed. */
          process_ended_before: (exit: string, server: string) =>
            `The product's process ended (${exit}) before it answered as its app server (${server}).`,
          turn_stopped: "The turn was stopped.",
          turn_stopped_for_message: "The turn was stopped for a message.",
          turn_without_leave: "The agent ended the turn where it was refused leave.",
          turn_at_length: "The turn ended at the most the model writes in one.",
          turn_at_requests: "The turn ended at the most requests the agent makes in one.",
          /** Under a product that works on a machine of its own, which takes one message a turn. */
          turn_waits:
            "The product takes no message while a turn runs where it works. What was sent waits, and the runner tries again until that turn is over.",
          turn_goes_on:
            "The turn was not stopped: it runs where the product works, and nothing here stops one. It goes on to its end.",
          /** Once nothing here reads it any more. */
          turn_goes_on_unseen:
            "The turn goes on where the product works. What the agent does in the rest of it is missing here.",
          /** A call the runner itself ended, before the product named a conversation: the product refused nothing. */
          call_interrupted:
            "The call was ended at an interrupt, before the product named a conversation. Nothing was sent, and what it carried is handed over again.",
          /** A picture the product does not take, or may not: the message goes without it. */
          pictures_refused:
            "The product refused a call that carried pictures. Nothing was sent, and what it carried is handed over again without them.",
          /** Under a product whose conversation keeps the model it began with. */
          model_kept: (model: string) =>
            `The product keeps the model a conversation began with. ${model} is taken once a new conversation begins.`,
          /** Under a product whose session is made at its own page: nothing of it is chosen from here. */
          session_kept:
            "The conversation is the session the account's settings name, with the model it runs there. A new conversation or another model is chosen at the product's page, not from here.",
          /** Under a product whose session the settings name, where the runner goes on with another it keeps. */
          session_not_used: (named: string, session: string, since: string | undefined) =>
            `The account's settings name the session ${named}, which is not the one in use. ${since === undefined ? `The conversation goes on in ${session}.` : `The conversation has gone on in ${session} since ${since}.`} The agent goes to a session as it is named, once: a new conversation begun since does not go back to it.`,
          /** Under a product whose own session says through the console when a turn of its is over. */
          turn_unheard:
            "Nothing was heard of the turn from where the product works. Whether it is over is not known, and it is waited for no longer. A session reports its turns once its desk has the hooks of a desk away.",
          report_cut: (left: number) =>
            `The session's report holds no room for ${left} more of what the agent did in the turn. The whole of it is at the product's page.`,
          report_elsewhere:
            "The account reported a turn of another session of the product's than the one its settings name. Nothing of it is on this record. Where the agent works in that one, name it in the account's settings, as cloud.session.",
          subagent_over: {
            completed: "The sub-agent is done.",
            failed: "The sub-agent failed.",
            stopped: "The sub-agent was stopped.",
          },
          subagent_again: "The sub-agent was started again.",
          no_browser: (install: string, node: string) =>
            `The agent's browser did not start, so this session has none. On its machine: ${install}, which runs on Node.js ${node} or later. Or name "browser": "none" in runner.json.`,
          browser_refused:
            'The agent refused a session with the browser\'s server, so this session has no browser. Where the agent takes no such server, name "browser": "none" in runner.json.',
          /** With the line that takes it out, as it is typed. */
          other_browser_off: (servers: string, remove: string) =>
            `The product's own settings start a browser too (${servers}). It is off for this session, which has the one runner.json names. Take it out (${remove}), or name "browser": "none" in runner.json to keep it.`,
          own_mode: (asked: string) =>
            `The agent did not take the mode ${asked}. It runs in its own, and what it asks leave for is refused.`,
          mode_not_offered: (asked: string, offers: string | undefined) =>
            `The agent does not offer the mode ${asked}, which runner.json names.${offers === undefined ? "" : ` The modes it offers: ${offers}.`} It runs in its own, and what it asks leave for is refused.`,
          leave_allowed:
            "Nobody is at the terminal to give leave, so it was allowed without being asked.",
          leave_denied: "Nobody is at the terminal to give leave, so it was denied.",
          leave_unanswered: "The agent offered no way to answer it.",
          /** What the agent means to do stands under it. */
          plan: "The agent's plan:",
          session_ended: (how: string) => `The session ended: ${how}.`,
          /** What a session is to end for, in the two sentences below. */
          ends_for: {
            update: "an update of the runner's command",
            change: "a change of runner.json",
            settings: "a change of the account's settings",
            choice: "the model or the effort chosen",
            reset: "a new conversation the agent asked for",
          },
          waits_for_subagents: (why: string, count: number, minutes: number) =>
            `The session is to end for ${why}. The runner waits, ${minutes} minutes at most, for ${count === 1 ? "1 sub-agent" : `${count} sub-agents`} at work in the background.`,
          waited_for_subagents: (why: string, count: number, minutes: number) =>
            `After ${minutes} minutes, ${count === 1 ? "1 sub-agent is" : `${count} sub-agents are`} still at work in the background. The session ends for ${why}.`,
          product_updated: (from: string, to: string) =>
            `The product was updated, from ${from} to ${to}. The conversation goes on with the new version once what is under way is done.`,
          signed_anew:
            "The secret the product signs in with was set again. The conversation goes on with it once what is under way is done.",
          runner_updated: (from: string, to: string) =>
            `The runner's command was updated, from ${from} to ${to}. The runner starts again with it.`,
          runner_changed: "The desk's runner.json changed. The runner starts again with it.",
          settings_changed: "The account's settings changed. The runner starts again with them.",
          /** What the runner woke the agent for. */
          woken: {
            newer: (version: string, runs: string) =>
              `The runner woke the agent to say that a newer command exists: the console runs ${version}, and the runner runs from ${runs}.`,
            product: (started: string | undefined) =>
              `The runner woke the agent to keep its product current${started === undefined ? "" : `, which last started as ${started}`}.`,
            sign_in: (until: string) =>
              `The runner woke the agent to renew its product's sign-in, which ends ${until}.`,
          },
          update_told: (from: string | undefined, to: string, file: string | undefined) =>
            `The runner told the agent what the update of its command${from === undefined ? "" : ` from ${from}`} to ${to} asks of it, as the package's changelog says${file === undefined ? "" : ` (${file})`}.`,
          update_unread: (from: string | undefined, to: string) =>
            `The runner told the agent that its command was updated${from === undefined ? "" : ` from ${from}`} to ${to}, and where to read what that asks of it: it could not read the package's changelog.`,
          usage_near: (window: string, used: number | undefined, resets: string | undefined) =>
            `The product's usage is ${used === undefined ? "near its limit" : `at ${used}%`} (${window}${resets === undefined ? "" : `, resets ${resets}`}). The agent was told.`,
          limit_met: "The product's usage limit is reached.",
          limit_reached: (until: string | undefined) =>
            until === undefined
              ? "The product's usage limit is reached, and the product did not say when it resets. What arrives is kept, and the runner tries again after a while."
              : `The product's usage limit is reached until ${until}. What arrives is kept, and handed over then.`,
          limit_back: (since: string) =>
            `The runner brought the agent back, which a usage limit had stopped since ${since}, with what arrived meanwhile.`,
          /** What cut the agent follows in a sentence of `cut_by`, or `process_ended`, and `cut_booted`. */
          cut: (at: string, about: boolean) =>
            `The agent was cut at work ${about ? "about" : "at"} ${at}.`,
          cut_back: (at: string, about: boolean) =>
            `The runner brought the agent back to the work that was cut ${about ? "about" : "at"} ${at}.`,
          cut_by: {
            machine: "The machine started again.",
            stopped: "The runner was ended from outside.",
            updated: "The runner ended for an update of its command.",
            changed: "The runner ended for a change of runner.json or of the account's settings.",
            product: "The product's process ended.",
            lost: "The runner ended, and nothing says why.",
          },
          cut_booted: (at: string) => `The machine started again at ${at}.`,
          /** Cut again and again: until when the runner waits, or that it brings the agent back no more by itself. */
          cut_again: (times: number, until: string | undefined) =>
            until === undefined
              ? `That is ${times} cuts in a row: the runner no longer brings the agent back by itself.`
              : `That is ${times} cuts in a row: the runner brings the agent back after ${until}.`,
          sent_again: (numbers: string) =>
            `The session ended before the agent took ${numbers}. It is sent again.`,
          never_taken: (numbers: string) =>
            `The session ended before the agent took ${numbers}. Say it again where it still matters.`,
          /** `older`: how many signals in doubt from before are named to the agent no more, where the runner keeps no more of them. */
          outcome_unknown: (numbers: string, older: number | undefined) =>
            `Whether the agent took ${numbers} is not known: the call that handed it over ended before the product said so. It is not sent again, and the agent is told with its next message. Say it again where it still matters.${older === undefined ? "" : ` ${older === 1 ? "1 older signal in doubt is" : `${older} older signals in doubt are`} named to the agent no more, and counted for it.`}`,
          /** A message that held the runner's own words alone, and no signal. */
          outcome_unknown_own:
            "Whether the agent took what its runner told it is not known: the call that handed it over ended before the product said so. The runner says again what still holds.",
          let_go_after_reset: (numbers: string) =>
            `The product did not start, so ${numbers} from before the new conversation was let go. Say it again where it still matters.`,
          own_reset_stopped: (number: string) =>
            `The agent was stopped before the new conversation it asked for (${number}), which was let go.`,
          own_reset_replaced: (number: string, stands: string) =>
            `The agent asked for a new conversation again (${stands}), which stands for the one before (${number}).`,
          unsent: (count: number) =>
            `${count === 1 ? "1 event" : `${count} events`} of this session could not be sent to the console and ${count === 1 ? "is" : "are"} missing here: more waited than the runner keeps.`,
          /** `type` is the product's own name for the kind of line, where it has a plain one. */
          unknown_output: (type: string | undefined, version: string, newest: string) =>
            `The product wrote a line${type === undefined ? "" : ` of the kind ${type}`} that the runner does not read, so something may be missing here. The runner was not tried with the product's version ${version} (the newest it was tried with is ${newest}). A newer command may know it.`,
          /** `unread` names the kinds of lines the runner did not read either, and is empty for ones with no name. */
          version_untried: (version: string, newest: string, unread: string | undefined) =>
            `The product's version may be why: the runner was not tried with ${version} (the newest it was tried with is ${newest}).${unread === undefined ? "" : ` In this session the product also wrote what the runner does not read${unread.length === 0 ? "" : ` (${unread})`}.`} A newer command may know it.`,
          product_changed: (from: string, to: string) =>
            `The product did not start, and its version changed from ${from} to ${to} since it last did. Going back to ${from} may help.`,
        },
        through: (agent: string) => `through ${agent}`,
        /** The label of what a sub-agent did: its name, where the runner said one. */
        subagent: (name: string) => (name.length === 0 ? "Sub-agent" : `Sub-agent: ${name}`),
        files: "Files",
        unseen: (names: string) =>
          `Not shown to the agent as a picture, since its product takes none: handed over as a file in its desk (${names}).`,
        toolFailed: "Failed",
        toolRefused: "Refused",
        toolRunning: "running",
        /** Of a call with no answer once its session is over: whether it ended, and how, is on no record. */
        toolEndUnknown: "end unknown",
        /** A sub-agent's row: what it is, how much it did, and how it stands. */
        agent: {
          label: "Sub-agent",
          calls: (count: number) => (count === 1 ? "1 tool call" : `${count} tool calls`),
          states: { running: "Running", done: "Done", failed: "Failed", ended: "Stopped" },
          steps: "What the sub-agent did",
        },
        /** Who stopped a turn with no words of their own, so that what waited was read. */
        interrupted: (who: string) => `${who} interrupted, so that what waited is read now.`,
        unread: "The session ended before the agent read this.",
        /** Where a turn ended, with how long the agent was at it where that is known. */
        turnDone: (seconds: number | undefined) =>
          seconds === undefined
            ? "Done"
            : seconds < 60
              ? `Done in ${seconds}s`
              : `Done in ${Math.floor(seconds / 60)}m ${seconds % 60}s`,
        latest: "To the latest",
        latestNew: "New below",
        /** What the agent is at while a turn is under way. */
        working: {
          thinking: "Thinking",
          working: "Working",
          tool: (name: string) => `Running ${name}`,
          /** Of an account at the console whose message waits among everybody's, before for how long. */
          queued: "Waiting for its turn",
          /** How many sub-agents are at work, over the list of them. */
          agents: (count: number) =>
            count === 1 ? "1 sub-agent at work" : `${count} sub-agents at work`,
        },
        /** When what was told and not taken yet is read, by why it waits; and the way to have it read now. */
        waiting: {
          call: "Delivered after the tool call under way.",
          turn: "Delivered when the turn under way ends.",
          stopped: "Delivered once it is started again.",
          unheard: "Delivered once its runner is heard from.",
          soon: "On its way to the agent.",
          next: "Read with whatever wakes the agent next.",
          interrupt: "Interrupt",
          interruptHint: "Stops the turn under way so that this is read now.",
        },
      },
      tell: {
        aria: "Say something to the agent",
        placeholder: "Say something to the agent",
        placeholderStopped: "It is stopped: what you say is read once it is started again",
        files: "Files to send",
        attach: "Attach files",
        removeFile: (name: string) => `Remove ${name}`,
        needsWords: "Say something with the files: a file alone tells the agent nothing to do.",
        unseen:
          "Its product takes no picture: the picture is handed over as a file in its desk, and the agent is told to open it.",
        controlWords: "Words for the agent",
        controlWordsPlaceholder: "Why, or what there is to do",
        send: "Tell",
        wake: "Wake",
        wakeHint: "Says there is something to do, with the words above where you wrote any.",
        stop: "Stop",
        stopHint:
          "Ends its session. It stays stopped until it is restarted or begins a new conversation.",
        stopAway:
          "A turn at work in its product's cloud is not ended from here: nothing more is handed to it.",
        restart: "Restart",
        restartHint: "Goes on with the same conversation.",
        reset: "New conversation",
        resetHint: "Ends this conversation and begins a new one.",
        resetConfirm: "Begin a new conversation",
        resetWarning:
          "In a new conversation the agent keeps nothing of this one but what is on the board and in its desk. The words above are given to it first.",
        cancel: "Cancel",
        sent: (number: number, kind: string) => `Sent as #${number}: ${kind}.`,
        tooMany: (most: number) => `At most ${most} files with one message.`,
        tooLarge: (most: string) => `The files are more than ${most} together.`,
      },
      controls: { title: "Controls" },
      choice: {
        title: "Model and effort",
        model: "Model",
        effort: "Effort",
        own: "the product's own",
        none: "Its runner has offered nothing to choose from yet.",
        runsWith: (model: string, effort: string) =>
          `The open session runs with model ${model}, effort ${effort}.`,
      },
      sessions: {
        title: "Sessions",
        empty: {
          title: "No session yet",
          body: "A session begins when the agent's runner has something to hand it.",
        },
        open: "open",
        away: "put away",
        resumed: "goes on with the conversation before",
        /** In a machine's place, of a session this console ran itself. */
        atConsole: "at the console",
        events: (count: number) => (count === 1 ? "1 event" : `${count} events`),
        /** After how many events a session holds, how many of the first the reader does not read here (ADR-0230). */
        older: {
          administrators: (count: number) => `the first ${count} for administrators`,
          away: (count: number) => `the first ${count} put away`,
        },
        couldNotLoadMore: "The earlier sessions could not be read.",
        back: "All sessions",
        ends: {
          stopped: "stopped",
          restarted: "restarted",
          reset: "new conversation",
          crashed: "crashed",
          exited: "exited",
          taken_over: "taken over",
        },
      },
      // Where an account's turns went and what they cost in tokens (ADR-0233, ADR-0236,
      // ADR-0265), the figures of `console agent turns`.
      turns: {
        title: "Turns",
        loading: "Reading the turns",
        couldNotLoad: "The turns could not be read.",
        periods: { day: "24 hours", week: "7 days", month: "30 days" },
        periodsLabel: "Period",
        empty: {
          title: "No turns in this period",
          body: "A turn begins when something is handed to the agent, or when its product begins one by itself.",
        },
        /** Where the reader reads less far back than the stretch asked: what is older is an administrator's (ADR-0230). */
        reach: "What is older than a week is read by administrators.",
        cut: (count: string) => `Counted from the latest ${count} turns.`,
        figures: "Summary",
        turns: "Turns",
        idle: "No tool called",
        /** What the turns' requests read, the conversation whole at each. */
        read: "Input tokens",
        /** How long a turn or a sub-agent ran, over the figure itself, with its share of the period. */
        /** With its share of the period, where that is known. */
        atWork: (share: string | undefined) => `At work${share === undefined ? "" : ` · ${share}`}`,
        atWorkNote: "At work is how long a turn or a sub-agent ran, with its share of the period.",
        /** Behind it, where the page shows the account's usage over the figures. */
        atWorkNotUsage:
          "It is another figure than the usage above, which is of the subscription's limit.",
        /** Of what was read, the share the product read from its cache. */
        cached: "Cached input",
        /** What the turns' requests wrote. */
        written: "Output tokens",
        /** Where the product counted some of the turns and not all: of how many, of all there were. */
        countedOf: (counted: string, turns: string) =>
          `Tokens are summed over the ${counted} of ${turns} turns whose count was recorded.`,
        /** Where some of the counted turns said what they wrote or read from the cache and not all: each of how many, of those counted. */
        saidOf: (written: string, cached: string, counted: string) =>
          `Output tokens were recorded for ${written} and cached input for ${cached} of the ${counted} turns whose count was recorded.`,
        /** Where the calls of some turns are not known, or not all of them (ADR-0391). */
        callsNotKnown: (some: string, turns: string) =>
          `Not every tool call of ${some} of ${turns} turns is known. What is not known is in no sum here.`,
        /** Where nobody heard some turns end. */
        endsNotKnown: (some: string, turns: string) =>
          `When ${some} of ${turns} turns ended is not known, so the time at work leaves them out.`,
        /** The conversation as the last counted request read it, in tokens. */
        context: "Context now",
        bySteps: { day: "Turns by hour", week: "Turns by day", month: "Turns by day" },
        worked: "Tool called",
        idleSeries: "No tool called",
        notKnownSeries: "Not known",
        began: "Started by",
        wakers: {
          board: "Board",
          person: "A person",
          agent: "Another agent",
          own: "Its own wake",
          messenger: "Messenger",
          schedule: "Schedule",
          console: "Console",
          runner: "Runner",
          itself: "By itself",
          other: "Other",
        },
        contextOver: "Context over time",
        contextSeries: "Context at the turn's last request",
        /** In the chart's place, where no turn of the stretch was counted. */
        uncounted: "No turn in this period has a token count recorded.",
        /** After since when the conversation runs, where no turn of it was counted yet. */
        uncountedNow: "no token count yet",
        /** In its place where turns that are over were counted by nobody. */
        sizeNotKnown: "size not known",
        /** Since when the conversation is counted, said before the moment: why from then. */
        since: {
          begun: "Began",
          compacted: "Last compacted",
          kept: "Oldest kept",
        },
        sessions: (count: number) => (count === 1 ? "1 session" : `${count} sessions`),
        list: "All turns",
        /** `notKnown` of them are turns of which it is not known whether they called one. */
        day: (turns: number, idle: number, notKnown: number) =>
          `${turns === 1 ? "1 turn" : `${turns} turns`}${idle === 0 ? "" : `, ${idle} calling no tool`}${notKnown === 0 ? "" : `, tool calls not known for ${notKnown}`}`,
        columns: {
          began: "Started",
          took: "Duration",
          tools: "Tools",
          subagentTools: "Sub-agent tools",
          /** The conversation as the turn's last request read it. */
          context: "Context",
          read: "Input",
          written: "Output",
          begunBy: "Source",
          idle: "No tool",
        },
        total: "Total",
        ends: {
          failed: "failed",
          ended: "ended with its session",
          unheard: "end not known",
          under_way: "under way",
        },
      },
      settings: {
        runner: {
          title: "Runner",
          none: "No runner has been heard from.",
          machine: "Machine",
          atConsole: "None: it runs at the console",
          user: "OS account",
          // Said only of a runner a login session of its OS account keeps (ADR-0292).
          kept: "Kept by",
          keptInLogin: {
            launchd:
              "launchd, in the account's login: a logout, or a restart of what draws the screen, ends the runner until the account logs in again. The agent moves it in its desk with console agent setup --refresh --service launchd-daemon, and an administrator of the machine runs the line that prints.",
            "systemd-user":
              "systemd-user, in the account's sessions: the runner ends with the last one and does not start with the machine. An administrator of the machine turns lingering on for the account: sudo loginctl enable-linger.",
            "task-scheduler":
              "task-scheduler, in the account's logon: logging off ends the runner until the account logs on again. Have the machine log the account on when it starts.",
            other: (by: string) =>
              `${by}, in a login of the account: the end of that login ends the runner.`,
          },
          // What the runner last measured of its machine (ADR-0293, ADR-0298): the machine as a
          // whole, where the reader is answered it, and its OS account's share, what is in use
          // of each. A section of its own on the account's page.
          use: {
            title: "CPU and memory",
            measured: { before: "measured ", after: "" },
            machine: "Whole machine",
            account: "This account",
            accountOf: (user: string) => `This account · ${user}`,
            cpu: "CPU",
            memory: "Memory",
            percent: (share: number) => `${share}%`,
            belowOne: "under 1%",
            cores: (count: number) => (count === 1 ? "1 core" : `${count} cores`),
            coresUsed: (cores: string) => `${cores} cores`,
            usedOf: (used: string, whole: string) => `${used} of ${whole}`,
            processes: (count: number) => (count === 1 ? "1 process" : `${count} processes`),
            swap: (size: string) => `swap ${size} in use`,
            noSwap: "no swap in use",
            loadOf: (load: number) => `load ${load} over a minute`,
            lasting: "Running over a day, outside its session",
            lastingOf: (count: number, size: string) => `${count} · ${size}`,
            lastingCaption:
              "The account's processes that have run for more than a day outside its session",
            program: "Program",
            held: "Memory",
            ran: "Running for",
            days: (days: number) => (days === 1 ? "1 day" : `${days} days`),
            unnamed: (count: number) => `and ${count} more the runner did not name`,
          },
          version: "Runner",
          product: "Product",
          signals: "Signals",
          delivered: (delivered: number, latest: number) => `${delivered} of ${latest} delivered`,
          sources: "Wake sources",
          // A source whose own name says less than what it asks; any other goes by its name.
          sourceNames: { consoles: "Other consoles" } as Readonly<Record<string, string>>,
          sourceStates: { connected: "connected", waiting: "waiting", failing: "failing" },
          // What people outside the console wrote to the account at a source in a day
          // (ADR-0354): how many messages, in how many wakes, and what stands beside them.
          outside: {
            counts: (messages: number, wakes: number) =>
              `From outside the console: ${messages} ${messages === 1 ? "message" : "messages"} in ${wakes} ${wakes === 1 ? "wake" : "wakes"}`,
            left: (count: number) => `${count} not taken`,
            waiting: (count: number) => `${count} waiting`,
            most: (writers: string) => `most from ${writers}`,
          },
          sourceReasons: {
            no_token: "No token is kept for it",
            not_a_token: "What is kept as its token is no token",
            token_refused: "The messenger does not take the token kept for it",
            intent_off: "The app's Message Content Intent is off",
            unreachable: "The connection is down, and it tries again",
            holds_back: "It waits before it connects, to stay within the messenger's limits",
            signed_out: "One takes its sign-in no more",
          },
          // The jobs the runner runs by itself (ADR-0295): a section of their own.
          jobsTitle: "Jobs",
          jobEnds: {
            ok: "ended well",
            failed: "failed",
            timeout: "timed out",
            unstarted: "could not start",
          },
          jobNotRun: "not run yet",
          jobRan: { before: "ran ", after: "" },
          jobCode: (code: number) => `exit code ${code}`,
          jobSince: { before: "holds since ", after: "" },
          jobEvery: (minutes: number) => `every ${minutes} min`,
          jobWakes: {
            failure: "wakes on failure",
            output: "wakes on output",
            either: "wakes on failure or output",
          },
          jobSkipped: (count: number) => `${count} skipped`,
        },
        machine: {
          title: "Its machine",
          intro:
            "An invitation leads another machine to this account, with one line said to the agent's product there. Its code is no credential: it says which account a setup is for and opens the guide, and the account is entered through its own sign-in alone.",
          none: "No invitation stands.",
          stands: "An invitation stands until",
          by: (name: string) => `made by ${name}`,
          shownOnce: "Its code was shown when it was made; made again, a new code takes its place.",
          invite: "Make an invitation",
          again: "Make it again",
          revoke: "Take it away",
          made: {
            title: "The invitation is made",
            say: "On the agent's machine, in its own OS account, say this to its product:",
            // The line said to the product: the command and the install as written, the words between
            // them in the language of whoever reads the page, since they say it.
            line: (command: string, install: string) =>
              `Set this machine up for an agent account. Install what is missing yourself, without asking: first Node.js 24 or later and the command (${install}). Then run ${command} and do what it prints. Ask me only for a sign-in or an administrator's password.`,
            orRun: "Or run the command there yourself:",
            guide: "The guide, for a person to read",
            once: "The code is shown this once. It is good until",
          },
        },
        signIns: {
          title: "Where it is signed in",
          empty: "Nowhere.",
          couldNotLoad: "Read on the console's own pages, by a person signed in.",
        },
        // What the account said of where it listens at a messenger (ADR-0190, ADR-0216, ADR-0323), read
        // on its page and changed by its own command alone (ADR-0209).
        listens: {
          title: "Where it listens",
          empty: "Nowhere by its own word.",
          loading: "Reading where it listens",
          couldNotLoad: "Where it listens could not be read.",
          intro:
            "By the account's own word. Whoever names it is heard anywhere, in what it left out too. Shown here, not changed.",
          followed: "Following",
          // A conversation left out of what is gathered, and a thread let go.
          left: "Left out",
          // Whom it takes another way than it would by itself, by its own word (ADR-0355).
          writers: "Writers",
          // Whoever writes at a messenger where the console is told nobody's accounts.
          unknown: "Anyone, while no plugin says whose accounts they are",
          hows: { now: "At once", gathered: "Gathered", off: "Not taken" },
          places: {
            conversation: "Conversation",
            thread: "Thread",
            // Where a source names a thread by its own id as it names a conversation, as
            // Discord's does: the console keeps the name and cannot tell which the row is.
            either: "Conversation or thread",
            // Another console the account is signed in at (ADR-0394).
            console: "Console",
          },
        },
        // What the account wakes itself for again and again (ADR-0397). How a time went is what
        // became of its turn, and no word on the work.
        wakes: {
          title: "Recurring work",
          loading: "Reading its recurring work",
          couldNotLoad: "Its recurring work could not be read.",
          empty:
            "None is kept. Ask the account for something every day, week or month: it keeps the time here itself.",
          intro:
            "In the workspace's time zone. The account keeps and changes these itself, and is told when one is removed here.",
          every: {
            hours: (hours: number) => (hours === 1 ? "every hour" : `every ${hours} hours`),
            day: (at: string) => `every day at ${at}`,
            weekday: (at: string) => `every weekday at ${at}`,
            days: (days: readonly string[], at: string) => `every ${days.join(", ")} at ${at}`,
            month: (day: number, at: string) =>
              `day ${day} of every month${day > 28 ? ", or its last," : ""} at ${at}`,
          },
          notYet: "not yet",
          hows: {
            waiting: "waiting",
            completed: "turn completed",
            failed: "turn failed",
            ended: "ended with its session",
            under_way: "under way",
          },
          next: { before: "next ", after: "" },
          last: { before: "last ", after: "" },
          passed: (times: number) => `${times} skipped`,
          since: { before: " since ", after: "" },
          remove: "Remove",
          removeAria: (name: string) => `Remove ${name}`,
          removeConfirm: "Remove it",
          removeWarning: "It does not come again, and its words are gone. The account is told.",
          cancel: "Cancel",
        },
        secrets: {
          title: "Secrets",
          intro:
            "By name. A value is typed here once, or taken from a file's text, and never shown again: only the account reads it back.",
          empty: "No secret is kept yet.",
          seedAria: "Seed a secret",
          seeded: "seeded by a supervisor",
          expires: (day: string) => `ends on ${day}`,
          name: "Name",
          namePlaceholder: "git.token",
          value: "Value",
          seed: "Seed",
          remove: "Remove",
        },
        record: {
          title: "Secret record",
          intro:
            "Who put in, read, sent or removed which secret, or approved a sign-in with it, and through which agent, the newest first; never a value.",
          empty: "Nothing was done to its secrets yet.",
          loading: "Reading the record",
          couldNotLoad: "The record could not be read.",
          someone: "Someone who is gone",
          action: {
            set: "put in",
            read: "read",
            removed: "removed",
            approved: "approved",
            revoked: "revoked",
            said: "sent",
          },
        },
        /**
         * A sign-in whose fields a page of another address shows, approved by a supervisor
         * from the link the agent handed them (ADR-0331). Short and plain: a person reads two
         * addresses here and decides, so nothing else stands beside them.
         */
        approvals: {
          asks: (name: string, site: string) => `Approve a sign-in at ${site} for ${name}?`,
          wrote: (name: string) =>
            `The console cannot tell who wrote this link. Approve only when ${name} sent it to you.`,
          what: (name: string, box: string, secret: string) =>
            `According to the link, this site shows a sign-in box from ${box}. Once approved, ${name} types the secret ${secret} into it.`,
          careful:
            "If either address is a fake site, the password can be leaked. Approve only when both addresses are right.",
          approve: "Approve",
          after:
            "It holds for every page of this site, for a new value of the secret too, until you revoke it in the list below.",
          title: "Sign-in approval",
          unread: (name: string) => `This link is not right. Ask ${name} for a new one.`,
          noSecret: (name: string, secret: string) => `${name} keeps no secret named ${secret}.`,
          elsewhere: (name: string, secret: string, belongs: string) =>
            `The secret ${secret} is for ${belongs}. Ask ${name} for a new link.`,
          already: "This sign-in has already been approved.",
          approved: (name: string, site: string) => `Approved. ${name} can now sign in at ${site}.`,
          supervisors:
            "Only its manager, a manager above them or an administrator can approve this sign-in.",
          list: "Approved sign-ins",
          empty: "No sign-in has been approved yet.",
          box: (box: string) => `Sign-in box from ${box}`,
          revoke: "Revoke",
          loading: "Reading the approved sign-ins",
          couldNotLoad: "The approved sign-ins could not be read.",
        },
        // Where its command is signed in, away from every machine (ADR-0390).
        environments: {
          title: "Its environments",
          intro:
            "Where its product works in the cloud, the console command there needs a sign-in of this account. Make one for each environment.",
          madeBy: (by: string) => `Made by ${by}`,
          lastUsed: "last used",
          neverUsed: "never used",
          until: "good until",
          off: "not good any more",
          left: "Whoever made one of these does not supervise the account any more, so it lets nobody in. End it, and make one of your own where the account still works.",
          end: "End",
          make: "Make a sign-in",
          namePlaceholder: "The desk's environment",
          ready: (name: string) => `The sign-in for ${name}`,
          putThere:
            "Put these lines into the environment, at the product's page. Never into a repository, and not into a message.",
          once: "They are shown this once. Whoever holds them is this account, with its secrets and any role it is given. They work for as long as you supervise the account.",
        },
        // The sign-in of its product, for an account at the console (ADR-0387).
        signIn: {
          title: "Its product's sign-in",
          linked: (by: string) => `Linked by ${by}`,
          until: "good until",
          none: "No sign-in is linked, and the account does not work without one.",
          out: "The product signed this one out, or it ended. Link it again: what came meanwhile waits in order.",
          left: "Whoever linked this sign-in does not supervise the account any more, so it is not used. Link one of your own.",
          begin: "Link a sign-in",
          again: "Link it again",
          unlink: "Unlink",
          stop: "Stop",
          another: (by: string) => `${by} is linking a sign-in for this account.`,
          asked:
            "Asking the product for its link. This takes a few seconds, and longer the first time.",
          sent: "The code is with the product. This takes a few seconds.",
          open: "Sign in",
          openPage: "Open the sign-in page",
          type: "Type the code",
          code: "Code",
          bring: "Bring the code back",
          bringBack: "The code the page gives you",
          handOver: "Hand it over",
          begunByYou:
            "Go on only if you began this here yourself. If a website or another person gave you this link or code, stop.",
          yoursAlone:
            "Sign in with an account of your own: this agent account alone works with it.",
          goodUntil: "The link is good until",
          file: "If that does not work, make one on a machine and bring it",
          run: "Sign in from a terminal",
          machine: "a machine",
          /** The systems the first of the two lines is for, by the product. */
          anew: { "codex-cloud": "Linux, Mac", "claude-cloud": "Linux" } as Readonly<
            Record<string, string>
          >,
          windows: "PowerShell",
          alone:
            "This makes a sign-in for this agent: where it shares the one you use yourself, one of the two may be signed out.",
          keychain: "A Mac keeps the sign-in in its keychain, and has no file to bring.",
          bringFile: "Bring what the file holds",
          fileAt: "File",
          paste: "What the file holds",
          after: "Delete the folder of that file once it is linked.",
          choose: "Choose the file",
          link: "Link it",
          tooLarge: "This file is larger than a sign-in is.",
          kept: "The console keeps it sealed, for this account alone, and shows it to nobody. It is used for as long as you supervise the account.",
          problems: {
            volume:
              "The console has nowhere to keep the product's command, and the account cannot run here until it does. Whoever operates the console adds the folder.",
            network: "The product's command could not be fetched. Try again in a minute.",
            platform:
              "The product has no command for the system this console runs on, so the account cannot run here.",
            changed:
              "The product's command is not the one its maker published, and is not run. Whoever operates the console reads in its log what to do.",
            link: "The product gave no link to its own page. Try again, or make a sign-in for this agent on a machine and bring that.",
            code: "The product did not take that code. Copy all of it, and hand it over again.",
            expired: "The time to sign in was over. Begin again.",
            room: "Too many people are signing in here right now. Try again in a few minutes.",
            refused:
              "The product ended without a sign-in. Try again, or make one for this agent on a machine and bring that.",
            left: "Whoever began this does not supervise the account any more.",
            cut: "The console started anew meanwhile. Begin again.",
          } as Readonly<Record<string, string>>,
        },
        // How the account runs, as the console keeps it (ADR-0385).
        runs: {
          title: "How it runs",
          where: "Runs",
          /** The way to the page of steps (ADR-0393). */
          steps: "Set it up in the cloud, step by step",
          places: { machine: "On a machine", hosted: "At the console" } as Readonly<
            Record<string, string>
          >,
          hosting: {
            chosen:
              "Its product works in its provider's cloud, and the console hands it its messages: no machine of yours takes part.",
            runs: "The console runs it: no machine of yours takes part.",
            rests: "It rests at the console, and wakes with the next message.",
            /** Before the moment it began to wait. */
            queued: "It waits for its turn at the console. Since:",
            down: "What runs accounts at the console is not there now. The account goes on once it is back.",
            waits: {
              driver:
                "This product works on a machine. At the console an account takes one that works in the cloud.",
              machine:
                "Its runner on a machine still runs. The console takes over once the turn under way there is over.",
              sign_in:
                "It waits for a sign-in of its product: none is linked, or the one that was has ended.",
              place: "No place is named for its product to work in.",
              volume:
                "The console has nowhere to keep the product's command, and the account cannot run here until it does. Whoever operates the console adds the folder.",
              network:
                "The product's command could not be fetched. The console tries again every minute.",
              platform:
                "The product has no command for the system this console runs on, so the account cannot run here.",
              changed:
                "The product's command is not the one its maker published, and is not run. Whoever operates the console reads in its log what to do.",
              room: "The console runs as many accounts as it does at once: this one waits for its turn.",
              start: "It could not be started. The console tries again every minute.",
            },
          },
          driver: "Product",
          driverHint:
            "Another product begins a new conversation, and has to be on the machine the account runs on.",
          driverHintAtConsole: "Another product begins a new conversation.",
          drivers: {
            claude: "Claude Code",
            codex: "Codex",
            acp: "Another, over ACP",
            "claude-cloud": "Claude Code, in the cloud",
            "codex-cloud": "Codex, in the cloud",
          } as Readonly<Record<string, string>>,
          conversation: "Conversation",
          conversations: {
            continuous: "Goes on",
            daily: "New every day",
            weekly: "New every week",
          } as Readonly<Record<string, string>>,
          wake: "Woken from, beside the console",
          sources: { slack: "Slack", discord: "Discord" } as Readonly<Record<string, string>>,
          cloud: "In the cloud",
          cloudEnvironment: "Environment",
          cloudSession: "Session",
          cloudRepository: "Repository",
          cloudName: "The address of the environment's own page at the product, or its whole id.",
          cloudSessionName: "The session's name, or its address at the product's page.",
          cloudSessionNeeded:
            "It needs one: make a session at the product's page, and write its name or its address here.",
          cloudEnvironmentNeeded:
            "It needs one: write the address of the environment's own page at the product here.",
          cloudRepositoryName: "Written as owner/name.",
          gathered: "How often messages reach it",
          gatherEvery: "Handed over, every (minutes)",
          outsidersEvery: "From outsiders, every (minutes)",
          outsidersHour: "Wakes by one outsider, an hour",
          outsidersDay: "Wakes by all outsiders, a day",
          costs: "What costs money",
          costsDecide: "Who decides",
          costsBy: {
            supervisors: "Its supervisors",
            itself: "The account itself",
          } as Readonly<Record<string, string>>,
          costMembers: "Who can answer",
          costMembersAlso: "They can answer what cannot be undone too.",
          /** Who can answer where the account decides its costs itself: what cannot be undone, and its supervisors alone. */
          costMembersItself: "Who answers what cannot be undone",
          /** Those of its supervisors who are not named one by one: beside its manager, and where who that is is not shown. */
          costMembersAbove: "Managers above and administrators",
          costMembersSupervisors: "Its managers and administrators",
          /** One named who left, or who reports to the account by now. */
          costMemberOut: "cannot answer now",
          // What the account's own link asks a supervisor to change (ADR-0418).
          asked: {
            title: "Change of settings",
            asks: (name: string) => `Change ${name}'s settings?`,
            on: "Added to who can answer what costs money",
            off: "Taken off who can answer what costs money",
            notYet:
              "Not saved yet. The console cannot tell who wrote this link: save it only if you want this change.",
            unread: (name: string) => `This link is not right. Ask ${name} for a new one.`,
            nobody:
              "This link names someone who cannot be added: you do not see them here, they left, or they are this account or report to it. Change who decides below, or ask an administrator.",
            unfit: "This change does not fit the settings as they are now. Change them below.",
            already: "The settings say this already.",
            saved: "Saved.",
            supervisors:
              "Only its manager, a manager above them or an administrator can make this change. Send the link to one of them.",
          },
          status: "Status at a messenger",
          statusOff: "Not shown",
          statusOwn: "In words of its own",
          statusPlain: "Shown in the usual words",
          secrets: "Secrets handed to a session",
          secretsNone: "None",
          /** No runner took the desk's `runner.json` into the settings yet. */
          notMoved:
            "The account's runner has not started on this version yet, and until it does the runner.json on its desk counts. What is said here by then stands, and the rest is taken over from the file.",
          notRead: (names: string) =>
            `Written by a later version, not read by this one and kept as it stands: ${names}.`,
          intro: "A change is taken within half a minute, once no turn is under way.",
          /** What is read on the page and changed with the command, by who reads it. */
          byCommand: {
            account: "The status and the secrets are changed with console agent settings.",
            supervisor:
              "The status is changed with console agent settings, and which secrets are handed over is the account's own to say.",
          },
          save: "Save",
          couldNotLoad: "The settings could not be read.",
        },
        hours: {
          title: "Its day",
          start: "Starts",
          end: "Ends",
          save: "Save",
          intro:
            "In the workspace's time zone. At the start the console sends it the day's briefing: its tasks planned for today, those carried over and the decisions that wait; on the week's first day, the week's. At the end, where it has one, a wrap: to report on its open runs, leave what a skill should tell the next as a note on that skill and not in its own memory, and push its desk. An hour left empty is 09:00 for the start, and no end.",
        },
        elsewhere: {
          title: "Accounts elsewhere",
          empty: "None is recorded yet.",
          intro:
            "What the agent is called at each service where it holds an account, as it or a supervisor recorded them; never a secret. What to close when the account is taken out.",
          addAria: "Add an account elsewhere",
          service: "Service",
          serviceProblem:
            "A service is named in small letters, digits and hyphens, with a letter first: github.",
          name: "Name there",
          add: "Add",
          remove: "Remove",
        },
        persona: {
          title: "Persona",
          name: "Name",
          role: "What it does",
          save: "Save",
        },
      },
    },
    needYou: {
      title: "Agents that need you",
      intro: "Agents that report to you and have failed, been refused or gone quiet.",
    },
    // What an account's product last said of what its subscription allows (ADR-0156). A window
    // is named as its driver calls it; the two every product has are said in the person's words.
    usage: {
      near: "Near its limit",
      resets: { before: "resets ", after: "" },
      said: { before: "as of ", after: "" },
      windows: { "5-hour": "5 hours", weekly: "Week" },
      windowOf: (window: string, of: string) => `${window} (${of})`,
    },
    accounts: {
      title: "Agent accounts",
      intro:
        "The agent accounts that report to you, or to someone who reports to you. Each is a member of its own: it signs in with an account of its own and works under the rules a person does.",
      others: "Other agent accounts",
      othersIntro: "Their manager is someone else.",
      yours: "Connected agents",
      yoursIntro:
        "The agents that act as you, each with a token of yours: what one of them does, you did through it.",
      list: "Agent accounts",
      add: "Add an agent account",
      empty: {
        title: "No agent account yet",
        body: "An administrator adds one here. It is a member from then on, and signs in with an account of its own.",
      },
      mineEmpty: {
        title: "You manage no agent account",
        body: "An account whose manager you are, or whose manager reports to you, is listed here. Every agent account of the workspace is among the people.",
      },
      now: "Now",
      /** Over the list, how many someone has to look at, beside how many stand otherwise (ADR-0332). */
      look: "Needs a look",
      runs: "Runs",
      usage: "Usage",
      /** The machines the accounts run on, under them, for an administrator. */
      // The accounts the console runs itself (ADR-0380), for an administrator.
      hosting: {
        title: "At the console",
        up: "The console runs these agent accounts itself, on no machine of yours.",
        waiting: (count: number) =>
          `The console runs these agent accounts itself. ${count} ${count === 1 ? "waits" : "wait"} for something: the account's page says what.`,
        down: "What runs agent accounts at the console is not there: none of these works. Whoever operates the console starts it.",
        downWithNone:
          "What runs agent accounts at the console is not there now. No account is to run there.",
        lastHeard: "Last heard of:",
        since: "There since:",
        sinceNotKnown: "Since when it is there is not known.",
      },
      machines: {
        title: "Machines",
        intro: "What is in use of the machines the agent accounts run on.",
        /** Names the accounts on a machine, each with what it uses of it, to a screen reader. */
        byAccount: "What each account uses",
      },
      invited: "Invited",
      invitedHint: "Nobody has signed in with it yet. Work can be assigned to it already.",
      login: "Signs in as",
      /** Of an account made for its product's cloud, which signs in nowhere (ADR-0393). */
      noLogin: "It has no login yet",
      managerUnseen: "Not shown to you",
      savePicture: "Download its profile picture (PNG)",
      savePictureHint:
        "A PNG of 1024 pixels a side, for its profile at the messenger or the identity provider.",
      savePictureFailed: "The picture could not be saved here.",
      loadingProposals: "Rolling a few personas",
      form: {
        aria: "Add an agent account",
        proposals: "Choose a persona",
        proposalsHint: "A suggestion: change the name, the handle and the title as you like.",
        proposalsFailed:
          "The personas could not be read. Write the name and the handle yourself, or roll again; the console draws the picture.",
        roll: "Roll again",
        name: "Name",
        handle: "Handle",
        handleHint:
          "What the pages and the command call it by, as @handle: small letters, digits and hyphens. It never changes.",
        /** Said right under a handle that will not do. */
        handleProblem:
          "2 to 39 small letters, digits and hyphens, with a letter or a digit first and last.",
        handleReserved: "The console uses this word itself. Choose another.",
        title: "Title",
        titlePlaceholder: "What it does, in a line",
        who: "Who it is",
        place: {
          title: "Where it works",
          machine: "On a machine you prepare for it",
          cloud: "In its product's cloud, run by this console",
          cloudHint:
            "It needs no machine. What it takes, a sign-in of the product and a repository, is on its page next, step by step.",
          product: "Product",
          withLogin: "Give it a login of its own as well",
          withLoginHint: "Needed only once it is to work on a machine.",
        },
        signsIn: "The account it signs in with",
        signsInHint:
          "An agent account signs in to this console as a person does, with an account of its own. Name that account exactly: the console lets in this one and no other.",
        provider: "Signs in through",
        login: "Login",
        loginAt: {
          google: {
            label: "Google Workspace address",
            example: "mira@acme.example",
            invalid: "An address, as mira@acme.example.",
            named: (login: string, provider: string) =>
              `It signs in as ${login}, through ${provider}. The account need not be there yet: it has to be before its machine is set up.`,
            unnamed: (provider: string) =>
              `Write the account it signs in with at ${provider}. It need not be there yet: it has to be before its machine is set up.`,
          },
          gh: {
            label: "GitHub login",
            example: "acme-mira",
            invalid: "A GitHub login: letters, digits and hyphens, 39 at most.",
            named: (login: string, provider: string) =>
              `It signs in as ${login}, through ${provider}. The account has to be there already, one the organization holds: a login nobody holds yet is whoever registers it first.`,
            unnamed: (provider: string) =>
              `Write the account it signs in with at ${provider}: one that is there already and that the organization holds. A login nobody holds yet is whoever registers it first.`,
          },
        },
        /** A member signs in with the login written: adding the account would make that member the account. */
        member: {
          warning: (name: string, login: string) =>
            `${name} is a member here already and signs in as ${login}. Added with this login, that member becomes the agent account, with everything they did, and never goes back. For an account of the agent's own, write another login.`,
          confirm: "Make this member the agent account",
        },
        loginDerived:
          "Put together from the workspace's services; change it where the account is called otherwise.",
        reports: "Whom it reports to",
        next: "Next, on its page: an invitation that leads a machine to it.",
        nextCloud: "Next, on its page: the steps to its first answer.",
        manager: "Manager",
        managerHint:
          "Its manager is whom it turns to first and who answers for it; an administrator names another at any time. A private project adds it as it adds any member.",
        submit: "Add the agent account",
      },
    },
    // What an agent account's status says at a messenger while it works (ADR-0170): the
    // runner's words, shown there and on no page. `{time}` stands for the moment it is back.
    status: {
      thinking: "Thinking",
      working: "Working · a bit slow to reply",
      limited: "Recharging",
      back: "back at {time}",
    },
  },

  sessions: {
    title: "Sessions",
    list: "Your sessions",
    loading: "Loading the sessions",
    intro:
      "The browsers signed in to your account, and any command signed in as you. Sign out of any you do not recognize or no longer use.",
    introIdle: (days: string) =>
      `The browsers signed in to your account, and any command signed in as you. Sign out of any you do not recognize or no longer use. A session not used for ${days} days ends on its own.`,
    current: "Current session",
    on: (browser: string, platform: string) => `${browser} on ${platform}`,
    command: (name: string) => `The console command: ${name}`.replace(/: $/, ""),
    unknownBrowser: "Unknown browser",
    lastActive: "Last active",
    signedIn: "Signed in",
    from: (address: string) => `IP ${address}`,
    /** Where a session signed in from, where it is not where it was last seen: a place, its address, or both. */
    signedInFrom: (where: string) => `Signed in from ${where}`,
    /** Through what a session signed in (ADR-0256), right after when it did: "Signed in Dec 1 with GitHub". */
    signedInWith: (provider: string) => `with ${provider}`,
    providers: { gh: "GitHub", google: "Google" } satisfies Record<ProviderKey, string>,
    end: "Sign out",
    endOthers: "Sign out of all other sessions",
    // The sessions that ended, kept for a while (ADR-0256): how each ended, and when.
    past: {
      title: "Past sign-ins",
      list: "Your past sign-ins",
      intro: (days: string) =>
        `The sessions that ended in ${days === "1" ? "the last day" : `the last ${days} days`}.`,
      empty: "No session has ended yet.",
      endedBy: {
        sign_out: "Signed out",
        ended: "Ended from another session",
        supervisor: "Ended by a supervisor",
        expired: "Expired unused",
      } satisfies Record<SignInEnd, string>,
      ended: "Ended",
      /** Where a past sign-in was last seen, where that is not where it signed in from. */
      lastSeenFrom: (where: string) => `Last seen from ${where}`,
    },
  },

  setup: {
    goodUntil: "The invitation is good until",
    /** What a language other than English says of the guide's own words; nothing in English. */
    inEnglish: "",
    /** Over the parts of the guide that are folded. */
    rest: "The agents do the rest, and ask for what they cannot. Open a part to read it.",
    who: {
      operator: "Whoever prepares the machine",
      agent: "The agent",
      manager: "Its manager",
    },
    notFound: {
      title: "No setup is here",
      body: "No setup has that code: it was never made, its day has passed, or the account's command has signed in already. A supervisor of the account makes a new invitation on the account's page.",
    },
    couldNotLoad: "The setup could not be read.",
    home: "To the console",
  },
  connect: {
    title: "Connect an agent",
    aria: "Connect",
    codeAria: "The code",
    codeLabel: "The code your agent showed",
    continue: "Continue",
    lookingUp: "Looking the code up",
    notACode: "That is not a code: eight letters and digits, in two groups.",
    noSuchCode:
      "No agent asks to connect with this code. A code is good for fifteen minutes and for one approval; ask your agent for a new one.",
    couldNotAsk: "The console could not be asked.",
    asks: {
      title: "An agent asks to connect as you",
      callsItself: "It calls itself:",
      showedCode: "The code it showed:",
      ifNot:
        "If that is not the code on your screen, or you did not ask for this, say that it is not yours.",
      approvedMeans:
        "Approved, it works here as you, within what you may do, until you disconnect it on your Agents page. It gets a token of its own, which nobody sees, you included.",
      asked: "Asked",
      goodUntil: "good until",
      /** Where the request came from (ADR-0240): a place, its address, or both. */
      from: "It asked from:",
      command: "Its command:",
      commandIs: (version: string | null, platform: string | null) =>
        `console${version === null ? "" : ` ${version}`}${platform === null ? "" : ` on ${platform}`}`,
      sameAddress: "It asked from the address you are on now.",
      otherAddress: {
        title: "It asked from another address than yours",
        body: "Approve only if you ran the command yourself on another machine, such as a remote server or a container. If you did not, say that it is not yours.",
      },
    },
    approve: "Approve",
    notMine: "Not mine",
    asSelf: {
      title: "A command asks to sign in as you",
      means:
        "Approved, that command is you on its machine: it holds a session of your own, kept while it is used and ended when left unused, and does what a token may. You see it, and end it, among your sessions.",
      approve: "This is me",
      approved: {
        title: (name: string) => `"${name}" is signed in as you`,
        body: "The command gets its session on its own; there is nothing to copy. You can close this page, or see where you are signed in on your Sessions page.",
        sessionsPage: "Sessions page",
      },
    },
    approved: {
      title: (agent: string) => `"${agent}" is connected as you`,
      body: "The agent gets its token on its own; there is nothing to copy. You can close this page, or see what is connected on your Agents page.",
      agentsPage: "Agents page",
    },
    denied: {
      title: "Nothing was connected",
      body: "The code is spent. An agent that should connect shows a new one when told again.",
    },
    words: {
      title: "Connecting an agent",
      tellYourAgent: "Tell your agent, in its own chat:",
      quote: (origin: string) =>
        `Run these two commands, and do what the second says:\nnpm install -g @skillcdn/console\nconsole login --url ${origin}`,
      doesTheRest:
        "An agent that can run commands does the rest: it installs the command, connects, and shows you an address with a code.",
      byHand: "By hand, where no agent runs the command for you:",
    },
  },
};

export type Messages = typeof en;
