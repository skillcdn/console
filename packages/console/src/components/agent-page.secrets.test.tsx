import { describe, expect, it } from "vitest";
import { isSecretName } from "../api.js";
import { KOREAN, LanguageContext } from "../i18n/index.js";
import { drawn, drawnIn, nothing } from "../testing/drawing.js";
import { ALICE, HEARD, idOf } from "../testing/fixtures.js";
import {
  AgentElsewhereList,
  AgentSecretAccessList,
  AgentSecretList,
  AgentSecretOfferForm,
  AgentSecretOfferList,
  SecretFileProblemLine,
  SecretValueInput,
  SecretValueMore,
} from "./agent-page.js";
import { wrongSoFar } from "./field.js";
import { afterRecorded, takenBy } from "./taken.js";

describe("an agent account's page (ADR-0085, ADR-0086)", () => {
  const WHEN = HEARD;

  it("lists the accounts it holds elsewhere, as words (ADR-0089)", () => {
    const seen = drawn(
      <AgentElsewhereList accounts={{ github: "acme-mira", slack: "<b>U0123</b>" }} />,
    );
    expect(seen).toContain("<dt>github</dt><dd>acme-mira</dd>");
    expect(seen).toContain("<dt>slack</dt><dd>&lt;b&gt;U0123&lt;/b&gt;</dd>");
    expect(seen).toContain("What to close when the account is taken out.");
    for (const none of [{}, undefined]) {
      expect(drawn(<AgentElsewhereList accounts={none} />)).toContain("None is recorded yet.");
    }
    // Read alone, the list takes none: no form, and nothing to take one off with.
    expect(seen).not.toContain("<form");
    expect(seen).not.toContain("<button");
  });

  it("takes an account held elsewhere from a supervisor, and takes one off (ADR-0184)", () => {
    const kept = drawn(
      <AgentElsewhereList
        accounts={{ github: "acme-mira", slack: "U0123" }}
        onRecord={nothing}
        onRemove={nothing}
      />,
    );
    // Each one with the way to take it off, the name still the fact's value.
    expect(kept).toContain(
      '<dt>github</dt><dd><span class="sc-agent-elsewhere-name">acme-mira</span><button type="button" class="sc-button sc-button-ghost sc-button-sm">Remove</button></dd>',
    );
    expect(kept.match(/>Remove</g)).toHaveLength(2);
    // The service and the name there in one row, and nothing to add until both are said.
    expect(kept).toContain(
      '<form class="sc-agent-elsewhere-form" aria-label="Add an account elsewhere">',
    );
    expect(kept).toContain('aria-label="Service" placeholder="Service"');
    expect(kept).toContain('aria-label="Name there" placeholder="Name there"');
    expect(kept).toContain('maxLength="200"');
    expect(kept).toContain(
      '<button disabled="" type="submit" class="sc-button sc-button-secondary">Add</button>',
    );
    expect(kept).toContain("as it or a supervisor recorded them");
    // With none yet, the form stands under the line that says so.
    const none = drawn(<AgentElsewhereList accounts={{}} onRecord={nothing} onRemove={nothing} />);
    expect(none).toContain("None is recorded yet.");
    expect(none).toContain("sc-agent-elsewhere-form");
    const korean = drawnIn(
      KOREAN,
      <AgentElsewhereList
        accounts={{ github: "acme-mira" }}
        onRecord={nothing}
        onRemove={nothing}
      />,
    );
    expect(korean).toContain('aria-label="서비스"');
    expect(korean).toContain(">삭제</button>");
    expect(korean).toContain(">추가</button>");
  });

  it("keeps what was typed of an account held elsewhere until the console took it", async () => {
    // Whoever records says whether the console took it, as whoever tells does: a refusal, one
    // account too many say, or a request that failed leaves both fields as they were typed.
    for (const refused of [Promise.resolve(false), Promise.reject(new Error("refused"))]) {
      const taken = await takenBy(refused);
      expect(afterRecorded("github", "github", taken)).toBe("github");
      expect(afterRecorded("acme-mira", "acme-mira", taken)).toBe("acme-mira");
    }
    // Taken, a field holds nothing of what was sent, whatever stood round it.
    expect(afterRecorded(" acme-mira ", "acme-mira", await takenBy(Promise.resolve(true)))).toBe(
      "",
    );
    expect(afterRecorded("github", "github", await takenBy(undefined))).toBe("");
    // What was typed while the console was asked is another account's, and stays.
    expect(afterRecorded("gitlab", "github", true)).toBe("gitlab");
  });

  it("lists its secrets by name, with the way to seed one, and never a value", () => {
    const seen = drawn(
      <AgentSecretList
        secrets={[
          { name: "git.token", setAt: WHEN, seeded: false, expiresOn: "2027-11-10", host: null },
          { name: "mail.password", setAt: WHEN, seeded: true, expiresOn: null, host: null },
        ]}
        onSeed={nothing}
        onRemove={nothing}
      />,
    );
    expect(seen).toContain("<code>git.token</code>");
    expect(seen).toContain("ends on 2027-11-10");
    expect(seen).toContain("seeded by a supervisor");
    expect(seen).toContain('type="password"');
    expect(seen).toContain("only the account reads it back");
    expect(seen.match(/>Remove</g)).toHaveLength(2);
    // A name is held to what the console takes, as the form of an offer holds it.
    expect(seen).toContain('maxLength="64"');
    // With no name and no value, there is nothing to seed yet.
    expect(seen).toContain(
      '<button disabled="" type="submit" class="sc-button sc-button-secondary">Seed</button>',
    );
  });

  describe("the record of its secret store (ADR-0087)", () => {
    const account = { ...ALICE, id: idOf("c1"), name: "Mira" };
    const lines = [
      {
        id: 3,
        name: "git.token",
        action: "read" as const,
        by: account,
        agent: null,
        seeded: false,
        host: null,
        within: null,
        place: null,
        to: null,
        at: WHEN,
      },
      {
        id: 2,
        name: "git.token",
        action: "set" as const,
        by: ALICE,
        agent: "claude-code on mac-mini",
        seeded: true,
        host: null,
        within: null,
        place: null,
        to: null,
        at: WHEN,
      },
      {
        id: 1,
        name: "<b>old</b>",
        action: "removed" as const,
        by: null,
        agent: null,
        seeded: true,
        host: null,
        within: null,
        place: null,
        to: null,
        at: WHEN,
      },
    ];
    // How many are left, as the console counts them (ADR-0275), and how many a press reads.
    const more = drawn(<AgentSecretAccessList accesses={lines} more rest={64} onMore={nothing} />);

    it("lists the record of its secret store: what was done to which secret, by whom, never a value (ADR-0087)", () => {
      const seen = drawn(<AgentSecretAccessList accesses={lines} />);
      expect(seen).toContain(
        '<ul class="sc-divided sc-agent-secret-list" aria-label="Secret record">',
      );
      expect(seen.match(/<li class="sc-small sc-agent-secret">/g)).toHaveLength(3);
      // The account's own reading is the everyday; a value put in stands out, by whoever did it
      // and the agent they did it through.
      expect(seen).toContain(
        '<span class="sc-badge sc-badge-neutral sc-badge-kind-state">read</span>',
      );
      expect(seen).toContain(
        '<span class="sc-badge sc-badge-accent sc-badge-kind-state">put in</span>',
      );
      expect(seen).toContain(
        '<span class="sc-feed-agent" title="claude-code on mac-mini">as claude-code</span>',
      );
      // Whoever is no longer there is said so, and a name is text, never markup.
      expect(seen).toContain("Someone who is gone");
      expect(seen).toContain("<code>&lt;b&gt;old&lt;/b&gt;</code>");
      expect(seen).toContain(
        '<span class="sc-badge sc-badge-warning sc-badge-kind-state">removed</span>',
      );
      expect(seen).toContain("never a value");
      // The lines before these are read on asking, where the record has any.
      expect(seen).not.toContain("<button");
    });

    it("says where the account let a value of its own through in what it wrote (ADR-0398)", () => {
      const [read] = lines;
      if (read === undefined) {
        throw new Error("the record has a line");
      }
      const said = [
        { place: "slack", to: ALICE },
        { place: "discord", to: null },
        // A messenger another module listens at goes by the module's name.
        { place: "chat", to: null },
        { place: "/projects/web", to: null },
        { place: "/agents", to: ALICE },
        { place: "/agents", to: null },
        { place: "/decisions", to: null },
      ];
      const seen = drawn(
        <AgentSecretAccessList
          accesses={said.map((where, id) => ({ ...read, id, action: "said", ...where }))}
        />,
      );
      expect(
        [...seen.matchAll(/<span class="sc-agent-approval-pair">([^<]*)<\/span>/g)].map(
          ([, where]) => where,
        ),
      ).toEqual(["Slack · Alice Example", "Discord", "chat", "web", "Alice Example", "Decisions"]);
      expect(seen).toContain(
        '<span class="sc-badge sc-badge-warning sc-badge-kind-state">sent</span>',
      );
      expect(drawn(<AgentSecretAccessList accesses={[read]} />)).not.toContain(
        "sc-agent-approval-pair",
      );
    });

    it("reads the lines before these on asking, and says a read of them that failed (ADR-0275)", () => {
      expect(more).toContain(
        '<button type="button" class="sc-button sc-button-ghost sc-button-sm">Show 20 more of 64</button>',
      );
      expect(more).not.toContain("could not be read");
      // Not counted, only that there is more.
      expect(drawn(<AgentSecretAccessList accesses={lines} more onMore={nothing} />)).toContain(
        ">Show more</button>",
      );
      // A read of the lines before that failed is said, and the way to read them stays: a
      // failure is not the end of the record.
      const unread = drawn(
        <AgentSecretAccessList accesses={lines} more rest={64} failed onMore={nothing} />,
      );
      expect(unread).toContain(
        '<button type="button" class="sc-button sc-button-ghost sc-button-sm">Show 20 more of 64</button><p class="sc-field-hint" role="alert">The record could not be read.</p>',
      );
    });

    it("says that nothing was done yet, and speaks the person's language", () => {
      expect(drawn(<AgentSecretAccessList accesses={[]} />)).toContain(
        "Nothing was done to its secrets yet.",
      );
      const korean = drawnIn(
        KOREAN,
        <AgentSecretAccessList accesses={lines} more rest={64} onMore={nothing} />,
      );
      expect(korean).toContain(">넣음</span>");
      expect(korean).toContain(">읽음</span>");
      expect(korean).toContain(">64개 중 20개 더 보기</button>");
    });
  });

  describe("a secret's value, typed or from a file (ADR-0184)", () => {
    // A chosen file stands in the field's place by its name and its size, with the way to take
    // it out, and nothing of its text. Its name is text a person brought: drawn as text.
    const chosen = drawn(
      <SecretValueInput
        label="Value"
        typed=""
        chosen={{ name: '<img src=x onerror="alert(1)">.env', bytes: 1536 }}
        onType={nothing}
        onClear={nothing}
      />,
    );
    // Typed, it is a field that shows dots and that no browser fills in.
    const typed = drawn(
      <SecretValueInput
        label="Value"
        typed="x"
        chosen={undefined}
        onType={nothing}
        onClear={nothing}
      />,
    );

    it("takes a secret's value from a file a person chose, and says the day it ends on (ADR-0184)", () => {
      const seed = <AgentSecretList secrets={[]} onSeed={nothing} onRemove={nothing} />;
      const offer = <AgentSecretOfferForm account="Mira" onOffer={nothing} />;
      for (const form of [seed, offer]) {
        const seen = drawn(form);
        // The way to choose a file is the part every form chooses one with, and one file at a time.
        expect(seen).toContain(
          '<label class="sc-button sc-button-ghost sc-button-sm sc-file-choice">Choose a file<input class="sc-file-input" type="file"/></label>',
        );
        expect(seen).not.toContain("multiple");
        // Most values end on no day: that stands chosen, in words, and no field asks for a day
        // until a person says the value has one.
        expect(seen).toContain(
          '<label class="sc-field sc-field-inline"><span class="sc-field-label">Value ends</span><select class="sc-input"><option value="none" selected="">Never</option><option value="day">On a day</option></select></label>',
        );
        expect(seen).not.toContain('type="date"');
        expect(seen).toContain("or taken from a file&#x27;s text");
        const korean = drawnIn(KOREAN, form);
        expect(korean).toContain(">파일 선택<input");
        // The day is the value's own, never the offer's, which waits its seven days whatever is said here.
        expect(korean).toContain(
          '<span class="sc-field-label">값 만료</span><select class="sc-input"><option value="none" selected="">만료 없음</option><option value="day">날짜 지정</option></select>',
        );
        expect(korean).toContain("파일의 내용으로 넣으며");
      }
    });

    it("asks for the day once a person says the value has one, and must have it", () => {
      // Once a day is asked for, its field is there and must be filled: a form sent with the
      // choice made and no day would keep the value as one that never ends.
      const nothingChosen = nothing;
      const dated = drawn(
        <SecretValueMore onChoose={nothingChosen} expiresOn="" onExpiresOn={nothingChosen} />,
      );
      expect(dated).toContain('<option value="day" selected="">On a day</option>');
      expect(dated).toContain(
        '<label class="sc-field sc-field-inline"><span class="sc-field-label">Ends on</span><input class="sc-input" type="date" required="" value=""/></label>',
      );
      const undated = drawn(
        <SecretValueMore onChoose={nothingChosen} expiresOn={null} onExpiresOn={nothingChosen} />,
      );
      expect(undated).toContain('<option value="none" selected="">Never</option>');
      expect(undated).not.toContain('type="date"');
    });

    it("shows a chosen file by its name and size, as text and with nothing of what it holds", () => {
      expect(chosen).toContain('<ul class="sc-chosen-files" aria-label="Value">');
      expect(chosen).toContain("&lt;img src=x onerror=&quot;alert(1)&quot;&gt;.env");
      expect(chosen).not.toContain("<img");
      expect(chosen).toContain(">1.5 KB</span>");
      expect(chosen).toContain(
        'aria-label="Take &lt;img src=x onerror=&quot;alert(1)&quot;&gt;.env out"',
      );
      expect(chosen).not.toContain('type="password"');
    });

    it("shows dots for a typed value, which no browser fills in", () => {
      expect(typed).toContain('type="password"');
      expect(typed).toContain('autoComplete="new-password"');
    });

    it("refuses a file that is no value in a sentence, in the person's language", () => {
      const said = (problem: "too_large" | "not_text" | "empty" | "unread", korean = false) =>
        drawn(
          korean ? (
            <LanguageContext.Provider value={KOREAN}>
              <SecretFileProblemLine problem={problem} />
            </LanguageContext.Provider>
          ) : (
            <SecretFileProblemLine problem={problem} />
          ),
        );
      expect(said("too_large")).toBe(
        '<p class="sc-form-error" role="alert">The file&#x27;s text is longer than a secret&#x27;s value may be: 8.0 KB at the most.</p>',
      );
      expect(said("not_text")).toContain("The file is no text.");
      expect(said("empty")).toContain("The file holds nothing.");
      expect(said("unread")).toContain("could not be read here");
      expect(said("too_large", true)).toContain("시크릿 값은 8.0 KB까지입니다.");
      expect(said("not_text", true)).toContain("텍스트 파일이 아닙니다.");
      expect(said("empty", true)).toContain("빈 파일입니다.");
      expect(said("unread", true)).toContain("파일을 읽지 못했습니다.");
      expect(drawn(<SecretFileProblemLine problem={undefined} />)).toBe("");
    });
  });

  it("lists the secrets offered to an account by name, with who offers each and how it stands (ADR-0169)", () => {
    const offer = {
      id: idOf("a1"),
      name: "mail.password",
      note: "for the support mailbox",
      by: ALICE,
      agent: null,
      expiresOn: null,
      state: "waiting",
      at: WHEN,
      endsAt: "2026-10-16T10:00:00.000Z",
      decidedAt: null,
      takenAs: null,
    } as const;
    const offers = (
      <AgentSecretOfferList
        offers={[
          offer,
          {
            ...offer,
            id: idOf("a2"),
            name: "git.token",
            by: null,
            state: "taken",
            takenAs: "git.spare",
          },
          { ...offer, id: idOf("a3"), name: "old", state: "lapsed" },
          { ...offer, id: idOf("a4"), name: "no", state: "left" },
        ]}
      />
    );
    const seen = drawn(offers);
    expect(seen).toContain(
      '<ul class="sc-divided sc-agent-secret-list" aria-label="Offered secrets">',
    );
    expect(seen).toContain("<code>mail.password</code>");
    expect(seen).toContain("Alice Example");
    expect(seen).toContain("Someone who is gone");
    expect(seen).toContain("as git.spare");
    for (const state of ["Waiting", "Taken", "Ran out", "Left"]) {
      expect(seen).toContain(`>${state}</span>`);
    }
    // A row says the name, who and when: what the offerer wrote of it is not drawn here.
    expect(seen).not.toContain("support mailbox");
    const korean = drawnIn(KOREAN, offers);
    for (const state of ["대기 중", "받음", "기한 지남", "받지 않음"]) {
      expect(korean).toContain(`>${state}</span>`);
    }
    expect(korean).toContain("받은 이름: git.spare");
  });

  it("takes a secret's name for wrong once nothing more typed would mend it, or its field is left", () => {
    const wrong = (typed: string, typing: boolean) =>
      wrongSoFar(typed.trim(), isSecretName, typing);
    for (const typing of [true, false]) {
      for (const fine of ["", "  ", "git", "git.token", " git.token ", "a".repeat(64)]) {
        expect(wrong(fine, typing), fine).toBe(false);
      }
      for (const none of ["git token", "git/token", ".git", "깃", `${"a".repeat(63)}.`]) {
        expect(wrong(none, typing), none).toBe(true);
      }
    }
    // On the way to a name it is none yet, and no mistake.
    for (const begun of ["git.", "git-", "git_"]) {
      expect(wrong(begun, true), begun).toBe(false);
      expect(wrong(begun, false), begun).toBe(true);
    }
  });

  it("offers an account a secret from a form whose value is typed unseen (ADR-0169)", () => {
    const form = <AgentSecretOfferForm account="Mira" onOffer={nothing} />;
    const seen = drawn(form);
    expect(seen).toContain('<form class="sc-form" aria-label="Offer a secret">');
    expect(seen).toContain('type="password"');
    expect(seen).toContain('autoComplete="new-password"');
    expect(seen).toContain(">What it is for</span>");
    expect(seen).toContain('maxLength="200"');
    expect(seen).toContain(
      "Mira is told, and takes it or leaves it. The value is typed here once, or taken from a file&#x27;s text, and shown to nobody; an offer not taken is gone after 7 days.",
    );
    // With no name and no value, there is nothing to offer yet.
    expect(seen).toContain(
      '<button disabled="" type="submit" class="sc-button sc-button-primary">Offer</button>',
    );
    expect(drawnIn(KOREAN, form)).toContain("받지 않은 제안은 7일 뒤 사라집니다.");
  });
});
