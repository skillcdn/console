import { describe, expect, it } from "vitest";
import { HOSTED_DRIVERS, type RestAgentHosting } from "../agent-hosting.js";
import { LEFT_BEHIND } from "../agent-move.js";
import type { AgentSettings } from "../agent-settings.js";
import { ENGLISH, KOREAN, type LanguagePack } from "../i18n/index.js";
import type { RestProductSignIn, RestProductSignIns } from "../product-sign-in.js";
import { noLoginOf } from "../schemas.js";
import { CLOUD_SETUP } from "../setup-guide.js";
import { count, drawer, textOf } from "../testing/drawing.js";
import { ALICE, HEARD } from "../testing/fixtures.js";
import { AgentCloud, CLOUD_STEPS, cloudSetupOf } from "./agent-cloud.js";

// An agent account set up in its product's cloud, on one page (ADR-0393): how far it is, read of
// what the console holds, and what each step says and asks for.

const taken = () => Promise.resolve(true);
const NONE: RestProductSignIns = { changes: true, items: [], linking: null };
const signIn = (driver: string, standing: RestProductSignIn["standing"] = "good") => ({
  driver,
  form: "page" as const,
  standing,
  linkedBy: ALICE,
  linkedAt: HEARD,
  endsAt: null,
});
const linked = (...items: ReturnType<typeof signIn>[]): RestProductSignIns => ({
  changes: true,
  items,
  linking: null,
});
const UP: RestAgentHosting = { up: true, hosted: true, waits: null, restingAt: null };
const HOSTED: AgentSettings = { runs: "hosted", driver: "codex-cloud" };
const PLACED: AgentSettings = {
  ...HOSTED,
  cloud: { repository: "acme/desk-mira", environment: "env_1" },
};
describe("how far an account is on its way into the cloud", () => {
  const of = (over: Partial<Parameters<typeof cloudSetupOf>[0]>) => {
    const { standing, driver, done, next } = cloudSetupOf({
      settings: {},
      heard: false,
      signIns: NONE,
      answered: false,
      ...over,
    });
    return [standing, driver, [...done].join(" "), next];
  };

  it("is read of what the console holds, step after step", () => {
    expect(of({})).toEqual(["fresh", "codex-cloud", "", "where"]);
    expect(of({ settings: HOSTED })).toEqual(["here", "codex-cloud", "where", "sign_in"]);
    const signIns = linked(signIn("codex-cloud"));
    expect(of({ settings: HOSTED, signIns })).toEqual([
      "here",
      "codex-cloud",
      "where sign_in",
      "desk",
    ]);
    const desk = { ...HOSTED, cloud: { repository: "acme/desk-mira" } };
    expect(of({ settings: desk, signIns })[3]).toBe("place");
    // Whoever made the repository goes on: what is in it is the agent's to do.
    expect(of({ settings: HOSTED, signIns, made: true }).slice(2)).toEqual([
      "where sign_in",
      "place",
    ]);
    expect(of({ settings: PLACED, signIns })[3]).toBe("first");
    expect(of({ settings: PLACED, signIns, answered: true })).toEqual([
      "here",
      "codex-cloud",
      CLOUD_STEPS.join(" "),
      undefined,
    ]);
  });

  it("goes back to the step that does not hold any more, whatever came after it", () => {
    for (const standing of ["out", "left"] as const) {
      const signIns = linked(signIn("codex-cloud", standing));
      expect(of({ settings: PLACED, signIns, answered: true })[3]).toBe("sign_in");
    }
    // The sign-in of the other product is none of this one's.
    const other = linked(signIn("claude-cloud"));
    expect(of({ settings: PLACED, signIns: other })[3]).toBe("sign_in");
  });

  it("asks nobody for a repository where the place is named, and says it done once the agent did", () => {
    const signIns = linked(signIn("claude-cloud"));
    const settings: AgentSettings = {
      runs: "hosted",
      driver: "claude-cloud",
      cloud: { session: "session_01" },
    };
    expect(of({ settings, signIns })).toEqual([
      "here",
      "claude-cloud",
      "where sign_in place",
      "first",
    ]);
    const cloud = { ...settings.cloud, repository: "acme/desk-mira" };
    expect(of({ settings: { ...settings, cloud }, signIns })[2]).toBe("where sign_in desk place");
  });

  it("leaves an account on its machine until its place is named, and says so of one that had one", () => {
    const signIns = linked(signIn("claude-cloud"));
    // Its product stays its product where that one has a cloud, and none is guessed at else.
    expect(of({ heard: true })).toEqual(["moves", "claude-cloud", "", "where"]);
    expect(of({ heard: true, settings: { driver: "codex" } })[1]).toBe("codex-cloud");
    expect(of({ heard: true, settings: { driver: "acp" } })[1]).toBe("codex-cloud");
    expect(of({ heard: true, signIns, wentOn: true })).toEqual([
      "moves",
      "claude-cloud",
      "where sign_in",
      "desk",
    ]);
    // It was in the cloud before: what it had there is named still, and it is not there.
    const back = { runs: "machine", driver: "codex", cloud: PLACED.cloud } as const;
    const codex = linked(signIn("codex-cloud"));
    expect(
      of({ heard: true, settings: back, signIns: codex, wentOn: true, answered: true }),
    ).toEqual(["moves", "codex-cloud", "where sign_in desk", "place"]);
  });

  it("keeps the product that was begun with, over what the page was opened with", () => {
    const linking = {
      driver: "claude-cloud",
      state: "shown" as const,
      startedBy: ALICE,
      yours: true,
      link: "https://claude.ai/oauth",
      code: null,
      takesCode: true,
      problem: null,
      startedAt: HEARD,
      endsAt: HEARD,
    };
    expect(of({ signIns: { items: [], linking } })[1]).toBe("claude-cloud");
    expect(of({ signIns: { items: [], linking }, picked: "codex-cloud" })[1]).toBe("codex-cloud");
    // Once it is to work there its settings say the product, whatever is chosen beside them.
    expect(of({ settings: HOSTED, picked: "claude-cloud" })[1]).toBe("codex-cloud");
  });

  it("is not there with a product that works on a machine, whatever its settings say of where", () => {
    expect(of({ settings: { runs: "hosted", driver: "codex" }, heard: true })).toEqual([
      "fresh",
      "codex-cloud",
      "",
      "where",
    ]);
  });
});

