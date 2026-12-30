// A context for a plugin's own tests (docs/specs/plugins/authoring.md, "Authoring"): records kept
// in memory with the collection's schema checked as the host checks it, the console refusing what
// the test did not provide, as a console without the capability would, and everything the plugin
// emitted or logged kept for assertions. No network, no database, nothing of a real console.
import type {
  CollectionDefinition,
  LinkTarget,
  OtherPlugin,
  PluginCaller,
  PluginConsole,
  PluginContext,
  PluginFetchInit,
  PluginFetchResponse,
  PluginInfo,
  PluginRecord,
  PluginRecords,
  PluginSql,
  RecordAggregate,
  RecordAggregation,
  RecordFile,
  RecordFiles,
  RecordPage,
  RecordQuery,
  RecordSchema,
  RecordVersion,
  Where,
  WhereScalar,
  WhereValue,
} from "./context.js";
import {
  MAX_PLUGIN_RECORD_BYTES,
  MAX_PLUGIN_RECORD_VERSIONS,
  MAX_PLUGIN_RECORDS,
  PLUGIN_LIST_LIMIT,
} from "./limits.js";
import { PluginRefusal } from "./refusals.js";
import { MAX_PLUGIN_SECRET_LENGTH } from "./rest-schemas.js";
import { validateWithhold, WITHHELD_MARK, withholdAnswer } from "./withhold.js";

export interface TestConsoleOptions {
  readonly workspace?: PluginConsole["workspace"];
  readonly people?: Partial<PluginConsole["people"]>;
  readonly accounts?: Partial<PluginConsole["accounts"]>;
  readonly notices?: Partial<PluginConsole["notices"]>;
  readonly notifications?: Partial<PluginConsole["notifications"]>;
  readonly teams?: Partial<PluginConsole["teams"]>;
  readonly projects?: Partial<PluginConsole["projects"]>;
  readonly tasks?: Partial<PluginConsole["tasks"]>;
  readonly decisions?: Partial<PluginConsole["decisions"]>;
  readonly documents?: Partial<PluginConsole["documents"]>;
  readonly runs?: Partial<PluginConsole["runs"]>;
  readonly comments?: Partial<PluginConsole["comments"]>;
  /**
   * The keys of the projects that are archived. What the plugin makes or changes in one, a
   * decision asked, a task left, changed or commented on, a page written, is refused with
   * `project.archived` as a console refuses it, whether the test gave the call or not, so that
   * the refusal a plugin is tried against is the console's and not one the test wrote. An answer
   * to a decision names the decision and no project: a test of one there gives `decisions.answer`
   * and throws the refusal itself.
   */
  readonly archived?: readonly string[];
}

/**
 * Another plugin as a test gives it: its version and its api; and, where `for` is given, what it
 * answers when called for a person. Without `for`, it answers the same for anyone.
 */
export interface TestOtherPlugin {
  readonly version: string;
  readonly api: OtherPlugin["api"];
  readonly for?: ((personId: string) => TestOtherPlugin) | undefined;
}

export interface TestContextOptions {
  readonly plugin?: Partial<PluginInfo>;
  readonly caller?: PluginCaller;
  /** The collections, so that writes are checked against their schemas and `where` against their indexes. */
  readonly collections?: readonly CollectionDefinition[];
  /** What the console answers; what is left out is refused as `plugin.forbidden`. */
  readonly console?: TestConsoleOptions;
  readonly sql?: PluginSql;
  /**
   * What `ctx.fetch` answers. Where a request names `withhold`, the context takes those values out
   * of the answer before the plugin's code reads it, by the console's own code (ADR-0264).
   */
  readonly fetch?: (url: string, init?: PluginFetchInit) => Promise<PluginFetchResponse>;
  /**
   * The secrets by name; `sign` and `verify` use them, and never hand them over. A keyed secret
   * (ADR-0111) is given its values by key; one given a single value stands as a keyed secret kept
   * from before it was keyed, which `move` puts under a key.
   */
  readonly secrets?: Readonly<Record<string, string | Readonly<Record<string, string>>>>;
  readonly plugins?: Readonly<Record<string, TestOtherPlugin>>;
  /** The console's public origin, from which `ctx.endpoints.url` is answered; left out, it is `plugin.unavailable`. */
  readonly publicUrl?: string;
  /** The endpoints the plugin defines, by name, which `ctx.endpoints.url` answers for; any name when left out. */
  readonly endpoints?: readonly string[];
  readonly now?: () => Date;
  readonly language?: string;
}

