// Holds listing/, what the console is listed with in the directories of AI apps (ADR-0175), to
// what those directories take: each folder holds the files of its directory and no other, the two
// manifests say the same, the words are within the directories' limits, the review cases are as
// many as a review asks for and name tools the pack's address has, every file a manifest names is
// there, and the ZIP one directory is given holds what its manifest names. A directory's own
// validation, at its portal, is the last word; this keeps an edit from breaking what is known of it.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { crc32 } from "node:zlib";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { entriesOf, zipOf } from "./pack-listing.mjs";

/** What the directory that reads this repository is given, by this path, which never changes. */
const CLAUDE = "listing/plugin";
/** The portable files, which the other directory is given as one ZIP with the skill. */
const PORTABLE = "listing/chatgpt";
const ADDRESS = "https://skillcdn.ai/gh/skillcdn/console";
const TOOLS = ["browse_repo", "search_repo", "load_skill", "read_repo_file"];

const json = (folder, file) => JSON.parse(readFileSync(join(folder, file), "utf8"));
const length = (text) => [...text].length;
/** The files of a folder that git tracks or would track: what a directory that reads git is given. */
const filesOf = (folder) =>
  execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", folder],
    { encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file.length > 0 && existsSync(file))
    .map((file) => file.slice(folder.length + 1))
    .sort();

