import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { createControlDatabase } from "../db/control/client.js";
import {
  type ControlServer,
  type DatabaseRights,
  type RoleRights,
  refusalFrom,
} from "../db/control/cluster.js";
import type { AtADoor } from "../db/control/doors.js";
import { findWorkspaceRow } from "../db/control/workspaces.js";
import {
  amissLine,
  databaseAmiss,
  doorAmiss,
  lentAmiss,
  notLetIn,
  roleAmiss,
  serverRefusal,
  whoStands,
  wordsOf,
} from "./provision.js";

// What a server and the control database's role on it must be before anything is made there
// (ADR-0364), from what the catalogue says of them.

const server: ControlServer = {
  version: 180_007,
  database: "console_control",
  user: "console_control",
  superuser: false,
  createdb: true,
  createrole: true,
  replication: false,
  bypassrls: false,
  superusers: [],
  ways: [],
  predefined: [],
};

describe("a server a workspace is made at", () => {
  it("is PostgreSQL 16 or later, under a role that may make roles and databases", () => {
    expect(serverRefusal(server)).toBeUndefined();
    expect(serverRefusal({ ...server, version: 160_000 })).toBeUndefined();
  });

  it("is none older than 16, where a role that may make roles may give itself any role", () => {
    for (const version of [159_999, 150_012, 90_624]) {
      expect(serverRefusal({ ...server, version })).toBe(
        "the server is older than PostgreSQL 16, and the console's schema needs 18: before 16 a role that may make roles, as the control database's must, may give itself any role of the server",
      );
    }
  });

  it("is none whose role is a superuser, whatever else it may", () => {
    for (const rights of [{}, { createdb: false }, { createrole: false }]) {
      expect(serverRefusal({ ...server, ...rights, superuser: true })).toBe(
        `the control database's role is a superuser, and what every process of the console holds would be the whole server's: have it sign in as a role that may make roles and databases and no more, which a superuser makes: create role <name> login createrole createdb password '<password>'; alter database "console_control" owner to <name>`,
      );
    }
  });

  it("is none whose role may become a superuser, and one whose role holds what the check only says", () => {
    expect(
      serverRefusal({
        ...server,
        superusers: ["root", 'odd"name'],
        ways: [
          { role: "root", member: "console_control", by: "postgres" },
          { role: 'odd"name', member: "console_control", by: "root" },
        ],
      }),
    ).toBe(
      `the control database's role may become a superuser ("root", "odd\\"name"), and what every process of the console holds would be the whole server's: have a superuser take back one membership of each way there: revoke "root" from "console_control" granted by "postgres"; revoke "odd""name" from "console_control" granted by "root"`,
    );
    expect(
      serverRefusal({ ...server, replication: true, bypassrls: true, predefined: ["pg_monitor"] }),
    ).toBeUndefined();
  });

  it("is none whose role may not make roles, or databases, and says which", () => {
    const said = (lacks: string): string =>
      `the control database's role may not make ${lacks}: have a superuser run: alter role "console_control" createdb createrole`;
    expect(serverRefusal({ ...server, createdb: false })).toBe(said("databases"));
    expect(serverRefusal({ ...server, createrole: false })).toBe(said("roles"));
    expect(serverRefusal({ ...server, createdb: false, createrole: false })).toBe(
      said("roles and databases"),
    );
  });
});

