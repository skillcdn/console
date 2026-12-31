import { describe, expect, it } from "vitest";
import { MOVE_NEEDS, type RestAgentMove } from "../agent-move.js";
import { ENGLISH, KOREAN, type LanguagePack } from "../i18n/index.js";
import { drawer, nothing, textOf } from "../testing/drawing.js";
import { ALICE, HEARD } from "../testing/fixtures.js";
import { AgentMove, AgentMoveSaid } from "./agent-move.js";

// The move of an agent account as whoever supervises it has it done (ADR-0392): one press, how
// it stands with it from then on, and what is asked of a person.

const MOVE: RestAgentMove = {
  to: "cloud",
  driver: "claude-cloud",
  askedBy: ALICE,
  askedAt: HEARD,
  stands: "preparing",
  saidAt: null,
  brought: [],
  stays: [],
  needs: [],
  waits: ["sign_in", "place"],
  movedAt: null,
};
const draw = drawer(AgentMove, {
  to: "cloud",
  move: null,
  idle: undefined,
  environments: false,
  onAsk: nothing,
  onNow: nothing,
  onCallOff: nothing,
});
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");
const wordsOf = (pack: LanguagePack) => pack.messages.agents.page.move;
const words = wordsOf(ENGLISH);
/** Whether a press can be made, by its words; nothing where there is none. */
const pressable = (html: string, says: string): boolean | undefined => {
  const button = html.match(/<button[^>]*>.*?<\/button>/gs)?.find((one) => one.includes(says));
  return button === undefined ? undefined : !button.includes("disabled");
};

describe("the move of an account", () => {
  it("is one press where none is asked for, whatever was before", () => {
    for (const move of [
      null,
      { ...MOVE, stands: "moved" },
      { ...MOVE, to: "machine" as const, stands: "help", needs: ["Give me a login"] },
    ]) {
      const page = draw({ move });
      expect(pressable(page, words.ask.cloud ?? "")).toBe(true);
      expect(page).not.toContain(words.now);
      expect(page).not.toContain("Give me a login");
    }
    expect(pressable(draw({ to: "machine" }), words.ask.machine ?? "")).toBe(true);
    expect(draw({ held: <p>Not now</p> })).not.toContain("<button");
    expect(draw({ held: <p>Not now</p> })).toContain("Not now");
  });

  it.each(["unheard", "stopped"] as const)(
    "says plainly that one that is %s gets nothing ready",
    (idle) => {
      for (const pack of [ENGLISH, KOREAN]) {
        const its = wordsOf(pack);
        for (const to of ["cloud", "machine"] as const) {
          const says = its[idle][to] ?? "";
          const move = { ...MOVE, to };
          expect(says).not.toBe("");
          expect(readOf(draw({ to }, pack))).not.toContain(says);
          expect(readOf(draw({ to, idle }, pack))).toContain(says);
          expect(readOf(draw({ to, idle, move }, pack))).toContain(says);
          expect(
            readOf(draw({ to, idle, move: { ...move, stands: "ready" } }, pack)),
          ).not.toContain(says);
        }
      }
    },
  );

  it("says how the account stands with it, and what is missing there", () => {
    const page = readOf(draw({ move: MOVE }));
    expect(page).toContain(words.stands.preparing);
    expect(page).toContain(words.waits.place);
    expect(page).toContain(words.waits.sign_in);
    const ready = { ...MOVE, stands: "ready", saidAt: HEARD };
    expect(readOf(draw({ move: ready }))).toContain(words.readyBut);
    const soon = readOf(draw({ move: { ...ready, waits: [] } }));
    expect(soon).toContain(words.soon);
    expect(soon).not.toContain(words.lacks);
    // A need of a later release is named by its own word, and none is passed over.
    expect(readOf(draw({ move: { ...ready, waits: ["passport"] } }))).toContain("passport");
  });

  it("says of one that worked on after it was ready that it looks again, and since when nobody did", () => {
    const again = { ...MOVE, saidAt: HEARD, waits: [], brought: ["The notes"] };
    for (const pack of [ENGLISH, KOREAN]) {
      const its = wordsOf(pack);
      const page = draw({ move: again, idle: "unheard" }, pack);
      expect(readOf(page)).toContain(its.stands.preparing);
      expect(readOf(page)).toContain(its.again);
      expect(readOf(page)).not.toContain(its.preparing);
      expect(page).toContain(HEARD);
      // Nothing is heard of its machine: it is moved by whoever presses, and not by itself.
      expect(readOf(page)).toContain(its.unheard.cloud);
      expect(pressable(page, its.now)).toBe(true);
      // That something is left behind then is said once.
      expect(readOf(page)).not.toContain(its.nowMeans);
      expect(readOf(draw({ move: again }, pack))).toContain(its.nowMeans);
    }
    expect(readOf(draw({ move: MOVE }))).not.toContain(words.again);
  });

  it("shows what the account asks a hand for, as it wrote it and as nothing else", () => {
    const needs = ["Open the vault", "<b>Sign me in</b>"];
    const page = draw({ move: { ...MOVE, stands: "help", needs } });
    expect(page).toContain("<li>Open the vault</li>");
    expect(page).toContain("&lt;b&gt;Sign me in&lt;/b&gt;");
    expect(pressable(page, words.helped)).toBe(true);
    expect(pressable(draw({ move: MOVE }), words.helped)).toBeUndefined();
  });

  it("shows of one that moved what it had asked for and nobody saw to, before anything is opened", () => {
    const said = drawer(AgentMoveSaid, { move: MOVE });
    const needs = ["Rights to push work/app"];
    for (const pack of [ENGLISH, KOREAN]) {
      const page = said({ move: { ...MOVE, stands: "moved", needs, stays: ["Old logs"] } }, pack);
      const [open = "", folded = ""] = page.split("<details");
      expect(open).toContain(wordsOf(pack).open);
      expect(open).toContain("<li>Rights to push work/app</li>");
      expect(folded).toContain("Old logs");
      // As what is done, where a language says it otherwise than what is to be.
      const { said: title, stays } = wordsOf(pack);
      expect(folded).toContain(title(true));
      expect(folded).toContain(stays(true));
      expect(page).not.toContain(title(false));
    }
    // While it waits for that hand, they stand where the hand is asked for.
    expect(said({ move: { ...MOVE, stands: "help", needs } })).toBe("");
  });

  it("moves at once only where the account could work, and is called off at any time", () => {
    for (const [waits, may] of [
      [["sign_in", "place"], false],
      [["login"], false],
      [["machine"], true],
      [[], true],
    ] as const) {
      const page = draw({ move: { ...MOVE, waits: [...waits] } });
      expect(pressable(page, words.now), waits.join()).toBe(may);
      expect(pressable(page, words.callOff)).toBe(true);
    }
    expect(pressable(draw({ busy: true, move: { ...MOVE, waits: [] } }), words.now)).toBe(false);
  });

  it("names what goes along and what stays, and has a word for all it may lack, in both languages", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = wordsOf(pack);
      expect(Object.keys(its.waits).sort()).toEqual([...MOVE_NEEDS].sort());
      const move = { ...MOVE, brought: ["The notes"], stays: ["Old logs"], waits: [...MOVE_NEEDS] };
      for (const stands of ["preparing", "help", "ready"]) {
        const page = readOf(draw({ move: { ...move, stands } }, pack));
        expect(page).toContain("The notes");
        expect(page).toContain("Old logs");
        expect(page).toContain(its.brought(false));
        expect(page).not.toMatch(/undefined|\[object/);
      }
    }
  });
});
