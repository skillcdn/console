// The routes of an agent account's secret store (docs/specs/rest/agent-secrets.md, "The secret
// store"; ADR-0087): the account reads, writes and removes its own, on a session of its own; a
// supervisor seeds one write-only, removes one, and reads the account's record of them. A value
// is answered to the account alone, on the one route that reads it, and is never logged.
//
// And the routes of a secret offered to an account (ADR-0169): any member who sees the account
// offers one, which is kept sealed apart from the store and answered to nobody; the account
// lists what waits, and takes one into its store or leaves it, on a session of its own.
//
// And the routes of a sign-in approved for an account (ADR-0331): a supervisor approves one,
// lists them and takes one back; the account, on a session of its own, lists them.

import {
  isSecretName,
  MAX_AGENT_SECRET_BYTES,
  MAX_AGENT_SECRETS,
  MAX_SECRET_APPROVALS,
  MAX_SECRET_OFFER_NOTE_LENGTH,
  MAX_SECRET_OFFERS_BY_ONE,
  MAX_SECRET_OFFERS_KEPT,
  MAX_SECRET_OFFERS_WAITING,
  REST_ROUTES,
  type RestAgentSecret,
  type RestAgentSecretAccesses,
  type RestAgentSecretApproval,
  type RestAgentSecretApprovals,
  type RestAgentSecretOffer,
  type RestAgentSecretOffers,
  type RestAgentSecrets,
  type RestAgentSecretValue,
  type RestAgentWords,
  restAgentSecretApprovalInputSchema,
  restAgentSecretHostInputSchema,
  restAgentSecretInputSchema,
  restAgentSecretOfferInputSchema,
  restAgentSecretOfferTakeInputSchema,
  restAgentWordsInputSchema,
  SECRET_OFFER_DAYS,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import { calledInWords, sendSignal } from "../db/queries/agent-runners.js";
import {
  approveSecret,
  listSecretApprovals,
  revokeSecretApproval,
  type SecretApprovalRecord,
} from "../db/queries/agent-secret-approvals.js";
import {
  leaveSecretOffer,
  listSecretOffers,
  offerSecret,
  type SecretOfferRecord,
  secretApprovedWake,
  secretOfferWake,
  secretRemovedWake,
  secretRevokedWake,
  secretSeedWake,
  takeSecretOffer,
} from "../db/queries/agent-secret-offers.js";
import {
  bindSecret,
  listSecretAccesses,
  listSecrets,
  noteSaid,
  readSecret,
  removeSecret,
  SecretError,
  type SecretRecord,
  secretValuesOf,
  seedSecret,
  setSecret,
} from "../db/queries/agent-secrets.js";
import type { Actor } from "../db/queries/events.js";
import type { PersonRecord } from "../db/queries/people.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import { statusOf } from "../refusals.js";
import { createAgentGuards, noSuchAgent, type Seen } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, type AccessCaller, foreignOrigin, signInRequired } from "./auth.js";
import { askedOf, takes } from "./query.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";
import { secretsAmong } from "./words-held.js";

export interface AgentSecretsRestDependencies {
  readonly database: Database;
  readonly access: Access;
  /** Seals the values; left out where nobody signs in, and then there is no store. */
  readonly secrets: Secrets | undefined;
  readonly clock: Clock;
  readonly logger: Logger;
}

const MAX_BODY_BYTES = 64 * 1024;
/** What the words of a message may weigh: more than any messenger takes of them. */
const MAX_WORDS_BYTES = 256 * 1024;
/** How many lines of the record one page carries when none is asked for, and the most it may. */
const ACCESSES_PAGE = 50;
const MAX_ACCESSES_PAGE = 200;
const accessesQuery = z.object({
  before: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(MAX_ACCESSES_PAGE).default(ACCESSES_PAGE),
});

