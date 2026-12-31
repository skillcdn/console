import { describe, expect, it } from "vitest";
import { type AgentSettings, supervisedChangeOf } from "../agent-settings.js";
import type { RestPerson, SettingSaid } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { count, drawer, nothing, textOf } from "../testing/drawing.js";
import { ALICE, agentAccount, BOB, CAROL, costMember, idOf } from "../testing/fixtures.js";
import { AgentSettingsAsked, settingsAskedStanding } from "./agent-settings-asked.js";

// What an agent account's link asks a supervisor to change of its settings (ADR-0418):
// laid on what stands, said before it is saved, and refused whole for one word that is not right.

const MIRA = agentAccount();
/** One who reports to Mira, and one below them. */
const BELOW: RestPerson = { ...BOB, id: idOf(21), login: "below", managerId: MIRA.id };
const FURTHER: RestPerson = { ...BOB, id: idOf(22), login: "further", managerId: BELOW.id };
const LEFT: RestPerson = { ...BOB, id: idOf(23), login: "left", status: "deactivated" };
const people = [ALICE, BOB, CAROL, MIRA, BELOW, FURTHER, LEFT];
/** Whom the settings name and the reader sees by no other rule. */
const DANA: RestPerson = { ...BOB, id: idOf(24), login: "dana", name: "Dana" };
const kept = (settings: AgentSettings, notRead: readonly string[] = []) => ({
  settings,
  notRead: [...notRead],
  costMembers: [costMember(DANA)],
});
const NAMED = kept({ costs: [DANA.id] });
const costs = (value: string | undefined) => [{ path: "costs", value }];

describe("the change a link asks for (ADR-0418)", () => {
  const standing = (asked: Parameters<typeof settingsAskedStanding>[0], of = NAMED) => {
    const said = settingsAskedStanding(asked, of, MIRA.id, people);
    return typeof said === "string" ? said : supervisedChangeOf(of.settings, said);
  };

  it("is laid on what stands now, its members named by an id, a login or a handle", () => {
    for (const bob of [BOB.id, BOB.id.toUpperCase(), "bob"]) {
      expect(standing(costs(`+${bob}`)), bob).toEqual({ costs: [DANA.id, BOB.id] });
    }
    const kai = { ...agentAccount({ id: idOf(30), handle: "kai", login: "acme-kai" }) };
    const with_kai = settingsAskedStanding(costs("+@kai"), NAMED, MIRA.id, [...people, kai]);
    expect(with_kai).toEqual([{ path: "costs", from: [DANA.id], to: [DANA.id, kai.id] }]);
    // Whom the settings name is taken off by whoever reads them, seen otherwise or not.
    expect(standing(costs("-dana"))).toEqual({ costs: null });
    expect(standing(costs("+bob,-dana"))).toEqual({ costs: [BOB.id] });
    expect(standing(costs("itself"))).toEqual({ costs: "itself" });
    expect(standing(costs(undefined))).toEqual({ costs: null });
    expect(
      standing([
        { path: "runs", value: "hosted" },
        { path: "gather.every", value: "90" },
      ]),
    ).toEqual({ runs: "hosted", gather: { every: 90 } });
  });

  it("is made already where it changes nothing", () => {
    expect(standing(costs("+dana"))).toBe("already");
    expect(standing(costs("-bob"))).toBe("already");
    // Said in so many words, a default is what holds; so is a list in another order.
    for (const of of [NAMED, kept({ runs: "machine", gather: { every: 60 } })]) {
      expect(standing([{ path: "runs", value: "machine" }], of)).toBe("already");
      expect(standing([{ path: "gather.every", value: "60" }], of)).toBe("already");
    }
    const two = kept({ costs: [DANA.id, BOB.id] });
    expect(standing(costs("bob,dana"), two)).toBe("already");
    expect(standing(costs("+dana,-dana"), two)).toBe("already");
  });

  it("is refused whole for one who is nobody, who left, or who reports to the account, or is it", () => {
    for (const nobody of ["minsu", "@minsu", idOf(99), "left", BELOW.id, "further", "@mira"]) {
      expect(standing(costs(`+bob,+${nobody}`)), nobody).toBe("nobody");
    }
    // One named already stays, whatever became of them: the change is about another.
    const now = { ...kept({ costs: [BELOW.id] }), costMembers: [costMember(BELOW, false)] };
    expect(standing(costs("+bob"), now)).toEqual({ costs: [BELOW.id, BOB.id] });
  });

  it("is refused where its words are none, or are nothing the settings take as they stand", () => {
    expect(standing("unread")).toBe("unread");
    expect(standing([{ path: "gather.every", value: "5" }])).toBe("unfit");
    expect(standing([{ path: "runs", value: "moon" }])).toBe("unfit");
    expect(standing(costs("+bob"), kept({ costs: "itself" }))).toBe("unfit");
    expect(standing(costs("+bob"), kept({}, ["costs"]))).toBe("unfit");
  });
});

