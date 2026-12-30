import { describe, expect, it } from "vitest";
import type { AuthConfig } from "../config/config.js";
import { offeredBy, unofferedAt, unofferedSaid } from "./offered.js";

// A login nobody could sign in with here is refused before anybody waits for whoever has it.

const github = { clientId: "client" } as NonNullable<AuthConfig["github"]>;
const google = { clientId: "client" } as NonNullable<AuthConfig["google"]>;

describe("the providers people sign in through", () => {
  it("are the ones configured, and a login at another is said with what there is", () => {
    const alone = { github, google: undefined };
    expect(offeredBy(alone)).toEqual(["gh"]);
    expect(unofferedSaid(alone, "ada")).toBeUndefined();
    expect(unofferedSaid(alone, "ada@example.com")).toMatch(/at the git host alone here/);
    const other = { github: undefined, google };
    expect(offeredBy(other)).toEqual(["google"]);
    expect(unofferedSaid(other, "ada@example.com")).toBeUndefined();
    expect(unofferedSaid(other, "ada")).toMatch(/with Google alone here/);
    const both = { github, google };
    expect(offeredBy(both)).toEqual(["gh", "google"]);
    expect([unofferedSaid(both, "ada"), unofferedSaid(both, "ada@example.com")]).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("are none where nobody signs in, and refuse nobody then", () => {
    expect(offeredBy(undefined)).toEqual([]);
    expect(unofferedAt([], "ada")).toBeUndefined();
  });
});
