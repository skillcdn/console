# ADR-0187: What an update asks of an agent account is marked in its changeset, and said by the account's runner after the update, from the changelog the package carries

- Status: Accepted; what a writer is asked (point 1) and how an item is held to its bounds (point 6) are amended by [ADR-0205](0205-of-what-an-update-asks-of-an-agent-account-what-is-to-be-done-is-said-first-and-whole-and-what-is-cut-is-the-explanation.md): what is to be done is said first and whole, and what is cut is the explanation; when it is said (point 4) is amended by [ADR-0206](0206-an-agent-account-keeps-its-product-current-its-runner-says-when-and-names-a-changed-version-where-the-product-does-not-start.md): after an update a turn is begun, for the word that has the agent keep its product current, and carries it
- Date: 2026-12-04
- Adds to [ADR-0182](0182-a-runner-says-of-a-version-what-can-be-acted-on-when-it-can-be-a-newer-command-with-the-next-message-and-an-untried-product-where-something-went-wrong.md), which has a runner tell its agent that a newer command exists and what installs it, and to [ADR-0034](0034-the-package-is-versioned-on-skillcdns-line-one-line-at-a-time-with-a-patch-of-its-own.md), which has an entry say `Breaking:` first where it changes what exists. Both stand.

## Context

A runner's word of a newer command (ADR-0182) gets the command installed, and for most versions that is all an update is. Some versions ask more of an account that was set up before them, which only the account can do: a sentence of its desk's `AGENTS.md`, a scope of its messenger app, a key of its `runner.json`, a secret, something installed on its machine. A new account gets these from its setup. An account at work got them from nobody: the changelog says them among everything else a release changed, in words written for whoever installs, and a supervisor who knew told each account by hand, or the account went on without, and what the version added did not work there.

What a version asks of an account is known when the change is written, by whoever writes it, and nowhere else.

## Decision

1. **A changeset marks it.** A paragraph or a list item of a changeset that begins `Agent accounts:` says what an agent account set up before the version does itself for it, written to the account. It stands beside `Breaking:`, which says to whoever installs that something changed; this says to one reader what to do. A paragraph is taken to the next empty line, and with the list under it where it ends on a colon; a list item with what is nested under it. What the command, the runner or a new account's setup does by itself is not marked.
2. **The package carries its changelog**, `CHANGELOG.md`, which the release writes from the changesets.
3. **The runner says it after the update, from the changelog of the command it runs from.** A runner keeps the version it ran as with its state (`version`). One started from a state that names an older version, or none, as a runner of before this decision wrote it, reads the changelog once: the marked items of every version after the one kept and up to its own, the oldest first. So it holds for the release that introduces it, which no runner of before could ask about, it needs nothing of the console, and the words are of exactly the versions installed.
4. **With the next message the agent is handed, ahead of it, under the runner's own header**, as the word of a newer command is: no turn is begun for it. The words name the versions, then each item under its version.
5. **Told once.** The version is kept when the product took the message that carried the word, so that a message the product ended before, or a usage limit refused, leaves it owed and the next message carries it again. Where the changelog asks nothing of an account the version is kept at once and nothing is said. An account set up with the version, which has no state, is told nothing. A version kept is never lowered: a command that went back and came on again says nothing twice.
6. **The changelog is read as data.** A version is a heading at the margin that reads as one and an entry a list item at the margin; a changeset's words stand indented under its entry, and a line ends where the file's line ends, so nothing a changeset holds begins a version or an entry. Within bounds: the first two million characters, ten items, a thousand characters each and five thousand together. Every line of an item is said behind `>`, as what someone else wrote is, so that none reads as a header of the runner's or of a signal. Where not everything is said, the last line names the changelog on the machine and what to read in it.
7. **The words are the changelog's, and carry no more authority than the command the account runs.** A changeset is reviewed with its change and released with it; the account runs that release's code already. The runner says them as what the changelog says, never as a supervisor's word.

## Consequences

- **A version that asks something of the accounts reaches each with the first message after its update**, whoever supervises it, and nobody tells an account by hand. The desk and the skills keep their structure: what concerns one update is said at that update ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)).
- **A change written without the mark is missed as before.** No check can tell that a change asks something of an account: the rule is in the definition of done, with the changeset.
- **An account of before is told everything marked up to its version**, which is what it missed: no version of before this decision has a marked item.
- The word of a newer command is as it was. That more follows the update is said when it can be acted on, after it.
- The package grows by its changelog. `RunnerOptions` gains `changelog`, optional: a runner given none says nothing and keeps no version, and neither does one whose own version is not known. A runner's state gains `version`, read as data and left out by a file of before.
- A changelog that cannot be read says nothing, in a line of the runner's own, and is read again at the next start.
- **Not seen run:** an account on a machine updated across a version with a marked item.
- **Rejected:**
  - the word before the update, from the runner that tells of the newer command: it would learn of a version it does not run from, through a route of the console or the registry, which a runner of before does not have, and from a console that may be a version ahead of what is installed;
  - a section of the desk or of the skill that lists what each version asked: read in every session for what concerns one, and a structure to keep;
  - a file of its own beside the changelog: a second place to write what a change means, which the changeset already is;
  - a turn begun for it at the runner's start: it spends an allowance at whatever hour the update was installed;
  - counted as told when handed over: a product that ended there would leave the account untold for good.
