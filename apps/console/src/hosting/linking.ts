import type { HostedDriver, LinkProblem } from "@skillcdn/console/api";
import { LINK_MINUTES } from "@skillcdn/console/api";
import { createSecrets, type Secrets } from "../auth/secrets.js";
import type { AuthConfig } from "../config/config.js";
import type { Database } from "../db/client.js";
import {
  finishLink,
  type LinkWork,
  linksUnderWay,
  sayLink,
  takeAnswer,
  takeLink,
} from "../db/queries/product-sign-ins.js";
import type { Logger } from "../logger.js";
import type { Clock } from "../ports/clock.js";
import type { HostedHost } from "./account.js";
import type { Room } from "./places.js";
import { findUntil, type Products } from "./products.js";
import type { Sends, SigningIn } from "./sends.js";
import { createSignIns, type SignIns } from "./sign-ins.js";

// A sign-in at a product's own page, run by the role for a person who began it on the page of an
// account (ADR-0387): the product's own command of signing in, started in a home nobody is
// signed in in, whose link and code the person is shown and whose files are the account's
// sign-in once they signed in. What the command prints is data: of it a link is taken that is
// on one of the product's own hosts, and a code of the shape the product gives, and nothing
// else reaches a page.

/** The most of what the command prints that is read. */
const MAX_PRINTED = 64 * 1024;
/** How long the command has to give its link. */
const LINK_WITHIN_MS = 60_000;
/** How long the command is given to say what it thinks of a code, and how often that is looked at. */
const CODE_WITHIN_MS = 30_000;
const CODE_LOOK_MS = 250;

/** The signs a terminal is told its colours by, which the command prints wherever it does. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: that is what they are
const COLOURS = /\u001b\[[0-9;]*[A-Za-z]/g;

interface LinkForm {
  /** The product's own command of signing in, without a browser of its own. */
  readonly args: readonly string[];
  /** The hosts of the product's own pages a person signs in at: a link to another is shown to nobody. */
  readonly hosts: readonly string[];
  /** The code the person types at that page, on a line of its own; nothing where the page gives one to bring back. */
  readonly code: RegExp | undefined;
}

export const LINK_FORMS: Readonly<Record<HostedDriver, LinkForm>> = {
  "codex-cloud": {
    args: ["login", "--device-auth"],
    hosts: ["auth.openai.com"],
    code: /^[A-Z0-9]{4}-[A-Z0-9]{4,6}$/,
  },
  "claude-cloud": {
    args: ["auth", "login", "--claudeai"],
    hosts: ["claude.ai"],
    code: undefined,
  },
};

/** The most a link holds. */
const MAX_LINK_LENGTH = 2000;

/** The link a line holds, where it is one to a page of the product's own. */
export function linkIn(line: string, hosts: readonly string[]): string | undefined {
  const found = /https:\/\/[\x21-\x7e]+/.exec(line)?.[0];
  if (found === undefined || found.length > MAX_LINK_LENGTH || !URL.canParse(found)) {
    return undefined;
  }
  const url = new URL(found);
  return url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    hosts.includes(url.hostname)
    ? url.href
    : undefined;
}

export interface Linking {
  /** Looks once at what was begun, let go of or answered, and does what each asks for. */
  look(): Promise<void>;
  /** How many of the product's commands wait for a person. */
  under(): number;
  /** Ends every one, each said to have been cut. */
  close(): Promise<void>;
}

/** One sign-in under way in this process. */
interface Attempt {
  /** Hands over the code the person brought back. */
  answer(): void;
  /** Ends it: nothing of it is linked or said any more. */
  end(): void;
  readonly over: Promise<void>;
}

