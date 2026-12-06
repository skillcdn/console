# ADR-0205: Of what an update asks of an agent account, what is to be done is said first and whole, and what is cut is the explanation

- Status: Accepted; what the bounds cut and leave out (points 2 to 4) is amended by [ADR-0221](0221-what-an-update-asks-of-an-agent-account-is-handed-whole-in-the-message-where-it-fits-and-else-in-a-file-the-message-names.md): nothing is cut or left out, and the bounds decide whether the words are in the message or in a file it names; the writer's rule stands
- Date: 2026-12-06
- Amends [ADR-0187](0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md) in what a changeset's writer is asked (point 1) and in how an item is held to its bounds (point 6). The bounds themselves stand, and so does the rest. The contract is in [specs/runner.md](../specs/runner.md#a-sessions-life).

## Context

ADR-0187 has a runner hand its account the changelog's `Agent accounts:` items after an update, a thousand characters an item and five thousand together, cut where they pass it. The first release with long items cut two of them in the middle of their list of things to do. An account read two things of three and did them, and nothing in what it read told it a third stood in the changelog but the line that said the item was cut.

The bounds are right: the words come from a file and are read as data, and an account reads them in one turn. What was wrong is what the bound cut. An item said what to do and why in one paragraph, and the cut fell wherever the thousandth character was.

## Decision

1. **An item says what is to be done first, and why after it.** What is to be done is the marked paragraph, with the list directly under it where it ends on a colon, or the marked list item with what is nested under it: what to do, where, and how the account sees that it is done. What explains it is a paragraph that begins `Why:`: directly after a marked paragraph, or nested under a marked list item, where that paragraph and whatever follows it in the item explain. An item with no such paragraph is all to be done, which is how every item written before this decision reads.
2. **What is to be done is handed on whole, of every item, before what explains any.** Within the same bounds, what is to be done takes its place first, item by item. What explains an item then gets the room its item and all of them have left, cut at the end of a word, or left out where fewer than a hundred and twenty characters are left. A line under the item says where an explanation was cut or left out, and that it stands in the changelog; it asks for no reading.
3. **What is to be done is never cut.** One that alone is longer than an item may be is given by its beginning, two hundred characters to the end of a word, with a line that says to read the whole of it under its version in the changelog before beginning; nothing of what explains it is given. The message's last line names the changelog on the machine and what to read in it, as it does for items left out.
4. **The bounds are not raised**, for a longer item or a longer release. The writer's rule is what keeps an item whole, and `.changeset/README.md` says it: what is to be done within a thousand characters, what explains it in a paragraph of its own that begins `Why:`.

## Consequences

- **An account is never handed part of a list of things to do as if it were the list.** Of the two items that were cut, each now reads as its beginning and the place to read it whole.
- **An item written before this decision reads as before** where it is within the bound.
- **A second mark for a writer to know.** A paragraph directly after a marked one that begins `Why:` for another reason is read as its explanation; none of the changelog's past entries has one.
- **What is to be done of ten items can still pass five thousand characters.** The first that does not fit is left out with every one after it, as before, and the last line says where they are read.
- **Rejected:**
  - raising the bounds to fit the release that was cut: the next long item is cut the same way;
  - taking an item's first paragraph as what is to be done and the rest as its explanation, with no mark: a list item of before holds things to do in the paragraphs nested under it, and they would be the first to go;
  - cutting what is to be done at the end of a sentence or of a list item: half a list reads as the list all the same.
