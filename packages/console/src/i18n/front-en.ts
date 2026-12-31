import type { SignInFailure } from "../api.js";
import type {
  InvitationRefusal,
  InvitationStanding,
  WorkspaceServed,
  WorkspaceStanding,
} from "../front-door.js";

// The words of the front door's own pages (ADR-0367), in English: of a deployment that holds
// several workspaces, and of nobody who runs one console by itself, which is why they are in a
// pack of their own and no page of a workspace loads them.

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const frontEn = {
  /** What the pages are called, in the head and in the browser's tab. */
  title: "Console",
  nothingHere: {
    title: "There is nothing at this address",
    body: "The link may be wrong. A workspace has an address of its own.",
  },
  couldNotReach: "The page could not be read. Try again.",

  root: {
    title: "Workspaces",
    lead: "Each workspace here has an address of its own. Sign in to see yours, or open its address.",
    /** The way to the list of whoever is there. */
    mine: "Your workspaces",
    /** For an operator who is signed in, and shown to nobody else. */
    operate: "Look after the workspaces",
  },

  /** At the address of a workspace that does not answer. */
  away: {
    nowhere: {
      title: "There is no workspace at this address",
      body: "The address may be wrong, or the workspace is not ready yet or was removed. Ask whoever gave you the address.",
    },
    shortly: {
      title: "This workspace cannot be reached now",
      body: "It opens here by itself once it can be. If it does not in a few minutes, tell whoever administers the workspace.",
    },
    closed: {
      title: "This workspace is closed",
      body: "Nobody can open it for now. To have it opened again, or to get something out of it, ask whoever runs the console.",
    },
  },

  mine: {
    title: "Your workspaces",
    signIn: "Sign in to see the workspaces your account is in.",
    as: (login: string) => `Signed in as ${login}.`,
    none: {
      title: "No workspace yet",
      body: "One you were added to is listed once you have signed in at its own address.",
    },
    suspended: "Suspended",
    closed: "Closed",
    another: "Use another account",
  },

  invited: {
    title: "Make your workspace",
    signIn: "You were invited to make a workspace. Sign in, and you are its administrator.",
    lead: (login: string) => `You are its administrator, as ${login}.`,
    noCode: {
      title: "This link is not whole",
      body: "Copy the whole link from the invitation, and open it again.",
    },
    unknown: {
      title: "This invitation cannot be used",
      body: (login: string) =>
        `It is over, was used, or is for another account than ${login}. Ask whoever sent it for a new one.`,
    },
    name: "Name",
    nameHint: "What its people see, on every page. You can change it later.",
    label: "Address",
    labelHint: "Lowercase letters, digits and hyphens. You cannot change it later.",
    labelMakes: (host: string) => `Your workspace is at ${host}. You cannot change it later.`,
    labelWrong: "Lowercase letters, digits and hyphens, with a letter or a digit first and last.",
    submit: "Make the workspace",
    /** The steps of its making, to whoever makes it, who can do nothing with what each is at the server. */
    steps: {
      role: "Getting ready",
      database: "Room for its data",
      schema: "Its first contents",
      administrator: "You, as its administrator",
      separation: "A last check",
    } as Readonly<Record<string, string>>,
    stopped:
      "Nothing made so far is lost. Go on with it. If it stops again, tell whoever invited you.",
    ready: {
      title: (name: string) => `${name} is ready`,
      body: "Sign in there, and add the others on its People page.",
      open: "Open the workspace",
    },
  },

  signIn: {
    title: "Operators",
    lead: "Sign in to look after the workspaces of this deployment.",
    with: (provider: string) => `Sign in with ${provider}`,
    going: (provider: string) => `Going to ${provider}…`,
    none: "No way to sign in is set up here.",
    failure: {
      denied: "The sign-in was cancelled or not allowed. Try again.",
      expired: "The sign-in took too long or was finished in another browser. Try again.",
      failed: "The sign-in did not complete. Try again in a moment.",
      full: "This workspace is full, and nobody new can come in.",
      refused: "This account is not an operator of this deployment.",
      suspended: "This workspace is suspended, and nobody new is let in.",
    } satisfies Record<SignInFailure, string>,
  },

  tabs: { workspaces: "Workspaces", invitations: "Invitations", record: "Record" },

  state: {
    making: "Being made",
    active: "Active",
    suspended: "Suspended",
    closed: "Closed",
    deleting: "Being deleted",
  } satisfies Record<WorkspaceStanding, string>,

  list: {
    title: "Workspaces",
    make: "New workspace",
    search: "Find a workspace",
    searchHint: "By its name, its short name or its address",
    none: { title: "No workspace yet", body: "Make the first one, and name who administers it." },
    noneFound: "No workspace is called that.",
    stopped: "Stopped half-way",
    behind: "Older version",
    notServed: "Not served",
    near: "Near a limit",
    full: "At a limit",
    ended: "Its own limits ended",
    troubles: (n: number) => plural(n, "thing went wrong", "things went wrong"),
    lastActive: "Last used",
    neverActive: "Not used yet",
    /** Before how long ago a closed one was closed, where the others say when they were last used. */
    closed: "Closed",
    deletable: "Can be deleted for good",
  },

  one: {
    open: "Open it",
    back: "All workspaces",
    facts: {
      title: "About it",
      address: "Address",
      slug: "Short name",
      made: "Made",
      lastActive: "Last used",
      never: "Not yet",
      closed: "Closed",
      schema: "Database",
      current: "Up to date",
      behind: (version: string) => `At an older version: ${version}`,
      noVersion: "Not brought to a version yet",
    },
    served: {
      served: "",
      keys: "It is not served: its keys are sealed with another secret than the deployment has.",
      unreachable: "It is not served: its database cannot be reached.",
      separation: "It is not served: its database is not kept apart from the others.",
      schema: "It is not served: its database is newer than this version of the console.",
    } satisfies Record<WorkspaceServed, string>,

    making: {
      title: "Being made",
      body: "This goes on by itself, whether or not this page is open.",
      stopped: "The making stopped here",
      stoppedBody: "Nothing made so far is lost. Go on with it once what stopped it is mended.",
      /** Of one somebody made from an invitation, for an operator, who names its administrator anew by going on. */
      stoppedInvited:
        "Somebody who was invited began it. Mend what stopped it, and they go on from their own link. Go on with it here only in their place: you name its administrator then.",
      goOn: "Go on with it",
      steps: {
        role: "Its own account at the database server",
        database: "Its own database",
        schema: "The database is filled",
        administrator: "The first administrator is named",
        separation: "It is checked to be apart from the other workspaces",
      } as Readonly<Record<string, string>>,
    },

    takingIn: {
      title: "Being taken in",
      body: "A console of its own is becoming this workspace. It goes on at the server, with the command below, and the workspace opens once it is whole.",
    },

    usage: {
      title: "What it holds",
      unread: "What it holds could not be read.",
      readAt: "Read",
      /** Where something is full: to an operator, who gives it more room themselves. */
      full: "Where it is full, it takes no more. Give it more under Limits, below.",
    },

    limits: {
      title: "Limits",
      set: "Set of limits",
      setHint: "The sets are named in the deployment's configuration.",
      setDefault: "default",
      unknownSet: (set: string) => `${set}, which the deployment no longer names`,
      own: "Limits of its own",
      ownHint: "Where one is given, it holds in place of the set's.",
      bounds: {
        projects: "Projects",
        people: "People",
        agentAccounts: "Agent accounts",
        storedBytes: "Files, in GB",
        plugins: "Plugins that are on",
      } as Readonly<Record<string, string>>,
      ofSet: (value: string) => `The set's: ${value}`,
      noneOfSet: "The set has none",
      until: "Until",
      untilHint: "The last day its own limits hold, by UTC. Empty: without an end.",
      ended: "Its own limits ended, and the set's hold again.",
      endedWere: (said: string) => `They were: ${said}.`,
      others: (said: string) => `Limits of its own that are changed at the server alone: ${said}.`,
      unread: (names: string) =>
        `Limits of its own that this version does not know, and leaves as they are: ${names}.`,
      numberWrong: "A number, nought or more.",
      untilNeedsBound: "Give a limit of its own first.",
      changed: "Somebody changed these limits while you were typing. What you typed is not saved.",
      showNow: "Show them as they are now",
      save: "Save the limits",
      saved: "Saved.",
    },

    runners: {
      title: "Runners of its agent accounts",
      none: "No agent account has a runner yet.",
      version: "Version",
      accounts: "Agent accounts",
      heard: "Heard from lately",
      other: "Another version",
    },

    troubles: {
      title: "What went wrong",
      lead: (days: number) => `By kind: what is so now, and the runs of the last ${days} days.`,
      none: "Nothing.",
      kind: "Kind",
      count: "How many",
      kinds: {
        runs_failed: "Runs that failed",
        runs_abandoned: "Runs nobody finished",
        agents_model_refused: "Agent accounts whose model refused them",
        agents_sign_in: "Agent accounts whose product is signed out",
        agents_start: "Agent accounts whose product does not start",
        agents_crashed: "Agent accounts whose product stopped",
        agents_usage_limit: "Agent accounts at a usage limit",
        agents_cut_again: "Agent accounts cut off again and again",
        agents_no_heartbeat: "Agent accounts not heard from",
        plugin_jobs: "Plugin jobs that failed",
      } as Readonly<Record<string, string>>,
    },

    administrator: {
      title: "Name an administrator",
      body: "For a workspace nobody can get into any more. Whoever is named is one at their next sign-in there.",
      login: "Login at the git host, or address at Google",
      submit: "Name them",
      done: (login: string) => `${login} becomes an administrator when they next sign in there.`,
    },

    name: {
      title: "Change its name",
      body: "What its people see, on every page.",
      name: "New name",
      submit: "Change the name",
      done: "The name is changed.",
    },

    host: {
      title: "Change its address",
      body: "Point the new address at this deployment first. The old address stops answering, and everybody signs in again at the new one. Agent accounts are set up again at the new one too.",
      host: "New address",
      submit: "Change the address",
      done: "The address is changed.",
    },

    standing: {
      suspend: {
        title: "Suspend it",
        body: "Its people can read it, and nothing in it can be changed. Its agents stop.",
        submit: "Suspend the workspace",
        ask: (name: string) => `Suspend ${name}?`,
      },
      resume: {
        title: "It is suspended",
        body: "Its people can read it, and nothing in it can be changed. Its agents stand still.",
        submit: "Open it again",
        ask: (name: string) =>
          `Open ${name} again?\n\nIts people can change things in it again, and its agents go on.`,
      },
      close: {
        title: "Close it",
        body: "Nobody can open it, and its agents stop. Everything in it is kept, and you can open it again as it was.",
        confirm: (slug: string) => `Type ${slug} to go on`,
        submit: "Close the workspace",
      },
      closed: {
        title: "It is closed",
        body: "Nobody can open it, and its agents stand still. Everything in it is kept.",
        submit: "Open it again",
        ask: (name: string) =>
          `Open ${name} again?\n\nIts people come in as they did before, and its agents go on.`,
      },
    },

    /** Of a workspace that is closed, half made or going: it is done at the server alone, by the command under these. */
    deletion: {
      title: "Delete it for good",
      from: (when: string) =>
        `From ${when} on it can be deleted at the server, with the command below. Everything in it goes then, its files too, and nothing brings it back. It is never deleted by itself.`,
      now: "It can be deleted now, at the server, with the command below. Everything in it goes then, its files too, and nothing brings it back. It is never deleted by itself.",
      unmade: "What was made of it so far can be taken away at the server, with the command below.",
      going: "Being deleted",
      goingBody:
        "Nobody can open it any more. This goes on at the server, whether or not this page is open.",
      stopped: "The deleting stopped here",
      stoppedBody:
        "Mend what stopped it, then run the command below at the server. What is left goes then.",
      /** Said once it is gone, on the list that is gone on to. */
      done: (slug: string) => `${slug} was deleted.`,
    },

    record: { title: "What was done to it", all: "The whole record" },
  },

  make: {
    title: "New workspace",
    name: "Name",
    nameHint: "What its people see, on every page.",
    slug: "Short name",
    slugHint: "Lowercase letters, digits and hyphens. It does not change.",
    slugWrong: "Lowercase letters, digits and hyphens, with a letter or a digit first and last.",
    host: "Address",
    hostHint: (host: string) => `Left empty, it is ${host}.`,
    hostHintUnnamed: "Left empty, it is made of the short name.",
    hostHintAlone:
      "One address, as team.example.com, without a port. It has to lead to this deployment.",
    administrator: "First administrator",
    administratorHint:
      "A login at the git host, or an address at Google. They sign in, and let the others in.",
    submit: "Make the workspace",
    /** Beside a refusal, to the workspace this page goes on with, which is half made no more. */
    seeIt: "See the workspace",
  },

  invite: {
    title: "Invitations",
    lead: "Whoever opens the link makes one workspace, and is its first administrator.",
    impossible: {
      title: "Nobody can be invited yet",
      body: "Set WORKSPACE_HOST_PATTERN first. The address of a workspace somebody makes is made of it.",
    },
    new: "New invitation",
    /** What the chosen set holds the workspace to, which whoever makes it gives away. */
    holds: {
      title: "Limits of its workspace",
      nothing: "No limits: it takes as many people, agent accounts, projects and files as come.",
      noLimit: "no limit",
    },
    login: "Only for this account",
    loginHint:
      "A login at the git host, or an address at Google. Left empty, whoever has the link can use it.",
    note: "Note",
    noteHint:
      "The team or the channel the link goes to, to tell it from the others later. Every operator reads it, nobody else.",
    days: "Days it is open",
    daysWrong: (atMost: number) => `A whole number from 1 to ${atMost}.`,
    submit: "Make the link",
    /** Beside the button once a link was made here, until something of the next one is filled in. */
    nextOne: "For another one, fill in something first.",
    made: {
      title: "The link is ready",
      body: "Copy it now. It is not shown again.",
    },
    list: "Invitations made",
    none: "None yet.",
    anyone: "For whoever has the link",
    only: (login: string) => `For ${login}`,
    /** Of one that made no workspace that is there, and opens no more. */
    noWorkspace: "No workspace",
    madeAt: "Made",
    until: "Open until",
    /** When somebody with the link could not use it though it opens, and why. */
    refused: {
      at: "Could not be used",
      why: {
        no_room: "The database server has too few connections left for another workspace.",
        server: "The server refused to make a workspace. The deployment's log says why.",
      } satisfies Record<InvitationRefusal, string>,
    },
    takeBack: "Take it back",
    /** What the button of one row is called, which begins as it reads: by its note or whom it is for, and when it was made. */
    takeBackOf: (which: string, madeAt: string) => `Take it back: ${which}, made ${madeAt}`,
    /** What is asked before it is, by the same name. */
    takeBackAsk: (which: string, madeAt: string) =>
      `Take back this invitation?\n\n${which}, made ${madeAt}\n\nIts link stops working. This cannot be undone.`,
    /** What was done with it, whose row may stand behind the next page of the list by then. */
    takenBack: (which: string, madeAt: string) => `Taken back: ${which}, made ${madeAt}`,
    standing: {
      open: "Open",
      begun: "Being used",
      used: "Used",
      over: "Over",
      revoked: "Taken back",
    } satisfies Record<InvitationStanding, string>,
  },

  record: {
    title: "Record",
    lead: "What operators did, from these pages and on the server, what was made by invitation, and the names administrators gave their workspaces. It is only ever added to.",
    of: (name: string) => `Of ${name} alone.`,
    none: "Nothing is recorded yet.",
    onServer: "On the server",
    /** Who did it, of a workspace made by whoever was invited to. */
    byInvitation: "By an invitation",
    /** Of a name an administrator of the workspace gave it. */
    byAdministrator: "An administrator of it",
    more: "Show earlier ones",
    outcome: { refused: "Refused", failed: "Failed" },
    /** What a line of the record says beside the act, by the name it is kept under, in the order they are read in. */
    details: {
      before: "before",
      after: "after",
      until: "until",
      bounds: "of its own",
      host: "address",
      step: "step",
      said: "why",
      login: "who",
      set: "set of limits",
      resumed: "went on with one half made",
      unlisted: "administrators named before and taken away",
      read: "only read",
      given_up: "given up half taken in",
    } as Readonly<Record<string, string>>,
    acts: {
      "operator grant": "Named an operator",
      "operator revoke": "Took an operator's right away",
      "operator sign-in": "Signed in",
      "operator list": "Listed the operators",
      "invitation new": "Made an invitation",
      "invitation revoke": "Took an invitation back",
      "workspace new": "Made a workspace",
      "workspace list": "Listed the workspaces",
      "workspace check": "Checked a workspace",
      "workspace limits": "Changed the limits",
      "workspace name": "Changed the name",
      "workspace host": "Changed the address",
      "workspace suspend": "Suspended it",
      "workspace close": "Closed it",
      "workspace resume": "Opened it again",
      "workspace delete": "Deleted it",
      "workspace export": "Took a copy out",
      "workspace adopt": "Took a console in",
      "workspace rotate": "Changed its secret",
      "workspace rotate forget": "Forgot its old secret",
      "workspace reseal": "Sealed its keys again",
      "admin grant": "Named an administrator",
      "admin revoke": "Took an administrator's right away",
      "admin list": "Listed the administrators",
    } as Readonly<Record<string, string>>,
  },
};

type Words<T> = T extends string
  ? string
  : T extends (...args: infer A) => string
    ? (...args: A) => string
    : { readonly [K in keyof T]: Words<T[K]> };

/** Every word of the front door's own pages. */
export type FrontWords = Words<typeof frontEn>;
