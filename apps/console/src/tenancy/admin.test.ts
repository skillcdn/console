import { describe, expect, it } from "vitest";
import { WORKSPACE_ADMIN_USAGE, workspaceStep } from "./admin.js";

// What an operator types after `admin workspace` (ADR-0364), read at the edge: bounded, parsed,
// and never trusted to be what a name at the database could be made of.

const PATTERN = "{label}.console.example.com";
const usage = { usage: WORKSPACE_ADMIN_USAGE };

describe("the words after admin, where a deployment holds several workspaces", () => {
  it("reads list and check, alone", () => {
    expect(workspaceStep(["workspace", "list"], undefined)).toEqual({ step: "list" });
    expect(workspaceStep(["workspace", "check"], undefined)).toEqual({ step: "check" });
    expect(workspaceStep(["workspace", "list", "all"], undefined)).toEqual(usage);
    expect(workspaceStep(["workspace", "check", "--fix"], undefined)).toEqual(usage);
  });

  it("reads a new workspace: its short name and its administrator, its name and host where said", () => {
    expect(
      workspaceStep(
        [
          "workspace",
          "new",
          "acme",
          "ada",
          "--name",
          "Acme Robotics",
          "--host",
          "Console.Acme.Example",
        ],
        undefined,
      ),
    ).toEqual({
      step: "new",
      slug: "acme",
      name: "Acme Robotics",
      host: "console.acme.example",
      administrator: "ada",
    });
    // Flags anywhere among the words; the name is the short name, and the host the pattern's, unless said.
    expect(
      workspaceStep(["workspace", "new", "--name", " Acme ", "acme", "ada@example.com"], PATTERN),
    ).toEqual({
      step: "new",
      slug: "acme",
      name: "Acme",
      host: "acme.console.example.com",
      administrator: "ada@example.com",
    });
    expect(workspaceStep(["workspace", "new", "a-1", "ada"], PATTERN)).toEqual({
      step: "new",
      slug: "a-1",
      name: "a-1",
      host: "a-1.console.example.com",
      administrator: "ada",
    });
  });

  it("answers the usage for words it does not read", () => {
    for (const args of [
      [],
      ["workspace"],
      ["workspaces", "list"],
      ["list"],
      ["grant", "ada"],
      ["workspace", "delete", "acme"],
      ["workspace", "new"],
      ["workspace", "new", "acme"],
      ["workspace", "new", "acme", "ada", "extra"],
      ["workspace", "new", "acme", "ada", "--name"],
      ["workspace", "new", "acme", "ada", "--name", "A", "--name", "B"],
      ["workspace", "new", "acme", "ada", "--database", "postgres"],
      ["workspace", "new", "acme", "ada", "--host=acme.example.com"],
      ["workspace", "new", ...Array.from({ length: 12 }, () => "x")],
      ["workspace", "new", "acme", "a".repeat(401)],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ").slice(0, 60)).toEqual(usage);
    }
  });

  it("says what a short name is, for one that is not", () => {
    for (const slug of [
      "Acme",
      "acme corp",
      "-acme",
      "acme-",
      "acme_corp",
      "acme.corp",
      'acme"; drop database postgres; --',
      "acme'",
      "a".repeat(41),
      "",
      "\u0430cme",
      "acme\u0000",
      "cw_0123456789abcdef",
      "../acme",
      "{label}",
      "$&",
    ]) {
      expect(
        workspaceStep(["workspace", "new", slug, "ada"], PATTERN),
        JSON.stringify(slug),
      ).toEqual({
        usage:
          "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
      });
    }
    expect(workspaceStep(["workspace", "new", "a".repeat(40), "ada"], PATTERN)).toMatchObject({
      step: "new",
    });
  });

  it("says what is wrong with a name, a login or a host that is not one", () => {
    const asked = (...flags: string[]) =>
      workspaceStep(["workspace", "new", "acme", "ada", ...flags], PATTERN);
    expect(asked("--name", "a".repeat(101))).toEqual({
      usage: "a workspace's name is longer than 100 characters",
    });
    expect(asked("--name", "   ")).toEqual({ usage: "a workspace's name is empty" });
    expect(asked("--name", "Acme\u0007")).toEqual({
      usage: "a workspace's name holds control characters",
    });
    expect(asked("--name", "Acme\u202e")).toEqual({
      usage: "a workspace's name holds control characters",
    });
    // A name is what a board is called, and goes to no statement: what a short name may not hold, it may.
    expect(asked("--name", 'Acme\'s "Robots"; --')).toMatchObject({
      step: "new",
      name: 'Acme\'s "Robots"; --',
    });
    expect(workspaceStep(["workspace", "new", "acme", "not a login"], PATTERN)).toEqual({
      usage: "not a login is no login at the git host and no address at Google",
    });
    for (const host of [
      "acme.example.com:443",
      "127.0.0.1",
      "[::1]",
      "acme.example.com/",
      "acme.example.com, globex.example.com",
      "https://acme.example.com",
      'acme.example.com"; drop database postgres; --',
      "a".repeat(64),
      "",
    ]) {
      expect(asked("--host", host), JSON.stringify(host)).toEqual({
        usage:
          "a workspace's host is one name, as console.example.com: no port, no address in numbers",
      });
    }
  });

  it("asks for a host where neither the words nor the deployment name one", () => {
    expect(workspaceStep(["workspace", "new", "acme", "ada"], undefined)).toEqual({
      usage:
        "a workspace needs a host: say it with --host, or set WORKSPACE_HOST_PATTERN for every new one",
    });
  });
});
