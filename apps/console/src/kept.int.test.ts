import process from "node:process";
import { ENGLISH, KOREAN } from "@skillcdn/console";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { CONSOLE_SCHEMAS } from "./plugins/sql.js";
import { boardOf } from "./testing/api.js";

// The page of what the console keeps (ADR-0347) against the database it speaks of: every table
// of the console's schemas, read from the catalog, stands here with the rows of the page that
// say what it holds of a person or an agent account, or with a word on why it holds nothing of
// one. A table added later is in the catalog and not here, so the test fails until whoever adds
// it says which sentence covers it, or writes the sentence. It reads a workspace's own database:
// the control database of a deployment with several workspaces holds what its operator did to a
// workspace, and no member.

const h = boardOf(process.env.TEST_DATABASE_URL);

const kept = ENGLISH.messages.kept;

/** A row of the page by its group and its name, as the English pack has them. */
const row = (group: string, name: string) => `${group} / ${name}`;
const person = (name: string) => row(kept.person.title, name);
const agent = (name: string) => row(kept.agent.title, name);

const WHO = person("Who you are");
const HERE = person("What you are here");
const WRITES = person("What you write");
const SENDS = person("What you send to an agent account");
const SETTINGS = person("Your settings");
const SIGN_INS = person("Your sign-ins");
const AGENTS = person("Your agents");
const MESSENGER = person("At a messenger");
const CONNECTS = person("What you connect");
const ACCOUNT = agent("The account");
const MACHINE = agent("Its machine");
const ELSEWHERE = agent("Its accounts elsewhere");
const TRANSCRIPT = agent("Its transcript");
const SECRETS = agent("Its secrets");
/** What a plugin keeps is said where the page says what a plugin reads. */
const PLUGINS = row(kept.readers.title, "Plugins");

/** Every row of the page a table may stand under: what is kept, and what a plugin keeps. */
const ROWS: readonly string[] = [
  ...kept.person.rows.map((one) => person(one.name)),
  ...[
    kept.agent.account,
    kept.agent.machine,
    kept.agent.elsewhere,
    kept.agent.transcript,
    kept.agent.secrets,
  ].map((one) => agent(one.name)),
  ...kept.readers.rows.map((one) => row(kept.readers.title, one.name)),
];

type Placed = { readonly rows: readonly string[] } | { readonly none: string };

/**
 * Every table, with the rows that say what it holds of a member, or why it holds nothing of one.
 * Who did something, where a row names them, is the record of what they did (`WRITES`).
 */
const TABLES: Readonly<Record<string, Placed>> = {
  // Who is in, and what they are here.
  // The workspace's own settings, and of a member only who keeps its skills.
  "public.workspaces": { rows: [HERE] },
  "public.people": { rows: [WHO, HERE, SETTINGS, ACCOUNT] },
  "public.teams": { rows: [HERE, WRITES] },
  "public.team_members": { rows: [HERE, WRITES] },
  "public.listings": { rows: [WHO, WRITES] },
  "public.project_members": { rows: [HERE] },
  "public.member_directories": { rows: [CONNECTS] },
  // Where they are signed in, and the agents they connected.
  "public.sessions": { rows: [SIGN_INS, MACHINE] },
  "public.tokens": { rows: [SIGN_INS, AGENTS] },
  "public.connect_requests": { rows: [AGENTS] },
  "public.sign_in_tickets": {
    none: "the id of a ticket a sign-in was proved with, and when it ends: nothing of who signed in",
  },
  "public.messenger_accounts": { rows: [MESSENGER] },
  // What they write, and the record of what they did.
  "public.projects": { rows: [WRITES] },
  "public.categories": { rows: [WRITES] },
  "public.goals": { rows: [WRITES] },
  "public.tasks": { rows: [WRITES] },
  "public.task_workers": { rows: [WRITES] },
  "public.runs": { rows: [WRITES] },
  "public.reports": { rows: [WRITES] },
  "public.artifacts": { rows: [WRITES] },
  "public.comments": { rows: [WRITES] },
  "public.comment_files": { rows: [WRITES] },
  "public.blobs": { rows: [WRITES] },
  "public.decisions": { rows: [WRITES] },
  "public.decision_files": { rows: [WRITES] },
  "public.documents": { rows: [WRITES] },
  "public.document_versions": { rows: [WRITES] },
  "public.document_links": { rows: [WRITES] },
  "public.document_files": { rows: [WRITES] },
  "public.pack_notes": { rows: [WRITES] },
  "public.events": { rows: [WRITES] },
  "public.pack_connects": { rows: [WRITES] },
  "public.workspace_pack_connects": { rows: [WRITES] },
  // What they chose to be told of, and what they were told.
  "public.task_follows": { rows: [SETTINGS] },
  "public.notifications": { rows: [SETTINGS] },
  // An agent account: its runner and machine, what it was sent, what it holds.
  // With its heartbeat, a wake source's count of what came from outside the console in a day.
  "public.agent_runners": { rows: [MACHINE, ELSEWHERE] },
  "public.agent_invitations": { rows: [ACCOUNT, WRITES] },
  "public.agent_wakes": { rows: [TRANSCRIPT] },
  "public.agent_wake_cursors": {
    none: "how far the board's wake rules have read the feed, a number for the workspace",
  },
  "public.agent_signals": { rows: [SENDS, TRANSCRIPT] },
  "public.agent_signal_files": { rows: [SENDS, TRANSCRIPT] },
  // What a session where the product works reports of a turn, until the runner has it.
  "public.agent_reports": { rows: [TRANSCRIPT] },
  "public.agent_accounts": { rows: [ELSEWHERE, WRITES] },
  "public.agent_listens": { rows: [ELSEWHERE] },
  "public.agent_writers": { rows: [ELSEWHERE] },
  "public.agent_secrets": { rows: [SECRETS, WRITES] },
  "public.agent_secret_accesses": { rows: [SECRETS, WRITES] },
  "public.agent_secret_approvals": { rows: [SECRETS, WRITES] },
  "public.agent_secret_offers": { rows: [SECRETS, WRITES] },
  "transcript.sessions": { rows: [TRANSCRIPT] },
  "transcript.events": { rows: [TRANSCRIPT] },
  "transcript.files": { rows: [TRANSCRIPT] },
  "transcript.blobs": { rows: [TRANSCRIPT] },
  // What a plugin keeps, and what the console keeps of a plugin for a member.
  "public.plugin_installs": { rows: [PLUGINS, WRITES] },
  "public.plugin_grants": { rows: [PLUGINS, WRITES] },
  "public.plugin_notices": { rows: [PLUGINS, SETTINGS] },
  "public.plugin_secrets": { rows: [PLUGINS] },
  "public.plugin_keyed_secrets": { rows: [PLUGINS] },
  "public.plugin_records": { rows: [PLUGINS] },
  "public.plugin_record_versions": { rows: [PLUGINS] },
  "public.plugin_record_files": { rows: [PLUGINS] },
  "public.plugin_uploads": { rows: [PLUGINS] },
  "public.plugin_links": { rows: [PLUGINS] },
  "public.plugin_events": { rows: [PLUGINS] },
  "public.plugin_cursors": { none: "how far a plugin has read the feed, a number" },
  "public.plugin_jobs": { rows: [PLUGINS] },
  // The console's own bookkeeping.
  "drizzle.__drizzle_migrations": { none: "the record of the migrations that ran" },
  "feed_order.events": { none: "holds no row: the lock a feed's writers take" },
  "feed_order.plugin_events": { none: "holds no row: the lock a feed's writers take" },
};