describe("a line of what does not hold", () => {
  const role: RoleRights = {
    name: "cw_00000000000000aa",
    superuser: false,
    createdb: false,
    createrole: false,
    replication: false,
    bypassrls: false,
    canLogin: true,
    connectionLimit: 30,
    memberOf: [],
    reaches: [],
    setBy: [],
    administeredBy: [],
    given: [{ role: "cw_00000000000000aa", member: "console_control", by: "postgres" }],
  };
  const database: DatabaseRights = {
    name: "cw_00000000000000aa",
    owner: "console_control",
    allowsConnections: true,
    template: false,
    publicConnects: false,
    ownRoleGrants: false,
    halfDropped: false,
  };
  const [own] = role.given;
  if (own === undefined) {
    throw new Error("nobody administers the fixture's role");
  }

  it("takes back the memberships it names, with what was passed on, and leaves the control database's role its own", () => {
    expect(roleAmiss(role, 30)).toEqual([]);
    const helper = { role: "helper", member: role.name, by: "postgres" };
    expect(
      roleAmiss({ ...role, memberOf: ["helper"], given: [own, helper] }, 30).map(amissLine),
    ).toEqual([
      `its role is a member of "helper"; mend it with: revoke "helper" from "${role.name}" granted by "postgres" cascade`,
    ]);
    const lets = { role: role.name, member: "helper", by: "postgres" };
    const beside = { role: role.name, member: "watcher", by: "postgres" };
    for (const acts of [{ setBy: ["helper"] }, { administeredBy: ["helper"] }]) {
      expect(
        roleAmiss({ ...role, ...acts, given: [own, lets, beside] }, 30).map(amissLine),
      ).toEqual([
        `other roles may act as its role: "helper"; mend it with: revoke "${role.name}" from "helper" granted by "postgres" cascade`,
      ]);
    }
  });

  it("hands a database on in one transaction, by a superuser where it is another role's", () => {
    const name = `"${role.name}"`;
    const handedOn = `alter database ${name} owner to "console_control"; grant connect, create, temporary on database ${name} to ${name}`;
    const then = `then, connected to ${name}, with: grant usage, create on schema public to ${name}`;
    expect(databaseAmiss(database, "console_control")).toEqual([]);
    expect(
      databaseAmiss({ ...database, owner: "helper" }, "console_control").map(amissLine),
    ).toEqual([
      `its database belongs to the role "helper", not to the control database's; mend it, as a superuser, with: begin; ${handedOn}; commit; ${then}`,
    ]);
    expect(
      databaseAmiss({ ...database, owner: role.name }, "console_control").map(amissLine),
    ).toEqual([
      `its database belongs to its own role, which may let anyone in; mend it, as the control database's role, with: begin; grant ${name} to current_user with inherit true, set true; ${handedOn}; revoke ${name} from current_user; commit; ${then}`,
    ]);
  });

  it("says who stands at a door as whose role it is, and what waits behind", () => {
    const acme = { slug: "acme", databaseName: role.name };
    const globex = { slug: "globex", databaseName: `cw_${"b".repeat(16)}` };
    const rows = [acme, globex];
    const door: AtADoor = {
      role: role.name,
      id: 16_412,
      databases: [role.name, globex.databaseName, "template0"],
      pids: [41, 42],
      endedBy: "administrator",
    };
    const line = (over: Partial<AtADoor>, of = rows): string => {
      const at = { ...door, ...over };
      return amissLine(doorAmiss(at, whoStands(at, of), of));
    };
    const ended =
      "select pg_terminate_backend(pid) from pg_stat_activity where usesysid = 16412 and pid in (41, 42)";
    const lends = (name: string): string =>
      `the control database's role, with: begin; grant "${name}" to current_user with inherit true, set false; ${ended}; revoke "${name}" from current_user; commit`;
    const waits = (databases: string): string =>
      `holds or waits for a lock on ${databases}, and whoever connects there may wait for as long as it does, and so may whoever makes a workspace; mend it, as`;
    const own = waits(`its own database, "${globex.databaseName}" (globex), "template0"`);
    expect(line({})).toBe(`the role "${role.name}" of acme ${own} ${lends(role.name)}`);
    const plugin = `${role.name}_p_club`;
    expect(line({ role: plugin })).toBe(`the role "${plugin}" of acme ${own} ${lends(plugin)}`);
    // One that stayed of a workspace that is gone, and another deployment's: the name is alike.
    expect(line({}, [globex])).toBe(
      `the role "${role.name}" of a workspace that is gone ${own} ${lends(role.name)}`,
    );
    expect(line({ endedBy: "superuser" }, [globex])).toBe(
      `somebody at the server, the role "${role.name}", ${own} a superuser, with: ${ended}`,
    );
    // Whatever it is called, by whoever may end it.
    const theirs = waits(`"${role.name}" (acme), "${globex.databaseName}" (globex), "template0"`);
    for (const [called, said] of [
      ["reports", "reports"],
      [`o'hara "x"`, `o'hara ""x""`],
    ] as const) {
      const who = `somebody at the server, the role "${said}",`;
      expect(line({ role: called, endedBy: "superuser" })).toBe(
        `${who} ${theirs} a superuser, with: ${ended}`,
      );
      expect(line({ role: called, endedBy: "asker" })).toBe(
        `${who} ${theirs} the control database's role, with: ${ended}`,
      );
      expect(line({ role: called })).toBe(`${who} ${theirs} ${lends(said)}`);
    }
    // A role that was dropped while its session went on, and what outlives a session.
    expect(line({ role: undefined, endedBy: "superuser" })).toBe(
      `somebody at the server, a role that is gone (16412), ${theirs} a superuser, with: ${ended}`,
    );
    expect(line({ role: undefined, id: 0, pids: [], endedBy: "superuser" })).toBe(
      `somebody at the server, in a transaction prepared to be ended later, ${theirs} a superuser, with: rollback prepared '<gid>', connected to the database it was prepared in: select gid, owner, database from pg_prepared_xacts says both`,
    );
    expect(line({ databases: ["postgres"] })).not.toContain("makes a workspace");
    expect(line({ databases: ["a", "b", "c", "d", "e", "f", "g"] })).toContain(
      'a lock on "a", "b", "c", "d", "e" and 2 more, and',
    );
  });

  it("says why a role is not let in by the server's own word, and of the password only where that was it", () => {
    /** As the ORM throws it: its own error quotes the statement, and the driver's is beneath it. */
    const failed = (cause: Error): Error =>
      Object.assign(new Error("Failed query: select 1", { cause }), { query: "select 1" });
    const refusal = (code: string, words: string): Error =>
      failed(Object.assign(new Error(words), { code }));
    expect(notLetIn(refusal("28P01", 'password authentication failed for user "cw_a"'))).toBe(
      'its role is not let in to its database with what the control database keeps: 28P01, password authentication failed for user "cw_a"',
    );
    expect(notLetIn(refusal("53300", 'too many connections for role "cw_a"'))).toBe(
      'its role is not let in to its database: 53300, too many connections for role "cw_a"',
    );
    expect(notLetIn(refusal("ECONNREFUSED", "connect ECONNREFUSED 127.0.0.1:5432"))).toBe(
      "its role is not let in to its database: ECONNREFUSED, connect ECONNREFUSED 127.0.0.1:5432",
    );
    // What the pool says where nothing was answered: no code, and so no reason of the server's.
    for (const words of [
      "Connection terminated due to connection timeout",
      "timeout exceeded when trying to connect",
    ]) {
      expect(notLetIn(failed(new Error(words)))).toBe(
        `its database did not let its role in within 15 s, and nobody is seen to stand at its door: ${words}`,
      );
    }
  });

  it("takes back what the control database's role was lent, and never its administering the role", () => {
    const lent = {
      role: role.name,
      member: "console_control",
      by: "console_control",
      admin: false,
      inherit: true,
      set: false,
    };
    const holds = `the control database's role holds what its role "${role.name}" holds, or may become it: it administers that role, and is lent the rest only for as long as a mend runs; mend it with: `;
    const line = (over: Partial<typeof lent>): string =>
      amissLine(lentAmiss({ ...lent, ...over }, "its role"));
    const from = `"${role.name}" from "console_control" granted by`;
    expect(line({})).toBe(`${holds}revoke ${from} "console_control"`);
    expect(line({ by: "postgres", admin: true })).toBe(
      `${holds}revoke inherit option for ${from} "postgres"`,
    );
    expect(line({ by: "postgres", admin: true, set: true })).toBe(
      `${holds}revoke inherit option for ${from} "postgres"; revoke set option for ${from} "postgres"`,
    );
    // A workspace's role goes on holding what its plugin's holds.
    const leave = `${role.name}_p_leave`;
    expect(
      amissLine(
        lentAmiss({ ...lent, role: leave, member: role.name, set: true }, "its plugin's role"),
      ),
    ).toMatch(
      `; mend it with: revoke set option for "${leave}" from "${role.name}" granted by "console_control"`,
    );
  });
});

