import { describe, expect, it } from "vitest";
import type { RestToken } from "../api.js";
import { drawn, nothing } from "../testing/drawing.js";
import { idOf } from "../testing/fixtures.js";
import { NewToken, TokenForm, TokenList } from "./tokens.js";

describe("tokens", () => {
  const token: RestToken = {
    id: idOf(30),
    name: "Claude Code <on> the laptop",
    createdAt: "2026-10-09T10:00:00.000Z",
    expiresAt: "2027-01-07T10:00:00.000Z",
    lastUsedAt: null,
    client: null,
  };

  it("lists what a person holds, as text, with the way to remove each when there is one", () => {
    const html = drawn(
      <TokenList
        tokens={[
          token,
          {
            ...token,
            id: idOf(31),
            name: "ci",
            lastUsedAt: "2026-10-09T12:00:00.000Z",
            client: "0.1.18",
          },
          {
            ...token,
            id: idOf(32),
            name: "forever",
            expiresAt: null,
            client: "0.0.9",
          },
        ]}
        consoleVersion="0.1.18"
        onRevoke={nothing}
      />,
    );
    expect(html).toContain("Claude Code &lt;on&gt; the laptop");
    expect(html).toContain("Not active yet");
    expect(html).toContain("Last active");
    expect(html).toContain("Good until");
    expect(html).toContain("Does not expire");
    // Which version of the command each agent runs, and whether the console still takes it.
    expect(html).toContain("console 0.1.18");
    // Of an older line, the console no longer takes it; within the line it would be behind (ADR-0038).
    expect(html).toContain("console 0.0.9");
    expect(html).toContain("must be updated");
    expect(html.split("must be updated")).toHaveLength(2);
    expect(html.match(/>Disconnect</g)).toHaveLength(3);
    const readOnly = drawn(<TokenList tokens={[token]} />);
    expect(readOnly).not.toContain("Disconnect");
    expect(drawn(<TokenList tokens={[]} empty={<p>none</p>} />)).toBe("<p>none</p>");
  });

  it("asks for a name and a span, and shows a new token's secret this once", () => {
    const form = drawn(<TokenForm onSubmit={nothing} />);
    expect(form).toContain("Name");
    expect(form).toContain("90 days");
    expect(form).toContain("Does not expire");
    expect(form).toContain("Make the token");
    // Where the organization requires an expiry, the form offers no more than it allows.
    const bounded = drawn(<TokenForm daysAtMost={45} onSubmit={nothing} />);
    expect(bounded).toContain("30 days");
    expect(bounded).toContain("45 days");
    expect(bounded).not.toContain("90 days");
    expect(bounded).not.toContain("Does not expire");
    const made = drawn(<NewToken token={token} secret="cns_t_example-secret" onDone={nothing} />);
    expect(made).toContain('<code class="sc-secret-value">cns_t_example-secret</code>');
    expect(made).toContain("shown this once");
    expect(made).toContain("Copy");
    expect(made).toContain("good until");
    const forever = drawn(
      <NewToken token={{ ...token, expiresAt: null }} secret="cns_t_x" onDone={nothing} />,
    );
    expect(forever).toContain("It does not expire");
  });
});
