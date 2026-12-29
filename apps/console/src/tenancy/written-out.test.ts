import { mkdir, mkdtemp, readdir, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Unwritten, type Writing, writeOut as written } from "./written-out.js";

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "console-written-"));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

async function* lines(...of: string[]): AsyncGenerator<string> {
  yield* of;
}

const noLinks = () =>
  Promise.reject(Object.assign(new Error("no links here"), { code: "ENOTSUP" }));

describe.each([
  ["with links", undefined],
  ["without links", noLinks],
])("files that are written whole, on a disk %s", (_disk, linking) => {
  const writeOut = (writings: readonly Writing[]) => written(writings, linking);

  it("puts them there, their owner's alone, and takes them away again where it is told to", async () => {
    const [list, secret] = [join(folder, "a.keys"), join(folder, "a")];
    const takeBack = await writeOut([
      { file: list, holds: lines("one\n", "two\n") },
      { file: secret, holds: "secret\n" },
    ]);
    expect(await readFile(list, "utf8")).toBe("one\ntwo\n");
    expect(await readFile(secret, "utf8")).toBe("secret\n");
    expect((await readdir(folder)).sort()).toEqual(["a", "a.keys"]);
    if (process.platform !== "win32") {
      expect((await stat(secret)).mode & 0o777).toBe(0o600);
      expect((await stat(list)).mode & 0o777).toBe(0o600);
    }
    await takeBack();
    expect(await readdir(folder)).toEqual([]);
  });

  it("leaves none of them where one is not finished, and says what went wrong", async () => {
    const seen: string[][] = [];
    async function* breaking(): AsyncGenerator<string> {
      yield "one\n";
      seen.push(await readdir(folder));
      throw new Error("the bucket went away");
    }
    await expect(
      writeOut([
        { file: join(folder, "whole"), holds: "whole\n" },
        { file: join(folder, "a.keys"), holds: breaking() },
      ]),
    ).rejects.toThrow("the bucket went away");
    // While it was written, nothing had the name of a finished file.
    expect(seen).toEqual([["a.keys.part", "whole.part"]]);
    expect(await readdir(folder)).toEqual([]);
  });

  it("writes over nothing that is there, whoever put it there and whenever", async () => {
    const there = join(folder, "there");
    await writeFile(there, "mine\n");
    const refusal = await writeOut([
      { file: join(folder, "first"), holds: "first\n" },
      { file: there, holds: "theirs\n" },
    ]).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(Unwritten);
    expect(refusal).toMatchObject({
      file: there,
      message: "it is there already, and is not written over",
    });
    expect(await readdir(folder)).toEqual(["there"]);
    // Taken while the file was being written.
    const late = join(folder, "late");
    async function* slow(): AsyncGenerator<string> {
      yield "theirs\n";
      await writeFile(late, "mine\n");
    }
    await expect(
      writeOut([
        { file: join(folder, "first"), holds: "first\n" },
        { file: late, holds: slow() },
      ]),
    ).rejects.toMatchObject({ file: late });
    expect(await readFile(late, "utf8")).toBe("mine\n");
    expect((await readdir(folder)).sort()).toEqual(["late", "there"]);
  });

  it("writes anew what a killed run left beside the name", async () => {
    const file = join(folder, "a");
    await writeFile(`${file}.part`, "hal");
    await writeOut([{ file, holds: "whole\n" }]);
    expect(await readFile(file, "utf8")).toBe("whole\n");
    expect(await readdir(folder)).toEqual(["a"]);
  });
});

describe("a file that cannot be written", () => {
  it("is named, with why", async () => {
    const file = join(folder, "nowhere", "a");
    await expect(written([{ file, holds: "whole\n" }])).rejects.toMatchObject({
      file,
      message: "its directory is not there",
    });
  });

  it.skipIf(process.platform === "win32")(
    "goes through no link that lies in its place",
    async () => {
      const elsewhere = join(folder, "elsewhere");
      await mkdir(join(folder, "out"));
      const file = join(folder, "out", "a");
      await symlink(elsewhere, `${file}.part`);
      await written([{ file, holds: "whole\n" }]);
      expect(await readdir(folder)).toEqual(["out"]);
      await symlink(elsewhere, join(folder, "out", "b"));
      await expect(
        written([{ file: join(folder, "out", "b"), holds: "whole\n" }]),
      ).rejects.toMatchObject({ message: "it is there already, and is not written over" });
    },
  );
});