const restSecret = (secret: SecretRecord): RestAgentSecret => ({
  name: secret.name,
  setAt: secret.setAt.toISOString(),
  seeded: secret.seeded,
  expiresOn: secret.expiresOn ?? null,
  host: secret.host ?? null,
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const restOffer = (offer: SecretOfferRecord): RestAgentSecretOffer => ({
  id: offer.id,
  name: offer.name,
  note: offer.note ?? null,
  by: offer.by === undefined ? null : restPerson(offer.by),
  agent: offer.agent ?? null,
  expiresOn: offer.expiresOn ?? null,
  state: offer.state,
  at: offer.at.toISOString(),
  endsAt: offer.endsAt.toISOString(),
  decidedAt: offer.decidedAt?.toISOString() ?? null,
  takenAs: offer.takenAs ?? null,
});

const restApproval = (approval: SecretApprovalRecord): RestAgentSecretApproval => ({
  id: approval.id,
  name: approval.name,
  host: approval.host,
  within: approval.within,
  by: approval.by === undefined ? null : restPerson(approval.by),
  agent: approval.agent ?? null,
  at: approval.at.toISOString(),
});

/** What of the store answers 404 where it is not there; every other refusal of it is a 409. */

/** Who a change is attributed to: the member, and the agent they act as when with a token. */
const actorOf = (caller: AccessCaller): Actor =>
  caller.token === undefined
    ? { id: caller.person.id }
    : { id: caller.person.id, agent: caller.token.name };

export function registerAgentSecretsRest(
  app: Hono<AppEnv>,
  dependencies: AgentSecretsRestDependencies,
): void {
  const { database, access, secrets, clock, logger } = dependencies;
  const OWN = `${REST_ROUTES.agents}/me/secrets`;
  const THEIRS = `${REST_ROUTES.agents}/:handle/secrets`;
  const OWN_OFFERS = `${REST_ROUTES.agents}/me/secret-offers`;
  const THEIR_OFFERS = `${REST_ROUTES.agents}/:handle/secret-offers`;
  const OWN_APPROVALS = `${REST_ROUTES.agents}/me/secret-approvals`;
  const THEIR_APPROVALS = `${REST_ROUTES.agents}/:handle/secret-approvals`;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const wordsTooLarge = bodyLimit({
    maxSize: MAX_WORDS_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  const invalid = (c: Context<AppEnv>, message: string): Response =>
    c.json(errorBody("request.invalid", message), 400);
  const noSuchSecret = (c: Context<AppEnv>): Response =>
    c.json(errorBody("secret.not_found", "The account keeps no secret of that name."), 404);
  const failure = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof SecretError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    throw error;
  };
  /** The secret's name in the path, or nothing for text that is not one. */
  const nameOf = (c: Context<AppEnv>): string | undefined => {
    const name = c.req.param("name") ?? "";
    return isSecretName(name) ? name : undefined;
  };
  /** What a `PUT` carries: the value within its bound, and the day it ends on; or the refusal. */
  const inputOf = async (
    c: Context<AppEnv>,
  ): Promise<{ readonly value: string; readonly expiresOn: string | null } | Response> => {
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSecretInputSchema.safeParse(json);
    if (!parsed.success) {
      // Never the value back: only that it, or the day, does not read.
      return invalid(c, "value: a text of at least one character; expiresOn: a day, or null.");
    }
    if (Buffer.byteLength(parsed.data.value, "utf8") > MAX_AGENT_SECRET_BYTES) {
      return c.json(
        errorBody(
          "secret.too_large",
          `A secret's value is at most ${MAX_AGENT_SECRET_BYTES} bytes.`,
        ),
        400,
      );
    }
    return { value: parsed.data.value, expiresOn: parsed.data.expiresOn ?? null };
  };

  /**
   * The account asking of its own store, or the refusal. The store is an agent account's, and
   * is read by the account itself: on a session of its own, a browser's or its command's, never
   * with a token it made for an agent of its own, so that what such an agent holds reads none
   * of the account's secrets. A change on a browser's session comes from the console's own pages.
   */
  const owning = async (
    c: Context<AppEnv>,
    changes: boolean,
  ): Promise<{ readonly caller: AccessCaller; readonly secrets: Secrets } | Response> => {
    if (changes && !access.presentsToken(c) && !access.fromOwnPages(c)) {
      return foreignOrigin(c);
    }
    const caller = await access.caller(c);
    if (caller === undefined || secrets === undefined) {
      return signInRequired(c);
    }
    if (caller.person.kind !== "agent") {
      return noSuchAgent(c);
    }
    if (caller.token !== undefined) {
      return c.json(
        errorBody(
          "secret.own_session",
          "The secret store is read by the account itself, signed in, not with a token it made.",
        ),
        403,
      );
    }
    return { caller, secrets };
  };

  const guards = createAgentGuards(database, access);
  /** What a guard found, and the store beside it: none on a console nobody signs in to. */
  const withStore = (c: Context<AppEnv>, found: Seen): (Seen & { secrets: Secrets }) | Response =>
    secrets === undefined ? signInRequired(c) : { ...found, secrets };
  /** The agent account a supervisor asks about, with a session or a token, and the store; or the refusal. */
  const supervising = async (c: Context<AppEnv>, changes: boolean) => {
    const found = await guards.supervising(c, changes);
    return found instanceof Response ? found : withStore(c, found);
  };
  /** The same of a member who sees the account, and whether they supervise it. */
  const seeing = async (c: Context<AppEnv>, changes: boolean) => {
    const found = await guards.seeing(c, changes);
    return found instanceof Response ? found : withStore(c, found);
  };

  /**
   * Tells an account of what a supervisor did to its store (ADR-0196): a wake of the console's
   * own, at once, as an offer's is. The store is changed whether the wake is sent or not, and
   * the account's listing and its record have the change either way.
   */
  const tellOfStore = async (
    c: Context<AppEnv>,
    agent: PersonRecord,
    told: {
      readonly key: string;
      readonly text: string;
      readonly secret: string;
      /** Whom the text names. */
      readonly by: PersonRecord;
    },
    now: Date,
  ): Promise<void> => {
    try {
      await sendSignal(database, {
        account: agent,
        kind: "wake",
        by: undefined,
        source: "console",
        key: told.key,
        text: told.text,
        names: [calledInWords(told.by)],
        set: undefined,
        now,
      });
    } catch (error) {
      logger.error(
        { err: error, agent: agent.id, secret: told.secret, requestId: c.get("requestId") },
        "the wake of a secret a supervisor changed was not sent",
      );
    }
  };

  const noSuchOffer = (c: Context<AppEnv>): Response =>
    c.json(errorBody("secret.offer_not_found", "No such offer waits for the account."), 404);
  /** The id in the path, an offer's or an approval's, or nothing for text that is not one. */
  const idOf = (c: Context<AppEnv>): string | undefined => {
    const id = c.req.param("id") ?? "";
    return UUID.test(id) ? id.toLowerCase() : undefined;
  };

  // What the account itself was offered (ADR-0169), on a session of its own as its store is
  // read. Registered before the routes that take a handle, of which `me` is none.
  app.get(OWN_OFFERS, async (c) => {
    const found = await owning(c, false);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentSecretOffers = {
      items: (
        await listSecretOffers(database, found.caller.person.id, {
          waiting: true,
          limit: MAX_SECRET_OFFERS_WAITING,
          now: clock.now(),
        })
      ).map(restOffer),
    };
    return c.json(body);
  });

  app.post(`${OWN_OFFERS}/:id/take`, tooLarge, async (c) => {
    const found = await owning(c, true);
    if (found instanceof Response) {
      return found;
    }
    const id = idOf(c);
    if (id === undefined) {
      return noSuchOffer(c);
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSecretOfferTakeInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(
        c,
        "as: a name of lowercase letters, digits, dots, hyphens and underscores; replace: true or false.",
      );
    }
    try {
      const taken = await takeSecretOffer(database, found.secrets, {
        accountId: found.caller.person.id,
        offerId: id,
        as: parsed.data.as,
        replace: parsed.data.replace === true,
        actor: actorOf(found.caller),
        limit: MAX_AGENT_SECRETS,
        now: clock.now(),
      });
      // The names, never the value.
      logger.info(
        {
          person: found.caller.person.id,
          offer: id,
          secret: taken.secret.name,
          requestId: c.get("requestId"),
        },
        "an offered secret was taken by its account",
      );
      return c.json(restSecret(taken.secret));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${OWN_OFFERS}/:id`, async (c) => {
    const found = await owning(c, true);
    if (found instanceof Response) {
      return found;
    }
    const id = idOf(c);
    if (id === undefined) {
      return noSuchOffer(c);
    }
    try {
      const left = await leaveSecretOffer(database, {
        accountId: found.caller.person.id,
        offerId: id,
        now: clock.now(),
      });
      logger.info(
        {
          person: found.caller.person.id,
          offer: id,
          secret: left.name,
          requestId: c.get("requestId"),
        },
        "an offered secret was left by its account",
      );
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  // A member's part: a secret offered to an account they see, which changes nothing of what the
  // account keeps, and what they may read of the account's record of its offers.
  app.post(THEIR_OFFERS, tooLarge, async (c) => {
    const found = await seeing(c, true);
    if (found instanceof Response) {
      return found;
    }
    if (found.agent.id === found.caller.person.id) {
      return c.json(
        errorBody("secret.offer_own", "An account sets a secret of its own itself, signed in."),
        409,
      );
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSecretOfferInputSchema.safeParse(json);
    if (!parsed.success) {
      // Never the value back, nor the note: only what each must be.
      return invalid(
        c,
        `name: lowercase letters, digits, dots, hyphens and underscores; value: a text of at least one character; note: one line of at most ${MAX_SECRET_OFFER_NOTE_LENGTH} characters; expiresOn: a day, or null.`,
      );
    }
    if (Buffer.byteLength(parsed.data.value, "utf8") > MAX_AGENT_SECRET_BYTES) {
      return c.json(
        errorBody(
          "secret.too_large",
          `A secret's value is at most ${MAX_AGENT_SECRET_BYTES} bytes.`,
        ),
        400,
      );
    }
    const now = clock.now();
    let offer: SecretOfferRecord;
    try {
      offer = await offerSecret(database, found.secrets, {
        accountId: found.agent.id,
        name: parsed.data.name,
        value: parsed.data.value,
        note: parsed.data.note ?? null,
        expiresOn: parsed.data.expiresOn ?? null,
        actor: actorOf(found.caller),
        waiting: MAX_SECRET_OFFERS_WAITING,
        byOne: MAX_SECRET_OFFERS_BY_ONE,
        days: SECRET_OFFER_DAYS,
        kept: MAX_SECRET_OFFERS_KEPT,
        now,
      });
    } catch (error) {
      return failure(c, error);
    }
    // The name, never the value, nor what the offerer wrote.
    logger.info(
      {
        person: found.caller.person.id,
        agent: found.agent.id,
        offer: offer.id,
        secret: offer.name,
        requestId: c.get("requestId"),
      },
      "a secret was offered to an agent account",
    );
    // The account is told at once: a wake of the console's own, which says who offers, under
    // which name, and the commands. The offer is kept whether the wake is or not, and the
    // account's listing has it either way.
    try {
      await sendSignal(database, {
        account: found.agent,
        kind: "wake",
        by: undefined,
        source: "console",
        key: `secret-offer:${offer.id}`,
        text: secretOfferWake(offer, found.caller.person, found.supervised),
        names: [calledInWords(found.caller.person)],
        set: undefined,
        now,
      });
    } catch (error) {
      logger.error(
        { err: error, agent: found.agent.id, offer: offer.id, requestId: c.get("requestId") },
        "the wake of an offered secret was not sent",
      );
    }
    return c.json(restOffer(offer), 201);
  });

  app.get(THEIR_OFFERS, async (c) => {
    const found = await seeing(c, false);
    if (found instanceof Response) {
      return found;
    }
    // A supervisor reads the account's record whole; any other member, what they offered it
    // themselves, and so nothing anyone else wrote.
    const body: RestAgentSecretOffers = {
      items: (
        await listSecretOffers(database, found.agent.id, {
          waiting: false,
          by: found.supervised ? undefined : found.caller.person.id,
          limit: MAX_SECRET_OFFERS_KEPT + MAX_SECRET_OFFERS_WAITING,
          now: clock.now(),
        })
      ).map(restOffer),
    };
    return c.json(body);
  });

  // The sign-ins approved for the account (ADR-0331), read by its browser's tool, on a session of
  // its own. It approves none for itself: `me` is no handle, and nobody supervises themselves.
  app.get(OWN_APPROVALS, async (c) => {
    const found = await owning(c, false);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentSecretApprovals = {
      items: (await listSecretApprovals(database, found.caller.person.id)).map(restApproval),
    };
    return c.json(body);
  });

  app.get(THEIR_APPROVALS, async (c) => {
    const found = await supervising(c, false);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentSecretApprovals = {
      items: (await listSecretApprovals(database, found.agent.id)).map(restApproval),
    };
    return c.json(body);
  });

  app.post(THEIR_APPROVALS, tooLarge, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSecretApprovalInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(
        c,
        "name: a secret's name; host: the host of the sign-in, and within: the host of the page that shows it, another one, each as a browser says a page's (id.example.com).",
      );
    }
    const { name, host, within } = parsed.data;
    const now = clock.now();
    let approved: Awaited<ReturnType<typeof approveSecret>>;
    try {
      approved = await approveSecret(database, {
        accountId: found.agent.id,
        name,
        signIn: { host, within },
        actor: actorOf(found.caller),
        limit: MAX_SECRET_APPROVALS,
        now,
      });
    } catch (error) {
      return failure(c, error);
    }
    const { approval, made } = approved;
    if (made) {
      logger.info(
        {
          person: found.caller.person.id,
          agent: found.agent.id,
          approval: approval.id,
          secret: name,
          requestId: c.get("requestId"),
        },
        "a sign-in was approved by a supervisor",
      );
      // The account waits for this one: it is told at once, and fills where it was refused.
      await tellOfStore(
        c,
        found.agent,
        {
          key: `secret-approved:${approval.id}`,
          text: secretApprovedWake(approval, found.caller.person),
          secret: name,
          by: found.caller.person,
        },
        now,
      );
    }
    return c.json(restApproval(approval), made ? 201 : 200);
  });

  app.delete(`${THEIR_APPROVALS}/:id`, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const id = idOf(c);
    if (id === undefined) {
      return failure(c, new SecretError("secret.approval_not_found"));
    }
    const now = clock.now();
    let revoked: Awaited<ReturnType<typeof revokeSecretApproval>>;
    try {
      revoked = await revokeSecretApproval(database, {
        accountId: found.agent.id,
        approvalId: id,
        actor: actorOf(found.caller),
        now,
      });
    } catch (error) {
      return failure(c, error);
    }
    logger.info(
      {
        person: found.caller.person.id,
        agent: found.agent.id,
        approval: id,
        secret: revoked.name,
        requestId: c.get("requestId"),
      },
      "an approved sign-in was taken back by a supervisor",
    );
    await tellOfStore(
      c,
      found.agent,
      {
        key: `secret-revoked:${id}`,
        text: secretRevokedWake(revoked, found.caller.person),
        secret: revoked.name,
        by: found.caller.person,
      },
      now,
    );
    return c.body(null, 204);
  });

  // The account's own store. Registered before the routes that take a handle, of which `me` is none.
  app.get(OWN, async (c) => {
    const found = await owning(c, false);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentSecrets = {
      items: (await listSecrets(database, found.caller.person.id)).map(restSecret),
    };
    return c.json(body);
  });

  app.get(`${OWN}/:name`, async (c) => {
    const found = await owning(c, false);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return noSuchSecret(c);
    }
    try {
      const secret = await readSecret(database, found.secrets, {
        accountId: found.caller.person.id,
        name,
        actor: actorOf(found.caller),
        now: clock.now(),
      });
      // The name, never the value.
      logger.info(
        { person: found.caller.person.id, secret: name, requestId: c.get("requestId") },
        "a secret was read by its account",
      );
      const body: RestAgentSecretValue = { ...restSecret(secret), value: secret.value };
      return c.json(body);
    } catch (error) {
      return failure(c, error);
    }
  });

  app.put(`${OWN}/:name`, tooLarge, async (c) => {
    const found = await owning(c, true);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return invalid(c, "name: lowercase letters, digits, dots, hyphens and underscores.");
    }
    const input = await inputOf(c);
    if (input instanceof Response) {
      return input;
    }
    try {
      const secret = await setSecret(database, found.secrets, {
        accountId: found.caller.person.id,
        name,
        value: input.value,
        expiresOn: input.expiresOn,
        actor: actorOf(found.caller),
        seeded: false,
        limit: MAX_AGENT_SECRETS,
        now: clock.now(),
      });
      logger.info(
        { person: found.caller.person.id, secret: name, requestId: c.get("requestId") },
        "a secret was set by its account",
      );
      return c.json(restSecret(secret));
    } catch (error) {
      return failure(c, error);
    }
  });

  // The host a secret belongs to (ADR-0208), said by the account itself: by its browser's
  // first use of the secret, taken only where it has none yet, or by its command where the
  // service moved. `null` for none.
  app.put(`${OWN}/:name/host`, tooLarge, async (c) => {
    const found = await owning(c, true);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return noSuchSecret(c);
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentSecretHostInputSchema.safeParse(json);
    if (!parsed.success) {
      return invalid(
        c,
        "host: a host as a browser says a page's, its name with the port where the address names one (github.com, localhost:8080), or null; first: true or false.",
      );
    }
    try {
      const secret = await bindSecret(database, {
        accountId: found.caller.person.id,
        name,
        host: parsed.data.host,
        first: parsed.data.first,
      });
      // The name, as for every other act on the store: what the account sent stays out of the log.
      logger.info(
        { person: found.caller.person.id, secret: name, requestId: c.get("requestId") },
        "a secret's host was said by its account",
      );
      return c.json(restSecret(secret));
    } catch (error) {
      return failure(c, error);
    }
  });

  app.delete(`${OWN}/:name`, async (c) => {
    const found = await owning(c, true);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return noSuchSecret(c);
    }
    try {
      await removeSecret(database, {
        accountId: found.caller.person.id,
        name,
        actor: actorOf(found.caller),
        seeded: false,
        now: clock.now(),
      });
      return c.body(null, 204);
    } catch (error) {
      return failure(c, error);
    }
  });

  // A supervisor's part: the names, a secret seeded write-only, one removed, and the record.
  // Never a value: nothing here opens one.
  app.get(THEIRS, async (c) => {
    const found = await supervising(c, false);
    if (found instanceof Response) {
      return found;
    }
    const body: RestAgentSecrets = {
      items: (await listSecrets(database, found.agent.id)).map(restSecret),
    };
    return c.json(body);
  });

  app.put(`${THEIRS}/:name`, tooLarge, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return invalid(c, "name: lowercase letters, digits, dots, hyphens and underscores.");
    }
    const input = await inputOf(c);
    if (input instanceof Response) {
      return input;
    }
    const now = clock.now();
    let seeded: { readonly secret: SecretRecord; readonly replaced: boolean };
    try {
      seeded = await seedSecret(database, found.secrets, {
        accountId: found.agent.id,
        name,
        value: input.value,
        expiresOn: input.expiresOn,
        actor: actorOf(found.caller),
        limit: MAX_AGENT_SECRETS,
        now,
      });
    } catch (error) {
      return failure(c, error);
    }
    logger.info(
      {
        person: found.caller.person.id,
        agent: found.agent.id,
        secret: name,
        requestId: c.get("requestId"),
      },
      "a secret was seeded by a supervisor",
    );
    // The account is told at once (ADR-0196): who, the name and the day, never the value.
    await tellOfStore(
      c,
      found.agent,
      {
        key: `secret-seed:${name}`,
        text: secretSeedWake(seeded.secret, found.caller.person, seeded.replaced),
        secret: name,
        by: found.caller.person,
      },
      now,
    );
    return c.json(restSecret(seeded.secret));
  });

  app.delete(`${THEIRS}/:name`, async (c) => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const name = nameOf(c);
    if (name === undefined) {
      return noSuchSecret(c);
    }
    const now = clock.now();
    try {
      await removeSecret(database, {
        accountId: found.agent.id,
        name,
        actor: actorOf(found.caller),
        seeded: true,
        now,
      });
    } catch (error) {
      return failure(c, error);
    }
    // A secret taken out is told too (ADR-0196), so that the account that finds none where it
    // kept one knows whose decision it was. One that was not there tells nobody.
    await tellOfStore(
      c,
      found.agent,
      {
        key: `secret-removed:${name}`,
        text: secretRemovedWake(name, found.caller.person),
        secret: name,
        by: found.caller.person,
      },
      now,
    );
    return c.body(null, 204);
  });

  // Words the account is about to say at a messenger, which the console does not carry
  // (ADR-0398): its command asks before it sends them. What they hold is answered by its name,
  // and what the account lets through is noted before it is said.
  app.post(`${REST_ROUTES.agents}/me/words`, wordsTooLarge, async (c) => {
    const own = await owning(c, true);
    if (own instanceof Response) {
      return own;
    }
    let json: unknown;
    try {
      json = await c.req.json();
    } catch {
      return invalid(c, "The request body is not readable JSON.");
    }
    const parsed = restAgentWordsInputSchema.safeParse(json);
    if (!parsed.success) {
      // Never the words back: only what of them does not read.
      return invalid(
        c,
        "texts: a few texts; said: the names of secrets, the place, a messenger's name, and to, a member's login.",
      );
    }
    const { texts, said } = parsed.data;
    const accountId = own.caller.person.id;
    const found = secretsAmong(texts, await secretValuesOf(database, own.secrets, accountId));
    const held = found.filter(({ name }) => !(said?.secrets ?? []).includes(name));
    if (said !== undefined && held.length === 0) {
      await noteSaid(database, {
        account: own.caller.person,
        names: found.map(({ name }) => name),
        actor: actorOf(own.caller),
        place: said.place,
        to: said.to === undefined ? undefined : { login: said.to },
        now: clock.now(),
      });
    }
    const body: RestAgentWords = { held: held.map(({ name, what }) => ({ name, what })) };
    return c.json(body);
  });

  app.get(`${REST_ROUTES.agents}/:handle/secret-accesses`, takes(accessesQuery), async (c) => {
    const found = await supervising(c, false);
    if (found instanceof Response) {
      return found;
    }
    const query = askedOf(c, accessesQuery);
    if (!query.success) {
      return invalid(c, `before: a line's id; limit: from 1 to ${MAX_ACCESSES_PAGE}.`);
    }
    const listed = await listSecretAccesses(database, found.agent.id, {
      before: query.data.before,
      limit: query.data.limit,
    });
    const body: RestAgentSecretAccesses = {
      items: listed.items.map((line) => ({
        id: line.id,
        name: line.name,
        action: line.action,
        by: line.by === undefined ? null : restPerson(line.by),
        agent: line.agent ?? null,
        seeded: line.seeded,
        host: line.signIn?.host ?? null,
        within: line.signIn?.within ?? null,
        place: line.place ?? null,
        to: line.to === undefined ? null : restPerson(line.to),
        at: line.at.toISOString(),
      })),
      more: listed.more,
      total: listed.total,
    };
    return c.json(body);
  });
}
