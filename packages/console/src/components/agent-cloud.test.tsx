import { describe, expect, it } from "vitest";
import { HOSTED_DRIVERS, type RestAgentHosting } from "../agent-hosting.js";
import type { RestAgentMove } from "../agent-move.js";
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
const UP: RestAgentHosting = {
  up: true,
  hosted: true,
  waits: null,
  restingAt: null,
  queuedAt: null,
};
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
      move: null,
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
    // One that answers and named none is not finished: it may have found none there.
    expect(of({ settings, signIns, answered: true }).slice(2)).toEqual([
      "where sign_in place first",
      undefined,
    ]);
  });

  it("leaves an account on its machine until it is asked to move, and goes on by what is there", () => {
    const move = { to: "cloud", driver: "codex-cloud", stands: "preparing" } as const;
    const signIns = linked(signIn("claude-cloud"));
    // Its product stays its product where that one has a cloud, and none is guessed at else.
    expect(of({ heard: true })).toEqual(["moves", "claude-cloud", "", "where"]);
    expect(of({ heard: true, settings: { driver: "codex" } })[1]).toBe("codex-cloud");
    expect(of({ heard: true, settings: { driver: "acp" } })[1]).toBe("codex-cloud");
    expect(of({ heard: true, signIns, move: { ...move, driver: "claude-cloud" } })).toEqual([
      "moves",
      "claude-cloud",
      "where sign_in",
      "desk",
    ]);
    // The product it was asked to move with is the one the steps are of, whatever is chosen since.
    expect(of({ heard: true, picked: "claude-cloud", move })[1]).toBe("codex-cloud");
    // It was in the cloud before: what it had there is named still, and it is not there. A move
    // that was made, or that goes the other way, is none that is under way.
    const back = { runs: "machine", driver: "codex", cloud: PLACED.cloud } as const;
    const codex = linked(signIn("codex-cloud"));
    expect(of({ heard: true, settings: back, signIns: codex, move, answered: true })).toEqual([
      "moves",
      "codex-cloud",
      "where sign_in desk place",
      "first",
    ]);
    for (const other of [
      { ...move, stands: "moved" },
      { ...move, to: "machine" },
    ] as const) {
      expect(of({ heard: true, settings: back, signIns: codex, move: other })[3]).toBe("where");
    }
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
  move: null,
  idle: undefined,
  environments: true,
  signIn: (driver) => <p>{`sign-in of ${driver}`}</p>,
  variables: <p>the variables</p>,
  talk: <p>the talk</p>,
  onChange: taken,
  onAsk: taken,
  onMove: taken,
  onCallOff: taken,
});
/** What a person reads of a drawing, an apostrophe as they see one. */
const readOf = (html: string): string => textOf(html).trim().replaceAll("&#x27;", "'");
const wordsOf = (pack: LanguagePack) => pack.messages.agents.page.cloud;
const MOVE: RestAgentMove = {
  to: "cloud",
  driver: "codex-cloud",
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
const words = wordsOf(ENGLISH);
const its = ENGLISH.messages.agents.page.move;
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
      "<code>npm i -g @skillcdn/console --loglevel=error &amp;&amp; console agent setup --cloud || true</code>",
    );
    expect(claude).toContain('href="https://claude.ai/code#settings/claude-code"');
    for (const drawn of [page, claude]) {
      // For whoever lets it reach some sites only, as it is put there: a domain, with no port.
      expect(drawn).toContain("<code>console.acme.example</code>");
      expect(readOf(drawn)).not.toMatch(/README\.md|AGENTS\.md|\.claude|upload|download/i);
    }
  });

  it("numbers what is done at the product's page, says where, and has the form's fields in its order", () => {
    const all = (html: string, piece: RegExp) =>
      [...html.matchAll(piece)].map(([, ...found]) => (found.length > 1 ? found : found[0]));
    const placeOf = (driver: "codex-cloud" | "claude-cloud", pack: LanguagePack) => {
      const settings = { runs: "hosted", driver, cloud: { repository: "acme/desk-mira" } } as const;
      const page = drawPage({ settings }, pack);
      const from = page.indexOf('class="sc-agent-cloud-do"');
      expect(from).toBeGreaterThan(0);
      const html = page.slice(from, page.indexOf('class="sc-step-mark"', from));
      return {
        rows: all(html, /sc-step-part-title">([^<]*)<span class="sc-note">([^<]*)/g),
        fields: all(html, /<dt>([^<]*)<\/dt>/g),
        copied: all(html, /aria-label="[^":]*: ([^"]*)"/g),
      };
    };
    for (const pack of [ENGLISH, KOREAN]) {
      const { claude, codex, variables } = wordsOf(pack).place;
      // A session begins with the repository its environment has: it is a field of its form.
      const narrow = [claude.network, claude.narrow.managers, claude.narrow.domains];
      expect(placeOf("claude-cloud", pack)).toEqual({
        rows: [
          [claude.make, "Claude Code"],
          [claude.begin, "Claude Code"],
        ],
        fields: [
          ...[claude.name, claude.repository, claude.network, ...narrow, claude.script, variables],
          ...[claude.repository, claude.environment],
        ],
        copied: [claude.name, claude.repository, claude.narrow.domains, claude.script],
      });
      expect(placeOf("codex-cloud", pack)).toEqual({
        rows: [
          [codex.make, "Codex"],
          [codex.fill, "Codex"],
          [codex.install, "Codex"],
          [codex.publish, "Codex"],
          [codex.connect, "Codex"],
        ],
        fields: [
          ...[codex.repository, codex.network, codex.unrestricted],
          ...[codex.narrow.managers, codex.narrow.domains, variables],
        ],
        copied: [codex.repository, codex.narrow.domains],
      });
    }
  });

  it("leads to the one address that names what was published, and to that page once it is named", () => {
    // The product calls an environment by its repository, whatever that one is called.
    const at = { runs: "hosted", driver: "codex-cloud" } as const;
    const another = drawPage({ settings: { ...at, cloud: { repository: "acme/mira-home" } } });
    expect(readOf(another)).toContain("Press mira-home › ··· › Edit ");
    expect(readOf(drawPage({ settings: at }))).toContain("Press desk-mira › ··· › Edit ");
    const environment = `0190a000-0000-7000-8000-00000000c0de~asenvcfg_${"0a".repeat(16)}`;
    const named = drawPage({ settings: { ...PLACED, cloud: { ...PLACED.cloud, environment } } });
    expect(named).toContain(
      `href="https://chatgpt.com/settings/codex-cloud?configId=${environment}"`,
    );
    // Of one that was named before its address was known, nobody knows the page.
    expect(drawPage({ settings: PLACED })).not.toContain("configId=");
  });

  it("says what to press as each language says it", () => {
    const settings: AgentSettings = { runs: "hosted", driver: "claude-cloud" };
    expect(readOf(drawPage({ settings }))).toContain("Press Cloud environments › Add ");
    expect(readOf(drawPage({ settings }, KOREAN))).toContain("클라우드 환경 › 추가 누르기 ");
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
      const { word, does } = wordsOf(pack).first;
      expect(asked.get("prompt")).toBe(word(CLOUD_SETUP, does("acme/desk-mira")));
      // What the line does is said by whoever sends it, so that the agent asks for no leave.
      expect(asked.get("prompt")).toContain("(acme/desk-mira)");
      // By the name it was made with: the one that was there before reaches no console.
      expect(asked.get("environment")).toBe("desk-mira");
      expect(page).toContain("<code>desk-mira</code>");
      expect(asked.get("repositories")).toBe("acme/desk-mira");
      // One that begins without it finds no desk: there is no way there before it is known.
      const early = drawPage({ settings: driver }, pack);
      expect(early).not.toContain("https://claude.ai/code?");
      expect(readOf(early)).toContain(wordsOf(pack).place.deskFirst);
    }
    // What to see before the message is sent: the names as that page has them, with no owner.
    const its = words.place.claude;
    expect(readOf(drawPage({ settings }))).toContain(
      `${its.under} Repository desk-mira Environment desk-mira ${its.send}`,
    );
    const other = drawPage({ settings: { ...driver, cloud: { repository: "acme/box" } } });
    expect(readOf(other)).toContain("Repository box Environment desk-mira");
  });

  it("gives Codex leave with the line, for the repository that is known, since it stops before a push nobody spoke of", () => {
    const driver = { runs: "hosted", driver: "codex-cloud" } as const;
    for (const pack of [ENGLISH, KOREAN]) {
      const { place, first } = wordsOf(pack);
      const known = readOf(
        drawPage({ settings: { ...driver, cloud: { repository: "acme/box" } } }, pack),
      );
      const [said] = place.tell(CLOUD_SETUP, first.does("acme/box")).split("\n");
      expect(known).toContain(said);
      expect(said).toContain("(acme/box)");
      expect(readOf(drawPage({ settings: driver }, pack))).toContain(first.does(undefined));
      expect(first.does(undefined)).not.toContain("(");
    }
  });

  it("says of the desk whose turn it is: a person's to make it, the agent's to fill it, and done once the agent said so", () => {
    const deskOf = (says: Parameters<typeof drawPage>[0]): string =>
      readOf(drawPage(says).split('<li class="sc-step').at(3) ?? "");
    expect(deskOf({ signIns })).toContain(words.desk.body);
    const waiting = { ...HOSTED, cloud: { environment: "env_1" } };
    expect(deskOf({ signIns, settings: waiting })).toContain(words.desk.waits);
    expect(deskOf({ signIns, settings: waiting, answered: true })).toContain(words.desk.lacking);
    // It is asked for it, and nothing says that all is done: one at another git host names none, ever.
    const silent = readOf(drawPage({ signIns, settings: waiting, answered: true }));
    expect(silent).toContain(words.first.ask);
    expect(silent).toContain(words.first.done);
    expect(silent).not.toContain(words.ready);
    expect(silent).not.toContain(words.desk.done);
    expect(deskOf({ signIns, settings: waiting, answered: true })).toContain(words.toDo);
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

  it("asks one on a machine to move with one press, and keeps its place for when it is ready", () => {
    const moving = { heard: true, settings: { driver: "codex" } } as const;
    const page = readOf(drawPage(moving));
    expect(page).toContain(words.where.moves);
    expect(page).toContain(its.ask.cloud);
    expect(page).toContain(its.about);
    expect(readOf(drawPage({ ...moving, hosting: { ...UP, up: false } }))).not.toContain(
      its.ask.cloud,
    );
    const asked = readOf(drawPage({ ...moving, move: MOVE }));
    expect(asked).toContain(its.preparing);
    expect(asked).not.toContain(its.ask.cloud);
    // All is there, and it is on its machine still: nothing is written to it as if it were not.
    const settings = { driver: "codex", cloud: PLACED.cloud } as const;
    const ready = { ...MOVE, stands: "ready", waits: [] };
    const waiting = drawPage({ ...moving, settings, signIns, move: ready });
    expect(readOf(waiting)).toContain(its.soon);
    expect(waiting).not.toContain("the talk");
    // Every step before its first word is done, and what it waits for is the move.
    expect(readOf(waiting)).toContain(words.first.moves);
    expect(readOf(waiting)).not.toContain(words.first.before);
    // It keeps the desk it has: none is made for it, and no other is offered.
    expect(page).toContain(words.desk.along);
    expect(page).not.toContain(words.desk.make);
    expect(page).not.toContain(words.desk.hint);
    // And its place is made with that one, once it is known which it is.
    expect(page).toContain(words.place.deskFirst);
    expect(page).not.toContain(words.place.codex.make);
    expect(readOf(waiting)).toContain(words.place.codex.make);
  });

  it("leads one that is there back to a machine, and says what it brought and what stayed", () => {
    expect(readOf(drawPage({}))).toContain(its.ask.machine);
    // What was made for its environment outlives the move, and is a person's to end.
    expect(readOf(drawPage({}))).toContain(its.environments);
    expect(readOf(drawPage({ environments: false }))).not.toContain(its.environments);
    const back = drawPage({ move: { ...MOVE, to: "machine" } });
    expect(back.split("<details").at(-1)).toMatch(/^ open="">/);
    expect(readOf(back)).toContain(its.preparing);
    const moved = { ...MOVE, stands: "moved", stays: ["The logs of the old machine"] };
    const page = drawPage({ move: moved });
    expect(readOf(page)).toContain("The logs of the old machine");
    expect(readOf(page)).toContain(its.ask.machine);
    // Moved back, what it said of the cloud is read there too, and no word of a move before.
    const on = { settings: { driver: "codex" }, heard: true };
    const came = readOf(drawPage({ ...on, move: { ...moved, to: "machine" } }));
    expect(came).toContain("The logs of the old machine");
    expect(readOf(drawPage({ ...on, move: moved }))).not.toContain("The logs of the old machine");
    // With no login it cannot sign in on a machine: it is given one first, by whoever may.
    const none = { login: noLoginOf("mira") };
    expect(readOf(drawPage(none))).not.toContain(its.ask.machine);
    expect(readOf(drawPage(none))).toContain(words.back.administrator);
    const giving = readOf(drawPage({ ...none, giveLogin: <p>give one</p> }));
    expect(giving).toContain("give one");
    expect(giving).not.toContain(words.back.administrator);
    // One that is not there yet has nothing to leave.
    expect(readOf(drawPage({ settings: {} }))).not.toContain(words.back.title);
  });

  it("has every word of every product, in both languages", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const its = wordsOf(pack);
      for (const said of [
        its.place.titles,
        its.place.bodies,
        its.place.fields,
        its.place.problems,
        its.place.done,
      ]) {
        expect(Object.keys(said).sort()).toEqual([...HOSTED_DRIVERS].sort());
      }
      for (const driver of HOSTED_DRIVERS) {
        const page = drawPage({ settings: { runs: "hosted", driver }, signIns }, pack);
        expect(readOf(page)).not.toMatch(/undefined|\[object/);
      }
    }
  });
});
