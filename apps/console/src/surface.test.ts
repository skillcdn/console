import { describe, expect, it } from "vitest";
import { environmentNames } from "./config/config.js";
import { IMAGE_EXIT, ROLES } from "./roles.js";
import { expectRecorded } from "./testing/surface.js";

// The image as it declares itself, compared with its record in `surface/`: part of what a
// release keeps (docs/specs/stability.md, ADR-0340). An installation that ran a release runs
// the next with the settings it has: the roles, what a role exits with, and the variables.

describe("the surface of the image", () => {
  it("runs the roles, exits with the codes and reads the variables that are recorded", async () => {
    const variables = environmentNames();
    // Fewer, and the schema is not read as it is written.
    expect(variables.length).toBeGreaterThan(40);
    await expectRecorded(
      "image",
      [
        "The image as it declares itself (src/roles.ts, src/config/config.ts): the roles its",
        "first word selects, what a role exits with beside 0, and every variable it reads of the",
        "environment, with whether it starts without one and whether one may arrive as a file",
        "(NAME_FILE). A variable not listed is not read.",
      ],
      [
        ...ROLES.map((role) => `role ${role}`),
        "",
        ...Object.entries(IMAGE_EXIT).map(([name, code]) => `exits ${code} (${name})`),
        "",
        ...variables
          .map(
            ({ name, required, file }) =>
              `${name}${required ? " (required)" : ""}${file ? `, or ${name}_FILE` : ""}`,
          )
          .sort(),
      ],
    );
  });
});
