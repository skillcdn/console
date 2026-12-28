import { describe, expect, it } from "vitest";
import { workspaceDatabaseUrl } from "./keys.js";

// The address of a workspace's database (ADR-0364), made from the control database's: the same
// server, signed in as the workspace's own role and never, by anything the address carried, as
// the control database's.

const NAME = "cw_0123456789abcdef";
const PASSWORD = "a-password_drawn-At-random-0123456789";

describe("the address of a workspace's database", () => {
  it("is the control database's, with the workspace's database, role and password in place of its own", () => {
    expect(
      workspaceDatabaseUrl(
        "postgres://control:not-a-real-password@db.internal:5432/control",
        NAME,
        PASSWORD,
      ),
    ).toBe(`postgres://${NAME}:${PASSWORD}@db.internal:5432/${NAME}`);
    // What says how to reach the server stays; an address in brackets is a host as any other.
    expect(
      workspaceDatabaseUrl(
        "postgresql://control:not-a-real-password@[::1]/control?sslmode=require",
        NAME,
        PASSWORD,
      ),
    ).toBe(`postgresql://${NAME}:${PASSWORD}@[::1]/${NAME}?sslmode=require`);
  });

  it("carries no user and no password among its parameters, which the driver would sign in with instead", () => {
    const address = new URL(
      workspaceDatabaseUrl(
        "postgres://control:not-a-real-password@db.internal/control?user=control&password=not-a-real-password&sslmode=require",
        NAME,
        PASSWORD,
      ),
    );
    expect([...address.searchParams.keys()]).toEqual(["sslmode"]);
    expect(address.username).toBe(NAME);
    expect(address.password).toBe(PASSWORD);
    expect(address.href).not.toContain("not-a-real-password");
  });

  it("is made of no address whose user or password would not take, and says nothing of the address", () => {
    for (const control of [
      // A host among the parameters: the driver reads it, a URL has nobody to sign in as.
      "postgresql:///control?host=db.internal&user=control&password=not-a-real-password",
      "postgres://control:not-a-real-password@/control?host=/var/run/postgresql",
      // A host among the parameters beside the one before them: the driver goes to that one.
      "postgres://control:not-a-real-password@db.internal/control?host=db2.internal",
      // Several hosts, with their ports and without.
      "postgres://control:not-a-real-password@db1.internal:5432,db2.internal:5432/control",
      "postgres://control:not-a-real-password@db1.internal,db2.internal/control",
      "not an address",
    ]) {
      let thrown: unknown;
      try {
        workspaceDatabaseUrl(control, NAME, PASSWORD);
      } catch (error) {
        thrown = error;
      }
      expect(thrown, control).toBeInstanceOf(TypeError);
      // Node's own error for an address it does not read carries the address, password and all.
      expect(JSON.stringify(thrown, Object.getOwnPropertyNames(thrown ?? {})), control).not.toMatch(
        /not-a-real-password|db\.internal|db[12]/,
      );
    }
  });
});