export interface LoggedLine {
  readonly level: "info" | "warn" | "error";
  readonly message: string;
  readonly fields: Readonly<Record<string, unknown>> | undefined;
}

export interface TestContext extends PluginContext {
  /** What the plugin emitted with `ctx.events.emit`, in order. */
  readonly emitted: readonly { readonly kind: string; readonly data: unknown }[];
  readonly logged: readonly LoggedLine[];
  /** Every record of a collection, archived ones included, for assertions. */
  all(collection: string): readonly PluginRecord[];
  /** The same store, as another caller. */
  as(caller: PluginCaller): TestContext;
}

interface Kept {
  record: PluginRecord;
  versions: RecordVersion[];
  links: LinkTarget[];
  files: RecordFile[];
}

interface Store {
  readonly collections: Map<string, Map<string, Kept>>;
  readonly emitted: { kind: string; data: unknown }[];
  readonly logged: LoggedLine[];
  counter: number;
}

const DEFAULT_CALLER: PluginCaller = {
  kind: "person",
  person: { id: "person-1", login: "tester", name: "Tester", language: "en", admin: false },
  agent: null,
  roles: [],
  run: null,
  project: null,
};

/**
 * A text with `"[withheld]"` where each form stood, as the console takes them out (ADR-0267):
 * the longest first, and each looked for in the text as it came, never in a mark, one written
 * for another form or one that stood there already.
 */
function withoutForms(words: string, forms: readonly string[]): string {
  // The text in pieces: one still looked through, or nothing, where a mark stands.
  let pieces: readonly (string | undefined)[] = [words];
  for (const form of [WITHHELD_MARK, ...forms].sort((a, b) => b.length - a.length)) {
    pieces = pieces.flatMap((piece) =>
      piece === undefined
        ? [piece]
        : piece.split(form).flatMap((part, index) => (index === 0 ? [part] : [undefined, part])),
    );
  }
  return pieces.map((piece) => piece ?? WITHHELD_MARK).join("");
}

/**
 * The test's `fetch`, its answer handed over as the console hands one over where the request names
 * `withhold` (ADR-0264): refused before the test's function is asked where the console refuses
 * it, `"[withheld]"` where each value named stood and, for a string, wherever else the answer
 * holds it as it stands or as JSON spells it, the headers among it, and `withheld` saying what
 * became of each. The other encodings a service sends a value back in are the console's to take
 * out, as an answer its marks make longer than an answer may be is the console's to refuse, and
 * `seal` is the test's own to answer.
 */
function withholding(
  fetch: NonNullable<TestContextOptions["fetch"]>,
): NonNullable<TestContextOptions["fetch"]> {
  return async (url, init) => {
    const paths = validateWithhold(init?.withhold, init?.seal);
    const answer = await fetch(url, init);
    if (paths.length === 0) {
      return answer;
    }
    const left = withholdAnswer(answer.bytes, paths, MAX_PLUGIN_SECRET_LENGTH);
    const forms = [
      ...new Set(left.taken.flatMap((value) => [value, JSON.stringify(value).slice(1, -1)])),
    ];
    const scrub = (words: string) => withoutForms(words, forms);
    const bytes =
      forms.length === 0
        ? left.bytes
        : new TextEncoder().encode(scrub(new TextDecoder().decode(left.bytes)));
    const text = () => new TextDecoder().decode(bytes);
    return {
      ...answer,
      headers: Object.fromEntries(
        Object.entries(answer.headers).map(([name, value]) => [scrub(name), scrub(value)]),
      ),
      bytes,
      withheld: left.outcomes,
      text,
      json: () => JSON.parse(text()) as unknown,
    };
  };
}

function forbidden(what: string, give: string): never {
  throw new PluginRefusal(
    "plugin.forbidden",
    `${what}: the test context was given no ${give} to answer it`,
  );
}

function scalarOf(value: unknown): WhereScalar | undefined {
  return typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean" ||
    value === null
    ? value
    : undefined;
}

function compare(a: WhereScalar | undefined, b: WhereScalar | undefined): number {
  if (a === b) {
    return 0;
  }
  if (a === undefined || a === null) {
    return -1;
  }
  if (b === undefined || b === null) {
    return 1;
  }
  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }
  return String(a) < String(b) ? -1 : 1;
}

