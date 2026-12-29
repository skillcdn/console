import { createServer } from "node:net";
import { describe, expect, it } from "vitest";
import { createControlDatabase } from "../db/control/client.js";
import type { ControlServer } from "../db/control/cluster.js";
import { findWorkspaceRow } from "../db/control/workspaces.js";
import { serverRefusal, wordsOf } from "./provision.js";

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

  it("are the general ones where nothing but the statement is known", () => {
    const failed = Object.assign(new Error("Failed query: select 1"), { query: "select 1" });
    expect(wordsOf(failed)).toBe("a statement failed");
    expect(wordsOf("what is no error")).toBe("a statement failed");
  });
});
