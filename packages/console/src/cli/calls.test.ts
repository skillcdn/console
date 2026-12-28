import { describe, expect, it } from "vitest";
import { MAX_COMMENT_MENTIONS } from "../limits.js";
import { mentionsKept, type NameableMember } from "../mentions.js";
import { allKept, callsCameTo, type WrittenCalls } from "./calls.js";

const member = (id: string, name: string | null = null, handle: string | null = null) => ({
  id,
  login: `${id}-git`,
  name,
  handle,
});
const ALICE = member("alice", "Alice Moon");
const BOB = member("bob", "Bob Reed");
const MIRA = member("mira", "Mira Fern", "mira");
const TWIN = member("twin", "Mira Fern");
const JANE = member("jane", "Jane Doe");
const NOVA = member("nova", "Nova", "nova");
const JIN = member("jin", "진");
const MINA = member("mina", "이민아");

/** A comment as the console keeps it: `there` is who may work in the project, whom it reads the calls among. */
const written = (
  body: string,
  there: readonly NameableMember[],
  author: NameableMember = ALICE,
): WrittenCalls => ({
  body,
  author,
  mentions: mentionsKept(
    body,
    there.filter(({ id }) => id !== author.id),
  ),
});
/** What the writer sees where who may work in the project cannot be read. */
const UNLISTED = { within: undefined, outside: [], alike: true };
/** Each call that tells nobody and why, where the writer sees `within` and `outside`. */
const uncalled = (
  body: string,
  within: readonly NameableMember[],
  outside: readonly NameableMember[] = [],
  there = within,
): string[] =>
  callsCameTo(written(body, there), { within, outside, alike: true }).uncalled.map(
    ({ word, why }) => `${word}: ${why.join(" or ")}`,
  );