function fieldOf(record: PluginRecord, field: string): WhereScalar | undefined {
  if (field === "owner" || field === "project" || field === "id") {
    return record[field];
  }
  return scalarOf(record.data[field]);
}

function matches(record: PluginRecord, where: Where): boolean {
  return Object.entries(where).every(([field, condition]) => {
    const value = fieldOf(record, field);
    return conditionHolds(value, condition);
  });
}

function conditionHolds(value: WhereScalar | undefined, condition: WhereValue): boolean {
  if (condition === null || typeof condition !== "object") {
    return value === condition;
  }
  if ("in" in condition && Array.isArray(condition.in)) {
    return condition.in.includes(value as WhereScalar);
  }
  if ("exists" in condition && typeof condition.exists === "boolean") {
    return (value !== undefined && value !== null) === condition.exists;
  }
  const bounds = condition as {
    gte?: WhereScalar;
    gt?: WhereScalar;
    lte?: WhereScalar;
    lt?: WhereScalar;
  };
  if (value === undefined || value === null) {
    return false;
  }
  if (bounds.gte !== undefined && compare(value, bounds.gte) < 0) {
    return false;
  }
  if (bounds.gt !== undefined && compare(value, bounds.gt) <= 0) {
    return false;
  }
  if (bounds.lte !== undefined && compare(value, bounds.lte) > 0) {
    return false;
  }
  if (bounds.lt !== undefined && compare(value, bounds.lt) >= 0) {
    return false;
  }
  return true;
}

async function validated<T>(
  collection: CollectionDefinition | undefined,
  name: string,
  data: unknown,
): Promise<T> {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new PluginRefusal("plugin.invalid_args", `${name}: a record's data is an object`);
  }
  if (JSON.stringify(data).length > MAX_PLUGIN_RECORD_BYTES) {
    throw new PluginRefusal(
      "plugin.invalid_args",
      `${name}: a record is ${MAX_PLUGIN_RECORD_BYTES} bytes at most`,
    );
  }
  if (collection === undefined) {
    return data as T;
  }
  const result = await (collection.schema as RecordSchema<T>)["~standard"].validate(data);
  if (result.issues !== undefined) {
    const first = result.issues[0];
    const path = (first?.path ?? [])
      .map((segment) => (typeof segment === "object" ? String(segment.key) : String(segment)))
      .join(".");
    throw new PluginRefusal(
      "plugin.invalid_args",
      `${name}: ${path.length > 0 ? `${path}: ` : ""}${first?.message ?? "does not fit the schema"}`,
    );
  }
  return result.value;
}