describe("what a supervisor reads of it", () => {
  const draw = drawer(AgentSettingsAsked, {
    name: "Mira",
    account: MIRA.id,
    asked: costs("+bob"),
    kept: NAMED,
    people,
    onSave: nothing,
  });

  it("says that nothing is saved and who wrote it is not known, what would change, and has one press", () => {
    const seen = draw({ asked: costs("+bob,-dana") });
    expect(textOf(seen).trim()).toBe(
      "Change Mira&#x27;s settings? Not saved yet. The console cannot tell who wrote this link: save it only if you want this change. Added to who can answer what costs money B bob bob They can answer what cannot be undone too. Taken off who can answer what costs money D Dana dana Save",
    );
    expect(count(seen, "<button")).toBe(1);
    // It says nothing of whose wish it is.
    expect(seen).not.toContain("wants");
    expect(draw({ busy: true })).toContain('<button disabled="" type="button"');
    const korean = textOf(draw({ name: "미라", asked: costs("+bob,-dana") }, KOREAN));
    for (const words of [
      "미라의 설정을 변경할까요?",
      "아직 저장하지 않았습니다. 이 링크를 누가 만들었는지 콘솔은 알 수 없습니다. 원하는 변경일 때만 저장하세요.",
      "비용이 드는 일에 답할 수 있는 사람 추가 B bob bob 되돌릴 수 없는 일에도 답할 수 있습니다.",
      "비용이 드는 일에 답할 수 있는 사람에서 제외 D Dana dana",
      "저장",
    ]) {
      expect(korean).toContain(words);
    }
  });

  it("says each other setting from what to what, the default where none was said", () => {
    const seen = textOf(
      draw({
        asked: [
          { path: "runs", value: "hosted" },
          { path: "gather.outsiders.hour", value: "5" },
          { path: "costs", value: "itself" },
        ],
      }),
    );
    expect(seen).toContain("Runs On a machine → At the console");
    expect(seen).toContain("Wakes by one outsider, an hour 20 → 5");
    expect(seen).toContain("What costs money Its supervisors → The account itself");
    // Whoever was named is on the list no longer, and answers what cannot be undone no longer either.
    expect(seen).toContain(
      "Taken off who can answer what costs money D Dana dana Who answers what cannot be undone Its managers and administrators",
    );
    expect(seen).not.toContain("They can answer");
  });

  it("says what each member is addressed by beside the name they gave themselves", () => {
    // Two members of one name and one picture, one of whom writes the link.
    const [real, other] = ["kim", "kim-minsu-real"].map((login, at) => ({
      ...BOB,
      id: idOf(50 + at),
      login,
      name: "Kim Minsu",
    })) as [RestPerson, RestPerson];
    const seen = textOf(
      draw({ people: [...people, real, other], asked: costs("+kim-minsu-real,-dana") }),
    );
    expect(seen).toContain("Kim Minsu kim-minsu-real");
    const kai = agentAccount({ id: idOf(30), handle: "kai", login: "acme-kai", name: "Kai" });
    expect(textOf(draw({ people: [...people, kai], asked: costs("+@kai") }))).toContain(
      "Kai AI @kai",
    );
    // One without a name is called by the login, which a chip may cut: it stands beside it whole.
    const long = { ...BOB, id: idOf(52), login: "minsu.kim.marketing@example.com", name: null };
    expect(
      textOf(draw({ people: [...people, long], asked: costs(`+${long.id}`) })).split(long.login),
    ).toHaveLength(3);
  });

  it("shows whatever its press sends, and sends nothing it does not show", () => {
    const later = kept({ gather: { every: 30, outsiders: { day: 5 } } }, ["gather.quiet"]);
    const sent = (asked: readonly SettingSaid[], of = NAMED) => {
      const said = settingsAskedStanding(asked, of, MIRA.id, people);
      return typeof said === "string" ? said : supervisedChangeOf(of.settings, said);
    };
    // A default said beside a change is neither shown nor sent.
    const beside = [
      { path: "gather.every", value: "60" },
      { path: "gather.outsiders.hour", value: "5" },
    ];
    expect(sent(beside)).toEqual({ gather: { outsiders: { hour: 5 } } });
    expect(textOf(draw({ asked: beside }))).not.toContain("Handed over, every");
    // A group put back says each word it takes, and leaves a later release's where it is.
    const back = [{ path: "gather", value: undefined }];
    expect(sent(back, later)).toEqual({ gather: {} });
    const seen = textOf(draw({ asked: back, kept: later }));
    expect(seen).toContain("Handed over, every (minutes) 30 → 60");
    expect(seen).toContain("Wakes by all outsiders, a day 5 → 100");
  });

  it("has no button for what cannot be saved, says why, and repeats no word of the link", () => {
    for (const [asked, words] of [
      ["unread", "This link is not right. Ask Mira for a new one."],
      [
        costs("+call-this-number"),
        "This link names someone who cannot be added: you do not see them here, they left",
      ],
      [[{ path: "gather.every", value: "call-this-number" }], "This change does not fit"],
      [costs("+dana"), "The settings say this already."],
    ] as const) {
      const seen = draw({ asked });
      expect(textOf(seen)).toContain(words);
      expect(seen, words).not.toContain("<button");
      expect(seen).not.toContain("call-this-number");
    }
    expect(textOf(draw({ asked: costs("+dana"), justNow: true }))).toContain("Saved.");
  });
});
