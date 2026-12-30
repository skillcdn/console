import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// The order of a feed (ADR-0125) holds only while every event is inserted under the stream's
// lock. One function inserts into each stream and takes it; this reads the sources for an insert
// anywhere else, which would number an event that readers by number may pass over.

const SOURCES = fileURLToPath(new URL("..", import.meta.url));

function sourcesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourcesUnder(path);
    }
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

/** An insert into either stream, through the ORM or written out: the table's name in either casing. */
const INSERTS =
  /\.insert\(\s*(?:events|pluginEvents)\s*,?\s*\)|insert\s+into\s+"?(?:events|plugin_events)"?[\s(]/gi;

function insertsIn(text: string): string[] {
  return [...text.matchAll(INSERTS)].map((match) => match[0].replaceAll(/\s+/g, " ").trim());
}

/** A kind as a call writes it: one, or one of two by what is asked before them. */
const KINDS = /^(?:[^?"]*(?:"[^"]*"[^?"]*)*\?)?\s*"([\w.]+)"(?:\s*:\s*"([\w.]+)")?\s*$/;

/** Each call of `recordEvent` in a source, whole: its kinds, as they are written in it, none where they are not, and its text. */
function recordedIn(text: string): { readonly kinds: readonly string[]; readonly call: string }[] {
  return [...text.matchAll(/(?<!\bfunction )\brecordEvent\(/g)].map((match) => {
    const from = match.index + match[0].length - 1;
    let depth = 0;
    let to = from;
    do {
      depth += text[to] === "(" ? 1 : text[to] === ")" ? -1 : 0;
      to += 1;
    } while (depth > 0 && to < text.length);
    const call = text.slice(from, to);
    const said = KINDS.exec(/\bkind:([^,}]*)[,}]/.exec(call)?.[1] ?? "");
    return { kinds: (said ?? []).slice(1).filter((kind) => kind !== undefined), call };
  });
}

/** What happens to a login that nobody is behind yet, or by the person themselves, who is its actor. */
const OF_NOBODY = new Set(["person.listed", "person.unlisted", "person.joined"]);

describe("the writers of the feeds", () => {
  it("write the kind of an event in the call that records it, where the rule below reads it", () => {
    const unread = sourcesUnder(SOURCES).flatMap((path) =>
      recordedIn(readFileSync(path, "utf8"))
        .filter(({ kinds }) => kinds.length === 0)
        .map(
          ({ call }) => `${relative(SOURCES, path).split(sep).join("/")}: ${call.slice(0, 200)}`,
        ),
    );
    expect(
      unread,
      "Write the kind as a text, or as one of two: `kind: asked ? this : that`",
    ).toEqual([]);
    for (const [call, kinds] of [
      ['recordEvent(tx, { workspaceId, kind: "person.updated" })', ["person.updated"]],
      ['recordEvent(tx, { kind: on ? "person.a" : "person.b", actor })', ["person.a", "person.b"]],
      [
        'recordEvent(tx, { kind: on === "yes" ? "person.a" : "person.b", actor })',
        ["person.a", "person.b"],
      ],
      ["recordEvent(tx, { workspaceId, kind, data: { login } })", []],
      ["recordEvent(tx, { workspaceId, kind: EVENT, actor })", []],
      ['recordEvent(tx, { kind: on ? "person.a" : other, actor })', []],
      ["recordEvent(tx, event)", []],
    ] as const) {
      expect(
        recordedIn(call).map((one) => one.kinds),
        call,
      ).toEqual([kinds]);
    }
  });

  it("say which member an event is about, by which the page of an agent account hears of it", () => {
    const about = sourcesUnder(SOURCES).flatMap((path) =>
      recordedIn(readFileSync(path, "utf8"))
        .filter(({ kinds }) =>
          kinds.some((kind) => /^(?:person|agent)\./.test(kind) && !OF_NOBODY.has(kind)),
        )
        .map(({ kinds, call }) => ({
          where: `${relative(SOURCES, path).split(sep).join("/")}: ${kinds.join(", ")}`,
          said: /\bpersonId\b|\.\.\.ofListing\(/.test(call),
        })),
    );
    expect(about.length).toBeGreaterThan(20);
    expect(about.filter(({ said }) => !said).map(({ where }) => where)).toEqual([]);
  });

  it("are one function a stream, each taking the stream's lock before it inserts", () => {
    const found = sourcesUnder(SOURCES).flatMap((path) =>
      insertsIn(readFileSync(path, "utf8")).map(
        (insert) => `${relative(SOURCES, path).split(sep).join("/")}: ${insert}`,
      ),
    );
    expect(found.sort()).toEqual([
      "db/queries/events.ts: .insert(events)",
      "db/queries/plugin-board.ts: .insert(pluginEvents)",
    ]);
    for (const [file, stream, table] of [
      ["db/queries/events.ts", "console", "events"],
      ["db/queries/plugin-board.ts", "plugin", "pluginEvents"],
    ] as const) {
      const text = readFileSync(join(SOURCES, file), "utf8");
      const held = text.indexOf(`await holdEventOrder(tx, "${stream}");`);
      const inserted = text.search(new RegExp(`\\.insert\\(\\s*${table}\\s*\\)`));
      expect(held, `${file} takes the lock`).toBeGreaterThan(-1);
      expect(inserted, `${file} inserts after the lock`).toBeGreaterThan(held);
      // Between the lock and the insert nothing ends the transaction: the same function, a few lines on.
      expect(text.slice(held, inserted).split("\n").length).toBeLessThan(6);
    }
  });

  it("finds an insert written any other way", () => {
    expect(insertsIn("await tx.insert(events).values(row)")).toEqual([".insert(events)"]);
    expect(insertsIn("handle\n  .insert(\n    pluginEvents,\n  )")).toEqual([
      ".insert( pluginEvents, )",
    ]);
    expect(insertsIn('sql`INSERT INTO "events" (kind) values (1)`')).toEqual([
      'INSERT INTO "events"',
    ]);
    expect(insertsIn("sql`insert into plugin_events(kind) values (1)`")).toEqual([
      "insert into plugin_events(",
    ]);
    // Other tables whose names begin the same are not the feeds.
    expect(insertsIn("tx.insert(transcriptEvents)")).toEqual([]);
    expect(insertsIn("insert into events_archive (id) values (1)")).toEqual([]);
  });
});

describe("the lock of a feed's order", () => {
  it("is a table's in a schema only the console's role may use, and never an advisory lock, which any role may take", () => {
    // An advisory lock is any role's to take, a plugin's with a schema of its own among them:
    // the order module names none, in a statement or in the function it calls. A table in a
    // schema a role may use is that role's to lock too, `public` among them.
    const order = readFileSync(join(SOURCES, "db/queries/event-order.ts"), "utf8");
    const migration = readFileSync(
      join(SOURCES, "..", "migrations", "0063_feed_order_locks.sql"),
      "utf8",
    );
    for (const text of [order, migration]) {
      expect(text).not.toMatch(/pg_(?:try_)?advisory/);
    }
    expect(order).toMatch(/lock table \$\{eventsOrder\} in row share mode/);
    expect(order).toMatch(/lock table \$\{pluginEventsOrder\} in row share mode/);
    // The tables are in a schema of their own and can hold no row, the reader's function is the
    // only other thing that locks them, and nobody but its owner may call it.
    for (const said of [
      'REVOKE ALL ON SCHEMA "feed_order" FROM PUBLIC;',
      'CREATE TABLE "feed_order"."events" (',
      'CREATE TABLE "feed_order"."plugin_events" (',
      'CONSTRAINT "events_empty" CHECK (false)',
      'CONSTRAINT "plugin_events_empty" CHECK (false)',
      'LOCK TABLE "feed_order"."events" IN EXCLUSIVE MODE NOWAIT;',
      'LOCK TABLE "feed_order"."plugin_events" IN EXCLUSIVE MODE NOWAIT;',
      'REVOKE ALL ON FUNCTION "feed_order"."writers_ended"(text) FROM PUBLIC;',
    ]) {
      expect(migration).toContain(said);
    }
  });
});
