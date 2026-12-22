// The skills under skills/ are maps of the command and the API (ADR-0015): they name commands,
// routes and files that live elsewhere, and a rename there must not leave a skill pointing at
// nothing. The indexer's own verdict on the format comes from `skillcdn check`, which runs
// before this in `pnpm check`; this checks what only this repository knows:
//   1. every `console <command>` a skill or the manifest names is a command of the command line
//      (the table in packages/console/src/cli/help.ts, plus help and version);
//   2. every `/api/v1/...` path a skill names is in docs/specs/rest.md or a page of docs/specs/rest/, spelled as there;
//   3. every link a skill or the manifest makes to a file of the repository resolves;
//   4. a skill's name is its directory's, and its description is within the authoring limit;
//   5. the manifest's document directories and exclusions exist;
//   6. a reference page that quotes files of the repository quotes them as they are.
// A changed meaning is not caught here: a change to the command or the API updates its spec
// and re-reads the skills that name it (docs/agreement/docs.md).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";

const root = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
);
const errors = [];
const fail = (file, message) => errors.push(`${file}: ${message}`);
const read = (file) => readFileSync(path.join(root, file), "utf8");

/** The front-matter as a flat map of its top-level scalar keys, and the lists under `documents` and `exclude`. */
function frontMatter(file, text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (match === null) {
    fail(file, "has no front-matter");
    return { scalars: {}, lists: {} };
  }
  const scalars = {};
  const lists = {};
  let list;
  for (const line of match[1].split(/\r?\n/)) {
    const item = /^ {2}- (.+)$/.exec(line);
    if (item !== null && list !== undefined) {
      lists[list].push(item[1].trim());
      continue;
    }
    const key = /^([a-z]+):(?: (.*))?$/.exec(line);
    if (key !== null) {
      list = key[2] === undefined ? key[1] : undefined;
      if (list !== undefined) {
        lists[list] = [];
      } else {
        scalars[key[1]] = key[2].replace(/^"(.*)"$/, "$1");
      }
    } else if (!/^ /.test(line)) {
      list = undefined;
    }
  }
  return { scalars, lists };
}

// 1. The commands the command line has.
const help = read("packages/console/src/cli/help.ts");
const commands = new Set(["help", "version"]);
for (const match of help.matchAll(/^ {2}"?([a-z][a-z-]*)"?: \{$/gm)) {
  commands.add(match[1]);
}
if (commands.size < 10) {
  fail("packages/console/src/cli/help.ts", "the table of commands was not found");
}

// 2. The routes the REST API documents.
const restPages = path.join(root, "docs/specs/rest");
const rest = [
  "docs/specs/rest.md",
  ...(existsSync(restPages) ? readdirSync(restPages).map((page) => `docs/specs/rest/${page}`) : []),
]
  .map(read)
  .join("\n");

const files = ["SKILLCDN.md"];
for (const entry of readdirSync(path.join(root, "skills"), { withFileTypes: true })) {
  if (entry.isDirectory()) {
    files.push(`skills/${entry.name}/SKILL.md`);
  }
}

for (const file of files) {
  if (!existsSync(path.join(root, file))) {
    fail(file, "is missing: a skill directory holds a SKILL.md");
    continue;
  }
  const text = read(file);
  const { scalars, lists } = frontMatter(file, text);

  for (const match of text.matchAll(/`console ([a-z][a-z-]*)/g)) {
    if (!commands.has(match[1])) {
      fail(file, `names \`console ${match[1]}\`, which is not a command of the command line`);
    }
  }
  for (const match of text.matchAll(/`(?:(?:GET|POST|PATCH|PUT|DELETE) )?(\/api\/v1[^`]*)`/g)) {
    if (!rest.includes(match[1])) {
      fail(
        file,
        `names \`${match[1]}\`, which the specification of the REST API does not spell so`,
      );
    }
  }
  for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1];
    if (/^[a-z]+:/.test(target) || target.startsWith("#")) {
      continue;
    }
    const bare = target.replace(/#.*$/, "");
    const resolved = bare.startsWith("/")
      ? path.join(root, bare)
      : path.join(root, path.dirname(file), bare);
    if (!existsSync(resolved)) {
      fail(file, `links to ${target}, which does not exist`);
    }
  }

  if (file === "SKILLCDN.md") {
    for (const directory of lists.documents ?? []) {
      const at = path.join(root, directory);
      if (!existsSync(at) || !statSync(at).isDirectory()) {
        fail(file, `declares the document directory ${directory}, which does not exist`);
      }
    }
    for (const excluded of lists.exclude ?? []) {
      if (!existsSync(path.join(root, excluded))) {
        fail(file, `excludes ${excluded}, which does not exist`);
      }
    }
  } else {
    const directory = path.basename(path.dirname(file));
    if (scalars.name !== directory) {
      fail(file, `is named ${scalars.name ?? "(nothing)"}, not ${directory} as its directory is`);
    }
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(scalars.name ?? "")) {
      fail(file, "has a name that is not lowercase words joined by single hyphens");
    }
    const description = scalars.description ?? "";
    if (description.length === 0 || description.length > 1024) {
      fail(file, `has a description of ${description.length} characters; 1 to 1024 are allowed`);
    }
    if (!/^---\r?\n[\s\S]*?\r?\n---\r?\n+# /.test(text)) {
      fail(file, "does not start its body with a level-one heading");
    }
  }
}

