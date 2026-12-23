---
"@skillcdn/console": patch
---

A new page of the documents is written over none that stands at its path.
A write takes `baseVersion: 0` for "from no page": `restDocumentInputSchema` and `restRulesInputSchema` allow it, and the console refuses the write with `document.conflict` where a page, or an addition to the rules, is there already.
`DocumentForm` and `RulesForm` send it for a new page and for the first rules, so their `onSubmit` always names a `baseVersion`: a console of one's own that hands it on is held to it too.
The Docs page then says that a page is at that path, with the way to open it beside the form, which keeps what was written; an edit refused for another's version has the same way, and what a form was refused with goes as the form is closed.
`console doc write` and `console rules write` take `--base 0`; without `--base` they write as before.
`useAction` answers the `code` of the last refusal as well.
