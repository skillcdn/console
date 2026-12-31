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

/** The tables of the console's own schemas, each by the name its module gives it. */
function tablesOf(schema: string): readonly string[] {
  const source = readFileSync(`${SOURCES}${schema}`, "utf8");
  return [...source.matchAll(/^export const (\w+) = (?:pgTable|\w+\.table|\w+Named)\(/gm)].map(
    (one) => one[1] ?? "",
  );
}

/** The modules of the console, each by its path in `src`: neither a test nor what helps one. */
export function modules(): Readonly<Record<string, string>> {
  return Object.fromEntries(
    readdirSync(SOURCES, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter(
        (file) => file.endsWith(".ts") && !file.includes(".test.") && !file.startsWith("testing/"),
      )
      .map((file) => [file, readFileSync(`${SOURCES}${file}`, "utf8")]),
  );
}

/**
 * Every statement that inserts, as the function, or the method of a class, it stands in and what
 * it inserts into, the way it is written there: `.insert(<this>)`, `insert into ${<this>}` or
 * the SQL name after `insert into`.
 */
function inserts(
  from: Readonly<Record<string, string>>,
): readonly { readonly at: string; readonly into: string }[] {
  // The name alone between the brackets, or else what begins there.
  const inserted =
    /\.insert\(\s*(?:(\w+)\s*,?\s*\)|([^\n)]*))|\binsert\s+into\s+(?:\$\{([^}]*)\}|([\w."]+))/gi;
  // What begins a function at the edge of a module, or a method two columns in.
  const begun =
    /^(?:export )?(?:async )?function\*? (\w+)|^(?:export )?const (\w+)\b|^ {2}(?:async )?\*?#?(\w+)(?:<[^>]*>)?\(/gm;
  return Object.entries(from).flatMap(([file, text]) => {
    const functions = [...text.matchAll(begun)];
    return [...text.matchAll(inserted)].map((one) => {
      const within = functions.findLast((each) => each.index < one.index);
      const name = within?.[1] ?? within?.[2] ?? within?.[3] ?? "the module";
      // A name in plain SQL is told from a table's of the schema by its quotes.
      return { at: `${file}: ${name}`, into: one[1] ?? one[2] ?? one[3] ?? `"${one[4]}"` };
    });
  });
}

/**
 * Every place that inserts into one of those tables, as `<file>: <function> <table>`. A second
 * one in the same function is a place of its own, `... (2)`: it may ask nothing where the first
 * does.
 */
export function writersOfKept(from = modules()): readonly string[] {
  const kept = tablesKept();
  const seen = new Map<string, number>();
  return inserts(from)
    .filter(({ into }) => kept.includes(into))
    .map(({ at, into }) => {
      const place = `${at} ${into}`;
      const times = (seen.get(place) ?? 0) + 1;
      seen.set(place, times);
      return times === 1 ? place : `${place} (${times})`;
    })
    .sort();
}

/**
 * Every place that inserts into something else than a table by the name the schema's module gives
 * it: a value that holds one, a table by its SQL name. What such a one writes to, nothing here
 * can tell, so it is written the other way, or named in `TOLD_APART`.
 */
export function writersUntold(from = modules()): readonly string[] {
  const tables = [...tablesOf("db/schema.ts"), ...tablesOf("db/control/schema.ts")];
  return inserts(from)
    .filter(({ into }) => !tables.includes(into))
    .map(({ at, into }) => `${at} ${into}`)
    .sort();
}

/** Those of `writersUntold` that write to no table of the console's, and which they write to. */
export const TOLD_APART: Readonly<Record<string, string>> = {
  'plugins/sql.ts: applyMigrations "_migrations"':
    "a plugin's own list of its migrations, in its schema",
};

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
 *
 * It says how the place is held, and nothing of who calls it: `link`, `keepSecret`, `note` and
 * `writeSignal` leave the asking, or a part of it, to whoever calls them in a transaction. A new
 * caller of one is found by no test here: it asks `stillIn` and `notErased` as those before it.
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
  "db/queries/agent-moves.ts: askMove agentMoves": { asked: "move asked" },
  "db/queries/agent-reports.ts: keepReport agentReports": { asked: "report" },
  "db/queries/agent-runners.ts: lockedRunner agentRunners": { asked: "message" },
  "db/queries/agent-runners.ts: writeSignal agentSignals": { asked: "message" },
  "db/queries/agent-secret-offers.ts: offerSecret agentSecretOffers": { asked: "secret offered" },
  "db/queries/agent-secrets.ts: keepSecret agentSecrets": { asked: "secret given" },
  "db/queries/agent-secrets.ts: note agentSecretAccesses": { asked: "secret given" },
  "db/queries/agent-settings.ts: beginSettings agentSettings": LET_IN,
  "db/queries/agent-settings.ts: locked agentSettings": { asked: "settings" },
  "db/queries/agent-wakes.ts: keepOwnWake agentWakes": { asked: "wake" },
  "db/queries/agents.ts: listAccount listings": LET_IN,
  "db/queries/agents.ts: recordAgentAccounts agentAccounts": { asked: "accounts elsewhere" },
  "db/queries/connect.ts: createConnectRequest connectRequests": {
    never: "a request nobody approved yet; whoever approves it is asked for as `approval`",
  },
  "db/queries/hosting.ts: beginHosted agentHosted": { asked: "hosted, begun" },
  "db/queries/hosting.ts: beginHosted sessions": { asked: "hosted, begun" },
  "db/queries/hosting.ts: sayHosted agentHosted": { asked: "hosted, said" },
  "db/queries/hosting.ts: takeRunnerLeft agentHosted": { asked: "hosted, left" },
  "db/queries/messenger-accounts.ts: putMessengerAccount messengerAccounts": {
    asked: "messenger account",
  },
  "db/queries/notifications.ts: makeNotification notifications": { asked: "notification" },
  "db/queries/notifications.ts: setFollow taskFollows": { asked: "follow" },
  "db/queries/own-notices.ts: closeOwnNotice pluginNotices": { asked: "own notice closed" },
  "db/queries/own-notices.ts: noteJoined pluginNotices": { asked: "joining noted" },
  "db/queries/own-notices.ts: tellOf pluginNotices": { asked: "own notice told" },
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
