import * as z from "zod/mini";
import { HOSTED_DRIVERS } from "./agent-hosting.js";
import { restPersonSchema } from "./schemas.js";

// The sign-in of its product an agent account at the console works with (ADR-0386, ADR-0387,
// docs/specs/runner/at-the-console.md): linked by a person who supervises the account, for that
// account alone. Here is what the console says of one, which is never the sign-in.

/** How long a sign-in that was begun waits for its person, in minutes: as long as the codes the products give. */
export const LINK_MINUTES = 15;

/**
 * How long what the product gave for one is kept at the most, its link and its code, in minutes:
 * the wait for its role, the wait for its person, and two rounds of the worker's sweep, which
 * ends one whose role went away.
 */
export const LINK_KEPT_MINUTES = 2 * LINK_MINUTES + 30;

/** How long one that came to nothing is kept after its end, with who began it and why, in hours: what the account's page says of it. */
export const LINK_FAILED_HOURS = 24;

/** The most a sign-in's file holds, in characters. */
export const MAX_SIGN_IN_TEXT = 64 * 1024;

/** The most a code holds that a person brings back from a product's page. */
export const MAX_LINK_CODE = 4096;

/** How a sign-in came: through the product's own page, or as the file a machine keeps it in. */
export const SIGN_IN_FORMS = ["page", "file"] as const;
export type SignInForm = (typeof SIGN_IN_FORMS)[number];

/**
 * How a linked sign-in stands: it is good as far as the console knows (`good`); the product said
 * that nobody is signed in with it, or its day has passed (`out`); or whoever linked it does not
 * supervise the account any more, so that it is not used (`left`).
 */
export const SIGN_IN_STANDINGS = ["good", "out", "left"] as const;
export type SignInStanding = (typeof SIGN_IN_STANDINGS)[number];

/**
 * How a sign-in that was begun stands: the product's command is being started (`asked`); its
 * link stands and waits for the person (`shown`); the code they brought back is handed over
 * (`sent`); or it came to nothing (`failed`), with why.
 */
export const LINK_STATES = ["asked", "shown", "sent", "failed"] as const;
export type LinkState = (typeof LINK_STATES)[number];

/**
 * Why a sign-in that was begun came to nothing, or, while its link still stands, what the
 * product answered to the code (`code`): nowhere to keep the product's command, or it could not
 * be fetched, is not made for this system or is not what its maker published (`volume`,
 * `network`, `platform`, `changed`); the product gave no link of its own hosts (`link`); its
 * time was over (`expired`); as many wait for their person already as there is room for (`room`);
 * the product ended without a sign-in (`refused`); whoever began it
 * does not supervise the account any more (`left`); or the process it ran in ended (`cut`).
 */
export const LINK_PROBLEMS = [
  "volume",
  "network",
  "platform",
  "changed",
  "link",
  "code",
  "expired",
  "room",
  "refused",
  "left",
  "cut",
] as const;
export type LinkProblem = (typeof LINK_PROBLEMS)[number];

const instant = z.iso.datetime();

/**
 * A sign-in that was begun and is not linked yet. The link and the code are answered to whoever
 * began it alone, on their own session at a browser, and to no token and no command of theirs.
 */
export const restProductSignInLinkingSchema = z.object({
  driver: z.string(),
  state: z.string(),
  startedBy: restPersonSchema,
  /** Whether it is the reader's own, read with their own hand: what a token of theirs reads is not. */
  yours: z.boolean(),
  endsAt: instant,
  /** The product's page to sign in at, on one of the product's own hosts. */
  link: z.nullable(z.string()),
  /** The code to type there, where the product gives one. */
  code: z.nullable(z.string()),
  /** Whether the product's page gives a code to bring back here. */
  takesCode: z.boolean(),
  problem: z.nullable(z.string()),
});
export type RestProductSignInLinking = z.infer<typeof restProductSignInLinkingSchema>;

/** A linked sign-in: that it is there, whose hand linked it, and until when. */
export const restProductSignInSchema = z.object({
  driver: z.string(),
  form: z.string(),
  standing: z.string(),
  linkedBy: restPersonSchema,
  linkedAt: instant,
  /** When the product says that it ends; `null` where it does not say, or was not asked yet. */
  endsAt: z.nullable(instant),
});
export type RestProductSignIn = z.infer<typeof restProductSignInSchema>;

/** `GET /api/v1/agents/<handle>/product-sign-ins`: the products' sign-ins linked for the account, a product each, and the one that is being linked. */
export const restProductSignInsSchema = z.object({
  /** Whether the reader may change them: a person who supervises the account, with their own hand. A token, a command and an agent account read alone. */
  changes: z.boolean(),
  items: z.array(restProductSignInSchema),
  linking: z.nullable(restProductSignInLinkingSchema),
});
export type RestProductSignIns = z.infer<typeof restProductSignInsSchema>;

const driver = z.enum(HOSTED_DRIVERS);

/** What `POST .../product-sign-ins/linking` is sent: which product's sign-in is begun. */
export const restProductSignInLinkInputSchema = z.object({ driver });
export type RestProductSignInLinkInput = z.infer<typeof restProductSignInLinkInputSchema>;

/** What `POST .../product-sign-ins/linking/code` is sent: the code the product's page gave. */
export const restProductSignInCodeInputSchema = z.object({
  code: z.string().check(
    z.trim(),
    z.minLength(1),
    z.maxLength(MAX_LINK_CODE),
    // A line and nothing that ends one: it is written to the product's command as one.
    z.regex(/^[\x21-\x7e]+$/, "must be the code as the page shows it"),
  ),
});
export type RestProductSignInCodeInput = z.infer<typeof restProductSignInCodeInputSchema>;

/** What `POST .../product-sign-ins` is sent: the file a machine keeps the product's sign-in in, as text. */
export const restProductSignInFileInputSchema = z.object({
  driver,
  text: z.string().check(z.minLength(2), z.maxLength(MAX_SIGN_IN_TEXT)),
});
export type RestProductSignInFileInput = z.infer<typeof restProductSignInFileInputSchema>;
