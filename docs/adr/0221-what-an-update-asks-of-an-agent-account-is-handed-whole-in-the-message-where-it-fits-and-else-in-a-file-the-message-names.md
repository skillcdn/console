# ADR-0221: What an update asks of an agent account is handed whole, in the message where it fits and else in a file the message names

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0187](0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md) in how what an update asks is held to its bounds (point 6) and in what a changelog that cannot be read says (its consequences), and [ADR-0205](0205-of-what-an-update-asks-of-an-agent-account-what-is-to-be-done-is-said-first-and-whole-and-what-is-cut-is-the-explanation.md) in what the bounds cut and leave out (points 2 to 4). What an item is and how a writer marks it (ADR-0187, point 1; ADR-0205, point 1), and when it is said and that it is said once (ADR-0187, points 3 to 5), stand. The contract is in [specs/runner.md](../specs/runner.md#a-sessions-life).

## Context

ADR-0187 has a runner hand its account the changelog's `Agent accounts:` items after an update, within bounds: ten items, a thousand characters each and five thousand together. ADR-0205 kept what is to be done whole within them and cut the explanation instead, and left out every item past the bounds, with a line that named the changelog and what to read in it.

Run over the changelog the next release writes, the bounds still decided what an account learns. An account updating from the version before is handed the release's eight items with one of three explanations cut. One updating from 0.6.0, or from any version of the line before, is handed ten of fourteen items, two of them by their beginning alone, and told to find the rest itself: every paragraph and list item that begins with the mark, under several versions of a file of some two thousand lines. That search is where reading goes wrong, and an account that skips releases is the one sent to make it. A changelog that could not be read was said only in the runner's own output: the account learned nothing of the update. And a marked paragraph that ended on a colon before a block of code was handed on alone, the line to run left behind.

The bounds were there for the message: words read as data, in the turn that follows. Cutting them costs the account more than it saves, by the measure of [ADR-0213](0213-the-console-is-measured-by-what-it-costs-an-agent-account-to-be-told-to-read-and-to-hand-over-and-by-how-few-steps-bring-a-person-and-an-agent-account-together.md): a file read in one call costs fewer turns than a search across versions, and far less than a thing done in half.

## Decision

1. **Every item of every version between is handed on whole**: what is to be done and what explains it, the oldest version first and within a version in the changelog's order. Nothing is cut, nothing left out, and nothing sends the account to the changelog for the rest.
2. **In the message, where it fits.** Where all of it, as the runner says it, comes to no more than a wake carries (8,000 characters), it is said ahead of the signals, as before.
3. **Else in a file of the runner's own, which the message names.** The runner writes the same words, every line of an item behind `>`, to `work/update-<from>-to-<to>.md` under the desk, which the desk's repository and the autosave leave out, and the message says the update, how many items of which versions, and that file, to be read whole before anything else. Where the file cannot be written, the message says all of it.
4. **A bound decides where the words are, never what of them is lost.** The one that stays is the read of the changelog, its first two million characters, which no release comes near: where what was read does not reach the version updated from, the last line says so and where the rest is read.
5. **A changelog that cannot be read is said to the account**, in the place of the items and once as they are: that the command was updated from which version to which, and where what that asks is read, the file on the machine and the package's changelog in its repository.
6. **A paragraph that ends on a colon is taken with the lists and the blocks of code under it**, and a block of code within a paragraph to its end; nothing in a block of code is a mark or an explanation.
7. **The writer's rule stays, as what keeps a release in the message**: what is to be done within a thousand characters, and what explains it in a paragraph that begins `Why:` (`.changeset/README.md`). A test holds it of the pending changesets.

## Consequences

- **An account reads everything an update asks of it, once,** in the message or in the one file it names, whatever it skipped. The next release says its items in the message to an account updating from the version before (some five thousand characters); from further back they come to more, and are a file.
- **One read more where they do not fit,** against a search before, and against a thing missed.
- The record says, once the product took the message, that the agent was told and in which file; the file stays under `work/`, and a runner that still owes the same update writes it again under the same name.
- `RunnerOptions.changelog` may answer where the changelog is with no text: the agent is told of the update and of that place. A reader that answers nothing is said as the package's changelog.
- The runner that reads the changelog so is the one an update installs: an account updating to the release that carries this is handed that release's items whole already.
- **Rejected:**
  - raising the bounds of the message until any release fits: an account that skipped several releases would be handed a message of tens of thousands of characters ahead of what woke it;
  - a file for every update: a read more for the release that fits a message, which is most of them;
  - the file in the desk's repository: committed and pushed with every update, and read by a runner that never wrote it on another machine;
  - nothing said where the changelog cannot be read, and a read again at the next start: the account goes on without what the update asks until a start that may be weeks away, and is never told that it waits.
