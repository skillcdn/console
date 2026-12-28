import { describe, expect, it } from "vitest";
import { ENGLISH, KOREAN } from "../i18n/index.js";
import { TRANSCRIPT_CONSOLE_DAYS, TRANSCRIPT_READ_DAYS } from "../limits.js";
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
      words.readers.title,
      words.time.title,
      words.removal.title,
    ]) {
      expect(html).toContain(`<h2 class="sc-section-title">${title}</h2>`);
    }
    // Five groups and no more: the installation says nothing of its own here.
    expect(count(html, '<section class="sc-panel"')).toBe(5);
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
      `Whoever supervises the account reads the last ${TRANSCRIPT_READ_DAYS} days of it, and an administrator the last ${TRANSCRIPT_CONSOLE_DAYS}.`,
    );
    expect(text).toContain(`Your notifications are removed after ${NOTIFICATIONS_KEPT_DAYS} days.`);
    // No figure is written into a sentence of either language: each takes it as it is given.
    for (const pack of [ENGLISH, KOREAN]) {
      const { agent, time } = pack.messages.kept;
      expect(agent.transcript.says(3, 11)).toMatch(/3.*11/);
      expect(time.notifications.says(17)).toContain("17");
    }
  });

  it("adds the installation's own contact and policy where it says any, as text and a link over https", () => {
    const html = drawn(
      <WhatIsKept contact="privacy@acme.example" policyLink="https://acme.example/privacy" />,
    );
    expect(count(html, '<section class="sc-panel"')).toBe(6);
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

  it("is said in Korean too, group for group", () => {
    const korean = KOREAN.messages.kept;
    const html = drawnIn(KOREAN, <WhatIsKept contact="privacy@acme.example" />);
    expect(html).toContain(`<h1 class="sc-page-title">${korean.title}</h1>`);
    expect(count(html, '<section class="sc-panel"')).toBe(6);
    expect(korean.person.rows).toHaveLength(words.person.rows.length);
    expect(korean.readers.rows).toHaveLength(words.readers.rows.length);
    expect(korean.removal.rows).toHaveLength(words.removal.rows.length);
  });
});
