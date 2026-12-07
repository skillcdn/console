---
"@skillcdn/console": patch
---

An agent account's page has a view of its own, Turns (`/agents/<handle>/turns`), for whoever reads its sessions: where its turns went and how large its conversation is, as figures (ADR-0236). Over the last 24 hours by the hour, or 7 or 30 days by the day, it shows how many turns there were, how many called no tool, the tokens they read where the product counted them and the conversation as it stands, each with its run; the turns by hour or by day, those that called a tool beside those that called none; what began them, the board, a person, the messenger, the schedule or the product by itself, with what the turns each began came to; the conversation's size at the start of each turn; and the turns under their days, a row each with the day's sums, as `console agent turns` says them. It reads `GET /api/v1/agents/<handle>/turns` a page at a time, 2,000 turns at most, and shows nothing a turn said. Built from the charts' parts; no part is added.

`Chart` takes `stacked`: its columns stand one on another, a point one column as tall as its series together, the first at the foot. `FigureTable` takes `columnsShown={false}`: a table under another that shows the same columns keeps its heads' cells, so that its columns stand where the first one's do, and says their names without showing them.

`AgentTab` has `turns` as well: a `Record<AgentTab, …>` of a console's own takes the key.
