import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import { describe, expect, it } from "vitest";
import * as schema from "../schema.js";
import { FILES_NAMED } from "./kept-files.js";

// The list of every place that names bytes in the blob store is whole (ADR-0370): a place it
// leaves out is a file nobody looks for as a console is taken in. What a new column or a new way
// in has to answer is asked here, of the schema and of the sources as they are.

/** A column as the database has it: the schema's own spelling is the source's. */
const asStored = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `_${letter.toLowerCase()}`);

/** Every column that could name bytes: what is called a hash of any kind, and every document. */
const suspects = Object.values<unknown>(schema)
  .filter((value): value is PgTable => is(value, PgTable))
  .flatMap((table) => {
    const { schema: within = "public", name, columns } = getTableConfig(table);
    return columns
      .filter(
        (column) =>
          /sha\d|hash|digest|checksum|blob/i.test(column.name) || /json/.test(column.getSQLType()),
      )
      .map((column) => ({ column, name: `${within}.${name}.${asStored(column.name)}` }));
  });

/** What could name bytes and names none beside the list, with why. A new line here is a decision. */
const NAMES_NONE: Readonly<Record<string, string>> = {
  "public.blobs.sha256": "the store itself, where the database keeps the bytes",
  "transcript.blobs.sha256": "the store itself, a month of it",
  "transcript.events.files": "each a row of transcript.files too, which is on the list",
  "transcript.events.digest": "a link of the session's chain",
  "public.sessions.token_hash": "opens a session",
  "public.tokens.token_hash": "opens a console",
  "public.agent_invitations.code_hash": "opens an invitation",
  "public.connect_requests.secret_hash": "opens an asking to connect",
};

/** Documents of the console's own making, none of which holds a hash of bytes. */
const DOCUMENTS = new Set<string>([
  "public.workspaces.services",
  "public.workspaces.bounds_near",
  "public.erasures.called",
  "public.people.avatar_parts",
  "public.people.home",
  "public.people.notifications",
  "public.agent_runners.machine",
  "public.agent_runners.product",
  "public.agent_runners.offers",
  "public.agent_runners.running",
  "public.agent_runners.sources",
  "public.agent_runners.usage",
  "public.agent_runners.jobs",
  "public.agent_runners.sign_in",
  "public.agent_runners.sign_in_told",
  "public.agent_runners.load",
  "public.agent_runners.outside_removed",
  "public.agent_hosted.state",
  "public.agent_hosted.kept",
  "public.agent_hosted.behind",
  "public.agent_moves.brought",
  "public.agent_moves.stays",
  "public.agent_moves.needs",
  "public.agent_moves.owes",
  "public.agent_signals.set",
  "public.agent_signals.names",
  "public.agent_wakes.every",
  "public.agent_settings.settings",
  "transcript.sessions.product",
  "transcript.sessions.machine",
  "transcript.sessions.work",
  "transcript.events.data",
  "public.tasks.links",
  "public.comments.mentions",
  "public.decisions.options",
  "public.events.data",
  "public.plugin_installs.consent",
  "public.plugin_installs.projects",
  "public.plugin_installs.settings",
  "public.plugin_installs.notices",
  "public.plugin_notices.said",
  "public.plugin_records.data",
  "public.plugin_record_versions.data",
  "public.plugin_events.data",
  "public.plugin_cursors.ends",
]);

describe("the list of the places that name bytes", () => {
  it("holds every column that could, or says why one names none", () => {
    const listed = new Set<unknown>(FILES_NAMED.map((one) => one.sha256));
    expect(suspects.length).toBeGreaterThan(listed.size);
    expect(
      suspects
        .filter(
          ({ column, name }) =>
            !listed.has(column) && !(name in NAMES_NONE) && !DOCUMENTS.has(name),
        )
        .map(({ name }) => name),
      "name it in FILES_NAMED, so that a console that is taken in is asked for its files; or here, with why it names no bytes",
    ).toEqual([]);
    const names = new Set(suspects.map(({ name }) => name));
    expect(
      [...Object.keys(NAMES_NONE), ...DOCUMENTS].filter((name) => !names.has(name)),
      "there no longer: take the line out",
    ).toEqual([]);
  });

  it("holds what every way in keeps", () => {
    // Where bytes are handed to a store, by source, and what the rows written with them are on
    // the list as. The board's files go through `keepHandedIn` alone (`picture-bytes.test.ts`).
    const WAYS_IN: Readonly<
      Record<string, readonly (readonly (typeof FILES_NAMED)[number]["what"][])[]>
    > = {
      "http/rest.ts": [
        // Every file of a project, where the bytes it may hold are counted (`room-for-bytes.ts`).
        ["a comment's file", "a decision's file", "a file a run handed in", "a page's file"],
        ["a project's mark"],
      ],
      "http/agent-runner-rest.ts": [["a file sent to an agent account"]],
      "plugins/records.ts": [["a plugin's upload", "a plugin's file"]],
      "db/queries/transcript.ts": [["a session's picture"], ["a session's long text"]],
    };
    const root = fileURLToPath(new URL("../..", import.meta.url));
    const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter(
      (path) => path.endsWith(".ts") && !path.endsWith(".test.ts") && !path.startsWith("testing"),
    );
    const found: Record<string, number> = {};
    for (const source of sources) {
      const file = relative(root, join(root, source)).split(sep).join("/");
      // Where a store is made, or made of another, nothing new comes in.
      if (file === "picture-bytes.ts" || file === "roles/api.ts") {
        continue;
      }
      const text = readFileSync(join(root, source), "utf8");
      const count = [...text.matchAll(/\bkeepHandedIn\(|\b(?:blobs|store)\.put\(/g)].length;
      if (count > 0) {
        found[file] = count;
      }
    }
    expect(found, "a new way in: name what its rows are in FILES_NAMED, and it here").toEqual(
      Object.fromEntries(Object.entries(WAYS_IN).map(([file, ways]) => [file, ways.length])),
    );
    expect(new Set(Object.values(WAYS_IN).flat(2))).toEqual(
      new Set(FILES_NAMED.map((one) => one.what)),
    );
  });
});
