import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import type { PluginClient } from "../client.js";
import { performBridgeCall } from "../components/plugin-frame.js";
import {
  type Declared,
  declaredIn,
  expectRecorded,
  exportsOf,
  keysOf,
} from "../testing/surface.js";
import { WEEK_STARTS } from "../vocabulary.js";
import { arg } from "./args.js";
import {
  BRIDGE_EVENT_KINDS,
  BRIDGE_METHODS,
  type BridgeMethod,
  PLUGIN_BRIDGE_VERSION,
} from "./bridge.js";
import { PLUGIN_CAPABILITIES, PLUGIN_CAPABILITY_PREFIXES } from "./capabilities.js";
import { definePlugin } from "./define.js";
import { PLUGIN_API_MAJORS, pluginManifestSchema } from "./manifest.js";
import { CONSOLE_REFUSALS, PLUGIN_OWN_REFUSAL_STATUS, PLUGIN_REFUSALS } from "./refusals.js";
import { createTestContext } from "./testing.js";

// The contract of a plugin as the package declares it, compared with its record in `surface/`:
// part of what a release keeps (docs/specs/stability.md, ADR-0340). A plugin that ran on a
// release runs on the next: the keys its manifest may hold, the capabilities it may ask for, the
// parts its server module is made of, and what its frame may ask of the page.

/** What the context a test makes in memory has beside a plugin's own (`TestContext`). */
const OF_THE_TEST = ["emitted", "logged", "all", "as"];
const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
/** The members of an object a call is handed, one a line by its path, those of its objects within it. */
const membersOf = (value: unknown, path: string): string[] =>
  isPlain(value)
    ? Object.entries(value).flatMap(([name, member]) => [
        `${path}.${name}${typeof member === "function" ? "()" : ""}`,
        ...membersOf(member, `${path}.${name}`),
      ])
    : [];

/**
 * The messages of the bridge that go one way, by the word each is told by (`t`), with their
 * members. A frame is built on one release and runs in the page of another, so both sides read
 * the members the other sends.
 */
const messagesOf = (bridge: Declared, type: string, way: string, reader: "console" | "other") =>
  bridge.of(type).flatMap((name) => {
    const word = bridge
      .members(name, "", reader)
      .map((line) => /^t = "(\w+)"$/.exec(line)?.[1])
      .find((found) => found !== undefined);
    const said = `${way} ${word}`;
    return [
      said,
      ...bridge
        .members(name, `${said}.`, reader)
        .filter((line) => !/^\S+ \S+ \S+ \w+\.[vt](?: |$)/.test(line)),
    ];
  });

/** A value for each param a frame gives with a call, of any method. */
const PARAMS: Readonly<Record<string, unknown>> = {
  name: "greeting",
  args: {},
  collection: "greetings",
  where: {},
  order: "at",
  limit: 1,
  after: "cursor",
  q: "words",
  project: "website",
  id: "record",
  version: 1,
  type: "text/plain",
  bytes: new ArrayBuffer(1),
};

/**
 * What the page reads of the params of a call, and what it puts into an answer of its own, by
 * asking it with everything and then without each: `performBridgeCall` reads them one by one, and
 * no schema says them. What it hands on as the console answered it is the REST API's.
 */
async function callOf(method: BridgeMethod): Promise<string[]> {
  const handedOn = {};
  const bytes = new Uint8Array(1);
  const client = {
    command: async () => handedOn,
    query: async () => handedOn,
    records: async () => handedOn,
    record: async () => handedOn,
    recordVersions: async () => ({ items: handedOn }),
    readFile: async () => ({ name: "a.txt", contentType: "text/plain", bytes }),
    personPicture: async () => ({ contentType: "image/png", bytes }),
    upload: async () => ({ handle: "handle" }),
  } as unknown as PluginClient;
  const ask = async (left?: string) => {
    const read = new Set<string>();
    const params = new Proxy(PARAMS, {
      get: (all, name) => {
        read.add(String(name));
        return name === left ? undefined : all[String(name)];
      },
    });
    const call = { v: PLUGIN_BRIDGE_VERSION, t: "call", id: "1", method, params } as const;
    const { value } = await performBridgeCall(client, undefined, call);
    return { read, answered: value === handedOn ? [] : Object.keys(value as object) };
  };
  const { read, answered } = await ask();
  const at = `bridge method ${method}`;
  const lines = [at, `${at} params`];
  for (const name of read) {
    const needed = await ask(name).then(
      () => false,
      () => true,
    );
    lines.push(`${at} params.${name}${needed ? " (required)" : ""}`);
  }
  return [...lines, ...answered.map((name) => `${at} answers ${name}`)];
}

/** The entry points the page keeps: the API's, and a plugin's with those under it. */
const KEPT_ENTRY = /^\.\/(?:api|plugin(?:\/.+)?)$/;

