import type { RestDecision } from "../schemas.js";
import { deciderLogins } from "./format.js";
import { atHand, lineForAnother, lineToRun, signInAgain } from "./to-run.js";

// What follows a refusal of the console, where there is something to do about it (ADR-0167).
// The console says what is wrong; the command adds the way on, in the lines this command runs,
// and says nothing where the console's own words are all there is to say. It stands here and on
// no page of the help: a page is read before a command, by whoever may never be refused, and a
// refusal is read by the one it happened to. A code the console gains is given its line here,
// or is named as one that needs none in the test that holds every code there is to one of the
// two (`apps/console`, `http/ways-on.test.ts`).

/** What a way on may need to know of the refusal, the console that refused and this command. */
export interface Refused {
  /** After how many seconds the console may be asked again, where it said so. */
  readonly retryAfter: number | undefined;
  /** The console that refused, by its origin. */
  readonly at: string | undefined;
  /** The project the refused address named, by its key. */
  readonly project: string | undefined;
  /** The decision the refusal is about, as it stands, where the console said it. */
  readonly decision: RestDecision | undefined;
  /** How this command is brought to the console's version, where it is installed. */
  readonly update: () => string;
}

const inSeconds = (seconds: number): string => `${seconds} ${seconds === 1 ? "second" : "seconds"}`;

const categories = (): string => `${lineToRun("console categories")} lists them.`;
const goals = (): string => `${lineToRun("console goals")} lists them.`;
const members = (): string => `${lineToRun("console members")} lists who may work in the project.`;
const people = (): string => `${lineToRun("console people")} lists the members you see.`;
const task = (): string =>
  `${lineToRun('console tasks --search "<words>"')} finds one by its title; one of another project is named with --project <key>.`;
const linkInstead = (): string =>
  "Hand in a link to where the file is instead, and say so in the report.";
const installConsoles = (refused: Refused): string =>
  `Install the console's version: ${refused.update()}; or ask the console's operator to update the console.`;