/**
 * The tables of the console's schemas as the catalog has them. A month of the transcript is a
 * partition of the table it is listed under, and is read as that table.
 */
async function tablesOfTheConsole(): Promise<string[]> {
  const found = await drizzleOf(h.database).execute<{ key: string }>(sql`
    select n.nspname || '.' || c.relname as key
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind in ('r', 'p') and not c.relispartition
      and n.nspname in (${sql.join(
        CONSOLE_SCHEMAS.map((schema) => sql`${schema}`),
        sql`, `,
      )})`);
  return found.rows.map((one) => one.key).sort();
}

/** The tables with a column that refers to a member, as the erasure's catalogue reads them. */
async function tablesThatNameAMember(): Promise<string[]> {
  const found = await drizzleOf(h.database).execute<{ key: string }>(sql`
    select distinct n.nspname || '.' || c.relname as key
    from pg_constraint k
    join pg_class c on c.oid = k.conrelid
    join pg_namespace n on n.oid = c.relnamespace
    where k.contype = 'f' and k.confrelid = 'public.people'::regclass`);
  return found.rows.map((one) => one.key).sort();
}

describe("what the console keeps, table by table (ADR-0347)", () => {
  it("places every table of the console under a row of the page, or says why it holds nothing of a member", async () => {
    expect(await tablesOfTheConsole()).toEqual(Object.keys(TABLES).sort());
  });

  it("names only rows the page has, in both languages, and leaves no row of what is kept without a table but the log's", () => {
    const named = new Set(
      Object.values(TABLES).flatMap((placed) => ("rows" in placed ? placed.rows : [])),
    );
    for (const one of named) {
      expect(ROWS, one).toContain(one);
    }
    // The log is a file of the deployment's, no table: its row stands alone.
    const unplaced = ROWS.filter(
      (one) => !named.has(one) && !one.startsWith(`${kept.readers.title} / `),
    );
    expect(unplaced).toEqual([person("The log")]);
    // What is said in English is said in Korean, row for row.
    const korean = KOREAN.messages.kept;
    expect(korean.person.rows).toHaveLength(kept.person.rows.length);
    for (const key of ["account", "machine", "elsewhere", "transcript", "secrets"] as const) {
      expect(korean.agent[key].name).not.toBe("");
    }
  });

  it("puts every table that names a member under a row: no reason stands in for a sentence there", async () => {
    const named = await tablesThatNameAMember();
    // The catalogue is read: the tables every part of the board refers to a member from.
    expect(named).toEqual(expect.arrayContaining(["public.sessions", "public.tasks"]));
    for (const table of named) {
      expect(TABLES[table], table).toHaveProperty("rows");
    }
  });
});
