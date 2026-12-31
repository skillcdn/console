import { describe, expect, it } from "vitest";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import {
  ERASURE_WAIT_DAYS,
  INVITATION_KEPT_DAYS,
  MAX_OUTSIDERS_KEPT,
  MAX_SAID_BEFORE,
  REMOVED_WRITER_DAYS,
  TRANSCRIPT_CONSOLE_DAYS,
  TRANSCRIPT_READ_DAYS,
  WORKSPACE_CLOSED_DAYS,
} from "../limits.js";
import { NOTIFICATIONS_KEPT_DAYS } from "../notifications.js";
import { LINK_FAILED_HOURS, LINK_KEPT_MINUTES } from "../product-sign-in.js";
import { count, drawn, drawnIn, textOf } from "../testing/drawing.js";
import { WhatIsKept } from "./what-is-kept.js";

describe("the page of what the console keeps (ADR-0347)", () => {
  const words = ENGLISH.messages.kept;

  it("says what is kept of a person and of an agent account, who reads it, for how long and how it is removed", () => {
    const html = drawn(<WhatIsKept />);
    for (const title of [
      words.person.title,
      words.agent.title,
      words.outside.title,
      words.readers.title,
      words.time.title,
      words.removal.title,
    ]) {
      expect(html).toContain(`<h2 class="sc-section-title">${title}</h2>`);
    }
    // Six groups and no more: the installation says nothing of its own here.
    expect(count(html, '<section class="sc-panel"')).toBe(6);
    expect(html).not.toContain(words.own.title);
    // How it is removed names what an administrator does, and no command.
    const text = textOf(html);
    expect(text).toContain("who erases a member that was deactivated");
    // By the name the People page's button has, in each language.
    expect(text).toContain("An administrator deactivates a member");
    const { kept, people } = KOREAN.messages;
    expect(kept.removal.leaving.name).toBe(people.deactivate);
    expect(kept.removal.leaving.says).toContain(people.deactivate);
    expect(html).not.toContain("<code");
    expect(text).not.toMatch(/console (person|people|member)/);
  });

  it("reads its figures from where the code keeps them, never from the words", () => {
    const text = textOf(drawn(<WhatIsKept operated />));
    expect(text).toContain(
      `The account and whoever supervises it read the last ${TRANSCRIPT_READ_DAYS} days of it, and an administrator the last ${TRANSCRIPT_CONSOLE_DAYS}.`,
    );
    expect(text).toContain(`Your notifications are removed after ${NOTIFICATIONS_KEPT_DAYS} days.`);
    // To someone outside, each figure where it belongs: the days a supervisor reads first, those
    // an administrator reads after, and how many messages of before it a wake carries.
    expect(TRANSCRIPT_READ_DAYS).not.toBe(TRANSCRIPT_CONSOLE_DAYS);
    expect(text).toContain(
      `whoever supervises it reads the last ${TRANSCRIPT_READ_DAYS} days of its transcript and an administrator the last ${TRANSCRIPT_CONSOLE_DAYS}.`,
    );
    expect(text).toContain(`With a message go up to ${MAX_SAID_BEFORE} written before it`);
    // And of what goes by itself, each with the figure that its removal goes by.
    expect(text).toContain(`you are signing in, ${LINK_KEPT_MINUTES} minutes at the most`);
    expect(text).toContain(`what went wrong, for ${LINK_FAILED_HOURS} hours after`);
    expect(text).toContain(`until ${MAX_OUTSIDERS_KEPT} others have written to it after you`);
    expect(text).toContain(`For ${REMOVED_WRITER_DAYS} days after, a mark`);
    expect(text).toContain(`it goes ${INVITATION_KEPT_DAYS} days after the link`);
    expect(text).toContain(`has been closed for ${WORKSPACE_CLOSED_DAYS} days`);
    expect(text).toContain(`It begins ${ERASURE_WAIT_DAYS} days after they set it`);
  });

  it("says that a browser signs a person in, and the command an agent account alone", () => {
    const { person, agent } = words;
    const mine = person.rows.find((row) => row.name === "Your sign-ins")?.says;
    expect(mine).toContain("For each browser you sign in with");
    expect(mine).not.toContain("command");
    // Every cookie the row stands for, that of connecting the directory too, which is no sign-in.
    expect(mine).toContain("while you are signing in or connecting the workspace's directory");
    const korean = KOREAN.messages.kept.person.rows.find((row) => row.name === "내 로그인")?.says;
    expect(korean).toContain("로그인하거나 워크스페이스의 디렉터리를 연결하는 동안에만");
    const agents = person.rows.find((row) => row.name === "Your agents")?.says;
    expect(agents).not.toContain("signed in as you");
    expect(agent.signIns.says).toContain("Where its command is signed in");
  });

  it("writes no figure into a sentence of either language: each takes it as it is given", () => {
    const GIVEN = [701, 702] as const;
    /** Every sentence under a part of the words, by its path, with figures no sentence has of its own. */
    const sentencesOf = (part: unknown, at = "kept"): readonly (readonly [string, string])[] => {
      if (typeof part === "string") {
        return [[at, part]];
      }
      if (typeof part === "function") {
        const said = String(part(...GIVEN));
        for (const figure of GIVEN.slice(0, part.length)) {
          expect(said, at).toContain(String(figure));
        }
        return [[at, said.replace(/70[12]/g, "")]];
      }
      return typeof part === "object" && part !== null
        ? Object.entries(part).flatMap(([name, value]) => sentencesOf(value, `${at}.${name}`))
        : [];
    };
    // A figure in digits, or a measure in words: "fifteen minutes", "a month after", "이틀 동안".
    const NUMBER = "one|two|three|four|five|six|seven|eight|nine|ten|\\w+teen|\\w+ty|hundred|half";
    const MEASURED: readonly (readonly [typeof ENGLISH, RegExp, readonly string[]])[] = [
      [
        ENGLISH,
        new RegExp(
          `\\d|\\b(?:(?:${NUMBER}|an?|few) (?:second|minute|hour|day|week|month|year)|(?:${NUMBER}) (?:message|character|other|writer|people))`,
          "i",
        ),
        // What is counted by the day, and no time that something is kept for.
        ["a day's count", "wrote most in a day"],
      ],
      [
        KOREAN,
        /\d|(?:^|[^가-힣])(?:(?:한|두|세|네|다섯|여섯|열|열두|스무|서른) ?(?:시간|주|달|개월|명|개)|[일이삼사오육칠팔구십백]+ ?(?:초|분|일|주|개월|년|명|개))(?:[^가-힣]|동안|뒤|까지|이내|간|이|을|를)|하루|이틀|사흘|나흘|닷새|열흘|보름/,
        ["메시지의 하루 집계", "하루 동안 메시지를 가장 많이 보낸"],
      ],
    ];
    for (const [pack, measured, byTheDay] of MEASURED) {
      const sentences = sentencesOf(pack.messages.kept);
      expect(sentences.length).toBeGreaterThan(50);
      const whole = sentences.map(([, said]) => said).join("\n");
      for (const phrase of byTheDay) {
        expect(whole).toContain(phrase);
      }
      const written = sentences.filter(([, said]) =>
        measured.test(byTheDay.reduce((left, phrase) => left.replace(phrase, ""), said)),
      );
      expect(written).toEqual([]);
    }
    // What the words were before, held to the same rule.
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

  it("says what an operator sees and reaches where the workspace is one of several, and there alone", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const { operated } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept operated />);
      expect(count(html, '<section class="sc-panel"')).toBe(7);
      const text = textOf(html);
      for (const row of [...operated.rows, operated.closed, operated.invited]) {
        expect(text).toContain(row.name);
      }
      expect(textOf(drawnIn(pack, <WhatIsKept operated={false} />))).not.toContain(operated.title);
    }
  });

  it("adds the installation's own contact and policy where it says any, as text and a link over https", () => {
    const html = drawn(
      <WhatIsKept contact="privacy@acme.example" policyLink="https://acme.example/privacy" />,
    );
    expect(count(html, '<section class="sc-panel"')).toBe(7);
    expect(html).toContain(`<h2 class="sc-section-title">${words.own.title}</h2>`);
    expect(html).toContain("<dt>Contact</dt><dd>privacy@acme.example</dd>");
    expect(html).toContain(
      '<dt>Policy</dt><dd><a href="https://acme.example/privacy" target="_blank" rel="noopener noreferrer">https://acme.example/privacy</a></dd>',
    );
    // A contact alone, with no policy; and an address that is not one over https is no link and no row.
    const alone = drawn(<WhatIsKept contact="<b>Dana</b>" policyLink="javascript:alert(1)" />);
    expect(alone).toContain("<dt>Contact</dt><dd>&lt;b&gt;Dana&lt;/b&gt;</dd>");
    expect(alone).not.toContain("<dt>Policy</dt>");
    expect(alone).not.toContain("javascript:");
    expect(drawn(<WhatIsKept contact={null} policyLink={null} />)).not.toContain(words.own.title);
  });

  it("draws every row the pack has, each once under its name, in both languages", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const { person, agent, outside, readers, time, removal } = pack.messages.kept;
      const names = [
        ...[...person.rows, person.links, person.log].map((row) => row.name),
        ...[
          agent.account,
          agent.standing,
          agent.setup,
          agent.machine,
          agent.hosted,
          agent.signIns,
          agent.elsewhere,
          agent.transcript,
          agent.secrets,
        ].map((row) => row.name),
        ...[
          outside.who,
          outside.kept,
          outside.beside,
          outside.goes,
          outside.readers,
          outside.time,
          outside.removal,
        ].map((row) => row.name),
        ...readers.rows.map((row) => row.name),
        ...[time.board, time.notifications, time.signIns, time.transcripts, time.log].map(
          (row) => row.name,
        ),
        ...[removal.leaving, removal.erased].map((row) => row.name),
      ];
      const html = drawnIn(pack, <WhatIsKept />);
      expect(count(html, "<dt>")).toBe(names.length);
      // A name may stand in two groups, as the log does: what is kept in it, and for how long.
      for (const name of new Set(names)) {
        expect(count(html, `<dt>${name}</dt>`), name).toBe(
          names.filter((other) => other === name).length,
        );
      }
      // A row is a sentence or two, never left empty.
      expect(html).not.toContain("<dd></dd>");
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

  it("is said in Korean too, group for group", () => {
    const korean = KOREAN.messages.kept;
    const html = drawnIn(KOREAN, <WhatIsKept contact="privacy@acme.example" />);
    expect(html).toContain(`<h1 class="sc-page-title">${korean.title}</h1>`);
    expect(count(html, '<section class="sc-panel"')).toBe(7);
    expect(korean.person.rows).toHaveLength(words.person.rows.length);
    expect(korean.readers.rows).toHaveLength(words.readers.rows.length);
  });
});