const drawPage = drawer(AgentCloud, {
  handle: "mira",
  login: "acme-mira",
  settings: HOSTED,
  heard: false,
  hosting: UP,
  signIns: NONE,
  answered: false,
  host: "console.acme.example:8443",
  origin: "https://console.acme.example",
  environments: true,
  signIn: (driver) => <p>{`sign-in of ${driver}`}</p>,
  variables: <p>the variables</p>,
  talk: <p>the talk</p>,
  onChange: taken,
  onAsk: taken,
});
/** What a person reads of a drawing, an apostrophe as they see one. */
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");
const wordsOf = (pack: LanguagePack) => pack.messages.agents.page.cloud;
const words = wordsOf(ENGLISH);
/** The step that is open, by its title, and how many are. */
const openStep = (html: string): string | undefined => {
  expect(count(html, "<details open")).toBeLessThanOrEqual(1);
  return /sc-step-title">([^<]*)(?:(?!<li ).)*?<details open/s.exec(html)?.[1];
};

describe("the page an account is set up in the cloud on", () => {
  const signIns = linked(signIn("codex-cloud"));

  it("opens the step that is next, and keeps every other folded and there", () => {
    const at = (says: Parameters<typeof drawPage>[0]) => openStep(drawPage(says));
    expect(at({ settings: {} })).toBe(words.where.title);
    expect(at({})).toBe(words.signIn.title);
    expect(at({ signIns })).toBe(words.desk.title);
    expect(at({ signIns, settings: { ...HOSTED, cloud: { repository: "a/b" } } })).toBe(
      words.place.titles["codex-cloud"],
    );
    expect(at({ signIns, settings: PLACED })).toBe(words.first.title);
    expect(at({ signIns, settings: PLACED, answered: true })).toBe(words.first.title);
    // Four are on every page, so that what was typed into one and what is shown once stay, and
    // one that leads back to a machine; within the place, the narrow way for its network.
    expect(count(drawPage({}), "<details")).toBe(6);
    expect(drawPage({})).toContain("the variables");
  });

  it("hands over the one line and the variables, a form that is filled in, and no file", () => {
    const page = drawPage({ signIns });
    expect(page).toContain(
      'href="https://github.com/new?name=desk-mira&amp;visibility=private" target="_blank" rel="noopener noreferrer"',
    );
    // Codex writes the script itself, from the line it is told.
    expect(page).toContain(
      "\n\nnpm i -g @skillcdn/console --loglevel=error &amp;&amp; console agent setup --cloud</pre>",
    );
    expect(page).toContain("the variables");
    expect(page).toContain("sign-in of codex-cloud");
    expect(page).toContain('href="https://chatgpt.com/settings/codex-cloud"');
    // Codex asks for GitHub itself; the app of Claude Code is let see the repository.
    expect(page).not.toContain("github.com/apps");
    const claude = drawPage({ settings: { runs: "hosted", driver: "claude-cloud" } });
    expect(claude).toContain('href="https://github.com/apps/claude/installations/new"');
    expect(claude).toContain("sign-in of claude-cloud");
    // A session begins also where the line failed, and says so itself.
    expect(claude).toContain(
      '<pre class="sc-code">npm i -g @skillcdn/console --loglevel=error &amp;&amp; console agent setup --cloud || true</pre>',
    );
    expect(claude).toContain('href="https://claude.ai/code#settings/claude-code"');
    for (const drawn of [page, claude]) {
      // For whoever lets it reach some sites only, as it is put there: a domain, with no port.
      expect(drawn).toContain('<pre class="sc-code">console.acme.example</pre>');
      expect(readOf(drawn)).not.toMatch(/README\.md|AGENTS\.md|\.claude|upload|download/i);
    }
  });

  it("hands over at every step what its words ask for, and says no step without its words", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = wordsOf(pack).place.steps;
      const keysOf = (driver: string) =>
        its[driver]?.({ repository: "a/b", named: "desk-b" }).map(([key]) => key);
      expect(keysOf("codex-cloud")).toEqual(["open", "variables", "network", "tell", "last"]);
      // In the order its form asks: a session begins with the repository its environment has.
      expect(keysOf("claude-cloud")).toEqual([
        "open",
        "name",
        "repository",
        "network",
        "script",
        "variables",
        "last",
      ]);
    }
  });

  it("begins at Claude Code in the environment that is made for it, with the first word written and its repository, and not before one is known", () => {
    const driver = { runs: "hosted", driver: "claude-cloud" } as const;
    const settings: AgentSettings = { ...driver, cloud: { repository: "acme/desk-mira" } };
    const askedOf = (html: string): URLSearchParams => {
      const href = /href="(https:\/\/claude\.ai\/code\?[^"]*)"/.exec(html)?.[1] ?? "";
      return new URL(href.replaceAll("&amp;", "&")).searchParams;
    };
    for (const pack of [ENGLISH, KOREAN]) {
      const page = drawPage({ settings }, pack);
      const asked = askedOf(page);
      expect(asked.get("prompt")).toBe(wordsOf(pack).first.word(CLOUD_SETUP));
      // By the name it was made with: the one that was there before reaches no console.
      expect(asked.get("environment")).toBe("desk-mira");
      expect(page).toContain('<pre class="sc-code">desk-mira</pre>');
      expect(asked.get("repositories")).toBe("acme/desk-mira");
      // One that begins without it finds no desk: there is no way there before it is known.
      const early = drawPage({ settings: driver }, pack);
      expect(early).not.toContain("https://claude.ai/code?");
      expect(readOf(early)).toContain(wordsOf(pack).place.deskFirst);
    }
    // Both are called as the desk is, and one that is not is said by its own name.
    const page = readOf(drawPage({ settings }));
    expect(page).toContain("choose acme/desk-mira.");
    expect(page).toContain("the repository and the environment both read desk-mira,");
    const other = readOf(drawPage({ settings: { ...driver, cloud: { repository: "acme/box" } } }));
    expect(other).toContain("the repository is acme/box and the environment desk-mira,");
  });

  it("says of the desk whose turn it is: a person's to make it, the agent's to fill it, and done once the agent said so", () => {
    const deskOf = (says: Parameters<typeof drawPage>[0]): string =>
      readOf(drawPage(says).split('<li class="sc-step').at(3) ?? "");
    expect(deskOf({ signIns })).toContain(words.desk.body);
    const waiting = { ...HOSTED, cloud: { environment: "env_1" } };
    expect(deskOf({ signIns, settings: waiting })).toContain(words.desk.waits);
    expect(deskOf({ signIns, settings: waiting, answered: true })).toContain(words.desk.lacking);
    // Asked again where a word is written to it, and the page does not say that all is well.
    const silent = readOf(drawPage({ signIns, settings: waiting, answered: true }));
    expect(silent).toContain(words.first.ask);
    expect(silent).not.toContain(words.ready);
    const done = deskOf({ signIns, settings: PLACED });
    expect(done).toContain(`${words.desk.done} acme/desk-mira`);
    // Nothing is left to do there.
    expect(done).not.toContain(words.toDo);
    expect(readOf(drawPage({ signIns, settings: PLACED }))).not.toContain(words.first.ask);
  });

  it("names the product alone, and what else keeps the account from its work once the steps are done", () => {
    const settings: AgentSettings = { runs: "hosted", driver: "claude-cloud" };
    const its = ENGLISH.messages.agents.page.settings.runs.hosting;
    const first = (says: Parameters<typeof drawPage>[0]): string =>
      readOf(drawPage(says).split('<li class="sc-step').at(1) ?? "");
    const waiting = first({ settings, hosting: { ...UP, waits: "place" } });
    expect(waiting).toContain(words.where.done("Claude Code, in the cloud"));
    expect(waiting).not.toContain(its.waits.place);
    const room = first({ signIns, settings: PLACED, hosting: { ...UP, waits: "room" } });
    expect(room).toContain(its.waits.room);
    // Read from before the steps were done, or nothing at all.
    for (const waits of ["sign_in", "place", null] as const) {
      const ready = first({ signIns, settings: PLACED, hosting: { ...UP, waits } });
      expect(ready, String(waits)).not.toMatch(/no machine of yours|No place|sign-in/);
    }
  });

  it("says whose sign-in of the product it is, since when, and for how long it is used", () => {
    const page = readOf(drawPage({ signIns }));
    expect(page).toContain(ENGLISH.messages.agents.page.settings.signIn.linked("Alice Example"));
    expect(page).toContain(words.signIn.while);
    expect(readOf(drawPage({}))).not.toContain(words.signIn.while);
  });

  it("says that a console on the reader's own computer is out of the product's reach", () => {
    for (const host of ["127.0.0.1:11199", "localhost:11199", "console.localhost", "[::1]:80"]) {
      expect(readOf(drawPage({ host })), host).toContain(words.place.nearOnly);
    }
    for (const host of ["console.acme.example", "localhost.acme.example", "127.acme.example"]) {
      expect(readOf(drawPage({ host })), host).not.toContain(words.place.nearOnly);
    }
  });

  it("writes to it once every step before is done, and not before", () => {
    expect(drawPage({ signIns })).not.toContain("the talk");
    expect(readOf(drawPage({ signIns }))).toContain(words.first.before);
    const ready = drawPage({ signIns, settings: PLACED });
    expect(ready).toContain("the talk");
    expect(readOf(ready)).not.toContain(words.ready);
    expect(readOf(drawPage({ signIns, settings: PLACED, answered: true }))).toContain(words.ready);
  });

  it("says why it would not begin, and what a token does not do", () => {
    expect(readOf(drawPage({}))).not.toContain(words.down);
    expect(readOf(drawPage({ hosting: { ...UP, up: false } }))).toContain(words.down);
    expect(readOf(drawPage({ signIns: { ...NONE, changes: false } }))).toContain(words.viaToken);
    expect(readOf(drawPage({}))).not.toContain(words.place.unsigned);
    // Named already, the step is folded: that its sign-in ended is said beside it, and once.
    const placed = drawPage({ signIns, settings: PLACED, environments: false });
    expect(readOf(placed).split(words.place.unsigned)).toHaveLength(2);
  });

  it("names what stays on the machine of one that moves, and moves it only with a sign-in that is good", () => {
    const moving = { heard: true, settings: { driver: "codex" } } as const;
    const page = readOf(drawPage(moving));
    for (const left of LEFT_BEHIND.machine) {
      expect(page).toContain(words.left.machine[left]);
    }
    expect(page).toContain(words.where.moves);
    expect(page).toContain(words.place.move);
    expect(page).toContain(words.place.signInFirst);
    // It keeps the desk it has: none is made for it.
    expect(page).toContain(words.desk.along);
    expect(page).not.toContain(words.desk.make);
    expect(readOf(drawPage({ ...moving, signIns }))).not.toContain(words.place.signInFirst);
  });

  it("leads one that is there back to a machine, and names what stays at the product", () => {
    const page = readOf(drawPage({}));
    for (const left of LEFT_BEHIND.cloud) {
      expect(page).toContain(words.left.cloud[left]);
    }
    expect(page).toContain(words.back.press);
    // With no login it cannot sign in on a machine: it is given one first, by whoever may.
    const none = { login: noLoginOf("mira") };
    expect(readOf(drawPage(none))).not.toContain(words.back.press);
    expect(readOf(drawPage(none))).toContain(words.back.administrator);
    const giving = readOf(drawPage({ ...none, giveLogin: <p>give one</p> }));
    expect(giving).toContain("give one");
    expect(giving).not.toContain(words.back.administrator);
    // One that is not there yet has nothing to leave.
    expect(readOf(drawPage({ settings: {} }))).not.toContain(words.back.title);
  });

  it("has every word of every product and of all that stays, in both languages", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = wordsOf(pack);
      for (const said of [
        its.place.titles,
        its.place.bodies,
        its.place.open,
        its.place.steps,
        its.place.narrowly,
        its.place.fields,
        its.place.problems,
        its.place.done,
      ]) {
        expect(Object.keys(said).sort()).toEqual([...HOSTED_DRIVERS].sort());
      }
      expect(Object.keys(its.left.machine).sort()).toEqual([...LEFT_BEHIND.machine].sort());
      expect(Object.keys(its.left.cloud).sort()).toEqual([...LEFT_BEHIND.cloud].sort());
      for (const driver of HOSTED_DRIVERS) {
        const page = drawPage({ settings: { runs: "hosted", driver }, signIns }, pack);
        expect(readOf(page)).not.toMatch(/undefined|\[object/);
      }
    }
  });
});
