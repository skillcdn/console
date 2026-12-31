import { REST_ROUTES, SECRET_HEADER, textOfFile } from "@skillcdn/console/api";
import { type SecretFound, secretFlags, secretsIn, secretsSaid } from "@skillcdn/console/runner";
import type { Context, MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { Secrets } from "../auth/secrets.js";
import type { Database } from "../db/client.js";
import {
  noteSaid,
  type OpenedSecret,
  type SaidTo,
  secretValuesOf,
} from "../db/queries/agent-secrets.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { Access } from "./auth.js";
import { jsonOfPart } from "./form.js";
import { answering, routeName } from "./points.js";
import type { AppEnv } from "./request-context.js";

// A secret does not leave in what an agent writes (ADR-0398). Whatever an agent account or a
// person's agent sends the console to keep or to hand on, a comment, a task, a report, a
// decision, a document, a file of text, a message to another member, a plugin's command, is
// looked through here once, before the route does anything with it: for the values of the
// account's own store, as they are kept, and for what is a credential by its form alone
// (`secret-forms.ts` in the package). A person who writes on the pages is not looked over.
//
// Held here and not at each route, so that a new one is looked through without anybody thinking
// of it: a route that takes a secret for what it is, or carries what no agent wrote, is named
// below with why, and `words-held.int.test.ts` walks every other.

/** The routes whose body is not looked through, each with why. */
export const NOT_LOOKED_THROUGH: Readonly<Record<string, string>> = {
  // What is sent there is a secret, and is kept as one.
  [`PUT ${REST_ROUTES.agents}/me/secrets/:name`]: "a secret for the account's store",
  [`PUT ${REST_ROUTES.agents}/:handle/secrets/:name`]: "a secret for the account's store",
  [`POST ${REST_ROUTES.agents}/:handle/product-sign-ins`]: "a sign-in, sealed",
  [`POST ${REST_ROUTES.agents}/:handle/product-sign-ins/linking/code`]: "a code of a sign-in",
  [`PUT ${REST_ROUTES.plugins}/:key/secrets/:name`]: "a secret for a plugin's store",
  [`PUT ${REST_ROUTES.plugins}/:key/secrets/:name/keys/:under`]: "a secret for a plugin's store",
  [`PUT ${REST_ROUTES.projects}/:key/pack-token`]: "a token, sealed",
  [`PUT ${REST_ROUTES.workspacePackToken}`]: "a token, sealed",
  [`POST ${REST_ROUTES.connect}/claim`]: "what the connection is claimed with",
  // What is sent there answers what is held, and keeps none of it.
  [`POST ${REST_ROUTES.agents}/me/words`]: "looked through by the route itself",
  // What the account's runner sends of its own, and of what others wrote; what it says of the
  // session is cleaned of every secret before it is sent, and never refused.
  [`PUT ${REST_ROUTES.agents}/me/runner`]: "how the runner stands",
  [`PUT ${REST_ROUTES.agents}/me/runner/left`]: "a conversation, sealed",
  [`POST ${REST_ROUTES.agents}/me/sessions`]: "the transcript, cleaned by the runner",
  [`POST ${REST_ROUTES.agents}/me/sessions/:id/events`]: "the transcript, cleaned by the runner",
  [`POST ${REST_ROUTES.agents}/me/sessions/:id/files`]: "the transcript, cleaned by the runner",
  [`POST ${REST_ROUTES.agents}/me/sessions/:id/end`]: "the transcript, cleaned by the runner",
  [`POST ${REST_ROUTES.agents}/me/reports`]: "a turn, cleaned by the route",
  [`POST ${REST_ROUTES.agents}/me/signals`]: "what somebody wrote at a messenger",
  [`POST ${REST_ROUTES.agents}/me/writers`]: "who wrote at a messenger",
};

const OFFER = `POST ${REST_ROUTES.agents}/:handle/secret-offers`;
/** The routes whose body is a secret in one field and words in the others: all but that field is looked through, for its value too. */
const SECRET_FIELD: Readonly<Record<string, string>> = { [OFFER]: "value" };

const OUTSIDE = "somebody outside may read it there";
/**
 * Where nothing lets a secret through, each with why: a plugin may hand what it takes to
 * somebody outside, and the note of an offer stands in the clear beside what is sealed.
 */
export const NOTHING_OPENS: Readonly<Record<string, string>> = {
  [`POST ${REST_ROUTES.plugins}/:key/commands/:name`]: OUTSIDE,
  [`POST ${REST_ROUTES.plugins}/:key/invoke`]: OUTSIDE,
  [`POST ${REST_ROUTES.plugins}/:key/files`]: OUTSIDE,
  [`ANY ${REST_ROUTES.plugins}/:key/x/:name`]: OUTSIDE,
  [`ANY ${REST_ROUTES.plugins}/:key/x/:name/*`]: OUTSIDE,
  [OFFER]: "a note is kept as it is written",
};

const READS: ReadonlySet<string> = new Set(["GET", "HEAD", "OPTIONS"]);
/** What keeps two texts apart, so that the end of one and the beginning of the next are no value. */
const APART = "\u0000";
/** Where a byte of nothing says that a file is no text. */
const TELLS_BINARY = 8 * 1024;
/**
 * Where on the board an address of the API is, as the record says it, `/projects/web`, and the
 * agent account it is for: by who that is and never in the address, which would outlast them.
 */
const placeOf = (path: string): { readonly place: string; readonly to?: SaidTo } => {
  const [, , , first = "", second = ""] = path.split("/");
  return first === "projects"
    ? { place: `/projects/${second}` }
    : { place: `/${first}`, ...(first === "agents" ? { to: { handle: second } } : {}) };
};

/** What was written holds a secret, and was not taken. Its message names each, and shows none. */
export class WordsHeldError extends Error {
  override readonly name = "WordsHeldError";
  readonly code = "secret.in_words";

  constructor(held: readonly SecretFound[], closed: string | undefined) {
    super(
      `What was written holds ${secretsSaid(held)}, so nothing was done with it. ${
        closed !== undefined
          ? `Take it out: ${closed}.`
          : `Take it out, or, where the person it is from asked for it here, write it again with ${secretFlags(held)}.`
      }`,
    );
  }
}

/** The same access, which leaves on the request who it found asks: whose words are looked through. */
export function notingAsker(access: Access): Access {
  const caller: Access["caller"] = async (c) => {
    const found = await access.caller(c);
    c.set("asker", found ?? null);
    return found;
  };
  return { ...access, caller, person: async (c) => (await caller(c))?.person };
}

/** The secrets several texts hold, each text for itself. */
export const secretsAmong = (
  texts: readonly string[],
  store: readonly OpenedSecret[],
): readonly SecretFound[] => secretsIn(texts.join(APART), store);

/**
 * Every text of what was sent: as it came, since a route may keep it or hand it on so, and
 * where it is JSON the strings in it besides, its keys among them, as they read.
 */
function textsOf(raw: string, read: (raw: string) => unknown): readonly string[] {
  let json: unknown;
  try {
    json = read(raw);
  } catch {
    return [raw];
  }
  return [raw, ...textsOfJson(json)];
}

function textsOfJson(json: unknown): readonly string[] {
  const texts: string[] = [];
  // Without recursion: how deep it goes is for whoever sent it to say.
  const left: unknown[] = [json];
  for (let one = left.pop(); one !== undefined; one = left.pop()) {
    if (typeof one === "string") {
      texts.push(one);
    } else if (Array.isArray(one)) {
      for (const item of one) {
        left.push(item);
      }
    } else if (typeof one === "object" && one !== null) {
      for (const [key, value] of Object.entries(one)) {
        texts.push(key);
        left.push(value);
      }
    }
  }
  return texts;
}

/**
 * A file as it reads: in UTF-16 where its mark says so and in UTF-8 otherwise, with a sign for
 * each byte that is none, since a log holds colours and half a letter as well as a token. A
 * binary file is taken as it is: one with a byte of nothing near its beginning.
 */
function textIn(bytes: Uint8Array): string {
  const isMarked =
    (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  return !isMarked && bytes.subarray(0, TELLS_BINARY).includes(0) ? "" : textOfFile(bytes);
}

/** Every text of a form: its words, the names of its files, and the files that are text. */
async function textsOfForm(form: FormData): Promise<readonly string[]> {
  const texts: string[] = [];
  for (const value of form.values()) {
    if (typeof value === "string") {
      texts.push(...textsOf(value, (part) => jsonOfPart(part)));
    } else {
      texts.push(value.name, textIn(new Uint8Array(await value.arrayBuffer())));
    }
  }
  return texts;
}

/** What was sent beside a secret, and the secret. A body that is no such thing is the route's to refuse. */
function besideSecret(
  raw: string,
  field: string,
): { readonly texts: readonly string[]; readonly secret?: string } {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return { texts: [] };
  }
  const { [field]: secret, ...rest } =
    typeof json === "object" && json !== null ? (json as Record<string, unknown>) : {};
  return { texts: textsOfJson(rest), ...(typeof secret === "string" ? { secret } : {}) };
}

export interface LookingDependencies {
  readonly database: Database;
  readonly secrets: Secrets;
  /** Which notes whom it found (`notingAsker`). */
  readonly access: Access;
  readonly clock: Clock;
  readonly logger: Logger;
}

/**
 * Looks what an agent wrote through for a secret when the route reads it, which it does once it
 * decided who asks: nobody is told what a member who may not write would have been. A body that
 * is held does not read, so the route does nothing, and whatever it answers for a body that does
 * not read, the refusal is answered in its place.
 */
export function lookingThrough(dependencies: LookingDependencies): MiddlewareHandler<AppEnv> {
  const { database, secrets, access, clock, logger } = dependencies;

  const look = async (
    c: Context<AppEnv>,
    route: string,
    texts: readonly string[],
    sealed?: string,
  ) => {
    // Every route asks before it reads, but for one that answers anybody.
    const asker = c.get("asker") ?? (await access.caller(c));
    const account = asker?.person.kind === "agent";
    if (asker === undefined || (!account && !access.presentsToken(c))) {
      return;
    }
    const store = account ? await secretValuesOf(database, secrets, asker.person.id) : [];
    const own = secretsAmong(texts, store);
    // Said as what it is, and never by the name sent with it, which may be the value itself.
    const found =
      own.length > 0 || sealed === undefined
        ? own
        : secretsAmong(texts, [{ name: "value", value: sealed }]).map(({ name }) => ({
            name,
            what: "the value it offers",
          }));
    const closed = NOTHING_OPENS[route];
    const named =
      closed !== undefined
        ? []
        : (c.req.header(SECRET_HEADER) ?? "").split(",").map((name) => name.trim());
    const held = found.filter(({ name }) => !named.includes(name));
    if (held.length > 0) {
      logger.info(
        {
          person: asker.person.id,
          secrets: held.map(({ name }) => name),
          route,
          requestId: c.get("requestId"),
        },
        "words with a secret in them were not taken",
      );
      throw new WordsHeldError(held, closed);
    }
    if (account && found.length > 0) {
      await noteSaid(database, {
        account: asker.person,
        names: found.map(({ name }) => name),
        actor: {
          id: asker.person.id,
          ...(asker.token === undefined ? {} : { agent: asker.token.name }),
        },
        ...placeOf(c.req.path),
        now: clock.now(),
      });
    }
  };

  return async (c, next) => {
    const answers = READS.has(c.req.method) ? undefined : answering(matchedRoutes(c));
    const route = answers === undefined ? undefined : routeName(answers);
    if (route === undefined || Object.hasOwn(NOT_LOOKED_THROUGH, route)) {
      await next();
      return;
    }
    let failed: { readonly error: unknown } | undefined;
    const looked = async (texts: readonly string[], sealed?: string): Promise<void> => {
      try {
        await look(c, route, texts, sealed);
      } catch (error) {
        failed = { error };
        throw error;
      }
    };
    const { req } = c;
    const text = req.text.bind(req);
    const formData = req.formData.bind(req);
    req.text = async () => {
      const raw = await text();
      const field = SECRET_FIELD[route];
      if (field === undefined) {
        await looked(textsOf(raw, (body) => JSON.parse(body)));
      } else {
        const { texts, secret } = besideSecret(raw, field);
        await looked(texts, secret);
      }
      return raw;
    };
    req.json = async () => JSON.parse(await req.text());
    req.formData = async () => {
      const form = await formData();
      await looked(await textsOfForm(form));
      return form;
    };
    await next();
    // Whatever the route made of a body it could not read.
    if (failed !== undefined) {
      throw failed.error;
    }
  };
}
