import { describe, expect, it } from "vitest";
import { WORKSPACE_BOUNDS } from "../api.js";
import {
  INVITATION_STANDINGS,
  MAKING_STEPS,
  WORKSPACE_SERVED,
  WORKSPACE_TROUBLES,
} from "../front-door.js";
import { frontEn } from "./front-en.js";
import { frontKo } from "./front-ko.js";
import { ko } from "./ko.js";

// The front door's own words (ADR-0367) are looked up by names the server sends, which no type
// holds: each has its words in both languages, and the packs say the same things.

/** Every word of a pack by the path to it, a function's as the text it writes. */
function pathsOf(words: object, at = ""): string[] {
  return Object.entries(words).flatMap(([name, value]) =>
    typeof value === "object" && value !== null
      ? pathsOf(value, `${at}${name}.`)
      : [`${at}${name}`],
  );
}

/** Every text of a pack, a function's as it writes it of a login. */
function textsOf(words: object): string[] {
  return Object.values(words).flatMap((value) =>
    typeof value === "object" && value !== null
      ? textsOf(value)
      : [typeof value === "function" ? String(value("alice", "alice")) : String(value)],
  );
}

describe("the front door's words", () => {
  it("are the same words in both languages", () => {
    expect(pathsOf(frontKo).sort()).toEqual(pathsOf(frontEn).sort());
  });

  it("hold every step of a making, every bound, every kind of trouble, every state of serving and every standing of an invitation", () => {
    for (const pack of [frontEn, frontKo]) {
      expect(Object.keys(pack.one.making.steps)).toEqual([...MAKING_STEPS]);
      expect(Object.keys(pack.invited.steps)).toEqual([...MAKING_STEPS]);
      expect(Object.keys(pack.one.limits.bounds)).toEqual([...WORKSPACE_BOUNDS]);
      expect(Object.keys(pack.one.troubles.kinds)).toEqual([...WORKSPACE_TROUBLES]);
      expect(Object.keys(pack.one.served)).toEqual([...WORKSPACE_SERVED]);
      expect(Object.keys(pack.invite.standing)).toEqual([...INVITATION_STANDINGS]);
    }
  });

  it("tell whoever makes a workspace nothing of the server it is made at", () => {
    for (const pack of [frontEn, frontKo]) {
      const atServer = Object.values(pack.one.making.steps);
      expect(Object.values(pack.invited.steps).filter((step) => atServer.includes(step))).toEqual(
        [],
      );
    }
  });

  it("call one thing by one word in Korean, as the refusals these pages say do", () => {
    const refusals = Object.entries(ko.errors)
      .filter(([code]) => /^(workspace|invitation|visitor|operator|sign_in)\./.test(code))
      .map(([, text]) => text);
    // Suspended is 정지, deleted is 삭제, a login is 로그인 아이디, and what one is at is 이 콘솔.
    const another =
      /중지|지우기|지우는|지우려|이 배포|배포 설정|배포의|호스트의 로그인(?! 아이디)|사람 페이지/;
    const said = [...textsOf(frontKo), ...refusals];
    expect(said.length).toBeGreaterThan(200);
    expect(said.filter((text) => another.test(text))).toEqual([]);
  });

  it("are those of a workspace's own pages where these too ask for a login, or say one", () => {
    const { members } = ko.projects;
    const { form } = ko.agents.accounts;
    const ofALogin = [
      ko.errors["listing.exists"],
      ko.errors["listing.not_found"],
      members.addByLoginAria,
      members.login,
      members.addByLogin,
      form.login,
      // A login by itself, and none of the words for signing in beside it.
      form.member.warning("미라", "mira"),
      ko.people.eraseAsk("미라", 7).replace(/로그인 세션[\s\S]*/, ""),
    ];
    expect(
      ofALogin.filter((text) => !/로그인 아이디/.test(text) || /로그인(?! 아이디)/.test(text)),
    ).toEqual([]);
  });

  it("have no act of the record in one language alone", () => {
    expect(Object.keys(frontKo.record.acts)).toEqual(Object.keys(frontEn.record.acts));
    expect(Object.keys(frontKo.record.details)).toEqual(Object.keys(frontEn.record.details));
  });
});
