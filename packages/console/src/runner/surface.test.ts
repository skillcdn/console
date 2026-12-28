import { readdirSync } from "node:fs";
import { describe, it } from "vitest";
import * as z from "zod/mini";
import { expectRecorded, keysOf } from "../testing/surface.js";
import { runnerConfigSchema } from "./config.js";
import { deskFiles } from "./desk.js";
import { ownRunnerModules } from "./modules.js";

// An agent account's machine as the runner declares it, compared with its record in `surface/`:
// part of what a release keeps (docs/specs/stability.md, ADR-0340). A desk a release set up is
// run by the next: the keys its `runner.json` may hold, the modules those keys name, the files
// a desk is written with, and the skills the package ships, which a desk's instructions and the
// help name.

/** The skills of the console's own, by their folders: the package is packed with them. */
function ownSkills(): string[] {
  return readdirSync(new URL("../../../../skills/", import.meta.url), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

describe("the surface of an agent account's machine", () => {
  it("reads the keys of runner.json that are recorded, and ships the modules, the files and the skills that are", async () => {
    const modules = ownRunnerModules({ user: "agent" });
    const desk = deskFiles({
      agent: { name: "Mira", handle: "mira", title: null },
      console: { url: "https://console.example", workspace: "Example" },
    });
    await expectRecorded(
      "runner",
      [
        "An agent account's machine as the runner declares it (src/runner): the keys of a",
        "desk's runner.json as its schema takes them, a key of a list's items under [] and of a",
        "map under *; the modules the package ships, which those keys and a setup name; the",
        "files a desk is written with; and the skills the package ships, by their names.",
      ],
      [
        ...keysOf(z.toJSONSchema(runnerConfigSchema, { io: "input", unrepresentable: "any" })).map(
          (key) => `runner.json ${key}`,
        ),
        "",
        ...modules.drivers.names().map((name) => `driver ${name}`),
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
