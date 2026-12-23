# Signals

A page of [the runner's specification](../runner.md).

A signal is a record of the console's, numbered per agent account from 1, whoever raised it:

```json
{
  "number": 8812,
  "kind": "tell",
  "by": { "id": "...", "login": "jane", "name": "Jane" },
  "agent": "Claude Code",
  "plugin": null,
  "source": "person",
  "key": null,
  "text": "Hold the release until the migration is checked.",
  "set": null,
  "attachments": [],
  "at": "2026-11-10T14:02:11.000Z"
}
```

- `kind`: `wake` (there is something to do), `tell` (a supervisor's words), `interrupt` (stop the current turn, then take these words, or with none what it was sent and has not taken), `stop`, `restart`, `reset`, `set` (the model and the level of effort, in `set`: `{ "model", "effort" }`, the whole choice from then on, either `null` for the product's own).
- `by` is the member who sent it, with the `agent` and the `plugin` they acted through, or `null` for the console itself.
- `source`: `person` (a supervisor's own signal, or the account's own, a wake or a reset it sent itself), `board`, `schedule`, `messenger`, or `console` (the console's own housekeeping), with a reference in `key` (`#412`, `day`, a thread, `services`).
- `text` is a paragraph of up to `MAX_SIGNAL_LENGTH` characters; `attachments` the files sent with a `tell` or an `interrupt`, each `{ "id", "name", "size", "contentType" }`: up to 8, of any kind, within the bound on a file together;
  a picture is one by its bytes whatever it was called, and a file called a picture that is none is `application/octet-stream` ([ADR-0095](../../adr/agent-sessions.md)).
- `waits`, said as `true` and otherwise left out ([ADR-0214](../../adr/decisions-and-notifications.md)): the signal begins no turn.
  Whoever raises it says so, of a `wake` or a `tell` alone: the board by what it tells ([the board's wakes](the-boards-wakes.md)), a supervisor with `--waits` on a tell, a wake source with `"waits": true` beside the wake it raises.
  A runner holds such a signal while no turn is under way, begins no session for it, and hands everything it holds over, the oldest first, with the first message that begins a turn after it, within the bounds of a message.
  While a turn is under way it is handed over where the product takes a message within a turn, and only while a tool call of the agent's own is under way ([How a signal reaches the product](how-a-signal-reaches-the-product.md)), and held where it takes one only when the turn is over, until something that wakes goes with it.
  A signal held is not delivered and none after it is counted before it, so `delivered` stays one number; a runner started again is sent it again, and holds it again.

`POST /api/v1/agents/<handle>/signals`, for a supervisor, with a session or a token, takes `{ "kind", "text", "set" }` and answers `201` with the signal; with files it is a form, the part `signal` with what the JSON would say and a part `file` for each.
A `tell` needs words; an `interrupt`, a `stop`, a `restart` and a `reset` take them for the agent; `set` takes `{ "model", "effort" }`, one or both, a field left out staying as it is and `null` meaning the product's own again, each among those the runner last offered, where it offered any (`signal.not_offered`).
A `stop` sets the agent's state to `stopped` at once, by whoever sent it, and it stays so until a supervisor sends a `restart` or a `reset`, whatever the runner says meanwhile.

`GET /api/v1/agents/<handle>/signals?before=&limit=` reads the record, the newest first, for the account's supervisors,
within the transcript's window and every signal not delivered yet ([ADR-0245](../../adr/transcript-and-usage.md)), and `GET /api/v1/agents/me/signals` the whole of it for the account itself.
A signal is not an event of the board's feed.
Sending, the record and the stream are built on the console's side.

`GET /api/v1/agents/me/signals/stream?after=<number>` is the runner's: a stream of server-sent events, each `signal` with a signal as its data and its number as its id, from the number after `after` on, in order; a comment every fifteen seconds keeps the connection known to be alive.
For the account on its command's session, and ended when that session is.
It is one of the streams the account holds: one more than a member may hold at once (`MAX_STREAMS_PER_PERSON`) is `feed.too_many` (`429`, with `retry-after`), as the stream of what changed (`GET /api/v1/changes`) is.
The runner connects again from the last number it delivered, in `after` or as `Last-Event-ID`, so that nothing is lost and nothing is counted as delivered twice;
a signal it raised itself, from a wake source on the machine, it reports with `POST /api/v1/agents/me/signals` (`wake` alone, from the `messenger`, with its `key`), and receives back in order like any other ([Wake sources](wake-sources.md)).

`interrupt` and `stop` are for the session open when they are sent.
An interrupt that finds a turn of that session under way stops it and gives its words at once; one that finds none, the turn done already or the session another, stops nothing, and its words are read as a tell's are.
An interrupt with no words gives none ([ADR-0098](../../adr/agent-sessions.md)): it stops the turn so that what the agent was sent and has not taken is read now.
The runner hands over at once what it still held, stops the turn by what the product has for that, and writes who interrupted on the session's record, a `person` event of the kind `interrupt` with no text; with no turn under way it stops nothing and writes nothing.
A stop that stands at the console and that a runner never received, sent before it started, is said by the heartbeat's answer, and held all the same.
