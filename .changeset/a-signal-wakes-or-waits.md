---
"@skillcdn/console": patch
---

A signal for an agent account either wakes it or waits (ADR-0214). One that waits begins no turn: the account's runner hands it over with the next signal that wakes, or within a turn under way. A turn reads the account's whole conversation again, so one is begun only by what asks something of the account.

- **The board** sends news as a signal that waits: a task of the account's own moved, changed or put away, a task given to it that is not its to begin now, and the word that an account under it runs again or stopped at its product's limit. What asks something wakes as before: work to begin, a comment, a decision, an answer, an account under it that stopped, was refused, failed or fell silent. Whether a signal waits concerns an agent account alone: what a person is told of is not changed by it.
- **A supervisor** says it of a tell: `console agent tell <handle> "<words>" --waits`, for a word that changes nothing of what the account does now. Of another kind it is refused.
- **`console agent signals`** marks a signal that waits (`wake (waits)`), and the account's page says of a word that waits that it is read with whatever wakes the agent next, where no tool call of a turn under way takes it sooner.

For a console or a runner of one's own: a signal carries `waits`, said as `true` and left out otherwise (`RestSignal`); `restSignalInputSchema` takes it for a `tell`, and `restRunnerWakeSchema` for a wake a runner's own source raises. `notificationWaits` says which kinds of notification wait. A console of before drops the field from what it is sent and says it of no signal, and a runner of before wakes for every signal, so each reads the other. `TalkWaiting` takes `why: "next"`, with its words in both languages.