export function createLinking(options: {
  /** The workspace, by what the process tells it from others. */
  readonly workspace: string;
  readonly database: Database;
  readonly secrets: Secrets;
  readonly products: Products;
  readonly sends: Pick<Sends, "signIn">;
  /** What every workspace of the process takes its share of: each command waits for minutes. */
  readonly room: Room;
  readonly instance: string;
  readonly clock: Clock;
  readonly logger: Logger;
  /** Called once a sign-in was linked: its account may be begun with. */
  readonly linked: () => void;
  readonly linkWithinMs?: number | undefined;
  readonly codeWithinMs?: number | undefined;
}): Linking {
  const { database, secrets, clock, logger } = options;
  const under = new Map<string, Attempt>();
  let closed = false;

  const begin = (asked: LinkWork, leave: () => void): Attempt => {
    // This process's from here on: what it writes of it counts for as long as it is.
    const row = { ...asked, heldBy: options.instance };
    const form = LINK_FORMS[row.driver];
    let ended = false;
    const ending = new AbortController();
    let at: SigningIn | undefined;
    let handing = false;
    const fail = async (problem: LinkProblem): Promise<void> => {
      if (!ended) {
        await sayLink(database, row, { state: "failed", problem });
      }
    };
    let shown:
      | { readonly link: string; readonly code: string | undefined; readonly endsAt: Date }
      | undefined;
    const show = (problem?: LinkProblem): Promise<boolean> =>
      shown === undefined
        ? Promise.resolve(false)
        : sayLink(database, row, {
            state: "shown",
            ...shown,
            takesCode: form.code === undefined,
            problem,
          });

    const work = async (): Promise<void> => {
      const product = await findUntil(options.products, row.driver, ending.signal);
      if (product === undefined) {
        return;
      }
      if (!product.ok) {
        await fail(product.why);
        return;
      }
      at = await options.sends.signIn(product.command, form.args, row.driver);
      if (ended) {
        at.child.kill("SIGKILL");
      }
      const late = setTimeout(() => {
        if (shown === undefined) {
          at?.child.kill("SIGKILL");
        }
      }, options.linkWithinMs ?? LINK_WITHIN_MS);
      try {
        let printed = 0;
        let link: string | undefined;
        let code: string | undefined;
        for await (const raw of at.child.lines) {
          printed += raw.length;
          if (printed > MAX_PRINTED) {
            at.child.kill("SIGKILL");
            break;
          }
          if (shown !== undefined) {
            continue;
          }
          const line = raw.replace(COLOURS, "").trim();
          link ??= linkIn(line, form.hosts);
          if (form.code?.test(line) === true) {
            code ??= line;
          }
          if (link !== undefined && (form.code === undefined || code !== undefined)) {
            const endsAt = new Date(clock.now().getTime() + LINK_MINUTES * 60_000);
            shown = { link, code, endsAt };
            if (!(await show())) {
              // Let go of, or begun anew, while the command got ready.
              ended = true;
              at.child.kill("SIGKILL");
            }
          }
        }
        const exit = await at.child.exited;
        const files = exit.code === 0 && !ended ? await at.files() : undefined;
        if (ended) {
          return;
        }
        if (files === undefined) {
          logger.warn(
            { account: row.personId, driver: row.driver, code: exit.code },
            "a sign-in at a product's page came to nothing",
          );
          await fail(shown === undefined ? "link" : "refused");
          return;
        }
        if (await finishLink(database, secrets, { link: row, files, now: clock.now() })) {
          logger.info({ account: row.personId, driver: row.driver }, "a sign-in was linked");
          options.linked();
        } else {
          await fail("left");
        }
      } finally {
        clearTimeout(late);
      }
    };

    /** Hands the code over, and says so on the page where the command goes on waiting for a better one. */
    const hand = async (): Promise<void> => {
      const code = await takeAnswer(database, secrets, row);
      if (code === undefined || at === undefined) {
        return;
      }
      const { child } = at;
      const before = child.errors().length;
      await child.write(code);
      let over = false;
      void child.exited.then(() => {
        over = true;
      });
      const until = Date.now() + (options.codeWithinMs ?? CODE_WITHIN_MS);
      while (!over && !ended) {
        await new Promise((resolve) => setTimeout(resolve, CODE_LOOK_MS));
        if (over || ended) {
          return;
        }
        // A word on its standard error with the command still there: it waits for another code.
        if (child.errors().length > before || Date.now() > until) {
          await show("code");
          return;
        }
      }
    };

    const over = work()
      .catch(async (error: unknown) => {
        logger.error({ err: error, account: row.personId }, "a sign-in could not be begun");
        await fail("refused").catch(() => undefined);
      })
      .finally(async () => {
        await at?.remove();
        under.delete(row.id);
        leave();
      });
    return {
      over,
      answer: () => {
        if (handing) {
          return;
        }
        handing = true;
        void hand()
          .catch((error: unknown) => {
            logger.error({ err: error, account: row.personId }, "a code could not be handed over");
          })
          .finally(() => {
            handing = false;
          });
      },
      end: () => {
        ended = true;
        ending.abort();
        at?.child.kill("SIGKILL");
      },
    };
  };

  const lookOnce = async (): Promise<void> => {
    const rows = await linksUnderWay(database);
    const now = clock.now().getTime();
    const there = new Set(rows.map((row) => row.id));
    for (const [id, attempt] of under) {
      if (!there.has(id)) {
        attempt.end();
      }
    }
    for (const row of rows) {
      if (closed) {
        return;
      }
      const attempt = under.get(row.id);
      const why: LinkProblem | undefined =
        row.endsAt.getTime() <= now
          ? "expired"
          : !row.still
            ? "left"
            : attempt === undefined && row.heldBy !== undefined
              ? "cut"
              : undefined;
      if (why !== undefined) {
        attempt?.end();
        await sayLink(database, row, { state: "failed", problem: why });
      } else if (attempt !== undefined) {
        if (row.state === "sent") {
          attempt.answer();
        }
      } else {
        const leave = options.room.take(options.workspace);
        if (leave === undefined) {
          await sayLink(database, row, { state: "failed", problem: "room" });
        } else {
          let taken = false;
          try {
            taken = await takeLink(database, row.id, options.instance);
          } finally {
            // Another's by now, or not to be asked: what was taken for it is given back.
            if (!taken) {
              leave();
            }
          }
          if (taken) {
            under.set(row.id, begin(row, leave));
          }
        }
      }
    }
  };

  let looking: Promise<void> | undefined;
  return {
    look() {
      looking ??= lookOnce().finally(() => {
        looking = undefined;
      });
      return looking;
    },
    under: () => under.size,
    async close() {
      closed = true;
      await looking?.catch(() => undefined);
      const left = [...under.entries()];
      for (const [, attempt] of left) {
        attempt.end();
      }
      await Promise.all(left.map(([, attempt]) => attempt.over));
      for (const row of await linksUnderWay(database).catch(() => [])) {
        if (row.heldBy === options.instance) {
          await sayLink(database, row, { state: "failed", problem: "cut" }).catch(() => undefined);
        }
      }
    },
  };
}

