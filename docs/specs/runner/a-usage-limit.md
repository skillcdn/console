# A usage limit

A page of [the runner's specification](../runner.md), beside [A session's life](a-sessions-life.md).
What an agent does itself as its allowance runs short is [several-tasks.md](../../../skills/running-an-agent/references/several-tasks.md) of its skill.

## When the limit is reached: waited out, and brought back

- **A usage limit is waited out, and the runner brings the agent back by itself** ([ADR-0150](../../adr/transcript-and-usage.md)).
  A product whose subscription is used up until a window of it resets refuses every request, of the session and of its sub-agents alike.
  The driver says so (`usage_limit`), with when the limit resets where the product says.
  The account stands as `failed` with that reason and that moment, said to its manager with the window the limit stands in where the product said which ([ADR-0232](../../adr/transcript-and-usage.md)), the transcript says it in a line, and the runner keeps the limit in its state file.
  What arrives by itself meanwhile is kept and not handed to a product that refuses it.
  What the agent was handed and never answered when the limit stopped it is handed over again: a message the product had not taken, which was never delivered, and one it took after the agent last said or did anything, which the record has as delivered:
  the runner writes its number in its state file, and a runner started meanwhile reads the stream from before it and takes its words once more, whatever its kind.
  **What the product took stands in the conversation the agent goes on in, and is named, not said a second time** ([ADR-0166](../../adr/messenger.md)):
  one line ahead of the rest, `[console k3f9a2 · above in this conversation, handed to you before and not said again: #8812, #8813 (console agent signals me reads them)]`, those in a row as a range, forty ranges at the most and how many more, and the runner's words on the limit say that it stands above.
  What the product never took is said whole.
  On a desk of the runner's own machine a signal is named only in the session whose product took it, and only where the driver vouches that what it said was taken stands in the conversation (`can.holdsTaken`: `claude` and `codex`, and not `acp`, which says a message taken as it hands it over): until it was named, the conversation is let go or put in fewer words, or the session ends.
  So it is too where a supervisor's signal, tried ahead of the reset, ended the limit first: the runner then says of it that the turn ended before the agent was done with it.
  A session begun after, a runner started meanwhile and a driver that does not vouch say such a signal whole, since nothing says before a session's first message whether its product went on with the conversation; what was taken before the product put the conversation in fewer words is said whole too.
  **Under a desk that is away it is named in every session, and said whole in none** ([a-desk-away.md](a-desk-away.md#a-message-a-turn-began-with), [ADR-0384](../../adr/agent-sessions.md)): a turn began with it where the product works, the driver prints nothing of what the agent ran there, and a session begun after goes on in that conversation by its name.
  So it is in the session a supervisor's `restart` begins and under a runner started meanwhile, which reads in the state file how each signal stands (`told`), and whatever the agent had said in the turn the limit ended.
  It is said whole there only where the conversation holds it no more, let go at a reset or with a new day, begun anew by the driver, or put in fewer words, with the word that a turn had begun with it.
  A picture that came with a signal that is only named is not handed over again.
  A minute after the moment the product named, or after the cool-down where it named none, one that is past or one more than thirty-two days off, which is further than any window lasts and is taken for a number read wrongly, twice as long after each refusal, the runner hands the agent a message of its own, with nothing to deliver too;
  it looks for that moment by the clock at every heartbeat as well, since a timer that counts no time the machine sleeps in rings late:

  ```
  [console k3f9a2 · runner]
  Your product's usage limit stopped you at 2026-11-10T13:02:40+09:00: your turn ended where it was, and so did every sub-agent it had started, since they draw on the one allowance. The limit reset 2026-11-10T15:30:00+09:00, and the runner brings you back by itself. Go on with what you were doing: look at what each sub-agent left before you start it again. What reached you meanwhile follows, in the order it came, what you were handed as the limit was reached and had not read among it.
  ```

  Where the limit ended no turn that is known of, a call alone being refused under a desk away, the first sentence says `what you were being handed was refused` in place of what ended, and the one on going on is left out.
  The signals follow under their own headers, or the line says that nothing reached the agent.
  It goes on in the conversation it was stopped in, whatever `conversation` says of a new day, in the open session or in one begun for it.
  A supervisor's signals are tried at once meanwhile, as for any agent that cannot go on, and alone: what else is kept stays kept, and undelivered, so that the console sends it again to a runner started meanwhile.
  What the account sent itself, a wake it keeps for later or one that comes again, is no supervisor's word and waits with the rest, unlike where the agent could not go on for another reason.
  The line then says that the limit may still stand and that the rest follows when the runner brings the agent back.
  Each is tried so once: one the product refused, and one the agent had been handed and had not read when the limit stopped it, waits for the reset with the rest, and what arrives afterwards hands it to nobody again.
  A product that ends before it answered the runner's word that it is back, or refused it, is owed that word still, and what the word was handed with and the product did not take is kept with it: the runner hands both over again, at the moment it waits for or after the cool-down where that is past.
  Which of a supervisor's signals were tried ahead is kept by the runner while it runs: one started meanwhile tries each once more; a `restart` or a `reset` starts the agent whatever the limit said.
  The agent stands as `failed` until it says or does something again, and as `running`, `resumed`, from then on: a message handed over is not an agent that is back.
  Neither is a turn that ends meanwhile and that the runner handed nothing for, the one the limit cut or one the product began by itself for what a sub-agent left in its background, which the limit refuses in turn: it says nothing of the allowance, so the limit stands with its moment, what is kept stays kept, and the runner tries when it was going to.
  Only a turn the runner's own try began ends the limit by completing: one that completes after the product said that it took the message with the runner's word (`taken`).
  A turn that ends after that message was handed over and before the product came to it, one under way when a supervisor's word was tried ahead of the reset say, is none the try began, and the limit stands as before the try.
  A refusal that follows no try of the runner's, of a message the product still had on its input, is the same stretch and is said once.

## Before the limit: the word at 80% and 90%

- **Before the limit the agent is told how much of its allowance is used** ([ADR-0150](../../adr/transcript-and-usage.md)).
  A driver says what its product says of each window, whenever it says so.
  Once a window is 80% used, and once it is 90% used, the runner tells the agent, under its own header (a window a driver says is `apart`, a quota kept for another model under Codex, is shown on the account's pages and tells the agent nothing):

  ```
  [console k3f9a2 · runner]
  Your product's allowance is 81% used in its 5-hour window, which resets 2026-11-10T15:30:00+09:00. Everything signed in with it draws on it, each sub-agent you start too. At the limit your turn ends where it is and you answer nobody until the reset; the runner brings you back then by itself, with what reached you meanwhile. Nothing is asked of you now. Plan by it: where someone waits on you, or work would be cut in the middle, say so and leave it where you can pick it up, before then.
  ```

  A window of a part of the allowance, one model's week, is said in a sentence of its own, alone or after the plan's: what it counts, and nothing of what to do, since that limit is the model's and what the agent makes of it is its own to decide.

  ```
  [console k3f9a2 · runner]
  Your product's allowance for one model is 80% used in its weekly fable window, which resets 2026-11-15T10:00:00+09:00. Requests to that model alone are counted on it, beside the plan's own windows. What you do about it is yours to decide.
  ```

  At once, in the open session: read after the tool call under way where a turn is under way, and in a turn of its own where none is, which is the one turn the runner begins for it.
  Sub-agents left at work spend the allowance after the session's own turn ended, and a word kept for the next message may come after the limit.
  What cannot be said, under a usage limit say, is not counted as told, and is said at what the product says next.
  Once for a mark of a window: what was told stands until the moment the window named has come and the product names a later one, or none, or until its share is below 80% again, and a window that passed both marks between two looks is told at the higher alone.
  A moment that is past and named again is the same window still, a clock that runs ahead of the product's say: told of at every look, each telling outside a turn would be a turn that spends the allowance it speaks of.
  A window the product itself calls near its limit, with no share, is told as that.
  The transcript says in a line that the agent was told.
  A window that names no reset is let go once the product has not said it for eight days, a day more than the longest window lasts, so that what a plan counted before it changed does not stand for good.
  The runner keeps what it told in memory alone, and a product that says nothing of its allowance is told nothing of: the marks are the runner's, and neither `runner.json` nor the desk's template names them.
