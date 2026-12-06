# ADR-0204: A runner wakes an agent at rest once for a newer command

- Status: Accepted; point 1 is amended by [ADR-0220](0220-a-runner-installs-a-newer-command-itself-where-it-knows-how-and-tells-its-agent-only-where-it-could-not.md): an agent at rest is woken for a newer command only where its runner could not install it itself; what keeps an agent from rest (point 2) is amended by [ADR-0228](0228-a-signal-that-waits-joins-a-turn-only-during-the-agents-own-tool-call-and-a-bare-restart-begins-no-session-for-it.md): nothing that wakes waits to be handed to it
- Date: 2026-12-06
- Amends [ADR-0182](0182-a-runner-says-of-a-version-what-can-be-acted-on-when-it-can-be-a-newer-command-with-the-next-message-and-an-untried-product-where-something-went-wrong.md) in when the word of a newer command is said (point 2), and takes up what it rejected, a turn begun for the update. The rest of it stands. The contract is in [specs/runner.md](../specs/runner.md#a-sessions-life).

## Context

ADR-0182 has a runner tell its agent of a newer command with the next message the agent is handed, and begin no turn for it: "what a newer runner does is of no use to one at rest". That held for what a runner does while its agent works. It did not hold for the rest of a release. An account that was handed nothing after a release went on with the command of before for hours, a day where nobody wrote to it, and with it went what the release changed for the account itself: what its runner raises and lets go, what it says where a product fails, what an update asks of the account, which is said only once the command is updated ([ADR-0187](0187-what-an-update-asks-of-an-agent-account-is-marked-in-its-changeset-and-said-by-the-accounts-runner-after-the-update-from-the-changelog-the-package-carries.md)). The accounts of one console then stand at several versions at once, by when each was last written to.

What spoke against a turn was the allowance it spends. One short turn for a version of the console is little beside a day on an old runner.

## Decision

1. **A runner that sees a newer command while its agent rests hands the agent the word as a message of its own**, which begins a turn, as the word that an agent is back from a usage limit does. No signal is raised for it and nothing passes between the command and the console that did not before.
2. **An agent rests** where no turn is under way and nothing goes on in its session, sub-agents in the background or a turn the product began; nothing waits to be handed to it; no supervisor stopped it; no usage limit and no cool-down holds it; and the runner is about to end its session for nothing, an update, a `runner.json` that changed, a reset of its own. The runner looks with every heartbeat.
3. **Once for a version of the console**, as before, and kept the same way (`newer`): an agent told with a message it was handed is not woken, and one woken is told with no message after.
4. **At work, as before**: with the next message it is handed, ahead of it, and nothing interrupts a turn. Where none comes, the agent is woken once the turn is over and it rests.
5. **Held by a usage limit or a cool-down, with the word that it is back**: that message carries it as any does.
6. **The words are ADR-0182's**, and say that the agent was woken for this alone. The session's record says that the runner woke the agent and for which version, since a turn begins there with nothing sent.

## Consequences

- **A release reaches every agent account within a heartbeat of the console's first answer that names it**, whether or not anyone writes to the account. What the update asks of an account is said by the runner started after it.
- **A short turn of every account for every version of the console**, at whatever hour the console moved. An account that cannot install says so to its manager once, in that turn, and is not woken for that version again.
- **An account whose product does not start is not woken**: the word waits for the next message, as before.
- **Not seen run:** an account of a live console woken for a newer command.
- **Rejected:**
  - a wake raised at the console for it: the console takes a wake of a messenger's from a runner and no other kind, and a kind of its own is a change on both sides for what the runner can say itself;
  - waiting for the account's next briefing: an account with no briefing set waits as long as before;
  - waking at every start, or again after a while, for an account that did not update: it said why to its manager, and reads the word for nothing.
