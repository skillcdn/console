import { describe, it } from "vitest";
import * as z from "zod/mini";
import { expectRecorded, keysOf } from "../testing/surface.js";
import { BRIDGE_EVENT_KINDS, BRIDGE_METHODS, PLUGIN_BRIDGE_VERSION } from "./bridge.js";
import { PLUGIN_CAPABILITIES, PLUGIN_CAPABILITY_PREFIXES } from "./capabilities.js";
import { definePlugin } from "./define.js";
import { PLUGIN_API_MAJORS, pluginManifestSchema } from "./manifest.js";
import { CONSOLE_REFUSALS, PLUGIN_OWN_REFUSAL_STATUS, PLUGIN_REFUSALS } from "./refusals.js";

// The contract of a plugin as the package declares it, compared with its record in `surface/`:
// part of what a release keeps (docs/specs/stability.md, ADR-0340). A plugin that ran on a
// release runs on the next: the keys its manifest may hold, the capabilities it may ask for, the
// parts its server module is made of, and what its frame may ask of the page.

describe("the surface of a plugin", () => {
  it("takes the manifest's keys, the capabilities, the parts and the bridge that are recorded, and refuses as recorded", async () => {
    await expectRecorded(
      "plugin",
      [
        "The contract of a plugin as the package declares it (src/plugin): the keys of",
        "console-plugin.json as its schema takes them, a key of a list's items under [] and of a",
        "map under *; the capabilities a manifest may ask for, those with a parameter by their",
        "prefix; the majors of pluginApi this console serves; the parts definePlugin takes; what",
        "a frame may ask of the page over the bridge; and what a call on a plugin is refused",
        "with, by code and status.",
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
