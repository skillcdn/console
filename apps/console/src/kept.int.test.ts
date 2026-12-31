import { readdirSync, readFileSync } from "node:fs";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { ENGLISH, KEPT_FIGURES, KOREAN } from "@skillcdn/console";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { drizzleOf } from "./db/client.js";
import { controlDrizzleOf } from "./db/control/client.js";
import { CONSOLE_SCHEMAS } from "./plugins/sql.js";
import { boardOf } from "./testing/api.js";
import { modules } from "./testing/kept-writers.js";
import { deploymentOf } from "./testing/workspaces.js";

// The page of what the console keeps (ADR-0347) against the database it speaks of: every table
// of the console's schemas, read from the catalog, stands here with the rows of the page that
// say what it holds of a person, of an agent account or of someone outside who wrote to one, or
// with a word on why it holds nothing of anyone. Of every table that stands under more than what
// a member writes and what a plugin keeps, each column stands here too, under the row that says
// it. A table or such a column added later is in the catalog and not here, so the test fails
// until whoever adds it says which sentence covers it, or writes the sentence. The cookies the
// console leaves in a browser are read from its sources and held the same way.
//
// What it holds: that nothing of these is kept without having been placed by someone who read
// the page. What it does not hold, and stays for a reader: that the words of a row are true of
// what is placed under it, and the columns of the board's own tables, which are what a member
// wrote. The control database of a deployment with several workspaces is read beside a workspace's
// own: it holds which accounts are in which workspace, whom an invitation is for and who used it,
// and the operators themselves, who are members of nothing by it and to whom the page is not
// addressed: `deploy/README.md` says what is kept of them.

const h = boardOf(process.env.TEST_DATABASE_URL);
const deployment = deploymentOf(process.env.TEST_DATABASE_URL);

const kept = ENGLISH.messages.kept;

/** A row of the page by its group and its name, as the English pack has them. */
const row = (group: string, name: string) => `${group} / ${name}`;
const person = (name: string) => row(kept.person.title, name);
const agent = (name: string) => row(kept.agent.title, name);
const outside = (name: string) => row(kept.outside.title, name);
const operated = (name: string) => row(kept.operated.title, name);

const WHO = person("Name and account");
const HERE = person("What you are here");
const WRITES = person("What you write and do");
const SENDS = person("What you send an agent account");
const SETTINGS = person("Settings and notifications");
const SIGN_INS = person("Your sign-ins");
const COOKIE = person("Cookies");
const AGENTS = person("Your agents");
const CONNECTS = person("What you connect");
const ACCOUNT = agent("The account");
const MESSAGES = agent("Where it takes messages");
const SETUP = agent("How it is set up");
const MACHINE = agent("Its machine");
const ITS_SIGN_INS = agent("Its sign-ins");
const TRANSCRIPT = agent("Its transcript");
const SECRETS = agent("Its secrets");
/** Of someone outside who wrote to an agent account: their words, and their id beside a count or a setting. */
const OUTSIDE_WORDS = outside("What is kept");
const OUTSIDE_BESIDE = outside("What is kept with it");
const OUTSIDE_IDS = outside("For how long");
/** What a plugin keeps is said where the page says what a plugin reads. */
const PLUGINS = row(kept.readers.title, "Plugins");

/** Every row of the page a table may stand under: what is kept, and what a plugin keeps. */
const ROWS: readonly string[] = [
  ...kept.person.rows(KEPT_FIGURES).map((one) => person(one.name)),
  ...kept.agent.rows(KEPT_FIGURES).map((one) => agent(one.name)),
  ...kept.outside.rows(KEPT_FIGURES).map((one) => outside(one.name)),
  ...kept.readers.rows.map((one) => row(kept.readers.title, one.name)),
];

/** The rows that say whole what stands under them, whatever its columns are. */
const WHOLE: readonly string[] = [WRITES, PLUGINS];

/** The row that says how a member goes, which a column may stand under beside those. */
const ERASED = row(kept.removal.title, kept.removal.erased.name);

