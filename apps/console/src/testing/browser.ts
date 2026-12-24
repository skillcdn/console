import {
  CLAIM_PATH,
  connectPath,
  REST_ROUTES,
  restClaimSchema,
  restConnectionSchema,
} from "@skillcdn/console/api";
import {
  type Browser,
  type BrowserContextOptions,
  chromium,
  type Page,
  type Route,
} from "playwright";
import { afterAll, beforeAll } from "vitest";
import { lazily } from "./api.js";
import { type BrowserConsole, startBrowserConsole } from "./browser-console.js";

// Test support: a test file's console and the browser that looks at it. Not compiled.

/** How a page is opened where a test says nothing of it: in English, on a screen of a common size. */
const USUAL: BrowserContextOptions = {
  locale: "en-US",
  viewport: { width: 1280, height: 900 },
};

/**
 * The console of a browser test's file, listening on this machine, and a Chromium: both begun
 * before the first test and ended after the last. `env` is the process's, for TEST_DATABASE_URL
 * and what the plugins' host needs of it.
 */
export function browserOn(
  env: Readonly<Record<string, string | undefined>>,
  options: Omit<Parameters<typeof startBrowserConsole>[0], "databaseUrl" | "env"> = {},
) {
  let started: BrowserConsole | undefined;
  let browser: Browser | undefined;
  beforeAll(async () => {
    started = await startBrowserConsole({ ...options, databaseUrl: env.TEST_DATABASE_URL, env });
    browser = await chromium.launch();
  }, 180_000);
  afterAll(async () => {
    await browser?.close();
    await started?.close();
  });
  const console_ = lazily(() => started);

  /** A page of a browser of its own, with nobody signed in. */
  const newPage = async (context: BrowserContextOptions = {}): Promise<Page> => {
    if (browser === undefined) {
      throw new Error("the browser is begun before the first test");
    }
    return (await browser.newContext({ ...USUAL, ...context })).newPage();
  };
  /** Signs a person in on a page, by the fixture's round trip, and leaves it on the front page. */
  const signIn = async (page: Page, person: string): Promise<void> => {
    await page.goto(console_.signInUrl(person));
    await page.waitForURL((url) => url.origin === console_.origin && url.pathname === "/");
  };
  const signedIn = async (person: string, context: BrowserContextOptions = {}): Promise<Page> => {
    const page = await newPage(context);
    await signIn(page, person);
    return page;
  };
  /**
   * The headers of the command signed in as an agent account itself, by the login the account
   * signs in with: what its runner speaks through.
   */
  const commandOf = async (login: string): Promise<Readonly<Record<string, string>>> => {
    const account = await signedIn(login);
    const headers = { "content-type": "application/json" };
    const post = async (path: string, body: unknown): Promise<unknown> =>
      await (
        await fetch(`${console_.origin}${path}`, {
          method: "POST",
          headers,
          body: JSON.stringify(body),
        })
      ).json();
    const begun = restConnectionSchema.parse(
      await post(REST_ROUTES.connect, { agent: "console", as: "self" }),
    );
    await sent(account, "POST", connectPath(begun.code, "approve"));
    const claim = restClaimSchema.parse(await post(CLAIM_PATH, { secret: begun.secret }));
    await account.context().close();
    if (claim.status !== "signed_in") {
      throw new Error(`the command is not signed in: ${claim.status}`);
    }
    return { ...headers, authorization: `Bearer ${claim.secret}` };
  };
  return { console_, newPage, signIn, signedIn, commandOf };
}

/**
 * Sends the console something as the person signed in on the page, and answers what it said.
 * Sent beside the console's own client, the page hears nothing of it: to the page it is done
 * elsewhere, as in another window, by the command or in a messenger.
 */
export async function sent(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
): Promise<unknown> {
  return await page.evaluate(
    async (request) => {
      const response = await fetch(request.path, {
        method: request.method,
        headers: { "content-type": "application/json" },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      });
      return response.status === 204 ? null : response.json();
    },
    { method, path, body },
  );
}

/**
 * Holds the console's answer to some of the page's requests back until it is let go: what a
 * slow line does. The console is asked at once; `went` resolves once it has been.
 */
export async function holding(page: Page, asked: (method: string, url: URL) => boolean) {
  const answered = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let over = false;
  const handler = async (route: Route) => {
    const request = route.request();
    if (over || !asked(request.method(), new URL(request.url()))) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    answered.resolve();
    await gate.promise;
    await route.fulfill({ response });
  };
  await page.route("**/api/v1/**", handler);
  return {
    went: answered.promise,
    /** Lets the answer go, and waits until the page has had it. */
    letGo: async () => {
      const had = page.waitForResponse((response) =>
        asked(response.request().method(), new URL(response.url())),
      );
      gate.resolve();
      await (await had).finished();
      // The route stays, and lets everything by: what the page reads at once after the answer
      // would be sent as the route goes, and a request on its way just then is told to nobody.
      over = true;
      // A turn of the page's own, for what it does with the answer.
      await page.evaluate("new Promise((done) => setTimeout(done, 100))");
    },
  };
}

/** The reads of the API the page makes from now on, each by its path and its query. */
export function reads(page: Page): URL[] {
  const seen: URL[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (request.method() === "GET" && url.pathname.startsWith("/api/v1/")) {
      seen.push(url);
    }
  });
  return seen;
}
