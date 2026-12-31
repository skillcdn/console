import type { ChangeName, EventKind } from "@skillcdn/console/api";
import { OF_AN_ERASURE_THAT_WAITS } from "../auth/policy.js";
import type { ChangeRecord, OwnChange } from "../db/queries/changes.js";

// What changed, by name, and who may hear of it (ADR-0316): the one place that says which of the
// things a page shows an event may have changed. Pure: who sees a project, supervises an account
// or sees everyone is asked of the database by the streams (`live-feed.ts`), at the moment a
// name is told. A name is told to whoever may see what it stands for and to nobody else: a word
// too few is made up for by the page's own beat, and a word too many would say that something
// happened where its reader may not look.

/** Who hears a name. */
export type Hearer =
  /** Every member. */
  | "everyone"
  /** Whoever sees everyone of the workspace: not a member whose people are narrowed to those of their projects (ADR-0035). */
  | "whole"
  | "administrators"
  /** Whoever may see the project. */
  | { readonly project: string }
  /** One member, by their id, or by the login an event names them with. */
  | { readonly person: string }
  | { readonly login: string }
  /** Whoever supervises the agent account, and the account. */
  | { readonly account: string }
  /** Whoever reads the plugin's own events. */
  | { readonly plugin: string };

export interface Word {
  /** The name told; left out for a project's or an account's own, which are spelled with the key or the handle found with who hears it. */
  readonly name?: ChangeName | undefined;
  readonly to: Hearer;
}

const say = (to: Hearer, ...names: readonly ChangeName[]): Word[] =>
  names.map((name) => ({ name, to }));

/** What a member sees more or less of when what they are changes. */
const BY_ROLE = ["projects", "people", "teams", "agents", "plugins"] as const;

/** The kinds of event of a plugin after which every member's list of the plugins is another. */
const PLUGINS_FOR_ALL: readonly EventKind[] = [
  "plugin.enabled",
  "plugin.disabled",
  "plugin.upgraded",
  "plugin.recovered",
  // Members were told of a notice, whoever joined among them: it is on the front page of whom it is for.
  "plugin.notified",
];
/** Those an administrator's alone is another after, but for whom a role of it was given to. */
const PLUGINS_FOR_ADMINISTRATORS: readonly EventKind[] = [
  "plugin.configured",
  "plugin.granted",
  "plugin.revoked",
  "plugin.failed",
  "plugin.purged",
];

const WHO_MANAGES: readonly EventKind[] = [
  "person.deactivated",
  "person.reactivated",
  "person.manager_changed",
];

/**
 * Whether somebody manages a member they did not after an event, or nobody any more, and may
 * hold a role of a plugin by it (ADR-0068). The event names whom the member reports to now and
 * never whom before, who is the one that loses it, so that everyone's list is read. An agent
 * account is made with its manager (ADR-0084): listed with a handle, or of a member there was.
 * Whoever joins reports to nobody yet, or to whom they did before they first signed in.
 */
const whoManages = ({ kind, data }: ChangeRecord): boolean =>
  WHO_MANAGES.includes(kind) ||
  (kind === "person.listed" && data.handle !== undefined) ||
  (kind === "person.updated" && data.fields?.includes("kind") === true);

/**
 * Whether a role of a plugin was given to more than one member, or taken from them: to everyone,
 * a team or a project's members. The event says of the last two what they are called and not who
 * they are, so that everyone's list is read, which is their own to read.
 */
const givenToMany = ({ kind, data }: ChangeRecord): boolean =>
  data.everyone === true ||
  ((kind === "plugin.granted" || kind === "plugin.revoked") &&
    (data.team !== undefined || data.key !== undefined));

/**
 * The page of an agent account shows the member it is: whatever an event says of a member, their
 * own page is another after it. It is said here, of the kinds and not of the writers, so that no
 * writer has to think of it. A member who is no agent account has no such page, and nobody hears
 * the word, which the streams find as they look for who does.
 */
const itsPage = ({ data }: ChangeRecord): Word[] =>
  data.personId === undefined ? [] : [{ to: { account: data.personId } }];