/**
 * What the page leaves to the specification of a removal, which is there to be read whole: a
 * column of the console's own work, or of what is on its way, with the words it is said in there.
 */
const IN_THE_SPECIFICATION: Readonly<Record<string, string>> = {
  // Who approved a request that waits, and for how long its token is to be good.
  "public.connect_requests.approved_by_id": "requests to connect",
  "public.connect_requests.token_days": "requests to connect",
  "public.agent_reports.text": "what its sessions reported of their turns",
  "public.agent_reports.sent_at": "what its sessions reported of their turns",
  "public.agent_hosted.state": "what the console's runner keeps for it",
  "public.agent_product_links.link": "a linking of one under way",
  "public.agent_product_links.code": "a linking of one under way",
  "public.agent_product_links.problem": "a linking of one under way",
  "public.agent_runners.outside_removed": "keeps a digest that stands for them for two days",
};
const SPECIFICATION = "docs/specs/rest/erasing-a-member.md";

type Placed = { readonly rows: readonly string[] } | { readonly none: string };

/**
 * Every table, with the rows that say what it holds of a member, or why it holds nothing of one.
 * Who did something, where a row names them, is the record of what they did (`WRITES`).
 */
const TABLES: Readonly<Record<string, Placed>> = {
  // Who is in, and what they are here.
  // The workspace's own settings, and of a member only who keeps its skills.
  "public.workspaces": { rows: [HERE, CONNECTS] },
  // With when one last signed in at all, which the row of sign-ins says.
  "public.people": { rows: [WHO, HERE, SETTINGS, SIGN_INS, ACCOUNT] },
  // A team is the workspace's, by whoever made it; who is in one is the row under it.
  "public.teams": { rows: [WRITES] },
  "public.team_members": { rows: [HERE, WRITES] },
  "public.listings": { rows: [WHO, HERE, WRITES] },
  "public.project_members": { rows: [HERE] },
  "public.member_directories": { rows: [CONNECTS] },
  // What a member who is being erased was called, until the console's own words are through.
  "public.erasures": { rows: [WHO, ACCOUNT] },
  // Where they are signed in, where they signed an agent account in, and the agents they connected.
  "public.sessions": { rows: [SIGN_INS, ITS_SIGN_INS, CONNECTS] },
  "public.tokens": { rows: [SIGN_INS, AGENTS] },
  "public.connect_requests": { rows: [AGENTS, ITS_SIGN_INS] },
  "public.sign_in_tickets": {
    none: "a digest of a sign-in ticket the front door issued and nobody read yet, and when it ends: nothing of who signs in, and the row goes at the reading or once its time is over",
  },
  "public.messenger_accounts": { rows: [CONNECTS] },
  // What they write, and the record of what they did.
  // With the token that reads a private pack of its skills.
  "public.projects": { rows: [WRITES, CONNECTS] },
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
  // While a pack is being connected, by whoever began it.
  "public.pack_connects": { rows: [CONNECTS] },
  "public.workspace_pack_connects": { rows: [CONNECTS] },
  // What they chose to be told of, and what they were told.
  "public.task_follows": { rows: [SETTINGS] },
  "public.notifications": { rows: [SETTINGS] },
  // An agent account: its runner and machine, what it was sent, what it holds.
  // With its heartbeat, a wake source's count of what came from outside the console in a day.
  "public.agent_runners": {
    rows: [ACCOUNT, SETUP, MACHINE, ITS_SIGN_INS, MESSAGES, OUTSIDE_IDS],
  },
  "public.agent_invitations": { rows: [ACCOUNT, WRITES] },
  // The wakes an account keeps for itself for later, in its own words: nothing a messenger brought.
  "public.agent_wakes": { rows: [TRANSCRIPT] },
  "public.agent_wake_cursors": {
    none: "how far the board's wake rules have read the feed, a number for the workspace",
  },
  // What the account was sent, a messenger's wake among it: that carries what someone wrote
  // there, an outsider too, with the id the messenger gives them.
  "public.agent_signals": { rows: [SENDS, TRANSCRIPT, OUTSIDE_WORDS, OUTSIDE_BESIDE] },
  "public.agent_signal_files": { rows: [SENDS, TRANSCRIPT] },
  // What a session where the product works reports of a turn, until the runner has it.
  "public.agent_reports": { rows: [SPECIFICATION] },
  "public.agent_accounts": { rows: [ACCOUNT, WRITES] },
  "public.agent_listens": { rows: [MESSAGES] },
  "public.agent_writers": { rows: [MESSAGES, OUTSIDE_IDS] },
  "public.agent_settings": { rows: [SETUP] },
  "public.agent_moves": { rows: [SETUP] },
  // Of one that runs at the console: what its runner keeps between two runs, a messenger's ids
  // among it, and the machine it ran on before.
  "public.agent_hosted": { rows: [ACCOUNT, MACHINE, OUTSIDE_IDS] },
  // The sign-in of its product it works with there, and one a person is linking: theirs, and the account's to use.
  "public.agent_product_sign_ins": { rows: [ITS_SIGN_INS, CONNECTS] },
  "public.agent_product_links": { rows: [CONNECTS] },
  "public.runner_role": {
    none: "whether the role that runs accounts at the console is there, for the workspace: nothing of a member",
  },
  "public.agent_secrets": { rows: [SECRETS, WRITES] },
  "public.agent_secret_accesses": { rows: [SECRETS, WRITES] },
  "public.agent_secret_approvals": { rows: [SECRETS, WRITES] },
  "public.agent_secret_offers": { rows: [SECRETS, SENDS, WRITES] },
  "transcript.sessions": { rows: [TRANSCRIPT] },
  "transcript.events": { rows: [TRANSCRIPT, OUTSIDE_WORDS, OUTSIDE_BESIDE] },
  "transcript.files": { rows: [TRANSCRIPT] },
  "transcript.blobs": { rows: [TRANSCRIPT, OUTSIDE_WORDS, OUTSIDE_BESIDE] },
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
  "public.plugin_cursors": {
    none: "how far a plugin has read the feed, a number, and which of its bounds it met there",
  },
  "public.plugin_jobs": { rows: [PLUGINS] },
  "public.own_notices": {
    none: "since when a thing the console tells of is broken, by the thing's own id: an account's rows go once it is well or let go",
  },
  // The console's own bookkeeping.
  "drizzle.__drizzle_migrations": { none: "the record of the migrations that ran" },
  "feed_order.events": { none: "holds no row: the lock a feed's writers take" },
  "feed_order.plugin_events": { none: "holds no row: the lock a feed's writers take" },
};

