# ADR-0237: A turn an agent account's runner began with a word of its own is said as the runner's

- Status: Accepted; the kinds a turn of the runner's own has are amended by [ADR-0261](0261-a-runner-knows-when-its-products-sign-in-ends-and-says-so-ahead-the-account-renews-it-and-whom-it-reports-to-is-told-when-the-end-is-close.md): `sign_in` is one, the turn a runner begins to say that its product's sign-in ends
- Date: 2026-12-07
- Amends [ADR-0233](0233-the-console-reads-what-an-agent-accounts-turns-cost-from-its-transcript-and-shows-the-size-of-its-conversation.md) in what a turn was handed (point 1), and [ADR-0236](0236-an-agent-accounts-turns-are-shown-on-its-page-as-figures-over-a-stretch-its-reader-chooses.md) in what began a turn (point 4): a word of the runner's own is named among them, from the source `runner`. The rest of both stands. The route is in [specs/rest.md](../specs/rest.md), the command in [specs/cli.md](../specs/cli.md).

## Context

ADR-0233 reads a turn as what it was handed, the signals, or as begun by the product by itself where it was handed none. A runner begins turns of its own too, with no signal: it wakes an agent at rest for a newer command where it could not install it ([ADR-0204](0204-a-runner-wakes-an-agent-at-rest-once-for-a-newer-command.md), [ADR-0220](0220-a-runner-installs-a-newer-command-itself-where-it-knows-how-and-tells-its-agent-only-where-it-could-not.md)), after every update of the command and once a week to keep its product current ([ADR-0206](0206-an-agent-account-keeps-its-product-current-its-runner-says-when-and-names-a-changed-version-where-the-product-does-not-start.md)), and at the end of a usage limit. Its session's record says each with a `status` of the runner's, whose facts say which: `woken: "newer"`, `woken: "product"`, `limit: "back"`.

Each of those turns was said as begun by the product by itself. After a release every account takes one, a short turn to look at its product, and an account whose runner waits for its sub-agents before it takes the update has turns of the product's own beside it, which the page and the command told apart by nothing. The product by itself is what a supervisor reads as the agent at work unasked; a turn the runner asked for is not that.

## Decision

1. **A `status` of the session's own that says the runner began a turn with a word of its own begins a turn**, as a signal handed does, and is named first among what woke it: `{ "number": null, "source": "runner", "kind", "key": null, "waited": false }`, `kind` one of `newer`, `product` and `back` (`RUNNER_WAKES`). A fact the console does not know begins nothing.
2. **What began such a turn is its runner** on the page, a source of its own beside the board, a person, the messenger, the schedule and the console; the command says `woken by the runner (to keep its product current)`, `(of a newer command)` or `(back from a usage limit)`, before the signals that came with it.
3. **The record is read as it is.** Runners of 0.6.6 and later write these facts, so turns of before this decision are read the same way, and nothing changes on the runner's side.

## Consequences

- A turn of the product's own is one nobody asked for, and the page counts the runner's apart from it.
- A turn after a usage limit is said as the runner's, whatever reached the agent meanwhile: the end of the limit began it, and what it carried is named after.
- `RestTurnSignal` names a source no signal has; a page or a command of 0.6.7 says it as a source it does not know, `Other` and `a signal product (runner)`.
- Rejected: a field of its own on a turn for the runner (a second way of saying what a turn was handed, which every reader would read beside `woke`); naming the runner after the signals (it says the agent took them first, which it did not).