/** The names an event says changed, each with who hears it. */
export function wordsOf(change: ChangeRecord): readonly Word[] {
  const { kind, projectId, data } = change;
  const project = projectId === undefined ? undefined : { project: projectId };
  const words: Word[] = project === undefined ? [] : [{ to: project }];
  const [about] = kind.split(".");
  switch (about) {
    case "project":
      if (project !== undefined) {
        words.push(...say(project, "projects"));
        if (data.archived !== undefined) {
          // The decisions of a project put away wait for nobody (ADR-0193).
          words.push(...say(project, "me"));
        }
        if (data.fields?.includes("visibility") === true) {
          // Everyone saw it before or sees it now, with the decisions that wait for them there
          // and the roles its members have in the plugins.
          words.push(...say("everyone", "projects", "me", "plugins"));
        }
        if (data.login !== undefined) {
          // Listed, or listed no more: whoever left sees it no longer, and learns so by their list.
          words.push(...say({ login: data.login }, "projects", "me", "plugins"));
        }
      }
      break;
    case "person":
      if (OF_AN_ERASURE_THAT_WAITS.includes(kind)) {
        words.push(...say("administrators", "people", "agents"));
        break;
      }
      words.push(...say("whole", "people", "agents"), ...itsPage(change));
      if (data.login !== undefined) {
        words.push(...say({ login: data.login }, "me"));
        if (kind === "person.role_changed") {
          words.push(...say({ login: data.login }, ...BY_ROLE));
        }
      }
      if (whoManages(change)) {
        words.push(...say("everyone", "plugins"));
      }
      break;
    case "team":
      words.push(...say("whole", "teams", "people"));
      if (data.login !== undefined) {
        // A role of a plugin may be the team's.
        words.push(...say({ login: data.login }, "plugins"));
      }
      break;
    case "category":
      words.push(...say("everyone", "categories"));
      break;
    case "workspace":
      if (kind === "workspace.notes_waiting" || kind === "workspace.notified") {
        // No page shows it but the bell and the front page of whom it is told to, who hear of it as they are told.
        break;
      }
      // Its settings are everyone's to read, and who sees whom is one of them.
      words.push(
        ...(kind === "workspace.updated"
          ? say("everyone", "me", "people")
          : kind === "workspace.bound_near"
            ? // What the workspace holds came near a bound (ADR-0365): its administrators are told.
              say("administrators", "me")
            : say("whole", "people")),
      );
      break;
    case "agent":
      words.push(...say("whole", "agents"), ...itsPage(change));
      break;
    case "plugin":
      if (
        PLUGINS_FOR_ALL.includes(kind) ||
        givenToMany(change) ||
        // A capability turned on or off brings or takes the pages that need it (ADR-0337).
        data.capabilities !== undefined
      ) {
        words.push(...say("everyone", "plugins"));
      } else if (PLUGINS_FOR_ADMINISTRATORS.includes(kind)) {
        words.push(...say("administrators", "plugins"));
        if (data.login !== undefined) {
          words.push(...say({ login: data.login }, "plugins"));
        }
      }
      break;
    default:
      // A task, a decision, a run, a goal, a page: the project's own.
      break;
  }
  return words;
}

const AN_ID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const A_PLUGIN = /^plugin:([a-z][a-z0-9-]{1,31})$/;
const AN_ACCOUNT = new RegExp(`^agent:(${AN_ID})$`);
/** Each name once at the most, whoever sends it: a notification holds some thousands of them. */
const A_PERSON = new RegExp(`^(${AN_ID})((?: (?:me|tokens|plugins)){1,3})$`);

/**
 * What a notification of the database says beyond that the board changed (`tellPeople`,
 * `tellAgent`, `tellPlugin`); nothing for one that says no more, or that no reader knows. Any
 * role of the database may send one, a plugin's among them: it is read as strictly as any other
 * word from outside, and all it can do is have a page read again by whoever may read it.
 */
export function nudgeOf(payload: string): readonly Word[] {
  const plugin = A_PLUGIN.exec(payload)?.[1];
  if (plugin !== undefined) {
    return [{ name: `plugin:${plugin}`, to: { plugin } }];
  }
  const account = AN_ACCOUNT.exec(payload)?.[1];
  if (account !== undefined) {
    return [{ to: { account } }];
  }
  const [, person, names = ""] = A_PERSON.exec(payload) ?? [];
  return person === undefined
    ? []
    : names
        .trim()
        .split(" ")
        .map((name) => ({ name: name as OwnChange, to: { person } }));
}
