import { describe, expect, it } from "vitest";
import { MAX_BODY_LENGTH, MAX_COMMENT_MENTIONS } from "./limits.js";
import {
  callBeing,
  callEnd,
  mentionsIn,
  mentionsKept,
  type NameableMember,
  namesOfMembers,
  writtenFor,
} from "./mentions.js";

const member = (id: string, login: string, over: Partial<NameableMember> = {}): NameableMember => ({
  id,
  login,
  name: null,
  handle: null,
  ...over,
});

const IO = member("io", "io-bot@example.com", { handle: "io", name: "Io the Builder" });
const IO_TWO = member("io-two", "io-two@example.com", { handle: "io-two", name: "Io" });
const JANE = member("jane", "jane@example.com", { name: "Jane Kim" });
const MINA = member("mina", "mina-git", { name: "이민아" });
const ALL = [IO, IO_TWO, JANE, MINA];

/** Whom a comment names among everyone here: each call as `id: as written`. */
const named = (text: string, members: readonly NameableMember[] = ALL): string[] =>
  mentionsIn(text, namesOfMembers(members)).named.map(({ as, of }) => `${of.id}: ${as}`);

const unknown = (text: string, members: readonly NameableMember[] = ALL): readonly string[] =>
  mentionsIn(text, namesOfMembers(members)).unknown.map(({ word }) => word);