describe("the calls of a comment that tell nobody (ADR-0338)", () => {
  it("are none where the console kept a member for each, which is told by where they stand", () => {
    const team = [ALICE, BOB, MIRA, TWIN];
    expect(allKept(written("@mira/@Bob Reed: see `@types` and @types/node", team))).toBe(true);
    expect(allKept(written("@mira and @oi", team))).toBe(false);
    // The beginning of the first is a name that was kept, and the first is not.
    expect(allKept(written("@Mira Fern and @mira", team))).toBe(false);
    expect(allKept(written("é @이민아 @mira".normalize("NFD"), [...team, MINA]))).toBe(true);
  });

  it("are said with each reason there may be, and the writer's own left out, where who may work there is not known", () => {
    const { uncalled: words, past } = callsCameTo(
      written("@mira, @oi, @Oi and @Alice Moon", [ALICE, MIRA]),
      UNLISTED,
    );
    expect(words).toEqual([{ word: "oi", why: ["nobody", "several"] }]);
    expect(past).toEqual([]);
    // Nor is one who is told by another call said to be told nothing.
    expect(
      callsCameTo(written("@Alice Moon/@mira, and @mira", [ALICE, MIRA]), UNLISTED).uncalled,
    ).toEqual([]);
  });

  it("are said for what is known of them where who may work there is not", () => {
    const said = (body: string, there: readonly NameableMember[]) =>
      callsCameTo(written(body, there), UNLISTED).uncalled;
    // The console reads no call right after a name it does not know, and the writer's own is one.
    expect(said("@Alice Moon/@Bob Reed and @oi", [ALICE, BOB])).toEqual([
      { word: "Bob", why: ["unread"] },
      { word: "oi", why: ["nobody", "several"] },
    ]);
    // A name that was kept stands there, and was not kept there: a longer one does, of several.
    expect(said("@Mira Fern and @mira", [ALICE, MIRA, TWIN])).toEqual([
      { word: "Mira …", why: ["several"] },
    ]);
  });

  it("may be past as many as a comment keeps too, where who may work there is not known", () => {
    const many = Array.from({ length: MAX_COMMENT_MENTIONS - 1 }, (_, at) => member(`m${at}`));
    const fern = member("fern", "Mira Fern");
    const nova = member("nova", "Nova", "mira");
    const body = `${many.map(({ login }) => `@${login}`).join(" ")} @mira @Mira Fern @oi`;
    const there = [...many, nova, fern];
    expect(callsCameTo(written(body, there), UNLISTED)).toEqual({
      past: [],
      uncalled: [
        { word: "Mira …", why: ["several", "past"] },
        { word: "oi", why: ["nobody", "several", "past"] },
      ],
    });
  });

  it("are looked for among all the writer sees where one begins with a figure", () => {
    const kim = member("kim", "3D Kim");
    const team = [ALICE, BOB];
    expect(allKept(written("@3D Kim, @3pm", team))).toBe(false);
    expect(uncalled("@3D Kim/@Bob Reed, @3pm", team, [kim])).toEqual([
      "3D Kim: elsewhere",
      "Bob Reed: unread",
    ]);
    expect(uncalled("@1팀/@Bob Reed", team)).toEqual([]);
    expect(callsCameTo(written("@3D Kim", team), UNLISTED).uncalled).toEqual([]);
  });

  it("are not said to be several's of a console of another version, which may read no call there", () => {
    const older = (body: string, mentions: WrittenCalls["mentions"] = []): WrittenCalls => ({
      body,
      author: ALICE,
      mentions,
    });
    const seen = { within: [ALICE, BOB], outside: [], alike: false };
    const unlisted = { ...UNLISTED, alike: false };
    expect(callsCameTo(older("@oi/@Bob Reed"), seen).uncalled).toEqual([
      { word: "oi", why: ["nobody"] },
      { word: "Bob Reed", why: ["several", "otherwise"] },
    ]);
    expect(callsCameTo(older("⚠\ufe0f@bob"), unlisted).uncalled).toEqual([
      { word: "bob", why: ["nobody", "several", "otherwise"] },
    ]);
    // Nor, where the comment names as many as it keeps, to be past them, which is not known either.
    const many = Array.from({ length: MAX_COMMENT_MENTIONS }, (_, at) => member(`m${at}`));
    const rest = written(many.map(({ login }) => `@${login}`).join(" "), many);
    const from = "_ask @bob-git._ ".length;
    const full = older(
      `_ask @bob-git._ ${rest.body}`,
      rest.mentions.map((one) => ({ ...one, at: one.at.map((at) => at + from) })),
    );
    expect(callsCameTo(full, { ...seen, within: [ALICE, BOB, ...many] })).toEqual({
      past: [],
      uncalled: [{ word: "bob-git", why: ["several", "past", "otherwise"] }],
    });
    // Whoever it named by another call is told, and nothing is said of the one it passed over.
    const twice = "@oi/@bob-git: ask @bob-git";
    const told = older(twice, [{ id: "bob", as: "bob-git", at: [twice.lastIndexOf("@")] }]);
    expect(callsCameTo(told, seen).uncalled).toEqual([{ word: "oi", why: ["nobody"] }]);
    expect(callsCameTo(told, unlisted).uncalled).toEqual([
      { word: "oi", why: ["nobody", "several", "otherwise"] },
    ]);
  });

  it("are none of the writer's own name, but where it begins the name of another", () => {
    const jane = { ...ALICE, name: "Jane" };
    const said = (body: string, within: readonly NameableMember[]) =>
      callsCameTo(written(body, within, jane), { within, outside: [JANE], alike: true }).uncalled;
    expect(said("@Jane, @alice-git and @Jane Smith", [jane, BOB])).toEqual([]);
    expect(said("@Jane Doe", [jane, BOB])).toEqual([{ word: "Jane Doe", why: ["elsewhere"] }]);
    const two = [member("doe-1", "Jane Doe"), member("doe-2", "Jane Doe")];
    expect(said("@Jane Doe", [jane, ...two])).toEqual([{ word: "Jane Doe", why: ["several"] }]);
  });

  it("are seen right after another call, whether that names one of the project, the writer or nobody", () => {
    const team = [ALICE, MIRA, BOB];
    for (const [body, said] of [
      ["@mira/@mirra", ["mirra: nobody"]],
      ["@Mira Fern/@mirra", ["mirra: nobody"]],
      ["@alice-git/@mirra", ["mirra: nobody"]],
      ["@oi/@mira/@mirra", ["oi: nobody", "mirra: nobody"]],
      ["@Mira Fern님/@mirra", ["mirra: nobody"]],
      ["@Bob Reed/@nova", ["nova: elsewhere"]],
    ] as const) {
      expect(allKept(written(body, team)), body).toBe(false);
      expect(uncalled(body, team, [JANE, NOVA]), body).toEqual(said);
    }
    expect(uncalled("@mira/@Mira Fern", [...team, TWIN])).toEqual(["Mira Fern: several"]);
    // The console reads one word of a name that is nobody's in the project, or the writer's own,
    // and so no call after the last of them.
    expect(uncalled("@Jane Doe/@Bob Reed/@mira", team, [JANE])).toEqual([
      "Jane Doe: elsewhere",
      "Bob Reed: unread",
      "mira: unread",
    ]);
    expect(uncalled("@Alice Moon/@Bob Reed, @mira", team)).toEqual(["Bob Reed: unread"]);
    // What a space before the `@` would not mend is said as it is.
    expect(uncalled("@Jane Doe/@nova/@mirra", team, [JANE, NOVA])).toEqual([
      "Jane Doe: elsewhere",
      "nova: elsewhere",
      "mirra: nobody",
    ]);
    // The writer, and whoever is told by another call, need none there.
    expect(uncalled("@Alice Moon/@alice-git", team)).toEqual([]);
    expect(uncalled("@Jane Doe/@alice-git/@Alice Moon", team, [JANE])).toEqual([
      "Jane Doe: elsewhere",
    ]);
    expect(uncalled("@Jane Doe/@Bob Reed: @bob-git", team, [JANE])).toEqual([
      "Jane Doe: elsewhere",
    ]);
    expect(callsCameTo(written("@mira/@mirra", team), UNLISTED).uncalled).toEqual([
      { word: "mirra", why: ["nobody", "several"] },
    ]);
  });

  it("are none of one the console kept whom the writer does not see", () => {
    expect(uncalled("@Bob Reed and @oi", [ALICE], [], [ALICE, BOB])).toEqual(["oi: nobody"]);
    expect(uncalled("@Bob Reed/@oi", [ALICE], [], [ALICE, BOB])).toEqual(["oi: nobody"]);
  });

  it("say that nobody is called so, of the word alone and once", () => {
    expect(uncalled("@oi there, @mira and @Oi", [ALICE, MIRA])).toEqual(["oi: nobody"]);
    expect(uncalled("@oi에게, @mira and @Oi님", [ALICE, MIRA])).toEqual(["oi: nobody"]);
  });

  it("say that several are, whole, where two in the project have the name", () => {
    expect(uncalled("@Mira  Fern and @mira", [ALICE, MIRA, TWIN])).toEqual(["Mira Fern: several"]);
  });

  it("say so too where the other is one the writer does not see", () => {
    // The console reads the calls among an administrator whom no listing answered.
    expect(uncalled("@Mira Fern", [ALICE, MIRA], [], [ALICE, MIRA, TWIN])).toEqual([
      "Mira Fern: several",
    ]);
  });

  it("say of a member who may not work in the project that they may not, by their whole name", () => {
    expect(
      uncalled("@Jane Doe, @nova, @jane-git and @진에게", [ALICE, MIRA], [JANE, NOVA, JIN]),
    ).toEqual(["Jane Doe: elsewhere", "nova: elsewhere", "jane-git: elsewhere", "진: elsewhere"]);
    // Two of them with one name may not either, whichever was meant.
    expect(uncalled("@Mira Fern", [ALICE, BOB], [MIRA, TWIN])).toEqual(["Mira Fern: elsewhere"]);
    // The name of one in the project goes first, though another's begins with it.
    expect(uncalled("@mira Moss", [ALICE, MIRA], [member("moss", "Mira Moss")])).toEqual([]);
  });

  it("tell two apart whose first word is the same", () => {
    expect(uncalled("@Jane Doe and @Jane Smith", [ALICE, BOB], [JANE])).toEqual([
      "Jane Doe: elsewhere",
      "Jane: nobody",
    ]);
    const jane = callsCameTo(written("@Jane Doe and @Jane Smith", [JANE, BOB], JANE), {
      within: [JANE, BOB],
      outside: [],
      alike: true,
    });
    expect(jane.uncalled).toEqual([{ word: "Jane", why: ["nobody"] }]);
  });

  it("are read in the text as it is composed", () => {
    expect(uncalled("é @진 and @oi".normalize("NFD"), [ALICE], [JIN])).toEqual([
      "진: elsewhere",
      "oi: nobody",
    ]);
  });
});

describe("the members a comment names past as many as it keeps", () => {
  it("are those left out, each once, and nothing is said of their names", () => {
    const many = Array.from({ length: MAX_COMMENT_MENTIONS + 2 }, (_, at) => member(`m${at}`));
    const body = [...many, ...many].map(({ login }) => `@${login}`).join(" ");
    const { past, uncalled: words } = callsCameTo(written(`${body} @oi`, many), {
      within: many,
      outside: [],
      alike: true,
    });
    expect(past.map(({ id }) => id)).toEqual([
      `m${MAX_COMMENT_MENTIONS}`,
      `m${MAX_COMMENT_MENTIONS + 1}`,
    ]);
    expect(words).toEqual([{ word: "oi", why: ["nobody"] }]);
  });
});
