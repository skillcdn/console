import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createSecrets, sealJson } from "../auth/secrets.js";
import { openSignInTicket, sealSignInTicket, TICKET_TTL_MS, ticketRowId } from "./tickets.js";

// The ticket of a sign-in at the front door (ADR-0362), by itself: what opens one, and the many
// things that do not.

const ONE = "0196f3a2-7c1e-7d4b-9a53-2f6c1b8e4d10";
const TWO = "0196f3a2-7c1e-7d4b-9a53-2f6c1b8e4d11";
const CHALLENGE = "c".repeat(43);
const NOW = new Date("2026-11-10T09:00:00.000Z");
const later = (ms: number): Date => new Date(NOW.getTime() + ms);

/** Drawn as the test runs: nothing here is shaped like a secret somebody could have kept. */
const drawn = (): string => randomBytes(36).toString("base64url");
const before = drawn();
const deployment = createSecrets(before);
const account = {
  accountId: "1001",
  login: "Alice",
  name: "Alice Example",
  avatarUrl: "https://avatars.example/alice.png",
  domain: "acme.test",
  email: undefined,
};
const issued = (workspace = ONE) =>
  sealSignInTicket(deployment, { workspace, provider: "gh", account, challenge: CHALLENGE }, NOW);
const sealed = (workspace = ONE): string => issued(workspace).sealed;

