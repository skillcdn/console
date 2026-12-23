import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { oneTimeCode, oneTimeKeyOf } from "../runner/one-time-code.js";
import { EXIT, runCli } from "./cli.js";
import { type Clipboard, ClipboardError } from "./clipboard.js";
import { ME, PERSON, WHEN } from "./testing/board.js";
import { accounts, fakeConsole, harness, MISSING, SIGNED_IN } from "./testing/cli.js";

// An account's secrets: kept, read, offered, put on the clipboard, and never printed where they are not asked for.

describe("configuring, as the person", () => {
  it("keeps an agent account's secrets: the names, a value read alone, one set unseen, one removed (ADR-0087)", async () => {
    const kept = {
      name: "git.token",
      setAt: WHEN,
      seeded: false,
      expiresOn: "2027-11-10",
      host: null,
    };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/agents/me/secrets": [{ body: { items: [kept] } }, { body: { items: [] } }],
      "GET /api/v1/agents/me/secrets/git.token": { body: { ...kept, value: "the-value" } },
      "PUT /api/v1/agents/me/secrets/git.token": { body: kept },
      "DELETE /api/v1/agents/me/secrets/git.token": { status: 204 },
    });
    const names = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secrets"], names.io)).toBe(EXIT.ok);
    expect(names.out()).toBe(`git.token  (set ${WHEN}, ends on 2027-11-10)\n`);
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secrets"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toContain("No secret is kept yet");
    // The value and nothing else, for whatever reads it next.
    const read = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "git.token"], read.io)).toBe(EXIT.ok);
    expect(read.out()).toBe("the-value\n");
    // Set from what is typed unseen, never from an argument; the value is not said back.
    const set = harness({
      fetch,
      env: SIGNED_IN,
      readStdin: async () => "typed-unseen\n",
    });
    expect(await runCli(["secret", "git.token", "--set", "--expires", "2027-11-10"], set.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ value: "typed-unseen", expiresOn: "2027-11-10" });
    expect(set.out()).toBe(`Kept: git.token  (set ${WHEN}, ends on 2027-11-10)\n`);
    expect(set.out()).not.toContain("typed-unseen");
    // Or from a file, whole, without the newline that ends it.
    const filed = harness({
      fetch,
      env: SIGNED_IN,
      readFile: async (path) => {
        expect(path).toBe("token.txt");
        return "from-a-file\n";
      },
    });
    expect(await runCli(["secret", "git.token", "--set", "--file", "token.txt"], filed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ value: "from-a-file" });
    const empty = harness({ fetch, env: SIGNED_IN, readStdin: async () => "\n" });
    expect(await runCli(["secret", "git.token", "--set"], empty.io)).toBe(EXIT.failed);
    expect(empty.err()).toContain("No value was given");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "git.token", "--remove"], removed.io)).toBe(EXIT.ok);
    expect(removed.out()).toBe("The secret git.token is removed.\n");
    expect(await runCli(["secret"], harness({ fetch, env: SIGNED_IN }).io)).toBe(EXIT.usage);
  });

  it("reads no secret for a word that goes with --set: --expires and --file without it are refused before the console is asked", async () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const value = ["never", "printed", "for", "a", "day"].join("-");
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/site.password": { body: { ...kept, value } },
      "DELETE /api/v1/agents/me/secrets/site.password": { status: 204 },
      "PUT /api/v1/agents/me/secrets/site.password/host": {
        body: { ...kept, host: "accounts.example.com" },
      },
    });
    // A day put on a secret that is kept already, or a file named for it, with the word that
    // sets left out: what is left is the reading of a value, which nobody asked for.
    for (const words of [
      ["secret", "site.password", "--expires", "2027-03-01"],
      ["secret", "site.password", "--expires", "none"],
      ["secret", "site.password", "--expires", "2027-03-01", "--json"],
      ["secret", "site.password", "--file", "value.txt"],
      ["secret", "site.password", "--copy", "--expires", "2027-03-01"],
      ["secret", "site.password", "--remove", "--file", "value.txt"],
      ["secret", "site.password", "--host", "accounts.example.com", "--expires", "2027-03-01"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
      expect(refused.out(), words.join(" ")).toBe("");
      expect(refused.err(), words.join(" ")).toContain("--expires and --file go with --set");
      expect(refused.err(), words.join(" ")).not.toContain(value);
    }
    expect(calls).toEqual([]);
  });

  /** A clipboard that holds a text in memory and notes what was done with it. */
  const board = (holds = "") => {
    const done: string[] = [];
    let held = holds;
    const clipboard: Clipboard = {
      copy: async (value) => {
        held = value;
        done.push("copy");
      },
      read: async () => {
        done.push("read");
        return held;
      },
      clear: async () => {
        held = "";
        done.push("clear");
      },
      clearLater: async (value, seconds) => {
        done.push(`later ${seconds} ${value === held ? "of what it holds" : "of something else"}`);
      },
    };
    return { clipboard, done, held: () => held };
  };

  it("puts a secret on the system's clipboard and has it taken off again, and keeps what the clipboard holds, never printing either (ADR-0207)", async () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const value = ["copied", "not", "printed"].join("-");
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets/site.password": { body: { ...kept, value } },
      "GET /api/v1/agents/me/secrets/site.held": {
        body: { ...kept, name: "site.held", value, host: "accounts.example.com" },
      },
      "PUT /api/v1/agents/me/secrets/site.token": { body: { ...kept, name: "site.token" } },
    });
    const copying = board();
    const copied = harness({ fetch, env: SIGNED_IN, clipboard: copying.clipboard });
    expect(await runCli(["secret", "site.password", "--copy"], copied.io)).toBe(EXIT.ok);
    expect(copying.held()).toBe(value);
    expect(copying.done).toEqual(["copy", "later 30 of what it holds"]);
    expect(copied.out()).toBe(
      "The secret site.password is on the clipboard, and is taken off in 30 seconds: paste it into its field now.\n",
    );
    const asJson = harness({ fetch, env: SIGNED_IN, clipboard: board().clipboard });
    expect(await runCli(["secret", "site.password", "--copy", "--json"], asJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(asJson.out())).toEqual({ copied: "site.password", seconds: 30 });
    // No relay asks the page for its host here: the host the secret belongs to is said with it,
    // for the agent to read the page's address against.
    const held = harness({ fetch, env: SIGNED_IN, clipboard: board().clipboard });
    expect(await runCli(["secret", "site.held", "--copy"], held.io)).toBe(EXIT.ok);
    expect(held.out()).toBe(
      "The secret site.held is on the clipboard, and is taken off in 30 seconds: paste it into its field now, in a page of accounts.example.com, where it belongs, and in no other.\n",
    );
    const heldJson = harness({ fetch, env: SIGNED_IN, clipboard: board().clipboard });
    expect(await runCli(["secret", "site.held", "--copy", "--json"], heldJson.io)).toBe(EXIT.ok);
    expect(JSON.parse(heldJson.out())).toEqual({
      copied: "site.held",
      seconds: 30,
      host: "accounts.example.com",
    });
    for (const said of [copied, asJson, held, heldJson]) {
      expect(`${said.out()}${said.err()}`).not.toContain(value);
    }

    // What the clipboard holds is kept, the line break at its end dropped, and the clipboard emptied.
    const pasting = board(`${value}\r\n`);
    const pasted = harness({ fetch, env: SIGNED_IN, clipboard: pasting.clipboard });
    expect(await runCli(["secret", "site.token", "--set", "--from-clipboard"], pasted.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)).toMatchObject({
      key: "PUT /api/v1/agents/me/secrets/site.token",
      body: { value },
    });
    expect(pasting.done).toEqual(["read", "clear"]);
    expect(pasting.held()).toBe("");
    expect(pasted.out()).toBe(`Kept: site.token  (set ${WHEN})\n`);
    expect(`${pasted.out()}${pasted.err()}`).not.toContain(value);
    // What the console refuses leaves nothing on the clipboard either.
    const refusing = board(value);
    const refused = harness({
      fetch: fakeConsole({
        "PUT /api/v1/agents/me/secrets/site.token": {
          status: 409,
          body: { error: { code: "secret.too_many", message: "As many as one may." } },
        },
      }).fetch,
      env: SIGNED_IN,
      clipboard: { ...refusing.clipboard, clear: async () => Promise.reject(new Error("x")) },
    });
    expect(await runCli(["secret", "site.token", "--set", "--from-clipboard"], refused.io)).toBe(
      EXIT.failed,
    );
    expect(refused.err()).toContain("secret.too_many");
    expect(refused.err()).toContain("The clipboard could not be emptied");
    const emptied = board(value);
    const refusedAgain = harness({
      fetch: fakeConsole({ "PUT /api/v1/agents/me/secrets/site.token": MISSING }).fetch,
      env: SIGNED_IN,
      clipboard: emptied.clipboard,
    });
    expect(
      await runCli(["secret", "site.token", "--set", "--from-clipboard"], refusedAgain.io),
    ).toBe(EXIT.failed);
    expect(emptied.done).toEqual(["read", "clear"]);
    expect(emptied.held()).toBe("");
    expect(`${refusedAgain.out()}${refusedAgain.err()}`).not.toContain(value);

    // An empty clipboard keeps nothing, a system with no clipboard says so, and what the
    // system's programs could not do is said in their sentence.
    const before = calls.length;
    const empty = harness({ fetch, env: SIGNED_IN, clipboard: board("\n").clipboard });
    expect(await runCli(["secret", "site.token", "--set", "--from-clipboard"], empty.io)).toBe(
      EXIT.failed,
    );
    expect(empty.err()).toContain("The clipboard holds no text");
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "site.token", "--set", "--from-clipboard"], none.io)).toBe(
      EXIT.failed,
    );
    expect(none.err()).toContain("knows no way to this system's clipboard");
    expect(calls.length).toBe(before);
    const broken = harness({
      fetch,
      env: SIGNED_IN,
      clipboard: {
        ...board().clipboard,
        copy: async () => {
          throw new ClipboardError("No program for the clipboard is on this machine.");
        },
      },
    });
    expect(await runCli(["secret", "site.password", "--copy"], broken.io)).toBe(EXIT.failed);
    expect(broken.err()).toBe("No program for the clipboard is on this machine.\n");
    expect(broken.err()).not.toContain(value);

    // One thing at a time, and the clipboard only with --set.
    for (const words of [
      ["secret", "site.password", "--copy", "--set"],
      ["secret", "site.password", "--copy", "--remove"],
      ["secret", "site.password", "--copy", "--host", "a.example"],
      ["secret", "site.password", "--from-clipboard"],
      ["secret", "site.password", "--set", "--from-clipboard", "--file", "x"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN, clipboard: board().clipboard });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
    }
    expect(calls.length).toBe(before + 1);
  });

  it("puts an authenticator key's one-time code on the clipboard, never the key, and no authenticator's address without it (ADR-0258)", async () => {
    const kept = { name: "site.totp", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const key = ["JBSW", "Y3DP", "EHPK", "3PXP"].join("");
    const address = `otpauth://totp/Example:bolt?secret=${key}&digits=8&period=60&algorithm=SHA256`;
    const password = ["no", "key", "at", "all", "!"].join(" ");
    const { fetch } = fakeConsole({
      "GET /api/v1/agents/me/secrets/site.totp": {
        body: { ...kept, value: key, host: "accounts.example.com" },
      },
      "GET /api/v1/agents/me/secrets/site.address": {
        body: { ...kept, name: "site.address", value: address },
      },
      "GET /api/v1/agents/me/secrets/site.password": {
        body: { ...kept, name: "site.password", value: password },
      },
      "GET /api/v1/agents/me/secrets/site.quick": {
        body: { ...kept, name: "site.quick", value: `otpauth://totp/x?secret=${key}&period=10` },
      },
      "GET /api/v1/agents/me/secrets/site.counter": {
        body: { ...kept, name: "site.counter", value: `otpauth://hotp/x?secret=${key}` },
      },
    });
    const codeOf = (value: string, at: number): string => {
      const read = oneTimeKeyOf(value);
      if (read === undefined) {
        throw new Error("the test's key does not read");
      }
      return oneTimeCode(read, at).code;
    };
    // The code of the moment is what the clipboard holds, with the host it is pasted at.
    const plenty = 1_700_000_010_000;
    const copying = board();
    const copied = harness({
      fetch,
      env: SIGNED_IN,
      clipboard: copying.clipboard,
      now: () => plenty,
    });
    expect(await runCli(["secret", "site.totp", "--copy", "--code"], copied.io)).toBe(EXIT.ok);
    expect(copying.held()).toBe(codeOf(key, plenty));
    expect(copying.held()).toMatch(/^\d{6}$/);
    expect(copying.done).toEqual(["copy", "later 30 of what it holds"]);
    expect(copied.out()).toBe(
      "The one-time code of site.totp is on the clipboard, and is taken off in 30 seconds: paste it into its field now, in a page of accounts.example.com, where it belongs, and in no other.\n",
    );
    const asJson = harness({
      fetch,
      env: SIGNED_IN,
      clipboard: board().clipboard,
      now: () => plenty,
    });
    expect(await runCli(["secret", "site.totp", "--copy", "--code", "--json"], asJson.io)).toBe(
      EXIT.ok,
    );
    expect(JSON.parse(asJson.out())).toEqual({
      copied: "site.totp",
      code: true,
      seconds: 30,
      host: "accounts.example.com",
    });
    // A code with under fifteen seconds left is not the one copied: the next one is waited for.
    let clock = 1_700_000_010_000 + 16_000;
    const slept: number[] = [];
    const late = board();
    const waited = harness({
      fetch,
      env: SIGNED_IN,
      clipboard: late.clipboard,
      now: () => clock,
      sleep: async (ms) => {
        slept.push(ms);
        clock += ms;
      },
    });
    expect(await runCli(["secret", "site.totp", "--copy", "--code"], waited.io)).toBe(EXIT.ok);
    expect(slept).toEqual([14_050]);
    expect(late.held()).toBe(codeOf(key, clock));
    expect(late.held()).not.toBe(codeOf(key, clock - 14_050));
    // A key kept as an authenticator's address is read with what the address says of its codes,
    // and is copied as its code alone: without --code nothing is copied.
    const long = board();
    const addressed = harness({
      fetch,
      env: SIGNED_IN,
      clipboard: long.clipboard,
      now: () => plenty,
    });
    expect(await runCli(["secret", "site.address", "--copy", "--code"], addressed.io)).toBe(
      EXIT.ok,
    );
    expect(long.held()).toBe(codeOf(address, plenty));
    expect(long.held()).toMatch(/^\d{8}$/);
    expect(addressed.out()).toBe(
      "The one-time code of site.address is on the clipboard, and is taken off in 30 seconds: paste it into its field now.\n",
    );
    // A key whose codes are good for less than half a minute waits for under half their time.
    for (const [left, waits] of [
      [6_000, []],
      [4_000, [4_050]],
    ] as const) {
      let at = 1_700_000_010_000 - left;
      const naps: number[] = [];
      const quick = harness({
        fetch,
        env: SIGNED_IN,
        clipboard: board().clipboard,
        now: () => at,
        sleep: async (ms) => {
          naps.push(ms);
          at += ms;
        },
      });
      expect(await runCli(["secret", "site.quick", "--copy", "--code"], quick.io)).toBe(EXIT.ok);
      expect(naps, String(left)).toEqual(waits);
    }
    const bare = board();
    const keyOnly = harness({ fetch, env: SIGNED_IN, clipboard: bare.clipboard });
    expect(await runCli(["secret", "site.address", "--copy"], keyOnly.io)).toBe(EXIT.failed);
    expect(keyOnly.err()).toBe(
      "The secret site.address is an authenticator's address, and its key goes into no page: console secret site.address --copy --code copies its one-time code. Nothing was copied.\n",
    );
    expect(bare.done).toEqual([]);
    // What reads as no key has no code: a password, and a key that counts where it does not tell the time.
    for (const name of ["site.password", "site.counter"]) {
      const none = board();
      const refused = harness({ fetch, env: SIGNED_IN, clipboard: none.clipboard });
      expect(await runCli(["secret", name, "--copy", "--code"], refused.io), name).toBe(
        EXIT.failed,
      );
      expect(refused.err(), name).toContain("does not read as an authenticator key");
      expect(none.done, name).toEqual([]);
    }
    // Neither the key nor a code is in anything the command printed.
    for (const said of [copied, asJson, waited, addressed, keyOnly]) {
      const printed = `${said.out()}${said.err()}`;
      for (const value of [key, address, codeOf(key, plenty), codeOf(address, plenty)]) {
        expect(printed).not.toContain(value);
      }
    }
    // --code is the clipboard's alone.
    for (const words of [
      ["secret", "site.totp", "--code"],
      ["secret", "site.totp", "--set", "--code"],
      ["secret", "site.totp", "--host", "a.example", "--code"],
      ["secret", "site.totp", "--remove", "--code"],
    ]) {
      const refused = harness({ fetch, env: SIGNED_IN, clipboard: board().clipboard });
      expect(await runCli(words, refused.io), words.join(" ")).toBe(EXIT.usage);
    }
  });

  it("says the host a secret belongs to, and lists each secret with its host (ADR-0208)", async () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secrets": {
        body: {
          items: [
            { ...kept, host: "accounts.example.com" },
            { ...kept, name: "other" },
          ],
        },
      },
      "PUT /api/v1/agents/me/secrets/site.password/host": [
        { body: { ...kept, host: "accounts.example.com" } },
        { body: { ...kept, host: "localhost:8080" } },
        { body: { ...kept, host: null } },
      ],
    });
    const listed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secrets"], listed.io)).toBe(EXIT.ok);
    expect(listed.out()).toBe(
      `site.password  (set ${WHEN}, belongs to accounts.example.com)\nother  (set ${WHEN})\n`,
    );
    const said = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["secret", "site.password", "--host", "Accounts.Example.com"], said.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)).toMatchObject({
      key: "PUT /api/v1/agents/me/secrets/site.password/host",
      body: { host: "accounts.example.com" },
    });
    expect(said.out()).toBe(
      "The secret site.password belongs to accounts.example.com from now on: your browser types it at no other host.\n",
    );
    // A whole address is taken for its host, and none takes the host away.
    await runCli(
      ["secret", "site.password", "--host", "http://localhost:8080/sign-in?next=/"],
      harness({ fetch, env: SIGNED_IN }).io,
    );
    expect(calls.at(-1)?.body).toEqual({ host: "localhost:8080" });
    const cleared = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "site.password", "--host", "none"], cleared.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ host: null });
    expect(cleared.out()).toContain("belongs to no host now");
    // What is no host is said so, and nothing is sent.
    const before = calls.length;
    for (const none of ["two words", "", "https://", "a/b", `${"a".repeat(300)}.example`]) {
      const refused = harness({ fetch, env: SIGNED_IN });
      expect(await runCli(["secret", "site.password", "--host", none], refused.io), none).toBe(
        EXIT.usage,
      );
      expect(refused.err()).toContain("--host takes a host as a page's address has it");
    }
    expect(calls.length).toBe(before);
  });

  it("tells an agent account that asks for its own secrets as a supervisor would which command is its own", async () => {
    const refusal = {
      status: 403,
      body: {
        error: {
          code: "auth.forbidden",
          message: "Only a supervisor of the agent account may do this.",
        },
      },
    };
    const mira = {
      ...ME,
      person: { ...PERSON, login: "acme-mira", name: "Mira", kind: "agent", handle: "mira" },
      agent: null,
      session: { kind: "command", name: "console as mira on mac-mini" },
    };
    const asItself = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/secrets": refusal,
      "GET /api/v1/me": { body: mira },
    });
    const own = harness({ fetch: asItself.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "@mira"], own.io)).toBe(EXIT.failed);
    expect(own.err()).toBe(
      "auth.forbidden: console agent secrets is a supervisor's command, and you are @mira yourself. Your own store is read with console secrets, and one secret of it with console secret <name>.\n",
    );
    expect(own.out()).toBe("");
    // Asked of another account, or by a person who supervises none, it is the console's own refusal.
    const another = fakeConsole({
      ...accounts("juno"),
      "GET /api/v1/agents/juno/secrets": refusal,
      "GET /api/v1/me": { body: mira },
    });
    const other = harness({ fetch: another.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "juno"], other.io)).toBe(EXIT.failed);
    expect(other.err()).toContain(
      "auth.forbidden: Only a supervisor of the agent account may do this.",
    );
    expect(other.err()).not.toContain("console secrets");
    const person = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/secrets": refusal,
      "GET /api/v1/me": { body: ME },
    });
    const member = harness({ fetch: person.fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "mira"], member.io)).toBe(EXIT.failed);
    expect(member.err()).toContain("Only a supervisor of the agent account may do this.");
    expect(member.err()).not.toContain("console secrets");
  });

  it("seeds a secret for an agent account one supervises, write-only, and lists and removes them (ADR-0087)", async () => {
    const seeded = {
      name: "mail.password",
      setAt: WHEN,
      seeded: true,
      expiresOn: null,
      host: null,
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/secrets": { body: { items: [seeded] } },
      "PUT /api/v1/agents/mira/secrets/mail.password": { body: seeded },
      "DELETE /api/v1/agents/mira/secrets/mail.password": { status: 204 },
    });
    const names = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "@mira"], names.io)).toBe(EXIT.ok);
    expect(names.out()).toBe(`mail.password  (set ${WHEN}, seeded by a supervisor)\n`);
    const seed = harness({ fetch, env: SIGNED_IN, readStdin: async () => "first-password\n" });
    expect(await runCli(["agent", "secret", "mira", "mail.password"], seed.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ value: "first-password" });
    expect(seed.out()).toContain("Seeded for @mira, which alone reads it back: mail.password");
    expect(seed.out()).not.toContain("first-password");
    const removed = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secret", "mira", "mail.password", "--remove"], removed.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.key).toBe("DELETE /api/v1/agents/mira/secrets/mail.password");
    expect(removed.out()).toBe("The secret mail.password of @mira is removed.\n");
    const unsaid = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secret", "mira"], unsaid.io)).toBe(EXIT.usage);
  });

  it("offers an agent account a secret for any member, and says how the offers stand (ADR-0169)", async () => {
    const id = randomUUID();
    const offered = {
      id,
      name: "mail.password",
      note: "for the support mailbox",
      by: PERSON,
      agent: "Claude Code on laptop",
      expiresOn: "2027-11-10",
      state: "waiting",
      at: WHEN,
      endsAt: "2026-10-16T10:00:00.000Z",
      decidedAt: null,
      takenAs: null,
    };
    const taken = {
      ...offered,
      id: randomUUID(),
      note: null,
      agent: null,
      expiresOn: null,
      state: "taken",
      decidedAt: "2026-10-10T08:00:00.000Z",
      takenAs: "mail.spare",
    };
    const refusal = {
      status: 403,
      body: { error: { code: "auth.forbidden", message: "Only a supervisor may do this." } },
    };
    const { fetch, calls } = fakeConsole({
      ...accounts("mira"),
      "POST /api/v1/agents/mira/secret-offers": { status: 201, body: offered },
      "GET /api/v1/agents/mira/secret-offers": [
        { body: { items: [offered, taken] } },
        { body: { items: [] } },
      ],
      "PUT /api/v1/agents/mira/secrets/mail.password": refusal,
    });
    // The value is typed unseen or piped, as a seeded one is, and is said nowhere.
    const value = `drawn-${randomUUID()}`;
    const offer = harness({ fetch, env: SIGNED_IN, readStdin: async () => `${value}\n` });
    expect(
      await runCli(
        [
          "agent",
          "secret",
          "@mira",
          "mail.password",
          "--offer",
          "--note",
          " for the support mailbox ",
          "--expires",
          "2027-11-10",
        ],
        offer.io,
      ),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/mira/secret-offers");
    expect(calls.at(-1)?.body).toEqual({
      name: "mail.password",
      value,
      note: "for the support mailbox",
      expiresOn: "2027-11-10",
    });
    expect(offer.out()).toBe(
      `Offered to @mira, which is told and takes it into its store or leaves it: ${id}  mail.password  (from alice through Claude Code on laptop, offered ${WHEN}, waits until 2026-10-16T10:00:00.000Z, ends on 2027-11-10)\n  alice says of it: for the support mailbox\nNothing @mira keeps changed, and nobody is answered the value. How it stands: console agent secrets mira --offered\n`,
    );
    expect(offer.out()).not.toContain(value);
    // With nothing said of it, nothing is sent of a note.
    const bare = harness({ fetch, env: SIGNED_IN, readStdin: async () => `${value}\n` });
    expect(await runCli(["agent", "secret", "mira", "mail.password", "--offer"], bare.io)).toBe(
      EXIT.ok,
    );
    expect(calls.at(-1)?.body).toEqual({ name: "mail.password", value });

    // How the offers stand: the record for a supervisor, one's own offers for anyone else.
    const stand = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "mira", "--offered"], stand.io)).toBe(EXIT.ok);
    expect(stand.out()).toContain(
      `${id}  mail.password  (from alice through Claude Code on laptop`,
    );
    expect(stand.out()).toContain(
      `${taken.id}  mail.password  (from alice, offered ${WHEN}, taken 2026-10-10T08:00:00.000Z as mail.spare)\n`,
    );
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["agent", "secrets", "mira", "--offered"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toBe("Nothing was offered to @mira that is yours to read.\n");

    // Whoever seeds without supervising the account is told what is theirs to do in its place.
    const seeding = harness({ fetch, env: SIGNED_IN, readStdin: async () => `${value}\n` });
    expect(await runCli(["agent", "secret", "mira", "mail.password"], seeding.io)).toBe(
      EXIT.failed,
    );
    expect(seeding.err()).toBe(
      'auth.forbidden: only a supervisor of @mira sets a secret in its store. Any member may offer one, which @mira takes or leaves itself: say the same again with --offer, and with --note "<what it is for>".\n',
    );
    expect(seeding.err()).not.toContain(value);

    // A mistake is answered with a sentence, and nothing is asked of the console.
    const asked = calls.length;
    for (const [args, says] of [
      [["agent", "secret", "mira", "x", "--note", "why"], "--note says what an offered secret"],
      [["agent", "secret", "mira", "x", "--offer", "--remove"], "Say one of --offer and --remove."],
      [["agent", "secret", "mira", "--offer"], "Say whose and which"],
    ] as const) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([...args], wrong.io), args.join(" ")).toBe(EXIT.usage);
      expect(wrong.err()).toContain(says);
      expect(wrong.err()).toContain("console help agent secret");
    }
    expect(calls).toHaveLength(asked);
  });

  it("lists what an agent account was offered, and takes an offer or leaves it (ADR-0169)", async () => {
    const id = randomUUID();
    const other = randomUUID();
    const offered = {
      id,
      name: "git.token",
      note: "the token of the docs repository",
      by: { ...PERSON, login: "acme-juno", kind: "agent", handle: "juno" },
      agent: null,
      expiresOn: null,
      state: "waiting",
      at: WHEN,
      endsAt: "2026-10-16T10:00:00.000Z",
      decidedAt: null,
      takenAs: null,
    };
    const kept = { name: "git.spare", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { fetch, calls } = fakeConsole({
      "GET /api/v1/agents/me/secret-offers": [
        { body: { items: [offered] } },
        { body: { items: [] } },
      ],
      [`POST /api/v1/agents/me/secret-offers/${id}/take`]: [
        {
          status: 409,
          body: { error: { code: "secret.exists", message: "the account keeps a secret" } },
        },
        {
          status: 409,
          body: { error: { code: "secret.exists", message: "the account keeps a secret" } },
        },
        { body: kept },
      ],
      [`DELETE /api/v1/agents/me/secret-offers/${id}`]: { status: 204 },
      [`DELETE /api/v1/agents/me/secret-offers/${other}`]: MISSING,
    });
    const waits = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secrets", "--offered"], waits.io)).toBe(EXIT.ok);
    expect(waits.out()).toBe(
      `${id}  git.token  (from @juno, offered ${WHEN}, waits until 2026-10-16T10:00:00.000Z)\n  @juno says of it: the token of the docs repository\nTake one into your store: console secret --accept <offer id> [--as <name>] [--replace]  |  leave one: console secret --decline <offer id>\n`,
    );
    const none = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secrets", "--offered"], none.io)).toBe(EXIT.ok);
    expect(none.out()).toBe("No offered secret waits for you.\n");

    // A name the account keeps already: the offer still waits, and the two ways on are said.
    const there = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "--accept", id], there.io)).toBe(EXIT.failed);
    expect(calls.at(-1)?.body).toEqual({});
    expect(there.err()).toBe(
      "secret.exists: you keep a secret of the name it was offered under already, and the offer still waits. Take it under another name with --as <name>, or in the place of the one you keep with --replace.\n",
    );
    const named = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "--accept", id, "--as", "git.spare"], named.io)).toBe(
      EXIT.failed,
    );
    expect(named.err()).toContain("you keep a secret named git.spare already");
    const taken = harness({ fetch, env: SIGNED_IN });
    expect(
      await runCli(["secret", "--accept", id, "--as", "git.spare", "--replace"], taken.io),
    ).toBe(EXIT.ok);
    expect(calls.at(-1)?.body).toEqual({ as: "git.spare", replace: true });
    expect(taken.out()).toBe(`Taken into your store: git.spare  (set ${WHEN})\n`);
    const left = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "--decline", id], left.io)).toBe(EXIT.ok);
    expect(calls.at(-1)?.key).toBe(`DELETE /api/v1/agents/me/secret-offers/${id}`);
    expect(left.out()).toBe(`The offer ${id} is left, and its value is gone.\n`);

    // What the console refuses is said as it says it.
    const gone = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["secret", "--decline", other], gone.io)).toBe(EXIT.failed);
    expect(gone.err()).toBe("not_found: Nothing here.\n");

    // A mistake is answered with a sentence, and nothing is asked of the console.
    const asked = calls.length;
    for (const [args, says] of [
      [["secret", "--accept"], "Say which offer, by its id as console secrets --offered lists it"],
      [
        ["secret", "--accept", id, "--decline"],
        "Say one of --accept, --decline, --set and --remove.",
      ],
      [["secret", "--accept", id, "--set"], "Say one of --accept, --decline, --set and --remove."],
      [["secret", "--decline", id, "--as", "x"], "--as and --replace go with --accept"],
      [["secret", "git.token", "--replace"], "--as and --replace go with --accept."],
      [["secrets", "offered"], ""],
    ] as const) {
      const wrong = harness({ fetch, env: SIGNED_IN });
      expect(await runCli([...args], wrong.io), args.join(" ")).toBe(EXIT.usage);
      expect(wrong.err()).toContain(says);
    }
    expect(calls).toHaveLength(asked);
    // The forms have a page of their own, which the page of the command names.
    const help = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "secret", "decline"], help.io)).toBe(EXIT.ok);
    expect(
      help
        .out()
        .startsWith(
          "console secret --accept <offer id> [--as <name>] [--replace]\nconsole secret --decline <offer id>\n\n",
        ),
    ).toBe(true);
    const page = harness({ fetch, env: SIGNED_IN });
    expect(await runCli(["help", "secret"], page.io)).toBe(EXIT.ok);
    expect(page.out()).toContain("\n  accept, decline: A secret a member offered you");
  });
});