function memoryRecords<T extends Record<string, unknown>>(
  store: Store,
  name: string,
  collection: CollectionDefinition | undefined,
  caller: PluginCaller,
  now: () => Date,
): PluginRecords<T> {
  const kept = (): Map<string, Kept> => {
    let found = store.collections.get(name);
    if (found === undefined) {
      found = new Map();
      store.collections.set(name, found);
    }
    return found;
  };
  const by = actingPersonOf(caller)?.id ?? null;
  const indexed = (field: string) => {
    if (
      collection !== undefined &&
      !collection.indexes.includes(field) &&
      !["owner", "project", "id"].includes(field)
    ) {
      throw new PluginRefusal(
        "plugin.invalid_args",
        `${name}: ${field} is not an indexed field of the collection`,
      );
    }
  };
  const one = (id: string): Kept => {
    const found = kept().get(id);
    if (found === undefined) {
      throw new PluginRefusal("plugin.not_found", `${name}: no record ${id}`);
    }
    return found;
  };
  type Place = readonly [value: WhereScalar | undefined, id: string];
  const placeFrom = (after: string): Place => {
    try {
      const place: unknown = JSON.parse(after);
      if (Array.isArray(place) && place.length === 2 && typeof place[1] === "string") {
        return place as unknown as Place;
      }
    } catch {
      // Not a cursor of a list: said below, in the console's words.
    }
    throw new PluginRefusal("plugin.invalid_args", "after is not a cursor a list answered with");
  };
  const page = (records: PluginRecord<T>[], query: RecordQuery): RecordPage<T> => {
    const limit = Math.min(Math.max(query.limit ?? PLUGIN_LIST_LIMIT, 1), PLUGIN_LIST_LIMIT);
    const field = query.order?.field;
    if (field !== undefined) {
      indexed(field);
    }
    const placeOf = (record: PluginRecord<T>): Place => [
      field === undefined ? null : (fieldOf(record, field) ?? null),
      record.id,
    ];
    const between = (a: Place, b: Place): number => {
      const order = compare(a[0], b[0]);
      const signed = query.order?.descending === true ? -order : order;
      return signed !== 0 ? signed : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0;
    };
    // From the place the cursor names on, as the console reads it: the record that stood there
    // may be removed by now.
    const from = query.after === undefined ? undefined : placeFrom(query.after);
    const left = [...records]
      .sort((a, b) => between(placeOf(a), placeOf(b)))
      .filter((record) => from === undefined || between(placeOf(record), from) > 0);
    const items = left.slice(0, limit);
    const last = items.at(-1);
    return {
      items,
      after: left.length > limit && last !== undefined ? JSON.stringify(placeOf(last)) : null,
    };
  };
  const visible = (query: RecordQuery): PluginRecord<T>[] =>
    [...kept().values()]
      .map((entry) => entry.record as PluginRecord<T>)
      .filter((record) => (query.archived === true ? true : record.archivedAt === null))
      .filter((record) => (query.project === undefined ? true : record.project === query.project))
      .filter((record) => {
        for (const [field, condition] of Object.entries(query.where ?? {})) {
          indexed(field);
          if (condition === undefined) {
            throw new PluginRefusal(
              "plugin.invalid_args",
              `where names a value for ${field}: null is one, undefined is none`,
            );
          }
        }
        return query.where === undefined ? true : matches(record, query.where);
      });
  const files = (id: string): RecordFiles => ({
    attach: async (handle, options) => {
      const entry = one(id);
      const given =
        typeof handle === "string"
          ? { handle, name: "file", type: "application/octet-stream", bytes: 0 }
          : handle;
      const file: RecordFile = {
        id: `${entry.record.id}-file-${entry.files.length + 1}`,
        name: options?.name ?? given.name,
        type: options?.type ?? given.type,
        bytes: given.bytes,
        sha256: "",
        createdAt: now().toISOString(),
      };
      entry.files.push(file);
      return file;
    },
    list: async () => [...one(id).files],
    remove: async (fileId) => {
      const entry = one(id);
      entry.files = entry.files.filter((file) => file.id !== fileId);
    },
  });
  return {
    async create(data, options) {
      const records = kept();
      if (records.size >= MAX_PLUGIN_RECORDS) {
        throw new PluginRefusal(
          "plugin.too_many",
          `${name}: ${MAX_PLUGIN_RECORDS} records at most`,
        );
      }
      if (collection?.project === "required" && options?.project === undefined) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `${name}: a record of this collection is linked to a project`,
        );
      }
      const checked = await validated<T>(collection, name, data);
      store.counter += 1;
      const at = now().toISOString();
      const owner =
        options?.owner ??
        (collection?.owner !== null && collection?.owner !== undefined
          ? scalarOf(checked[collection.owner])
          : null);
      const record: PluginRecord<T> = {
        id: `${name}-${String(store.counter).padStart(6, "0")}`,
        collection: name,
        project: options?.project ?? null,
        owner: typeof owner === "string" ? owner : null,
        data: checked,
        version: 1,
        createdAt: at,
        updatedAt: at,
        createdBy: by,
        updatedBy: by,
        archivedAt: null,
      };
      records.set(record.id, { record, versions: [], links: [], files: [] });
      return record;
    },
    async get(id) {
      return (kept().get(id)?.record as PluginRecord<T> | undefined) ?? null;
    },
    async update(id, patch, options) {
      const entry = one(id);
      const movedOnFrom = (version: number) => {
        if (version !== entry.record.version) {
          throw new PluginRefusal(
            "plugin.conflict",
            `${name}: the record ${id} is at version ${entry.record.version}, not ${version}`,
          );
        }
      };
      const read = entry.record;
      movedOnFrom(options?.baseVersion ?? read.version);
      const checked = await validated<T>(collection, name, { ...read.data, ...patch });
      // Another update may have been written while the schema was asked: the console writes onto
      // the version it read and no other, so of two at once it takes one, named or not. Nor is
      // one that was removed meanwhile there to write onto.
      one(id);
      movedOnFrom(read.version);
      if (collection?.history !== false) {
        entry.versions.push({
          version: entry.record.version,
          data: entry.record.data,
          at: entry.record.updatedAt,
          by: entry.record.updatedBy,
        });
        if (entry.versions.length > MAX_PLUGIN_RECORD_VERSIONS) {
          entry.versions.shift();
        }
      }
      entry.record = {
        ...entry.record,
        data: checked,
        version: entry.record.version + 1,
        updatedAt: now().toISOString(),
        updatedBy: by,
      };
      return entry.record as PluginRecord<T>;
    },
    async archive(id) {
      const entry = one(id);
      entry.record = { ...entry.record, archivedAt: now().toISOString() };
    },
    async restore(id) {
      const entry = one(id);
      entry.record = { ...entry.record, archivedAt: null };
    },
    async remove(id) {
      one(id);
      kept().delete(id);
      for (const entry of [...store.collections.values()].flatMap((all) => [...all.values()])) {
        entry.links = entry.links.filter((link) => link.kind !== "record" || link.id !== id);
      }
    },
    async list(query = {}) {
      return page(visible(query), query);
    },
    async search(words, options = {}) {
      const needles = words
        .toLowerCase()
        .split(/\s+/)
        .filter((word) => word.length > 0);
      const fields = collection?.search ?? [];
      const found = visible({ where: options.where, project: options.project }).filter((record) => {
        const text = (fields.length > 0 ? fields : Object.keys(record.data))
          .map((field) => String(record.data[field] ?? ""))
          .join(" ")
          .toLowerCase();
        return needles.every((needle) => text.includes(needle));
      });
      return page(found, { limit: options.limit });
    },
    async aggregate(aggregation) {
      const groupBy = aggregation.groupBy ?? [];
      if (groupBy.length > 2) {
        throw new PluginRefusal(
          "plugin.invalid_args",
          `${name}: aggregate groups by two fields at most`,
        );
      }
      for (const field of groupBy) {
        indexed(field);
      }
      const groups = new Map<
        string,
        RecordAggregate & {
          count: number;
          sum: Record<string, number>;
          min: Record<string, WhereScalar>;
          max: Record<string, WhereScalar>;
        }
      >();
      for (const record of visible({ where: aggregation.where })) {
        const group = Object.fromEntries(
          groupBy.map((field) => [field, fieldOf(record, field) ?? null]),
        );
        const key = JSON.stringify(group);
        let row = groups.get(key);
        if (row === undefined) {
          row = { group, count: 0, sum: {}, min: {}, max: {} };
          groups.set(key, row);
        }
        row.count += 1;
        for (const field of aggregation.sum ?? []) {
          const value = fieldOf(record, field);
          row.sum[field] = (row.sum[field] ?? 0) + (typeof value === "number" ? value : 0);
        }
        for (const field of aggregation.min ?? []) {
          const value = fieldOf(record, field);
          if (
            value !== undefined &&
            value !== null &&
            (row.min[field] === undefined || compare(value, row.min[field]) < 0)
          ) {
            row.min[field] = value;
          }
        }
        for (const field of aggregation.max ?? []) {
          const value = fieldOf(record, field);
          if (
            value !== undefined &&
            value !== null &&
            (row.max[field] === undefined || compare(value, row.max[field]) > 0)
          ) {
            row.max[field] = value;
          }
        }
      }
      return [...groups.values()].map((row) => shape(row, aggregation));
    },
    async versions(id) {
      return [...one(id).versions] as RecordVersion<T>[];
    },
    async link(id, target) {
      const entry = one(id);
      if (!entry.links.some((link) => JSON.stringify(link) === JSON.stringify(target))) {
        entry.links.push(target);
      }
    },
    async unlink(id, target) {
      const entry = one(id);
      entry.links = entry.links.filter((link) => JSON.stringify(link) !== JSON.stringify(target));
    },
    async links(id) {
      return [...one(id).links];
    },
    files,
  };
}