describe("a sign-in ticket", () => {
  it("says who signed in, to the workspace it was sealed for, and nothing of a domain", () => {
    const ticket = openSignInTicket(deployment, ONE, sealed(), NOW);
    expect(ticket).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      provider: "gh",
      account: {
        accountId: "1001",
        login: "Alice",
        name: "Alice Example",
        avatarUrl: "https://avatars.example/alice.png",
        email: undefined,
      },
      challenge: CHALLENGE,
      expiresAt: later(TICKET_TTL_MS),
    });
    expect(JSON.stringify(ticket)).not.toContain("acme.test");
  });

  it("is drawn anew each time, and looks like nothing", () => {
    const [first, second] = [sealed(), sealed()];
    expect(first).not.toBe(second);
    expect(first).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(openSignInTicket(deployment, ONE, first, NOW)?.id).not.toBe(
      openSignInTicket(deployment, ONE, second, NOW)?.id,
    );
  });

  it("opens for no other workspace", () => {
    expect(openSignInTicket(deployment, TWO, sealed(), NOW)).toBeUndefined();
    expect(openSignInTicket(deployment, TWO, sealed(TWO), NOW)).toBeDefined();
    expect(openSignInTicket(deployment, "", sealed(), NOW)).toBeUndefined();
  });

  it("is over a minute after it was sealed", () => {
    const ticket = sealed();
    expect(openSignInTicket(deployment, ONE, ticket, later(TICKET_TTL_MS - 1))).toBeDefined();
    expect(openSignInTicket(deployment, ONE, ticket, later(TICKET_TTL_MS))).toBeUndefined();
    expect(TICKET_TTL_MS).toBe(60_000);
  });

  it("is sealed with what its row is written from: what names it, and its end", () => {
    const ticket = issued();
    expect(ticket.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(ticket.expiresAt).toEqual(later(TICKET_TTL_MS));
    expect(openSignInTicket(deployment, ONE, ticket.sealed, NOW)).toMatchObject({
      id: ticket.id,
      expiresAt: ticket.expiresAt,
    });
  });

  it("names its row by 128 bits of the ticket's digest, which nobody finds a second ticket for", () => {
    // Whoever holds the secret seals as many tickets as they like, to look for one whose name is
    // that of a row issued to themselves: how far off that is, is how long the name is. Written
    // out here, so that no shorter one passes: the first half of a SHA-256.
    expect(ticketRowId("v1.a-ticket-as-sealed")).toBe("290ce61a-b0eb-859d-2527-49538ea0d493");
  });

  it("names its row by the ticket as sealed, and by nothing its sealer could write in it", () => {
    const ticket = issued();
    expect(ticket.id).toBe(ticketRowId(ticket.sealed));
    // The same words sealed again are another ticket, with another row.
    expect(issued().id).not.toBe(ticket.id);
    // Whoever holds the secret reads a ticket and seals a second that claims to be it, an id
    // written wherever one could be: what opens names its own row, and not the first's.
    const claimed = sealJson(
      deployment,
      "workspace-ticket",
      {
        id: ticket.id,
        jti: ticket.id,
        aud: ONE,
        provider: "gh",
        account: { accountId: "1002", login: "bob" },
        challenge: CHALLENGE,
        exp: ticket.expiresAt.getTime(),
      },
      ticket.expiresAt,
    );
    const opened = openSignInTicket(deployment, ONE, claimed, NOW);
    expect(opened?.account.login).toBe("bob");
    expect(opened?.id).toBe(ticketRowId(claimed));
    expect(opened?.id).not.toBe(ticket.id);
    // A ticket spelled another way, where a reader lenient with its letters still opens it, has
    // no row either: the row is the ticket's letter for letter.
    for (const spelled of [
      `${ticket.sealed}=`,
      ticket.sealed.replaceAll("-", "+").replaceAll("_", "/"),
    ]) {
      if (spelled !== ticket.sealed) {
        expect(openSignInTicket(deployment, ONE, spelled, NOW)?.id).not.toBe(ticket.id);
      }
    }
  });

  it("opens under the deployment's secret and the one it had before, and under no other", () => {
    const workspace = createSecrets(drawn());
    expect(openSignInTicket(workspace, ONE, sealed(), NOW)).toBeUndefined();
    // While a secret is replaced (ADR-0127) a ticket is read under both, as everything sealed is.
    const now = drawn();
    const rotated = createSecrets(now, before);
    expect(openSignInTicket(rotated, ONE, sealed(), NOW)?.account.login).toBe("Alice");
    // It is sealed under the one in use: the process that still runs on the one before reads none.
    const fresh = sealSignInTicket(
      rotated,
      { workspace: ONE, provider: "gh", account, challenge: CHALLENGE },
      NOW,
    ).sealed;
    expect(openSignInTicket(rotated, ONE, fresh, NOW)).toBeDefined();
    expect(openSignInTicket(createSecrets(now), ONE, fresh, NOW)).toBeDefined();
    expect(openSignInTicket(deployment, ONE, fresh, NOW)).toBeUndefined();
  });

  it("is nothing another purpose sealed, though the words are a ticket's", () => {
    const exp = NOW.getTime() + TICKET_TTL_MS;
    const words = {
      aud: ONE,
      provider: "gh",
      account: { accountId: "1001", login: "Alice" },
      challenge: CHALLENGE,
      exp,
    };
    expect(
      openSignInTicket(
        deployment,
        ONE,
        sealJson(deployment, "workspace-ticket", words, later(TICKET_TTL_MS)),
        NOW,
      ),
    ).toBeDefined();
    for (const purpose of [
      "login",
      "front-door-login",
      "workspace-login",
      "workspace-secret",
    ] as const) {
      expect(
        openSignInTicket(
          deployment,
          ONE,
          sealJson(deployment, purpose, words, later(TICKET_TTL_MS)),
          NOW,
        ),
      ).toBeUndefined();
    }
  });

  it("is nothing where what was sealed is not a ticket's words", () => {
    const exp = NOW.getTime() + TICKET_TTL_MS;
    const words = {
      aud: ONE,
      provider: "gh",
      account: { accountId: "1001", login: "Alice" },
      challenge: CHALLENGE,
      exp,
    };
    const open = (value: unknown, until = later(TICKET_TTL_MS)) =>
      openSignInTicket(
        deployment,
        ONE,
        sealJson(deployment, "workspace-ticket", value, until),
        NOW,
      );
    expect(open(words)).toBeDefined();
    for (const wrong of [
      { ...words, aud: 7 },
      { ...words, provider: "elsewhere" },
      { ...words, challenge: "short" },
      { ...words, account: { login: "Alice" } },
      { ...words, account: { accountId: "", login: "Alice" } },
      { ...words, account: { accountId: "1001", login: "a".repeat(321) } },
      { ...words, exp: "soon" },
      // What it says of its own end is held to, whatever the seal around it allows.
      { ...words, exp: NOW.getTime() },
      "a ticket",
      null,
      [],
    ]) {
      expect(open(wrong, later(10 * TICKET_TTL_MS))).toBeUndefined();
    }
    for (const sealedOther of [
      "",
      "v1.",
      "v1.AAAA",
      "v2.AAAA",
      sealed().slice(0, -2),
      `${sealed()}A`,
    ]) {
      expect(openSignInTicket(deployment, ONE, sealedOther, NOW)).toBeUndefined();
    }
  });
});
