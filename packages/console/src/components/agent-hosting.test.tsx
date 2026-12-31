import { describe, expect, it } from "vitest";
import { HOSTED_MACHINE, HOSTED_WAITS, type RestAgentHosting } from "../agent-hosting.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawer, drawn, drawnIn, textOf } from "../testing/drawing.js";
import { HEARD, person, aRunner as runner } from "../testing/fixtures.js";
import {
  AgentAway,
  type AgentAwayProps,
  AgentHostingLine,
  HostingSection,
  placeWords,
} from "./agent-hosting.js";

// An agent account that runs at the console (ADR-0380), as its page and the administrator's say it.

/** What a person reads of a drawing, an apostrophe as they see one. */
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");

const HERE: RestAgentHosting = {
  up: true,
  hosted: true,
  waits: null,
  restingAt: null,
  queuedAt: null,
};
const words = ENGLISH.messages.agents.page.settings.runs.hosting;

describe("how an account stands at the console", () => {
  const line = (hosting: Partial<RestAgentHosting>, driver = "codex-cloud") =>
    readOf(drawn(<AgentHostingLine hosting={{ ...HERE, ...hosting }} driver={driver} />));

  it("is one line: that it runs, that it rests, or what it waits for", () => {
    expect(line({})).toBe(words.runs);
    expect(line({ restingAt: HEARD })).toBe(words.rests);
    // Since when it waits for its turn is a moment of the record, and no guess of how long yet.
    expect(line({ queuedAt: HEARD })).toMatch(/^It waits for its turn at the console\. Since: \S/);
    expect(line({ waits: "sign_in" })).toBe(words.waits.sign_in);
    // What stands in its way goes before what it did last, and a role that is gone before both.
    expect(line({ waits: "machine", restingAt: HEARD })).toBe(words.waits.machine);
    expect(line({ up: false, waits: "sign_in" })).toBe(words.down);
    // Chosen on the page and not saved yet, it is said what that would be.
    expect(line({ hosted: false })).toBe(words.chosen);
    // A product that works on a machine is told so whatever stands.
    expect(line({}, "codex")).toBe(words.waits.driver);
    expect(line({ up: false }, "claude")).toBe(words.waits.driver);
  });

  it("has words for every reason in every language, and for one it does not know", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const { waits } = pack.messages.agents.page.settings.runs.hosting;
      expect(Object.keys(waits).sort()).toEqual([...HOSTED_WAITS].sort());
      for (const reason of HOSTED_WAITS) {
        expect(
          drawnIn(
            pack,
            <AgentHostingLine hosting={{ ...HERE, waits: reason }} driver="codex-cloud" />,
          ),
        ).not.toBe("");
      }
    }
    expect(line({ waits: "constructor" })).toBe(words.waits.start);
  });
});

