import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { moduleStateOf } from "../testing/module-state.js";

// What stands at the top of a module is there once for every workspace of the process
// (ADR-0371): a cache, a counter or a "last one" kept there would answer one workspace with what
// another left. So nothing is kept there but what is named below, each with why no workspace is
// told another's by it. A unit keeps what it keeps in the values `createApi` makes for it, or by
// its own `Database`. Reads the sources, and what the package's own modules hold as built.

const SOURCES = fileURLToPath(new URL("..", import.meta.url));

/**
 * What is kept at the top of a module, and why it is nobody's. A new line here is a decision:
 * what is kept by anything but the unit's own `Database`, and could hold a word, a name or a
 * number of a board, does not belong at the top of a module, whatever the reason sounds like.
 */
const KEPT: Readonly<Record<string, string>> = {
  // By the unit's own handle: a WeakMap whose key is the `Database` it was asked with, so that
  // one workspace's entry cannot be asked for with another's.
  "db/client.ts handles": "the driver behind each unit's own Database",
  "db/control/client.ts handles": "the driver behind the control database's handle",
  "db/control/client.ts actors":
    "whose acts are written through each handle of the control database",
  "db/queries/event-order.ts settling": "how far each Database's own feed has settled",
  "db/queries/transcript.ts made": "the months each Database's own partitions were seen made for",
  // By a route's own handler: what the route declares of itself, which is the source's own words.
  "http/query.ts DECLARED": "the schema each route declares of its query",
  "http/form.ts DECLARED": "the parts each route declares of a form",
  "http/stream.ts DECLARED": "the events each route declares of a stream",
  // Tables, filled as the module is loaded and only read after.
  "adapters/https-pictures.ts PRIVATE": "the addresses no picture is fetched from",
  "adapters/https-pictures.ts ForOfStatement": "fills the table of addresses above",
  "config/limit-sets.ts BOUND_NAMES":
    "the names a bound may have, which are the source's own words",
  "transcript-turns.ts EARLIER": "a day before every other, which a sum begins at",
  "db/queries/agent-environments.ts NEVER": "when a sign-in nobody used yet was last used",
  "plugins/paths.ts PACKAGES": "where the console's own packages are, which is the image's",
  "version.ts IfStatement": "ends a process whose own manifest is not read",
  // A list a function makes for itself, by the name of another function: no module's.
  "jobs/briefings.ts named": "a list within a function, by the name of a function beside it",
  // What its answer writes is the text of one cookie, which goes by the word bytes are written by.
  "auth/login.ts pendingCookie": "answers how a cookie is written, anew at each call",
  // The entry point: one process, one role.
  "main.ts IfStatement": "begins the role",
  "main.ts process": "the code the process ends with",
  "main.ts stopped": "the signal that ends the process",
  // The host of the plugins and the threads in it: processes of their own that no unit loads,
  // begun by the unit whose plugins they run and ended with it.
  "plugins/plugin-host.ts out": "the host process's own",
  "plugins/plugin-host.ts leaving": "the host process's own",
  "plugins/plugin-host.ts written": "the host process's own",
  "plugins/plugin-host.ts thread": "the host process's own",
  "plugins/plugin-host.ts running": "the host process's own",
  "plugins/plugin-host.ts reader": "the host process's own",
  "plugins/plugin-host.ts process": "the host process's own",
  "plugins/plugin-host.ts send": "the host process's own",
  "plugins/plugin-worker.ts Reflect": "takes the engine's own function out of the thread's reach",
  "plugins/plugin-worker.ts port": "one plugin's thread's own",
  "plugins/plugin-worker.ts pending": "one plugin's thread's own",
  "plugins/plugin-worker.ts running": "one plugin's thread's own",
  "plugins/plugin-worker.ts counter": "one plugin's thread's own",
  "plugins/plugin-worker.ts ExpressionStatement": "one plugin's thread's own",
  // The thread that draws previews: handed one picture at a time, and keeps none.
  "previews/preview-worker.ts parentPort": "listens for the next picture to draw",
};

