import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { oneTimeCode, oneTimeKeyOf } from "../runner/one-time-code.js";
import { EXIT } from "./cli.js";
import { type Clipboard, ClipboardError } from "./clipboard.js";
import { ME, PERSON, WHEN, WHEN_SAID } from "./testing/board.js";
import { accounts, cliAt, fakeConsole, MISSING, refusalOf } from "./testing/cli.js";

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
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/me": { body: ME },
      "GET /api/v1/agents/me/secrets": [{ body: { items: [kept] } }, { body: { items: [] } }],
      "GET /api/v1/agents/me/secrets/git.token": { body: { ...kept, value: "the-value" } },
      "PUT /api/v1/agents/me/secrets/git.token": { body: kept },
      "DELETE /api/v1/agents/me/secrets/git.token": { status: 204 },
    });
    const names = await cli("secrets");
    expect(names.out()).toBe(`git.token  (set ${WHEN_SAID}, ends on 2027-11-10)\n`);
    const none = await cli("secrets");
    expect(none.out()).toContain("No secret is kept yet");
    // The value and nothing else, for whatever reads it next.
    const read = await cli("secret git.token");
    expect(read.out()).toBe("the-value\n");
    // Set from what is typed unseen, never from an argument; the value is not said back.
    const set = await cli("secret git.token --set --expires 2027-11-10", {
      readStdin: async () => "typed-unseen\n",
    });
    expect(calls.at(-1)?.body).toEqual({ value: "typed-unseen", expiresOn: "2027-11-10" });
    expect(set.out()).toBe(`Kept: git.token  (set ${WHEN_SAID}, ends on 2027-11-10)\n`);
    expect(set.out()).not.toContain("typed-unseen");
    // Or from a file, whole, without the newline that ends it.
    await cli("secret git.token --set --file token.txt", {
      readFile: async (path) => {
        expect(path).toBe("token.txt");
        return "from-a-file\n";
      },
    });
    expect(calls.at(-1)?.body).toEqual({ value: "from-a-file" });
    await refuses("secret git.token --set", "No value was given", {
      exit: EXIT.failed,
      readStdin: async () => "\n",
    });
    const removed = await cli("secret git.token --remove");
    expect(removed.out()).toBe("The secret git.token is removed.\n");
    await refuses("secret", "Say which secret: console secret");
  });

  it("reads no secret for a word that goes with --set: --expires and --file without it are refused before the console is asked", async () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const value = ["never", "printed", "for", "a", "day"].join("-");
    const { calls, cli } = fakeConsole({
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
      const refused = await cli(words, { exit: EXIT.usage });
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

  describe("a secret on the system's clipboard (ADR-0207)", () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const value = ["copied", "not", "printed"].join("-");
    const asked = () =>
      fakeConsole({
        "GET /api/v1/agents/me/secrets/site.password": { body: { ...kept, value } },
        "GET /api/v1/agents/me/secrets/site.held": {
          body: { ...kept, name: "site.held", value, host: "accounts.example.com" },
        },
        "PUT /api/v1/agents/me/secrets/site.token": { body: { ...kept, name: "site.token" } },
      });

    it("is copied and taken off again in half a minute, with the host it belongs to said and never the value", async () => {
      const { cli } = asked();
      const copying = board();
      const copied = await cli("secret site.password --copy", {
        clipboard: copying.clipboard,
      });
      expect(copying.held()).toBe(value);
      expect(copying.done).toEqual(["copy", "later 30 of what it holds"]);
      expect(copied.out()).toBe(
        "The secret site.password is on the clipboard, and is taken off in 30 seconds: paste it into its field now.\n",
      );
      const asJson = await cli("secret site.password --copy --json", {
        clipboard: board().clipboard,
      });
      expect(JSON.parse(asJson.out())).toEqual({ copied: "site.password", seconds: 30 });
      // No relay asks the page for its host here: the host the secret belongs to is said with it,
      // for the agent to read the page's address against.
      const held = await cli("secret site.held --copy", { clipboard: board().clipboard });
      expect(held.out()).toBe(
        "The secret site.held is on the clipboard, and is taken off in 30 seconds: paste it into its field now, in a page of accounts.example.com, where it belongs, and in no other.\n",
      );
      const heldJson = await cli("secret site.held --copy --json", {
        clipboard: board().clipboard,
      });
      expect(JSON.parse(heldJson.out())).toEqual({
        copied: "site.held",
        seconds: 30,
        host: "accounts.example.com",
      });
      for (const said of [copied, asJson, held, heldJson]) {
        expect(`${said.out()}${said.err()}`).not.toContain(value);
      }
    });

    it("is kept from what the clipboard holds, which is emptied where the console refuses it too, and is never said", async () => {
      const { calls, cli } = asked();
      // What the clipboard holds is kept, the line break at its end dropped, and the clipboard emptied.
      const pasting = board(`${value}\r\n`);
      const pasted = await cli("secret site.token --set --from-clipboard", {
        clipboard: pasting.clipboard,
      });
      expect(calls.at(-1)).toMatchObject({
        key: "PUT /api/v1/agents/me/secrets/site.token",
        body: { value },
      });
      expect(pasting.done).toEqual(["read", "clear"]);
      expect(pasting.held()).toBe("");
      expect(pasted.out()).toBe(`Kept: site.token  (set ${WHEN_SAID})\n`);
      expect(`${pasted.out()}${pasted.err()}`).not.toContain(value);
      // What the console refuses leaves nothing on the clipboard either.
      const refusing = board(value);
      const refused = await cliAt(
        fakeConsole({
          "PUT /api/v1/agents/me/secrets/site.token": refusalOf(
            409,
            "secret.too_many",
            "As many as one may.",
          ),
        }).fetch,
        "secret site.token --set --from-clipboard",
        {
          clipboard: { ...refusing.clipboard, clear: async () => Promise.reject(new Error("x")) },
          exit: EXIT.failed,
        },
      );
      expect(refused.err()).toContain("secret.too_many");
      expect(refused.err()).toContain("The clipboard could not be emptied");
      const emptied = board(value);
      const refusedAgain = await fakeConsole({
        "PUT /api/v1/agents/me/secrets/site.token": MISSING,
      }).cli("secret site.token --set --from-clipboard", {
        clipboard: emptied.clipboard,
        exit: EXIT.failed,
      });
      expect(emptied.done).toEqual(["read", "clear"]);
      expect(emptied.held()).toBe("");
      expect(`${refusedAgain.out()}${refusedAgain.err()}`).not.toContain(value);
    });

    it("is not kept from a clipboard with no text or a system with none, and what its program could not do is said without it", async () => {
      const { calls, cli, refuses } = asked();
      // An empty clipboard keeps nothing, a system with no clipboard says so, and what the
      // system's programs could not do is said in their sentence.
      await refuses("secret site.token --set --from-clipboard", "The clipboard holds no text", {
        exit: EXIT.failed,
        clipboard: board("\n").clipboard,
      });
      await refuses(
        "secret site.token --set --from-clipboard",
        "knows no way to this system's clipboard",
        { exit: EXIT.failed },
      );
      expect(calls).toEqual([]);
      const broken = await cli("secret site.password --copy", {
        clipboard: {
          ...board().clipboard,
          copy: async () => {
            throw new ClipboardError("No program for the clipboard is on this machine.");
          },
        },
        exit: EXIT.failed,
      });
      expect(broken.err()).toBe("No program for the clipboard is on this machine.\n");
      expect(broken.err()).not.toContain(value);
    });

    it("is one thing at a time, and is kept from the clipboard with --set alone", async () => {
      const { calls, refuses } = asked();
      // One thing at a time, and the clipboard only with --set.
      await refuses(
        "secret site.password --copy --set",
        "Say one of --set, --copy, --host and --remove",
      );
      await refuses(
        "secret site.password --copy --remove",
        "Say one of --set, --copy, --host and --remove",
      );
      await refuses(
        "secret site.password --copy --host a.example",
        "Say one of --set, --copy, --host and --remove",
      );
      await refuses(
        "secret site.password --from-clipboard",
        "--from-clipboard goes with --set, in the place of --file",
      );
      await refuses(
        "secret site.password --set --from-clipboard --file x",
        "--from-clipboard goes with --set, in the place of --file",
      );
      expect(calls).toEqual([]);
    });
  });

  describe("an authenticator key's one-time code on the clipboard (ADR-0258)", () => {
    const kept = { name: "site.totp", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const key = ["JBSW", "Y3DP", "EHPK", "3PXP"].join("");
    const address = `otpauth://totp/Example:bolt?secret=${key}&digits=8&period=60&algorithm=SHA256`;
    const password = ["no", "key", "at", "all", "!"].join(" ");
    const asked = () =>
      fakeConsole({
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
    /** A moment a code of half a minute begins at. */
    const plenty = 1_700_000_010_000;
    /** Neither the key nor a code is in anything a run printed. */
    const saysNone = (...runs: { out(): string; err(): string }[]): void => {
      for (const said of runs) {
        const printed = `${said.out()}${said.err()}`;
        for (const value of [key, address, codeOf(key, plenty), codeOf(address, plenty)]) {
          expect(printed).not.toContain(value);
        }
      }
    };

    it("is the code of the moment, copied with the host it is pasted at said, and never the key", async () => {
      const { cli } = asked();
      const copying = board();
      const copied = await cli("secret site.totp --copy --code", {
        clipboard: copying.clipboard,
        now: () => plenty,
      });
      expect(copying.held()).toBe(codeOf(key, plenty));
      expect(copying.held()).toMatch(/^\d{6}$/);
      expect(copying.done).toEqual(["copy", "later 30 of what it holds"]);
      expect(copied.out()).toBe(
        "The one-time code of site.totp is on the clipboard, and is taken off in 30 seconds: paste it into its field now, in a page of accounts.example.com, where it belongs, and in no other.\n",
      );
      const asJson = await cli("secret site.totp --copy --code --json", {
        clipboard: board().clipboard,
        now: () => plenty,
      });
      expect(JSON.parse(asJson.out())).toEqual({
        copied: "site.totp",
        code: true,
        seconds: 30,
        host: "accounts.example.com",
      });
      saysNone(copied, asJson);
    });

    it("is the next one where the code of the moment has under fifteen seconds left", async () => {
      const { cli } = asked();
      // A code with under fifteen seconds left is not the one copied: the next one is waited for.
      let clock = 1_700_000_010_000 + 16_000;
      const slept: number[] = [];
      const late = board();
      const waited = await cli("secret site.totp --copy --code", {
        clipboard: late.clipboard,
        now: () => clock,
        sleep: async (ms) => {
          slept.push(ms);
          clock += ms;
        },
      });
      expect(slept).toEqual([14_050]);
      expect(late.held()).toBe(codeOf(key, clock));
      expect(late.held()).not.toBe(codeOf(key, clock - 14_050));
      saysNone(waited);
    });

    it("is read from an authenticator's address as the address says, which itself is not copied", async () => {
      const { cli } = asked();
      // A key kept as an authenticator's address is read with what the address says of its codes,
      // and is copied as its code alone: without --code nothing is copied.
      const long = board();
      const addressed = await cli("secret site.address --copy --code", {
        clipboard: long.clipboard,
        now: () => plenty,
      });
      expect(long.held()).toBe(codeOf(address, plenty));
      expect(long.held()).toMatch(/^\d{8}$/);
      expect(addressed.out()).toBe(
        "The one-time code of site.address is on the clipboard, and is taken off in 30 seconds: paste it into its field now.\n",
      );
      const bare = board();
      const keyOnly = await cli("secret site.address --copy", {
        clipboard: bare.clipboard,
        exit: EXIT.failed,
      });
      expect(keyOnly.err()).toBe(
        "The secret site.address is an authenticator's address, and its key goes into no page: console secret site.address --copy --code copies its one-time code. Nothing was copied.\n",
      );
      expect(bare.done).toEqual([]);
      saysNone(addressed, keyOnly);
    });

    it("is waited for under half its time where it is good for less than half a minute", async () => {
      const { cli } = asked();
      // A key whose codes are good for less than half a minute waits for under half their time.
      for (const [left, waits] of [
        [6_000, []],
        [4_000, [4_050]],
      ] as const) {
        let at = 1_700_000_010_000 - left;
        const naps: number[] = [];
        await cli("secret site.quick --copy --code", {
          clipboard: board().clipboard,
          now: () => at,
          sleep: async (ms) => {
            naps.push(ms);
            at += ms;
          },
        });
        expect(naps, String(left)).toEqual(waits);
      }
    });

    it("is there of no password, and of no key that counts where it does not tell the time", async () => {
      const { cli } = asked();
      // What reads as no key has no code: a password, and a key that counts where it does not tell the time.
      for (const name of ["site.password", "site.counter"]) {
        const none = board();
        const refused = await cli(`secret "${name}" --copy --code`, {
          clipboard: none.clipboard,
          exit: EXIT.failed,
        });
        expect(refused.err(), name).toContain("does not read as an authenticator key");
        expect(none.done, name).toEqual([]);
        saysNone(refused);
      }
    });

    it("is asked for with --copy alone", async () => {
      const { refuses } = asked();
      // --code is the clipboard's alone.
      await refuses("secret site.totp --code", "--code goes with --copy");
      await refuses("secret site.totp --set --code", "--code goes with --copy");
      await refuses("secret site.totp --host a.example --code", "--code goes with --copy");
      await refuses("secret site.totp --remove --code", "--code goes with --copy");
    });
  });

  it("says the host a secret belongs to, and lists each secret with its host (ADR-0208)", async () => {
    const kept = { name: "site.password", setAt: WHEN, seeded: false, expiresOn: null, host: null };
    const { calls, cli, refuses } = fakeConsole({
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
    const listed = await cli("secrets");
    expect(listed.out()).toBe(
      `site.password  (set ${WHEN_SAID}, belongs to accounts.example.com)\nother  (set ${WHEN_SAID})\n`,
    );
    const said = await cli("secret site.password --host Accounts.Example.com");
    expect(calls.at(-1)).toMatchObject({
      key: "PUT /api/v1/agents/me/secrets/site.password/host",
      body: { host: "accounts.example.com" },
    });
    expect(said.out()).toBe(
      "The secret site.password belongs to accounts.example.com from now on: your browser types it at no other host.\n",
    );
    // A whole address is taken for its host, and none takes the host away.
    await cli("secret site.password --host http://localhost:8080/sign-in?next=/");
    expect(calls.at(-1)?.body).toEqual({ host: "localhost:8080" });
    const cleared = await cli("secret site.password --host none");
    expect(calls.at(-1)?.body).toEqual({ host: null });
    expect(cleared.out()).toContain("belongs to no host now");
    // What is no host is said so, and nothing is sent.
    const before = calls.length;
    for (const none of ["two words", "", "https://", "a/b", `${"a".repeat(300)}.example`]) {
      await refuses(
        `secret site.password --host "${none}"`,
        "--host takes a host as a page's address has it",
      );
    }
    expect(calls.length).toBe(before);
  });

  it("tells an agent account that asks for its own secrets as a supervisor would which command is its own", async () => {
    const refusal = refusalOf(
      403,
      "auth.forbidden",
      "Only a supervisor of the agent account may do this.",
    );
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
    const own = await asItself.cli("agent secrets @mira", { exit: EXIT.failed });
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
    const other = await another.cli("agent secrets juno", { exit: EXIT.failed });
    expect(other.err()).toContain(
      "auth.forbidden: Only a supervisor of the agent account may do this.",
    );
    expect(other.err()).not.toContain("console secrets");
    const person = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/secrets": refusal,
      "GET /api/v1/me": { body: ME },
    });
    const member = await person.cli("agent secrets mira", { exit: EXIT.failed });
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
    const { calls, cli, refuses } = fakeConsole({
      ...accounts("mira"),
      "GET /api/v1/agents/mira/secrets": { body: { items: [seeded] } },
      "PUT /api/v1/agents/mira/secrets/mail.password": { body: seeded },
      "DELETE /api/v1/agents/mira/secrets/mail.password": { status: 204 },
    });
    const names = await cli("agent secrets @mira");
    expect(names.out()).toBe(`mail.password  (set ${WHEN_SAID}, seeded by a supervisor)\n`);
    const seed = await cli("agent secret mira mail.password", {
      readStdin: async () => "first-password\n",
    });
    expect(calls.at(-1)?.body).toEqual({ value: "first-password" });
    expect(seed.out()).toContain("Seeded for @mira, which alone reads it back: mail.password");
    expect(seed.out()).not.toContain("first-password");
    const removed = await cli("agent secret mira mail.password --remove");
    expect(calls.at(-1)?.key).toBe("DELETE /api/v1/agents/mira/secrets/mail.password");
    expect(removed.out()).toBe("The secret mail.password of @mira is removed.\n");
    await refuses("agent secret mira", "Say whose and which: console agent secret");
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
    const refusal = refusalOf(403, "auth.forbidden", "Only a supervisor may do this.");
    const { calls, cli } = fakeConsole({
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
    const offer = await cli(
      'agent secret @mira mail.password --offer --note " for the support mailbox " --expires 2027-11-10',
      { readStdin: async () => `${value}\n` },
    );
    expect(calls.at(-1)?.key).toBe("POST /api/v1/agents/mira/secret-offers");
    expect(calls.at(-1)?.body).toEqual({
      name: "mail.password",
      value,
      note: "for the support mailbox",
      expiresOn: "2027-11-10",
    });
    expect(offer.out()).toBe(
      `Offered to @mira, which is told and takes it into its store or leaves it: ${id}  mail.password  (from alice through Claude Code on laptop, offered ${WHEN_SAID}, waits until 2026-10-16 10:00Z, ends on 2027-11-10)\n  alice says of it: for the support mailbox\nNothing @mira keeps changed, and nobody is answered the value. How it stands: console agent secrets mira --offered\n`,
    );
    expect(offer.out()).not.toContain(value);
    // With nothing said of it, nothing is sent of a note.
    await cli("agent secret mira mail.password --offer", {
      readStdin: async () => `${value}\n`,
    });
    expect(calls.at(-1)?.body).toEqual({ name: "mail.password", value });

    // How the offers stand: the record for a supervisor, one's own offers for anyone else.
    const stand = await cli("agent secrets mira --offered");
    expect(stand.out()).toContain(
      `${id}  mail.password  (from alice through Claude Code on laptop`,
    );
    expect(stand.out()).toContain(
      `${taken.id}  mail.password  (from alice, offered ${WHEN_SAID}, taken 2026-10-10 08:00Z as mail.spare)\n`,
    );
    const none = await cli("agent secrets mira --offered");
    expect(none.out()).toBe("Nothing was offered to @mira that is yours to read.\n");

    // Whoever seeds without supervising the account is told what is theirs to do in its place.
    const seeding = await cli("agent secret mira mail.password", {
      readStdin: async () => `${value}\n`,
      exit: EXIT.failed,
    });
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
      const wrong = await cli([...args], { exit: EXIT.usage });
      expect(wrong.err()).toContain(says);
      expect(wrong.err()).toContain("agent secret <handle> <name> --offer ");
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
    const { calls, cli, refuses } = fakeConsole({
      "GET /api/v1/agents/me/secret-offers": [
        { body: { items: [offered] } },
        { body: { items: [] } },
      ],
      [`POST /api/v1/agents/me/secret-offers/${id}/take`]: [
        refusalOf(409, "secret.exists", "the account keeps a secret"),
        refusalOf(409, "secret.exists", "the account keeps a secret"),
        { body: kept },
      ],
      [`DELETE /api/v1/agents/me/secret-offers/${id}`]: { status: 204 },
      [`DELETE /api/v1/agents/me/secret-offers/${other}`]: MISSING,
    });
    const waits = await cli("secrets --offered");
    expect(waits.out()).toBe(
      `${id}  git.token  (from @juno, offered ${WHEN_SAID}, waits until 2026-10-16 10:00Z)\n  @juno says of it: the token of the docs repository\nTake one into your store: console secret --accept <offer id> [--as <name>] [--replace]  |  leave one: console secret --decline <offer id>\n`,
    );
    const none = await cli("secrets --offered");
    expect(none.out()).toBe("No offered secret waits for you.\n");

    // A name the account keeps already: the offer still waits, and the two ways on are said.
    const there = await cli(`secret --accept ${id}`, { exit: EXIT.failed });
    expect(calls.at(-1)?.body).toEqual({});
    expect(there.err()).toBe(
      "secret.exists: you keep a secret of the name it was offered under already, and the offer still waits. Take it under another name with --as <name>, or in the place of the one you keep with --replace.\n",
    );
    await refuses(
      `secret --accept ${id} --as git.spare`,
      "you keep a secret named git.spare already",
      { exit: EXIT.failed },
    );
    const taken = await cli(`secret --accept ${id} --as git.spare --replace`);
    expect(calls.at(-1)?.body).toEqual({ as: "git.spare", replace: true });
    expect(taken.out()).toBe(`Taken into your store: git.spare  (set ${WHEN_SAID})\n`);
    const left = await cli(`secret --decline ${id}`);
    expect(calls.at(-1)?.key).toBe(`DELETE /api/v1/agents/me/secret-offers/${id}`);
    expect(left.out()).toBe(`The offer ${id} is left, and its value is gone.\n`);

    // What the console refuses is said as it says it.
    const gone = await cli(`secret --decline "${other}"`, { exit: EXIT.failed });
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
      await refuses([...args], says);
    }
    expect(calls).toHaveLength(asked);
  });
});
