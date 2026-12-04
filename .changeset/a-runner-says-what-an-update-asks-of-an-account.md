---
"@skillcdn/console": patch
---

A runner tells its agent, after an update, what the update asks of an agent account (ADR-0187). Some versions ask something of an account that was set up before them and that only the account can do: a sentence of its desk, a scope of its messenger app, a key of `runner.json`, a secret, something installed on its machine. Nothing said which, so it was missed, or told by hand, an account at a time.

- **A changeset marks it**, in a paragraph or a list item that begins `Agent accounts:`, beside `Breaking:`. The paragraph is taken to the next empty line, and with the list under it where it ends on a colon; a list item with what is nested under it.
- **The package carries its `CHANGELOG.md`**, which it did not before.
- **The runner says it.** A runner started after an update, from a state file that names an older version or, as a runner of 0.6.4 or before wrote it, none, reads the changelog once and hands its agent the marked items of every version in between, the oldest first: ahead of the next message, under the runner's own header, each line of an item behind `>`. No turn is begun for it. It is said once: the version is kept in the state file (`version`) when the product took the message, and at once where the changelog asks nothing. An account set up with the version is told nothing.
- **Within bounds.** Ten items, a thousand characters each and five thousand together; where there is more, the last line names the changelog on the machine and what to read in it.

For a console of one's own that builds a runner: `RunnerOptions` takes `changelog`, the text of the package's changelog and where it is; a runner given none says nothing and keeps no version.