describe("whom a comment names", () => {
  it("is a member by handle, by login, by the part of an address and by name, whatever the case", () => {
    expect(named("@io please look")).toEqual(["io: io"]);
    expect(named("@IO, and @Jane@Example.com.")).toEqual(["io: IO", "jane: Jane@Example.com"]);
    expect(named("@jane, @mina-git and @jane kim!")).toEqual([
      "jane: jane",
      "mina: mina-git",
      "jane: jane kim",
    ]);
    expect(named("@이민아 확인 부탁해")).toEqual(["mina: 이민아"]);
  });

  it("is the longest name that stands there", () => {
    expect(named("@io-two and @io the builder")).toEqual(["io-two: io-two", "io: io the builder"]);
    expect(named("@io the build")).toEqual(["io: io"]);
  });

  it("takes what goes on right after a name of a script that puts no space there", () => {
    expect(named("@io에게 물어봐, @이민아님도, @jane@example.com으로")).toEqual([
      "io: io",
      "mina: 이민아",
      "jane: jane@example.com",
    ]);
    expect(named("@ioさん @io请看")).toEqual(["io: io", "io: io"]);
  });

  it("is nobody where the name goes on as another word", () => {
    for (const text of [
      "@ion",
      "@io2",
      "@io_x",
      "@io-three",
      "@io/node",
      "@io.dev",
      "@io@elsewhere.example",
      "@ioé",
      "@ioe\u0301",
    ]) {
      expect(named(text), text).toEqual([]);
    }
    const ivan = [member("iv", "iv-git", { name: "Ив" })];
    expect(named("@Иван", ivan)).toEqual([]);
    expect(named("@Ив, смотри", ivan)).toEqual(["iv: Ив"]);
  });

  it("is whoever a shorter name there stands for, where a longer one goes on as another word", () => {
    expect(named("@jane kimberly")).toEqual(["jane: jane"]);
    expect(named("@io the builders")).toEqual(["io: io"]);
  });

  it("finds a name whose words a line end, more spaces or one that breaks no line part, and none over a blank line", () => {
    for (const gap of ["\n", "  ", "\u00a0", " \n   ", "\r\n", "\t"]) {
      expect(named(`@Jane${gap}Kim, and @io`), JSON.stringify(gap)).toEqual([
        "jane: Jane Kim",
        "io: io",
      ]);
    }
    for (const gap of ["\n\n", "\n  \n", "\r\n\r\n"]) {
      expect(named(`@Jane${gap}Kim`), JSON.stringify(gap)).toEqual(["jane: Jane"]);
    }
    // What is no more than a line has its end there: an item, a heading, a row of a table.
    for (const parted of [
      "- @Jane\n- Kim",
      "# Ask @Jane\nKim is here",
      "a | b\n--- | ---\nx | @Jane\nKim | y",
    ]) {
      expect(named(parted), parted).toEqual(["jane: Jane"]);
    }
  });

  it("is found in emphasis, whose `_` is a mark and no letter of the name", () => {
    for (const text of ["_@io_", "__@io__ please", "_ask @io_", "*__@io__*, now", "@io_"]) {
      expect(named(text), text).toEqual(["io: io"]);
      expect(unknown(text), text).toEqual([]);
    }
    expect(named("_ask @Jane Kim_ and __@io-two__")).toEqual(["jane: Jane Kim", "io-two: io-two"]);
    expect(unknown("_ask @ghost_ or __@ghoul__")).toEqual(["ghost", "ghoul"]);
    // One between letters is a letter as they are, before a name and after it.
    for (const text of ["a_@io", "a__@io_", "@io_x", "@io__init__", "가_@io"]) {
      expect(named(text), text).toEqual([]);
    }
    const low = member("low", "io_");
    expect(named("_ask @io_", [low])).toEqual(["low: io_"]);
  });

  it("is found at the end of a sentence in emphasis, whose `_` stands after what ends it", () => {
    for (const text of [
      "_Waiting for @io._",
      "__Ask @io.__",
      "_ping @io-_",
      "_ask @io_.",
      "_@io!_",
    ]) {
      expect(named(text), text).toEqual(["io: io"]);
    }
    expect(named("_Waiting for @Jane Kim._")).toEqual(["jane: Jane Kim"]);
    expect(named("_cc @io/@jane._")).toEqual(["io: io", "jane: jane"]);
    expect(unknown("_Waiting for @ghost._")).toEqual(["ghost"]);
    for (const text of ["@io._x", "@io.__init__", "@io/_docs_", "@io@_x"]) {
      expect(named(text), text).toEqual([]);
    }
  });

  it("ends a name at what ends a sentence, a list of names or a word", () => {
    for (const text of [
      "@io.",
      "@io...",
      "(@io)",
      "**@io**",
      "@io's",
      "@io:",
      "@io-",
      "@io/",
      "@io",
    ]) {
      expect(named(text), text).toEqual(["io: io"]);
    }
    expect(named("@io/@jane/@mina-git")).toEqual(["io: io", "jane: jane", "mina: mina-git"]);
    // One that names nobody is a call as well, and the one after it stands beside it.
    expect(named("@oi/@jane, @민수에게/@io")).toEqual(["jane: jane", "io: io"]);
    // Nor does what goes with a name part it from the next.
    expect(named("@io님/@이민아님/@jane에게")).toEqual(["io: io", "mina: 이민아", "jane: jane"]);
    expect(named("@io님 a/@jane, @io님/a/@jane")).toEqual(["io: io", "io: io"]);
  });

  it("begins right after the `/` after another call that stands in emphasis, or begins with a figure", () => {
    for (const text of [
      "_@io_/_@jane_",
      "_@io_/@jane",
      "@io/_@jane_",
      "@io/__@jane__",
      "**@io**/**@jane**",
      "**@io**/@jane",
      "~~@io~~/@jane",
      "**@io**님/@jane",
      "_@io/@jane_",
    ]) {
      expect(named(text), text).toEqual(["io: io", "jane: jane"]);
    }
    expect(named("_@oi_/@io, @oi/_@jane_")).toEqual(["io: io", "jane: jane"]);
    expect(named("@1팀/@io")).toEqual(["io: io"]);
    expect(named("a/_@io_, **a**/@io, @types/_x/@io")).toEqual([]);
  });

  it("begins at an `@` that begins a word, and at no other", () => {
    for (const text of ["me@io", "x.@io", "a/@io", "a-@io", "a_@io", "@@io", "7@io", "가@io"]) {
      expect(named(text), text).toEqual([]);
    }
    expect(named("line\n@io")).toEqual(["io: io"]);
    expect(named("😀@io")).toEqual(["io: io"]);
  });

  it("is told from a sign beside it, though the sign is made of a letter or a figure", () => {
    for (const sign of ["⚠\ufe0f", "❗\ufe0f", "ℹ\ufe0f", "1\ufe0f\u20e3", "👍🏻", "⚠\ufe0e"]) {
      expect(named(`${sign}@io${sign} look`), sign).toEqual(["io: io"]);
    }
    // A figure in a circle numbers what stands after it, and one after a name is a part of the word.
    for (const text of ["①@io 리뷰", "❶@io", "⑩_@io_"]) {
      expect(named(text), text).toEqual(["io: io"]);
    }
    expect(named("①@io 리뷰, ②@jane 배포")).toEqual(["io: io", "jane: jane"]);
    expect(unknown("①@ghost, @io²")).toEqual(["ghost", "io²"]);
    // One right before the next call numbers that, and is of no name before it.
    for (const text of [
      "①@io②@jane",
      "①@io/②@jane",
      "①@io.②@jane",
      "①_@io_②_@jane_",
      "①@io②**@jane**",
      "1\ufe0f\u20e3@io2\ufe0f\u20e3@jane",
    ]) {
      expect(named(text), text).toEqual(["io: io", "jane: jane"]);
    }
    expect(named("①@Jane Kim②@io")).toEqual(["jane: Jane Kim", "io: io"]);
    // But of the name where a member's own ends in it: the longest is the one meant.
    const bots = [
      member("a", "bot"),
      member("b", "b1", { name: "Bot①" }),
      member("c", "c1", { name: "Bot②" }),
    ];
    expect(named("@Bot①@Bot②", bots)).toEqual(["b: Bot①", "c: Bot②"]);
    expect(named("@Bot①@Bot②", bots.slice(1))).toEqual(["b: Bot①", "c: Bot②"]);
    for (const text of ["①@ghost②@io", "①@ghost.②**@io**", "1\ufe0f\u20e3@ghost2\ufe0f\u20e3@io"]) {
      expect(named(text), text).toEqual(["io: io"]);
      expect(unknown(text), text).toEqual(["ghost"]);
    }
    // A sign over a letter is a part of the letter.
    expect(named("x\u0301@io")).toEqual([]);
  });

  it("is nobody where the name is two members', and either by what is theirs alone", () => {
    const other = member("other", "jkim@example.com", { name: "Jane Kim" });
    const both = [...ALL, other];
    // Not read as the shorter `jane` either, which is the address of one of them.
    expect(named("@Jane Kim", both)).toEqual([]);
    expect(unknown("@Jane Kim", both)).toEqual(["Jane Kim"]);
    expect(named("@jkim and @jane@example.com", both)).toEqual([
      "other: jkim",
      "jane: jane@example.com",
    ]);
    // The part of an address that is another member's name is for neither.
    expect(named("@jane", [JANE, member("b", "b1", { name: "jane" })])).toEqual([]);
  });

  it("gives a handle to its agent account and a login to its member, whoever takes the word for a name", () => {
    const taken = [member("a", "x1", { name: "io" }), member("b", "io"), IO];
    expect(named("@io", taken)).toEqual(["io: io"]);
    expect(named("@mina-git", [member("a", "x1", { name: "mina-git" }), MINA])).toEqual([
      "mina: mina-git",
    ]);
  });

  it("reads no name out of one that is no word", () => {
    const odd = [
      member("a", "x1", { name: "." }),
      member("b", "x2", { name: "  " }),
      member("c", "x3", { name: "Ada \n  Byron" }),
    ];
    expect(named("@. @  @ada byron", odd)).toEqual(["c: ada byron"]);
  });

  it("is nobody in code, in a quoted line, in an address, nor after a backslash", () => {
    for (const text of [
      "`@io`",
      "`` a ` @io ``",
      "```\n@io\n```",
      "```ts\n@io\n```\n",
      "~~~\n@io\n```\n@io\n~~~",
      "- ```\n  @io\n  ```",
      "```\n@io",
      "> @io said so",
      "- > @io said so",
      "> a\n> @io said so",
      "> a\nb\n> @io said so",
      "https://example.com/?q=@io",
      "www.example.com/?q=(@io",
      "[a page](?by=@io)",
      "\\@io",
      "\\\\\\@io",
    ]) {
      expect(named(text), text).toEqual([]);
      expect(unknown(text), text).toEqual([]);
    }
  });

  it("is nobody in code that is set off by its indentation, as Markdown reads it", () => {
    for (const text of [
      "    @io",
      "\t@io",
      "  \t@io",
      "See:\n\n    @io\n    def x(self): pass",
      "See:\n\n    @io\n\n    @io",
      "# See\n    @io",
      "See\n===\n    @io",
      "See\n---\n    @io",
      "***\n    @io",
      "```\nx\n```\n    @io",
      "- a\n\n      @io",
      "1. a\n\n       @io",
      "- a\n  - b\n\n        @io",
      "-     @io",
      "- a\n\nb\n\n    @io",
      // A block that begins under an item's words and not in it ends the list.
      "- a\n# b\n\n    @io",
      "1. a\n2. b\n# c\n\n    @io",
      "- a\n***\n\n    @io",
      "- a\n```\nx\n```\n\n    @io",
      "- a\n> b\n\n    @io",
      // What looks like an item is none under a paragraph, where it is empty or counts from no 1.
      "a\n12) b\n\n    @io",
      "a\n*\n\n    @io",
      "-\n\n    @io",
      "> -\n    @io",
      "> - ~~~\n    @io",
      "a\n-\n\n    @io",
      "- - -\n\n    @io",
      "- a\n* * *\n\n    @io",
      // Only what stands under a head makes a table, under which any item may begin.
      "a\n- |-|\n  3. b\n\n      @io",
      "a\n      |-|\n3. b\n\n    @io",
    ]) {
      // A comment that came with files has the line ends of a form.
      for (const came of [text, text.replaceAll("\n", "\r\n")]) {
        expect(named(came), JSON.stringify(came)).toEqual([]);
        expect(unknown(came), JSON.stringify(came)).toEqual([]);
      }
    }
  });

  it("is read where a line stands in as far and is no code: in a paragraph that goes on, and in an item of a list", () => {
    for (const text of [
      "   @io",
      "See\n    @io",
      "See\n\t@io",
      "- a\n\n  @io",
      "- a\n\n    @io",
      "1. a\n\n    @io",
      "- a\n  - b\n\n    @io",
      "- a\n    - @io",
      "- a\n- b\n\n    @io",
      "-\n    @io",
      "===\n    @io",
      "-   a\n\n       @io",
      "- a\n\n      code\n\n  @io",
      "- a\n  # b\n\n    @io",
      "a\n1. b\n\n    @io",
      "1. a\n2. b\n\n    @io",
      "> a\n2. b\n\n    @io",
      "> a\n    @io",
      "1.\n   a\n\n    @io",
      "a | b\n--- | ---\n3. c\n\n    @io",
    ]) {
      for (const came of [text, text.replaceAll("\n", "\r\n")]) {
        expect(named(came), JSON.stringify(came)).toEqual(["io: io"]);
      }
    }
  });

  it("is read beside code, a quote and an address, and where a backtick begins none", () => {
    expect(named("`x` @io `y`")).toEqual(["io: io"]);
    expect(named("```\ncode\n```\n@io")).toEqual(["io: io"]);
    expect(named("> what they said\n@io")).toEqual(["io: io"]);
    // A fence that nothing closes ends with the item it stands in.
    expect(named("- ~~~\n  @io\n\n@io")).toEqual(["io: io"]);
    expect(named("one ` alone, @io")).toEqual(["io: io"]);
    expect(named("one ` alone\n\n@io and another ` there")).toEqual(["io: io"]);
    expect(named("\\`@io\\`")).toEqual(["io: io"]);
    expect(named("https://example.com @io")).toEqual(["io: io"]);
    expect(named("\\\\@io")).toEqual(["io: io"]);
  });

  it("ends a fence at a line that stands less than a code's indentation further in than the fence's place", () => {
    for (const text of [
      "```md\n1. Run:\n\n    ```sh\n    pnpm check\n    ```\n```\n\n@io look",
      "```\n\t```\n```\n@io",
      "```\nx\n   ```\n@io",
      "- ~~~\n  x\n     ~~~\n  @io",
    ]) {
      expect(named(text), text).toEqual(["io: io"]);
    }
    for (const text of [
      "```\n    ```\n@io\n```",
      "~~~\n\t~~~\n@io\n~~~",
      "- ```\n      ```\n  @io\n  ```",
    ]) {
      expect(named(text), text).toEqual([]);
    }
  });

  it("reads each cell of a table by itself, where an address and a code end", () => {
    const row = (cells: string, over = "a|b\n-|-") => `${over}\n${cells}`;
    expect(named(row("|https://example.com/pr/1|@io|"))).toEqual(["io: io"]);
    expect(named(row("a `b | @io ` c"))).toEqual(["io: io"]);
    expect(named("https://example.com/pr/1|@io\n:-|-")).toEqual(["io: io"]);
    // A bar behind a backslash is a cell's own, and one in no table parts nothing.
    expect(named(row("https://example.com/\\|@io | b"))).toEqual([]);
    for (const over of ["a|b", "a|b\n-|-|-", "a\n---"]) {
      expect(named(row("https://example.com/|@io", over)), over).toEqual([]);
    }
  });

  it("is of no table in a line that stands further out than the table, or as far in as code does", () => {
    const table = "- Owners:\n  a|b\n  -|-\n  x|y";
    expect(named(`${table}\nsee \`foo|@io\``)).toEqual([]);
    expect(named(`${table}\nsee \`foo\n@io\``)).toEqual([]);
    expect(named(`${table}\nask @io`)).toEqual(["io: io"]);
    expect(named(`${table}\n  @io|y`)).toEqual(["io: io"]);
    expect(named("a|b\n-|-\n    @io")).toEqual([]);
    expect(named("a|b\n-|-\n    code\n@io")).toEqual(["io: io"]);
    // Such a line is the head of none either.
    expect(named("Owners:\n    a|b\n-|-\n    @io")).toEqual(["io: io"]);
    expect(named("- a|b\n  -|-\na|b\n-|-\n    @io")).toEqual(["io: io"]);
    // An item under one with a table may begin with a table of its own.
    const item = "- PR|who\n  -|-\n  https://example.com/pr/1|@io";
    expect(named(`${item}\n${item}`)).toEqual(["io: io", "io: io"]);
  });

  it("is read in brackets after others that make no link", () => {
    for (const text of ["see [1](cc @io)", "tasks[0](@io please check)", '[a](b "c" @io)']) {
      expect(named(text), text).toEqual(["io: io"]);
    }
    for (const text of [
      "[a](@io)",
      "[a]( /b?by=@io )",
      "[a](<b c/@io>)",
      '[a](b "by @io")',
      "[a](b 'by @io')",
      "[a](b (by @io))",
      '[a](b "c \\" by @io")',
      "[a](b 'c \\' by @io')",
      "[a](b (c \\) by @io))",
      "[a](/b_(c)/@io)",
    ]) {
      expect(named(text), text).toEqual([]);
    }
  });

  it("reads a quotation's code on into the lines under it that the quotation takes in, and no further", () => {
    for (const text of ["> see `foo\n@io` bar", "> see `foo\n@io\n> bar` there"]) {
      expect(named(text), text).toEqual([]);
    }
    for (const text of [
      "> a `b\n`@io c",
      "> a `b\n\n@io ` c",
      "> a `b\n>\n@io ` c",
      "> # a `b\n@io ` c",
      "> a `b\n- @io ` c",
      "a `b\n> c\n\n@io ` d",
    ]) {
      expect(named(text), text).toEqual(["io: io"]);
    }
  });

  it("says where each name stands, in the text as it is composed", () => {
    const { named: found } = mentionsIn("hi @IO!  \n @Jane\n  Kim @io", namesOfMembers(ALL));
    expect(found.map(({ start, as }) => [start, as])).toEqual([
      [3, "IO"],
      [11, "Jane Kim"],
      [23, "io"],
    ]);
    // A name typed as letters and signs apart is the same name.
    expect(named("@이민아".normalize("NFD"))).toEqual(["mina: 이민아"]);
    expect(named("İİ @io")).toEqual(["io: io"]);
  });
});

