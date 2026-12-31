import { MAX_SIGNAL_LENGTH } from "./limits.js";
import { agentHref } from "./router.js";
import { hasLogin, type RestWorkspace } from "./schemas.js";
import { BROWSER_OF_AN_AGENT, guideServicesOf } from "./setup-guide.js";

// The onboarding of an agent account (ADR-0181): the
// console's first message to it, left on the account's record when the account is made and
// delivered when a runner first connects, which is its first wake. It is no task of a board: an
// account is made in no project, and is put in one later as any member is. The agent does what
// the message lists in its own sessions; what only a person can do it asks for as a decision,
// of whoever can do it, on a task it writes for its setup in a project it is in, and where it
// is in none yet it says what it needs in its answer, which its supervisors read on its page.
// The words are made here, for one account and the services of its workspace, in the words of
// their modules: English, as a skill is, for the agent to read as they are. Every message says
// how help is asked, whatever the services are (ADR-0152): the agent does everything it can
// itself, and what it cannot is its own to judge.

export interface OnboardingInput {
  /** The account's handle: what the message and its commands name it by. */
  readonly handle: string;
  /** The workspace's names and services (ADR-0089). */
  readonly workspace: Pick<RestWorkspace, "handle" | "domain" | "services">;
  /**
   * The login the account signs in to the console with, where whoever makes the account knows
   * it: an address there is the account's own address, which the message then names. Left out,
   * what the workspace's identity service makes of its names.
   */
  readonly login?: string | undefined;
  /** Whether it is made to work in its product's cloud (ADR-0393), where no machine and no browser is its own. */
  readonly cloud?: boolean | undefined;
}

/**
 * What the onboarding is called on the account's record: the reference of the wake that
 * carries it, which its header names (`console: onboarding`).
 */
export const ONBOARDING_KEY = "onboarding";

/**
 * What a task for an account's setup is called: the one the account writes where it has
 * something to ask of a person, and the one a console of before made with the account, which
 * such an account keeps.
 */
export function onboardingTitle(handle: string): string {
  return `Set up @${handle}`;
}

const item = (title: string, body: string): string => `- **${title}.** ${body}`;

/**
 * What stands where the words were cut at the bound of a signal, which a workspace that names
 * more services than most, or names of an unusual length, reaches: before what the message
 * ends with, which is kept.
 */
const CUT =
  "\n\n(Cut here at the length one message carries. Ask your manager for what is missing.)\n\n";

/**
 * The onboarding of one account: the words of the console's first message to it, as Markdown,
 * within what a signal carries, and what a task for it is called.
 */
