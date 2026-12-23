import { describe, expect, it } from "vitest";
import type { RestDecision } from "../api.js";
import { count, drawer, drawn, nothing, textOf } from "../testing/drawing.js";
import { aDecision, aFile, anAnswer, aProjectRef, BOB, idOf } from "../testing/fixtures.js";
import { decisionsPageOf, MyDecisions, ReachedDecision, recordPageOf } from "./my-decisions.js";

const web = aProjectRef();
const drawDecisions = drawer(MyDecisions, {
  addressed: { items: [] },
  raised: { items: [] },
  record: { items: [] },
  decisionHref: (key, id) => `/projects/${key}/decisions/${id}`,
});

describe("a person's decisions", () => {
  it("list what waits for them, what they asked of others and the record, each by whom and for whom (ADR-0042)", () => {
    const html = drawDecisions({
      addressed: { items: [{ project: web, decision: aDecision() }] },
      raised: { items: [{ project: web, decision: aDecision({ id: idOf(23), decider: BOB }) }] },
      record: {
        items: [
          {
            project: web,
            decision: aDecision({ id: idOf(22), answer: anAnswer({ option: "2" }) }),
          },
        ],
      },
      onAnswer: nothing,
    });
    expect(html).toContain("Waiting for you");
    expect(html).toContain("Asked of others");
    expect(html).toContain("The record");
    expect(html).toContain("The second");
    // A decision waiting for the person is answered here; one asked of someone else says whom it waits for.
    expect(html).toContain('role="radiogroup"');
    expect(html).toContain("Waiting for bob.");
    expect(html).toContain(`/projects/web/decisions/${idOf(22)}`);
    expect(html).toContain(`/projects/web/decisions/${idOf(23)}`);
    expect(html).toContain("in The web app");
    // Every row names who asked and who answers, the one before the arrow, the other after.
    // One arrow per decision asked of someone else; none where the asker answers.
    expect(count(html, "sc-decision-arrow")).toBe(1);
    expect(html).toContain("asked by Alice Example, for bob");
    const empty = drawDecisions({});
    expect(empty).toContain("Nothing waits for your answer.");
    expect(empty).toContain("You have asked nothing of others.");
    expect(empty).toContain("Nothing answered yet.");
  });

  it("say how many are left and how many a press reads, and read on where how many is not known (ADR-0275)", () => {
    const page = (rest: number | undefined) =>
      drawDecisions({
        addressed: decisionsPageOf({
          items: [{ project: web, decision: aDecision() }],
          rest,
          onMore: nothing,
        }),
      });
    expect(page(45)).toContain("Show 20 more of 45");
    expect(page(undefined)).toContain(">Show more<");
    expect(page(0)).not.toContain("Show");
  });

  const waits = (n: number, fields: Partial<RestDecision> = {}) => ({
    project: web,
    decision: aDecision({ id: idOf(100 + n), question: `Waiting ${n}?`, ...fields }),
  });
  const answered = (n: number, day: number) => ({
    project: web,
    decision: aDecision({
      id: idOf(100 + n),
      question: `Answered ${n}?`,
      answer: anAnswer({ at: `2026-10-${String(day).padStart(2, "0")}T10:00:00.000Z` }),
    }),
  });
  /** What each of the three parts says, in the order of the page. */
  const partsOf = (html: string): [string, string, string] => {
    const [waiting = "", asked = "", record = ""] = html.split("<section").slice(1).map(textOf);
    return [waiting, asked, record];
  };
  const readOf = (pressed: string[]) => {
    return (name: string, items: ReturnType<typeof waits>[], rest: number | undefined) => ({
      items,
      rest,
      onMore: () => void pressed.push(name),
    });
  };

  it("count a person's decisions by part and read on in the part that has more: what waits, what was asked of others, and the record (ADR-0291)", () => {
    const pressed: string[] = [];
    const read = readOf(pressed);
    const record = recordPageOf([
      read("answered", [answered(11, 3), answered(12, 9)], 55),
      read("answered of others", [answered(13, 6)], 6),
    ]);
    const html = drawDecisions({
      addressed: decisionsPageOf(read("waiting", [waits(1), waits(2)], 0)),
      raised: decisionsPageOf(read("asked", [], 0)),
      record,
    });
    const [waitingPart, askedPart, recordPart] = partsOf(html);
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
    // A press reads on in each kind that has more, and in none that has none.
    record.onMore?.();
    expect(pressed).toEqual(["answered", "answered of others"]);
    pressed.length = 0;
    recordPageOf([read("answered", [], 3), read("answered of others", [], 0)]).onMore?.();
    expect(pressed).toEqual(["answered"]);
    // Where more wait than are shown, the way to them is under them and counts them alone.
    const [moreWait, moreAsked, noRecord] = partsOf(
      drawDecisions({
        addressed: decisionsPageOf(read("waiting", [waits(1)], 3)),
        raised: decisionsPageOf(read("asked", [waits(3, { decider: BOB })], 21)),
        record: recordPageOf([read("answered", [], 0), read("answered of others", [], 0)]),
      }),
    );
    expect(moreWait).toContain("Waiting for you 4 ");
    expect(moreWait).toContain("Show 3 more of 3");
    expect(moreAsked).toContain("Asked of others 22 ");
    expect(moreAsked).toContain("Show 20 more of 21");
    expect(noRecord).toContain("The record 0 ");
    expect(noRecord).toContain("Nothing answered yet.");
    expect(noRecord).not.toContain("Show");
  });

  it("keep the record as one list, the last answered first, that grows where it stands (ADR-0291)", () => {
    const read = readOf([]);
    const mixed = drawDecisions({
      record: recordPageOf([
        read("answered", [answered(11, 3), answered(12, 9)], 0),
        read("answered of others", [answered(13, 6)], 0),
      ]),
    });
    const order = [12, 13, 11].map((n) => mixed.indexOf(`Answered ${n}?`));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(0);
    // Every row read is shown, with no pages to turn.
    const long = drawDecisions({
      record: recordPageOf([
        read(
          "answered",
          Array.from({ length: 25 }, (_, n) => answered(20 + n, 1 + n)),
          undefined,
        ),
        // One asked by the person and theirs to answer too is of both kinds, and one row.
        read("answered of others", [answered(20, 1)], 0),
      ]),
    });
    expect(long.match(/Answered \d+\?/g)).toHaveLength(25);
    expect(long).not.toContain("sc-pager");
    // More of which how many is not known is still read, as "Show more", and the number is what
    // is shown.
    expect(long).toContain(">Show more<");
    expect(textOf(long)).toContain("The record 25 ");
  });

  it("read the files put on a decision at the decision's own address away from its project: a person's decisions, and a decision reached by its id (ADR-0068)", () => {
    // A decision of a project the person may not see, with a picture its context names and a file after it.
    const vault = aProjectRef({ key: "vault", name: "The vault" });
    const picture = idOf(41);
    const notes = idOf(43);
    const decision = aDecision({
      body: "The first: ![the first](first.png)",
      files: [aFile(41, "first.png"), aFile(43, "notes.txt", "text/plain")],
    });
    const at = (fileId: string) => `/api/v1/decisions/${decision.id}/files/${fileId}`;
    const addressed = { items: [{ project: vault, decision }] };
    const decisionHref = (_key: string, id: string) => `/decisions/${id}`;
    // The person's decisions, as the page shows them: read at the decision's address, never the project's.
    const mine = drawDecisions({ addressed, decisionHref, onAnswer: nothing });
    expect(mine).toContain(`src="${at(picture)}?preview=1024"`);
    expect(mine).toContain(`href="${at(notes)}"`);
    expect(mine).not.toContain("/projects/vault/files/");
    // A console that reads them elsewhere is given the project, the file and the decision.
    const asked: string[] = [];
    drawDecisions({
      addressed,
      decisionHref,
      fileHref: (key, fileId, decisionId) => {
        asked.push(`${key} ${fileId} ${decisionId}`);
        return `/elsewhere/${fileId}`;
      },
    });
    expect(asked).toContain(`vault ${notes} ${decision.id}`);
    // The decision reached by its id, on its own page: the same address, its project named, and
    // the way to answer only where the person may.
    const reach = (mayAnswer: boolean) =>
      drawn(
        <ReachedDecision reached={{ project: vault, decision, mayAnswer }} onAnswer={nothing} />,
      );
    const reached = reach(true);
    expect(reached).toContain(`src="${at(picture)}?preview=1024"`);
    expect(reached).toContain(`href="${at(notes)}"`);
    expect(reached).not.toContain("/projects/vault/files/");
    expect(reached).toContain("in The vault");
    expect(reached).toContain('role="radiogroup"');
    const readOnly = reach(false);
    expect(readOnly).not.toContain('role="radiogroup"');
    expect(readOnly).toContain(`href="${at(notes)}"`);
  });
});
