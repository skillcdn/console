import { describe, expect, it } from "vitest";
import { documentationAddress, documentationLine } from "./documentation.js";

describe("the documentation of the installed version (ADR-0294)", () => {
  it("is the repository's pack at the tag of the release", () => {
    expect(documentationAddress("0.7.4")).toBe(
      "https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@0.7.4:",
    );
  });

  it("is the pack as it is now for a version no release has", () => {
    // A tag is made by a release, and nothing else is numbered as one.
    expect(documentationAddress(undefined)).toBe("https://skillcdn.ai/gh/skillcdn/console");
    expect(documentationAddress("0.7.4-next.1")).toBe("https://skillcdn.ai/gh/skillcdn/console");
    expect(documentationAddress("0.7.4: ../x")).toBe("https://skillcdn.ai/gh/skillcdn/console");
  });

  it("names the package's own folder first, where its skills are shipped with it", () => {
    expect(documentationLine("0.7.4", "/opt/node_modules/@skillcdn/console/skills")).toBe(
      "The documentation of this version is in the package, /opt/node_modules/@skillcdn/console: docs/start.md, skills/, docs/specs/ and CHANGELOG.md; whole, a pack for an MCP client or skillcdn find: https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@0.7.4:\n",
    );
    // A folder said with the separators of Windows, and one that ends in one.
    expect(
      documentationLine("0.7.4", "C:\\npm\\node_modules\\@skillcdn\\console\\skills\\"),
    ).toContain("in the package, C:\\npm\\node_modules\\@skillcdn\\console: docs/start.md");
  });

  it("says the pack alone where the command was not told where its skills are", () => {
    expect(documentationLine("0.7.4", undefined)).toBe(
      "The documentation of this version is a pack for an MCP client or skillcdn find: https://skillcdn.ai/gh/skillcdn/console@@skillcdn/console@0.7.4:\n",
    );
  });
});
