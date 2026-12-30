// The sign-in of its product an agent account at the console works with (ADR-0386, ADR-0387,
// docs/specs/runner/at-the-console.md): linked and taken away by a person who supervises the
// account, from the console's own pages and by nothing else, so that no token of theirs and no
// agent that works for them hands on what is theirs alone to give. What is read of one is that
// it is there, whose hand linked it and until when; no route answers a sign-in, whoever asks.

import {
  HOSTED_DRIVERS,
  type HostedDriver,
  REST_ROUTES,
  type RestProductSignIns,
  restProductSignInCodeInputSchema,
  restProductSignInFileInputSchema,
  restProductSignInLinkInputSchema,
} from "@skillcdn/console/api";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import { roleOf } from "../db/queries/hosting.js";
import type { PersonRecord } from "../db/queries/people.js";
import {
  answerLinking,
  beginLinking,
  endLinking,
  linkingOf,
  linkSignIn,
  SignInError,
  signInsOf,
  unlinkSignIn,
} from "../db/queries/product-sign-ins.js";
import { signInOfText } from "../hosting/sign-in-files.js";
import type { Clock } from "../ports/clock.js";
import { statusOf } from "../refusals.js";
import { createAgentGuards } from "./agent-guards.js";
import { errorBody } from "./app.js";
import { type Access, sessionRequired } from "./auth.js";
import type { AppEnv } from "./request-context.js";
import { restPerson } from "./rest-shapes.js";

export interface ProductSignInsRestDependencies {
  readonly database: Database;
  readonly access: Access;
  /** What seals a sign-in; nothing where the deployment has no signing in, and nothing is linked. */
  readonly secrets: Secrets | undefined;
  readonly clock: Clock;
}

/** The most a request's body is, as the API's other words: a sign-in's file, whose quotes JSON writes as two characters each, is within half of it. */
const MAX_BODY_BYTES = 256 * 1024;

/** Why a text a person brought is no sign-in of the product, in words that say nothing of the text. */
const NOT_A_SIGN_IN = {
  unread: "The text is not the file: it is no JSON object.",
  not_it: "The file holds no sign-in of this product.",
  key: "The file holds a key for the product's API and no sign-in through its page, which its cloud asks for.",
} as const;

