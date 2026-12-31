import process from "node:process";
import {
  decisionFilePath,
  projectPath,
  type RestDecision,
  restDecisionSchema,
  restErrorSchema,
} from "@skillcdn/console/api";
import pino from "pino";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createPgBlobStore } from "./adapters/pg-blob-store.js";
import { pictureSizeOf } from "./picture-size.js";
import type { BlobStore } from "./ports/blob-store.js";
import { Previews } from "./previews/previews.js";
import { apiOf, boardOf, formOf } from "./testing/api.js";
import { createFixtureProvider } from "./testing/fixture-provider.js";
import { PREVIEW_THREAD } from "./testing/harness.js";
import { pngChunk, tinyGif } from "./testing/picture-bytes.js";
import { jpegOf, pngHeader, pngOf, pngOfChunks, quarters } from "./testing/picture-pixels.js";

// A picture's preview over the API (ADR-0287): `?preview=<size>` on the addresses that serve a
// file, answered under its own kind with the policies of every file, after the address has found
// the file and decided the asker may read it; where none is drawn, the file itself, said so.

const read = { blobs: 0 };
const previews = new Previews({ worker: PREVIEW_THREAD, logger: pino({ level: "silent" }) });

const h = boardOf(process.env.TEST_DATABASE_URL, ({ database }) => {
  const kept = createPgBlobStore(database);
  // The store, counted: a request refused reads nothing of it.
  const blobs: BlobStore = {
    put: (...args) => kept.put(...args),
    remove: (...args) => kept.remove(...args),
    letGo: (...args) => kept.letGo(...args),
    get: (...args) => {
      read.blobs += 1;
      return kept.get(...args);
    },
  };
  return {
    providers: [createFixtureProvider()],
    listed: ["alice", "bob", "carol"],
    admins: ["alice"],
    blobs,
    previews,
  };
});
const { get, sendAs } = apiOf(h);

beforeEach(() => {
  read.blobs = 0;
  vi.restoreAllMocks();
});

async function raise(
  cookie: string,
  project: string,
  files: readonly { name: string; type: string; bytes: Uint8Array }[],
): Promise<RestDecision> {
  const decision = { question: "Which?", options: [{ label: "This" }, { label: "That" }] };
  return await sendAs(
    restDecisionSchema,
    cookie,
    "POST",
    projectPath(project, "decisions"),
    formOf({ decision }, files),
    201,
  );
}

const fileOf = (decision: RestDecision, name: string): string =>
  decision.files?.find((file) => file.file.name === name)?.id ?? "";

