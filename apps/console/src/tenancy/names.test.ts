import { describe, expect, it } from "vitest";
import { isReservedLabel } from "./names.js";

// Which addresses under the deployment's own name are kept from whoever was invited (ADR-0368):
// theirs is a page anybody may be sent to, at a host that ends as the deployment's does.

describe("a label an invitation makes no workspace at", () => {
  it("is one somebody would take for the deployment's own", () => {
    for (const label of ["www", "admin", "login", "signin", "sso", "support", "operator"]) {
      expect(isReservedLabel(label), label).toBe(true);
    }
  });

  it("is one that programs ask by themselves for how they are set up", () => {
    // A machine under the deployment's name takes its proxy, its mail server or its mail's
    // policy from whoever answers there.
    for (const label of ["wpad", "autodiscover", "autoconfig", "mta-sts", "smtp", "localhost"]) {
      expect(isReservedLabel(label), label).toBe(true);
    }
  });

  it("is one that shows as the letters of another script", () => {
    expect(isReservedLabel("xn--80ak6aa92e")).toBe(true);
  });

  it("is no other", () => {
    for (const label of ["acme", "wpad-club", "admins-garden", "north", "x"]) {
      expect(isReservedLabel(label), label).toBe(false);
    }
  });
});
