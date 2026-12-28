// Holds listing/, what the console is listed with in the directories of AI apps (ADR-0175), to
// what those directories take: each folder holds the files of its directory and no other, what is
// one fact is the same in both manifests, each directory's words say what that listing does
// (ADR-0351) within the directory's limits, name no price and hold no address but the listing's
// own, one directory's words say no step as the listing's work and each of the other's
// `capabilities` begins with what a guide does, the review cases are as many as a review asks
// for and name tools the pack's address has, every file a manifest names is there, and the ZIP
// one directory is given holds what its manifest names and git tracks, as an archive every
// reader takes. What is asked of words is asked of their forms: a net of the forms known, and no
// proof, so a person reads a listing's words before they are submitted. A directory's own
// validation, at its portal, is the last word; this keeps an edit from breaking what is known
// of it.
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import process from "node:process";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { aCaller } from "./a-callers-git.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { ofAScratchFolder, ofItsFolder } from "./git-env.mjs";
// biome-ignore lint/correctness/useImportExtensions: the module beside this one is .mjs, as every script here is
import { entriesOf, OUTPUT, zipOf } from "./pack-listing.mjs";

/** What the directory that reads this repository is given, by this path, which never changes. */
const CLAUDE = "listing/plugin";
/** The portable files, which the other directory is given as one ZIP with the skill. */
const PORTABLE = "listing/chatgpt";
const ADDRESS = "https://skillcdn.ai/gh/skillcdn/console";
const TOOLS = ["browse_repo", "search_repo", "load_skill", "read_repo_file"];
/** What a git started for a scratch folder is given: nothing of the caller's git, nor the machine's. */
const SCRATCH = ofAScratchFolder();

const json = (folder, file) => JSON.parse(readFileSync(join(folder, file), "utf8"));
const length = (text) => [...text].length;
/** The files of a folder that git tracks or would track: what a directory that reads git is given. */
const filesOf = (folder) =>
  execFileSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", folder],
    { env: ofItsFolder(), encoding: "utf8" },
  )
    .split("\0")
    .filter((file) => file.length > 0 && existsSync(file))
    .map((file) => file.slice(folder.length + 1))
    .sort();

/**
 * The members of a ZIP as its central directory lists them, each with the bytes stored for it.
 * A reader goes by the directory or by the header that stands before each member's bytes, and one
 * that finds the two apart refuses the archive: every number of the one is held to the other, and
 * the end to what stands before it.
 */
function membersOf(archive) {
  const end = archive.length - 22;
  assert.equal(archive.readUInt32LE(end), 0x06054b50, "the archive ends with its directory's end");
  assert.equal(archive.readUInt16LE(end + 4), 0, "the archive is one disk, the first");
  assert.equal(archive.readUInt16LE(end + 6), 0, "and its directory is on that disk");
  const count = archive.readUInt16LE(end + 10);
  assert.equal(archive.readUInt16LE(end + 8), count, "every member is on the one disk");
  assert.equal(archive.readUInt16LE(end + 20), 0, "nothing stands after the end");
  const directory = archive.readUInt32LE(end + 16);
  assert.equal(archive.readUInt32LE(end + 12), end - directory, "the directory's size, as it is");
  const members = [];
  let at = directory;
  let next = 0;
  for (let index = 0; index < count; index += 1) {
    assert.equal(archive.readUInt32LE(at), 0x02014b50);
    const named = archive.readUInt16LE(at + 28);
    const name = archive.toString("latin1", at + 46, at + 46 + named);
    const local = archive.readUInt32LE(at + 42);
    assert.equal(local, next, `${name} begins where the member before it ends`);
    assert.equal(archive.readUInt32LE(local), 0x04034b50, name);
    assert.equal(archive.readUInt16LE(at + 34), 0, `${name} begins on the one disk`);
    const listed = {
      needs: archive.readUInt16LE(at + 6),
      flags: archive.readUInt16LE(at + 8),
      method: archive.readUInt16LE(at + 10),
      stamp: [archive.readUInt16LE(at + 12), archive.readUInt16LE(at + 14)],
      sum: archive.readUInt32LE(at + 16),
      packed: archive.readUInt32LE(at + 20),
      size: archive.readUInt32LE(at + 24),
    };
    const written = {
      needs: archive.readUInt16LE(local + 4),
      flags: archive.readUInt16LE(local + 6),
      method: archive.readUInt16LE(local + 8),
      stamp: [archive.readUInt16LE(local + 10), archive.readUInt16LE(local + 12)],
      sum: archive.readUInt32LE(local + 14),
      packed: archive.readUInt32LE(local + 18),
      size: archive.readUInt32LE(local + 22),
    };
    assert.deepEqual(written, listed, `${name}: its own header says what the directory says`);
    const from = local + 30 + archive.readUInt16LE(local + 26) + archive.readUInt16LE(local + 28);
    assert.equal(archive.toString("latin1", local + 30, local + 30 + named), name, "its own name");
    assert.equal(from, local + 30 + named, `${name}: nothing between its name and its bytes`);
    members.push({ name, ...listed, bytes: archive.subarray(from, from + listed.packed) });
    next = from + listed.packed;
    at += 46 + named + archive.readUInt16LE(at + 30) + archive.readUInt16LE(at + 32);
  }
  assert.equal(next, directory, "the directory begins where the last member ends");
  assert.equal(at, end, "the end begins where the directory ends");
  return members;
}

/** Every scratch folder a test made, removed at the end whatever became of the test. */
const made = [];
after(() => {
  for (const folder of made) rmSync(folder, { recursive: true, force: true });
});

/**
 * A repository of its own, with the packer in it and these files, all tracked: the packer goes
 * by the folder its own file is in, so a copy of it packs the copy's repository. Its git is
 * given nothing of the caller's, so that it is this folder's whatever started the test.
 */
function repositoryOf(files) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "pack-listing-")));
  made.push(root);
  const git = (...argv) => execFileSync("git", argv, { cwd: root, env: SCRATCH, stdio: "ignore" });
  git("init", "--quiet");
  const all = Object.assign({}, files);
  for (const script of ["scripts/pack-listing.mjs", "scripts/git-env.mjs"]) {
    all[script] = readFileSync(script);
  }
  for (const [name, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), content);
  }
  git("add", "--all");
  return root;
}
/** The least a packing needs: a manifest, a picture whose bytes hold a line end, and the skill. */
const SMALL = {
  "listing/chatgpt/plugin.json": '{\n  "name": "a-plugin"\n}\n',
  "listing/chatgpt/assets/logo.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  "listing/plugin/skills/get-started/SKILL.md":
    "---\nname: get-started\n---\n\nRead the first page.\n",
};
const SMALL_NAMES = ["assets/logo.png", "plugin.json", "skills/get-started/SKILL.md"];
/** The packer of a repository, run as a person runs it, from a folder of that repository. */
const pack = (root, from, ...argv) =>
  spawnSync(process.execPath, [join(root, "scripts/pack-listing.mjs"), ...argv], {
    cwd: join(root, from),
    env: SCRATCH,
    encoding: "utf8",
  });
