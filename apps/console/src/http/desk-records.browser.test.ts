import { type ChildProcess, spawn } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { REST_ROUTES, restTokenCreatedSchema } from "@skillcdn/console/api";
import { type Browser, chromium, type Page, type Route } from "playwright";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROWSER_ADMIN,
  type BrowserConsole,
  startBrowserConsole,
} from "../testing/browser-console.js";

// A desk's records on its pages (ADR-0117), as a member has them: the desk's pages built from the
// package with the records' view mounted, served by `console serve --records` beside the API of
// the organization's console, and read in a browser. What a read that failed comes to, which a
// drawing of the markup cannot show, is seen here with the server's answer to one file put in
// its place: the file named and what could not be read said, never a desk, a collection or an
// item that holds nothing, never a wait without end, and the records read again as their view is
// come to again.

/** The package's command as a person has it installed. */
const COMMAND = join(
  dirname(createRequire(import.meta.url).resolve("@skillcdn/console/package.json")),
  "dist/cli/main.js",
);
/** The sources of the desk's pages, built here as `npm run build` builds a desk's `web/`. */
const DESK_WEB = fileURLToPath(new URL("../testing/fixtures/desk-web/", import.meta.url));

/** A port of this machine nothing listens on now. */
function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address !== null ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

/** What the desk keeps under `records/`: one collection of one item with one file and a preview that is no picture, invented. */
const RECORDS: Readonly<Record<string, string>> = {
  "index.json": JSON.stringify({ collections: [{ key: "posts", title: "Posts" }] }),
  "posts/collection.json": JSON.stringify({ title: "Posts" }),
  "posts/items.json": JSON.stringify([
    {
      id: "first-post",
      title: "The first post",
      madeOn: "2026-11-02",
      preview: "files/cover.svg",
      files: [{ label: "Draft", path: "files/draft.txt" }],
    },
  ]),
  "posts/files/draft.txt": "The words of the first post.",
  "posts/files/cover.svg": "<svg",
};

let console_: BrowserConsole;
let browser: Browser;
let scratch: string;
let serve: ChildProcess | undefined;
/** Where the desk's pages are served. */
let at: string;