describe("a call that names nobody", () => {
  it("is a name two have, whole, and else the word after its `@`, with where each stands", () => {
    const two = [JANE, member("other", "other@example.com", { name: "Jane Kim" })];
    expect(mentionsIn("@jane  KIM, @Jan Kim", namesOfMembers(two)).unknown).toEqual([
      { start: 0, word: "jane KIM", shared: true },
      { start: 12, word: "Jan", shared: false },
    ]);
  });

  it("is the word after an `@`, as it was written", () => {
    expect(unknown("@Oi, @oi and @민수에게. @someone@example.org!")).toEqual([
      "Oi",
      "oi",
      "민수에게",
      "someone@example.org",
    ]);
  });

  it("leaves out a particle that its script tells from the word, and a call after it is read all the same", () => {
    expect(unknown("@everyone은, @ghost-2님 @zoë에게.")).toEqual(["everyone", "ghost-2", "zoë"]);
    // A word that holds letters of such a script before it, or others after it, stays as it was written.
    expect(unknown("@개발1팀, @개발1조, @ghost님2")).toEqual(["개발1팀", "개발1조", "ghost님2"]);
    // A mark between them ends no name, so the word is no name there is, whoever is called io.
    expect(unknown("@io_에게 and @ghost_에게")).toEqual(["io_에게", "ghost_에게"]);
    expect(mentionsIn("@ghost님/@io에게", namesOfMembers(ALL))).toMatchObject({
      named: [{ start: 8, as: "io" }],
      unknown: [{ start: 0, word: "ghost" }],
    });
  });

  it("is no package's scope, no number and no bare `@`", () => {
    expect(unknown("@types/node @ 3pm, @3pm @- @")).toEqual([]);
    expect(unknown(`@${"a".repeat(200)}`)).toEqual([]);
  });

  it("may be one that begins with a figure, as a time does too, and is said to be neither", () => {
    expect(mentionsIn("@3pm, @1팀/@io and @2/3", namesOfMembers(ALL))).toMatchObject({
      named: [{ as: "io" }],
      unknown: [],
      doubtful: [0, 6],
    });
  });
});

