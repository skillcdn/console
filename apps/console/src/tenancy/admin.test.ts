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
      ["workspace", "remove", "acme"],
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

  it("reads the rotation of one workspace's secret, and its end", () => {
    expect(workspaceStep(["workspace", "rotate", "acme"], undefined)).toEqual({
      step: "rotate",
      slug: "acme",
      forget: false,
    });
    for (const args of [
      ["workspace", "rotate", "acme", "--forget"],
      ["workspace", "rotate", "--forget", "acme"],
    ]) {
      expect(workspaceStep(args, undefined)).toEqual({
        step: "rotate",
        slug: "acme",
        forget: true,
      });
    }
    for (const args of [
      ["workspace", "rotate"],
      ["workspace", "rotate", "--forget"],
      ["workspace", "rotate", "acme", "globex"],
      ["workspace", "rotate", "acme", "--forget", "--forget"],
      ["workspace", "rotate", "acme", "--all"],
      ["workspace", "rotate", "--all"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
    expect(workspaceStep(["workspace", "rotate", "Acme"], PATTERN)).toEqual({
      usage:
        "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
    });
  });

  it("reads what keeps a workspace unchanged, and what serves it again, of one alone", () => {
    for (const step of ["suspend", "resume"] as const) {
      expect(workspaceStep(["workspace", step, "acme"], undefined)).toEqual({ step, slug: "acme" });
      for (const args of [
        ["workspace", step],
        ["workspace", step, "acme", "globex"],
        ["workspace", step, "--all"],
        ["workspace", step, "acme", "--confirm", "acme"],
      ]) {
        expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
      }
      expect(workspaceStep(["workspace", step, "cw_0123456789abcdef"], PATTERN)).toEqual({
        usage:
          "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
      });
    }
  });

  it("reads a workspace to export, with the file its secret is written to", () => {
    for (const args of [
      ["workspace", "export", "acme", "--to", "/out/acme.env"],
      ["workspace", "export", "--to", "/out/acme.env", "acme"],
    ]) {
      expect(workspaceStep(args, undefined)).toEqual({
        step: "export",
        slug: "acme",
        to: "/out/acme.env",
      });
    }
    for (const args of [
      ["workspace", "export"],
      ["workspace", "export", "acme"],
      ["workspace", "export", "--to", "/out/acme.env"],
      ["workspace", "export", "acme", "globex", "--to", "/out/acme.env"],
      ["workspace", "export", "acme", "--to", "/out/acme.env", "--to", "/out/again.env"],
      ["workspace", "export", "acme", "/out/acme.env"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
    for (const to of [[], [""], ["--name"], ["/out/\u0007.env"]]) {
      expect(
        workspaceStep(["workspace", "export", "acme", "--to", ...to], PATTERN),
        to.join(" "),
      ).toEqual({
        usage:
          "admin workspace export writes the workspace's secret to a file that is not there yet: say its path with --to",
      });
    }
  });

  it("reads a console to take in: its short name and its host, its name and where its files are where said", () => {
    expect(
      workspaceStep(["workspace", "adopt", "acme", "--host", "Console.Acme.Example"], undefined),
    ).toEqual({
      step: "adopt",
      slug: "acme",
      host: "console.acme.example",
      name: undefined,
      files: undefined,
      unopened: undefined,
      missing: undefined,
    });
    const files = ["workspace", "adopt", "--host", "console.acme.example", "acme", "--files"];
    expect(
      workspaceStep(
        [...files, "boards/acme", "--name", " Acme ", "--unopened", "3", "--missing", "2"],
        PATTERN,
      ),
    ).toEqual({
      step: "adopt",
      slug: "acme",
      host: "console.acme.example",
      name: "Acme",
      files: "boards/acme/",
      unopened: 3,
      missing: 2,
    });
    // The top of the bucket, said on purpose.
    expect(workspaceStep([...files, ""], PATTERN)).toMatchObject({ files: "" });
    for (const amiss of ["/acme", "acme//boards", "a board/", "acme/?x", "acme/\u0007"]) {
      expect(workspaceStep([...files, amiss], PATTERN), amiss).toEqual({
        usage:
          "--files must be folders such as console/, of letters, digits, dots, hyphens and underscores",
      });
    }
  });

  it("asks for the host of a console it takes in, and never gives it the pattern's", () => {
    const asked = {
      usage:
        "a console that is taken in keeps the host its people reach it at: say it with --host, one name as console.example.com, no port, no address in numbers",
    };
    for (const args of [
      ["workspace", "adopt", "acme"],
      ["workspace", "adopt", "acme", "--host", "console.acme.example:443"],
      ["workspace", "adopt", "acme", "--host", "https://console.acme.example"],
      ["workspace", "adopt", "acme", "--host", "127.0.0.1"],
      ["workspace", "adopt", "acme", "--host", ""],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(asked);
    }
    const adopt = ["workspace", "adopt", "acme", "--host", "console.acme.example"];
    for (const args of [
      ["workspace", "adopt"],
      ["workspace", "adopt", "--host", "console.acme.example"],
      [...adopt, "globex"],
      [...adopt, "--host", "acme.example.org"],
      [...adopt, "--files"],
      // What signs in is set in the environment: no flag takes it, and none is told of it.
      [...adopt, "--database", "postgres://user:not-a-real-password@db.internal/console"],
      [...adopt, "--secret", "not-a-real-secret"],
      [...adopt, "postgres://user:not-a-real-password@db.internal/console"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
    for (const count of ["0", "-1", "all", "1.5", ""]) {
      expect(workspaceStep([...adopt, "--unopened", count], PATTERN), count).toEqual({
        usage: "--unopened takes how many sealed values were lost before, a number",
      });
      expect(workspaceStep([...adopt, "--missing", count], PATTERN), count).toEqual({
        usage: "--missing takes how many files were lost before, a number",
      });
    }
  });

  it("reads a workspace to delete only where its short name is said again, the same", () => {
    for (const args of [
      ["workspace", "delete", "acme", "--confirm", "acme"],
      ["workspace", "delete", "--confirm", "acme", "acme"],
    ]) {
      expect(workspaceStep(args, undefined)).toEqual({
        step: "delete",
        slug: "acme",
        atOnce: false,
      });
      // At once is a word of its own beside the name twice, and never in its place.
      for (const at of [2, args.length]) {
        expect(workspaceStep(args.toSpliced(at, 0, "--now"), undefined)).toEqual({
          step: "delete",
          slug: "acme",
          atOnce: true,
        });
      }
    }
    const again = {
      usage:
        "admin workspace delete takes a workspace away with all it holds, and is not undone: say its short name again, admin workspace delete acme --confirm acme",
    };
    for (const args of [
      ["workspace", "delete", "acme"],
      ["workspace", "delete", "acme", "--confirm"],
      ["workspace", "delete", "acme", "--confirm", "globex"],
      ["workspace", "delete", "acme", "--confirm", "ACME"],
      ["workspace", "delete", "acme", "--confirm", ""],
      ["workspace", "delete", "acme", "--now"],
      ["workspace", "delete", "acme", "--confirm", "--now"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(again);
    }
    for (const args of [
      ["workspace", "delete"],
      ["workspace", "delete", "--confirm", "acme"],
      ["workspace", "delete", "acme", "globex", "--confirm", "acme"],
      ["workspace", "delete", "acme", "--confirm", "acme", "--confirm", "acme"],
      ["workspace", "delete", "acme", "--yes"],
      ["workspace", "delete", "acme", "--confirm", "acme", "--now", "--now"],
      ["workspace", "delete", "--all", "--confirm", "--all"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
    expect(workspaceStep(["workspace", "delete", "Acme", "--confirm", "Acme"], PATTERN)).toEqual({
      usage:
        "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
    });
  });

  it("reads a single console's words only of a workspace that is named", () => {
    expect(workspaceStep(["list", "--workspace", "acme"], undefined)).toEqual({
      step: "members",
      slug: "acme",
      words: ["list"],
    });
    expect(workspaceStep(["--workspace", "acme", "grant", "ada@example.com"], PATTERN)).toEqual({
      step: "members",
      slug: "acme",
      words: ["grant", "ada@example.com"],
    });
    expect(workspaceStep(["revoke", "ada", "--workspace", "a-1"], PATTERN)).toEqual({
      step: "members",
      slug: "a-1",
      words: ["revoke", "ada"],
    });
    for (const args of [
      ["list"],
      ["grant", "ada"],
      ["revoke", "ada"],
      ["list", "--workspace"],
      ["list", "--workspace", "acme", "--workspace", "acme"],
      ["grant", "--workspace", "acme"],
      ["list", "all", "--workspace", "acme"],
      ["delete", "ada", "--workspace", "acme"],
      ["--workspace", "acme"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
    expect(workspaceStep(["grant", "not a login", "--workspace", "acme"], PATTERN)).toEqual({
      usage: "not a login is no login at the git host and no address at Google",
    });
    expect(workspaceStep(["list", "--workspace", "cw_0123456789abcdef"], PATTERN)).toEqual({
      usage:
        "a workspace's short name is lowercase letters, digits and hyphens, forty at most, a letter or a digit first and last",
    });
    expect(usage.usage).toContain("--workspace <slug>");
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
      usage: "a workspace's name holds a character that does not show, U+0007, at character 5",
    });
    expect(asked("--name", "Acme\u202e")).toEqual({
      usage: "a workspace's name holds a character that does not show, U+202E, at character 5",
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

describe("the words after admin workspace limits (ADR-0365)", () => {
  const limits = (...words: string[]) => workspaceStep(["workspace", "limits", ...words], PATTERN);

  it("reads a workspace alone, which only asks what it is held to", () => {
    expect(limits("acme")).toEqual({ step: "limits", slug: "acme", clear: false });
    expect(limits()).toEqual(usage);
    expect(limits("--set", "large")).toEqual(usage);
    expect(limits("Acme Robotics")).toMatchObject({ usage: expect.any(String) });
  });

  it("reads the set, bounds of its own and their end, in any order", () => {
    expect(
      limits(
        "acme",
        "--limit",
        "people=40",
        "--until",
        "2031-03-31",
        "--set",
        "large",
        "--limit",
        "storedBytes=1000000",
      ),
    ).toEqual({
      step: "limits",
      slug: "acme",
      clear: false,
      set: "large",
      // The end of that day, by the universal clock.
      until: new Date("2031-04-01T00:00:00.000Z"),
      bounds: { people: 40, storedBytes: 1_000_000 },
    });
    expect(limits("acme", "--set", "none", "--until", "none", "--clear")).toEqual({
      step: "limits",
      slug: "acme",
      clear: true,
      set: null,
      until: null,
    });
    expect(limits("acme", "--until", "2031-03-31T09:30:00+09:00")).toMatchObject({
      until: new Date("2031-03-31T00:30:00.000Z"),
    });
  });

  it("refuses a flag said twice, one with no value and one it does not know", () => {
    expect(limits("acme", "--set")).toEqual(usage);
    expect(limits("acme", "--set", "small", "--set", "large")).toEqual(usage);
    expect(limits("acme", "--until", "none", "--until", "none")).toEqual(usage);
    expect(limits("acme", "--clear", "--clear")).toEqual(usage);
    expect(limits("acme", "--plan", "large")).toEqual(usage);
    expect(limits("acme", "large")).toEqual(usage);
    expect(limits("acme", "--limit", "people=4", "--limit", "people=5")).toEqual({
      usage: "--limit: people is said twice",
    });
  });

  it("refuses a set's name, a bound and an end that do not read, by the rule and never the value", () => {
    for (const name of [
      "Large",
      "1st",
      "",
      "a b",
      "a".repeat(41),
      '"; drop table workspaces; --',
    ]) {
      expect(limits("acme", "--set", name), name).toEqual({
        usage:
          "a set's name is lowercase letters, digits and hyphens, a letter first, forty at most; none for the deployment's default",
      });
    }
    expect(limits("acme", "--limit", "seats=4")).toEqual({
      usage: "--limit: seats is no bound the console knows",
    });
    for (const typed of ["people", "people=", "people=-1", "people=many", "people=1.5"]) {
      expect(limits("acme", "--limit", typed), typed).toEqual({
        usage: "--limit: people must be a whole number, 0 or more",
      });
    }
    for (const typed of [
      "tomorrow",
      "2031-02-30",
      "2031-3-1",
      "31/03/2031",
      "2031-03-31T25:00Z",
      "",
    ]) {
      expect(limits("acme", "--until", typed), typed).toEqual({
        usage: "an end is a day, as 2027-03-31, a moment as ISO 8601 writes one, or none",
      });
    }
  });

  it("reads no more words than a line of them holds", () => {
    const many = Array.from({ length: 30 }, () => ["--limit", "people=4"]).flat();
    expect(limits("acme", ...many)).toEqual(usage);
  });
});

describe("the words after admin operator (ADR-0367)", () => {
  it("reads who operates the deployment, one more of them, and one no more", () => {
    expect(workspaceStep(["operator", "list"], undefined)).toEqual({
      step: "operator",
      word: "list",
    });
    expect(workspaceStep(["operator", "grant", "ada"], undefined)).toEqual({
      step: "operator",
      word: "grant",
      login: "ada",
    });
    expect(workspaceStep(["operator", "revoke", "ada@example.com"], PATTERN)).toEqual({
      step: "operator",
      word: "revoke",
      login: "ada@example.com",
    });
  });

  it("answers the usage for any other word, one too many and a workspace, which an operator is not of", () => {
    for (const args of [
      ["operator"],
      ["operator", "make", "ada"],
      ["operator", "list", "ada"],
      ["operator", "grant"],
      ["operator", "grant", "ada", "bob"],
      ["operator", "grant", "ada", "--workspace", "acme"],
      ["operator", "--workspace", "acme", "revoke", "ada"],
    ]) {
      expect(workspaceStep(args, PATTERN), args.join(" ")).toEqual(usage);
    }
  });

  it("says what is wrong with a login that is none, and takes nothing it could not be", () => {
    for (const login of ["", "a b", "ada\u0000", "../ada", "x".repeat(300), "<b>ada</b>"]) {
      const step = workspaceStep(["operator", "grant", login], undefined);
      expect(Object.keys(step), JSON.stringify(login)).toEqual(["usage"]);
    }
  });
});
