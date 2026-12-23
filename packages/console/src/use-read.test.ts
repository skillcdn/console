import { describe, expect, it } from "vitest";
import { ApiError } from "./client.js";
import { goneFor } from "./use-read.js";

describe("something a page shows, once a later read of it failed", () => {
  it.each([
    [404, "not_found", "is not there"],
    [403, "auth.forbidden", "is no more the reader's to see"],
  ])("goes from the page where the console says by a %d %s that it %s", (status, code) => {
    expect(goneFor(new ApiError(status, code, "Refused."))).toBe(true);
  });

  it.each([
    // The session ended elsewhere: what a person was typing beside it is theirs to copy.
    ["nobody is signed in any more", new ApiError(401, "auth.required", "Sign in.")],
    ["the console is restarting", new ApiError(503, "unavailable", "Not now.")],
    ["the console could not be reached", new TypeError("offline")],
  ])("stays as it was where %s", (_, failure) => {
    expect(goneFor(failure)).toBe(false);
  });
});
