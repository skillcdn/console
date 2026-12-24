import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AVATAR_SETS, type AvatarSet, avatarDataUrl, rollAvatar } from "@skillcdn/console/api";
import { type Browser, chromium } from "playwright";
import { build } from "vite";
import { afterAll, beforeAll, expect, it } from "vitest";

// The face of an agent account in a plugin's frame, on a console that draws its accounts from
// sets of its own (`persona.avatarSets`): the page hands the frame a picture it drew itself, since
// the frame has none of those sets, and it is the same face as on the page around it. The page
// here is the package's component alone, built as a console of one's own is, and nothing of it is
// served: the browser is answered from the files built.

const FACE_WEB = fileURLToPath(new URL("../testing/fixtures/face-web/", import.meta.url));
const ORIGIN = "http://console.test";
/** A plugin's page that asks for one account's face, and shows the bytes it was handed. */
const FRAME = `<!doctype html><body><script>
  addEventListener("message", ({ data }) => {
    if (data.t !== "result") return;
    document.body.textContent = data.ok
      ? data.value.kind + " " + btoa(String.fromCharCode(...new Uint8Array(data.value.bytes)))
      : data.error.code;
  });
  addEventListener("load", () =>
    parent.postMessage({ v: 1, t: "call", id: "1", method: "people.picture", params: { id: "p1" } }, "*"));
</script></body>`;

let browser: Browser;
let built: string;

beforeAll(async () => {
  built = await mkdtemp(join(tmpdir(), "console-frame-faces-"));
  await build({
    root: FACE_WEB,
    configFile: false,
    logLevel: "warn",
    build: { outDir: built, emptyOutDir: true, chunkSizeWarningLimit: 4000 },
  });
  browser = await chromium.launch();
});

afterAll(async () => {
  await browser?.close();
  if (built !== undefined) {
    await rm(built, { recursive: true, force: true });
  }
});

it("hands a plugin's frame the face its own console draws, from the sets that console has", async () => {
  const avatarParts = rollAvatar("mira");
  const [shipped] = AVATAR_SETS;
  // A set of the console's own, under the version the parts name: another face than the shipped one.
  const own = [{ ...shipped, grounds: ["#ff0000"] } as AvatarSet];
  const page = await browser.newPage();
  await page.addInitScript((given) => Object.assign(globalThis, { given }), {
    avatarParts,
    sets: own,
  });
  await page.route(`${ORIGIN}/**`, async (route) => {
    const { pathname } = new URL(route.request().url());
    if (pathname === "/frame.html") {
      await route.fulfill({ contentType: "text/html", body: FRAME });
      return;
    }
    const file = pathname === "/" ? "index.html" : pathname.slice(1);
    await route.fulfill({
      contentType: file.endsWith(".html") ? "text/html" : "text/javascript",
      body: await readFile(join(built, file)),
    });
  });
  await page.goto(`${ORIGIN}/`);
  const frame = await (await page.waitForSelector("iframe")).contentFrame();
  await frame?.waitForFunction("document.body.textContent.trim() !== ''");
  const [kind, bytes] = String(await frame?.evaluate("document.body.textContent")).split(" ");
  expect(kind).toBe("agent");
  expect(`data:image/png;base64,${bytes}` === avatarDataUrl(avatarParts, 128, own)).toBe(true);
  expect(avatarDataUrl(avatarParts, 128, own)).not.toBe(avatarDataUrl(avatarParts, 128));
});
