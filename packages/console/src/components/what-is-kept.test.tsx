import { describe, expect, it } from "vitest";
import { ENGLISH, KOREAN, type LanguagePack } from "../i18n/index.js";
import {
  ENDED_TOKEN_DAYS,
  ERASURE_WAIT_DAYS,
  INVITATION_KEPT_DAYS,
  MAX_SAID_BEFORE,
  TRANSCRIPT_CONSOLE_DAYS,
  TRANSCRIPT_READ_DAYS,
  WORKSPACE_CLOSED_DAYS,
} from "../limits.js";
import { NOTIFICATIONS_KEPT_DAYS } from "../notifications.js";
import { count, drawn, drawnIn, textOf } from "../testing/drawing.js";
import { KEPT_FIGURES, type KeptFigures, type KeptRow } from "../what-is-kept.js";
import { WhatIsKept } from "./what-is-kept.js";

/** Figures no sentence of either language has of its own, one apiece. */
const GIVEN: KeptFigures = {
  notificationDays: 701,
  endedTokenDays: 702,
  supervisorDays: 703,
  administratorDays: 704,
  saidBefore: 705,
  erasureDays: 706,
  closedDays: 707,
  invitationDays: 708,
};

const PACKS = [ENGLISH, KOREAN] as const;

/** Every sentence and every thing under a part of the words, by its path, with the figures given. */
const sentencesOf = (part: unknown, at = "kept"): readonly (readonly [string, string])[] => {
  if (typeof part === "string") {
    return [[at, part]];
  }
  if (typeof part === "function") {
    return sentencesOf(part(GIVEN), at);
  }
  return typeof part === "object" && part !== null
    ? Object.entries(part).flatMap(([name, value]) => sentencesOf(value, `${at}.${name}`))
    : [];
};

/** The words but for the one that takes a workspace's name, and no figure. */
const sayingsOf = (pack: LanguagePack) => {
  const { signIn, ...said } = pack.messages.kept;
  return [...sentencesOf(said), ["kept.signIn", signIn("Acme")] as const];
};

/** The groups that are rows, each as a pack says it with the figures given. */
const rowsOf = (pack: LanguagePack): Readonly<Record<string, readonly KeptRow[]>> => {
  const { person, agent, readers, outside, operated } = pack.messages.kept;
  return {
    person: person.rows(GIVEN),
    agent: agent.rows(GIVEN),
    readers: readers.rows,
    outside: outside.rows(GIVEN),
    operated: operated.rows(GIVEN),
  };
};

