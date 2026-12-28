import { describe, expect, it } from "vitest";
import { HOSTED_WAITS, type RestAgentHosting } from "../agent-hosting.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { drawer, drawn, drawnIn, textOf } from "../testing/drawing.js";
import { HEARD } from "../testing/fixtures.js";
import { AgentHostingLine, HostingSection } from "./agent-hosting.js";

// An agent account that runs at the console (ADR-0380), as its page and the administrator's say it.

/** What a person reads of a drawing, an apostrophe as they see one. */
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");

const HERE: RestAgentHosting = { up: true, hosted: true, waits: null, restingAt: null };
const words = ENGLISH.messages.agents.page.settings.runs.hosting;

describe("how an account stands at the console", () => {
  const line = (hosting: Partial<RestAgentHosting>, driver = "codex-cloud") =>
    readOf(drawn(<AgentHostingLine hosting={{ ...HERE, ...hosting }} driver={driver} />));

  it("is one line: that it runs, that it rests, or what it waits for", () => {
    expect(line({})).toBe(words.runs);
    expect(line({ restingAt: HEARD })).toBe(words.rests);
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

describe("the accounts at the console, for an administrator", () => {
  const section = drawer(HostingSection, {
    hosting: { up: true, heardAt: HEARD, version: "0.9.0", accounts: 3, waiting: 0 },
  });
  const said = ENGLISH.messages.agents.accounts.hosting;

  it("are counted, with how many wait, and nothing is said where the console runs none", () => {
    expect(readOf(section({}))).toBe(`${said.title} 3 ${said.up}`);
    const waiting = section({
      hosting: { up: true, heardAt: HEARD, version: "0.9.0", accounts: 3, waiting: 1 },
    });
    expect(readOf(waiting)).toContain(said.waiting(1));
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
  });
});
