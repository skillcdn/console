import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { expectRecorded, exportsOf, keysOf } from "../testing/surface.js";
import { BRIDGE_EVENT_KINDS, BRIDGE_METHODS, PLUGIN_BRIDGE_VERSION } from "./bridge.js";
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
    await expectRecorded(
      "plugin",
      [
        "The contract of a plugin as the package declares it (src/plugin): the keys of",
        "console-plugin.json as its schema takes them, a key of a list's items under [], of a map",
        "under * and the map's own keys as <name>, with the words a key takes and the bounds of",
        "its value; the capabilities a manifest may ask for, those with a parameter by their",
        "prefix; the majors of pluginApi this console serves; the parts definePlugin takes; the",
        "members of the ctx a call is handed, and those of a collection's records; what a frame",
        "may ask of the page over the bridge; and what a call on a plugin is refused with, by",
        "code and status.",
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
        "",
        ...members,
        "",
        `bridge version ${PLUGIN_BRIDGE_VERSION}`,
        ...[...BRIDGE_METHODS].sort().map((method) => `bridge method ${method}`),
        ...[...BRIDGE_EVENT_KINDS].sort().map((kind) => `bridge event ${kind}`),
        "",
        ...Object.entries({ ...PLUGIN_REFUSALS, ...CONSOLE_REFUSALS })
          .map(([code, status]) => `refusal ${code} ${status}`)
          .sort(),
        `refusal plugin.<key>.<code> ${PLUGIN_OWN_REFUSAL_STATUS}`,
      ],
    );
  });
});