describe("what a comment keeps of whom it names", () => {
  it("is each spelling once, in the order they come, with where each call of it begins", () => {
    expect(mentionsKept("@io @IO @jane, @Jane  Kim and @ghost", ALL)).toEqual([
      { id: "io", as: "io", at: [0, 4] },
      { id: "jane", as: "jane", at: [8] },
      { id: "jane", as: "Jane Kim", at: [15] },
    ]);
  });

  it("says where in the text as it came, however its letters are composed", () => {
    const apart = "é `@io` é @이민아 @io".normalize("NFD");
    const [mina, io] = mentionsKept(apart, ALL);
    expect(mina).toEqual({ id: "mina", as: "이민아", at: [apart.indexOf("@", 8)] });
    expect(io).toEqual({ id: "io", as: "io", at: [apart.lastIndexOf("@")] });
  });

  it("is bounded, however many are named", () => {
    const many = Array.from({ length: MAX_COMMENT_MENTIONS * 2 }, (_, at) =>
      member(`m${at}`, `member-${at}`),
    );
    const text = many.map((one) => `@${one.login}`).join(" ");
    expect(mentionsKept(text, many)).toHaveLength(MAX_COMMENT_MENTIONS);
  });
});

describe("a body written to cost", () => {
  // Names of every length that begin alike, which each `@` is looked for among.
  const alike = Array.from({ length: 150 }, (_, at) => member(`a${at}`, "a".repeat(at + 1)));
  const names = namesOfMembers([
    ...alike,
    ...Array.from({ length: 5000 }, (_, at) => member(`p${at}`, `person-${at}`)),
  ]);
  const filled = (piece: string): string =>
    piece.repeat(Math.ceil(MAX_BODY_LENGTH / piece.length)).slice(0, MAX_BODY_LENGTH);

  it.each([
    ["calls alone", "@a "],
    ["calls that go on", "@aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaab "],
    ["an `@` after another", "@"],
    ["backticks of every length", "` `` ``` ```` ````` "],
    ["one run of backticks", "`"],
    ["backslashes", "\\"],
    ["backslashes and backticks", "\\`"],
    ["the marks of lists", "- "],
    ["quotes", "> "],
    ["quoted lines and lines under them", "> a `\nb @a\n"],
    ["quotes in quotes", `${">".repeat(500)} a\nb\n`],
    ["rows", "@a|\n"],
    ["fences that open and never close", "```a`\n"],
    ["the beginning of an address", "a+a.a-"],
    ["the beginning of a link", "]("],
    ["the beginning of a link and white space without end", `](${" ".repeat(9000)}`],
    ["the beginning of a link's title", "](a \"](a '](a ("],
    ["a link in brackets that never close", "](a(b"],
    ["bars", "|"],
    ["cells of a table", "a|`b\n-|-\n|`@a|x://@a|"],
    ["calls after calls", "@é/_@a_/"],
    ["addresses", "x://@a "],
    ["signs over letters", "@a\u0301"],
    ["one word without end", "@é"],
    ["marks of emphasis", "_"],
    ["marks of emphasis around a call", "__@a__"],
    ["a name and marks without end", `@a${"_".repeat(500)}`],
    ["white space", " \t\n"],
    ["a name parted over and over", "@a \n"],
    ["items in items", `${"- ".repeat(500)}\n`],
    ["items a paragraph goes on in", `${"- ".repeat(5000)}a\n${"x\n".repeat(5000)}`],
    ["a line of items that is no rule", `${"- ".repeat(9000)}x\n`],
    ["lines that stand in further and further", `${"\t".repeat(100)}- a\n\n`],
  ])("is read at once: %s", (_, piece) => {
    // Asked until it is quick once, since other tests keep the machine busy: far more than one takes,
    // and far less than work that grows with the square of the text, which is slow each time.
    let quickest = Number.POSITIVE_INFINITY;
    for (let n = 0; n < 20 && quickest >= 500; n += 1) {
      const began = performance.now();
      mentionsIn(filled(piece), names);
      quickest = Math.min(quickest, performance.now() - began);
    }
    expect(quickest).toBeLessThan(500);
  });
});