// 6. A reference page that quotes files of the repository quotes them as they are: a heading
//    `### \`<path>\`` followed by a fenced block holds the file's text, line for line, so that
//    an agent that has the skill and not the repository starts from the same shape.
for (const page of ["skills/building-a-console/references/the-default-console.md"]) {
  if (!existsSync(path.join(root, page))) {
    fail(page, "is missing");
    continue;
  }
  const text = read(page);
  let quoted = 0;
  for (const match of text.matchAll(
    /^### `([^`\n]+)`\r?\n\r?\n```[a-z]*\r?\n([\s\S]*?)\r?\n```/gm,
  )) {
    quoted += 1;
    const [, quotedPath, body] = match;
    if (!existsSync(path.join(root, quotedPath))) {
      fail(page, `quotes ${quotedPath}, which does not exist`);
      continue;
    }
    const file = read(quotedPath).replace(/\r\n/g, "\n");
    if (file !== `${body.replace(/\r\n/g, "\n")}\n`) {
      fail(page, `quotes ${quotedPath}, which differs: copy the file into the page again`);
    }
  }
  if (quoted === 0) {
    fail(page, "quotes no file");
  }
}

// 7. The pack as the image carries it (deploy/Dockerfile, ADR-0031) holds every file a page
//    of it links to. The image copies the manifest, skills/ and docs/ whole and a file
//    elsewhere by name, to the path it has in the repository; a link that resolves here and not
//    there is one a deployed console's index reports as leading nowhere, and a page copied by
//    name is read for its links as the others are. The build's ignore file keeps Markdown and
//    the workflows out of the context, so such a file is excepted there too.
const PACK_IN_IMAGE = "./packs/skillcdn/console/";
const carried = new Set();
for (const line of read("deploy/Dockerfile").split(/\r?\n/)) {
  const words = line.trim().split(/\s+/);
  const to = words.at(-1) ?? "";
  if (words[0] !== "COPY" || !to.startsWith(PACK_IN_IMAGE)) {
    continue;
  }
  const under = to.slice(PACK_IN_IMAGE.length);
  for (const from of words.slice(1, -1).filter((word) => word.startsWith("/repo/"))) {
    const source = from.slice("/repo/".length);
    carried.add(
      under.endsWith("/") || under === "" ? `${under}${path.posix.basename(source)}` : under,
    );
  }
}
const ignored = read(".dockerignore").split(/\r?\n/);
const pages = (directory) =>
  readdirSync(path.join(root, directory), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? pages(`${directory}/${entry.name}`)
      : entry.name.endsWith(".md")
        ? [`${directory}/${entry.name}`]
        : [],
  );
// A file is carried by name or under a folder copied whole; a folder, where a file under it is.
const inPack = (target) =>
  [...carried].some(
    (one) => target === one || target.startsWith(`${one}/`) || one.startsWith(`${target}/`),
  );
const whole = ["SKILLCDN.md", "skills", "docs"];
const byName = [...carried].filter((one) => !whole.includes(one));
if (!whole.every((one) => carried.has(one))) {
  fail("deploy/Dockerfile", "the copies of the console's own pack into the image were not found");
}
const left = new Map();
for (const one of byName) {
  if (!existsSync(path.join(root, one))) {
    fail("deploy/Dockerfile", `copies ${one} into the image's pack, which does not exist`);
  }
}
const read7 = [
  "SKILLCDN.md",
  ...pages("skills"),
  ...pages("docs"),
  ...byName.filter((one) => one.endsWith(".md") && existsSync(path.join(root, one))),
];
for (const file of read7) {
  for (const match of read(file).matchAll(/\]\(([^)\s]+)\)/g)) {
    const bare = match[1].replace(/#.*$/, "");
    if (bare === "" || /^[a-z]+:/.test(bare)) {
      continue;
    }
    const target = path.posix
      .normalize(
        bare.startsWith("/") ? bare.slice(1) : path.posix.join(path.posix.dirname(file), bare),
      )
      .replace(/\/$/, "");
    if (target.startsWith("..") || !existsSync(path.join(root, target)) || inPack(target)) {
      continue;
    }
    left.set(target, [...(left.get(target) ?? []), file]);
  }
}
for (const [target, from] of left) {
  fail(
    from[0],
    `links to ${target}${from.length === 1 ? "" : `, as ${from.length - 1} more do`}, which the image's pack does not carry: copy it in deploy/Dockerfile to the same path under ${PACK_IN_IMAGE}`,
  );
}
for (const one of byName) {
  if ((one.endsWith(".md") || one.startsWith(".github/")) && !ignored.includes(`!${one}`)) {
    fail(
      ".dockerignore",
      `keeps ${one} out of the build's context, which the image's pack carries: except it with !${one}`,
    );
  }
}

if (errors.length > 0) {
  process.stderr.write(`skills: ${errors.length} problem${errors.length === 1 ? "" : "s"}\n`);
  for (const error of errors) {
    process.stderr.write(`  ${error}\n`);
  }
  process.exit(1);
}
process.stdout.write(
  `skills: ${files.length - 1} skills and the manifest name ${commands.size} commands' and the API's paths that exist\n`,
);