/** The way on after each refusal that has one. */
export const WAYS_ON: Readonly<Record<string, (refused: Refused) => string>> = {
  "client.outdated": (refused) => `Update the command: ${refused.update()}`,
  "client.too_new": installConsoles,
  "console.outdated": installConsoles,
  network: () =>
    `Is the console's address right? ${lineToRun("console whoami --url <origin>")} says what the command uses.`,
  "request.limited": ({ retryAfter }) =>
    `The console lets only so many requests through in a minute. Try again in ${retryAfter === undefined ? "a moment" : inSeconds(retryAfter)}.`,

  // Who is asking.
  "auth.required": ({ at }) =>
    // The environment's pair goes before a login, which would change nothing while it is set.
    atHand()?.going?.via === "environment"
      ? `The token in CONSOLE_TOKEN is not one the console knows, any more or at all. Set one it knows; or unset CONSOLE_URL and CONSOLE_TOKEN, and a person signs the command in: ${lineToRun(`console login --url ${at}`)}`
      : `The token is not one the console knows, any more or at all. A person signs the command in again: ${signInAgain()}`,
  "auth.deactivated": () =>
    `Tell the person: they are taken back in on the People page, by an administrator or by their organization, and this token works again then. ${lineToRun("console logout")} forgets it here meanwhile.`,
  "auth.not_admitted": () =>
    `Tell the person: they are back in when what let them in is named again, or when an administrator lists their login and they sign in again, and this token works again then. ${lineToRun("console logout")} forgets it here meanwhile.`,
  "auth.forbidden": () =>
    "What was asked is an administrator's, or an owner's of the project, and the person this token acts as is not one here. Hand the step to them.",
  "connect.too_many": () =>
    // A console before 0.9 refuses the one that begins; from 0.9 on, whoever approves too many.
    "Too many connections wait at the console. Try again in a few minutes.",

  // Projects and who is in them.
  "project.not_found": ({ at }) =>
    // Which console was asked is said: a command typed without `--url` goes to the machine's
    // default one, where a project made at another is not.
    `No project has this key at ${at}, or it is not yours to see. ${lineToRun("console projects")} lists the projects you may work in there.`,
  "project.archived": ({ project }) =>
    // The line is one to run: with the key of the project the refused address named, and with
    // the listing that names it where the address named none, at the console that refused.
    project === undefined
      ? `Its record is read as before. An administrator brings it back first, by its key, which this lists: ${lineForAnother("console projects --archived")}`
      : `Its record is read as before. An administrator brings it back first: ${lineForAnother(`console project restore ${project}`)}`,
  "project.key_taken": () => `${lineToRun("console projects")} lists them.`,
  "project.too_many": () => "Work goes on in a project there is.",
  "project.too_many_bytes": linkInstead,
  "project.invalid_address": () =>
    "The skills address is not one as SkillCDN spells it; none makes the organization's skills the project's.",
  "project.invalid_icon": () =>
    "The image must be a PNG, a JPEG, a GIF or a WebP, known by its bytes.",
  "member.exists": () =>
    `${lineToRun("console member role <member> <owner|member>")} changes what they are.`,
  "member.not_found": () => `${lineToRun("console members")} lists those who are.`,
  "member.invalid_person": people,
  "member.open_project": () =>
    `The project is open to the workspace, so everyone of it is a member already. ${lineToRun("console member add <member> --role owner")} lists an owner; ${lineToRun("console member role <member> member")} takes one back to member.`,
  "category.key_taken": categories,
  "category.not_found": categories,
  "category.in_use": () =>
    `${lineToRun("console task edit <number> --category <other|none>")} moves one.`,

  // Tasks, goals and runs.
  "task.not_found": task,
  "task.invalid_category": categories,
  "task.invalid_goal": goals,
  "task.invalid_worker": members,
  "task.invalid_reviewer": members,
  "task.not_in_review": () =>
    `Nothing was written. ${lineToRun("console task <number|id> --brief")} says where it stands; ${lineToRun("console task edit <number|id> --state <state>")} moves it.`,
  "task.too_many": () => "The work goes on in another project; ask the person which.",
  "goal.not_found": goals,
  "goal.invalid_category": categories,
  "goal.too_many": () => `${goals()} One done or dropped is still a goal.`,
  "run.not_found": () => `${lineToRun("console runs")} lists them.`,
  "run.task_not_found": task,
  "run.task_closed": () =>
    `Where it is to be worked again, it is opened first: ${lineToRun("console task edit <number> --state ready")}`,
  "run.not_yours": () => `${lineToRun("console runs --mine")} lists yours.`,
  "run.over": () => `What is left is done on a new run: ${lineToRun("console take <number>")}`,
  "run.too_many": () => "Write a new task for what is left, and take that.",
  "run.too_many_reports": () =>
    `Say the rest at the end: ${lineToRun('console finish --summary "<what was done, what is left>"')}`,

  // Decisions, pages and files.
  "decision.not_found": () =>
    `${lineToRun("console decisions")} lists those of the project, ${lineToRun("console decisions --mine")} those for you.`,
  "decision.changed_meanwhile": () =>
    `Nothing was answered. ${lineToRun("console decision <id>")} prints what it asks now.`,
  "decision.for_supervisors": ({ decision }) =>
    decision === undefined
      ? "Name nobody with --to: the console asks whoever may answer. Where nobody was named, none of them works in this project: have your manager added to it."
      : `It waits for ${deciderLogins(decision)}. What you know of it, say in a comment on its task. An answer one of them gave elsewhere is written down by the account that asked, with --by <member>.`,
  "decision.answered": () =>
    `${lineToRun("console decision <id>")} prints the answer; ${lineToRun('console decision <id> --outcome "<markdown>"')} writes what followed.`,
  "decision.no_such_option": () =>
    `${lineToRun("console decision <id>")} prints its options, each with its number.`,
  "decision.invalid_decider": members,
  "decision.too_many": () => "Ask the person in the report instead.",
  "document.not_found": () =>
    `${lineToRun("console docs")} lists the pages of a folder; ${lineToRun("console doc write <path>")} writes one.`,
  "document.version_not_found": () => `${lineToRun("console doc <path> --versions")} lists them.`,
  "document.conflict": () =>
    "Or a page stands there where --base 0 said none does. Read it again, and write from there.",
  "document.archived": () => `${lineToRun("console doc restore <path>")} brings it back first.`,
  "document.too_many": () => `Write on a page there is: ${lineToRun("console docs")} lists them.`,
  "file.unreadable_picture": () =>
    "A file begins as a picture and cannot be read to its end, so nothing was kept. Save the picture again with a program that opens it, and send that.",

  // The workspace, its people and its teams.
  "workspace.too_many_bytes": linkInstead,
  "workspace.changed_meanwhile": () =>
    `${lineToRun("console workspace")} says what it is called now.`,
  "person.not_found": people,
  "person.last_admin": () =>
    "The board keeps at least one administrator who has signed in, a person or an agent account. Make another member one first.",
  "person.still_in": () =>
    `The member is in, and only one taken out is erased: ${lineToRun("console person deactivate <member>")}, then erase.`,
  "person.erase_now_forbidden": () =>
    `With the seven days: ${lineToRun("console person erase <member> --for-good")}`,
  "person.of_organization": () =>
    "The organization says who is in: a person it let in comes and goes with it, and is listed by login to stay.",
  "listing.exists": () => `The login is let in already, or is a person's who is in. ${people()}`,
  "listing.not_found": () => `${lineToRun("console people")} lists them.`,
  "listing.unknown_host": () => `${lineToRun("console whoami --json")} names the ways in.`,
  "outsider.is_place": () =>
    `Name whoever wrote as a wake does, by the account and never by where they wrote: ${lineToRun("console person erase --writer <source>:<account> --for-good")}`,
  "outsider.is_member": () =>
    `That account is a member's at the messenger, and a member is erased as a member: ${lineToRun("console person deactivate <member>")}, then ${lineToRun("console person erase <member> --for-good")}.`,
  "team.not_found": () => `${lineToRun("console teams")} lists them.`,
  "team.invalid_member": people,

  // Agent accounts, their secrets and their wakes.
  "agent.not_found": () => `${lineToRun("console agents")} lists the agent accounts.`,
  "agent.settings_changed": () => lineToRun("console agent settings <handle>"),
  "agent.login_is_member": () =>
    "A member carries that login already, and nothing was changed. Name the login of the agent's own account with --login; or, to make that member the agent account for good, with everything they did, say so with --convert.",
  "agent.no_login": () => lineToRun("console agent <handle> --login <login>"),
  "agent.too_many_listens": () => `${lineToRun("console agent listen")} lists them.`,
  "agent.too_many_writers": () =>
    `Take one back: ${lineToRun("console agent hear <source>:<account> --default")}`,
  "setup.not_found": () =>
    `A supervisor of the account makes a new line: ${lineToRun("console agent invite <handle>")}`,
  "secret.not_found": () =>
    `${lineToRun("console secrets")} lists your own, ${lineToRun("console agent secrets <handle>")} those of an account you supervise.`,
  "secret.exists": () =>
    "--as <name> takes the offer under another name, --replace in the place of the one you keep.",
  "secret.offer_own": () => `Set it so: ${lineToRun("console secret <name> --set")}`,
  "secret.offer_not_found": () => `${lineToRun("console secrets --offered")} lists what waits.`,
  "secret.too_many_approvals": () =>
    `Take one back first: ${lineToRun("console agent secrets <handle> --approved")} lists them.`,
  "wake.not_found": () =>
    `${lineToRun("console agent wake me --list")} lists yours, ${lineToRun("console agent signals <handle>")} those of an account you supervise.`,
  "wake.too_many": () =>
    `${lineToRun("console agent wake me --list")} lists them, ${lineToRun("console agent wake me --cancel --key <name>")} takes one away.`,

  // Skills and plugins.
  "note.not_found": () => `${lineToRun("console skills --notes")} lists those you may read.`,
  "plugin.not_found": () => `${lineToRun("console plugins")} lists those you may use.`,
  "plugin.invalid_args": () =>
    `${lineToRun("console plugin <key> help <command>")} says what it takes.`,
  "plugin.secret_unset": () =>
    `An administrator sets it: ${lineToRun("console plugin <key> secret <name>")}`,
};

/** The way on after a refusal, as a line of its own; nothing where the console's words are all there is. */
export function wayOn(code: string, refused: Refused): string {
  const way = Object.hasOwn(WAYS_ON, code) ? WAYS_ON[code] : undefined;
  return way === undefined ? "" : `${way(refused)}\n`;
}
