# ADR-0282: A stamp stands in its dot's place at every width, is inked whole and reads alike on anyone's calendar, and a project's mark is drawn as a dot is

- Status: Accepted; point 4, for a project's mark that is its own picture, and the consequence that a bar crossing the gap shows the page there, are amended by [ADR-0286](0286-a-late-projects-picture-takes-the-danger-colour-on-a-phone-and-an-open-bar-is-filled-as-its-day-is-across-the-gap.md): on a phone a late picture takes the danger colour, and an open bar is filled as its day is across the gap
- Date: 2026-12-14
- Amends [ADR-0276](0276-a-calendar-says-by-a-marks-fill-whose-turn-a-task-up-for-review-is.md), point 2, in how the inked stamp, a project's mark and an open bar are drawn, and point 4, in the inked stamp's words and in which lines the legend has. Amends [ADR-0274](0274-on-a-phone-a-task-shown-for-its-review-is-its-stamp-in-its-dots-place-and-a-goals-target-day-is-the-packs-flag.md), point 4, where the wider calendar was left unchanged.

## Context

ADR-0276 made a mark's fill say whose turn a task up for review is. Looked at on every calendar it reaches, it said more than it meant in some places and less in others.

- The inked stamp said *Your turn to review*. A calendar narrowed to another member, and another member's week seen by whoever oversees them, said it to a reader whose turn it was not.
- The legend's line for the plain stamp stood wherever a task was shown for its review, also where every stamp drawn was inked. A task an owner judges and does not work on is always inked.
- On a wide calendar a task shown for its review kept its dot, filled, before the stamp. By ADR-0276 a filled dot is the reader's turn, and the stamp beside it, plain, said it was not yet.
- Inked, the stamp filled its plate alone. On a phone's narrowest day that was a line about one pixel tall, and inked and plain stamps were hard to tell apart.
- On a member's week a task on its day wears its project's mark, and the rules for a task that is over, late, or late and up for review reached only a dot. A done task and a late one looked like any other; on a phone, where the title is hidden, they read as work at hand.
- An open bar was filled with the sheet's colour. On a picked day, or a day of another month, it was a white strip, not the day.
- The legend drew what is open as a grey dot, also where what was open was a bar or a project's mark.
- An open item said nothing to a reader who does not see it, where a stamp says its words.
- The rule of which tasks a narrowed calendar shows for their review, `shownForReviewOf`, was kept in the package and not exported. A console of one's own could only write the rule again, the rule before ADR-0276.

## Decision

1. **The inked stamp's words read alike on one's own calendar and on another member's.** In English, *To review now*; in Korean, *검토할 차례*. The stamp's label and the legend's line say the same.
2. **A task shown for its review is its stamp in its dot's place, at every width.**
   - The dot goes: its fill said a turn that the stamp says otherwise.
   - The stamp takes the dot's colour. A late one is in the danger colour, and one that is over is paler.
   - The stamp stands before who works on the task and before the title.
   - A bar keeps its bar on a wide month, since the bar says its days. Its stamp stands before its title, once.
   - Where a project's mark stands for the dot, the mark stays and the stamp follows it, in the item's colour.
3. **The inked stamp is filled whole:** grip and plate, the glyph's one closed line, filled in the stamp's colour. A plain stamp stays drawn in lines.
4. **A project's mark standing for a dot is drawn as the dot is.**
   - Once the task is over, the mark is paler at every width, its picture with it.
   - On a phone, whose day has no title, a late mark is in the danger colour, and a late open mark's ring too, as a dot's are.
   - On a wide day, the title says the task is late, as it does beside a dot.
5. **An open bar is filled as the day is,** whatever the day: a picked one, one of another month. The card within the bar has a fill of its own.
6. **The legend says only what the calendar draws, drawn as the calendar draws it.**
   - The plain stamp's line stands only where a plain stamp is drawn.
   - The open line draws what is open: a dot, a project's mark, a bar, each where the calendar shows one.
   - On a phone a bar's day is a ring, so its key is a ring too, said once beside an open dot.
7. **An open item says *In review* in words that are not seen,** after its mark, as a stamp says its words by its label.
8. **`shownForReviewOf` is exported,** beside the other answers of who judges what, and the package's own pages use it.

## Consequences

- The fill now says whose turn it is wherever a mark is drawn, at every width:
  - for a dot, a project's mark, a bar and a stamp;
  - in the legend as on the days.
- Nothing on a calendar addresses its reader by "your". What is the reader's own is said by the address and the page's heading.
- The `calendar` part reads a glyph's shape by its place: the stamp's first line is its body. A test of the icon pack holds that order.
- A bar crossing the gap between two days shows what lies under it there, the page. Its outline goes on unbroken.
- **Rejected:**
  - a pair of words chosen by whose calendar it is. The neutral words read right on both, and a pair would have needed the composition to say whose calendar it is;
  - keeping the dot beside the stamp on a wide calendar, with the ADR saying that the dot is only the category's colour there. The fill would have meant one thing on a wide day and another on a phone's;
  - a heavier stroke for the inked stamp. It thickened the plain stamp's lines too, and inked and plain still differed by about a pixel on a narrow day;
  - drawing a reviewed bar open before its review. An outlined bar already means a task up for review, off its workers' hands;
  - a word or badge of the state shown on each item, as ADR-0276 rejected it. The words here are for a reader who does not see the mark.
