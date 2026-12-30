import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Test support: where the console writes a row that is kept for a member, read out of its own
// sources, and how each is held for one who was erased since (ADR-0352): so that a writer added
// later fails a test until it says so. The tables are the ones the erasure itself empties for a
// member. Not compiled.

const SOURCES = fileURLToPath(new URL("../", import.meta.url));

/** The text between two marks of a source; a mark that is not there fails the test that asked. */
function between(text: string, from: string, to: string): string {
  const begins = text.indexOf(from);
  const ends = text.indexOf(to, begins + from.length);
  if (begins === -1 || ends === -1) {
    throw new Error(`the source holds no "${from.trim()}" with "${to.trim()}" after it`);
  }
  return text.slice(begins, ends);
}

/** The tables whose rows an erasure removes, by their names in the schema module. */
export function tablesKept(): readonly string[] {
  const source = readFileSync(`${SOURCES}db/queries/erasure.ts`, "utf8");
  const few = between(source, "async function forgetKept(", "\n}\n");
  const many = between(source, "const KEPT_IN_NUMBERS", "\n];\n");
  return [
    ...new Set([
      ...[...few.matchAll(/\.delete\((\w+)\)/g)].map((one) => one[1] ?? ""),
      ...[...few.matchAll(/delete from \$\{(\w+)\}/g)].map((one) => one[1] ?? ""),
      ...[...many.matchAll(/^ {2}\[(\w+),/gm)].map((one) => one[1] ?? ""),
    ]),
  ].sort();
}

/**
 * Every place that inserts into one of those tables, as `<file>: <function> <table>`: the
 * function, or the method of a class, the statement stands in.
 */
export function writersOfKept(): readonly string[] {
  const tables = tablesKept().join("|");
  const inserted = new RegExp(`\\.insert\\((${tables})\\)|insert into \\$\\{(${tables})\\}`, "g");
  // What begins a function at the edge of a module, or a method two columns in.
  const begun =
    /^(?:export )?(?:async )?function\*? (\w+)|^(?:export )?const (\w+)\b|^ {2}(?:async )?\*?#?(\w+)(?:<[^>]*>)?\(/gm;
  return readdirSync(SOURCES, { recursive: true, encoding: "utf8" })
    .map((file) => file.replaceAll("\\", "/"))
    .filter(
      (file) => file.endsWith(".ts") && !file.includes(".test.") && !file.startsWith("testing/"),
    )
    .flatMap((file) => {
      const text = readFileSync(`${SOURCES}${file}`, "utf8");
      const functions = [...text.matchAll(begun)];
      return [...text.matchAll(inserted)].map((one) => {
        const within = functions.findLast((each) => each.index < one.index);
        const name = within?.[1] ?? within?.[2] ?? within?.[3] ?? "the module";
        return `${file}: ${name} ${one[1] ?? one[2]}`;
      });
    })
    .sort();
}

/** A row that is bound to no member: a login that waits for whoever signs in with it. */
const A_LOGIN = {
  never: "a login an operator or an administrator let in, bound to nobody",
} as const;
/** A member who is being let in at this moment, whose row the same transaction made or holds. */
const LET_IN = { never: "the member being let in, whom the same transaction holds" } as const;

/**
 * How each of those places is held: `asked` is the name by which `erasure-names.int.test.ts` asks
 * it for a member who was erased after the write was decided, `never` why it can write nothing of
 * one. A new place fails `db/kept-writers.test.ts` until it stands here.
 */
export const HELD: Readonly<
  Record<string, { readonly asked: string } | { readonly never: string }>
> = {
  "db/queries/admins.ts: grantAdministrator listings": A_LOGIN,
  "db/queries/admins.ts: listAdministratorAlone listings": A_LOGIN,
  "db/queries/admins.ts: listFormerAdmins listings": A_LOGIN,
  "db/queries/adoption.ts: listEverybody listings": {
    never: "whoever is in, in a database taken in before anybody is served from it",
  },
  "db/queries/agent-environments.ts: makeEnvironment sessions": { asked: "environment" },
  "db/queries/agent-invitations.ts: makeInvitation agentInvitations": { asked: "invitation" },
  "db/queries/agent-listens.ts: sayListens agentListens": { asked: "listens" },
  "db/queries/agent-listens.ts: sayListens agentWriters": { asked: "listens" },
  "db/queries/agent-reports.ts: keepReport agentReports": { asked: "report" },
  "db/queries/agent-runners.ts: lockedRunner agentRunners": { asked: "message" },
  "db/queries/agent-runners.ts: writeSignal agentSignals": { asked: "message" },
  "db/queries/agent-secret-offers.ts: offerSecret agentSecretOffers": { asked: "secret offered" },
  "db/queries/agent-secrets.ts: keepSecret agentSecrets": { asked: "secret given" },
  "db/queries/agent-secrets.ts: note agentSecretAccesses": { asked: "secret given" },
  "db/queries/agent-settings.ts: beginSettings agentSettings": LET_IN,
  "db/queries/agent-settings.ts: locked agentSettings": { asked: "settings" },
  "db/queries/agent-wakes.ts: keepOwnWake agentWakes": { asked: "wake" },
  "db/queries/agents.ts: createAgentAccount listings": LET_IN,
  "db/queries/agents.ts: recordAgentAccounts agentAccounts": { asked: "accounts elsewhere" },
  "db/queries/connect.ts: createConnectRequest connectRequests": {
    never: "a request nobody approved yet; whoever approves it is asked for as `approval`",
  },
  "db/queries/hosting.ts: beginHosted agentHosted": { asked: "hosted, begun" },
  "db/queries/hosting.ts: beginHosted sessions": { asked: "hosted, begun" },
  "db/queries/hosting.ts: sayHosted agentHosted": { asked: "hosted, said" },
  "db/queries/messenger-accounts.ts: putMessengerAccount messengerAccounts": {
    asked: "messenger account",
  },
  "db/queries/notifications.ts: makeNotification notifications": { asked: "notification" },
  "db/queries/notifications.ts: setFollow taskFollows": { asked: "follow" },
  "db/queries/pack-connects.ts: startPackConnect packConnects": { asked: "pack" },
  "db/queries/pack-connects.ts: startPackConnect workspacePackConnects": { asked: "pack" },
  "db/queries/people.ts: bindListing listings": LET_IN,
  "db/queries/people.ts: createListing listings": A_LOGIN,
  "db/queries/people.ts: updatePersonStatus listings": { asked: "taken back in" },
  "db/queries/plugin-notices.ts: settleNotice pluginNotices": { asked: "notice settled" },
  "db/queries/plugin-notices.ts: showNoticeTo pluginNotices": { asked: "notice shown" },
  "db/queries/plugin-notices.ts: tellOfNotice pluginNotices": { asked: "notice told" },
  "db/queries/plugins.ts: addGrant pluginGrants": { asked: "grant" },
  "db/queries/product-sign-ins.ts: beginLinking agentProductLinks": { asked: "linking begun" },
  "db/queries/product-sign-ins.ts: link agentProductSignIns": { asked: "sign-in linked" },
  "db/queries/projects.ts: addMember projectMembers": { asked: "project's member" },
  "db/queries/projects.ts: createProject projectMembers": { asked: "project" },
  "db/queries/projects.ts: updateMember projectMembers": { asked: "project's owner" },
  "db/queries/sessions.ts: createSession sessions": { asked: "session" },
  "db/queries/teams.ts: addTeamMember teamMembers": { asked: "team" },
  "db/queries/tokens.ts: createToken tokens": { asked: "token" },
  "plugins/records.ts: upload pluginUploads": { asked: "upload" },
};
