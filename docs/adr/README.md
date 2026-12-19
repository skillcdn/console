# Architecture Decision Records

One short file per decision that has lasting consequences and that a future contributor might reasonably want to undo: a dependency the system is built around, a boundary between workspaces, a data-model choice, a security rule, a break in a public contract.

## Rules

- Copy [`0000-template.md`](0000-template.md) to `NNNN-short-title.md` using the next free number.
- Keep it under a page: context, decision, consequences. No essays.
- An accepted ADR is never edited, apart from its status line and a link whose target moved. To change course, write a new ADR and mark the old one `Superseded by ADR-NNNN`.
- If two changes take the same number, the one that lands second renumbers.
- Add its row to the index, on the page of its hundred, in the section of its number. A section holds twenty-five and the next begins with a heading and the table's header again, so that the index is read a section at a time. A page holds a hundred, and the record after it begins the next page, `index-NNNN-NNNN.md`, named below, so that whoever looks for a record reads a page and not the whole index; SkillCDN reads a document's links no further than two thousand of a kind, and `pnpm check` fails past that (`reference_limit`). A row is three cells: the number, the decision in a sentence, the status as the record's own status line has it, in short.
- A record whose status changes, superseded or amended in a point, has its status line and its row changed in the same change, by the record that changes it.
- This repository is public: no business reasoning, no operations details, no comparisons with other products.
- Decisions about SkillCDN itself are made in the main repository's ADRs, never here.

## Index

A hundred records to a page, in sections of twenty-five:

- [0001 to 0100](index-0001-0100.md)
- [0101 to 0200](index-0101-0200.md)
- [0201 to 0300](index-0201-0300.md)
- [0301 to 0400](index-0301-0400.md)
