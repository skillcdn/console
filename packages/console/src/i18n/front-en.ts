import type { SignInFailure } from "../api.js";
import type { WorkspaceServed, WorkspaceStanding } from "../front-door.js";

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
    lead: "Each workspace here has an address of its own. Open yours, and sign in there.",
    /** For an operator who is signed in, and shown to nobody else. */
    operate: "Look after the workspaces",
  },

  signIn: {
    title: "Operators",
    lead: "Sign in to look after the workspaces of this deployment.",
    with: (provider: string) => `Sign in with ${provider}`,
    going: (provider: string) => `Going to ${provider}…`,
    none: "No way to sign in is set up here.",
    failure: {
      denied: "The provider did not confirm the sign-in.",
      expired: "This sign-in is over. Go back to where you began, and sign in again.",
      failed: "The sign-in did not complete. Try again in a moment.",
      refused: "This account is not an operator of this deployment.",
      suspended: "This workspace is suspended, and nobody new is let in.",
    } satisfies Record<SignInFailure, string>,
  },

  tabs: { workspaces: "Workspaces", record: "Record" },

  state: {
    making: "Being made",
    active: "Active",
    suspended: "Suspended",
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
      goOn: "Go on with it",
      steps: {
        role: "Its own account at the database server",
        database: "Its own database",
        schema: "The database is filled",
        administrator: "The first administrator is named",
        separation: "It is checked to be apart from the other workspaces",
      } as Readonly<Record<string, string>>,
    },

    usage: {
      title: "What it holds",
      unread: "What it holds could not be read.",
      readAt: "Read",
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
      numberWrong: "A number, nought or more.",
      untilNeedsBound: "Give a limit of its own first.",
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
      done: (login: string) => `${login} is an administrator of it now.`,
    },

    host: {
      title: "Change its address",
      body: "Point the new name at this deployment first. The old address stops answering, and everybody signs in again at the new one. Agent accounts are set up again at the new one too.",
      host: "New address",
      submit: "Change the address",
      done: "The address is changed.",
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
    hostHintAlone: "One name, as team.example.com. It has to lead to this deployment.",
    administrator: "First administrator",
    administratorHint:
      "A login at the git host, or an address at Google. They sign in, and let the others in.",
    submit: "Make the workspace",
  },

  record: {
    title: "Record",
    lead: "What operators did, from these pages and on the server. It is only ever added to.",
    of: (name: string) => `Of ${name} alone.`,
    none: "Nothing is recorded yet.",
    onServer: "On the server",
    more: "Show earlier ones",
    outcome: { refused: "Refused", failed: "Failed" },
    /** What a line of the record says beside the act, by the name it is kept under. */
    details: {
      before: "before",
      after: "after",
      until: "until",
      bounds: "of its own",
      host: "address",
      step: "step",
      said: "why",
      login: "who",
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
      "workspace new": "Made a workspace",
      "workspace list": "Listed the workspaces",
      "workspace check": "Checked a workspace",
      "workspace limits": "Changed the limits",
      "workspace host": "Changed the address",
      "workspace suspend": "Suspended it",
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