/** The same, of the package's modules that the server loads. */
const KEPT_BY_THE_PACKAGE: Readonly<Record<string, string>> = {
  "avatar.js kept": "avatars drawn, by their parts: a picture is the same for whoever has them",
  "mentions.js NUMBERS_NEXT": "a pattern set to where it begins before each time it is asked",
  "plugin/sandbox.js global": "the page of a plugin's test, which no server opens",
  "text.js WORD_JOINER_IN_A_LINE": "a pattern set to where it begins before each time it is asked",
  "text.js WORD_JOINER_IN_A_TEXT": "a pattern set to where it begins before each time it is asked",
};

/**
 * The functions that answer a value nothing is written to: a schema, a table, a column, a few
 * bytes of a content that stands there, a path. What any other answers at the top of a module may
 * keep something, as a cache made by a function does, and is named above or not made there. A
 * value of one of these that is written to is said by itself, as bytes made by their length are,
 * and this list excuses neither.
 */
const MAKES_A_CONSTANT = new Set([
  "z",
  "pgTable",
  "pgSchema",
  "transcript",
  "feedOrder",
  "eventsNamed",
  "filesNamed",
  "blobsNamed",
  "customType",
  "alias",
  "and",
  "eq",
  "isNull",
  "answersFor",
  "personColumns",
  "lastRunEndedOf",
  "storeOf",
  "wakeTextOf",
  "EVENT_KINDS",
  "dataQuery",
  "dataQuerySchema",
  "previewReadSchema",
  "takesForm",
  "tells",
  "noticeLine",
  "fileURLToPath",
  "createRequire",
  "selectRole",
  "String",
  "Uint8Array",
  "Buffer",
  "TextEncoder",
  "pngName",
  "pngChunk",
  "webpName",
]);

function sourcesUnder(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return sourcesUnder(path);
    }
    return entry.name.endsWith(".ts") ? [path] : [];
  });
}

const named = (from: string, path: string): string => relative(from, path).split(sep).join("/");

/** `file name` of everything a source keeps, with why it is said to. */
function keptIn(file: string, path: string): { readonly key: string; readonly said: string }[] {
  return moduleStateOf(readFileSync(path, "utf8"), path).map((said) => ({
    key: `${file} ${said.slice(0, said.indexOf(":"))}`,
    said: `${file} ${said}`,
  }));
}

const isConstant = (said: string): boolean => {
  const maker = /: what (\S+)\(\) answers$/.exec(said)?.[1];
  return maker !== undefined && MAKES_A_CONSTANT.has(maker);
};

/** What to do about one that is not named, for whoever reads the failure. */
const WHAT_TO_DO =
  "keep it in what createApi makes for a unit, or by the unit's own Database; or name it in KEPT with why no workspace is told another's by it, or its maker in MAKES_A_CONSTANT where what that answers is never written to";

/** Every source is read, which was seen to take over a minute on a machine that does much else. */
const READING = { timeout: 300_000 } as const;

