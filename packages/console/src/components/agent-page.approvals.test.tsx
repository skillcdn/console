import { describe, expect, it } from "vitest";
import type { RestAgentSecret, RestAgentSecretApproval } from "../api.js";
import { KOREAN } from "../i18n/index.js";
import type { SecretApprovalAsked } from "../router.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, HEARD, idOf } from "../testing/fixtures.js";
import {
  AgentApproval,
  AgentApprovalList,
  AgentSecretAccessList,
  approvalStanding,
} from "./agent-page.js";

// What an agent account's link asks its supervisor to approve, and the list of what they did
// (ADR-0331): two addresses to be read, so each stands whole, and nothing else of the link does.

const ASKED: SecretApprovalAsked = {
  name: "site.password",
  host: "id.example.com",
  within: "store.example.com",
};
const secret = (over: Partial<RestAgentSecret> = {}): RestAgentSecret => ({
  name: "site.password",
  setAt: HEARD,
  seeded: false,
  expiresOn: null,
  host: null,
  ...over,
});
const approval = (over: Partial<RestAgentSecretApproval> = {}): RestAgentSecretApproval => ({
  ...ASKED,
  id: idOf(1),
  by: ALICE,
  agent: null,
  at: HEARD,
  ...over,
});
const page = (over: Partial<Parameters<typeof AgentApproval>[0]> = {}) => (
  <AgentApproval
    account="Mira"
    asked={ASKED}
    secrets={[secret()]}
    approvals={[]}
    onApprove={nothing}
    {...over}
  />
);

describe("a sign-in to approve (ADR-0331)", () => {
  it("asks, and says of the account's wish nothing: who wrote the link stands first, then the addresses, then what it approves", () => {
    const seen = drawn(page());
    // Anybody who knows a handle and a name writes such a link, so nothing here says it is Mira's.
    expect(seen).not.toContain("wants to");
    const said = [
      ">Approve a sign-in at store.example.com for Mira?</h2>",
      "The console cannot tell who wrote this link. Approve only when Mira sent it to you.",
      // Nor does the console know which page shows what: the link says so.
      "According to the link, this site shows a sign-in box from id.example.com. Once approved, Mira types the secret site.password into it.",
      "Approve only when both addresses are right.",
      ">Approve</button>",
      "It holds for every page of this site, for a new value of the secret too, until you revoke it in the list below.",
    ];
    const places = said.map((words) => seen.indexOf(words));
    expect(
      places.every((place) => place !== -1),
      JSON.stringify(places),
    ).toBe(true);
    expect([...places].sort((a, b) => a - b)).toEqual(places);
    expect(seen).toContain(
      '<button type="button" class="sc-button sc-button-primary">Approve</button>',
    );
    expect(drawn(page({ busy: true }))).toContain('<button disabled="" type="button"');
    const korean = drawnIn(KOREAN, page({ account: "미라" }));
    expect(korean).toContain("미라 계정이 store.example.com에 로그인하도록 승인할까요?");
    expect(korean).toContain(
      "이 링크를 누가 만들었는지 콘솔은 알 수 없습니다. 미라가 직접 보낸 링크일 때만 승인하세요.",
    );
    expect(korean).toContain(
      "링크에 적힌 대로라면 이 사이트에서는 id.example.com의 로그인 창이 뜹니다. 승인하면 미라가 그 창에 시크릿 site.password를 입력합니다.",
    );
    expect(korean).toContain(
      "이 사이트의 모든 페이지에 적용되고, 시크릿 값을 바꿔도 유지됩니다. 아래 목록에서 언제든 회수할 수 있습니다.",
    );
    expect(korean).toContain(">승인</button>");
  });

  it("has no button for what cannot be approved, and says why", () => {
    for (const [seen, words] of [
      [page({ asked: "unread" }), "This link is not right. Ask Mira for a new one."],
      [page({ secrets: [] }), "Mira keeps no secret named site.password."],
      [
        page({ secrets: [secret({ host: "id.example.org" })] }),
        "The secret site.password is for id.example.org. Ask Mira for a new link.",
      ],
      [page({ approvals: [approval()] }), "This sign-in has already been approved."],
      [
        page({ approvals: [approval()], justNow: true }),
        "Approved. Mira can now sign in at store.example.com.",
      ],
    ] as const) {
      const html = drawn(seen);
      expect(html).toContain(words);
      expect(html, words).not.toContain("<button");
    }
    expect(drawnIn(KOREAN, page({ account: "미라", secrets: [] }))).toContain(
      "미라에게 시크릿 site.password가 없습니다.",
    );
  });

  it("tells one asked for from one that is approved by all three: the secret and both hosts", () => {
    const standing = (over: Partial<RestAgentSecretApproval>) =>
      approvalStanding(ASKED, [secret()], [approval(over)]);
    expect(standing({})).toBe("already");
    expect(standing({ name: "other.password" })).toBe("asked");
    expect(standing({ host: "login.example.com" })).toBe("asked");
    expect(standing({ within: "shop.example.com" })).toBe("asked");
    // A secret that belongs to the sign-in's host is asked for as one that belongs to none yet is.
    expect(approvalStanding(ASKED, [secret({ host: ASKED.host })], [])).toBe("asked");
    expect(approvalStanding(ASKED, [secret({ host: "id.example.org" })], [approval()])).toBe(
      "elsewhere",
    );
    expect(approvalStanding(ASKED, [secret({ name: "other" })], [approval()])).toBe("missing");
  });

  it("lists what was approved with both addresses, by whom and through which agent, each with the way to take it back", () => {
    const seen = drawn(
      <AgentApprovalList
        approvals={[
          approval(),
          approval({
            id: idOf(2),
            within: "shop.example",
            by: null,
            agent: "claude-code on mac-mini",
          }),
        ]}
        onRevoke={nothing}
      />,
    );
    expect(seen).toContain('aria-label="Approved sign-ins"');
    expect(seen).toContain('<span class="sc-name">store.example.com</span>');
    expect(seen).toContain("Sign-in box from id.example.com");
    expect(seen).toContain("site.password");
    expect(seen).toContain("Someone who is gone");
    expect(seen).toContain("as claude-code");
    expect(seen.match(/>Revoke<\/button>/g)).toHaveLength(2);
    const none = drawn(<AgentApprovalList approvals={[]} onRevoke={nothing} />);
    expect(none).toContain("No sign-in has been approved yet.");
    expect(none).not.toContain("<button");
    expect(
      drawnIn(KOREAN, <AgentApprovalList approvals={[approval()]} onRevoke={nothing} />),
    ).toContain("id.example.com의 로그인 창");
  });

  it("is a line of the account's record, approved and taken back, with both addresses", () => {
    const line = {
      id: 7,
      name: "site.password",
      by: ALICE,
      agent: null,
      seeded: true,
      host: "id.example.com",
      within: "store.example.com",
      place: null,
      to: null,
      at: HEARD,
    };
    const seen = drawn(
      <AgentSecretAccessList
        accesses={[
          { ...line, action: "revoked" },
          { ...line, id: 6, action: "approved" },
          { ...line, id: 5, action: "set", host: null, within: null },
        ]}
      />,
    );
    expect(seen).toContain(">approved</span>");
    expect(seen).toContain(">revoked</span>");
    expect(seen.match(/store\.example\.com · Sign-in box from id\.example\.com/g)).toHaveLength(2);
  });
});
