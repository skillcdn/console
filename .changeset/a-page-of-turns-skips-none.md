---
"@skillcdn/console": patch
---

Breaking: a page of an agent account's turns skips none, and may hold a few more than `limit`. `GET /api/v1/agents/<handle>/turns` reads on by `before`, a turn's `received`, and the turns a runner sent in one batch are received at one moment: where a page ended among them, the next page began before that moment and the rest were on no page, so `console agent turns` with `--before` and the account's page left turns out of what they counted. A page now ends between two moments: the turns received with the last of its `limit` come with it. A page may so hold more than `limit`, by the turns of one batch at most; whoever pages by `before` reads every turn once, and a reader that counted on `items.length <= limit` no longer may.
