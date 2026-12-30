import { DrizzleQueryError } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ClusterRefusal, holdingRole, refusalFrom } from "./cluster.js";

// What a statement that makes or closes something at the server is refused with (ADR-0364): the
// server's own code and words, and nothing of the statement, one of which carries what the
// server keeps of a workspace's password.

const VERIFIER =
  "SCRAM-SHA-256$4096:c2FsdHNhbHRzYWx0$c3RvcmVka2V5c3RvcmVka2V5:c2VydmVya2V5c2VydmVya2V5";
const STATEMENT = `create role "cw_0123456789abcdef" with login password '${VERIFIER}'`;

/** Everything an error carries that a log would write: its own fields, its message and its stack. */
const written = (error: unknown): string =>
  JSON.stringify(error, Object.getOwnPropertyNames(error instanceof Error ? error : {}));

describe("what the server refused a statement with", () => {
  it("is the server's code and words, with nothing of the statement the ORM's error quotes", () => {
    const driver = Object.assign(new Error("permission denied to create role"), { code: "42501" });
    const thrown = new DrizzleQueryError(STATEMENT, [], driver);
    // What is being hidden is there to hide.
    expect(written(thrown)).toContain(VERIFIER);
    const refusal = refusalFrom("the workspace's role could not be made", thrown, VERIFIER);
    expect(refusal).toBeInstanceOf(ClusterRefusal);
    expect(refusal.sqlState).toBe("42501");
    expect(refusal.message).toBe(
      "the workspace's role could not be made: the database answered 42501, permission denied to create role",
    );
    expect(refusal.cause).toBeUndefined();
    expect(written(refusal)).not.toMatch(/SCRAM|cw_0123456789abcdef|create role "/);
  });

  it("says nothing of an ORM's error with nothing beneath it, whose message is the statement", () => {
    const refusal = refusalFrom(
      "the workspace's role could not be made",
      new DrizzleQueryError(STATEMENT, []),
      VERIFIER,
    );
    expect(refusal.message).toBe(
      "the workspace's role could not be made: the database answered without a code",
    );
    expect(written(refusal)).not.toMatch(/SCRAM|cw_0123456789abcdef/);
  });

  it("claims no answer of a database that gave none: what the driver says of it is said alone", () => {
    const refusal = refusalFrom(
      "the workspace's role could not be given its schema",
      new Error("timeout expired"),
    );
    expect(refusal.sqlState).toBeUndefined();
    expect(refusal.message).toBe(
      "the workspace's role could not be given its schema: timeout expired",
    );
  });

  it("hides what the server keeps of a password where the server's own words quote it, and keeps them short", () => {
    const driver = Object.assign(
      new Error(`syntax error at or near "'${VERIFIER}'" ${"and so on ".repeat(60)}`),
      { code: "42601" },
    );
    const refusal = refusalFrom(
      "the workspace's role could not be changed",
      new DrizzleQueryError(STATEMENT, [], driver),
      VERIFIER,
    );
    expect(refusal.sqlState).toBe("42601");
    expect(refusal.message).toContain(`syntax error at or near "'[password]'"`);
    expect(refusal.message).not.toContain("SCRAM");
    expect(refusal.message.length).toBeLessThan(400);
  });

  it("is a refusal already said, as it was said", () => {
    const said = new ClusterRefusal("the workspace's role could not be made", "42501", "no");
    expect(refusalFrom("another thing", said)).toBe(said);
  });
});

describe("who keeps a role from being shut", () => {
  it("is its own sessions, a transaction it prepared and left, or somebody else", () => {
    expect(
      holdingRole(
        [
          { pid: 41, database: "postgres" },
          { pid: 42, database: "a\nb" },
          { pid: 43, database: null },
        ],
        true,
      ),
    ).toBe(
      'its own sessions come back as often as they are ended, by process and database: 41 in "postgres", 42 in "a b", 43 in no database',
    );
    expect(holdingRole([], true)).toBe(
      "a transaction it prepared to be ended later holds it; mend it, as a superuser, with: rollback prepared '<gid>', connected to the database it was prepared in: select gid, owner, database from pg_prepared_xacts says both",
    );
    expect(holdingRole([], false)).toBe(
      "somebody at the server holds it by a change of it that has not ended",
    );
  });
});
