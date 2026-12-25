import { describe, expect, it } from "vitest";
import type { RestPerson } from "../api.js";
import { namesOfMembers } from "../mentions.js";
import { ALICE, agentAccount, BOB, idOf, person } from "../testing/fixtures.js";
import { peopleToName } from "./mention-field.js";
import { PICKER_PAGE_LIMIT } from "./picker.js";

// Whom the field words are written in offers as an `@` is typed (ADR-0338). The list itself, its
// keys and what a choice writes are seen in a browser (`apps/console`,
// `comment-mentions.browser.test.ts`).

describe("the members offered for what is typed after an @", () => {
  const mira = agentAccount();
  const people = [ALICE, BOB, mira, person({ id: idOf(5), login: "samira", name: "Samira Holt" })];
  const named = (among: readonly RestPerson[], typed: string) =>
    peopleToName(among, namesOfMembers(among), typed);
  const offered = (typed: string) => named(people, typed).map((one) => one.login);

  it("are everyone before a letter, and those a name, a login or a handle finds after, the ones it begins first", () => {
    expect(offered("")).toEqual(["alice", "bob", "acme-mira", "samira"]);
    expect(offered("mira")).toEqual(["acme-mira", "samira"]);
    expect(offered("SAMIRA H")).toEqual(["samira"]);
    expect(offered("acme")).toEqual(["acme-mira"]);
    expect(offered("nobody")).toEqual([]);
  });

  it("are nobody once a space follows the @, which calls no one", () => {
    expect(offered(" ")).toEqual([]);
    expect(offered(" al")).toEqual([]);
  });

  it("are none whom no words would name, whose place in the list another has", () => {
    // `@bob` is the agent account's whose handle it is, and a member with that login and no
    // name of their own is called by nothing else.
    const bot = agentAccount({ id: idOf(6), login: "acme-bob", handle: "bob", name: "Bob Bot" });
    const nameless = { ...BOB, name: null };
    expect(named([nameless, bot], "bo").map((one) => one.login)).toEqual(["acme-bob"]);
    expect(named([nameless], "bo").map((one) => one.login)).toEqual(["bob"]);
    const many = Array.from({ length: PICKER_PAGE_LIMIT }, (_, at) =>
      person({ id: idOf(100 + at), login: `bo-${at}` }),
    );
    expect(named([nameless, bot, ...many], "bo")).toHaveLength(PICKER_PAGE_LIMIT);
  });

  it("are a page of a picker at most", () => {
    const many = Array.from({ length: PICKER_PAGE_LIMIT + 5 }, (_, at) =>
      person({ id: idOf(100 + at), login: `member-${at}` }),
    );
    expect(named(many, "member")).toHaveLength(PICKER_PAGE_LIMIT);
  });
});