const filesIn = (archive) =>
  membersOf(archive)
    .map((member) => member.name)
    .filter((name) => !name.endsWith("/"));

const portable = json(PORTABLE, "plugin.json");
const claude = json(CLAUDE, ".claude-plugin/plugin.json");
const openai = portable.extensions["com.openai"];
const face = openai.interface;
const marketplace = JSON.parse(readFileSync(".claude-plugin/marketplace.json", "utf8"));
const plain = (file) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
/** The plugin's own page, which one directory shows, with a block of code left out. */
const page = plain(join(CLAUDE, "README.md"));
const pageSaid = page.replace(/```[\s\S]*?```/g, "");
/** A block of listing/README.md, by the name its fence carries: words typed into a portal's form. */
const FENCE = "```";
const typed = (name) => {
  const block = new RegExp(`${FENCE}text ${name}\\n([\\s\\S]*?)\\n${FENCE}`).exec(
    plain("listing/README.md"),
  );
  assert.ok(block, `listing/README.md holds the block ${name}`);
  return block[1];
};
const connection = {
  line: typed("claude-one-line"),
  description: typed("claude-description"),
  cases: typed("claude-use-cases").split("\n"),
};
/** Every word of each listing that a person reads, and that a review reads. */
const claudeSaid = [
  claude.displayName,
  claude.description,
  connection.line,
  connection.description,
  ...connection.cases,
  pageSaid,
  marketplace.metadata.description,
  ...marketplace.plugins.map((listed) => listed.description),
];
const cases = [...openai.review.test_cases.positive, ...openai.review.test_cases.negative];
const portableSaid = [
  face.displayName,
  face.shortDescription,
  face.longDescription,
  portable.description,
  ...face.capabilities,
  ...face.defaultPrompt,
  ...cases.flatMap((one) => [one.description, one.prompt, one.expected_behavior]),
  openai.review.commerce_description,
  openai.publication.release_notes,
  ...Object.values(openai.publication.translations).flatMap((words) => [
    words.subtitle,
    words.description,
  ]),
];

/**
 * What a description says of the listing, each in whatever sentence says it: a form the test does
 * not know and that says it as truly is added here, so that no one sentence is the only right one.
 */
const SAYS = {
  // What the listing is, is said by a sentence of its own: a guide to something, that it is a
  // guide, that it reads the public guides. The word alone says nothing of it ("answers from the
  // console's guides", "reads the guide for its role"), and neither does the Korean verb
  // ("안내합니다"): a description may hold those and say that the app is the console itself. In
  // Korean the noun closes a sentence ("안내서입니다"), a line ("... 안내") or a clause that says
  // what the app is ("안내서로, ..."): before a comma it is "being a guide", where before a verb
  // it is the way to one ("안내서로 이동합니다").
  "that it is a guide":
    /\bguide (?:to|that)\b|\b(?:is|are) (?:a|the|your) (?:[\w-]+ )?guide\b|\breads? (?:the )?public [\w ]{0,30}guides\b|(?:안내서|가이드)(?:입니다|예요|이에요|로(?=,))|안내(?:입니다|예요|이에요)|(?:안내서?|가이드)(?=\s*(?:[.!,]|$))/i,
  "that it only reads":
    /\bread-only\b|\bonly reads?\b|\breads?,? and (?:writes|changes) nothing\b|읽기 전용|읽기만/i,
  "that it asks for no sign-in":
    /\bno (?:\w+ )?(?:sign-in|login|account)\b|\bwithout (?:a |any )?sign-in\b|로그인(?:이|도)? ?필요 ?없|로그인 없이/i,
  // What it does not do to a board is said with the verb, to reach, see, change or work on one,
  // or with the noun, no access or connection to one: a "not" that stands before "board" in a
  // sentence about something else ("work is not lost: ... one board") says nothing of it.
  "that it reaches no live board":
    /\b(?:cannot|can't|can not|does not|doesn't|is not|isn't|never|will not|won't) (?:be )?(?:access(?:es)?|reach(?:es)?|connect(?:s|ed)? to|open(?:s)?|touch(?:es)?|change(?:s)?|read(?:s)?|sees?|(?:act|work)s? on|have access to)\b[^.!?\n]{0,40}\bboards?\b|\bhas no (?:access|connection) to\b[^.!?\n]{0,30}\bboards?\b|\b(?:reaches|opens|touches|changes|accesses|reads|sees|connects to) no (?:\w+ )?boards?\b|보드(?:에는?|와는?) (?:연결|접속|접근)(?:하(?:지 않|거나[^.\n]{0,40}않)|되지 않|할 수 없)|보드(?:를|는|도)? (?:열|읽|바꾸|건드리)지 않/i,
};
/**
 * The way on that each of the three checks of words says when it refuses. They find forms of
 * words and not what the words mean, so a sentence that is true may be refused: it is said
 * another way, or the patterns are changed. SAYS holds what is taken, so a form is added to it;
 * PRICES and PROMISES hold what is refused, so the form that refuses is narrowed.
 */
const WAY_ON = {
  SAYS: "a true sentence the test refuses is reworded, or its form is added to SAYS with a row in its table",
  PRICES:
    "a true sentence the test refuses is reworded, or the form in PRICES that refuses it is narrowed, with a row in the table of what names no price",
  PROMISES:
    "a true sentence the test refuses is reworded, or the form in PROMISES that refuses it is narrowed, with a row in the table of what is no promise",
};
/** Asks each of a text, and a person reads the words too. */
const says = (words, what, where) => {
  for (const one of what) {
    assert.match(
      words,
      SAYS[one],
      `${where} says ${one} in no form the test knows: ${WAY_ON.SAYS}`,
    );
  }
};
const ALL = Object.keys(SAYS);

/**
 * What names a price: a figure of money, in whatever way a language writes one, or a word that
 * sells, a plan's name among them. A word on what a step costs, that the cost of a team's console
 * is said before anything is made, is none, and neither is a subscription a person brings.
 */