describe("a call kept, in the words the pages draw", () => {
  it("ends where what was kept of it does, whatever the case and the white space, and is not there where other words stand", () => {
    expect(callEnd("ask @IO!", 4, "io")).toBe(7);
    expect(callEnd("@Jane\nKim, please", 0, "jane kim")).toBe(9);
    expect(callEnd("@JaneKim", 0, "Jane Kim")).toBeUndefined();
    expect(callEnd("@Jane", 0, "Jane Kim")).toBeUndefined();
    expect(callEnd("@Mira", 0, "io")).toBeUndefined();
  });
});

describe("what is written after an `@` to name a member", () => {
  it("is a handle, else a name that is theirs alone, else the login", () => {
    const names = namesOfMembers(ALL);
    expect(ALL.map((one) => writtenFor(one, names))).toEqual([
      "io",
      "io-two",
      "Jane Kim",
      "이민아",
    ]);
    const two = [JANE, member("other", "jkim@example.com", { name: "Jane Kim" })];
    expect(two.map((one) => writtenFor(one, namesOfMembers(two)))).toEqual([
      "jane@example.com",
      "jkim@example.com",
    ]);
    // A handle is its account's, whoever's login it is too: the member is written by their name,
    // and by nothing where they have none that is theirs alone.
    const bot = member("bot", "bot-git", { handle: "bob" });
    const bob = (name: string | null) => [bot, member("bob", "bob", { name })];
    const said = (all: readonly NameableMember[]) =>
      all.map((one) => writtenFor(one, namesOfMembers(all)));
    expect(named("@bob", bob("Bob Reed"))).toEqual(["bot: bob"]);
    expect(said(bob("Bob Reed"))).toEqual(["bob", "Bob Reed"]);
    expect(said(bob("Bob"))).toEqual(["bob", undefined]);
    expect(said(bob(null))).toEqual(["bob", undefined]);
    const nameless = [member("n", "n-git"), member("o", "o-git", { name: "`odd`" })];
    expect(nameless.map((one) => writtenFor(one, namesOfMembers(nameless)))).toEqual([
      "n-git",
      "o-git",
    ]);
  });
});

describe("the call being typed", () => {
  it("is what stands after the last `@` that begins a word on the caret's line", () => {
    expect(callBeing("hi @ja", 6)).toEqual({ start: 3, typed: "ja" });
    expect(callBeing("hi @jane kim", 12)).toEqual({ start: 3, typed: "jane kim" });
    expect(callBeing("hi @ja", 5)).toEqual({ start: 3, typed: "j" });
    expect(callBeing("@", 1)).toEqual({ start: 0, typed: "" });
    expect(callBeing("@jane@exa", 9)).toEqual({ start: 0, typed: "jane@exa" });
  });

  it("is nothing before the `@`, on another line, in an address or far behind", () => {
    expect(callBeing("@ja", 0)).toBeUndefined();
    expect(callBeing("hi @ja\nand", 10)).toBeUndefined();
    expect(callBeing("jane@exa", 8)).toBeUndefined();
    expect(callBeing("\\@ja", 4)).toBeUndefined();
    expect(callBeing(`@${"a".repeat(200)}`, 201)).toBeUndefined();
    expect(callBeing("", 0)).toBeUndefined();
  });
});
