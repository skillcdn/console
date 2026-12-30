import { mkdir, mkdtemp, rm, rmdir, stat, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPageFiles, inPieces } from "./page-files.js";

// Files anybody may fetch, held once however many are being sent one.

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "console-page-files-"));
});
afterAll(() => rm(dir, { recursive: true, force: true }));

describe("a file of pages", () => {
  it("is one buffer for all who ask while anybody holds it", async () => {
    const path = join(dir, "index.js");
    await writeFile(path, "run();");
    const bytesOf = createPageFiles();
    const [one, other] = await Promise.all([bytesOf(path), bytesOf(path)]);
    expect(other).toBe(one);
    expect(await bytesOf(path)).toBe(one);
    expect(Buffer.from(one).toString("utf8")).toBe("run();");
  });

  it("is read again once it changed", async () => {
    const path = join(dir, "changes.js");
    await writeFile(path, "one();");
    const bytesOf = createPageFiles();
    const before = await bytesOf(path);
    await writeFile(path, "two();");
    // As long as before, and written within the same tick of a coarse clock.
    await utimes(path, new Date(), new Date(Date.now() + 5000));
    expect(Buffer.from(await bytesOf(path)).toString("utf8")).toBe("two();");
    expect(Buffer.from(before).toString("utf8")).toBe("one();");
  });

  it("is read for whoever asks next where it could not be", async () => {
    const path = join(dir, "late.js");
    const bytesOf = createPageFiles();
    await expect(bytesOf(path)).rejects.toThrow("ENOENT");
    await writeFile(path, "late();");
    expect(Buffer.from(await bytesOf(path)).toString("utf8")).toBe("late();");
    // One that is there and does not open is the same file once it does, by its time and its size.
    const shut = join(dir, "shut.js");
    const at = new Date(1_700_000_000_000);
    await mkdir(shut);
    await utimes(shut, at, at);
    const { size } = await stat(shut);
    await expect(bytesOf(shut)).rejects.toThrow("EISDIR");
    await rmdir(shut);
    await writeFile(shut, "x".repeat(size));
    await utimes(shut, at, at);
    expect((await bytesOf(shut)).byteLength).toBe(size);
  });
});

it("a body in pieces is what its parts are, one behind another, and no copy of them", async () => {
  const large = new Uint8Array(150_000).fill(120);
  const first = new TextEncoder().encode("first;");
  const read: Uint8Array[] = [];
  for await (const piece of inPieces([first, new Uint8Array(), large])) {
    read.push(piece);
  }
  expect(Buffer.concat(read)).toEqual(Buffer.concat([first, large]));
  expect(new Set(read.map(({ buffer }) => buffer))).toEqual(new Set([first.buffer, large.buffer]));
});
