import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ApiError } from "./api.js";
import { en } from "./i18n/en.js";
import { ko } from "./i18n/ko.js";
import { errorWords, NotSent, ofJobTitle, wordsForFailure } from "./use-action.js";

const SERVER_WORDS = "the manager is not another active person of the workspace";

describe("what a failure says to a person", () => {
  it("is the code read in their language, never the server's English", () => {
    const failure = new ApiError(400, "person.invalid_manager", SERVER_WORDS);
    expect(errorWords(failure, "fallback", ko)).toBe(ko.errors["person.invalid_manager"]);
    expect(errorWords(failure, "fallback", ko)).not.toContain("manager");
    expect(errorWords(failure, "fallback", en)).toBe(en.errors["person.invalid_manager"]);
    expect(errorWords(failure)).toBe(en.errors["person.invalid_manager"]);
  });

  it("names a character that does not show and its place, in their language, with the line past the first", () => {
    const refused = (line: number, at: number) =>
      new ApiError(400, "request.invalid", "body: holds a character that does not show", {
        codePoint: "U+200B",
        line,
        at,
      });
    expect(errorWords(refused(1, 12), "fallback", ko)).toBe(
      "보이지 않는 문자(U+200B)가 12번째 글자에 있습니다. 지우고 다시 시도하세요.",
    );
    expect(errorWords(refused(3, 4), "fallback", ko)).toBe(
      "보이지 않는 문자(U+200B)가 3번째 줄 4번째 글자에 있습니다. 지우고 다시 시도하세요.",
    );
    expect(errorWords(refused(1, 12), "fallback", en)).toBe(
      "There is a character that does not show (U+200B) at character 12. Remove it and try again.",
    );
    expect(errorWords(refused(3, 4), "fallback", en)).toBe(
      "There is a character that does not show (U+200B) at character 4 of line 3. Remove it and try again.",
    );
  });

  it("says why a plugin was ended with the call, and its code alone for a reason it has no words for", () => {
    const refused = (ended: { why: string; memoryMb?: number; seconds?: number }) =>
      new ApiError(503, "plugin.unavailable", SERVER_WORDS, undefined, undefined, ended);
    expect(errorWords(refused({ why: "memory", memoryMb: 512 }))).toBe(
      "The plugin was ended: it held more than the 512 MB of memory it may. If this goes on, tell whoever makes the plugin.",
    );
    expect(errorWords(refused({ why: "time", seconds: 30 }), "fallback", ko)).toBe(
      "플러그인이 종료되었습니다. 실행 제한 시간 30초를 넘겼습니다. 계속되면 플러그인을 만든 쪽에 알려 주세요.",
    );
    expect(errorWords(refused({ why: "stray", seconds: 30 }), "fallback", ko)).toContain(
      "처리할 요청이 없는데도 30초 동안",
    );
    for (const pack of [en, ko]) {
      expect(errorWords(refused({ why: "another" }), "fallback", pack)).toBe(
        pack.errors["plugin.unavailable"],
      );
      for (const why of ["memory", "time", "stray", "itself"]) {
        expect(errorWords(refused({ why }), "fallback", pack)).not.toMatch(/undefined|fallback/);
      }
    }
  });

  it("names who is an administrator and never signed in, where the last one who did would go", () => {
    const refused = (waiting: readonly string[]) =>
      new ApiError(
        409,
        "person.last_admin",
        SERVER_WORDS,
        undefined,
        undefined,
        undefined,
        undefined,
        waiting,
      );
    expect(errorWords(refused(["mira", "jun"]))).toBe(
      "The workspace needs an administrator who has signed in. mira, jun never did.",
    );
    expect(errorWords(refused(["mira"]), "fallback", ko)).toBe(
      "로그인한 적이 있는 관리자가 한 명은 있어야 합니다. mira는 아직 로그인한 적이 없습니다.",
    );
    for (const pack of [en, ko]) {
      expect(errorWords(refused([]), "fallback", pack)).toBe(pack.errors["person.last_admin"]);
    }
  });

  it("names the field such a character is in by the word the pages call it, and never by its path", () => {
    const refused = (field: string | undefined) =>
      new ApiError(400, "request.invalid", `${field}: holds a character that does not show`, {
        codePoint: "U+200D",
        line: 1,
        at: 1,
        field,
      });
    const said = (field: string | undefined, pack = en) =>
      errorWords(refused(field), "fallback", pack);
    expect(said("file.name")).toBe(
      "There is a character that does not show (U+200D) in the name of the file, at character 1. Remove it and try again.",
    );
    expect(said("file.name", ko)).toBe(
      "보이지 않는 문자(U+200D)가 파일 이름의 1번째 글자에 있습니다. 지우고 다시 시도하세요.",
    );
    expect(said("options.1.label")).toContain("in option 2, at");
    expect(said("options.1.label", ko)).toContain("선택지 2의 1번째 글자");
    expect(said("links.0.label")).toContain("in the name of a link, at");
    for (const none of [undefined, "settings.0.value", "option", "constructor", "file", "agent"]) {
      expect(said(none), none).toBe(
        "There is a character that does not show (U+200D) at character 1. Remove it and try again.",
      );
    }
    // A member's title is the one of their job, which Korean calls by another word.
    const titled = refused("title");
    expect(errorWords(titled, "fallback", ko)).toContain("제목의");
    for (const [failure, words] of [
      [titled, "직함의"],
      [refused("name"), "이름의"],
    ] as const) {
      let handed: unknown;
      try {
        ofJobTitle(failure);
      } catch (thrown) {
        handed = thrown;
      }
      expect(errorWords(handed, "fallback", ko)).toContain(words);
    }
    const other = new Error("boom");
    expect(() => ofJobTitle(other)).toThrow(other);
  });

  it("falls back where the pack has no words: a code it does not know, or no answer at all", () => {
    expect(errorWords(new ApiError(400, "plugin.hr.over_limit", "Ten days."), "fallback", ko)).toBe(
      "fallback",
    );
    expect(errorWords(new Error("boom"), "fallback", ko)).toBe("fallback");
    expect(errorWords(undefined, "fallback", ko)).toBe("fallback");
    expect(errorWords(new ApiError(400, "constructor", "no"), "fallback", ko)).toBe("fallback");
  });

  it("is what the page itself held the change back for, in the words it was given", () => {
    expect(errorWords(new NotSent("여기서 하나를 제거하세요."), "fallback", ko)).toBe(
      "여기서 하나를 제거하세요.",
    );
  });

  it("is said in the reader's language on every page: no page leaves the pack out", () => {
    // Without a pack the words are English: a list that could not be read said so in English on
    // a Korean page. The pack is named wherever a page says a failure.
    const source = fileURLToPath(new URL(".", import.meta.url));
    const without: string[] = [];
    for (const name of readdirSync(source, { recursive: true, encoding: "utf8" })) {
      if (!/\.tsx?$/.test(name) || /\.test\.tsx?$|(?:^|[\\/])testing[\\/]/.test(name)) {
        continue;
      }
      const text = readFileSync(`${source}/${name}`, "utf8");
      for (const call of text.matchAll(/(?<!function )\berrorWords\(/g)) {
        // What the call is given, up to the bracket that closes it, counted at its own depth.
        const from = call.index + call[0].length;
        let depth = 1;
        let given = 1;
        let at = from;
        for (; depth > 0 && at < text.length; at += 1) {
          const character = text[at];
          if (character === "(" || character === "[" || character === "{") {
            depth += 1;
          } else if (character === ")" || character === "]" || character === "}") {
            depth -= 1;
          } else if (character === "," && depth === 1) {
            given += 1;
          }
        }
        // A comma before the closing bracket ends the last one given, and gives nothing more.
        if (
          text
            .slice(from, at - 1)
            .trimEnd()
            .endsWith(",")
        ) {
          given -= 1;
        }
        if (given < 3) {
          without.push(`${name}:${text.slice(0, call.index).split("\n").length}`);
        }
      }
    }
    expect(without).toEqual([]);
  });

  it("leaves a plugin's own refusal to the plugin", () => {
    expect(wordsForFailure(new ApiError(400, "plugin.hr.over_limit", "Ten days."), ko)).toBe(
      undefined,
    );
    expect(wordsForFailure(new ApiError(403, "plugin.forbidden", "no"), ko)).toBe(
      ko.errors["plugin.forbidden"],
    );
  });
});