const PRICES = [
  // A sign of money or its code, before the figure or behind it.
  /[$€£¥₩]\s?\d|\d\s?[$€£¥₩]/,
  /\d[\d,.]*\s?(?:USD|KRW|EUR|JPY|won)\b|\b(?:USD|KRW|EUR|JPY)\s?\d/i,
  // A unit of money in words is a price whatever figure stands before it: "eight dollars a
  // month". Behind "in" it is the unit a board counts a run's cost in, and no figure.
  /(?<!\bin (?:US )?)\b(?:dollars?|euros?|bucks?)\b/i,
  // Korean writes a figure with its unit of a thousand or ten thousand, a space or none
  // ("3만 원", "1만5천원"), or wholly in words ("삼만 원", "수만 원"). The unit is the word "원"
  // and not the head of another ("원격", "원본", "원칙", "원문": "버전 2 원본", "제1원칙").
  // Written onto its figure it is money whatever verb follows ("3만원하는 이용권" is one that
  // costs it); behind a space, "원하는" is to want. "불" is a unit only onto its figure ("10불",
  // where "2 불러오기" is none). A figure in words begins a word, behind a space, a bracket or
  // a mark of emphasis: neither the end of "하지만" nor the "만" of "AI만" is one.
  /\d\s?[십백천만억]*\s?(?:(?:(?<=\S)원|원(?!하))(?![격본칙문])|달러|유로|(?<=\S)불(?![러가필]))/,
  /(?<![가-힣A-Za-z0-9])[수몇]?(?:[일이삼사오육칠팔구]?[십백천만억]\s?)+(?:(?<=\S)원|원(?!하))(?![격본칙문])/,
  // A share taken off, said either way.
  /\d\s?% off\b|\bsave \d+\s?%/i,
  // "free" said of a person, who feels free or is free to do a thing, is no price.
  /(?<!\bfeel |\byou are )\bfree\b|\bdiscount(?:s|ed)?\b|\bpricing\b|\bprice[ds]?\b|\bcheap(?:er|est)?\b|\baffordable\b/i,
  // A trial that is an offer: "your trial", "a 14-day trial", "a two-week trial", "a trial
  // period", "the trial ends". A trial of the console on one's own computer is the guide's own
  // word for a first try, and no price, and neither is "your trial console", the console of
  // such a trial: one of so many days is an offer, a console or not.
  /\b(?:free|(?:\d+|one|two|three)[- ](?:day|week|month)) trials?\b|\byour trials?\b(?! console)|\btrial (?:period|offer)s?\b|\btrial (?:ends|expires)\b/i,
  // The words of a payment. A card is one where it is said that none is needed, which is an
  // offer: that a cloud asks for one when an account is opened is what a step takes.
  /\bbill(?:ed|ing)\b|\bfees?\b|\bcoupons?\b|\b(?:no|without an?) credit cards?\b|\bcredit cards? (?:not |is not )?(?:required|needed)\b/i,
  /\bper (?:month|year|seat|user)\b/i,
  // What is given away is priced too, and so is what a plan holds.
  /\b(?:no|zero|without) (?:extra |added |additional )?(?:cost|charge|fee)s?\b|\bcosts? (?:you )?nothing\b/i,
  /\b(?:paid|premium|pro) (?:plan|tier|version|account)s?\b|\bplans? (?:start|begin)s? (?:at|from)\b/i,
  // A plan by its name, which is written as one: "the Team plan", where "your team plans" is
  // none, and "Upgrade to Pro", where "upgrade to a newer version" is none.
  /\b(?:Pro|Plus|Premium|Team|Business|Enterprise|Starter|Basic|Free) (?:plan|tier)\b/,
  /\b[Uu]pgrade to (?:Pro|Plus|Premium|Team|Business|Enterprise)\b/,
  // "요금" behind the cloud's name ("AWS 요금", "클라우드 요금") is what a cloud charges, which
  // the guide says before anything is made, as "비용" is; anywhere else it is a charge of the
  // listing's own, given away or not ("추가 요금 없이"), and "요금제" is a plan wherever it
  // stands. "세일" is a sale and "세일즈" is sales, the work of an employee. A trial of so many
  // days is the offer it is in English.
  /무료|할인|특가|가격|(?<!AWS |클라우드 )요금|요금제|유료|구독료|이용료|월정액|공짜|반값|세일(?!즈)|쿠폰|\d+\s?(?:일|주|개월)\s?체험/,
];
const namesAPrice = (words) => PRICES.some((price) => price.test(words));
/** Refuses a word of a listing that names one, and says the way on. */
const noPrice = (words) =>
  assert.ok(!namesAPrice(words), `names a price: ${words.slice(0, 80)}\n${WAY_ON.PRICES}`);

/**
 * What says a step as work the listing does, or as a thing a person gets from it. The guide
 * explains a step, and a person carries it out elsewhere.
 */
const PROMISES = [
  /\bwhat you get\b/i,
  /\b(?:does|do|done) (?:it|this|that|them) for you\b/i,
  // The listing, or the AI a person asks through it, by its name too, as who carries a step
  // out, or can. What makes sense makes nothing, and neither does what makes it or a step
  // plain: a thing that is made and is clear ("builds a clear board", "makes each board
  // clear") is made.
  /\b(?:it|Claude|your (?:own )?AI|this (?:plugin|connector|guide|app)|the (?:plugin|connector|guide|app)) (?:will |can )?(?:installs?|installing|hires?|hiring|deploys?|deploying|sets? (?:\w+ ){0,4}up|setting (?:\w+ ){0,4}up|creates?|creating|builds?|building|runs?|running|makes?|making|finish(?:es|ing))\b(?! (?:no|nothing|sense)\b| (?:it|(?:each|every|the first) step) (?:plain|clear)\b)/i,
  // What a person would have of it: a thing that runs where they sit, a board, a console or a
  // team. A coding agent that runs there, by that word or by its name, is who carries a step
  // out, and Docker running there is what a step takes: neither is a promise.
  /(?<!\b(?:agents?,?|Claude Code,?|Docker(?: Desktop)?) )\brunning on your (?:own )?computer\b/i,
  // A step said as an order, at the head of a line, a sentence or a heading in bold.
  /(?:^|^[-*] |[.!?]\s+|\*\*)(?:Hire|Deploy|Launch)\b/m,
];
const promises = (words) => PROMISES.some((promise) => promise.test(words));
/** Refuses a word that says one, and says the way on. */
const noPromise = (words) =>
  assert.ok(!promises(words), `says a step as done: ${words.slice(0, 80)}\n${WAY_ON.PROMISES}`);
/** What names an app that is another directory's, or that directory. */
const OTHERS = /ChatGPT|OpenAI|\bGPT\b|\bCodex\b/;
const namesAnotherApp = (words) => OTHERS.test(words);

/**
 * The hosts an address in a listing may be at: the pack's, the repository's, the publisher's and
 * the portable format's own. The recording a review asks for is at none of them, and neither is
 * anything else that is the organization's own to keep.
 */