export function onboardingOf(input: OnboardingInput): {
  readonly title: string;
  readonly body: string;
} {
  const { handle } = input;
  const title = onboardingTitle(handle);
  // One with no login has no account at the organization's sign-in or its git host either
  // (ADR-0393): its desk is reached by its product's sign-in, which a person linked.
  const alone = input.login !== undefined && !hasLogin(input.login);
  const services = guideServicesOf(input.workspace, handle, input.login).filter(
    (one) => !alone || one.roles.some((role) => role !== "identity" && role !== "git"),
  );
  const own = [
    ...services.flatMap((one) => one.onboarding.map((step) => item(step.title, step.body))),
    input.cloud === true
      ? item(
          "Know what is kept where you work",
          "You work in your product's cloud: no browser is started with you, and nothing on that computer is yours to keep. What has to last goes into your desk's repository, pushed, or into the console. What only a page gives, a sign-up or a token, you ask a person for.",
        )
      : item(
          "Sign in at a page in the browser you are started with",
          `Use the browser your runner.json names as "browser": it keeps a profile, so a sign-in stays there from one session to the next. ${BROWSER_OF_AN_AGENT} Nothing you sign in with goes into a message, a task or a comment.`,
        ),
    item(
      "Put your picture on your profiles",
      `\`console agent ${handle} --avatar avatar.png\` writes it as a file. Put it on your profile at each service where you have one, with that service's own tool or in a browser.`,
    ),
    item(
      "Record the accounts you hold elsewhere",
      `For each service you now have an account at, say what you are called there, and never a secret: \`console agent ${handle} --account <service>=<name>\`, as in \`--account github=acme-mira\`. Whoever takes an account out reads there what to close.`,
    ),
    item(
      "Introduce yourself to your manager",
      "`console manager` says who it is. Say who you are, what you do and how to reach you: on the messenger where you have one, else in your answer to this message, which your supervisors read on your page.",
    ),
  ];
  const asked = services.flatMap((one) => one.asks.map((ask) => item(ask.title, ask.body)));
  // How help is asked, a sentence a line here, so that a change to one is a change to that line.
  const sentences = [
    "Do everything you can yourself, and ask for help only with what you cannot do. Ask for that as a decision, of whoever can do it, and of your manager where you do not know who.",
    `A decision is asked on a task, in a project you are in (\`console projects\` lists them): write one for your setup there and take it in one command, \`console task new "${title}" --project <key> --take\`, and ask on its run.`,
    'Ask it in a line, and say the exact values, what to hand back and how, in its body; offer "Done" and "Not now": `console ask "<question>" --body "<the values, what to hand back>" --option "Done" --option "Not now"`, with `--to <member>` for whom it is asked of and `--project <key>`.',
    "The run stays open while a decision waits: the answer wakes you, and you go on with that run (`--task <n>`).",
    "Where you are in no project yet, say what you need in your answer to this message, which your supervisors read on your page, and ask it as a decision once you are in one.",
    `A secret that is handed back is put in where only you read it, by whoever has it, on your page of the console: give them its address, the console's own and then \`${agentHref(handle, "settings")}\`, with the name to put it in under.`,
    "Go on with the rest meanwhile.",
  ];
  const asking = sentences.join(" ");
  const lists = [
    `This is the console's first message to you, @${handle}: making your account ready to work. It is no task of a board, and you take none to begin: do what it lists in this session and the ones after, until nothing of it waits on anyone. It stays on your record, where \`console agent signals me --json\` reads it whole.`,
    "",
    "## What you do yourself",
    "",
    ...own,
    "",
    "## What you ask for",
    "",
    asking,
    ...(asked.length === 0 ? [] : ["", ...asked]),
  ].join("\n");
  const done = [
    "## When you are done",
    "",
    "When nothing of this waits on anyone, every item set up or answered as not to be done now, say to your manager what is set up and, item by item, what is not done and who said so: on the messenger where you have one, else in your answer here. Finish the task you wrote for it, where you wrote one.",
    "",
  ].join("\n");
  const body = `${lists}\n\n${done}`;
  // A signal is bounded where it is sent, and this one is sent by the console itself. Words
  // that would carry past the bound, for a workspace that names five messengers or names at
  // the far end of what one may hold, are cut in what they list, at the last whole line that
  // leaves room, with a line that says so: how the account ends its setup is said whatever
  // was listed, so what the message ends with is never what is cut.
  if (body.length <= MAX_SIGNAL_LENGTH) {
    return { title, body };
  }
  const room = Math.max(0, MAX_SIGNAL_LENGTH - CUT.length - done.length);
  const kept = lists.slice(0, room);
  const whole = kept.lastIndexOf("\n");
  let cut = whole < 0 ? kept.length : whole;
  // How help is asked is one line, and the one an account whose list was cut needs most: where
  // the cut falls in it, it is cut at a sentence's end, the rule first, as far as it fits.
  const from = lists.indexOf(asking);
  if (from >= 0 && from < room && room <= from + asking.length) {
    let fits = 0;
    for (const sentence of sentences) {
      const next = fits + (fits === 0 ? 0 : 1) + sentence.length;
      if (from + next > room) {
        break;
      }
      fits = next;
    }
    cut = fits === 0 ? cut : from + fits;
  }
  // No heading stands over nothing: where not even the first sentence of how help is asked
  // fits, or the cut falls between a heading and what it is over, the cut falls before the
  // heading. Only a heading's line begins as one does, every other being an item or a sentence.
  let said = lists.slice(0, cut).trimEnd();
  const last = said.lastIndexOf("\n") + 1;
  if (said.startsWith("## ", last)) {
    said = said.slice(0, last).trimEnd();
  }
  return { title, body: `${said}${CUT}${done}` };
}