describe("where an account works (ADR-0391)", () => {
  const said = ENGLISH.messages.agents.place;
  const cloud = { works: "cloud", runner: "machine", session: null } as const;

  it("is its machine by name, or its product's cloud and where its runner is", () => {
    const at = (place: Parameters<typeof placeWords>[1]["place"], machine = runner()) =>
      placeWords(said, { place, runner: machine });
    expect(at({ works: "machine", runner: "machine", session: null })).toBe("mac-mini");
    expect(at(cloud)).toBe("In its product's cloud, run from mac-mini");
    expect(at({ ...cloud, runner: "console" })).toBe("In its product's cloud, run by this console");
    // The console's own runner is on no machine to name, whoever ran the account last.
    expect(at(cloud, runner({ machine: { ...HOSTED_MACHINE } }))).toBe("In its product's cloud");
    // Nobody knows yet, or the reader does not read it: nothing is made up.
    expect(at(undefined)).toBeUndefined();
    expect(
      placeWords(said, {
        place: { works: "machine", runner: "machine", session: null },
        runner: null,
      }),
    ).toBeUndefined();
  });

  const signIn = {
    driver: "claude-cloud",
    form: "page",
    standing: "good",
    linkedBy: person({ login: "jane", name: "Jane" }),
    linkedAt: HEARD,
    endsAt: null,
  } satisfies NonNullable<AgentAwayProps["signIn"]>;
  const away = drawer(AgentAway, {
    place: { works: "cloud", runner: "console", session: null },
    runner: runner({ machine: { ...HOSTED_MACHINE } }),
    driver: "claude-cloud",
    hosting: HERE,
    signIn,
    settingsHref: "/agents/mira/settings",
  });

  it("says how it stands there: its runner, its sign-in, what waits, and the way to its conversation", () => {
    const page = readOf(away({}));
    expect(page).toContain(words.runs);
    expect(page).toContain("Linked by Jane · its end is not known");
    expect(page).toContain("2 wait to be handed over");
    // No link to its conversation is known: said, and not left out.
    expect(page).toContain("Conversation there Not known");
    const linked = away({
      place: { works: "cloud", runner: "console", session: "https://claude.ai/code/session_1" },
    });
    expect(linked).toContain('href="https://claude.ai/code/session_1"');
    expect(linked).toContain('rel="noopener noreferrer"');
    expect(readOf(linked)).not.toContain("Not known");
  });

  it("leads to the settings where no sign-in is linked, or the one that was has ended", () => {
    for (const [given, words] of [
      [null, said.noSignIn],
      [{ ...signIn, standing: "out" }, said.signInOut],
      [{ ...signIn, standing: "left" }, said.signInOut],
    ] as const) {
      const page = away({ signIn: given });
      expect(page).toContain('href="/agents/mira/settings"');
      expect(readOf(page)).toContain(words);
    }
    // Not read yet is neither.
    expect(away({ signIn: undefined })).not.toContain("href=");
  });

  it("of a runner on a machine says that machine, and the sign-in's end as that runner knows it", () => {
    const place = { works: "cloud", runner: "machine", session: null } as const;
    const page = readOf(away({ place, runner: runner({ delivered: 10 }), signIn: null }));
    expect(page).toContain("Run by mac-mini");
    expect(page).toContain("Product sign-in Not known");
    expect(page).toContain("None waits");
    const korean = textOf(
      drawnIn(
        KOREAN,
        <AgentAway
          place={place}
          runner={runner({ signIn: { endsAt: HEARD, by: "product" } })}
          driver="codex-cloud"
          hosting={undefined}
          signIn={null}
          settingsHref="/agents/mira/settings"
        />,
      ),
    );
    expect(korean).toContain("2개가 전달을 기다리는 중");
    expect(korean).toContain("제품에서의 대화 알 수 없음");
  });
});

describe("the accounts at the console, for an administrator", () => {
  const section = drawer(HostingSection, {
    hosting: { up: true, since: HEARD, heardAt: HEARD, version: "0.9.0", accounts: 3, waiting: 0 },
  });
  const said = ENGLISH.messages.agents.accounts.hosting;

  it("are counted, with how many wait, and nothing is said where the console runs none", () => {
    expect(readOf(section({}))).toMatch(
      new RegExp(`^${said.title} 3 ${said.up} ${said.since} \\S.*$`),
    );
    const waiting = section({
      hosting: { up: true, heardAt: HEARD, version: "0.9.0", accounts: 3, waiting: 1 },
    });
    expect(readOf(waiting)).toContain(said.waiting(1));
    // A console of before said nothing of since when: not known, and no moment made up.
    expect(readOf(waiting)).toContain(said.sinceNotKnown);
    expect(waiting).not.toContain("<time");
    expect(waiting).not.toContain("sc-callout");
    expect(
      section({ hosting: { up: false, heardAt: null, version: null, accounts: 0, waiting: 0 } }),
    ).toBe("");
  });

  it("are said to stand still where the role is gone, and since when", () => {
    const down = section({
      hosting: { up: false, heardAt: HEARD, version: "0.9.0", accounts: 1, waiting: 0 },
    });
    expect(down).toContain("sc-callout");
    expect(readOf(down)).toContain(said.down);
    expect(down).toMatch(/<time[^>]*dateTime="/);
    const never = section({
      hosting: { up: false, heardAt: null, version: null, accounts: 1, waiting: 0 },
    });
    expect(readOf(never)).not.toContain(said.lastHeard);
    // It was there once and is gone, and no account is to run there: said, and nothing stands still.
    const idle = section({
      hosting: { up: false, heardAt: HEARD, version: "0.9.0", accounts: 0, waiting: 0 },
    });
    expect(readOf(idle)).toContain(said.downWithNone);
    expect(readOf(idle)).not.toContain(said.down);
  });
});