/** A row's own keys, counters and moments: they say no more of a member than the columns beside them. */
const BARE = "the row's own keys, counters and moments";
/** A fact of the workspace, or of how the row's own work stands: none of a member. */
const WORKSPACE = "of the workspace, and of no member";

/**
 * The tables that keep facts of a member, a row a member or a row a thing of theirs, with every
 * column under the row of the page that says it. A sign-in, a token and a request are kept as
 * hashes and codes, which are the row's own. The board's tables and a plugin's are not here:
 * their columns are what a member wrote and what a plugin keeps, which one row each says whole.
 */
const COLUMNS: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "public.people": {
    [WHO]: ["host", "host_account_id", "login", "name", "avatar_url", "email"],
    [HERE]: [
      "role",
      "title",
      "manager_id",
      "status",
      "source",
      "deactivated_at",
      "out_of_directory_at",
    ],
    [ERASED]: [
      "erase_at",
      "erase_by_id",
      "erase_agent",
      "erase_put_off",
      "erased_at",
      "erased_handle",
      "erased_months_away",
      "erased_feed_left",
      "erased_lines_left",
    ],
    [SETTINGS]: ["language", "home", "agent_line_closed", "notifications"],
    [SIGN_INS]: ["last_login_at"],
    [ACCOUNT]: ["kind", "handle", "avatar_seed", "avatar_parts", "came_at"],
    [BARE]: ["id", "workspace_id", "created_at", "updated_at"],
  },
  // What a member who is being erased was called, by which the console's own words are found.
  "public.erasures": {
    [ERASED]: ["login", "handle", "login_shared", "handle_shared", "called", "files", "left_at"],
    [BARE]: [
      "person_id",
      "workspace_id",
      "line",
      "step",
      "feed_at",
      "reached",
      "settles_at",
      "tried_at",
    ],
  },
  "public.team_members": {
    [HERE]: ["team_id"],
    [WRITES]: ["added_by"],
    [BARE]: ["person_id", "added_at"],
  },
  "public.project_members": {
    [HERE]: ["project_id", "role"],
    [BARE]: ["person_id", "created_at"],
  },
  "public.workspaces": {
    [HERE]: ["pack_keeper_id"],
    [CONNECTS]: ["pack_token", "pack_token_set_at"],
    [WORKSPACE]: [
      "id",
      "key",
      "name",
      "configured_name",
      "next_task_number",
      "members_synced_at",
      "people_visibility",
      "week_start",
      "time_zone",
      "language",
      "handle",
      "domain",
      "services",
      "pack_round_at",
      "pack_rounded_at",
      "admins_listed_at",
      // What an administrator writes for whoever is not in, and whom to ask, as the page shows it.
      "sign_in_note",
      "sign_in_link",
      "contact",
      "policy_link",
      "bounds_near",
      "still_until",
      "created_at",
      "updated_at",
    ],
  },
  "public.projects": {
    [CONNECTS]: ["pack_token", "pack_token_set_at"],
    [WRITES]: [
      "key",
      "name",
      "description",
      "visibility",
      "skills_address",
      "color",
      "symbol",
      "glyph",
      "icon_sha256",
      "icon_content_type",
    ],
    [BARE]: ["id", "workspace_id", "next_task_number", "archived_at", "created_at", "updated_at"],
  },
  "public.pack_connects": {
    [CONNECTS]: ["address", "code", "url", "secret", "started_by_id"],
    [BARE]: ["project_id", "interval_seconds", "expires_at", "created_at"],
  },
  "public.workspace_pack_connects": {
    [CONNECTS]: ["address", "code", "url", "secret", "started_by_id"],
    [BARE]: ["workspace_id", "interval_seconds", "expires_at", "created_at"],
  },
  "public.task_follows": {
    [SETTINGS]: ["task_id", "state"],
    [BARE]: ["person_id", "updated_at"],
  },
  "public.notifications": {
    [SETTINGS]: [
      "event_id",
      "kind",
      "followed",
      "woken",
      "project_id",
      "task_id",
      "decision_id",
      "about_id",
      "created_at",
      "read_at",
    ],
    [BARE]: ["id", "workspace_id", "person_id"],
  },
  // Whether a member was shown a plugin's notice, closed it, and was told of it.
  "public.plugin_notices": {
    [SETTINGS]: [
      "notice",
      "item",
      "occasion",
      "shown_at",
      "said",
      "cleared_at",
      "closed_at",
      "told_event_id",
      "told_at",
    ],
    [BARE]: ["workspace_id", "plugin_key", "person_id"],
  },
  "public.listings": {
    [WHO]: ["host", "login"],
    [HERE]: ["role"],
    [WRITES]: ["listed_by_id"],
    [BARE]: ["id", "workspace_id", "person_id", "created_at"],
  },
  "public.sessions": {
    [SIGN_INS]: [
      "user_agent",
      "hint_brands",
      "hint_mobile",
      "hint_platform",
      "address",
      "country",
      "region",
      "city",
      "signed_in_address",
      "signed_in_country",
      "signed_in_region",
      "signed_in_city",
      "signed_in_with",
      "last_seen_at",
      "ended_at",
      "ended_by",
      "expires_at",
      "token_hash",
    ],
    // A command's, which signs in an agent account alone, what it calls itself and where it runs;
    // and one made for an environment, by whom and what they called it.
    [ITS_SIGN_INS]: ["kind", "name", "made_for"],
    [CONNECTS]: ["made_by_id"],
    [BARE]: ["id", "person_id", "created_at"],
  },
  "public.tokens": {
    // How long one is kept once it is over stands beside its row.
    [AGENTS]: ["name", "last_used_at", "client", "expires_at"],
    [SIGN_INS]: ["token_hash"],
    [BARE]: ["id", "person_id", "created_at", "replaced_at"],
  },
  "public.connect_requests": {
    // What an agent account's own command asks is to be signed in as the account.
    [ITS_SIGN_INS]: ["as"],
    [AGENTS]: [
      "agent",
      "user_agent",
      "client_address",
      "client_country",
      "client_region",
      "client_city",
      "approved_at",
      "name",
      "expires_at",
    ],
    [SPECIFICATION]: ["approved_by_id", "token_days"],
    [BARE]: ["id", "workspace_id", "code", "secret_hash", "created_at"],
  },
  "public.messenger_accounts": {
    [CONNECTS]: ["messenger", "team", "account", "plugin"],
    [BARE]: ["id", "workspace_id", "person_id", "created_at"],
  },
  "public.member_directories": {
    [CONNECTS]: ["host", "token", "account", "connected_by_id", "connected_at"],
    [WORKSPACE]: [
      "workspace_id",
      "domain",
      "read_at",
      "members",
      "failing_since",
      "failure",
      "told_at",
      "updated_at",
    ],
  },
  "public.agent_runners": {
    [ACCOUNT]: [
      "state",
      "reason",
      "state_at",
      "reason_at",
      "state_until",
      "heard_at",
      "stop_signal",
      "usage",
    ],
    [SETUP]: [
      "runner",
      "product",
      "offers",
      "running",
      "model",
      "effort",
      "day_start",
      "day_end",
      "jobs",
    ],
    // With the programs that keep running, by name.
    [MACHINE]: ["machine", "load"],
    [ITS_SIGN_INS]: ["sign_in"],
    // Each wake source as it stands, the other consoles the account is signed in at among them.
    [MESSAGES]: ["sources"],
    [SPECIFICATION]: ["outside_removed"],
    [BARE]: [
      "person_id",
      "session_id",
      "delivered",
      "next_signal",
      "listens",
      "briefed_on",
      "wrapped_on",
      // Written by releases before 0.9 alone (ADR-0404): no route answers it.
      "sign_in_told",
      "updated_at",
    ],
  },
  "public.agent_accounts": {
    [ACCOUNT]: ["service", "name"],
    [WRITES]: ["set_by_id", "agent", "set_at"],
    [BARE]: ["person_id"],
  },
  "public.agent_listens": {
    [MESSAGES]: ["source", "place", "off", "agent", "set_at"],
    [BARE]: ["person_id"],
  },
  "public.agent_writers": {
    [MESSAGES]: ["source", "writer", "how", "agent", "set_at"],
    [BARE]: ["person_id"],
  },
  "public.agent_secret_offers": {
    [SENDS]: [
      "name",
      "note",
      "sealed",
      "expires_on",
      "offered_by_id",
      "agent",
      "state",
      "taken_as",
      "ends_at",
      "decided_at",
    ],
    [BARE]: ["id", "person_id", "created_at"],
  },
  "public.agent_secrets": {
    // Its values are sealed; the day one ends is told to the account ahead (`warned_on`).
    [SECRETS]: ["name", "sealed", "expires_on", "seeded", "set_by_id", "set_at", "host"],
    [BARE]: ["person_id", "warned_on", "created_at"],
  },
  "public.agent_secret_accesses": {
    // The record of the store, a line for each thing done, with when (`created_at`).
    [SECRETS]: [
      "name",
      "action",
      "actor_id",
      "agent",
      "seeded",
      "host",
      "within",
      "place",
      "to_id",
      "created_at",
    ],
    [BARE]: ["id", "person_id"],
  },
  "public.agent_secret_approvals": {
    [SECRETS]: ["name", "host", "within", "approved_by_id", "agent", "created_at"],
    [BARE]: ["id", "person_id"],
  },
  "public.agent_settings": {
    [SETUP]: ["settings"],
    [BARE]: ["person_id", "revision", "moved_at", "updated_at"],
  },
  "public.agent_moves": {
    [SETUP]: [
      "to",
      "driver",
      "asked_by_id",
      "asked_at",
      "brought",
      "stays",
      "needs",
      "said_at",
      "again_at",
      "moved_at",
      "owes",
    ],
    [BARE]: ["person_id", "told"],
  },
  "public.agent_hosted": {
    [ACCOUNT]: ["waits"],
    [SPECIFICATION]: ["state"],
    // By the messenger's id, who wrote lately and how much, among what a wake source keeps.
    [OUTSIDE_IDS]: ["kept"],
    // The machine it ran on, with what its runner there had kept until this console took it.
    [MACHINE]: ["behind"],
    [BARE]: ["person_id", "held_by", "resting_at", "queued_at", "left_at", "updated_at"],
  },
  "public.agent_product_sign_ins": {
    [ITS_SIGN_INS]: ["driver", "sealed", "form", "linked_by_id", "linked_at", "ends_at", "out_at"],
    [BARE]: ["person_id", "version", "told_days"],
  },
  "public.agent_product_links": {
    [CONNECTS]: ["driver", "state", "started_by_id", "started_at", "takes_code", "answer"],
    [SPECIFICATION]: ["link", "code", "problem"],
    [BARE]: ["person_id", "id", "ends_at", "held_by"],
  },
  "public.agent_invitations": {
    [WRITES]: ["created_by_id", "agent", "created_at"],
    [BARE]: ["person_id", "code_hash", "expires_at"],
  },
  "public.agent_signal_files": {
    [SENDS]: ["name", "size", "content_type", "sha256", "created_at"],
    [BARE]: ["id", "person_id", "number"],
  },
  "public.agent_reports": {
    [SPECIFICATION]: ["text", "sent_at"],
    [BARE]: ["person_id", "key", "created_at"],
  },
  "public.agent_signals": {
    // What a member sent, and what a wake source, the board or the account's own word raised.
    [SENDS]: ["kind", "by_id", "agent", "text", "set", "waits", "created_at"],
    // And whom the console's own words in it name, which an erasure takes them out by.
    [TRANSCRIPT]: ["plugin", "source", "key", "names"],
    [BARE]: ["person_id", "number"],
  },
  "transcript.sessions": {
    [TRANSCRIPT]: [
      "started_at",
      "ended_at",
      "ended",
      "product",
      "model",
      "effort",
      "resumed",
      "machine",
      "work",
      "last_event_at",
    ],
    [BARE]: ["id", "workspace_id", "person_id", "month", "events", "chain", "sealed"],
  },
  "transcript.files": {
    [TRANSCRIPT]: ["name", "size", "content_type", "sha256", "created_at"],
    [BARE]: ["month", "id", "session_id", "person_id"],
  },
  "transcript.blobs": {
    [TRANSCRIPT]: ["bytes"],
    [BARE]: ["month", "sha256", "size", "created_at"],
  },
  "transcript.events": {
    // A sealed one says who sealed it, when and why, in place of what it held.
    [TRANSCRIPT]: [
      "kind",
      "at",
      "text",
      "data",
      "files",
      "sealed_at",
      "sealed_by_id",
      "sealed_reason",
    ],
    [BARE]: [
      "month",
      "session_id",
      "n",
      "person_id",
      "received_at",
      "text_sha256",
      "text_size",
      "digest",
    ],
  },
  "public.agent_wakes": {
    [TRANSCRIPT]: ["key", "at", "text", "agent", "every"],
    // With how the last raising of one that comes again went, told by its signal and its events.
    [BARE]: [
      "person_id",
      "created_at",
      "raised",
      "raised_at",
      "passed",
      "passed_since",
      "taken_session",
      "taken_n",
    ],
    [WORKSPACE]: ["zone"],
  },
};