/** The members of a ZIP as its central directory lists them, each with the bytes stored for it. */
function membersOf(archive) {
  const end = archive.length - 22;
  assert.equal(archive.readUInt32LE(end), 0x06054b50, "the archive ends with its directory's end");
  const members = [];
  let at = archive.readUInt32LE(end + 16);
  for (let index = 0; index < archive.readUInt16LE(end + 10); index += 1) {
    assert.equal(archive.readUInt32LE(at), 0x02014b50);
    const named = archive.readUInt16LE(at + 28);
    const name = archive.toString("latin1", at + 46, at + 46 + named);
    const local = archive.readUInt32LE(at + 42);
    assert.equal(archive.readUInt32LE(local), 0x04034b50, name);
    const from = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    members.push({
      name,
      method: archive.readUInt16LE(at + 10),
      stamp: [archive.readUInt16LE(at + 12), archive.readUInt16LE(at + 14)],
      sum: archive.readUInt32LE(at + 16),
      bytes: archive.subarray(from, from + archive.readUInt32LE(at + 24)),
    });
    at += 46 + named + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  return members;
}

const portable = json(PORTABLE, "plugin.json");
const claude = json(CLAUDE, ".claude-plugin/plugin.json");
const openai = portable.extensions["com.openai"];
const face = openai.interface;

test("each folder holds the files of its directory, and nothing of the other format", () => {
  // A directory refuses a submission for a file it does not take, the other format's among them.
  assert.deepEqual(filesOf(CLAUDE), [
    ".claude-plugin/icon.png",
    ".claude-plugin/plugin.json",
    ".mcp.json",
    "README.md",
    "skills/get-started/SKILL.md",
  ]);
  assert.deepEqual(filesOf(PORTABLE), [
    "assets/icon.png",
    "assets/logo-dark.png",
    "assets/logo.png",
    "mcp.json",
    "plugin.json",
  ]);
});

test("the portable manifest holds the keys its schema allows and names itself as the schema asks", () => {
  const allowed = [
    "$schema",
    "name",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "keywords",
    "extensions",
  ];
  assert.deepEqual(
    Object.keys(portable).filter((key) => !allowed.includes(key)),
    [],
  );
  assert.equal(portable.$schema, "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json");
  assert.match(portable.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.ok(portable.name.length <= 64);
  assert.match(portable.version, /^\d+\.\d+\.\d+$/);
  assert.ok(length(portable.description) <= 1024);
  assert.ok(portable.keywords.length <= 25);
  assert.deepEqual(
    Object.keys(portable.author).filter((key) => !["name", "email", "url"].includes(key)),
    [],
  );
});

test("the two manifests say the same of the plugin", () => {
  for (const key of [
    "name",
    "version",
    "description",
    "author",
    "homepage",
    "repository",
    "license",
    "keywords",
  ]) {
    assert.deepEqual(claude[key], portable[key], key);
  }
  assert.equal(claude.displayName, face.displayName);
  assert.equal(claude.supportUrl, face.supportURL);
  assert.equal(claude.privacyPolicyUrl, face.privacyPolicyURL);
  assert.equal(claude.termsOfServiceUrl, face.termsOfServiceURL);
});

test("the words are within what the directories take", () => {
  assert.ok(length(face.displayName) <= 30, "the name, at most 30");
  assert.ok(length(face.shortDescription) <= 30, "the subtitle, at most 30");
  // 4,000 at one directory; 2,000 at the other, whose form is given the same text.
  assert.ok(length(face.longDescription) <= 2000, "the description, at most 2,000");
  assert.ok(length(face.developerName) <= 80);
  assert.ok(face.capabilities.length <= 20);
  for (const capability of face.capabilities) assert.ok(length(capability) <= 120, capability);
  assert.ok(face.defaultPrompt.length <= 3);
  assert.equal(new Set(face.defaultPrompt).size, face.defaultPrompt.length);
  for (const prompt of face.defaultPrompt) {
    assert.ok(length(prompt) <= 128, prompt);
    assert.ok(!prompt.includes("\n") && !prompt.includes("@"), prompt);
  }
  for (const [locale, words] of Object.entries(openai.publication.translations)) {
    assert.ok(length(words.subtitle) <= 30, `${locale}: the subtitle, at most 30`);
    assert.ok(length(words.description) <= 4000, `${locale}: the description`);
  }
  for (const key of ["websiteURL", "supportURL", "privacyPolicyURL", "termsOfServiceURL"]) {
    assert.match(face[key], /^https:\/\/[^\s@]+$/, key);
  }
  for (const key of ["documentationUrl", "supportUrl", "privacyPolicyUrl", "termsOfServiceUrl"]) {
    assert.match(claude[key], /^https:\/\/[^\s@]+$/, key);
  }
});

test("the words name no price and say that the plugin only reads", () => {
  const said = [
    face.displayName,
    face.shortDescription,
    face.longDescription,
    portable.description,
    ...face.capabilities,
    ...face.defaultPrompt,
  ].join("\n");
  assert.doesNotMatch(said, /\b(free|pric(e|es|ing)|costs?|discounts?|trial|subscriptions?)\b/i);
  assert.doesNotMatch(face.displayName, /\b(MCP|plugin|server|official)\b/i);
  // The name is the product's (ADR-0300): the subtitle and the first paragraph say guide.
  assert.match(face.shortDescription, /guide/i);
  assert.match(face.longDescription.split("\n\n")[0], /guide/i);
  assert.match(face.longDescription, /Read-only/);
  assert.match(face.longDescription, /does not connect to your board/);
});

test("a review is given five cases that pass and three that do not, each naming the pack's own tools", () => {
  const { positive, negative } = openai.review.test_cases;
  assert.equal(positive.length, 5);
  assert.equal(negative.length, 3);
  for (const one of positive) {
    assert.ok(one.description && one.prompt && one.expected_behavior, one.description);
    assert.ok(length(one.description) <= 4000);
    for (const tool of one.tools_triggered.split(",")) {
      assert.ok(TOOLS.includes(tool.trim()), `${one.description}: ${tool}`);
    }
  }
  for (const one of negative) {
    assert.ok(one.description && one.prompt && one.expected_behavior, one.description);
  }
  assert.equal(openai.review.commerce, false);
});

test("both connections name the pack's address alone, each in its format's words", () => {
  const agentPlugins = json(PORTABLE, "mcp.json");
  assert.equal(agentPlugins.$schema, "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json");
  // The address asks for no sign-in, and a package for the directory says so on the server's entry.
  assert.deepEqual(agentPlugins.mcpServers, {
    "skillcdn-console": {
      type: "streamable-http",
      url: ADDRESS,
      extensions: { "com.openai": { auth: { type: "none" } } },
    },
  });
  assert.deepEqual(json(CLAUDE, ".mcp.json").mcpServers, {
    "skillcdn-console": { type: "http", url: ADDRESS },
  });
});

test("the ZIP holds what the portable manifest names, the one skill with it, and nothing else", () => {
  const entries = entriesOf();
  const names = entries.map((entry) => entry.name);
  assert.deepEqual(names, [
    "assets/icon.png",
    "assets/logo-dark.png",
    "assets/logo.png",
    "mcp.json",
    "plugin.json",
    "skills/get-started/SKILL.md",
  ]);
  // A path of the manifest is one from the ZIP's root, where the manifest itself lies.
  for (const path of [face.composerIcon, face.logo, face.logoDark, openai.onboardingSkill]) {
    assert.match(path, /^\.\//, path);
    assert.ok(names.includes(path.slice(2)), `${path} is in the ZIP`);
  }
  // The skill is kept once, where the other directory reads it, and packed from there.
  assert.equal(
    entries.find((entry) => entry.name === "skills/get-started/SKILL.md").from,
    `${CLAUDE}/skills/get-started/SKILL.md`,
  );
  assert.ok(!existsSync(join(PORTABLE, "skills")), "no second copy of the skill");
});

test("the ZIP is the same bytes each time, and reads back as the files it was made of", () => {
  const entries = entriesOf();
  const archive = zipOf(entries);
  assert.ok(archive.equals(zipOf(entriesOf())), "packed twice, the same bytes");
  const members = membersOf(archive);
  const files = members.filter((member) => !member.name.endsWith("/"));
  assert.deepEqual(
    files.map((member) => member.name),
    entries.map((entry) => entry.name),
  );
  // A folder stands before what it holds, as an archive made of a tree has it.
  assert.deepEqual(
    members.map((member) => member.name).filter((name) => name.endsWith("/")),
    ["assets/", "skills/", "skills/get-started/"],
  );
  for (const member of members) {
    assert.equal(member.method, 0, `${member.name} is stored as it is`);
    assert.deepEqual(member.stamp, [0, 33], `${member.name} carries the one fixed date`);
    assert.equal(member.sum, crc32(member.bytes), member.name);
  }
  for (const [index, entry] of entries.entries()) {
    const source = readFileSync(entry.from);
    const held = /\.(json|md)$/.test(entry.name)
      ? Buffer.from(source.toString("utf8").replaceAll("\r\n", "\n"), "utf8")
      : source;
    assert.ok(files[index].bytes.equals(held), `${entry.name} is the file of the repository`);
  }
});

test("every picture a manifest names is there, as a PNG that is square", () => {
  // The directory that reads the repository takes its icon from the manifest's own folder.
  assert.equal(claude.icon, "./.claude-plugin/icon.png");
  const pictures = [
    ...[face.composerIcon, face.logo, face.logoDark].map((path) => join(PORTABLE, path)),
    join(CLAUDE, claude.icon),
  ];
  for (const path of pictures) {
    assert.ok(existsSync(path), path);
    const bytes = readFileSync(path);
    assert.equal(bytes.subarray(1, 4).toString("latin1"), "PNG", path);
    const width = bytes.readUInt32BE(16);
    assert.equal(width, bytes.readUInt32BE(20), `${path} is square`);
    assert.ok(width >= 48 && width <= 4096, path);
  }
  // One picture under two names: the icon is the logo of the portable files, copied with it.
  assert.ok(
    readFileSync(join(CLAUDE, claude.icon)).equals(readFileSync(join(PORTABLE, face.logo))),
    "the icon is the logo",
  );
});

test("each skill is named as its folder, and described within the format's bound", () => {
  const folders = readdirSync(join(CLAUDE, "skills"));
  assert.deepEqual(folders, ["get-started"]);
  for (const folder of folders) {
    const text = readFileSync(join(CLAUDE, "skills", folder, "SKILL.md"), "utf8");
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text.replace(/\r\n/g, "\n"));
    assert.ok(front, `${folder}: front matter`);
    const keys = [...front[1].matchAll(/^([a-z-]+):/gm)].map((match) => match[1]);
    assert.deepEqual(
      keys.filter((key) => !["name", "description", "license"].includes(key)),
      [],
    );
    assert.equal(/^name: (.+)$/m.exec(front[1])?.[1], folder);
    const description = JSON.parse(/^description: (".*")$/m.exec(front[1])?.[1] ?? '""');
    assert.ok(description.length > 0 && length(description) <= 1024, `${folder}: description`);
    assert.ok(`${portable.name}:${folder}`.length <= 64);
    for (const tool of text.matchAll(/`([a-z]+_[a-z_]+)`/g)) {
      assert.ok(TOOLS.includes(tool[1]), `${folder} names the tool ${tool[1]}`);
    }
  }
});

test("the plugin's own page has the words a directory asks of it", () => {
  const page = readFileSync(join(CLAUDE, "README.md"), "utf8").replace(/```[\s\S]*?```/g, "");
  assert.ok(page.split(/\s+/).filter((word) => /\w/.test(word)).length >= 40);
  assert.ok(page.includes(ADDRESS));
});

test("the repository's marketplace lists the plugin where it is, and its page says the line that installs it", () => {
  const marketplace = JSON.parse(readFileSync(".claude-plugin/marketplace.json", "utf8"));
  assert.match(marketplace.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(marketplace.plugins.length, 1);
  const [listed] = marketplace.plugins;
  assert.equal(listed.name, portable.name);
  assert.equal(listed.source, `./${CLAUDE}`);
  assert.ok(length(listed.description) <= 1024);
  // The line installs the plugin from this repository, by the name the marketplace lists it under.
  const page = readFileSync(join(CLAUDE, "README.md"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(page.includes(`\n/plugin install ${portable.name} --marketplace skillcdn/console\n`));
});

test("the plugin is no part of the pack", () => {
  const manifest = readFileSync("SKILLCDN.md", "utf8").replace(/\r\n/g, "\n");
  assert.match(manifest, /^exclude:\n(?: {2}- .+\n)*? {2}- listing\n/m);
});