function shape(
  row: RecordAggregate & {
    count: number;
    sum: Record<string, number>;
    min: Record<string, WhereScalar>;
    max: Record<string, WhereScalar>;
  },
  aggregation: RecordAggregation,
): RecordAggregate {
  return {
    group: row.group,
    ...(aggregation.count === true ? { count: row.count } : {}),
    ...((aggregation.sum ?? []).length > 0 ? { sum: row.sum } : {}),
    ...((aggregation.min ?? []).length > 0 ? { min: row.min } : {}),
    ...((aggregation.max ?? []).length > 0 ? { max: row.max } : {}),
  };
}

async function hmacSha256(secret: string, payload: string | Uint8Array): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const bytes = typeof payload === "string" ? encoder.encode(payload) : payload;
  const signature = await crypto.subtle.sign("HMAC", key, bytes as BufferSource);
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function refusingConsole(given: TestConsoleOptions | undefined): PluginConsole {
  const refuse = (group: string, call: string) => async () =>
    forbidden(`console.${group}.${call}`, `console.${group}.${call}`);
  const fill = <G extends Record<string, (...args: never[]) => unknown>>(
    group: string,
    names: readonly (keyof G & string)[],
    own: Partial<G> | undefined,
  ): G =>
    Object.fromEntries(
      names.map((name) => [name, own?.[name] ?? refuse(group, name)]),
    ) as unknown as G;
  // A write names its project first: one the test says is archived takes none (ADR-0193), and
  // the refusal is the one a console hands on by its own code (`CONSOLE_REFUSALS`).
  const archived = new Set(given?.archived ?? []);
  const written =
    <A extends [project: string, ...rest: never[]], R>(write: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      if (archived.has(args[0])) {
        throw new PluginRefusal(
          "project.archived",
          "the project is archived, and nothing is written in it",
        );
      }
      return write(...args);
    };
  const tasks = fill<PluginConsole["tasks"]>(
    "tasks",
    ["list", "get", "create", "update", "comment"],
    given?.tasks,
  );
  const decisions = fill<PluginConsole["decisions"]>(
    "decisions",
    ["list", "get", "ask", "answer", "file"],
    given?.decisions,
  );
  const documents = fill<PluginConsole["documents"]>(
    "documents",
    ["list", "read", "write"],
    given?.documents,
  );
  return {
    workspace:
      given?.workspace ?? (async () => forbidden("console.workspace", "console.workspace")),
    people: fill("people", ["list", "get", "granted"], given?.people),
    accounts: fill("accounts", ["list", "put", "remove"], given?.accounts),
    notices: fill("notices", ["list", "show", "clear"], given?.notices),
    notifications: fill("notifications", ["settings"], given?.notifications),
    teams: fill("teams", ["list", "get"], given?.teams),
    projects: fill("projects", ["list", "get", "members"], given?.projects),
    tasks: {
      ...tasks,
      create: written(tasks.create),
      update: written(tasks.update),
      comment: written(tasks.comment),
    },
    decisions: { ...decisions, ask: written(decisions.ask) },
    documents: { ...documents, write: written(documents.write) },
    runs: fill("runs", ["list", "get", "file"], given?.runs),
    comments: fill("comments", ["get", "file"], given?.comments),
  };
}