const MINE = operated("Which workspaces are yours");
const INVITED = operated("An invitation to make a workspace");
/** Of whoever operates the deployment, and of no member: the page is a workspace's. */
const OPERATORS = "of whoever operates the deployment, which deploy/README.md says";

/** Every table of the control database, with every column of those that keep something of anybody, under the row of the page that says it. */
const CONTROL: Readonly<Record<string, Placed | Readonly<Record<string, readonly string[]>>>> = {
  "public.workspaces": {
    none: "the workspace: its name, its address, where its database is and what opens it",
  },
  "public.workspace_identities": {
    [MINE]: ["provider", "account_id"],
    [WORKSPACE]: ["workspace_id"],
  },
  "public.workspace_invitations": {
    [INVITED]: ["for_provider", "for_login", "note", "used_by_provider", "used_by_account_id"],
    [WORKSPACE]: ["limit_set", "workspace_id"],
    [BARE]: [
      "id",
      "code_hash",
      "created_at",
      "expires_at",
      "revoked_at",
      "last_refused_at",
      "last_refused_why",
    ],
  },
  "public.operators": { none: OPERATORS },
  "public.operator_sessions": { none: OPERATORS },
  "public.operator_audit": {
    none: "what an operator did to a workspace, with names and counts of it, and no login of a member",
  },
  "public.meta": { none: "facts of the deployment by their keys: which schema a rollout is at" },
  "drizzle.__drizzle_control_migrations": { none: "the record of the migrations that ran" },
};

