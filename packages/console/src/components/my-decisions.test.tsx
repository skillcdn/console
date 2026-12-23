import { describe, expect, it } from "vitest";
import type { RestDecision } from "../api.js";
import { drawn, nothing } from "../testing/drawing.js";
import { aDecision, aProjectRef, BOB, idOf } from "../testing/fixtures.js";
import { decisionsPageOf, MyDecisions, ReachedDecision, recordPageOf } from "./my-decisions.js";

describe("decisions", () => {
  it("count a person's decisions by part and read on in the part that has more: what waits, what was asked of others, and the record (ADR-0291)", () => {
    const web = aProjectRef();
    const id = (n: number) => `0199c4d8-0000-7000-8000-0000000001${String(n).padStart(2, "0")}`;
    const waits = (n: number, fields: Partial<RestDecision> = {}) => ({
      project: web,
      decision: aDecision({ id: id(n), question: `Waiting ${n}?`, ...fields }),
    });
    const answered = (n: number, day: number) => ({
      project: web,
      decision: aDecision({
        id: id(n),
        question: `Answered ${n}?`,
        answer: {
          option: "1",
          note: null,
          by: BOB,
          at: `2026-10-${String(day).padStart(2, "0")}T10:00:00.000Z`,
          agent: null,
        },
      }),
    });
    const pressed: string[] = [];
    const read = (name: string, items: ReturnType<typeof waits>[], rest: number | undefined) => ({
      items,
      rest,
      onMore: () => void pressed.push(name),
    });
    const record = recordPageOf([
      read("answered", [answered(11, 3), answered(12, 9)], 55),
      read("answered of others", [answered(13, 6)], 6),
    ]);
    const html = drawn(
      <MyDecisions
        addressed={decisionsPageOf(read("waiting", [waits(1), waits(2)], 0))}
        raised={decisionsPageOf(read("asked", [], 0))}
        record={record}
        decisionHref={(key, at) => `/projects/${key}/decisions/${at}`}
        onAnswer={nothing}
      />,
    );
    const [waitingPart = "", askedPart = "", recordPart = ""] = html
      .split("<section")
      .slice(1)
      .map((part) => part.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    // Each part's number is how many there are of it: two wait, nothing is asked of others, and
    // the record holds the three shown and the sixty-one the console counts past them.
    expect(waitingPart).toContain("Waiting for you 2 ");
    expect(askedPart).toContain("Asked of others 0 ");
    expect(recordPart).toContain("The record 64 ");
    // Nothing more waits, so neither of those parts has a way to more; the record's is its own,
    // under it, and says the page of each kind a press reads: twenty and the six that are left.
    expect(waitingPart).not.toContain("Show");
    expect(askedPart).not.toContain("Show");
    expect(recordPart).toContain("Show 26 more of 61");
    expect(html.indexOf("Show 26 more of 61")).toBeGreaterThan(html.indexOf("Answered 11?"));
    // The record is one list, the last answered first, whichever kind a row is of.
    const order = [12, 13, 11].map((n) => html.indexOf(`Answered ${n}?`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // A press reads on in each kind that has more, and in none that has none.
    record.onMore?.();
    expect(pressed).toEqual(["answered", "answered of others"]);
    pressed.length = 0;
    recordPageOf([read("answered", [], 3), read("answered of others", [], 0)]).onMore?.();
    expect(pressed).toEqual(["answered"]);
    // Where more wait than are shown, the way to them is under them and counts them alone.
    const more = drawn(
      <MyDecisions
        addressed={decisionsPageOf(read("waiting", [waits(1)], 3))}
        raised={decisionsPageOf(read("asked", [waits(3, { decider: BOB })], 21))}
        record={recordPageOf([read("answered", [], 0), read("answered of others", [], 0)])}
        decisionHref={(key, at) => `/projects/${key}/decisions/${at}`}
      />,
    )
      .split("<section")
      .slice(1)
      .map((part) => part.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
    expect(more[0]).toContain("Waiting for you 4 ");
    expect(more[0]).toContain("Show 3 more of 3");
    expect(more[1]).toContain("Asked of others 22 ");
    expect(more[1]).toContain("Show 20 more of 21");
    expect(more[2]).toContain("The record 0 ");
    expect(more[2]).toContain("Nothing answered yet.");
    expect(more[2]).not.toContain("Show");
    // The record grows where it stands: every row read is shown, with no pages to turn.
    const long = drawn(
      <MyDecisions
        addressed={{ items: [] }}
        raised={{ items: [] }}
        record={recordPageOf([
          read(
            "answered",
            Array.from({ length: 25 }, (_, n) => answered(20 + n, 1 + n)),
            undefined,
          ),
          // One asked by the person and theirs to answer too is of both kinds, and one row.
          read("answered of others", [answered(20, 1)], 0),
        ])}
        decisionHref={(key, at) => `/projects/${key}/decisions/${at}`}
      />,
    );
    expect(long.match(/Answered \d+\?/g)).toHaveLength(25);
    expect(long).not.toContain("sc-pager");
    // More of which how many is not known is still read, as "Show more", and the number is what
    // is shown.
    expect(long).toContain(">Show more<");
    expect(long.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("The record 25 ");
  });

  it("read the files put on a decision at the decision's own address away from its project: a person's decisions, and a decision reached by its id (ADR-0068)", () => {
    // A decision of a project the person may not see, with a picture its context names and a file after it.
    const vault = {
      key: "vault",
      name: "The vault",
      color: null,
      symbol: null,
      glyph: null,
      icon: null,
    };
    const picture = idOf(41);
    const notes = idOf(43);
    const withFiles = aDecision({
      body: "The first: ![the first](first.png)",
      files: [
        {
          id: picture,
          file: { name: "first.png", size: 12, contentType: "image/png", sha256: "a" },
        },
        { id: notes, file: { name: "notes.txt", size: 2, contentType: "text/plain", sha256: "c" } },
      ],
    });
    const at = (fileId: string) => `/api/v1/decisions/${withFiles.id}/files/${fileId}`;
    // The person's decisions, as the page shows them: read at the decision's address, never the project's.
    const mine = drawn(
      <MyDecisions
        addressed={{ items: [{ project: vault, decision: withFiles }] }}
        raised={{ items: [] }}
        record={{ items: [] }}
        decisionHref={(_key, id) => `/decisions/${id}`}
        onAnswer={nothing}
      />,
    );
    expect(mine).toContain(`src="${at(picture)}?preview=1024"`);
    expect(mine).toContain(`href="${at(notes)}"`);
    expect(mine).not.toContain("/projects/vault/files/");
    // A console that reads them elsewhere is given the project, the file and the decision.
    const asked: string[] = [];
    drawn(
      <MyDecisions
        addressed={{ items: [{ project: vault, decision: withFiles }] }}
        raised={{ items: [] }}
        record={{ items: [] }}
        decisionHref={(_key, id) => `/decisions/${id}`}
        fileHref={(key, fileId, decisionId) => {
          asked.push(`${key} ${fileId} ${decisionId}`);
          return `/elsewhere/${fileId}`;
        }}
      />,
    );
    expect(asked).toContain(`vault ${notes} ${withFiles.id}`);
    // The decision reached by its id, on its own page: the same address, its project named, and
    // the way to answer only where the person may.
    const reached = drawn(
      <ReachedDecision
        reached={{ project: vault, decision: withFiles, mayAnswer: true }}
        onAnswer={nothing}
      />,
    );
    expect(reached).toContain(`src="${at(picture)}?preview=1024"`);
    expect(reached).toContain(`href="${at(notes)}"`);
    expect(reached).not.toContain("/projects/vault/files/");
    expect(reached).toContain("in The vault");
    expect(reached).toContain('role="radiogroup"');
    const readOnly = drawn(
      <ReachedDecision
        reached={{ project: vault, decision: withFiles, mayAnswer: false }}
        onAnswer={nothing}
      />,
    );
    expect(readOnly).not.toContain('role="radiogroup"');
    expect(readOnly).toContain(`href="${at(notes)}"`);
  });
});
