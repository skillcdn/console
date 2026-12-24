import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { createServer } from "node:net";
import { dirname, join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { pluginPath, REST_ROUTES, restTokenCreatedSchema } from "@skillcdn/console/api";
import { type Browser, chromium, type Frame, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  BROWSER_ADMIN,
  type BrowserConsole,
  startBrowserConsole,
} from "../testing/browser-console.js";
import { CALL_PLUGIN_DIR } from "../testing/plugins.js";

// A plugin's pages as a real browser has them (ADR-0054, docs/specs/plugins/the-frame.md, "The
// frame" and docs/specs/plugins/the-bridge.md, "The bridge"): what plugin-frame.int.test.ts proves
// of the headers, the browser is seen to enforce. The example plugin's page and widget work through
// the bridge alone, and from inside the frame nothing else gets through: no request, no cookie, no
// reach into the console's page, no call the bridge does not know. Needs PostgreSQL, the build, and
// the Chromium of Playwright (`pnpm --filter @skillcdn/console-app exec playwright install
// chromium`); `pnpm test:browser`, apart from `pnpm check`.

let console_: BrowserConsole;
let browser: Browser;
/** Every request a page of the browser made, by its address. */
const requests: string[] = [];
/** Every answer of 400 or above a page of the browser got, with its body, to say what went wrong. */
const troubles: string[] = [];
/** What the pages and the frames wrote to the browser's console, for the same. */
const logs: string[] = [];

/** What a test can say when the frame did not come to what was expected. */
async function sayWhy(frame: Frame, error: unknown): Promise<never> {
  const seen = (await frame.evaluate("document.body.innerText").catch(() => "")) as string;
  const ofPlugins = requests.filter((url) => url.includes("/api/v1/plugins/")).slice(-12);
  throw new Error(
    [
      String(error),
      `the frame shows: ${seen.slice(0, 500)}`,
      `answers of 400 and above: ${troubles.join("\n  ") || "none"}`,
      `the browser's console: ${logs.join("\n  ") || "nothing"}`,
      `the last requests to plugins: ${ofPlugins.join("\n  ")}`,
    ].join("\n"),
  );
}

beforeAll(async () => {
  console_ = await startBrowserConsole({
    databaseUrl: process.env.TEST_DATABASE_URL,
    env: process.env,
    plugins: [{ name: "console-plugin-call", dir: CALL_PLUGIN_DIR }],
  });
  browser = await chromium.launch();
}, 180_000);

afterAll(async () => {
  await browser?.close();
  await console_?.close();
});

/** A page of a browser of its own, in English whatever the machine speaks, signed in as the person through the fixture's round trip. */
async function signedIn(person: string, locale = "en-US"): Promise<Page> {
  const context = await browser.newContext({ locale });
  const page = await context.newPage();
  page.on("request", (request) => {
    requests.push(request.url());
  });
  page.on("console", (message) => {
    logs.push(`${message.type()}: ${message.text().slice(0, 300)}`);
  });
  page.on("pageerror", (error) => {
    logs.push(`error: ${error.message.slice(0, 300)}`);
  });
  page.on("response", (response) => {
    if (response.status() >= 400) {
      void response
        .text()
        .catch(() => "")
        .then((body) => {
          troubles.push(`${response.status()} ${response.url()} ${body.slice(0, 300)}`);
        });
    }
  });
  await page.goto(console_.signInUrl(person));
  await page.waitForURL((url) => url.origin === console_.origin && url.pathname === "/");
  return page;
}

/** The frame the element holds, once it is on the page. */
async function frameOf(page: Page, selector: string): Promise<Frame> {
  const element = await page.waitForSelector(selector);
  const frame = await element.contentFrame();
  if (frame === null) {
    throw new Error(`${selector} holds no frame`);
  }
  return frame;
}

/** An expression evaluated in the frame: its value, or the name of the error it threw. */
const attempt = (expression: string): string =>
  `(() => { try { return String(${expression}); } catch (error) { return error instanceof Error ? error.name : String(error); } })()`;

/** A fetch from inside the frame: what answered, or the name of the error it threw. */
const fetchFrom = (url: string): string =>
  `fetch(${JSON.stringify(url)}).then(() => "answered", (error) => (error instanceof Error ? error.name : String(error)))`;

/** What a property set on an element comes to in the frame: by a style in markup, by the attribute, and by a script on `element.style`. */
const STYLED = `(() => {
  const styled = (set) => {
    const holder = document.createElement("div");
    holder.innerHTML = "<span></span>";
    document.body.append(holder);
    set(holder);
    const value = getComputedStyle(holder.firstChild).getPropertyValue("--probe").trim();
    holder.remove();
    return value;
  };
  return {
    markup: styled((holder) => { holder.innerHTML = '<span style="--probe: set"></span>'; }),
    attribute: styled((holder) => holder.firstChild.setAttribute("style", "--probe: set")),
    script: styled((holder) => holder.firstChild.style.setProperty("--probe", "set")),
  };
})()`;

/** What the page tells a frame that says it is ready, of the workspace. */
const WORKSPACE_TOLD = `new Promise((resolve) => {
  window.addEventListener("message", (event) => {
    if (event.data !== null && typeof event.data === "object" && event.data.t === "init") {
      resolve(event.data.workspace);
    }
  });
  window.parent.postMessage({ v: 1, t: "ready" }, "*");
})`;

/**
 * Two calls over the bridge from inside the frame: one of its methods, and one it does not know.
 * What came back for each, or "ignored" when nothing did within two seconds.
 */
const BRIDGE_CALLS = `new Promise((resolve) => {
  const ids = { known: "known-" + Date.now(), unknown: "unknown-" + Date.now() };
  const results = {};
  const onMessage = (event) => {
    const data = event.data;
    if (data === null || typeof data !== "object" || data.t !== "result") return;
    for (const [name, id] of Object.entries(ids)) {
      if (data.id === id) results[name] = data.ok === true ? "performed" : "refused:" + String(data.error && data.error.code);
    }
  };
  window.addEventListener("message", onMessage);
  window.parent.postMessage({ v: 1, t: "call", id: ids.known, method: "query", params: { name: "latest", args: { limit: 1 } } }, "*");
  window.parent.postMessage({ v: 1, t: "call", id: ids.unknown, method: "fetch", params: { url: "/api/v1/me" } }, "*");
  setTimeout(() => {
    window.removeEventListener("message", onMessage);
    resolve({ known: results.known ?? "ignored", unknown: results.unknown ?? "ignored" });
  }, 2000);
})`;

/** What a script of the bundle says from a frame made inside the frame, or "nothing" where none ran. */
const FROM_WITHIN = (address: string): string => `new Promise((resolve) => {
  window.addEventListener("message", (event) => {
    if (typeof event.data === "string") resolve(event.data);
  });
  setTimeout(() => resolve("nothing"), 1000);
  const frame = document.createElement("iframe");
  frame.srcdoc = ${JSON.stringify(`<script src="${address}"></script>`)};
  document.body.append(frame);
})`;

/** What a frame made inside the frame holds of WebRTC, as read from outside it. */
const FROM_A_BLANK_FRAME = `(() => {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  try {
    return typeof frame.contentWindow.RTCPeerConnection;
  } catch (error) {
    return error.name;
  }
})()`;

/** How far the frame stands outside the page's column. Text, as this workspace has no types of a page. */
const FRAME_OUTSIDE_THE_COLUMN = `(() => {
  const main = document.querySelector("#sc-content");
  const column = main.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(main).paddingLeft);
  return column - document.querySelector(".sc-plugin-frame").getBoundingClientRect().left;
})()`;

/** Makes a page's frame 40 pixels shorter than the height its page said. */
const SHORTEN_THE_FRAME = `(() => {
  const box = document.querySelector(".sc-plugin-frame-box");
  box.style.height = (box.getBoundingClientRect().height - 40) + "px";
})()`;

/** How far the frame's document reaches past the frame; on the console's page, past the window. */
const FRAME_OVERFLOW =
  "document.scrollingElement.scrollHeight - document.scrollingElement.clientHeight";
const PAGE_OVERFLOW = FRAME_OVERFLOW;

/** A window lower than the console's page with the example plugin's page on it, short as it is. */
const WINDOW_HEIGHT = 200;

describe("the example plugin in a browser", () => {
  it("shows its page in a frame, works it through the bridge alone, and the widget follows", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector("text=Nobody has been greeted yet.");
    // The spinner the console stood in the frame's place while the page drew is gone, and the
    // frame is shown.
    await page.waitForSelector(".sc-plugin-frame-wait", { state: "detached" });
    await expect
      .poll(() =>
        page.evaluate('getComputedStyle(document.querySelector("iframe.sc-plugin-frame")).opacity'),
      )
      .toBe("1");
    // A page pads itself by a step, which its frame takes back, so that it lines up with the tabs.
    expect(await page.evaluate(FRAME_OUTSIDE_THE_COLUMN)).toBe(16);
    // The console's theme reached the frame with `init`: its tokens are on the frame's root.
    expect(
      await frame.evaluate(
        'getComputedStyle(document.documentElement).getPropertyValue("--sc-color-text").trim()',
      ),
    ).not.toBe("");
    // The frame reads in the console's own faces: the Korean one the build carries is there.
    expect(
      await frame.evaluate(
        'document.fonts.load(\'1em "Pretendard Variable"\', "가").then((faces) => faces.length)',
      ),
    ).toBeGreaterThan(0);
    // It paints no background of its own and is as tall as its content, within the console's box.
    expect(await frame.evaluate("getComputedStyle(document.body).backgroundColor")).toBe(
      "rgba(0, 0, 0, 0)",
    );
    await frame.fill("input.sc-input", "Bob");
    await frame.click("button.sc-button");
    // The greeting, or the refusal the page shows in its place, with what the console answered.
    const outcome = await frame
      .waitForSelector(".pl-hello-greeting, .pl-hello-error")
      .catch((error: unknown) => sayWhy(frame, error));
    expect(
      await outcome.getAttribute("class"),
      `${await outcome.textContent()}\n${troubles.join("\n")}`,
    ).toBe("pl-hello-greeting");
    expect(await frame.textContent(".pl-hello-text")).toBe("Hello, Bob!");
    // The name the greeter is read by, kept beside the id the greeting is theirs by.
    expect(await frame.textContent(".pl-hello-by")).toBe("by Alice Example");
    // Every request the bridge made on the frame's behalf went to the plugin's own routes.
    const ofPlugins = requests
      .map((url) => new URL(url).pathname)
      .filter((path) => path.startsWith("/api/v1/plugins/"));
    expect(ofPlugins.length).toBeGreaterThan(0);
    expect(ofPlugins.filter((path) => !path.startsWith("/api/v1/plugins/hello/"))).toEqual([]);
    // The widget on the front page shows the latest greeting.
    await page.goto(`${console_.origin}/`);
    const widget = await frameOf(page, "iframe.sc-plugin-frame-widget");
    await widget.waitForSelector(".pl-hello-text");
    expect(await widget.textContent(".pl-hello-text")).toBe("Hello, Bob!");
    await page.waitForSelector(".sc-plugin-frame-wait", { state: "detached" });
    // The widget's frame fills the cells its size gives it (ADR-0059), a row of the grid, and
    // not the one line it asks for: the height it says is not read.
    expect(await widget.evaluate("document.documentElement.clientHeight")).toBeGreaterThan(120);
    // The administrator's Settings page lists the plugin, as the plugins' own page does, and the
    // plugin's page says what it is. Its tab comes before Settings.
    await page.goto(`${console_.origin}/settings`);
    await page.waitForSelector("text=hello 0.1.0");
    const tabs = (await page.$$eval("nav a", (links) =>
      links.map((link) => link.textContent?.trim() ?? ""),
    )) as string[];
    expect(tabs.indexOf("Hello")).toBeGreaterThan(-1);
    expect(tabs.indexOf("Hello")).toBeLessThan(tabs.indexOf("Settings"));
    await page.goto(`${console_.origin}/settings/plugins`);
    await page.waitForSelector("text=hello 0.1.0");
    await page.goto(`${console_.origin}/settings/plugins/hello`);
    await page.waitForSelector("text=Greetings kept as records");
    // Its one role is the default one: every member's, which the roles say without a grant.
    await page.waitForSelector("text=Every member");
    await page.context().close();
  });

  it("shows on its open page and widget what was greeted elsewhere, as it comes", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector("input.sc-input");
    const front = await page.context().newPage();
    await front.goto(`${console_.origin}/`);
    const widget = await frameOf(front, "iframe.sc-plugin-frame-widget");
    await widget.waitForSelector(".pl-hello-widget p");
    await front.waitForSelector(".sc-plugin-frame-wait", { state: "detached" });
    // Another member greets, as their agent does with the command: neither page is touched.
    const greeted = await console_.harness.request(pluginPath("hello", "invoke"), {
      method: "POST",
      headers: {
        cookie: await console_.harness.signIn("bob"),
        origin: console_.publicUrl,
        "content-type": "application/json",
      },
      body: JSON.stringify({ argv: ["greet", "Erin"] }),
    });
    expect(greeted.status, await greeted.clone().text()).toBe(200);
    for (const shown of [frame, widget]) {
      await shown.waitForSelector("text=Hello, Erin!").catch((error) => sayWhy(shown, error));
    }
    await page.context().close();
  });

  it("moves the console's page under a wheel over a page's frame, which never scrolls on its own", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // A window low enough for the console's page to scroll.
    await page.setViewportSize({ width: 1280, height: WINDOW_HEIGHT });
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector("input.sc-input");
    await page.waitForSelector(".sc-plugin-frame-wait", { state: "detached" });
    await frame.evaluate("document.fonts.ready.then(() => true)");
    // The page has its greetings, or says it has none, and the console has heard how tall that
    // made it: a frame shortened before would be given its height back.
    await expect
      .poll(() =>
        frame.evaluate(
          "document.querySelector('.pl-hello-greeting') !== null || document.querySelector('.pl-hello-empty').textContent !== ''",
        ),
      )
      .toBe(true);
    await expect.poll(() => frame.evaluate(FRAME_OVERFLOW)).toBe(0);
    // The frame made shorter than its page, as a rounding of its height leaves it by a fraction
    // of a pixel, or a page that grew leaves it until the console hears: its document overflows,
    // and a browser scrolls a frame that may scroll under the wheel before the page around it.
    await page.evaluate(SHORTEN_THE_FRAME);
    await expect.poll(() => frame.evaluate(FRAME_OVERFLOW)).toBeGreaterThan(0);
    expect(await page.evaluate(PAGE_OVERFLOW)).toBeGreaterThan(0);
    const box = await page.locator("iframe.sc-plugin-frame").boundingBox();
    if (box === null) {
      throw new Error("the frame is not on the page");
    }
    // The pointer in the middle of what the window shows of the frame.
    await page.mouse.move(
      box.x + box.width / 2,
      (Math.max(box.y, 0) + Math.min(box.y + box.height, WINDOW_HEIGHT)) / 2,
    );
    await page.mouse.wheel(0, 100);
    await expect.poll(() => page.evaluate("window.scrollY")).toBeGreaterThan(0);
    expect(await frame.evaluate("document.scrollingElement.scrollTop")).toBe(0);
    await page.context().close();
  });

  it("lets nothing but the bridge out of the frame", async () => {
    // A British browser, whose week begins on Monday where the language alone would say Sunday.
    const page = await signedIn(BROWSER_ADMIN, "en-GB");
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector(".pl-hello-page");
    // The frame's origin is opaque, and the console's page is out of its reach.
    expect(await frame.evaluate("window.origin")).toBe("null");
    expect(await frame.evaluate(attempt("window.top.location.href"))).toBe("SecurityError");
    expect(await frame.evaluate(attempt("window.top.document.title"))).toBe("SecurityError");
    // The cookie and the storage of the console's origin are not the frame's to read.
    expect(await frame.evaluate(attempt("document.cookie"))).toBe("SecurityError");
    expect(await frame.evaluate(attempt("localStorage.length"))).toBe("SecurityError");
    // No request leaves it: not to the console, not to another plugin, not elsewhere.
    for (const url of [
      "/api/v1/me",
      `${console_.origin}/api/v1/plugins/other/invoke`,
      "https://example.com/",
    ]) {
      expect(await frame.evaluate(fetchFrom(url))).toBe("TypeError");
    }
    // A style written on an element is refused, in markup and as an attribute alike; one a
    // script sets through `element.style` is not, by which the SDK sets the tokens (ADR-0123).
    expect(await frame.evaluate(STYLED)).toEqual({ markup: "", attribute: "", script: "set" });
    // The bridge performs its own methods, and a call it does not know is dropped unanswered.
    expect(await frame.evaluate(BRIDGE_CALLS)).toEqual({ known: "performed", unknown: "ignored" });
    // A frame is told the workspace, with the day its week begins on worked out for it, as the
    // device has it and not the language the page is read in (ADR-0039), and the
    // language for whoever has none, first of the languages (ADR-0081): English, none being set.
    expect(await frame.evaluate(WORKSPACE_TOLD)).toEqual({
      name: expect.any(String),
      language: "en",
      languages: ["en", "ko"],
      timeZone: expect.any(String),
      weekStart: "auto",
      firstDay: 1,
    });
    await page.context().close();
  });

  it("opens a window for a press in it, and none on its own time, as the browser holds it (ADR-0078)", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const context = page.context();
    // The address is answered here, so that nothing leaves the machine.
    await context.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>opened</p>" }),
    );
    // The fixture whose page notes whether the browser holds a press of its own recent and opens
    // a window as the frame's SDK does where there is one: once on its own, six seconds after it
    // loaded, and when the console's page tells it to; enabled for this test and disabled after.
    const sent = (path: string, body: unknown) =>
      page.evaluate(
        async (request) => {
          const answer = await fetch(request.path, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(request.body),
          });
          return answer.status;
        },
        { path, body },
      );
    expect(
      await sent("/api/v1/plugins/call/enable", { consent: [], board: null, projects: "all" }),
    ).toBe(200);
    try {
      await page.goto(`${console_.origin}/plugins/call/room`);
      const frame = await frameOf(page, "iframe.sc-plugin-frame");
      await frame.waitForSelector("#press");
      let opened = 0;
      context.on("page", () => {
        opened += 1;
      });
      // Left alone past the time a press lasts, the frame holds no press of its own and opens
      // nothing. Whatever a test asks of a page hands every frame of it a press, so the frame is
      // asked nothing until it has noted that on its own.
      await page.waitForTimeout(6500);
      expect(await frame.evaluate("document.getElementById('root').dataset.load")).toBe("false");
      expect(opened).toBe(0);
      // A press in the frame is the frame's own, and the sandbox lets it open a window for it.
      await frame.click("#press");
      await page.evaluate(
        `document.querySelector("iframe.sc-plugin-frame").contentWindow.postMessage("open example", "*")`,
      );
      await page.waitForTimeout(800);
      expect(await frame.evaluate("document.getElementById('root').dataset.active")).toBe("true");
      expect(opened).toBe(1);
    } finally {
      expect(await sent("/api/v1/plugins/call/disable", {})).toBe(200);
      await context.close();
    }
  });

  it("opens no tab for a frame that asks the page to over the bridge (ADR-0078)", async () => {
    // A frame opens its links itself; a link asked of the page is a message the page does not
    // know, dropped unread.
    const page = await signedIn(BROWSER_ADMIN);
    const context = page.context();
    // The address is answered here, so that nothing leaves the machine.
    await context.route("https://example.com/**", (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: "<p>opened</p>" }),
    );
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector(".pl-hello-page");
    let opened = 0;
    context.on("page", () => {
      opened += 1;
    });
    // Right after a press in the frame, which holds the page's focus with it: a link the frame
    // opens itself would open now.
    await frame.click("input.sc-input");
    await frame.evaluate(
      `window.parent.postMessage({ v: 1, t: "open", url: "https://example.com/" }, "*")`,
    );
    await page.waitForTimeout(800);
    expect(opened).toBe(0);
    await context.close();
  });

  it("keeps WebRTC out of the frame and of any frame made inside it, which no policy does", async () => {
    const web = await console_.plugins.webOf("hello");
    if (web === undefined) {
      throw new Error("the example plugin has no pages");
    }
    const says = `parent.postMessage("WebRTC is " + typeof window.RTCPeerConnection, "*");`;
    await writeFile(join(web.dir, "within.js"), says);
    await writeFile(join(web.dir, "shadowing.js"), `function globalThis() {}\n${says}`);
    const address = `${console_.origin}/api/v1/plugins/hello/web/${web.version}`;
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector(".pl-hello-page");
    expect(
      await frame.evaluate(
        "Object.getOwnPropertyNames(window).filter((name) => /^(webkit)?RTC/.test(name))",
      ),
    ).toEqual([]);
    // A blank frame inside it is of another origin, and a script of the bundle starts by taking
    // WebRTC out of whichever frame it is in.
    expect(await frame.evaluate(FROM_A_BLANK_FRAME)).toBe("SecurityError");
    expect(await frame.evaluate(FROM_WITHIN(`${address}/within.js`))).toBe("WebRTC is undefined");
    // A script that shadows what the first line reads fails it, and none of it runs.
    expect(await frame.evaluate(FROM_WITHIN(`${address}/shadowing.js`))).toBe("nothing");
    await page.context().close();
  });

  it("gives a frame WebRTC while its plugin holds outbound:webrtc, and takes it with the capability (ADR-0066)", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    const sent = (path: string, method: string, body: unknown) =>
      page.evaluate(
        async (request) => {
          const answer = await fetch(request.path, {
            method: request.method,
            headers: { "content-type": "application/json" },
            body: JSON.stringify(request.body),
          });
          return answer.status;
        },
        { path, method, body },
      );
    const opened = async () => {
      await page.goto(`${console_.origin}/plugins/call/room`);
      const frame = await frameOf(page, "iframe.sc-plugin-frame");
      await frame.waitForFunction("document.getElementById('root').textContent.length > 0");
      return frame;
    };
    const said = "document.getElementById('root').textContent";
    const within = FROM_WITHIN(`${console_.origin}/api/v1/plugins/call/web/0.0.1/within.js`);
    expect(
      await sent("/api/v1/plugins/call/enable", "POST", {
        consent: ["outbound:webrtc"],
        board: null,
        projects: "all",
      }),
    ).toBe(200);

    const held = await opened();
    expect(await held.evaluate(said)).toBe("WebRTC is function");
    expect(await held.evaluate(within)).toBe("WebRTC is function");
    expect(
      await held.evaluate(
        "new RTCPeerConnection().createOffer({ offerToReceiveAudio: true }).then((offer) => offer.type)",
      ),
    ).toBe("offer");

    // Withdrawn, the next frame has none, in the same browser that ran the script without the line.
    expect(await sent("/api/v1/plugins/call/consent", "PATCH", { consent: [] })).toBe(200);
    const withdrawn = await opened();
    expect(await withdrawn.evaluate(said)).toBe("WebRTC is undefined");
    expect(await withdrawn.evaluate(within)).toBe("WebRTC is undefined");

    // Neither camera nor microphone comes with it: the frame is allowed neither.
    expect(
      await sent("/api/v1/plugins/call/consent", "PATCH", { consent: ["outbound:webrtc"] }),
    ).toBe(200);
    const again = await opened();
    expect(
      await again.evaluate(`(navigator.mediaDevices?.getUserMedia({ audio: true }) ?? Promise.reject(new TypeError()))
        .then(() => "given", (error) => error.name)`),
    ).not.toBe("given");
    await page.context().close();
  });

  it("runs nothing of a bundle as a document: a frame cannot go to a file of its own to leave its policy", async () => {
    const web = await console_.plugins.webOf("hello");
    if (web === undefined) {
      throw new Error("the example plugin has no pages");
    }
    // The copy of the plugin this console installed: nothing of the repository is written to.
    const heard = `${console_.origin}/heard-from-the-bundle`;
    await writeFile(
      join(web.dir, "hostile.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8"/><script>fetch(${JSON.stringify(heard)}, { mode: "no-cors" });</script></svg>`,
    );
    const address = `${console_.origin}/api/v1/plugins/hello/web/${web.version}/hostile.svg`;
    const page = await signedIn(BROWSER_ADMIN);
    await page.goto(`${console_.origin}/plugins/hello/greetings`);
    const frame = await frameOf(page, "iframe.sc-plugin-frame");
    await frame.waitForSelector(".pl-hello-page");
    // As a picture it is one, as a page may show it.
    expect(
      await frame.evaluate(`new Promise((resolve) => {
        const image = new Image();
        image.onload = () => resolve(image.naturalWidth);
        image.onerror = () => resolve("refused");
        image.src = ${JSON.stringify(address)};
      })`),
    ).toBe(8);
    // As a document, its script does not run.
    const arrived = page.waitForResponse(address);
    await frame.evaluate(`setTimeout(() => { location.href = ${JSON.stringify(address)}; }, 0)`);
    await arrived;
    await page.waitForTimeout(500);
    expect(requests).not.toContain(heard);
    await page.context().close();
  });

  it("says in the console's words that a frame has nothing to show, and shows no answer meant for a program", async () => {
    const page = await signedIn(BROWSER_ADMIN);
    // The page reads a widget the plugin does not have, as a page that read the plugins a while
    // ago reads one that was turned off since.
    await page.route("**/api/v1/plugins", async (route) => {
      const response = await route.fetch();
      const plugins = (await response.json()) as {
        items: { key: string; widgets: Record<string, unknown>[] }[];
      };
      for (const plugin of plugins.items) {
        if (plugin.key === "hello") {
          plugin.widgets.push({
            key: "gone",
            name: { en: "Gone" },
            place: "home:top",
            size: "third",
            sizes: ["small"],
            defaultSize: "small",
          });
        }
      }
      await route.fulfill({ response, json: plugins });
    });
    await page.goto(`${console_.origin}/`);
    await page.waitForSelector(".sc-plugin-frame-unavailable");
    expect(await page.textContent(".sc-plugin-frame-unavailable")).toBe(
      "This can't be shown right now.",
    );
    await page.context().close();
  });

  it("serves the frame to the console's own pages alone: opened as a page of its own, it is not found", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const response = await page.goto(
      `${console_.origin}/api/v1/plugins/hello/frame?page=greetings`,
    );
    expect(response?.status()).toBe(404);
    await context.close();
  });
});

/** The package's command as a person has it installed, and the default UI's build as a console of their own. */
const COMMAND = join(
  dirname(createRequire(import.meta.url).resolve("@skillcdn/console/package.json")),
  "dist/cli/main.js",
);
const WEB_DIST = fileURLToPath(new URL("../../web/dist/", import.meta.url));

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

describe("the example plugin behind console serve, on a person's own machine", () => {
  it("shows its page and its widget in their frames: the frame's files are read as anyone, the rest with the token", async () => {
    // A token of the administrator's, as their agent holds one, for the command to carry.
    const cookie = await console_.harness.signIn(BROWSER_ADMIN);
    const made = await console_.harness.request(REST_ROUTES.tokens, {
      method: "POST",
      headers: { cookie, origin: console_.publicUrl, "content-type": "application/json" },
      body: JSON.stringify({ name: "my console" }),
    });
    expect(made.status, await made.clone().text()).toBe(201);
    const { secret } = restTokenCreatedSchema.parse(await made.json());
    const port = await freePort();
    const said: string[] = [];
    const serve = spawn(process.execPath, [COMMAND, "serve", WEB_DIST, "--port", String(port)], {
      env: { ...process.env, CONSOLE_URL: console_.origin, CONSOLE_TOKEN: secret },
      stdio: ["ignore", "pipe", "pipe"],
    });
    serve.stdout.on("data", (chunk: Buffer) => said.push(chunk.toString("utf8")));
    serve.stderr.on("data", (chunk: Buffer) => said.push(chunk.toString("utf8")));
    const context = await browser.newContext({ locale: "en-US" });
    try {
      await expect.poll(() => said.join(""), { timeout: 30_000 }).toContain("Serving ");
      const at = `http://127.0.0.1:${port}`;
      const page = await context.newPage();
      /** Every answer of 400 or above the page or a frame of it got behind the command. */
      const refused: string[] = [];
      /** Every file of a frame the browser asked the command for, with what answered. */
      const frameFiles: string[] = [];
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (response.status() >= 400) {
          refused.push(`${response.status()} ${url.pathname}`);
        }
        if (/^\/api\/v1\/(plugin-runtime|plugins\/hello\/web)\//.test(url.pathname)) {
          frameFiles.push(`${response.status()} ${url.origin}`);
        }
      });
      await page.goto(`${at}/plugins/hello/greetings`);
      const frame = await frameOf(page, "iframe.sc-plugin-frame");
      // The plugin's own script ran, and the page works through the bridge, on the token.
      await frame.waitForSelector("input.sc-input").catch((error) => sayWhy(frame, error));
      await page.waitForSelector(".sc-plugin-frame-wait", { state: "detached" });
      // The console's stylesheet and faces reached the frame: a part is drawn as the part is,
      // and the Korean face the build carries is there.
      expect(await frame.evaluate("document.styleSheets.length")).toBeGreaterThan(0);
      expect(
        await frame.evaluate(
          'getComputedStyle(document.querySelector("input.sc-input")).borderTopStyle',
        ),
      ).toBe("solid");
      expect(
        await frame.evaluate(
          'document.fonts.load(\'1em "Pretendard Variable"\', "가").then((faces) => faces.length)',
        ),
      ).toBeGreaterThan(0);
      await frame.fill("input.sc-input", "Dana");
      await frame.click("button.sc-button");
      await frame.waitForSelector("text=Hello, Dana!");
      // The widget on the front page, in a frame of its own.
      await page.goto(`${at}/`);
      const widget = await frameOf(page, "iframe.sc-plugin-frame-widget");
      await widget.waitForSelector(".pl-hello-text").catch((error) => sayWhy(widget, error));
      expect(await widget.textContent(".pl-hello-text")).toBe("Hello, Dana!");
      // Every file of the frames came from the command, and nothing else was refused. Two answers
      // of the console's own stand here as on the console itself, and are not the command's: a
      // token may not list tokens, which the pages ask for along with who is signed in, before
      // they know a token asks; and the fixture's people have pictures at addresses nobody
      // answers, which the console says of a picture it could not fetch.
      expect(frameFiles.length).toBeGreaterThan(3);
      expect(new Set(frameFiles)).toEqual(new Set([`200 ${at}`]));
      const theConsolesOwn = new Set(["403 /api/v1/tokens", "502 /api/v1/pictures"]);
      expect(refused.filter((line) => !theConsolesOwn.has(line))).toEqual([]);
    } finally {
      await context.close();
      serve.kill();
    }
  }, 120_000);
});