describe("the page of what the console keeps (ADR-0347)", () => {
  const words = ENGLISH.messages.kept;

  it("answers at a glance first, and leads to each group under it", () => {
    for (const pack of PACKS) {
      const { glance, person, agent, readers, removal, outside } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept />);
      const titles = [glance, person, agent, readers, removal, outside].map((group) => group.title);
      expect(
        [...html.matchAll(/<h2 class="sc-section-title">([^<]+)<\/h2>/g)].map((one) => one[1]),
      ).toEqual(titles);
      expect(count(html, '<section class="sc-panel"')).toBe(titles.length);
      // The way to each group but the first, which stands right under them: by its name, to a pane that is there.
      const ways = [...html.matchAll(/<a class="sc-tab" href="#([^"]+)">([^<]+)<\/a>/g)];
      expect(ways.map((way) => way[2])).toEqual(titles.slice(1));
      for (const [, id] of ways) {
        expect(count(html, `<section class="sc-panel" id="${id}"`), id).toBe(1);
      }
      // What most come for, a line each: what, by whom, where to, how long, and how it goes.
      const answers = [glance.holds, glance.readers, glance.leaves, glance.time, glance.removal];
      const top = html.slice(html.indexOf(glance.title), html.indexOf(`id="${ways[0]?.[1]}"`));
      expect(count(top, "<dt ")).toBe(answers.length);
      for (const answer of answers) {
        expect(top).toContain(`<dt class="sc-name">${answer.name}</dt>`);
      }
    }
  });

  it("says how a member is removed by what an administrator does, and names no command", () => {
    const text = textOf(drawn(<WhatIsKept />));
    expect(text).toContain("Ask an administrator of this console.");
    expect(text).toContain(`${ERASURE_WAIT_DAYS} days after an administrator sets it.`);
    expect(drawn(<WhatIsKept />)).not.toContain("<code");
    expect(text).not.toMatch(/console (person|people|member)/);
    // By the names the People page's buttons have.
    const { kept, people } = KOREAN.messages;
    expect(kept.removal.leaving.name).toContain(people.deactivate);
    expect(kept.removal.erased.name).toContain(people.erase);
  });

  it("says in one sentence, true of one workspace and of several, who may have a removal begin at once", () => {
    for (const [pack, sentence] of [
      [ENGLISH, "Only an administrator who runs the whole console can begin at once."],
      [KOREAN, "바로 지우는 것은 이 콘솔 전체를 운영하는 관리자만 할 수 있습니다."],
    ] as const) {
      for (const page of [<WhatIsKept key="one" />, <WhatIsKept key="several" operated />]) {
        expect(count(textOf(drawnIn(pack, page)), sentence)).toBe(1);
      }
    }
  });

  it("leads whoever is no member from the glance to what is theirs", () => {
    for (const pack of PACKS) {
      const { glance, person, outside } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept />);
      const top = html.slice(0, html.indexOf(`<h2 class="sc-section-title">${person.title}</h2>`));
      expect(top).toContain(`<a href="#kept-outside">${glance.removal.outside}</a>`);
      const group = html.slice(html.indexOf('id="kept-outside"'));
      expect(group.indexOf(outside.title)).toBeLessThan(group.indexOf("</h2>"));
    }
  });

  it("calls a member of the workspace 구성원, and 멤버 one of a project alone", () => {
    const said = sayingsOf(KOREAN).map(([, one]) => one);
    expect(said.filter((one) => one.includes("구성원")).length).toBeGreaterThan(5);
    expect(said.filter((one) => one.includes("멤버"))).toEqual(["프로젝트의 멤버"]);
  });

  it("says of each row, for whoever has the page read out, what its last column holds", () => {
    for (const pack of PACKS) {
      const { lasts, readBy } = pack.messages.kept;
      const { person, agent } = rowsOf(pack);
      const html = drawnIn(pack, <WhatIsKept />);
      // The heads stand in no row, and are not read out; a row's own words are.
      expect(html).toMatch(/class="sc-kept-row sc-kept-heads sc-eyebrow" aria-hidden="true"/);
      for (const [label, rows] of [
        [lasts, person],
        [readBy, agent],
      ] as const) {
        expect(count(html, `<span class="sc-kept-label sc-eyebrow">${label}</span>`)).toBe(
          rows?.length,
        );
      }
    }
  });

  it("puts what goes, what stays and what it cannot reach side by side, for a member and for someone outside", () => {
    for (const pack of PACKS) {
      const { removal, outside } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept />);
      const cards = html
        .split('<section class="sc-sheet sc-sheet-large sc-kept-fate">')
        .slice(1)
        .map((card) => card.slice(0, card.indexOf("</section>")));
      const lists = [removal.lists, outside.lists].flatMap(({ goes, stays, beyond }) => [
        goes,
        stays,
        beyond,
      ]);
      expect(cards).toHaveLength(lists.length);
      for (const [at, list] of lists.entries()) {
        const card = cards[at] ?? "";
        expect(card).toContain(`<h3 class="sc-subtitle">${list.name}</h3>`);
        expect([...card.matchAll(/<li>([^<]+)<\/li>/g)]).toHaveLength(list.things.length);
      }
      // What no removal reaches is one list, whoever it is: a member's says what there is besides.
      expect(removal.lists.beyond.things).toEqual(
        expect.arrayContaining([...outside.lists.beyond.things]),
      );
    }
    // What stays does so under the name the console gives whoever was erased.
    for (const { messages } of PACKS) {
      for (const { things } of [
        messages.kept.removal.lists.stays,
        messages.people.eraseAsk.stays,
      ]) {
        // Their name where somebody else wrote it stays as it was written, and is not shown so.
        expect(things.map((thing) => thing.includes(messages.people.removed)).indexOf(true)).toBe(
          0,
        );
        expect(things.filter((thing) => thing.includes(messages.people.removed))).toHaveLength(1);
      }
    }
  });

  it("reads its figures from where the code keeps them, never from the words", () => {
    expect(KEPT_FIGURES).toEqual({
      notificationDays: NOTIFICATIONS_KEPT_DAYS,
      endedTokenDays: ENDED_TOKEN_DAYS,
      supervisorDays: TRANSCRIPT_READ_DAYS,
      administratorDays: TRANSCRIPT_CONSOLE_DAYS,
      saidBefore: MAX_SAID_BEFORE,
      erasureDays: ERASURE_WAIT_DAYS,
      closedDays: WORKSPACE_CLOSED_DAYS,
      invitationDays: INVITATION_KEPT_DAYS,
    } satisfies KeptFigures);
    const text = textOf(drawn(<WhatIsKept operated />));
    // The days a supervisor reads first, those an administrator reads after, wherever both stand.
    expect(TRANSCRIPT_READ_DAYS).not.toBe(TRANSCRIPT_CONSOLE_DAYS);
    expect(text).toContain(
      `The account and supervisors ${TRANSCRIPT_READ_DAYS} days back, administrators ${TRANSCRIPT_CONSOLE_DAYS}`,
    );
    expect(text).toContain(
      `The agent account and its supervisors, ${TRANSCRIPT_READ_DAYS} days back`,
    );
    expect(text).toContain(`administrators, ${TRANSCRIPT_CONSOLE_DAYS} days back`);
    expect(text).toContain(`Notifications go after ${NOTIFICATIONS_KEPT_DAYS} days`);
    expect(text).toContain(`an expired one ${ENDED_TOKEN_DAYS} days more`);
    expect(text).toContain(`up to ${MAX_SAID_BEFORE} messages before it`);
    expect(text).toContain(`It is done ${ERASURE_WAIT_DAYS} days after they set it`);
    expect(text).toContain(`after ${WORKSPACE_CLOSED_DAYS} days`);
    expect(text).toContain(`it goes after ${INVITATION_KEPT_DAYS} days`);
  });

  it("writes no figure into the words of either language: each says every one as it is given", () => {
    // A figure in digits, or a measure in words: "fifteen minutes", "a month after", "이틀 동안".
    const NUMBER = "one|two|three|four|five|six|seven|eight|nine|ten|\\w+teen|\\w+ty|hundred|half";
    const MEASURED: readonly (readonly [LanguagePack, RegExp, readonly string[]])[] = [
      [
        ENGLISH,
        new RegExp(
          `\\d|\\b(?:(?:${NUMBER}|an?|few) (?:second|minute|hour|day|week|month|year)|(?:${NUMBER}) (?:message|character|other|writer|people))`,
          "i",
        ),
        // What is counted by the day, and no time that something is kept for.
        ["counted by day"],
      ],
      [
        KOREAN,
        /\d|(?:^|[^가-힣])(?:(?:한|두|세|네|다섯|여섯|열|열두|스무|서른) ?(?:시간|주|달|개월|명|개)|[일이삼사오육칠팔구십백]+ ?(?:초|분|일|주|개월|년|명|개))(?:[^가-힣]|동안|뒤|까지|이내|간|이|을|를)|하루|이틀|사흘|나흘|닷새|열흘|보름/,
        ["메시지의 하루 집계"],
      ],
    ];
    for (const [pack, measured, byTheDay] of MEASURED) {
      const sayings = sayingsOf(pack);
      expect(sayings.length).toBeGreaterThan(150);
      const whole = sayings.map(([, said]) => said).join("\n");
      for (const phrase of byTheDay) {
        expect(whole).toContain(phrase);
      }
      for (const [name, figure] of Object.entries(GIVEN)) {
        expect(whole, `${pack.tag}: ${name}`).toContain(String(figure));
      }
      const written = sayings
        .map(([at, said]) => [at, said.replace(/70[1-8]/g, "")] as const)
        .filter(([, said]) =>
          measured.test(byTheDay.reduce((left, phrase) => left.replace(phrase, ""), said)),
        );
      expect(written).toEqual([]);
    }
    // What such words look like, held to the same rule.
    const [english, korean] = MEASURED.map(([, measured]) => measured);
    for (const said of [
      "fifteen minutes at the most",
      "For two days after",
      "until a month after",
    ]) {
      expect(english?.test(said), said).toBe(true);
    }
    for (const said of ["길어야 15분 보관", "지운 뒤 이틀 동안은", "초대가 끝나고 한 달 뒤까지"]) {
      expect(korean?.test(said), said).toBe(true);
    }
  });

  it("says that a browser signs a person in, and the command an agent account alone", () => {
    const mine = words.person.rows(GIVEN).find((row) => row.name === "Your sign-ins");
    expect(mine?.things).toContain("Browser");
    expect(mine?.things.join()).not.toContain("command");
    const its = words.agent.rows(GIVEN).find((row) => row.name === "Its sign-ins");
    expect(its?.things).toContain("Where its command is signed in");
    // Every cookie there is, that of connecting the directory too, which is no sign-in.
    const cookies = words.person.rows(GIVEN).find((row) => row.name === "Cookies");
    expect(cookies?.things.join()).toContain("connect the workspace's directory");
    const korean = KOREAN.messages.kept.person.rows(GIVEN).find((row) => row.name === "쿠키");
    expect(korean?.things.join()).toContain(
      "로그인하거나 워크스페이스의 디렉터리를 연결하는 동안에만",
    );
  });

  it("is a page to look something up in: a thing is a few words, and a sentence the exception", () => {
    // How long the longest of each may be, in either language: about a line of the page for a
    // thing, and two for a note under a row and for an answer.
    const AT_MOST = { en: { thing: 100, line: 180 }, ko: { thing: 60, line: 110 } } as const;
    for (const pack of PACKS) {
      const most = AT_MOST[pack.tag as keyof typeof AT_MOST];
      const { removal, outside, operated } = pack.messages.kept;
      const rows = Object.values(rowsOf(pack)).flat();
      const lists = [removal.lists, outside.lists].flatMap((three) => Object.values(three));
      const things = [...rows, ...lists].flatMap((one) => one.things);
      expect(things.filter((thing) => thing.length > most.thing)).toEqual([]);
      // No thing is a sentence, which a full stop at its end says.
      expect(things.filter((thing) => /[.!?]$/.test(thing))).toEqual([]);
      const lines = sayingsOf(pack).filter(
        // Of a workspace that is closed there is more to say, to whoever is in one of several.
        ([, said]) => !operated.rows(GIVEN).some((row) => row.note === said),
      );
      expect(lines.filter(([, said]) => said.length > most.line)).toEqual([]);
    }
  });

  it("says what an operator sees and reaches where the workspace is one of several, and there alone", () => {
    for (const pack of PACKS) {
      const { operated } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept operated />);
      expect(count(html, '<section class="sc-panel"')).toBe(7);
      for (const row of operated.rows(KEPT_FIGURES)) {
        expect(html).toContain(`<dt class="sc-name">${row.name}</dt>`);
      }
      expect(html).toContain(`>${operated.title}</a>`);
      expect(textOf(drawnIn(pack, <WhatIsKept operated={false} />))).not.toContain(operated.title);
    }
  });

  it("adds the installation's own contact and policy at the top where it says any, as text and a link over https", () => {
    const html = drawn(
      <WhatIsKept contact="privacy@acme.example" policyLink="https://acme.example/privacy" />,
    );
    expect(html).toContain('<dt class="sc-name">Contact</dt><dd>privacy@acme.example</dd>');
    expect(html).toContain(
      '<dt class="sc-name">Policy</dt><dd><a href="https://acme.example/privacy" target="_blank" rel="noopener noreferrer">https://acme.example/privacy</a></dd>',
    );
    expect(html.indexOf(">Policy<")).toBeLessThan(html.indexOf(`>${words.person.title}</h2>`));
    // A contact alone, with no policy; and an address that is not one over https is no link and no row.
    const alone = drawn(<WhatIsKept contact="<b>Dana</b>" policyLink="javascript:alert(1)" />);
    expect(alone).toContain('<dt class="sc-name">Contact</dt><dd>&lt;b&gt;Dana&lt;/b&gt;</dd>');
    expect(alone).not.toContain(">Policy</dt>");
    expect(alone).not.toContain("javascript:");
    const neither = drawn(<WhatIsKept contact={null} policyLink={null} />);
    expect(neither).not.toContain(">Contact</dt>");
    expect(neither).not.toContain(">Policy</dt>");
  });

  it("sends someone outside to the contact where there is one, and else to whoever is nearest", () => {
    for (const pack of PACKS) {
      const { ask, askNobodyNamed } = pack.messages.kept.outside.removal;
      const named = drawnIn(pack, <WhatIsKept contact="privacy@acme.example" />);
      expect(named).toContain(ask);
      expect(named).not.toContain(askNobodyNamed);
      const nobody = drawnIn(pack, <WhatIsKept />);
      expect(nobody).toContain(askNobodyNamed);
      expect(nobody).not.toContain(ask);
    }
  });

  it("draws every row a pack has under its name, with every thing of it and what stands beside it", () => {
    for (const pack of PACKS) {
      const { person, agent, readers, outside } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept />);
      const text = textOf(html);
      const groups = [person.rows(KEPT_FIGURES), agent.rows(KEPT_FIGURES), readers.rows];
      const rows = [...groups.flat(), ...outside.rows(KEPT_FIGURES)];
      for (const row of rows) {
        expect(html, row.name).toContain(`<dt class="sc-name">${row.name}</dt>`);
        for (const said of [...row.things, row.beside, row.note]) {
          expect(text, row.name).toContain(textOf(drawn(said)));
        }
      }
      // Rows, the answers at the top, the three steps of a removal and that of someone outside.
      expect(count(html, "<dt ")).toBe(rows.length + 5 + 3 + 1);
      expect(html).not.toContain("<dd></dd>");
      // What stands beside a row has its heading over the column and, on a phone, in the row.
      for (const [rowsWithIt, heading] of [
        [person.rows(KEPT_FIGURES), pack.messages.kept.lasts],
        [agent.rows(KEPT_FIGURES), pack.messages.kept.readBy],
      ] as const) {
        expect(rowsWithIt.every((row) => row.beside !== undefined)).toBe(true);
        expect(count(html, `<span class="sc-kept-label sc-eyebrow">${heading}</span>`)).toBe(
          rowsWithIt.length,
        );
      }
    }
  });

  it("shows whoever reads it before signing in the way to the sign-in page, by the workspace's name, above the title", () => {
    const html = drawn(<WhatIsKept signIn={{ href: "/", workspace: "Acme <Labs>" }} />);
    const way = `<p class="sc-doc-crumbs"><a href="/">${words.signIn("Acme &lt;Labs&gt;")}</a></p>`;
    expect(html).toContain(way);
    expect(html.indexOf(way)).toBeLessThan(html.indexOf('<h1 class="sc-page-title">'));
    expect(drawnIn(KOREAN, <WhatIsKept signIn={{ href: "/", workspace: "Acme" }} />)).toContain(
      `<a href="/">${KOREAN.messages.kept.signIn("Acme")}</a>`,
    );
    // A member has the console's pages around this one, and no such line.
    expect(drawn(<WhatIsKept />)).not.toContain("sc-doc-crumbs");
  });

  it("says in Korean what it says in English, row for row and thing for thing", () => {
    const shapeOf = (pack: LanguagePack) =>
      Object.entries(rowsOf(pack)).map(([group, rows]) => [
        group,
        rows.map((row) => [row.things.length, row.beside !== undefined, row.note !== undefined]),
      ]);
    expect(shapeOf(KOREAN)).toEqual(shapeOf(ENGLISH));
    const fatesOf = (pack: LanguagePack) =>
      [pack.messages.kept.removal.lists, pack.messages.kept.outside.lists].flatMap((three) =>
        Object.entries(three).map(([fate, list]) => [fate, list.things.length]),
      );
    expect(fatesOf(KOREAN)).toEqual(fatesOf(ENGLISH));
  });
});