/** Every file is served under these, its preview as well. */
function expectServedSafely(response: Response): void {
  expect(response.headers.get("x-content-type-options")).toBe("nosniff");
  expect(response.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
  expect(response.headers.get("cross-origin-resource-policy")).toBe("same-origin");
}

describe("a picture's preview, asked of a file's address", () => {
  let alice: string;
  let decision: RestDecision;
  const photo = jpegOf(1600, 1200, quarters(1600, 1200), { orientation: 6 });
  const mislabelled = pngOf(1400, 300, quarters(1400, 300));
  const small = pngOf(200, 100, quarters(200, 100));
  const bomb = pngOfChunks(
    pngHeader(50_000, 50_000),
    pngChunk("IDAT", Uint8Array.of(0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01)),
    pngChunk("IEND", new Uint8Array(0)),
  );

  beforeAll(async () => {
    alice = await h.signIn("alice");
    await h.project(alice, { key: "studio", name: "The studio", visibility: "private" });
    decision = await raise(alice, "studio", [
      { name: "photo.jpg", type: "image/jpeg", bytes: photo },
      // A PNG called a JPEG: what it is, its bytes say.
      { name: "shot.jpg", type: "image/jpeg", bytes: mislabelled },
      { name: "small.png", type: "image/png", bytes: small },
      { name: "moving.gif", type: "image/gif", bytes: tinyGif() },
      { name: "huge.png", type: "image/png", bytes: bomb },
    ]);
  });

  it("is drawn upright, within the size, under its own kind and the policies of every file", async () => {
    const response = await get(
      alice,
      `${decisionFilePath(decision.id, fileOf(decision, "photo.jpg"))}?preview=1024`,
    );
    expect(response.status, await response.clone().text()).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("x-preview")).toBe("1024");
    expect(response.headers.get("content-disposition")).toContain('inline; filename="photo.jpg"');
    expectServedSafely(response);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(Number(response.headers.get("content-length"))).toBe(bytes.length);
    expect(pictureSizeOf(bytes)).toMatchObject({
      type: "image/jpeg",
      width: 768,
      height: 1024,
      turn: 1,
    });
    expect(bytes.length).toBeLessThan(photo.length);
  });

  it("is served at the project's address of the file too, and kept for whoever asks again", async () => {
    const at = `${projectPath("studio", "files", fileOf(decision, "photo.jpg"))}?preview=512`;
    const first = await get(alice, at);
    expect(first.status).toBe(200);
    expect(first.headers.get("x-preview")).toBe("512");
    const drawn = new Uint8Array(await first.arrayBuffer());
    read.blobs = 0;
    const again = await get(alice, at);
    expect(new Uint8Array(await again.arrayBuffer())).toEqual(drawn);
    // Kept in memory: the file's bytes are not read again.
    expect(read.blobs).toBe(0);
  });

  it("of a PNG called a JPEG is a PNG, by its bytes and its name", async () => {
    const response = await get(
      alice,
      `${decisionFilePath(decision.id, fileOf(decision, "shot.jpg"))}?preview=1024`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toContain('filename="shot.png"');
    expect(pictureSizeOf(new Uint8Array(await response.arrayBuffer()))).toMatchObject({
      type: "image/png",
      width: 1024,
      height: 219,
    });
  });

  it("of a picture already within the size is the picture as kept", async () => {
    const response = await get(
      alice,
      `${decisionFilePath(decision.id, fileOf(decision, "small.png"))}?preview=512`,
    );
    expect(response.headers.get("x-preview")).toBe("512");
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(small);
  });

  it("where none is drawn, is the file itself, and says why", async () => {
    const moving = await get(
      alice,
      `${decisionFilePath(decision.id, fileOf(decision, "moving.gif"))}?preview=512`,
    );
    expect(moving.status).toBe(200);
    expect(moving.headers.get("x-preview")).toBe("none");
    expect(moving.headers.get("x-preview-reason")).toBe("unsupported");
    expect(moving.headers.get("content-type")).toBe("image/gif");
    expectServedSafely(moving);
    const huge = await get(
      alice,
      `${decisionFilePath(decision.id, fileOf(decision, "huge.png"))}?preview=512`,
    );
    expect(huge.status).toBe(200);
    expect(huge.headers.get("x-preview-reason")).toBe("too_large");
    expect(new Uint8Array(await huge.arrayBuffer())).toEqual(bomb);
  });

  it("at a size outside the list is refused, and without one is the file as before", async () => {
    const at = decisionFilePath(decision.id, fileOf(decision, "photo.jpg"));
    for (const size of ["700", "abc", "1024.0", "", "99999999"]) {
      const refused = await get(alice, `${at}?preview=${size}`);
      expect(refused.status, size).toBe(400);
      expect(restErrorSchema.parse(await refused.json()).error.code).toBe("request.invalid");
    }
    const whole = await get(alice, at);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("x-preview")).toBeNull();
    expect(pictureSizeOf(new Uint8Array(await whole.arrayBuffer()))).toMatchObject({
      width: 1600,
      height: 1200,
      turn: 6,
    });
  });

  it("asked by nobody, or by a person the file is closed to, does no work: nothing read, nothing drawn", async () => {
    const asked = vi.spyOn(previews, "of");
    const at = `${decisionFilePath(decision.id, fileOf(decision, "photo.jpg"))}?preview=2048`;
    expect([401, 404]).toContain((await get({}, at)).status);
    const carol = await h.signIn("carol");
    expect((await get(carol, at)).status).toBe(404);
    expect(
      (
        await get(
          carol,
          `${projectPath("studio", "files", fileOf(decision, "photo.jpg"))}?preview=2048`,
        )
      ).status,
    ).toBe(404);
    // A bad size from someone the file is closed to says nothing of the file either.
    expect(
      (
        await get(
          carol,
          `${decisionFilePath(decision.id, fileOf(decision, "photo.jpg"))}?preview=7`,
        )
      ).status,
    ).toBe(404);
    expect(asked).not.toHaveBeenCalled();
    expect(read.blobs).toBe(0);
  });
});
