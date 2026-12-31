import { describe, expect, it } from "vitest";
import { HOSTED_DRIVERS } from "../agent-hosting.js";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { LINK_PROBLEMS, type RestProductSignInLinking } from "../product-sign-in.js";
import { drawer, nothing, textOf } from "../testing/drawing.js";
import { ALICE, HEARD } from "../testing/fixtures.js";
import { ProductSignInPanel } from "./product-sign-in.js";

// The sign-in of its product, on an agent account's page (ADR-0387): what is said of one, and
// what a person does to link one, step after step.

const words = ENGLISH.messages.agents.page.settings.signIn;
const taken = () => Promise.resolve(true);
const drawPanel = drawer(ProductSignInPanel, {
  signIns: { changes: true, items: [], linking: null },
  driver: "codex-cloud",
  handle: "mira",
  links: true,
  unlinks: true,
  onBegin: nothing,
  onCode: taken,
  onStop: nothing,
  onFile: taken,
  onUnlink: nothing,
});
/** What a person reads of a drawing, an apostrophe as they see one. */
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");

const LINKED = {
  driver: "codex-cloud",
  form: "page",
  standing: "good",
  linkedBy: ALICE,
  linkedAt: HEARD,
  endsAt: null,
};
const LINKING: RestProductSignInLinking = {
  driver: "codex-cloud",
  state: "shown",
  startedBy: ALICE,
  yours: true,
  endsAt: HEARD,
  link: "https://auth.openai.com/codex/device",
  code: "THE-CODE",
  takesCode: false,
  problem: null,
};
const under = (over: Partial<RestProductSignInLinking>, items: (typeof LINKED)[] = []) =>
  drawPanel({ signIns: { changes: true, items, linking: { ...LINKING, ...over } } });

