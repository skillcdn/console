import { describe, expect, it } from "vitest";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { MAX_SAID_BEFORE, TRANSCRIPT_CONSOLE_DAYS, TRANSCRIPT_READ_DAYS } from "../limits.js";
import { NOTIFICATIONS_KEPT_DAYS } from "../notifications.js";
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
    expect(text).toContain("who erases a member that was taken out");
    expect(html).not.toContain("<code");
    expect(text).not.toMatch(/console (person|people|member)/);
  });

  it("reads its figures from where the code keeps them, never from the words", () => {
    const text = textOf(drawn(<WhatIsKept />));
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
    // No figure is written into a sentence of either language: each takes it as it is given.
    for (const pack of [ENGLISH, KOREAN]) {
      const { agent, outside, time } = pack.messages.kept;
      expect(agent.transcript.says(3, 11)).toMatch(/3.*11/);
      expect(outside.readers.says(3, 11)).toMatch(/3.*11/);
      expect(outside.kept.says(23)).toContain("23");
      expect(time.notifications.says(17)).toContain("17");
    }
  });

  it("says what an operator sees and reaches where the workspace is one of several, and there alone", () => {
    for (const pack of [ENGLISH, KOREAN]) {
      const { operated } = pack.messages.kept;
      const html = drawnIn(pack, <WhatIsKept operated />);
      expect(count(html, '<section class="sc-panel"')).toBe(7);
      const text = textOf(html);
      for (const row of operated.rows) {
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
        ...person.rows.map((row) => row.name),
        ...[
          agent.account,
          agent.standing,
          agent.machine,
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
        ...removal.rows.map((row) => row.name),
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
    expect(korean.removal.rows).toHaveLength(words.removal.rows.length);
  });
});
