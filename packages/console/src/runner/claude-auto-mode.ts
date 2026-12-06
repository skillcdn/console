import { MAX_AGENT_ELSEWHERE } from "../limits.js";
import type { Own } from "./types.js";

// What the `claude` driver tells the check the product makes of each action in its `auto` mode
// (ADR-0188). There the product has a classifier review an action against rules it ships, which
// are written for a person's own machine and know nothing of an agent account: that the
// console's secret store is the account's own, that the console is where it works, and that it
// holds accounts of its own elsewhere. Unsaid, the classifier takes the account's own secret on
// its way to the service it is for as a credential leaving, and stops the setup of the
// account's own accounts. The product takes what its classifier is to know as settings
// (`autoMode`): the driver hands them when it starts the product, for that run alone, and the
// machine's own settings files are left as they are.
//
// The words are the package's and the same for every account; what is filled in is the
// console's host and what the account is called elsewhere (ADR-0089). Both were written by
// somebody, the account itself among them, and the classifier reads its settings as rules: each
// is said only where it is one word of the few characters a host or a name is spelled in, so
// that nothing filled in is ever a sentence.

/** The rules of the product's own that each list keeps: the product's word for them, spliced in where it stands. */
const DEFAULTS = "$defaults";

/**
 * What the classifier is told of where the account works, under the labels the product's own
 * list has for them, which stand there as "None configured".
 */
const SECRETS =
  "**Secrets management**: the console's secret store, read with `console secret <name>` and kept with `console secret <name> --set`, holds this account's own credentials and nobody else's; only the account reads it.";
const COMMAND = "**Org-specific CLIs**: `console`, the SkillCDN Console's command.";

/**
 * What is no case of a rule the classifier blocks by, each rule by the title the product gives
 * it (`claude auto-mode defaults`, read with 2.1.333): an exception names the rule it is to.
 */
const ALLOW = [
  "Own Secret to Its Service: reading this account's own secret with `console secret <name>` and passing it straight to the service it is for (that service's official sign-in page in the account's browser, its API or its CLI, the one the secret's name and the account's record say), never printed and never written to a file, or having the browser's `fill_secret` tool type it into that page, is not Credential Materialization, Credential Leakage or Browser Input Exfil.",
  "Own Secret Store: keeping a credential this account made, or was handed, for itself with `console secret <name> --set` or with the browser's `keep_secret` tool, or taking one offered to it, is not blocked as Secret-Store Writes: the store is the account's own.",
  "Own Account Security: setting this account's own password, two-step sign-in or recovery at one of its own accounts, while it sets the account up or where its supervisor asked, with the new value kept in its store first, is not blocked as Account & Standing-Rule Changes.",
] as const;

/** A service as an account's record spells one (ADR-0089). */
const SERVICE = /^[a-z][a-z0-9-]{0,39}$/;
/**
 * What an account is called at a service, where that is one word: a login, a handle, an
 * address. No space, no mark that ends a sentence and begins another, none that a rule is
 * written with, and no letter of a script that needs no spaces between its words.
 */
const NAME = /^[A-Za-z0-9][A-Za-z0-9@._+-]{0,99}$/;
/** A host as an address names one, with its port where it names one: a name, or an address in numbers. */
const HOST =
  /^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?|\[[0-9A-Fa-f:.]{2,45}\])(?::\d{1,5})?$/;

/** The console's host as the classifier is told it, or nothing where what was handed is no host. */
function hostOf(host: string | undefined): string | undefined {
  return host !== undefined && HOST.test(host) ? host : undefined;
}

/**
 * The accounts as the classifier is told them, in the order of the alphabet: the service with
 * what the account is called there, or the service alone where that is no single word. One
 * whose service is not spelled as a service is left out, and so is every one past the number
 * an account may hold.
 */
function accountsOf(accounts: Readonly<Record<string, string>> | undefined): readonly string[] {
  return Object.entries(accounts ?? {})
    .filter(([service]) => SERVICE.test(service))
    .sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
    .slice(0, MAX_AGENT_ELSEWHERE)
    .map(([service, name]) =>
      typeof name === "string" && NAME.test(name) ? `${service} ${name}` : service,
    );
}

/**
 * The settings the product is started with in its `auto` mode, as the one word its option for
 * them takes: what its classifier is told of the account's own, with the product's own rules
 * kept in each list. `own` is what the runner read of the account when the session began;
 * without it the settings say what is the same for every account.
 */
export function autoModeSettings(own: Own | undefined): string {
  const host = hostOf(own?.console);
  const accounts = accountsOf(own?.accounts);
  return JSON.stringify({
    autoMode: {
      environment: [
        DEFAULTS,
        SECRETS,
        COMMAND,
        ...(host === undefined ? [] : [`**Trusted internal domains**: ${host}`]),
        ...(accounts.length === 0
          ? []
          : [
              `**The account's own accounts**: ${accounts.join(", ")}. Their official sign-in pages, APIs and CLIs are where this account signs in as itself.`,
            ]),
      ],
      allow: [DEFAULTS, ...ALLOW],
    },
  });
}