/** The person a caller acts as: themselves, or the one a plugin acts for; none for the console or a plugin as itself. */
function actingPersonOf(caller: PluginCaller) {
  return caller.kind === "person"
    ? caller.person
    : caller.kind === "plugin"
      ? (caller.for ?? undefined)
      : undefined;
}

/** Another plugin as the context hands it over: `for` answers as the test said, or the same as for anyone. */
function withFor(other: TestOtherPlugin): OtherPlugin {
  const built: OtherPlugin = {
    version: other.version,
    api: other.api,
    for: (personId) => (other.for === undefined ? built : withFor(other.for(personId))),
  };
  return built;
}

function build(store: Store, options: TestContextOptions, caller: PluginCaller): TestContext {
  const now = options.now ?? (() => new Date());
  const collections = new Map(
    (options.collections ?? []).map((collection) => [collection.name, collection]),
  );
  const plugin: PluginInfo = {
    key: "test",
    version: "0.0.0",
    dataVersion: 1,
    settings: {},
    capabilities: [],
    board: null,
    projects: "all",
    grants: [],
    ...options.plugin,
  };
  // A copy, so that `forget` and `move` change what the context answers and nothing of the test's.
  const secrets = new Map<string, string | Map<string, string>>(
    Object.entries(options.secrets ?? {}).map(([name, value]) => [
      name,
      typeof value === "string" ? value : new Map(Object.entries(value)),
    ]),
  );
  const secretValue = (name: string, key: string | undefined): string | undefined => {
    const held = secrets.get(name);
    return typeof held === "string"
      ? key === undefined
        ? held
        : undefined
      : key === undefined
        ? undefined
        : held?.get(key);
  };
  const secretStatus = (name: string, key: string | undefined) => {
    const set = secretValue(name, key) !== undefined;
    return {
      set,
      setAt: set ? now().toISOString() : null,
      expiresAt: null,
      source: set ? "administrator" : null,
    };
  };
  const signingSecret = (name: string): string | undefined => {
    if (secrets.get(name) instanceof Map) {
      throw new PluginRefusal(
        "plugin.forbidden",
        `the secret ${name} is kept per key and signs nothing`,
      );
    }
    return secretValue(name, undefined);
  };
  const records = ((collection: CollectionDefinition | string) => {
    const name = typeof collection === "string" ? collection : collection.name;
    const definition = typeof collection === "string" ? collections.get(collection) : collection;
    return memoryRecords(store, name, definition, caller, now);
  }) as PluginContext["records"];
  const log =
    (level: LoggedLine["level"]) =>
    (message: string, fields?: Readonly<Record<string, unknown>>) => {
      store.logged.push({ level, message, fields });
    };
  return {
    plugin,
    caller,
    records,
    sql: options.sql ?? {
      query: async () => forbidden("sql.query", "sql"),
      transaction: async () => forbidden("sql.transaction", "sql"),
    },
    console: refusingConsole(options.console),
    events: {
      async emit(kind, data) {
        store.emitted.push({ kind, data });
      },
    },
    fetch:
      options.fetch === undefined
        ? async () => forbidden("fetch", "fetch")
        : withholding(options.fetch),
    secrets: {
      has: async (name, key) => secretValue(name, key) !== undefined,
      status: async (name, key) => secretStatus(name, key),
      keys: async (name) => {
        const held = secrets.get(name);
        return held instanceof Map
          ? [...held.keys()].sort().map((key) => ({ key, ...secretStatus(name, key) }))
          : [];
      },
      forget: async (name, key) => {
        const held = secrets.get(name);
        return held instanceof Map && held.delete(key);
      },
      move: async (name, key) => {
        const held = secrets.get(name);
        if (typeof held !== "string") {
          return false;
        }
        secrets.set(name, new Map([[key, held]]));
        return true;
      },
      sign: async (name, payload) => {
        const secret = signingSecret(name);
        if (secret === undefined) {
          throw new PluginRefusal("plugin.secret_unset", `the secret ${name} is not set`, {
            secret: name,
          });
        }
        return hmacSha256(secret, payload);
      },
      verify: async (name, payload, signature) => {
        const secret = signingSecret(name);
        return (
          secret !== undefined && (await hmacSha256(secret, payload)) === signature.toLowerCase()
        );
      },
    },
    plugins: {
      async get(key) {
        const other = options.plugins?.[key];
        if (other === undefined) {
          forbidden(`plugins.get(${key})`, `plugins.${key}`);
        }
        return withFor(other);
      },
    },
    endpoints: {
      async url(name) {
        if (options.endpoints !== undefined && !options.endpoints.includes(name)) {
          throw new PluginRefusal("plugin.not_found", `the plugin defines no endpoint ${name}`);
        }
        if (options.publicUrl === undefined) {
          throw new PluginRefusal(
            "plugin.unavailable",
            "this console has no public address (PUBLIC_URL) to reach its endpoints at",
          );
        }
        return `${options.publicUrl}/api/v1/plugins/${encodeURIComponent(plugin.key)}/x/${encodeURIComponent(name)}`;
      },
    },
    log: { info: log("info"), warn: log("warn"), error: log("error") },
    now,
    language: options.language ?? actingPersonOf(caller)?.language ?? "en",
    signal: new AbortController().signal,
    emitted: store.emitted,
    logged: store.logged,
    all: (collection) =>
      [...(store.collections.get(collection)?.values() ?? [])].map((entry) => entry.record),
    as: (other) => build(store, options, other),
  };
}

/** A context for a plugin's tests: records in memory, the console refusing what is not given. */
export function createTestContext(options: TestContextOptions = {}): TestContext {
  const store: Store = { collections: new Map(), emitted: [], logged: [], counter: 0 };
  return build(store, options, options.caller ?? DEFAULT_CALLER);
}