export function registerProductSignInsRest(
  app: Hono<AppEnv>,
  dependencies: ProductSignInsRestDependencies,
): void {
  const { database, access, secrets, clock } = dependencies;
  const { reading, supervising } = createAgentGuards(database, access);
  const ALL = `${REST_ROUTES.agents}/:handle/product-sign-ins`;
  const LINKING = `${ALL}/linking`;

  const tooLarge = bodyLimit({
    maxSize: MAX_BODY_BYTES,
    onError: (c) => c.json(errorBody("request.too_large", "The request body is too large."), 413),
  });
  // What is wrong with a body is said by its field, and never with what it held.
  const invalid = (c: Context<AppEnv>, field: string): Response =>
    c.json(errorBody("request.invalid", `${field} cannot be read.`), 400);

  const answer = async (
    c: Context<AppEnv>,
    agent: PersonRecord,
    reader: PersonRecord,
  ): Promise<Response> => {
    const [items, linking] = await Promise.all([
      signInsOf(database, agent.id, clock.now()),
      linkingOf(database, agent.id),
    ]);
    const yours = linking?.startedBy.id === reader.id;
    const over = linking !== undefined && linking.endsAt.getTime() <= clock.now().getTime();
    const body: RestProductSignIns = {
      items: items.map((item) => ({
        driver: item.driver,
        form: item.form,
        standing: item.standing,
        linkedBy: restPerson(item.linkedBy),
        linkedAt: item.linkedAt.toISOString(),
        endsAt: item.endsAt?.toISOString() ?? null,
      })),
      linking:
        linking === undefined
          ? null
          : {
              driver: linking.driver,
              state: over ? "failed" : linking.state,
              startedBy: restPerson(linking.startedBy),
              yours,
              endsAt: linking.endsAt.toISOString(),
              // Whoever signs in at the link with the code signs the account in: they are for
              // the eyes of the one who began it, and of nobody who looks beside them.
              link: yours && !over ? (linking.link ?? null) : null,
              code: yours && !over ? (linking.code ?? null) : null,
              takesCode: linking.takesCode,
              problem: over ? "expired" : (linking.problem ?? null),
            },
    };
    c.header("cache-control", "no-store");
    return c.json(body);
  };

  /** A person who supervises the account, at the console's own pages; or the refusal. */
  const byHand = async (
    c: Context<AppEnv>,
  ): Promise<{ readonly person: PersonRecord; readonly agent: PersonRecord } | Response> => {
    const found = await supervising(c, true);
    if (found instanceof Response) {
      return found;
    }
    const { caller, agent } = found;
    if (caller.token !== undefined || caller.command !== undefined || !access.fromOwnPages(c)) {
      return sessionRequired(c);
    }
    // An agent account that supervises another has no sign-in of its own to give away.
    return caller.person.kind === "person"
      ? { person: caller.person, agent }
      : c.json(
          errorBody("auth.forbidden", "Only a person links the sign-in of an account's product."),
          403,
        );
  };
  /** Whether anything here runs accounts, without which no sign-in is asked of anybody. */
  const nothingRuns = async (c: Context<AppEnv>, agent: PersonRecord) =>
    (await roleOf(database, agent.workspaceId, clock.now())).up
      ? undefined
      : c.json(
          errorBody("agent.no_hosting", "Nothing runs agent accounts at this console now."),
          409,
        );
  const bodyOf = async (c: Context<AppEnv>): Promise<unknown> =>
    c.req.json().catch(() => undefined);
  const refused = (c: Context<AppEnv>, error: unknown): Response => {
    if (error instanceof SignInError) {
      return c.json(errorBody(error.code, error.message), statusOf(error.code));
    }
    throw error;
  };

  app.get(ALL, async (c) => {
    const found = await reading(c);
    return found instanceof Response ? found : answer(c, found.agent, found.caller.person);
  });

  // The file a machine keeps the product's sign-in in, brought by its person.
  app.post(ALL, tooLarge, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const parsed = restProductSignInFileInputSchema.safeParse(await bodyOf(c));
    if (!parsed.success) {
      return invalid(c, "The file");
    }
    const { person, agent } = found;
    const none = await nothingRuns(c, agent);
    if (none !== undefined || secrets === undefined) {
      return none ?? sessionRequired(c);
    }
    const { driver, text } = parsed.data;
    const read = signInOfText(driver, text);
    if ("problem" in read) {
      return c.json(errorBody("agent.sign_in_unread", NOT_A_SIGN_IN[read.problem]), 400);
    }
    await linkSignIn(database, secrets, {
      account: agent,
      driver,
      form: "file",
      files: read.files,
      by: person,
      now: clock.now(),
    });
    return answer(c, agent, person);
  });

  // A sign-in at the product's own page: begun, answered with the code it gave, or let go of.
  app.post(LINKING, tooLarge, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const parsed = restProductSignInLinkInputSchema.safeParse(await bodyOf(c));
    if (!parsed.success) {
      return invalid(c, "The product");
    }
    const { person, agent } = found;
    const none = await nothingRuns(c, agent);
    if (none !== undefined) {
      return none;
    }
    await beginLinking(database, {
      account: agent,
      driver: parsed.data.driver,
      by: person,
      now: clock.now(),
    });
    return answer(c, agent, person);
  });
  app.post(`${LINKING}/code`, tooLarge, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const parsed = restProductSignInCodeInputSchema.safeParse(await bodyOf(c));
    if (!parsed.success || secrets === undefined) {
      return invalid(c, "The code");
    }
    try {
      await answerLinking(database, secrets, {
        account: found.agent,
        by: found.person,
        code: parsed.data.code,
        now: clock.now(),
      });
    } catch (error) {
      return refused(c, error);
    }
    return answer(c, found.agent, found.person);
  });
  app.delete(LINKING, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    await endLinking(database, found.agent.id);
    return answer(c, found.agent, found.person);
  });

  // After the one above, whose word is no product's name.
  app.delete(`${ALL}/:driver`, async (c) => {
    const found = await byHand(c);
    if (found instanceof Response) {
      return found;
    }
    const driver = c.req.param("driver");
    try {
      await unlinkSignIn(database, {
        account: found.agent,
        driver: (HOSTED_DRIVERS as readonly string[]).includes(driver)
          ? (driver as HostedDriver)
          : "",
        by: found.person,
        now: clock.now(),
      });
    } catch (error) {
      return refused(c, error);
    }
    return answer(c, found.agent, found.person);
  });
}
