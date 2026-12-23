import { type Browser, type BrowserContextOptions, chromium, type Page } from "playwright";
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
  return { console_, newPage, signIn, signedIn };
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
