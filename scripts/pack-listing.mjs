// The one ZIP a directory that takes an upload is given (ADR-0175): the portable files of
// listing/chatgpt, and the one skill, which is kept once, in listing/plugin, where the directory
// that reads this repository finds it. One commit gives one archive, byte for byte, whoever packs
// it and where: the entries stand in the order of their names, each stored as it is under one
// fixed date, and a text file is packed with the line ends git holds, whatever a checkout made of
// them. What is packed is what git tracks: a file left beside the sources is not, and a tracked
// one that is gone, or a source with no file, stops the packing with nothing written.
//
//   node scripts/pack-listing.mjs [<output>]   writes skillcdn-console-plugin.zip at the
//                                              repository's root, or <output>
//   node scripts/pack-listing.mjs --list       what the ZIP holds, and the file each entry is
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { crc32 } from "node:zlib";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofItsFolder } from "./git-env.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The file a run writes where it is given no other, at the repository's root. */
export const OUTPUT = "skillcdn-console-plugin.zip";
/**
 * What is packed, and where in the ZIP it lands: the portable files at the ZIP's root, and the
 * skills of the plugin's folder under `skills/`, as the portable manifest names them.
 */
export const SOURCES = [
  ["listing/chatgpt", ""],
  ["listing/plugin/skills", "skills/"],
];
/** A file whose line ends a checkout may have turned, and which is packed as git holds it. */
const TEXT = /\.(json|md)$/;
/** 1980-01-01 00:00:00, the first date the format can say, as its two numbers. */
const TIME = 0;
const DATE = (1 << 5) | 1;

/**
 * The entries of the ZIP in their order, each with its name there and the file it is in the
 * repository: every file of the sources that git tracks, and no other, so that a copy an editor
 * left, a file not added yet or an archive packed before is never uploaded. A tracked file that
 * is not in the working tree and a source that holds no file are refused: the manifest names
 * what they held, and an archive short of it is taken by no directory. The repository is the one
 * this file is in, whatever repository a hook that runs it was started for.
 */
export function entriesOf(root = ROOT) {
  const entries = [];
  for (const [folder, under] of SOURCES) {
    const files = execFileSync("git", ["ls-files", "-z", "--cached", "--", folder], {
      cwd: root,
      env: ofItsFolder(),
      encoding: "utf8",
    })
      .split("\0")
      .filter((file) => file.length > 0);
    if (files.length === 0) throw new Error(`${folder}: git tracks no file there to pack`);
    for (const from of files) {
      if (!existsSync(join(root, from))) {
        throw new Error(`${from}: tracked, and not in the working tree`);
      }
      entries.push({ name: `${under}${from.slice(folder.length + 1)}`, from });
    }
  }
  const names = entries.map((entry) => entry.name);
  for (const name of names) {
    // A name is written as its bytes with no flag for an encoding, so it is plain ASCII.
    if (!/^[A-Za-z0-9._/-]+$/.test(name)) throw new Error(`${name}: a name a ZIP may not carry`);
  }
  if (new Set(names).size !== names.length) throw new Error("two files land on one name");
  return entries.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The folders the entries are in, each named once, before what it holds. */
function foldersOf(entries) {
  const folders = new Set();
  for (const { name } of entries) {
    const parts = name.split("/").slice(0, -1);
    for (let depth = 1; depth <= parts.length; depth += 1) {
      folders.add(`${parts.slice(0, depth).join("/")}/`);
    }
  }
  return [...folders];
}

/** The bytes an entry is packed with. */
function bytesOf(entry, root) {
  const bytes = readFileSync(join(root, entry.from));
  if (!TEXT.test(entry.name)) return bytes;
  return Buffer.from(bytes.toString("utf8").replaceAll("\r\n", "\n"), "utf8");
}

/** The archive of the entries: each stored as it is, a folder before its files. */
export function zipOf(entries, root = ROOT) {
  const members = [
    ...foldersOf(entries).map((name) => ({ name, bytes: Buffer.alloc(0), folder: true })),
    ...entries.map((entry) => ({ name: entry.name, bytes: bytesOf(entry, root), folder: false })),
  ].sort((a, b) => (a.name < b.name ? -1 : 1));
  const locals = [];
  const central = [];
  let offset = 0;
  for (const { name, bytes, folder } of members) {
    const written = Buffer.from(name, "latin1");
    const sum = crc32(bytes);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(10, 4); // the version that reads it: 1.0, nothing is compressed
    local.writeUInt16LE(0, 6); // no flags
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt16LE(TIME, 10);
    local.writeUInt16LE(DATE, 12);
    local.writeUInt32LE(sum, 14);
    local.writeUInt32LE(bytes.length, 18);
    local.writeUInt32LE(bytes.length, 22);
    local.writeUInt16LE(written.length, 26);
    local.writeUInt16LE(0, 28); // no extra field
    locals.push(local, written, bytes);
    const listed = Buffer.alloc(46);
    listed.writeUInt32LE(0x02014b50, 0);
    listed.writeUInt16LE(20, 4); // written as version 2.0 writes, on no system of its own
    listed.writeUInt16LE(10, 6);
    listed.writeUInt16LE(0, 8);
    listed.writeUInt16LE(0, 10);
    listed.writeUInt16LE(TIME, 12);
    listed.writeUInt16LE(DATE, 14);
    listed.writeUInt32LE(sum, 16);
    listed.writeUInt32LE(bytes.length, 20);
    listed.writeUInt32LE(bytes.length, 24);
    listed.writeUInt16LE(written.length, 28);
    listed.writeUInt16LE(0, 30); // no extra field
    listed.writeUInt16LE(0, 32); // no comment
    listed.writeUInt16LE(0, 34); // one file, no other disk
    listed.writeUInt16LE(0, 36);
    listed.writeUInt32LE(folder ? 0x10 : 0, 38); // a folder is marked as one
    listed.writeUInt32LE(offset, 42);
    central.push(listed, written);
    offset += local.length + written.length + bytes.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(members.length, 8);
  end.writeUInt16LE(members.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20); // no comment
  return Buffer.concat([...locals, directory, end]);
}

function main(argv) {
  if (argv.length > 1 || (argv[0]?.startsWith("-") && argv[0] !== "--list")) {
    process.stderr.write("usage: node scripts/pack-listing.mjs [<output> | --list]\n");
    return 64;
  }
  let entries;
  try {
    entries = entriesOf();
  } catch (error) {
    process.stderr.write(`pack-listing: ${error.message}\n`);
    return 1;
  }
  if (argv[0] === "--list") {
    for (const { name, from } of entries) process.stdout.write(`${name}\t${from}\n`);
    return 0;
  }
  // A path given is one from where this is run; with none, the root, wherever that is.
  const output = argv[0] === undefined ? join(ROOT, OUTPUT) : resolve(argv[0]);
  const archive = zipOf(entries);
  writeFileSync(output, archive);
  process.stdout.write(`${output}: ${entries.length} files, ${archive.length} bytes\n`);
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  process.exitCode = main(process.argv.slice(2));
}