beforeAll(async () => {
  console_ = await startBrowserConsole({
    databaseUrl: process.env.TEST_DATABASE_URL,
    env: process.env,
  });
  browser = await chromium.launch();
  scratch = await mkdtemp(join(tmpdir(), "console-desk-records-"));
  const records = join(scratch, "records");
  for (const [file, body] of Object.entries(RECORDS)) {
    await mkdir(dirname(join(records, file)), { recursive: true });
    await writeFile(join(records, file), body);
  }
  const dist = join(scratch, "dist");
  await build({
    root: DESK_WEB,
    configFile: false,
    logLevel: "warn",
    build: { outDir: dist, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  });

  // A token of the administrator's, as their agent holds one, for the command to carry.
  const cookie = await console_.harness.signIn(BROWSER_ADMIN);
  const made = await console_.harness.request(REST_ROUTES.tokens, {
    method: "POST",
    headers: { cookie, origin: console_.publicUrl, "content-type": "application/json" },
    body: JSON.stringify({ name: "my desk" }),
  });
  expect(made.status, await made.clone().text()).toBe(201);
  const { secret } = restTokenCreatedSchema.parse(await made.json());
  const port = await freePort();
  const said: string[] = [];
  const started = spawn(
    process.execPath,
    [COMMAND, "serve", dist, "--port", String(port), "--records", records],
    {
      env: { ...process.env, CONSOLE_URL: console_.origin, CONSOLE_TOKEN: secret },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  serve = started;
  started.stdout.on("data", (chunk: Buffer) => said.push(chunk.toString("utf8")));
  started.stderr.on("data", (chunk: Buffer) => said.push(chunk.toString("utf8")));
  const until = Date.now() + 30_000;
  while (!said.join("").includes("Serving ")) {
    if (Date.now() > until || started.exitCode !== null) {
      throw new Error(`console serve did not start: ${said.join("")}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  at = `http://127.0.0.1:${port}`;
}, 180_000);

afterAll(async () => {
  serve?.kill();
  await browser?.close();
  await console_?.close();
  if (scratch !== undefined) {
    await rm(scratch, { recursive: true, force: true });
  }
});

/**
 * Has the server's answer to the files the glob names be a failure from now on: a refusal, or a
 * connection that failed. Answers the way to take it back.
 */
async function failing(
  page: Page,
  glob: string,
  how: "refused" | "lost",
): Promise<() => Promise<void>> {
  const handler = async (route: Route) => {
    if (how === "lost") {
      await route.abort("failed");
    } else {
      // A code the pages have no words of their own for, so that each says what it could not read.
      const error = { code: "test.unread", message: "The read failed." };
      await route.fulfill({ status: 500, json: { error } });
    }
  };
  await page.route(glob, handler);
  return () => page.unroute(glob, handler);
}

/** What the page's main part says, as text. */
const mainOf = async (page: Page): Promise<string> => (await page.textContent(".sc-main")) ?? "";

describe("a desk's records that could not be read", () => {
  it("are said by what could not be read, never as none kept and never as a wait, and read again as their view is come to", async () => {
    const context = await browser.newContext({
      locale: "en-US",
      viewport: { width: 1280, height: 900 },
    });
    const page = await context.newPage();
    const spinners = () => page.locator(".sc-main .sc-spinner").count();

    // As kept: the collection, with its item counted.
    await page.goto(`${at}/pages/desk`);
    await page.waitForSelector(".sc-main a:text-is('Posts')");
    expect(await mainOf(page)).toContain("1 item");
    // On a phone the words under the page's name go on to a second line, not past the window.
    await page.setViewportSize({ width: 390, height: 844 });
    const lead = await page.locator(".sc-page-lead").boundingBox();
    expect((lead?.x ?? 0) + (lead?.width ?? 1000)).toBeLessThanOrEqual(390);
    await page.setViewportSize({ width: 1280, height: 900 });

    // The file that names the collections: named, no collection said to be none, and the
    // collections read again at a press.
    let back = await failing(page, "**/records/index.json", "refused");
    await page.reload();
    await page.waitForSelector("text=Which collections the records hold could not be read.");
    expect(await mainOf(page)).toContain("records/index.json could not be read.");
    expect(await mainOf(page)).not.toContain("The records name no collection yet.");
    expect(await mainOf(page)).not.toContain("No records here yet");
    expect(await spinners()).toBe(0);
    await back();
    await page.locator(".sc-main button:text-is('Try again')").click();
    await page.waitForSelector(".sc-main a:text-is('Posts')");
    expect(await mainOf(page)).not.toContain("could not be read");
    expect(await page.locator(".sc-main button:text-is('Try again')").count()).toBe(0);

    // The file of a collection's items, its connection lost: the row counts nothing it does
    // not know, and the collection holds no "nothing".
    back = await failing(page, "**/records/posts/items.json", "lost");
    await page.reload();
    await page.waitForSelector(".sc-main >> text=Its items could not be read.");
    expect(await mainOf(page)).toContain("records/posts/items.json could not be read.");
    expect(await mainOf(page)).not.toContain("0 items");
    await page.locator(".sc-main a:text-is('Posts')").click();
    await page.waitForURL((url) => url.searchParams.get("collection") === "posts");
    await page.waitForSelector(".sc-main >> text=Its items could not be read.");
    expect(await mainOf(page)).not.toContain("Nothing is recorded here yet.");
    expect(await spinners()).toBe(0);
    // Read again where each view is come to again: the records by their crumb, then the collection.
    await back();
    await page.locator(".sc-main nav.sc-doc-crumbs a:text-is('Records')").click();
    await page.waitForSelector(".sc-main >> text=1 item");
    await page.locator(".sc-main a:text-is('Posts')").click();
    await page.waitForSelector(".sc-main a:text-is('The first post')");
    expect(await mainOf(page)).not.toContain("could not be read");
    // A preview that is no picture is said to be one that could not be shown, in its place.
    await page.waitForSelector(".sc-desk-card >> text=The preview could not be shown.");
    expect(await page.locator(".sc-desk-card img").count()).toBe(0);

    // An item's file whose check failed: said not to have been read, and asked for no longer.
    back = await failing(page, "**/records/posts/files/**", "lost");
    await page.locator(".sc-main a:text-is('The first post')").click();
    await page.waitForSelector(".sc-main >> text=This file could not be read.");
    expect(await mainOf(page)).not.toContain("Asking for the file");
    expect(await spinners()).toBe(0);
    await back();
    await page.reload();
    await page.waitForSelector(".sc-main >> text=Draft");
    await expect.poll(() => mainOf(page)).not.toContain("Asking for the file");
    expect(await mainOf(page)).not.toContain("could not be read");
    await context.close();
  });
});

describe("a desk's work on the board that could not be read", () => {
  it("is said on each of its views, never as nothing done or open, and read again as they are come to", async () => {
    // A project for its closed work to be read from: a desk of nobody's work reads nothing.
    const cookie = await console_.harness.signIn(BROWSER_ADMIN);
    const made = await console_.harness.request(REST_ROUTES.projects, {
      method: "POST",
      headers: { cookie, origin: console_.publicUrl, "content-type": "application/json" },
      body: JSON.stringify({ key: "web", name: "Web" }),
    });
    expect(made.status).toBe(201);
    const page = await browser.newPage({ locale: "en-US" });
    const views = [
      ["On the board", "Nothing stands open"],
      ["Board figures", "Nothing closed in these weeks"],
      ["Board archive", "Nothing is closed yet"],
    ] as const;
    const come = (view: string) => page.locator(`.sc-main nav a:text-is('${view}')`).click();
    const UNREAD = "Your desk could not be read from the console.";

    const plate = await failing(page, "**/api/v1/work?**", "refused");
    const closed = await failing(page, "**/api/v1/projects/web/tasks?**", "refused");
    await page.goto(`${at}/pages/desk`);
    const unread = async ([view, nothing]: (typeof views)[number]) => {
      await come(view);
      await page.waitForSelector(`.sc-main >> text=${UNREAD}`);
      expect(await mainOf(page)).not.toContain(nothing);
      expect(await page.locator(".sc-main .sc-spinner").count()).toBe(0);
    };
    const read = async ([view, nothing]: (typeof views)[number]) => {
      await come(view);
      await page.waitForSelector(`.sc-main >> text=${nothing}`);
      expect(await mainOf(page)).not.toContain(UNREAD);
    };
    const [now, figures, archive] = views;
    await unread(now);
    await unread(figures);
    await unread(archive);
    // Each is read again as it is come to, from whichever view, and what was said of the read
    // before it goes.
    await plate();
    await read(now);
    await unread(figures);
    await closed();
    await read(archive);
    await read(figures);
    await page.context().close();
  });
});