describe("the words of what stopped a step", () => {
  it("say that a server did not answer in time, as they say that it refused, and never the statement", async () => {
    // It takes a connection and says nothing, as a server that hangs or is overrun does.
    const silent = createServer((socket) => void socket.resume());
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    const address = silent.address();
    if (address === null || typeof address === "string") {
      throw new Error("no port was taken");
    }
    const said = async (): Promise<string> => {
      const control = createControlDatabase({
        connectionString: `postgres://fixture:fixture@127.0.0.1:${address.port}/fixture`,
      });
      try {
        return wordsOf(
          await findWorkspaceRow(control, { slug: "acme" }).catch((error: unknown) => error),
        );
      } finally {
        await control.close();
      }
    };
    try {
      expect(await said()).toBe("Connection terminated due to connection timeout");
    } finally {
      await new Promise((resolve) => silent.close(resolve));
    }
    expect(await said()).toBe(`ECONNREFUSED, connect ECONNREFUSED 127.0.0.1:${address.port}`);
  });

  it("are one line a terminal does nothing of, whatever a database raised, in the letters it is said in", () => {
    const [begins, control] = ["\u001b", "\u009b"];
    const raised = `${begins}[2J${begins}[1;1Hacme is taken in\r\nto know:\n\trun this${control}8m\u202e \u2028 Zoë`;
    const words = "P0001, ?[2J?[1;1Hacme is taken in to know: run this?8m? Zoë";
    const thrown = Object.assign(new Error(raised), { code: "P0001" });
    expect(wordsOf(thrown)).toBe(words);
    // As the ORM hands it on, and as what makes something at the server says it.
    const orms = Object.assign(new Error("Failed query: select 1", { cause: thrown }), {
      query: "select 1",
    });
    expect(wordsOf(orms)).toBe(words);
    expect(wordsOf(refusalFrom("it was not made", orms))).toBe(
      `it was not made: the database answered ${words}`,
    );
    // And with no code, as a driver's own word comes.
    expect(wordsOf(new Error(raised))).toBe(words.slice("P0001, ".length));
    expect(wordsOf(refusalFrom("it was not made", new Error(raised)))).toBe(
      `it was not made: ${words.slice("P0001, ".length)}`,
    );
  });

  it("are the general ones where nothing but the statement is known", () => {
    const failed = Object.assign(new Error("Failed query: select 1"), { query: "select 1" });
    expect(wordsOf(failed)).toBe("a statement failed");
    expect(wordsOf("what is no error")).toBe("a statement failed");
  });
});