describe("what a module keeps between two requests", READING, () => {
  it("is named with its reason, in every source the process loads", () => {
    const found = sourcesUnder(SOURCES)
      .map((path) => ({ file: named(SOURCES, path), path }))
      .filter(({ file }) => !file.startsWith("testing/") && !file.endsWith(".test.ts"))
      .flatMap(({ file, path }) => keptIn(file, path))
      .filter(({ said }) => !isConstant(said));
    expect(
      found.filter(({ key }) => !(key in KEPT)).map(({ said }) => said),
      WHAT_TO_DO,
    ).toEqual([]);
    const keys = new Set(found.map(({ key }) => key));
    expect(
      Object.keys(KEPT).filter((key) => !keys.has(key)),
      "named in KEPT and no longer kept: take the line out",
    ).toEqual([]);
  });

  it("is named with its reason, in the package's modules the server loads", () => {
    const entries = ["api", "front-door/api", "plugin", "web"].map((entry) =>
      fileURLToPath(import.meta.resolve(`@skillcdn/console/${entry}`)),
    );
    const root = dirname(entries[0] ?? "");
    const loaded = new Set<string>();
    const load = (path: string): void => {
      if (loaded.has(path)) {
        return;
      }
      loaded.add(path);
      const text = readFileSync(path, "utf8");
      for (const match of text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.[^"']+)["']/g)) {
        load(resolve(dirname(path), match[1] ?? ""));
      }
    };
    for (const entry of entries) {
      load(entry);
    }
    expect(loaded.size).toBeGreaterThan(20);
    // What a function answers there is a schema or a table of the package's own: what is made
    // empty, written to or a class's is what is asked about.
    const found = [...loaded]
      .flatMap((path) => keptIn(named(root, path), path))
      .filter(({ said }) => !said.endsWith("() answers"));
    expect(
      found.filter(({ key }) => !(key in KEPT_BY_THE_PACKAGE)).map(({ said }) => said),
      WHAT_TO_DO,
    ).toEqual([]);
    const keys = new Set(found.map(({ key }) => key));
    expect(Object.keys(KEPT_BY_THE_PACKAGE).filter((key) => !keys.has(key))).toEqual([]);
  });

  it("is seen however it is written", () => {
    const said = (source: string): string[] => moduleStateOf(source);
    // What keeps something.
    expect(said("let last: string | undefined;")).toEqual(["last: let"]);
    expect(said("export const cache = new Map<string, string>();")).toEqual(["cache: new Map"]);
    expect(said("const pictures = new PictureCache({ maxBytes: 1 });")).toEqual([
      "pictures: new PictureCache",
    ]);
    expect(said("const by = { person: new Map(), n: 1 };")).toEqual(["by: new Map"]);
    expect(said("const cache = lru({ max: 100 });")).toEqual(["cache: what lru() answers"]);
    expect(said("const next = (() => { let n = 0; return () => n++; })();")).toEqual([
      "next: a function called where it stands",
    ]);
    expect(
      said("const seen: string[] = []; export function f(a: string) { seen.push(a); }"),
    ).toEqual(["seen: is written to by push"]);
    expect(said("const at: { n?: number } = {}; export function f() { at.n = 1; }")).toEqual([
      "at: is written to",
    ]);
    expect(
      said("const by = {} as Record<string, 1>; const f = (k: string) => { delete by[k]; };"),
    ).toEqual(["by: is written to"]);
    expect(said("const by = {}; const f = (o: object) => { Object.assign(by, o); };")).toEqual([
      "by: is written to by Object.assign",
    ]);
    expect(said("export function f() {} f.last = 1;")).toEqual([
      "f: is written to",
      "ExpressionStatement: done as the module is loaded",
    ]);
    expect(
      said("class A { static last = 1; static readonly by = new Map(); #own = new Map(); }"),
    ).toEqual(["A.last: a static field that may be changed", "A.by: new Map"]);
    expect(
      said("class A { static readonly seen: string[] = []; f(a: string) { A.seen.push(a); } }"),
    ).toEqual(["A: is written to by push"]);
    expect(said("class A { static accessor last = 1; }")).toEqual([
      "A.last: a static field that may be changed",
    ]);
    expect(said("export default new Map();")).toEqual(["default: new Map"]);
    expect(said("const by = { ...lru() };")).toEqual(["by: what lru() answers"]);
    expect(said('const at = {}; const f = () => Reflect.set(at, "a", 1);')).toEqual([
      "at: is written to by Reflect.set",
    ]);
    expect(said("switch (1) { default: f(); }")).toEqual([
      "SwitchStatement: done as the module is loaded",
    ]);
    expect(said("const WORD = /a/g; export const f = (t: string) => WORD.test(t);")).toEqual([
      "WORD: a pattern that moves as it is asked",
    ]);
    // Bytes made by their length are made to be filled, in whatever way nobody thought of.
    for (const made of [
      "Buffer.alloc(64)",
      "Buffer.allocUnsafe(SIZE)",
      "new Uint8Array(64)",
      "new Uint8Array(SIZE) as Bytes",
      "new Float32Array(4 * 2)",
      "new ArrayBuffer(8)",
    ]) {
      expect(
        said(`const SPARE = ${made}; export const f = () => SPARE.utf8Write("a", 0);`),
      ).toEqual(["SPARE: bytes made by their length, to be filled"]);
    }
    for (const [made, answers] of [
      ['Buffer.from("a")', "what Buffer() answers"],
      ["Uint8Array.of(1, 2)", "what Uint8Array() answers"],
      ["new Uint8Array([1, 2])", "new Uint8Array"],
    ]) {
      expect(said(`const HEAD = ${made};`)).toEqual([`HEAD: ${answers}`]);
    }
    // Bytes of a content that are written to by a request, however it is done: that they are is
    // said beside who made them.
    const filled = (how: string, by: string): void => {
      expect(
        said(
          `const SPARE = Buffer.from("spare"); export const f = (b: Uint8Array) => { ${how}; };`,
        ),
      ).toEqual(["SPARE: what Buffer() answers", `SPARE: is written to${by}`]);
    };
    filled("SPARE.set(b)", " by set");
    filled("SPARE.fill(b)", " by fill");
    filled("SPARE[0] = 1", "");
    filled("[SPARE[0]] = b", "");
    filled("({ one: SPARE[0], ...SPARE[1] } = b)", "");
    filled("for (SPARE[0] of b) {}", "");
    filled('SPARE.write("a")', " by write");
    filled("SPARE.writeUInt32BE(1)", " by writeUInt32BE");
    filled("SPARE.writeUint32BE(1)", " by writeUint32BE");
    filled("SPARE.writeUintBE(1, 0, 6)", " by writeUintBE");
    filled("SPARE.writeBigUint64LE(1n)", " by writeBigUint64LE");
    filled("file.read(SPARE, 0, 8, 0)", " by read");
    filled("file.read({ buffer: SPARE })", " by read");
    filled("file.readv([b, SPARE])", " by readv");
    filled("readSync(1, SPARE)", " by readSync");
    // A function of the source's own that goes by such a name is what it is written to be.
    for (const own of [
      "const read = async (file: string) => file;",
      "async function read(file: string) { return file; }",
    ]) {
      expect(
        said(`const FILE = z.string(); export const f = () => { ${own} return read(FILE); };`),
      ).toEqual(["FILE: what z() answers"]);
    }
    filled("SPARE.subarray(1).set(b)", " by set");
    filled("b.copy(SPARE)", " by copy");
    filled("randomFillSync(SPARE)", " by randomFillSync");
    filled('new TextEncoder().encodeInto("a", SPARE)', " by encodeInto");
    expect(said("const at = new Uint8Array(8); export const f = () => { at[0] += 1; };")).toEqual([
      "at: bytes made by their length, to be filled",
      "at: is written to",
    ]);
    expect(
      said("const A = z.object({}); export const f = () => { (A as Any).last = 1; };"),
    ).toEqual(["A: what z() answers", "A: is written to"]);
    expect(
      said(
        "class A { static readonly #spare = Buffer.alloc(8); static f(b: Uint8Array) { this.#spare.set(b); } }",
      ),
    ).toEqual([
      "A.spare: bytes made by their length, to be filled",
      "A.spare: is written to by set",
    ]);
    // An export of a module of ours that is written to is said; what another's gives is always.
    expect(said('const { by } = await import("./by.js"); by.set(1, 2);')).toEqual([
      "by: is written to by set",
      "by: done as the module is loaded",
    ]);
    expect(said('const { by } = await import("by"); const at = await f("./by.js");')).toEqual([
      "by: what was waited for as the module is loaded",
      "at: what was waited for as the module is loaded",
    ]);
    // What another module made is said where it is written to, and not what a call of it answers.
    expect(
      said('import { BY, all } from "./a.js"; export const f = (k: string) => { BY[k] = 1; };'),
    ).toEqual(["BY: is written to"]);
    expect(said('import * as a from "./a.js"; export const f = () => { a.seen.add(1); };')).toEqual(
      ["a: is written to by add"],
    );
    expect(
      said('import { open } from "./a.js"; export const f = () => open().set("a", 1);'),
    ).toEqual([]);
    expect(said("export function f() { globalThis.last = 1; }")).toEqual([
      "globalThis: is written to",
    ]);
    expect(said('import { types } from "pg"; types.setTypeParser(20, Number);')).toEqual([
      "types: done as the module is loaded",
      "a setting of the whole process: is changed",
    ]);
    // What keeps nothing.
    expect(
      said(`
        import { a } from "./a.js";
        const { b, c } = await import("./b.js");
        export const DAY_MS = 86_400_000;
        export const KINDS = ["a", "b"] as const;
        const SHOWN: ReadonlySet<string> = new Set(KINDS);
        const WORDS = /a/g;
        export const all = (text: string) => text.replaceAll(WORDS, "");
        export type A = { b: Map<string, string> };
        export * from "./c.js";
        export interface B { readonly b: string }
        export default function g() {}
        export class Cache { readonly #kept = new Map<string, string>(); }
        export function f() { const kept = new Map(); kept.set(1, 2); let n = 0; n += 1; return n; }
      `),
    ).toEqual([]);
  });
});
