import { describe, expect, it } from "vitest";
import type { RestConnectRequest } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import { drawer, drawn, nothing } from "../testing/drawing.js";
import { ConnectApproval, ConnectCodeForm, ConnectWords } from "./connect.js";

const NOWHERE = { address: null, country: null, region: null, city: null };

const drawConnectApproval = drawer(ConnectApproval, { onApprove: nothing, onDeny: nothing });

describe("connecting an agent", () => {
  const request: RestConnectRequest = {
    code: "ABCD-EFGH",
    agent: "Claude Code on <the> laptop",
    createdAt: "2026-10-10T10:00:00.000Z",
    expiresAt: "2026-10-10T10:10:00.000Z",
    approved: false,
    as: "agent",
    from: NOWHERE,
    command: null,
    sameAddress: null,
  };

  it("asks for the code, shows what asks with the way to approve or refuse it, and says what to tell the agent", () => {
    const form = drawn(<ConnectCodeForm onSubmit={nothing} />);
    expect(form).toContain('placeholder="ABCD-EFGH"');
    const approval = drawConnectApproval({ request, daysAtMost: 30 });
    expect(approval).toContain("Claude Code on &lt;the&gt; laptop");
    expect(approval).not.toContain("<the>");
    expect(approval).toContain("ABCD-EFGH");
    expect(approval).toContain(">Approve<");
    /** The way to say it is not theirs, which looks the same whatever asks. */
    const notMine = (html: string) => /<button[^>]*>Not mine<\/button>/.exec(html)?.[0];
    expect(notMine(approval)).toContain("sc-button-ghost");
    expect(approval).toContain('value="Claude Code on &lt;the&gt; laptop"');
    expect(approval).toContain("30 days");
    expect(approval).not.toContain("Does not expire");
    // A command that asks to be the account itself (ADR-0084): no agent to name and no token to
    // date, only whether whoever is signed in is who sits at that command.
    const itself = drawConnectApproval({ request: { ...request, as: "self" }, daysAtMost: 30 });
    expect(itself).toContain("A command asks to sign in as you");
    expect(itself).toContain("Claude Code on &lt;the&gt; laptop");
    expect(itself).toContain("ABCD-EFGH");
    expect(itself).toContain(">This is me<");
    expect(notMine(itself)).toBe(notMine(approval));
    expect(itself).not.toContain(">Approve<");
    expect(itself).not.toContain("<input");
    expect(itself).not.toContain("30 days");
    const words = drawn(<ConnectWords origin="https://console.test" />);
    expect(words).toContain(
      "npm install -g @skillcdn/console\nconsole login --url https://console.test</pre>",
    );
    // A login leaves another console the default where one was signed in to before: the line
    // that binds the folder says which it is of.
    expect(words).toContain(
      "\nconsole login --url https://console.test\nconsole use &lt;project key&gt; --url https://console.test</pre>",
    );
    expect(words).toContain("Tell your agent");
    expect(words).toContain(">Copy<");
  });

  it("says where a request came from and with what command, calm from the same address and cautious from another (ADR-0240)", () => {
    const from = { address: "203.0.113.7", country: "KR", region: "Seoul", city: "<i>Seoul</i>" };
    const told = { ...request, from, command: { version: "0.7.0", platform: "Linux" } };
    const same = drawConnectApproval({ request: { ...told, sameAddress: true } });
    expect(same).toContain(
      "It asked from: <strong>&lt;i&gt;Seoul&lt;/i&gt;, Seoul, South Korea · IP 203.0.113.7</strong>",
    );
    expect(same).not.toContain("<i>");
    expect(same).toContain("Its command: <strong>console 0.7.0 on Linux</strong>");
    expect(same).toContain("It asked from the address you are on now.");
    expect(same).not.toContain("another address");
    const other = drawConnectApproval({ request: { ...told, as: "self", sameAddress: false } });
    expect(other).toContain("It asked from another address than yours");
    expect(other).toContain('role="alert"');
    expect(other).toContain("remote server or a container");
    expect(other).not.toContain("the address you are on now");
    expect(other).toContain("Its command: <strong>console 0.7.0 on Linux</strong>");
    // Approved, or not known, neither line; nor anything a server before 0.7.0 does not say.
    const approved = drawConnectApproval({
      request: { ...told, approved: true, sameAddress: false },
    });
    expect(approved).not.toContain("another address");
    const unknown = drawConnectApproval({ request: { ...told, command: null, sameAddress: null } });
    expect(unknown).not.toContain("Its command");
    expect(unknown).not.toContain("another address");
    expect(unknown).not.toContain("the address you are on now");
    const older = drawConnectApproval({ request });
    expect(older).not.toContain("It asked from");
    expect(older).not.toContain("Its command");
    const korean = drawConnectApproval({ request: { ...told, sameAddress: false } }, KOREAN);
    expect(korean).toContain(
      "요청한 곳: <strong>대한민국 Seoul &lt;i&gt;Seoul&lt;/i&gt; · IP 203.0.113.7</strong>",
    );
    expect(korean).toContain("명령: <strong>console 0.7.0 · Linux</strong>");
    expect(korean).toContain("내 주소와 다른 곳에서 요청했습니다");
  });
});