describe("the sign-in of an account's product", () => {
  it("is offered where none is linked, by the product's page or as a file, and said where one is", () => {
    const none = readOf(drawPanel({}));
    for (const said of [words.none, words.begin, words.file, words.alone, words.kept]) {
      expect(none).toContain(said);
    }
    const linked = drawPanel({ signIns: { changes: true, items: [LINKED], linking: null } });
    expect(readOf(linked)).toContain(words.linked("Alice"));
    expect(readOf(linked)).toContain(words.unlink);
    expect(readOf(linked)).toContain(words.again);
    expect(readOf(linked)).not.toContain(words.none);
    expect(readOf(linked)).not.toContain(words.until);
    const ends = drawPanel({
      signIns: { changes: true, items: [{ ...LINKED, endsAt: HEARD } as never], linking: null },
    });
    expect(readOf(ends)).toContain(words.until);
  });

  it("gives the line that makes a file's sign-in apart from the one a person works with, and where it is", () => {
    for (const [driver, line, file] of [
      ["codex-cloud", "CODEX_HOME=~/codex-mira codex login", "~/codex-mira/auth.json"],
      [
        "claude-cloud",
        "CLAUDE_CONFIG_DIR=~/claude-mira claude auth login",
        "~/claude-mira/.credentials.json",
      ],
    ] as const) {
      const said = readOf(drawPanel({ driver }));
      expect(said).toContain(line);
      // Windows has no such shell of its own: its line sets the same variable to the same folder.
      const [variable, rest] = line.split("=") as [string, string];
      const [folder, ...command] = rest.split(" ");
      expect(said).toContain(words.windows);
      expect(said).toContain(
        `$env:${variable} = (mkdir -Force ${folder}).FullName; ${command.join(" ")}; $env:${variable} = $null`,
      );
      expect(said).toContain(`${words.fileAt} ${file}`);
      expect(said).toContain(`${words.anew[driver]} mkdir`);
      // A Mac keeps the one of Claude Code where there is no file to bring.
      expect(said.includes(words.keychain)).toBe(driver === "claude-cloud");
    }
  });

  it("says that one is out or not used any more, and offers another", () => {
    for (const standing of ["out", "left"] as const) {
      const said = drawPanel({
        signIns: { changes: true, items: [{ ...LINKED, standing }], linking: null },
      });
      expect(readOf(said)).toContain(words[standing]);
      expect(said).toContain("sc-button-primary");
    }
    expect(drawPanel({ signIns: { changes: true, items: [LINKED], linking: null } })).not.toContain(
      "sc-button-primary",
    );
  });

  it("shows whoever began one its link and its code, with the product's own warning, and others neither", () => {
    const shown = under({});
    expect(shown).toContain('href="https://auth.openai.com/codex/device"');
    // Whose page it is, before it is opened.
    expect(readOf(shown)).toContain(`${words.open} auth.openai.com ${words.openPage}`);
    expect(shown).toContain('rel="noopener noreferrer"');
    expect(readOf(shown)).toContain("THE-CODE");
    expect(readOf(shown)).toContain(words.yoursAlone);
    // What keeps somebody from ending what another began stands out from what is only told.
    expect(shown).toContain(`<strong>${words.begunByYou}</strong>`);
    // One at a time: nothing else is begun beside it.
    expect(readOf(shown)).not.toContain(words.begin);
    expect(readOf(under({ state: "asked", link: null, code: null }))).toContain(words.asked);
    const others = readOf(under({ yours: false, link: null, code: null }));
    expect(others).toContain(words.another("Alice Example"));
    expect(others).toContain(words.stop);
  });

  it("takes the code a page gives, says of one that was none, and then waits", () => {
    const takes = { code: null, takesCode: true } as const;
    expect(under(takes)).toContain("<input");
    expect(readOf(under(takes))).not.toContain(words.problems.code);
    expect(readOf(under({ ...takes, problem: "code" }))).toContain(words.problems.code);
    const sent = under({ ...takes, state: "sent" });
    expect(readOf(sent)).toContain(words.sent);
    expect(sent).not.toContain("<input");
  });

  it("says why one came to nothing, in every language, and begins again", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = pack.messages.agents.page.settings.signIn;
      expect(Object.keys(its.problems).sort()).toEqual([...LINK_PROBLEMS].sort());
      expect(Object.keys(its.anew).sort()).toEqual([...HOSTED_DRIVERS].sort());
    }
    const failed = (problem: string | null) =>
      readOf(under({ state: "failed", link: null, code: null, problem }));
    expect(failed("expired")).toContain(words.problems.expired);
    expect(failed("expired")).toContain(words.begin);
    // One this release has no word for is said as the plainest of them.
    expect(failed("constructor")).toContain(words.problems.refused);
    expect(failed(null)).toContain(words.problems.refused);
  });

  it("sends nobody to a file where a file is no help, nor to the sign-in they work with themselves", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const page = pack.messages.agents.page.settings;
      const machine = pack === ENGLISH ? "machine" : "머신";
      for (const why of ["volume", "platform", "changed"] as const) {
        // The command runs every call of the account: without it no sign-in is of any use.
        expect(page.signIn.problems[why], why).not.toContain(machine);
        expect(page.signIn.problems[why], why).toBe(page.runs.hosting.waits[why]);
      }
      // Nor does the page offer the file beneath it, as it does where the product's page alone failed.
      const beneath = (problem: string) =>
        readOf(
          drawPanel(
            {
              signIns: {
                changes: true,
                items: [],
                linking: { ...LINKING, state: "failed", link: null, code: null, problem },
              },
            },
            pack,
          ),
        );
      for (const why of ["volume", "platform", "changed"]) {
        expect(beneath(why), why).toContain(page.signIn.begin);
        expect(beneath(why), why).not.toContain(page.signIn.file);
      }
      expect(beneath("link")).toContain(page.signIn.file);
      const anew = pack === ENGLISH ? "for this agent" : "이 에이전트가 쓸 로그인";
      for (const said of [
        page.signIn.alone,
        page.signIn.problems.link,
        page.signIn.problems.refused,
        pack.messages.errors["agent.sign_in_unread"],
      ]) {
        expect(said).toContain(anew);
      }
    }
  });

  it("says why one came to nothing of its own product alone, and offers another one whole", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = pack.messages.agents.page.settings.signIn;
      for (const problem of ["volume", "platform", "changed", "expired"] as const) {
        const drawnFor = (driver: string) =>
          readOf(
            drawPanel(
              {
                driver,
                signIns: {
                  changes: true,
                  items: [],
                  linking: { ...LINKING, state: "failed", link: null, code: null, problem },
                },
              },
              pack,
            ),
          );
        expect(drawnFor("codex-cloud"), problem).toContain(its.problems[problem]);
        // The account was set to another product since.
        const other = drawnFor("claude-cloud");
        expect(other, problem).not.toContain(its.problems[problem]);
        for (const said of [its.none, its.begin, its.file]) {
          expect(other, problem).toContain(said);
        }
      }
    }
  });

  it("offers nothing to whoever may not link one, or where the product works on a machine", () => {
    const reads = drawPanel({
      links: false,
      unlinks: false,
      signIns: { changes: true, items: [LINKED], linking: null },
    });
    expect(reads).not.toContain("<button");
    // Nor to stop what another is linking: that it is being linked is all there is to read.
    const under_ = drawPanel({
      links: false,
      unlinks: false,
      signIns: {
        changes: false,
        items: [],
        linking: { ...LINKING, yours: false, link: null, code: null },
      },
    });
    expect(readOf(under_)).toContain(words.another("Alice Example"));
    expect(under_).not.toContain("<button");
    const machine = drawPanel({
      driver: "codex",
      signIns: { changes: true, items: [LINKED], linking: null },
    });
    expect(readOf(machine)).toContain(words.unlink);
    expect(readOf(machine)).not.toContain(words.begin);
    // Where nothing runs accounts now, one that is there is still taken away.
    const down = drawPanel({
      links: false,
      signIns: { changes: true, items: [LINKED], linking: null },
    });
    expect(readOf(down)).toContain(words.unlink);
    expect(down).not.toContain("<textarea");
  });
});
