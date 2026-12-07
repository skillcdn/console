---
"@skillcdn/console": patch
---

`fill_secret` and `keep_secret` now work before `chrome-devtools-mcp` 1.10 and later, which refuse a call of a tool that acts on a page without the page's id unless they are started with `--no-page-id-routing`: in 0.6.6 both tools were refused there every time, and typed and kept nothing. Where the program's tools take `pageId`, the two take it too, and hand the program the page the agent named; where the agent names none, the one page open; of several, the tool says to call it again with the page's `pageId`, as `list_pages` gives it, and does nothing. A program that takes no page's id is given none.