/**
 * Every cookie the console leaves in a browser, by the name its source gives it, under the row of
 * the page that says it; the console keeps nothing else there.
 */
const COOKIES: Readonly<Record<string, string>> = {
  console_session: COOKIE,
  // For the minutes of a sign-in, at a workspace and at the address in front of several, and of
  // connecting the workspace's directory.
  console_login: COOKIE,
  console_sign_in_: COOKIE,
  console_directory: COOKIE,
  // Who somebody signed in as at the address in front of several workspaces.
  console_visitor: MINE,
  "__Host-console_visitor": MINE,
  console_operator: OPERATORS,
};

/** The sources of what runs in a browser, the console's pages and the package they are made of, each by its path. */
function pagesOfTheConsole(): readonly (readonly [string, string])[] {
  return ["../web/src/", "../../../packages/console/src/"].flatMap((folder) => {
    const root = fileURLToPath(new URL(folder, import.meta.url));
    return readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !file.includes(".test."))
      .map((file) => [file, readFileSync(`${root}${file}`, "utf8")] as const);
  });
}

/** The columns of a table, as the catalog has them. */
async function columnsOf(
  table: string,
  database: Pick<ReturnType<typeof drizzleOf>, "execute"> = drizzleOf(h.database),
): Promise<string[]> {
  const found = await database.execute<{ name: string }>(sql`
    select a.attname as name
    from pg_attribute a
    where a.attrelid = ${table}::regclass and a.attnum > 0 and not a.attisdropped`);
  return found.rows.map((one) => one.name).sort();
}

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
      expect([...ROWS, SPECIFICATION], one).toContain(one);
    }
    // The log is a file of the deployment's and a cookie a browser's, no table of either: their
    // rows stand alone, and so does who reads what someone outside wrote, which is of the rows
    // beside it.
    const unplaced = ROWS.filter(
      (one) => !named.has(one) && !one.startsWith(`${kept.readers.title} / `),
    );
    expect(unplaced).toEqual([COOKIE, person("The log"), outside("Who reads it")]);
    // What is said in English is said in Korean, row for row.
    const korean = KOREAN.messages.kept;
    for (const group of ["person", "agent", "outside"] as const) {
      expect(korean[group].rows(KEPT_FIGURES), group).toHaveLength(
        kept[group].rows(KEPT_FIGURES).length,
      );
    }
  });

  it("places every column of the tables that keep facts of a member under the row that says it", async () => {
    // Every table but those one row says whole: what a member writes, and what a plugin keeps.
    expect(Object.keys(COLUMNS).sort()).toEqual(
      Object.entries(TABLES)
        .filter(([, at]) => "rows" in at && at.rows.some((one) => !WHOLE.includes(one)))
        .map(([table]) => table)
        .sort(),
    );
    for (const [table, placed] of Object.entries(COLUMNS)) {
      const listed = Object.values(placed).flat();
      // Each column once, and all of them: one added later is in the catalog and not here.
      expect(new Set(listed).size, table).toBe(listed.length);
      expect(await columnsOf(table), table).toEqual([...listed].sort());
      const at = TABLES[table];
      const rows = at !== undefined && "rows" in at ? at.rows : [];
      for (const label of Object.keys(placed)) {
        if (label === BARE || label === WORKSPACE) {
          continue;
        }
        if (label === SPECIFICATION) {
          for (const column of placed[label] ?? []) {
            expect(IN_THE_SPECIFICATION, column).toHaveProperty([`${table}.${column}`]);
          }
          continue;
        }
        // A row the page has: one of what is kept, which the table stands under too, or the one
        // that says how a member goes.
        expect([...rows, ERASED], `${table}: ${label}`).toContain(label);
      }
    }
  });

  it("leaves a column to the specification only where that says it", () => {
    const said = readFileSync(
      fileURLToPath(new URL(`../../../${SPECIFICATION}`, import.meta.url)),
      "utf8",
    );
    const left = Object.entries(COLUMNS).flatMap(([table, placed]) =>
      (placed[SPECIFICATION] ?? []).map((column) => `${table}.${column}`),
    );
    expect(Object.keys(IN_THE_SPECIFICATION).sort()).toEqual(left.sort());
    for (const [column, words] of Object.entries(IN_THE_SPECIFICATION)) {
      expect(said, column).toContain(words);
    }
  });

  it("places every table of the control database too, and every column that keeps something of anybody", async () => {
    const control = controlDrizzleOf(deployment.control);
    const found = await control.execute<{ key: string }>(sql`
      select n.nspname || '.' || c.relname as key
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast')`);
    expect(found.rows.map((one) => one.key).sort()).toEqual(Object.keys(CONTROL).sort());
    const rows = kept.operated.rows(KEPT_FIGURES);
    const said = rows.map((one) => operated(one.name));
    expect(KOREAN.messages.kept.operated.rows(KEPT_FIGURES)).toHaveLength(rows.length);
    for (const [table, placed] of Object.entries(CONTROL)) {
      if ("none" in placed) {
        continue;
      }
      const listed = Object.values(placed).flat();
      expect(await columnsOf(table, control), table).toEqual([...listed].sort());
      for (const label of Object.keys(placed)) {
        if (label !== BARE && label !== WORKSPACE) {
          expect(said, `${table}: ${label}`).toContain(label);
        }
      }
    }
  });

  it("places every cookie it leaves in a browser, and keeps nothing else there", () => {
    const sources = Object.entries(modules());
    // Whatever writes a cookie names it in a constant of its own, or beside it.
    const writes = sources.filter(
      ([file, text]) => file !== "auth/cookies.ts" && text.includes("writeCookie("),
    );
    const named = writes.flatMap(([file, text]) => {
      const names = [...text.matchAll(/"((?:__Host-)?console_[a-z_]+)"/g)].map((one) => one[1]);
      expect(names, `${file} writes a cookie and names none`).not.toEqual([]);
      return names;
    });
    expect([...new Set(named)].sort()).toEqual(Object.keys(COOKIES).sort());
    const said = [
      ...ROWS,
      ...kept.operated.rows(KEPT_FIGURES).map((one) => operated(one.name)),
      OPERATORS,
    ];
    for (const [name, at] of Object.entries(COOKIES)) {
      expect(said, name).toContain(at);
    }
    // And its pages write nothing of their own there.
    const pages = pagesOfTheConsole();
    expect(pages.map(([file]) => file)).toEqual(expect.arrayContaining(["main.tsx"]));
    expect(
      pages.filter(([, text]) =>
        /\b(?:localStorage|sessionStorage|indexedDB)\b|document\.cookie\s*=/.test(text),
      ),
    ).toEqual([]);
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