describe("the surface of a plugin", () => {
  it("exports at the entry points a release keeps the names that are recorded", async () => {
    const manifest = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    ) as { readonly exports: Readonly<Record<string, string | { readonly default: string }>> };
    const lines: string[] = [];
    for (const [entry, target] of Object.entries(manifest.exports)) {
      if (!KEPT_ENTRY.test(entry) || typeof target === "string") {
        continue;
      }
      const source = target.default.replace("./dist/", "../").replace(/\.js$/, ".ts");
      const names = await exportsOf(new URL(source, import.meta.url));
      // What the source is read to export is what the module exports as it runs.
      const module = (await import(new URL(source, import.meta.url).href)) as object;
      expect(
        names.filter((name) => !name.startsWith("type ")),
        entry,
      ).toEqual(Object.keys(module).sort());
      lines.push(`entry ${entry}`, ...names.map((name) => `${entry} ${name}`), "");
    }
    // Fewer, and the manifest is not read as it is written.
    expect(lines.filter((line) => line.startsWith("entry "))).toHaveLength(6);
    await expectRecorded(
      "exports",
      [
        "What a program imports of the package and a release keeps (package.json, exports): the",
        "entry points @skillcdn/console/api and @skillcdn/console/plugin with those under it,",
        "and the names each exports, a type marked as one. The other entry points change in any",
        "release and are not written here.",
      ],
      lines.slice(0, -1),
    );
  });

  it("takes the manifest's keys, the capabilities, the parts, the context and the bridge that are recorded, and refuses as recorded", async () => {
    const context = createTestContext();
    const { caller: _caller, ...rest } = context;
    const own = Object.fromEntries(
      Object.entries(rest).filter(([name]) => !OF_THE_TEST.includes(name)),
    );
    const members = [
      "ctx.caller",
      ...membersOf(own, "ctx"),
      ...membersOf(context.records("tickets"), "ctx.records()"),
    ].sort();
    // Fewer, and the context is not read as it is built.
    expect(members.length).toBeGreaterThan(60);
    // What define.ts takes of a neighbour: a schema, which any library may have made, and the
    // arguments by their names, whose own keys are read of args.ts below.
    const define = await declaredIn(new URL("./define.ts", import.meta.url), {
      ArgDefinitions: "is a map",
      RecordSchema: "is an object",
    });
    const handed = await declaredIn(new URL("./context.ts", import.meta.url));
    const args = await declaredIn(new URL("./args.ts", import.meta.url));
    // The kinds of event a frame asked for and the sizes its manifest declared come back to it:
    // one more is told to nobody who did not name it, and each is a line of its own elsewhere.
    const bridge = await declaredIn(new URL("./bridge.ts", import.meta.url), {
      BridgeEventKind: "is a text",
      PluginWidgetSizeName: "is a text",
      WeekStart: WEEK_STARTS,
    });
    const within = [
      ...Object.keys(arg).map((definer) => `arg.${definer}()`),
      ...define.members("CollectionInput", "collections[].", "console"),
      ...["commands.*", "queries.*"].flatMap((at) =>
        args.members("ArgDescription", `${at}.args.*.`, "console"),
      ),
      ...define.members("CommandInput", "commands.*.", "console"),
      ...define.members("CommandResult", "commands.*.run().", "console"),
      ...define.members("QueryInput", "queries.*.", "console"),
      // A query may answer a file in place of what it likes: where it does, all of one.
      ...define
        .members("QueryFile", "queries.*.run().", "console")
        .map((line) => line.replace(/\.file \(required\)$/, ".file")),
      ...define.members("EndpointInput", "endpoints.*.", "console"),
      ...handed.members("EndpointRequest", "endpoints.*.run(request).", "other"),
      ...handed.members("EndpointResponse", "endpoints.*.run().", "console"),
      ...handed.members("PluginHookEvent", "on.*(event).", "other"),
      ...define.members("JobDefinition", "jobs.*.", "console"),
      ...define.members("UpgradeDefinition", "upgrades[].", "console"),
      ...define.members("ApiDefinition", "api.*.", "console"),
    ].map((line) => `definePlugin ${line}`);
    const calls = await Promise.all([...BRIDGE_METHODS].sort().map(callOf));
    await expectRecorded(
      "plugin",
      [
        "The contract of a plugin as the package declares it (src/plugin): the keys of",
        "console-plugin.json as its schema takes them, a key of a list's items under [], of a map",
        "under * and the map's own keys as <name>, with the words a key takes and the bounds of",
        "its value; the capabilities a manifest may ask for, those with a parameter by their",
        "prefix; the majors of pluginApi this console serves; the parts definePlugin takes, with",
        "the keys within each, what its function is handed and what it answers; the members of",
        "the ctx a call is handed, and those of a collection's records; what a frame may ask of",
        "the page over the bridge, with the params the page reads and what it answers of its own,",
        "and the messages of the bridge each way with their members; and what a call on a plugin",
        "is refused with, by code and status.",
      ],
      [
        ...keysOf(
          z.toJSONSchema(pluginManifestSchema, { io: "input", unrepresentable: "any" }),
        ).map((key) => `console-plugin.json ${key}`),
        "",
        ...[...PLUGIN_CAPABILITIES].sort().map((capability) => `capability ${capability}`),
        ...PLUGIN_CAPABILITY_PREFIXES.map((prefix) => `capability ${prefix}<name>`),
        "",
        ...PLUGIN_API_MAJORS.map((major) => `pluginApi ${major}`),
        ...Object.keys(definePlugin({}))
          .filter((part) => part !== "pluginApi")
          .sort()
          .map((part) => `definePlugin ${part}`),
        ...[...new Set(within)].sort(),
        "",
        ...members,
        "",
        `bridge version ${PLUGIN_BRIDGE_VERSION}`,
        ...calls.flat(),
        ...[...BRIDGE_EVENT_KINDS].sort().map((kind) => `bridge event ${kind}`),
        ...messagesOf(bridge, "BridgeToPage", "bridge to page", "console"),
        ...messagesOf(bridge, "BridgeToFrame", "bridge to frame", "other"),
        "",
        ...Object.entries({ ...PLUGIN_REFUSALS, ...CONSOLE_REFUSALS })
          .map(([code, status]) => `refusal ${code} ${status}`)
          .sort(),
        `refusal plugin.<key>.<code> ${PLUGIN_OWN_REFUSAL_STATUS}`,
      ],
    );
  });
});