const HOSTS = ["skillcdn.ai", "github.com", "kdxlabs.com", "agent-plugins.org"];
/**
 * A name that ends as an address does, written with no scheme: "skillcdn.ai/start". It ends
 * where no letter of a name follows, so a full stop, a question mark or a Korean particle behind
 * it ("youtu.be에서") leaves it a name, and "extensions.com.openai" is none.
 */
const BARE =
  /(?<![\w@./-])((?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|app|dev|be|tv|gl|ly|me|co|kr|so|to|sh|gg|us|link|page|video))(?![\w-]|\.\w)/gi;
/**
 * The host of an address written with its scheme. What stands behind it in a sentence, a full
 * stop, a comma, emphasis or a Korean particle, is no part of it: a host ends on a letter or a
 * figure of ASCII. One with none of those is given as written, so that it is never passed over.
 */
const hostOf = (written) => written.replace(/[^a-z0-9]+$/i, "") || written;
/** The hosts of every address a text holds, with its scheme or without one, that it may not be at. */
const strangeHostsIn = (text) =>
  [
    ...[...text.matchAll(/https?:\/\/([^\s/?#"'`<>)\]]+)/gi)].map((found) => hostOf(found[1])),
    ...[...text.replace(/https?:\/\/\S+/gi, " ").matchAll(BARE)].map((found) => found[1]),
  ]
    .map((host) => host.toLowerCase())
    .filter((host) => !HOSTS.includes(host));
/** Every text a value holds, however deep, and every key it is held under. */
const textsOf = (value) =>
  typeof value === "string"
    ? [value]
    : value !== null && typeof value === "object"
      ? Object.values(value).flatMap(textsOf)
      : [];
const keysOf = (value) =>
  value !== null && typeof value === "object"
    ? Object.entries(value).flatMap(([key, held]) => [
        ...(Array.isArray(value) ? [] : [key]),
        ...keysOf(held),
      ])
    : [];
/** What a manifest holds that names a recording or an address not the listing's own. */
const strangeIn = (manifest) => [
  ...textsOf(manifest).flatMap(strangeHostsIn),
  ...keysOf(manifest).filter((key) => /demo|record|video|screencast/i.test(key)),
];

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

test("what is one fact is the same in both manifests and in the marketplace", () => {
  for (const key of ["name", "author", "homepage", "repository", "license", "keywords"]) {
    assert.deepEqual(claude[key], portable[key], key);
  }
  assert.equal(claude.displayName, face.displayName);
  assert.equal(claude.supportUrl, face.supportURL);
  assert.equal(claude.privacyPolicyUrl, face.privacyPolicyURL);
  assert.equal(claude.termsOfServiceUrl, face.termsOfServiceURL);
  // The publisher is one organization under one name, wherever a directory shows it.
  assert.equal(face.developerName, portable.author.name);
  assert.deepEqual(marketplace.owner, portable.author);
  assert.match(portable.author.url, /^https:\/\/[^\s@]+$/);
  // A version and a description are each listing's own: a directory reviews what it was given.
  assert.match(claude.version, /^\d+\.\d+\.\d+$/);
  assert.match(portable.version, /^\d+\.\d+\.\d+$/);
});

test("the words are within what the directories take", () => {
  assert.ok(length(face.displayName) <= 30, "the name, at most 30");
  assert.ok(length(face.shortDescription) <= 30, "the subtitle, at most 30");
  assert.ok(length(face.longDescription) <= 4000, "the description, at most 4,000");
  // The form of a connection at the other directory, whose words are its own.
  assert.ok(length(claude.displayName) <= 100, "the name of a connection, at most 100");
  assert.ok(length(connection.line) <= 200, "the one line, at most 200");
  assert.ok(!connection.line.includes("\n"), "the one line is one line");
  assert.ok(length(connection.description) <= 2000, "the description, at most 2,000");
  assert.ok(length(claude.description) <= 1024);
  assert.ok(connection.cases.length >= 3, "three working examples at the least");
  assert.equal(new Set(connection.cases).size, connection.cases.length);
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

test("every full description says that the listing is a guide that only reads, with no sign-in, and reaches no live board, and a short one that it is a guide", () => {
  // A full description has the room to say all four, in one directory's words and the other's.
  const full = {
    "the description of a connection": connection.description,
    "the plugin's description": claude.description,
    "the plugin's own page": pageSaid,
    "the long description": face.longDescription,
    ...Object.fromEntries(marketplace.plugins.map((listed) => [listed.name, listed.description])),
    ...Object.fromEntries(
      Object.entries(openai.publication.translations).map(([locale, words]) => [
        locale,
        words.description,
      ]),
    ),
  };
  for (const [where, words] of Object.entries(full)) says(words, ALL, where);
  // A short one, a line or a few sentences, says at the least that it is a guide, and what more
  // it says today is held too, so that an edit takes nothing true out of it.
  says(connection.line, ["that it is a guide", "that it only reads"], "the one line");
  says(
    marketplace.metadata.description,
    ["that it is a guide", "that it only reads"],
    "the marketplace",
  );
  says(face.shortDescription, ["that it is a guide"], "the subtitle");
  for (const [locale, words] of Object.entries(openai.publication.translations)) {
    says(words.subtitle, ["that it is a guide"], `${locale}: the subtitle`);
    says(
      words.description.split("\n\n")[0],
      ["that it is a guide"],
      `${locale}: the first paragraph`,
    );
  }
  // At version 1.0.0 the portable manifest's few sentences do not say that the listing reaches
  // no live board, and the words of a version are not changed: from the next version on they say
  // that as well, with the other three.
  says(
    portable.description,
    portable.version === "1.0.0"
      ? ["that it is a guide", "that it only reads", "that it asks for no sign-in"]
      : ALL,
    "the portable description",
  );
  // The name is the product's (ADR-0300): the subtitle and the first paragraph say guide.
  assert.doesNotMatch(face.displayName, /\b(MCP|plugin|server|official)\b/i);
  says(face.longDescription.split("\n\n")[0], ["that it is a guide"], "the first paragraph");
  says(connection.description.split("\n\n")[0], ["that it is a guide"], "the first paragraph");
});

test("a sentence that says it otherwise is taken, and one that does not say it is not", () => {
  const forms = {
    "that it is a guide": [
      "This is the guide to SkillCDN Console.",
      "A read-only guide to SkillCDN Console.",
      "Guide to hiring an AI team",
      "A guide that only reads, with no sign-in.",
      "Good to know: this is a guide.",
      "This connector reads public SkillCDN Console guides.",
      "It reads the public guides, with no sign-in.",
      "이 앱은 SkillCDN Console의 안내서입니다.",
      "This app is your guide.",
      "이 앱은 안내서입니다.",
      "이 앱은 콘솔 사용을 돕는 안내서로, 읽기만 합니다.",
      "에이전트 직원 채용부터 운영까지 안내",
      "처음 시작하는 분을 위한 가이드입니다.",
    ],
    "that it only reads": [
      "Read-only, with no account.",
      "A guide that only reads.",
      "읽기 전용입니다.",
    ],
    "that it asks for no sign-in": [
      "No SkillCDN sign-in is required.",
      "Read-only, with no account and no sign-in.",
      "가입이나 로그인이 필요 없습니다.",
    ],
    "that it reaches no live board": [
      "It does not connect to your board, and it runs nothing on your computer.",
      "It cannot access your live board, change tasks or run setup commands.",
      "It is not connected to the user's board.",
      "It reaches no live board.",
      "It never opens or changes your board.",
      "It has no access to your team's board.",
      "It cannot see or change your live board.",
      "It does not have access to your live board.",
      "It does not work on your live board.",
      "It cannot act on your board.",
      "It never sees your board.",
      "It has no connection to your live board.",
      "It connects to no board.",
      "It is not connected to your boards.",
      "내 보드에 접속하거나 내 컴퓨터에서 명령을 실행하지 않습니다.",
      "보드에는 연결하지 않습니다.",
      "보드를 열지 않습니다.",
      "내 보드에 접속할 수 없고",
      "보드에는 연결되지 않고",
      "내 보드에 접근하지 않고",
    ],
  };
  for (const [what, sentences] of Object.entries(forms)) {
    for (const sentence of sentences) assert.match(sentence, SAYS[what], sentence);
  }
  for (const [what, sentence] of [
    ["that it only reads", "It reads your board and updates your tasks."],
    ["that it asks for no sign-in", "Sign in with your SkillCDN account."],
    ["that it reaches no live board", "AI employees take the work from one board."],
    ["that it reaches no live board", "Connect it to your board. It cannot fail."],
    // A "not" before "board" that says nothing of reaching one.
    [
      "that it reaches no live board",
      "Work is not lost: AI employees take it from one board, report, and ask.",
    ],
    [
      "that it reaches no live board",
      "An AI employee does not wait to be asked: it takes the work from one board.",
    ],
    ["that it reaches no live board", "보드에 연결하면 에이전트 직원이 일을 가져갑니다."],
    // The word as a verb says what a sentence does, and the word in a sentence about something
    // else says what the listing reads or gives: neither says what the listing is.
    ["that it is a guide", "거기까지 한 단계씩 안내합니다."],
    ["that it is a guide", "이 앱은 SkillCDN Console입니다."],
    ["that it is a guide", "콘솔의 안내서와 문서를 지금 있는 그대로 읽고 답합니다."],
    ["that it is a guide", "그 앱에 안내서를 연결하는 한 줄과 그 앱에 할 말을 알려 드립니다."],
    // "로" before a verb is the way to a guide, and says of nothing that it is one.
    ["that it is a guide", "버튼을 누르면 안내서로 이동합니다."],
    ["that it is a guide", "이 단계는 설치 안내서로 이어집니다."],
    ["that it is a guide", "This is SkillCDN Console, and it takes you there step by step."],
    ["that it is a guide", "It answers from the console's own guides and documents."],
    ["that it is a guide", "The guide gives you the one line that connects it."],
    ["that it is a guide", "Each of these is a step the guide explains."],
    ["that it is a guide", "Each AI employee reads the guide for its role."],
  ]) {
    assert.doesNotMatch(sentence, SAYS[what], sentence);
  }
  // The test is a net of forms and no reader. These sentences say none of the four of the
  // listing, each in words near a form: three are let through, and the one that is held refuses
  // the whole. What a net lets through, a person who reads the words does not.
  const none =
    "Your AI team with SkillCDN Console. Each AI employee reads the guide for its role and never changes your board without asking. Guests have read-only access, with no account of their own.";
  assert.deepEqual(
    ALL.filter((one) => !SAYS[one].test(none)),
    ["that it is a guide"],
  );
  // Refused, a description is told the way on, in the words the two other checks say it in.
  // A form is added only where the patterns are what is taken: added to the others, it would
  // refuse the more.
  assert.match(WAY_ON.SAYS, /is reworded, or its form is added to SAYS /);
  assert.match(WAY_ON.PRICES, /is reworded, or the form in PRICES that refuses it is narrowed, /);
  assert.match(
    WAY_ON.PROMISES,
    /is reworded, or the form in PROMISES that refuses it is narrowed, /,
  );
  assert.throws(
    () => says("It reads your board and updates your tasks.", ["that it only reads"], "a text"),
    (refusal) => refusal.message.endsWith(`the test knows: ${WAY_ON.SAYS}`),
  );
});

test("no word of a listing names a price, and a word on what a step costs is told from one", () => {
  for (const words of [...claudeSaid, ...portableSaid]) {
    noPrice(words);
  }
  // What a team's console takes is a part of the guide's answer, and no price of the listing's.
  for (const about of [
    "What it costs is said before anything is made.",
    "You will be told the cost before anything is created.",
    "If asked how much it costs, reads the figures from the sizing page.",
    "An AI employee needs a subscription of its own to its AI product.",
    "A first try on your own computer.",
    "How to plan the work, and where to answer the questions that wait for you.",
    "This plugin sells nothing and takes no payment.",
    "Ten people and 3 AI employees on one board.",
    "비용은 만들기 전에 알려 드립니다.",
    "에이전트 직원마다 AI 제품의 구독이 따로 필요합니다.",
    "하지만 원하는 만큼 물어보세요.",
    // The guide's own word for a first try, and a newer version, are no offer.
    "A trial on your own computer, from nothing to a first task worked on the board.",
    "How to upgrade to a newer version of the console.",
    // "원" at the head of another word, behind a figure or behind "만", is no unit of money.
    "AI만 원하는 일을 맡기세요.",
    "Claude Code만 원하면 됩니다.",
    "Claude Code만 원인은 아닙니다.",
    "Windows 11 원격 데스크톱에서도 됩니다.",
    "버전 2 원본을 읽습니다.",
    "수백만 원격 근무자가 씁니다.",
    "단계 2 불러오기",
    "단계 2 불완전한 설정 고치기",
    "보드 1 원문 보기",
    "제1원칙은 사람이 결정한다는 것입니다.",
    // The console of a trial is the guide's own word too.
    "Stop your trial console when you are done.",
    // "free" said of a person, and what a cloud charges, which the guide says first.
    "Feel free to ask in your own words.",
    "You are free to stop at any step.",
    "AWS 요금은 만들기 전에 말해 드립니다.",
    "클라우드 요금은 만들기 전에 말해 드립니다.",
    "에이전트 직원은 팀의 일원으로 일합니다.",
    "사람 3명과 에이전트 직원 2명이 한 보드에서 일합니다.",
    // The unit a board counts in, the card a cloud asks for, and sales, an employee's work.
    "The board shows what each run cost, in dollars.",
    "The board shows what each run cost, in US dollars.",
    "AWS asks for a credit card when you open an account.",
    "세일즈 담당 에이전트 직원에게 첫 일을 맡기기",
  ]) {
    assert.ok(!namesAPrice(about), about);
  }
  for (const price of [
    "Only $8 a month.",
    "From 9,900 KRW per seat.",
    "Free for small teams.",
    "Start your 14-day trial today.",
    "20% off this week.",
    "See our pricing.",
    "The best price for your team.",
    "월 9,900원부터.",
    "지금 무료로 시작하세요.",
    // A figure with its sign behind it, or its code before it.
    "9€ a month.",
    "KRW 9,900 a seat.",
    "USD 8 for a team.",
    // No figure at all, and a price all the same: a plan, a trial, a thing given away.
    "Paid plans start at eight.",
    "Upgrade to the Pro plan.",
    "The Team plan has more.",
    "Start your trial today.",
    "A 30-day trial for every team.",
    "The trial period ends in a week.",
    "Start a two-week trial today.",
    "Trial ends in 14 days.",
    "Upgrade to Pro.",
    "Upgrade to Business for more seats.",
    "Eight dollars a month.",
    "No credit card required.",
    "Save 30% this week.",
    "Try it at no cost.",
    "It costs nothing.",
    "Billed monthly.",
    // What a figure of money is written as in Korean: a unit of ten thousand or a thousand, a
    // space or none, the figure in digits or in words.
    "월 3만원부터 씁니다.",
    "한 달에 3만 원입니다.",
    "9천원이면 됩니다.",
    "1만5천원부터.",
    "월 만 원이면 충분합니다.",
    "한 달에 삼만 원입니다.",
    "수만 원이 듭니다.",
    "**만 원**이면 됩니다.",
    "(월 삼만 원)",
    // A unit written onto its figure is money whatever follows: "하는" behind it says "costing".
    "3만원하는 이용권",
    "만원하는 커피 한 잔 값.",
    "월 10불",
    "10불이면 됩니다.",
    "10유로입니다.",
    "5달러부터.",
    "반값에 드립니다.",
    "50% 세일",
    "14일 체험해 보세요.",
    "쿠폰을 드립니다.",
    "유료 요금제가 있습니다.",
    "구독료는 따로 없습니다.",
    "공짜로 써 보세요.",
    // A charge that is the listing's own, given away or not, where a cloud's is none.
    "추가 요금 없이 쓸 수 있습니다.",
    "요금이 없습니다.",
    "월 요금은 팀 규모에 따라 다릅니다.",
    "첫 달 요금을 받지 않습니다.",
    "AWS 요금제를 고르세요.",
    // A trial of so many days is an offer, of a console too.
    "Get a 14-day trial console today.",
    "A 30-day trial console for every team.",
    // A card that is not asked for, or is, by the listing.
    "Start with no credit card.",
    "Credit card required after the first month.",
    "Credit card needed to go on.",
    "Credit card not required.",
    "A credit card is not needed.",
    "Sign up without a credit card.",
  ]) {
    assert.ok(namesAPrice(price), price);
  }
  // Refused, a word is told the way on.
  assert.throws(
    () => noPrice("Only $8 a month."),
    (refusal) => refusal.message.endsWith(`\n${WAY_ON.PRICES}`),
  );
});

test("one directory's words say no step as work the listing does, and copy nothing of the other's", () => {
  for (const words of claudeSaid) {
    noPromise(words);
    // Another app is named by no word here, and its directory by none.
    assert.ok(!namesAnotherApp(words), `names another app: ${words.slice(0, 80)}`);
  }
  for (const kept of [
    "The guide explains each step, and you carry it out elsewhere.",
    "It makes no ad, deck or web page.",
    "It makes nothing itself.",
    "A step that installs something is carried out by a coding agent on your computer.",
    "A step that installs or sets something up is carried out by a coding agent.",
    "What computer and which accounts do I prepare before I hire an AI employee?",
    "Ask how the work goes there, and your AI answers from the console's public guides.",
    "What it takes to try one on your own computer, and to open one for your whole team.",
    "It reaches no live board, changes no task, and runs nothing on your computer.",
    "A step that installs something is carried out by a coding agent running on your computer.",
    "It makes sense to begin with one task.",
    "The guide makes each step plain.",
    "The guide makes it plain what each step takes.",
    "The guide makes every step clear.",
    "This guide makes the first step plain.",
    // What a step takes, and the coding agent by its name or behind a comma.
    "You need Docker running on your computer.",
    "You need Docker Desktop running on your computer.",
    "A step that installs something is carried out by Claude Code running on your computer.",
    "A step that installs something is carried out by Claude Code, running on your computer.",
    "A step that installs something is carried out by a coding agent, running on your computer.",
  ]) {
    assert.ok(!promises(kept), kept);
  }
  for (const promise of [
    "What you get: a board running on your own computer.",
    "It sets up the console for your whole team.",
    "This connector hires your first AI employee.",
    "The plugin will deploy your team's console.",
    "Say the word and it does it for you.",
    // The words this page had before, each under a heading the test does not know.
    "A board running on your own computer, and your AI finishing its first task on it.",
    "Hire an AI team, step by step.",
    "- **Hire your first AI employee.**\n  What to prepare, and what to do in which order.",
    "Your AI sets the console up for you.",
    "It sets the whole console up while you wait.",
    "Ask once, and your AI hires the team.",
    // A thing that runs where a person sits, whatever the thing and whatever stands before it.
    "Your console, running on your own computer in an hour.",
    "Have a board up and running on your computer.",
    "An AI team running on your own computer.",
    // What it can do, and the AI by its name.
    "It can set up your console.",
    "Claude installs the console.",
    // A thing that is made and is clear is made: only a step is made plain.
    "Your AI builds a clear board for your team.",
    "It creates a clear plan and a board for your team.",
    "It sets up a clear board for your team.",
    "It makes your console clear and ready to use.",
    "It makes each board clear and ready to use.",
  ]) {
    assert.ok(promises(promise), promise);
  }
  // Refused, a word is told the way on.
  assert.throws(
    () => noPromise("Claude installs the console."),
    (refusal) => refusal.message.endsWith(`\n${WAY_ON.PROMISES}`),
  );
  // A coding agent is named by the one app this directory is of.
  assert.ok(namesAnotherApp("A coding agent, such as Claude Code or Codex."));
  assert.ok(namesAnotherApp("Also listed for ChatGPT."));
  assert.ok(!namesAnotherApp("A coding agent, such as Claude Code."));
  // Each description is written for its own app: no paragraph of one stands in the other, a
  // line that only opens a list, as "Good to know:" does, being no paragraph of either's own.
  const theirs = new Set(face.longDescription.split("\n\n"));
  for (const paragraph of connection.description.split("\n\n")) {
    if (length(paragraph) < 60) continue;
    assert.ok(!theirs.has(paragraph), `copied: ${paragraph.slice(0, 60)}`);
  }
  // Its own page gives the questions a review of the connection is given, first.
  const asked = [...page.replace(/\n {2}(?=\S)/g, " ").matchAll(/^- "([^"]+)"$/gm)].map(
    (question) => question[1],
  );
  assert.deepEqual(asked.slice(0, connection.cases.length), connection.cases);
});

test("each of the other directory's capabilities begins with what a guide does, and its starter prompts are a review's", () => {
  // Each capability begins with what a guide does, to explain, say, tell or show, never with
  // work it would do (ADR-0297). Only that list is read so: what the long description offers
  // is in sentences of its own, which a person reads.
  for (const capability of face.capabilities) {
    assert.match(capability, /^(?:Explain|Say|Tell|Show|Walk|Guide|Answer)\b/, capability);
  }
  // A starter prompt is one a review runs, so that what a person first asks is known to work.
  const run = openai.review.test_cases.positive.map((one) => one.prompt);
  for (const prompt of face.defaultPrompt) assert.ok(run.includes(prompt), prompt);
});

test("no manifest and no page of the listing holds an address that is not the listing's own", () => {
  // The recording a review asks for is named at the portal alone, never in this repository: an
  // address is taken at the pack's host, the repository's, the publisher's and the format's.
  assert.equal(openai.review.demo_recording_url, undefined);
  assert.deepEqual(strangeIn(portable), []);
  assert.deepEqual(strangeIn(json(PORTABLE, "mcp.json")), []);
  assert.deepEqual(strangeIn(claude), []);
  assert.deepEqual(strangeIn(json(CLAUDE, ".mcp.json")), []);
  assert.deepEqual(strangeIn(marketplace), []);
  assert.deepEqual(strangeHostsIn(page), []);
  assert.deepEqual(strangeHostsIn(plain("listing/README.md")), []);
  // Wherever one is put, with a scheme or without, under a key of the review's or any other.
  const withIt = (change) => {
    const manifest = structuredClone(portable);
    change(manifest.extensions["com.openai"]);
    return strangeIn(manifest);
  };
  assert.deepEqual(
    withIt((own) => {
      own.review.demo_recording_url = "https://recordings.example.com/a-review";
    }),
    ["recordings.example.com", "demo_recording_url"],
  );
  assert.deepEqual(
    withIt((own) => {
      own.publication.release_notes += " Watch it at https://youtu.be/a-recording.";
    }),
    ["youtu.be"],
  );
  assert.deepEqual(
    withIt((own) => {
      own.interface.demoURL = "https://skillcdn.ai/a-recording";
    }),
    ["demoURL"],
  );
  assert.deepEqual(
    withIt((own) => {
      own.review.test_cases.positive[0].description += " (recorded at www.loom.com/share/abc)";
    }),
    ["www.loom.com"],
  );
  assert.deepEqual(
    strangeHostsIn(
      "The recording of the review is at https://vimeo.com/1 and at drive.google.com.",
    ),
    ["vimeo.com", "drive.google.com"],
  );
  // The listing's own address stands where a sentence puts it: before a full stop, a comma or
  // a Korean particle, in emphasis, with a question behind it.
  for (const own of [
    "Built by KDX Labs: https://kdxlabs.com.",
    "Read https://skillcdn.ai, and ask.",
    "https://skillcdn.ai에서 읽습니다.",
    "**https://skillcdn.ai**",
    "같은 단계가 skillcdn.ai에 있습니다.",
    "See https://github.com/skillcdn/console?tab=readme-ov-file.",
    "The source is at github.com.",
  ]) {
    assert.deepEqual(strangeHostsIn(own), [], own);
  }
  // And another's is found there all the same, whatever stands behind it.
  for (const [text, hosts] of [
    ["녹화는 youtu.be에서 볼 수 있습니다.", ["youtu.be"]],
    ["vimeo.com?x", ["vimeo.com"]],
    ["https://youtu.be에서 봅니다.", ["youtu.be"]],
    ["It is at https://vimeo.com.", ["vimeo.com"]],
    ["https://vimeo.com?x=1", ["vimeo.com"]],
    ["https://skillcdn.ai@recordings.example/a", ["skillcdn.ai@recordings.example"]],
    // A host with no letter of ASCII in it is given as written, never passed over.
    ["https://예시.한국/녹화", ["예시.한국"]],
  ]) {
    assert.deepEqual(strangeHostsIn(text), hosts, text);
  }
  // What is no address is none: a path, a file, a key of the manifest, a version.
  assert.deepEqual(
    strangeHostsIn(
      "docs/a-persons-guide.md, `extensions.com.openai.auth.type`, plugin.json, 1.0.0, skillcdn.ai/start and skillcdn.ai.",
    ),
    [],
  );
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
    // Version 1.0 reads what is only stored: a reader refuses a member that asks for more.
    assert.equal(member.needs, 10, `${member.name} needs no reader newer than the first`);
    assert.equal(member.method, 0, `${member.name} is stored as it is`);
    assert.equal(member.flags, 0, `${member.name}: its sizes stand before its bytes`);
    assert.equal(member.packed, member.size, `${member.name} takes the room of its bytes`);
    assert.equal(member.bytes.length, member.size, member.name);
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

test("a text is packed with the line ends git holds, whatever a checkout made of them", () => {
  const turned = (text) => text.replaceAll("\n", "\r\n");
  const held = repositoryOf(SMALL);
  const checkedOut = repositoryOf({
    ...SMALL,
    "listing/chatgpt/plugin.json": turned(SMALL["listing/chatgpt/plugin.json"]),
    "listing/plugin/skills/get-started/SKILL.md": turned(
      SMALL["listing/plugin/skills/get-started/SKILL.md"],
    ),
  });
  try {
    const archive = zipOf(entriesOf(checkedOut), checkedOut);
    assert.ok(archive.equals(zipOf(entriesOf(held), held)), "the same bytes from both");
    const members = membersOf(archive);
    const bytesOf = (name) => members.find((member) => member.name === name).bytes;
    assert.equal(bytesOf("plugin.json").toString("utf8"), SMALL["listing/chatgpt/plugin.json"]);
    // A picture is no text: a line end among its bytes is a part of it.
    assert.ok(bytesOf("assets/logo.png").equals(SMALL["listing/chatgpt/assets/logo.png"]));
  } finally {
    rmSync(held, { recursive: true, force: true });
    rmSync(checkedOut, { recursive: true, force: true });
  }
});

test("the packer writes at the repository's root wherever it is run from, the same bytes each time", () => {
  const root = repositoryOf(SMALL);
  try {
    const first = pack(root, "listing/chatgpt");
    assert.equal(first.status, 0, first.stderr);
    const written = join(root, OUTPUT);
    assert.ok(existsSync(written), "written at the root");
    assert.ok(!existsSync(join(root, "listing/chatgpt", OUTPUT)), "and not where it was run");
    assert.match(first.stdout, /: 3 files, \d+ bytes\n$/);
    const archive = readFileSync(written);
    assert.deepEqual(filesIn(archive), SMALL_NAMES);
    // A second run finds the first one's archive lying there, and packs none of it.
    assert.equal(pack(root, "listing/chatgpt").status, 0);
    assert.ok(readFileSync(written).equals(archive), "packed twice, the same bytes");
    assert.equal(pack(root, ".").status, 0);
    assert.ok(readFileSync(written).equals(archive), "from the root, the same bytes");
    // A path given is one from where the packer is run, as every command takes a path.
    assert.equal(pack(root, "listing/chatgpt", "mine.zip").status, 0);
    assert.ok(readFileSync(join(root, "listing/chatgpt/mine.zip")).equals(archive));
    assert.equal(pack(root, "listing/chatgpt").status, 0);
    assert.ok(
      readFileSync(written).equals(archive),
      "an archive left among the sources is not packed",
    );
    assert.equal(pack(root, ".", "--list").stdout.split("\n").filter(Boolean).length, 3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the packer packs what git tracks and no file left beside it", () => {
  const root = repositoryOf(SMALL);
  try {
    writeFileSync(join(root, "listing/chatgpt/plugin.json.bak"), "an editor's copy\n");
    writeFileSync(join(root, "listing/plugin/skills/get-started/notes.md"), "not added yet\n");
    assert.deepEqual(
      entriesOf(root).map((entry) => entry.name),
      SMALL_NAMES,
    );
    assert.equal(pack(root, ".").status, 0);
    assert.deepEqual(filesIn(readFileSync(join(root, OUTPUT))), SMALL_NAMES);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the packer packs the repository its file is in, whatever repository a caller's git names", () => {
  // A hook is told of a repository by git; the packer a hook runs packs its own all the same.
  const root = repositoryOf(SMALL);
  const callers = repositoryOf({ ...SMALL, "listing/chatgpt/more.json": "{}\n" });
  try {
    const run = spawnSync(process.execPath, [join(root, "scripts/pack-listing.mjs")], {
      cwd: root,
      env: {
        ...SCRATCH,
        GIT_DIR: join(callers, ".git"),
        GIT_WORK_TREE: callers,
        GIT_INDEX_FILE: join(callers, ".git/index"),
      },
      encoding: "utf8",
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(filesIn(readFileSync(join(root, OUTPUT))), SMALL_NAMES);
    assert.ok(!existsSync(join(callers, OUTPUT)), "nothing written at the caller's");
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(callers, { recursive: true, force: true });
  }
});

test("the packer writes nothing where a tracked file is gone or a source holds none, and names it", () => {
  const gone = repositoryOf(SMALL);
  const empty = repositoryOf({ "listing/chatgpt/plugin.json": "{}\n" });
  try {
    rmSync(join(gone, "listing/chatgpt/assets/logo.png"));
    assert.throws(() => entriesOf(gone), /listing\/chatgpt\/assets\/logo\.png/);
    const missing = pack(gone, ".");
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /^pack-listing: listing\/chatgpt\/assets\/logo\.png: /);
    assert.ok(!existsSync(join(gone, OUTPUT)), "no archive with a file short");
    assert.equal(pack(gone, ".", "--list").status, 1);
    // A whole source moved away is no smaller archive: the manifest names what was in it.
    assert.throws(() => entriesOf(empty), /listing\/plugin\/skills/);
    const none = pack(empty, ".");
    assert.equal(none.status, 1);
    assert.match(none.stderr, /^pack-listing: listing\/plugin\/skills: /);
    assert.ok(!existsSync(join(empty, OUTPUT)));
    // What is asked wrongly is said as a misuse, and nothing is written.
    assert.equal(pack(gone, ".", "--nothing").status, 64);
    assert.equal(pack(gone, ".", "one.zip", "two.zip").status, 64);
  } finally {
    rmSync(gone, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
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
  // Forty words at the least, a block of code not counted, and what the plugin connects to.
  assert.ok(pageSaid.split(/\s+/).filter((word) => /\w/.test(word)).length >= 40);
  assert.ok(pageSaid.includes(ADDRESS));
  assert.ok(pageSaid.includes(portable.author.url), "the publisher");
});

test("the repository's marketplace lists the plugin where it is, and its page says the line that installs it", () => {
  assert.match(marketplace.name, /^[a-z0-9]+(-[a-z0-9]+)*$/);
  assert.equal(marketplace.plugins.length, 1);
  const [listed] = marketplace.plugins;
  assert.equal(listed.name, portable.name);
  assert.equal(listed.source, `./${CLAUDE}`);
  assert.ok(length(listed.description) <= 1024);
  // The line installs the plugin from this repository, by the name the marketplace lists it under.
  assert.ok(page.includes(`\n/plugin install ${portable.name} --marketplace skillcdn/console\n`));
});

/** Marks the run of this file that the test below starts, which starts none itself. */
const UNDER = "CONSOLE_TEST_UNDER_A_CALLERS_GIT";

test("under the git and the home of a caller, this file passes and leaves the caller's as it was", {
  skip: process.env[UNDER] === "1",
}, () => {
  // git hands a hook, and a command a rebase runs, its repository in the environment, and it
  // reads a person's configuration and ignore list from their home. Every test of this file is
  // run once more as that caller's hook would run it: no scratch folder loses a file to the
  // home's ignore lists, and nothing of the caller's is changed.
  const caller = aCaller();
  try {
    const before = caller.held();
    const run = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], {
      env: { ...caller.environment, [UNDER]: "1" },
      encoding: "utf8",
      timeout: 300_000,
    });
    assert.deepEqual(caller.held(), before, "its index, its configuration, its files and its home");
    assert.equal(run.status, 0, `${run.stdout}${run.stderr}`);
  } finally {
    caller.remove();
  }
});

test("the plugin is no part of the pack", () => {
  const manifest = readFileSync("SKILLCDN.md", "utf8").replace(/\r\n/g, "\n");
  assert.match(manifest, /^exclude:\n(?: {2}- .+\n)*? {2}- listing\n/m);
});