/** How often what people began at the products' pages is looked at, while their workspace is held. */
const LOOK_EVERY_MS = 2000;

/** The products' sign-ins of one workspace while the role holds it: read for its accounts, told of before they end, and linked. */
export interface HeldSignIns extends SignIns {
  /** Whether a product's command waits for a person: their workspace is held until it does no more. */
  waits(): boolean;
  /** What opens them, and whatever else the accounts of the workspace keep sealed. */
  readonly secrets: Secrets;
  /** Ends what is being linked, and stops looking. */
  close(): Promise<void>;
}

/** Opens the sign-ins of one workspace's database for this process, and looks after what is begun there until it is closed. */
export function holdSignIns(options: {
  readonly workspace: string;
  readonly database: Database;
  readonly config: { readonly auth: Pick<AuthConfig, "secret" | "previousSecret"> };
  readonly host: Pick<HostedHost, "products" | "sends" | "linkRoom" | "instance" | "clock">;
  readonly logger: Logger;
  readonly linked: () => void;
  readonly lookEveryMs?: number | undefined;
  readonly linkWithinMs?: number | undefined;
}): HeldSignIns {
  const { database, config, host, logger } = options;
  const { products, sends, instance, clock } = host;
  const secrets = createSecrets(config.auth.secret, config.auth.previousSecret);
  const linking = createLinking({
    workspace: options.workspace,
    database,
    secrets,
    products,
    sends,
    room: host.linkRoom,
    instance,
    clock,
    logger,
    linked: options.linked,
    linkWithinMs: options.linkWithinMs,
  });
  const look = (): void => {
    linking.look().catch((error: unknown) => {
      logger.error({ err: error }, "the sign-ins people began could not be looked at");
    });
  };
  look();
  const timer = setInterval(look, options.lookEveryMs ?? LOOK_EVERY_MS);
  return {
    ...createSignIns({ database, secrets, instance, clock }),
    waits: () => linking.under() > 0,
    secrets,
    async close() {
      clearInterval(timer);
      await linking.close();
    },
  };
}
