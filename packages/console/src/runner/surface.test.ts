import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import * as z from "zod/mini";
import { agentSettingsSchema } from "../agent-settings.js";
import { expectRecorded, keysOf } from "../testing/surface.js";
import { runnerConfigSchema } from "./config.js";
import { deskFiles } from "./desk.js";
import { ownRunnerModules } from "./modules.js";

// An agent account's machine as the runner declares it, compared with its record in `surface/`:
// part of what a release keeps (docs/specs/stability.md, ADR-0340). A desk a release set up is
// run by the next: the account's settings at the console, the keys its `runner.json` may hold, the modules those keys name, the files
// a desk is written with, and the skills the package ships, which a desk's instructions and the
// help name.

/**
 * The drivers whose own ways stand outside the promise while their products are young
 * (docs/specs/stability.md, "What is not covered"): their names and the keys they are set with
 * are kept, and nothing more, so what a key of theirs takes is not recorded.
 */
const YOUNG_DRIVERS = ["claude-cloud", "codex-cloud"];
const ofYoungDrivers = (path: string): boolean => path.startsWith("cloud.");

/** The skills of the console's own, by their folders: the package is packed with them. */
function ownSkills(): string[] {
  return readdirSync(new URL("../../../../skills/", import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

describe("the surface of an agent account's machine", () => {
  it("holds no driver to be young that the package does not ship", () => {
    const names = ownRunnerModules({ user: "agent" }).drivers.names();
    expect(YOUNG_DRIVERS.filter((name) => !names.includes(name))).toEqual([]);
  });

  it("reads the keys of runner.json that are recorded, and ships the modules, the files and the skills that are", async () => {
    const modules = ownRunnerModules({ user: "agent" });
    const desk = deskFiles({
      agent: { name: "Mira", handle: "mira", title: null },
      console: { url: "https://console.example", workspace: "Example" },
    });
    await expectRecorded(
      "runner",
      [
        "An agent account's machine as the runner declares it (src/runner): the account's",
        "settings at the console and the keys of a desk's runner.json as their schemas take them,",
        "a key of a list's items under [], of a map under * and the map's own keys as <name>,",
        "with the words a key takes and the bounds of its value; the modules the package ships,",
        "which those keys and a setup name; the files a desk is written with; and the skills the",
        "package ships, by their names.",
      ],
      [
        ...[
          { of: "setting", schema: agentSettingsSchema },
          { of: "runner.json", schema: runnerConfigSchema },
        ].flatMap(({ of, schema }) => [
          ...keysOf(
            z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }),
            ofYoungDrivers,
          ).map((key) => `${of} ${key}`),
          "",
        ]),
        "# What a key under cloud takes is the two drivers' below, and stands outside the promise.",
        "",
        ...modules.drivers
          .names()
          .flatMap((name) => [
            `driver ${name}`,
            ...(YOUNG_DRIVERS.includes(name)
              ? [
                  "# outside the promise but for its name and its keys: how it calls the product and what it records",
                ]
              : []),
          ]),
        ...modules.wakeSources.names().map((name) => `wake source ${name}`),
        ...modules.services.names().map((name) => `service ${name}`),
        ...modules.boundaries.names().map((name) => `boundary ${name}`),
        "",
        ...[...desk.keys()].sort().map((file) => `desk ${file}`),
        "",
        ...ownSkills().map((name) => `skill ${name}`),
      ],
    );
  });
});
