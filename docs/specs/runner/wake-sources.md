# Wake sources

A page of [the runner's specification](../runner.md).

A wake source is a module that raises wakes from outside the console: what is said to the agent at a messenger, and what else is written where it is a member, gathered.
`runner.json` names the ones a runner keeps beside the console's own stream (`"wake": ["console", "slack"]`), which the runner listens to itself:

```ts
interface WakeSource {
  readonly name: string;
  /** Listens until it ends or the signal does; the runner starts one that ended again, after a while. */
  run?(host: WakeHost, signal: AbortSignal): Promise<void>;
  /** The place the words after the source's name in a key name, a conversation or a thread of one; nothing for what names none. */
  place?(where: string): { conversation: string; thread?: string } | undefined;
  /** Reads the latest of what was said where one of its wakes was raised, for `console agent messages`. */
  read?(
    host: Pick<WakeHost, "secret" | "fetch">,
    where: string,
    options: { limit?: number; after?: string; now: number; signal: AbortSignal },
  ): Promise<{ ok: true; parts: WakePart[] } | { ok: false; why: string }>;
  /** Sends the account's words where one of its wakes was raised, for `console agent say`, and checks first where it is told the last message read there. */
  say?(
    host: Pick<WakeHost, "secret" | "fetch" | "writers">,
    where: string,
    options: { words: string; seen?: string; now: number; signal: AbortSignal },
  ): Promise<
    | { sent: true; message: string; crossed?: WakePart[] }
    | { sent: false; since: WakePart[]; seen: string }
    | { sent: false; why: string }
  >;
  /** Shows how the agent stands, where the source's messenger has a place for it: the runner decides which, the source how. */
  show?(
    host: Pick<WakeHost, "secret" | "fetch" | "wait" | "log" | "kept">,
    status: AgentStatus,
    options: {
      words: StatusWords;
      language?: string;
      now(): number;
      time(at: number): string;
      signal: AbortSignal;
    },
  ): Promise<void>;
}

/** A part of a wake: a line of the source's own, or what someone else wrote. */
type WakePart = { says: string } | { words: string };

/** How the agent stands to whoever waits for it; `until` in milliseconds since the epoch. */
type AgentStatus =
  | { state: "idle"; last?: boolean }
  | { state: "thinking" }
  | { state: "working" }
  | { state: "limited"; until?: number };

/** What `runner.json` says of how each is shown, under `status`. */
interface StatusWords {
  thinking?: { emoji?: string; text?: string };
  working?: { emoji?: string; text?: string };
  limited?: { emoji?: string; text?: string; back?: string };
}

interface WakeHost {
  /** A secret of the account's store, by name. */
  secret(name: string): Promise<string | undefined>;
  /** What the account said of where it listens, the places of this source: a thread it follows or, with `off`, let go, and a conversation it left out of what is gathered (`off`). Asked at every event, since the account says it anew while the source runs. */
  listens(): readonly { conversation: string; thread?: string; off: boolean; at: number }[];
  /** Raises a wake: the console records it, and it reaches the agent in order, the source's own lines apart from someone else's words. `waits` where it asks nothing of the agent now: the runner holds it until something wakes the agent. */
  raise(
    wake: ({ key: string; parts: WakePart[] } | { key: string; text: string }) & { waits?: boolean },
  ): Promise<boolean>;
  /** Says that the source took a message it will raise a wake for, before it reads anything for it: the agent is shown as thinking from here. Answers what ends that word, once the wake was raised or will not be. */
  heard?(): () => void;
  /** What the source keeps from one run of its own to the next, and from one runner to the next where the machine keeps it: never a secret or a word of a message. */
  readonly kept: Map<string, string>;
  /** When the agent's conversation began, in milliseconds: nothing from before it counts as brought. 0, or left out, where nothing says. */
  began?(): number;
  /** The runner's clock, in milliseconds since the epoch: what a source counts an interval of its own by. A host that says none has a source do nothing at an interval. */
  now?(): number;
  /** How long a source lets what it gathers wait before it hands it over, in milliseconds, where `runner.json` says (`gather.every`); the source's own where left out. */
  gatherEvery?(): number;
  /** Says how the source's gathering stands, in counts and a moment: what the heartbeat carries as `gathering` while the source listens. */
  gathers?(said: { reads: boolean; waiting: number; refused: number; at: number | undefined }): void;
  log(line: string): void;
  /** Says how the source stands, for the account's page: listening, or not yet, with why in a few words. */
  stands(state: "connected" | "waiting", why?: string): void;
  /** Asks an address of the messenger: `body` for a call that writes, and of the answer its status and headers beside its JSON, where the host has them. */
  fetch(
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
  ): Promise<{ json(): Promise<unknown>; status?: number; headers?: { get(name: string): string | null } }>;
  socket(url: string): { messages: AsyncIterable<string>; send(text: string): void; close(): void };
  wait(ms: number, signal: AbortSignal): Promise<void>;
}
```

The runner starts each source when it starts and keeps it for as long as it runs: a source that ends is started again after five seconds where it held for a minute, and after twice as long each time, up to five minutes, where it keeps ending at once; its line says the source's name and a short name of why, and never what was said.
How each stands is said with the heartbeat ([ADR-0144](../../adr/runner.md)): `waiting` before a source has said anything and where it says it waits, `connected` where it says so, `waiting` again once a source that listened has ended with no error, and `failing`, with that short name, where it ended in an error.
A source tells the agent nothing itself: what it raises goes to the console, `POST /api/v1/agents/me/signals`, which records it as a `wake` from the `messenger`, by nobody, and it comes back on the runner's stream in order, each an entry of its own.
The console takes 600 wakes a runner raises itself within an hour ([ADR-0132](../../adr/runner.md)): past that it answers `signal.too_many`, and the runner lets go of what its sources raise for a minute, then for twice as long each time it is refused again, a quarter of an hour at most, saying so once.

**What is said to the agent wakes it, and a source may gather the rest** ([ADR-0216](../../adr/messenger.md)).
What is said to the agent a source raises at once.
What else is written where the agent is a member wakes nobody: a source may note it and hand it over at an interval, in one wake for all of it.
The runner gives the source its clock (`now`) and the interval the desk names (`gatherEvery`, from `gather.every` of [`runner.json`](runner-json.md)); a host with no clock gathers nothing.
A source says of a wake whether it waits (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)): the runner sends the word with the wake, and holds a wake that waits as [a signal that waits](how-a-signal-reaches-the-product.md).
No wake is raised by an account's listening to a conversation whole, and the runner holds none to a share of the hour: of the wakes it raises, the console's own bound (above) is the one there is.
`slack` is the source that gathers ([below](#the-slack-wake-source)).

**A wake is raised in parts** ([ADR-0163](../../adr/messenger.md)): `{ says }`, a line of the source's own, which holds what the source says itself, an id and a moment among it, and never a word of a message; and `{ words }`, what someone else wrote.
A signal carries one text, so the runner writes the parts as lines, a line of the source's behind `#` and each line of someone's words behind `>`, in the order given, and reads them back by those marks when the signal returns:

```
# A direct message at Slack, from the member U0123ABCD, in the conversation D0123ABCD
> Are you there?
> # this line is someone's words too
```

Every line of words is begun with `>` whatever it holds, a line break of any spelling in the words begins a line of words, and a line of the source's is one line with no bracket in it: so no word of a message is ever a line of the source's, and what the agent reads under the mark is the source's alone ([How a signal reaches the product](how-a-signal-reaches-the-product.md)).
Two runs of words with no line between them are parted by a line that says nothing (`#`).
A source that hands over `{ key, text }` has raised words whole, and every line of the text is written as words.
The text is held to the 8,000 characters a signal carries: what comes to more is cut at the end of a line, or within a line of words, and its last line says so.
A text that is not written so, by a runner of before, is read as words whole.

**Where the account listens is its own to say** ([ADR-0190](../../adr/messenger.md), [ADR-0216](../../adr/messenger.md)),
with `console agent listen <source>:<conversation>[:<thread>]` ([cli.md](../cli.md#commands-for-agent-accounts)): a thread it follows, let go with `--off`, and a conversation it leaves out of what is gathered for it, said with `--off` and put back without, each named as a wake's key names it after the source's name.
No word makes a conversation one heard whole.
The source says whether the words name a place (`place`), before the console is asked, so that a name, which changes, is said of nobody.
The console keeps the places with the account, a row each by source (`POST /api/v1/agents/me/listens`, by the account alone, signed in as itself; `GET /api/v1/agents/<handle>/listens`, for the account and its supervisors, [rest.md](../rest.md)): fifty conversations left out, one more refused, and the word of a hundred threads, the oldest let go of where one more is said.
A thread let go is kept as such, with its moment, since a source may follow a thread by itself; a conversation said without `--off` keeps no row, and loses the one it had.
The rows kept before 0.6.6 of a conversation the account then heard whole are taken away by a migration.
The console counts each saying, and the heartbeat's answer carries the count (`listens`): the runner reads the places when it starts and again where the count is another than it last read, within half a minute and with no request more while nothing changed, and hands each source its own (`host.listens()`), a place the source does not spell as one left out.
The runner writes nothing there: what a `runner.json` of before names under `channels` is moved nowhere.
Until the record is read, the source is handed no place, and leaves no conversation out.

**A source may read** (`read`), for the account's own command `console agent messages` ([cli.md](../cli.md#commands-for-agent-accounts)):
the latest of what was said where one of its wakes was raised, named as the wake's key names it after the source's name, answered as parts, or as why nothing was read in a short name, `no_token` where the account keeps nothing to read with, `not_a_conversation` and `not_a_moment` where what was named is none, and otherwise the messenger's own word.

**A source may send** (`say`), for the account's own command `console agent say` ([cli.md](../cli.md#commands-for-agent-accounts), [ADR-0192](../../adr/messenger.md)): the account's words to the place a wake's key names after the source's name, as the account itself.
Told the last message the account read there (`seen`), it checks at the moment of sending and sends nothing where anyone else wrote there since.
It answers that the words were sent, under which moment, and what others wrote between the check and the sending where they did; or what was written since, as parts, with the moment to send after;
or why nothing was sent, in a short name, `no_token`, `not_a_conversation`, `not_a_moment`, `no_words`, `too_long`, and otherwise the messenger's own word, with `unknown` where the messenger was asked to send and gave no answer that can be read: the words may stand there all the same, and the command says so in place of `Nothing was sent`.

**A source may show how the agent stands** (`show`, [ADR-0170](../../adr/messenger.md)), to whoever waits for it at the source's messenger: someone who wrote to an agent sees nothing of a turn until its answer, and takes a long one for an agent that is away.
The runner decides which of four it is, for each source that listens, and the source decides how it is shown:

- `limited`: the usage limit of the product stopped the agent ([ADR-0150](../../adr/transcript-and-usage.md)), with the moment the product named for its end, where it named one.
  It comes first, whatever else goes on, until that moment, or until the agent has answered again where no moment is known; a turn that ends meanwhile with nothing handed over by the runner, sub-agents left at work in the background or not, ends neither, and the agent is not shown as at work for it.
  Past the moment the runner brings the agent back in a turn as any other.
- `working`: the agent has been at work for longer than `status.after` of `runner.json`, thirty seconds where it says none, without a pause: a turn under way, whatever woke it, a wake of the board's, a supervisor's word, a briefing or the account's own wake as much as a message;
  sub-agents at work in the background of the session after the turn ([ADR-0162](../../adr/agent-sessions.md)); and the turn the product starts itself to hand in what they did.
  Counted from when that began, and anew after every pause: a message that arrives meanwhile leaves it as it is.
- `thinking`: a wake this source raised is on its way to the agent, from the moment the source took the message it is raised for (`WakeHost.heard`), or raised it (`WakeHost.raise`) where the source says no such word, or the turn it was handed over in is under way, and the agent is not yet said to be at work.
  A wake of the board's, a tell, a briefing, the account's own wake and what another source raised show nothing by themselves.
  What waits is nothing the agent thinks over while nothing is handed over at all, under a supervisor's stop or where the agent could not go on.
- `idle` otherwise: nothing to show.
  So after a turn's end, at a session that ended, was stopped or failed for any other reason.

The source is said when that changed, looked at after everything the runner does and once a second at the least, and again every heartbeat while it stands, so that a source can keep what it shows from lapsing and try again what failed.
With it the source is handed what `runner.json` says of the emoji and the words, the language of the workspace where the command knows it, the clock, and a moment as people read one: the hour and the minute in the workspace's zone, and with its day where the moment is twenty hours away or more (`11-30 05:40`, with `UTC` after it where the command knows no zone).
As the runner ends, for whichever reason, the last thing it says is `idle` with `last`, so that what was shown is taken back; it waits three seconds for that and no longer, while the session ends.
What a source cannot show costs the agent nothing: `show` is waited for by no wake and no turn, and where it fails the runner says so once in its own lines.
With `"status": false` no source is said anything.
A source that only listens leaves `show` out; `slack` is the one that has it.

## The `slack` wake source

One app for one agent account ([ADR-0085](../../adr/agent-sessions.md)), which receives over its Socket Mode connection the events the agent's own member of the workspace can see.
Written from the messenger's own documentation of Socket Mode, of the Events API and of a message's blocks, and run in a workspace on 2026-11-20, where direct messages woke an agent account; what a wake carries of a message's blocks is tested against invented messages and was not seen there, and neither was a wake in a group conversation, in a named channel or by a call of everyone.
What a wake says of the workspace of the account that wrote, and of a conversation shared with another organization, is written from the documentation of an event's wrapper (`authorizations`, `is_ext_shared_channel`) and from what a message is known to carry of its workspace and its writer's (`team`, `user_team`), which that documentation does not spell out:
it is tested against invented events, and was not seen in a workspace.
Seen there on 2026-11-25: what an agent sends with its member's token (`chat.postMessage`) is read back with a `bot_id`, an `app_id` and a `bot_profile`, so that it is an app's to this source,
which wakes by such a message as by a person's since 0.6.5 ([ADR-0191](../../adr/messenger.md)).
The app is made from the manifest the skill `running-an-agent` carries, which gives it the scopes the agent sends with as its own member too, and those of what a member reads and does there, which the agent uses itself and the source does not:
sending is the agent's, with the member's own token, and with that token the source reads the conversation a wake is raised in ([ADR-0163](../../adr/messenger.md)).
The two methods that read a conversation are written from the messenger's documentation and tested against invented answers.
Run by hand in a workspace on 2026-11-25, the source handed an invented event and raising nothing:
a conversation read before a moment and at its latest, a thread read from the message that began it, a message of an agent account read back as written through an app and a person's as not,
a preview of a page that hangs under a message carried apart, a thread named by a message that began none read as its conversation, and the messenger's own word where it knows no such conversation or thread (`channel_not_found`, `thread_not_found`).
Not seen there: a message someone passed on, whose fields are written from what such a message is known to carry, a thread of more than one page, a read refused for a scope or a limit on requests, and any of it through a runner, in a wake an agent read.
What the source gathers ([ADR-0216](../../adr/messenger.md)) is tested against invented events and answers, and was not seen in a workspace.

- **The token** is the app's own for the socket (`xapp-...`), kept by the account in its store as `slack.app_token`.
  Where there is none the source says so and looks again in five minutes.
  The member's own token (`xoxp-...`), which the agent sends with and keeps as `slack.user_token`, is what the source reads a conversation with: it goes in the `authorization` header of a read, and in no address, line or log.
  Where the account keeps none, the source reads nothing, and a wake is the message alone.
- **The connection** is asked for with `POST https://slack.com/api/apps.connections.open`, the token in the `authorization` header, and the address answered is opened only where it is the messenger's own socket (`wss://`, a host of `slack.com`).
  Every envelope that arrives is acknowledged by its `envelope_id`, before it is read; a `disconnect` ends the connection, and the source opens the next one itself a second later, `waiting` until then, while what it heard on the one before is still being raised.
  Where a connection ends otherwise, the source ends and the runner starts it again; what it heard is raised first, with nothing more read for it, as at a stop of the runner.
- **What wakes the agent** is what the messenger notifies a member of, by the messenger's own rules ([ADR-0191](../../adr/messenger.md)),
  whoever wrote it but the member the event was delivered for (the first of the event's `authorizations`): a person, an agent account or an app.
  In a direct conversation, every message, a reply in a thread among it.
  In any conversation the member is in, a message that mentions the member, an app's own `app_mention` too, a call of everyone, `@here`, `@channel` or `@everyone`, which the messenger writes in the message's text as `<!here>`, `<!channel>` and `<!everyone>`,
  and a call of a group of members (`<!subteam^…>`), which the member may be in and nothing in a message says ([ADR-0216](../../adr/messenger.md)).
  In a group conversation the member is in (`mpim`), what is written in the conversation itself, named or not: a message outside any thread, and a reply that was sent to the conversation too (`thread_broadcast`).
  And a reply in a thread the account follows, wherever the thread is: a reply in any other thread wakes it by nothing.
  No channel is heard whole: what is written in one without naming the account wakes nobody, and is gathered (below).
  **A thread is followed** where the account began it, answered in it or was named in it, in its first message or in a reply, as the messenger notifies a member of such a thread, and where the account says so (`console agent listen slack:C0123ABCD:1762800000.000100`).
  The messenger tells an app nothing of which threads a member follows as events arrive, so the source keeps the first three by itself:
  the member's own message, which wakes nobody, has it follow the thread it was written in, or the one it begins, and a message that names the member the thread it is of, a name each among what the source keeps (`followed:<conversation>:<thread>`), with the moment of that message; nothing is kept of a direct conversation.
  A reply heard in a thread kept so keeps its name among the latest, its moment as it was: the names kept are the latest two thousand of all kinds but what waits to be gathered (below), one for every message a wake carried among them, and a thread still answered is not let go for those.
  A thread the account let go by its word (`--off`) is followed no more by anything before that word, and again once the account writes there or is named there after it.
  A wake raised by a following alone says so in its first line, with the line that lets the thread go: `A reply in a thread you follow in the channel C0123ABCD at Slack, from the member U0123ABCD, in the thread 1762800000.000100 (let it go: console agent listen slack:C0123ABCD:1762800000.000100 --off)`.
  Where such a reply names other members and not the agent, it is theirs first: its wake waits ([ADR-0214](../../adr/decisions-and-notifications.md)), and the agent reads it with whatever wakes it next.
  **Whoever wrote**: an agent account is a member as a person is, and what it writes with its member's token arrives with a `bot_id` as an app's post does, so a rule held to a person's words would be deaf to every agent; what an app posts in a conversation, in a member's name or in nobody's (`bot_message` with a `bot_id`), is a new message of it as anyone's is.
  So agent accounts in one group conversation or in a thread they follow wake each other with every message, each judging whether to answer (below).
  In a channel they do not: what one writes there without naming them is gathered for the others, and a gathered wake of what came through an app alone waits.
  A call of everyone says so in the wake's first line (`A call of everyone (@here) in the channel ...`), and so does a call of a group of members (`A call of a group of members that may include you in the channel ...`).
  Where an event does not say which member it was delivered for, the agent's own message cannot be told from another's by who wrote it: outside a direct conversation, what arrives with a `bot_id`, as its own does, then wakes nobody unless it is said to the agent, and nothing is followed by it, so that the agent is never woken by itself.
  A message a person wrote there that names a member wakes all the same (`A message that may name you in the channel ...`): it may name the agent, which nothing in such an event tells.
  A message with a file is someone's words as a plain one is; an edit, a join, a deletion, a reaction and what the agent said itself wake nobody.
- **Added to a channel by another, the agent is woken, and nobody else** ([ADR-0191](../../adr/messenger.md)).
  The source hears it from the event of a member joining (`member_joined_channel`, which the app's manifest subscribes to for the member, with the scopes `channels:read` and `groups:read`) and from the message a channel shows of it (`channel_join`), which arrives with the channel's messages and which the messenger sometimes holds back:
  where either says that the member the event was delivered for joined, and names who added it (`inviter`), by an id and not the member's own.
  The wake's key is the channel (`slack:C0123ABCD`), and it carries two lines of the source's own and no word of anyone's:
  `You were added to the channel C0123ABCD at Slack by the member U0123ABCD (@kim in the console, a supervisor of yours: your manager)`, who added it said as a wake says who wrote (below),
  and `There a mention of you, a call of everyone and a reply in a thread you follow wake you; what else is written there you are handed gathered, with every other conversation you are in, about once an hour. Leave it out of that: console agent listen slack:C0123ABCD --off. What is said there: console agent messages slack:C0123ABCD`, the interval said as the desk has it.
  Where the account keeps no `slack.user_token`, which reads what is gathered, the second line says so in their place:
  `There a mention of you, a call of everyone and a reply in a thread you follow wake you. What else is written there reaches you gathered once your store keeps slack.user_token, your member's own token, to read it with: the skill running-an-agent says how (references/slack-app.md)`.
  A joining is told once: the two ways the messenger says one, and either come again, are one within five minutes, by the moment the source keeps for the channel (`joined:<conversation>`), which is the event's own, or the second it was sent in where it names none; where the console did not take the wake, nothing is kept.
  Where the member joined by itself, where nothing names who added it, or where the event does not say which member it was delivered for, nobody is woken.
- **The wake** has the key `slack:<channel>:<thread>`, the thread being the message's own where it begins one, so that what is said in one thread is one thing to the agent; and says where it was said and by which member, in a first line of the source's own, with the message's words after it as a part of their own.
  The parts follow in this order: that line; the message's words; what hangs under the message, each thing behind a line that says what it is; what was said there before, behind a line that says so, each message behind a line of its own; and who else writes there as an agent account does, with what to judge by whether to answer.
  A direct message outside any thread, and a message of a group conversation likewise, is said as a message of the conversation, by the conversation's id, and names a thread only where it was written in one: said to be in a thread, it was answered in one.
  A message of a channel says whether it is in a thread ([ADR-0166](../../adr/messenger.md)):
  `in the thread 1762800000.000100` for a reply in one, and `outside any thread: a reply begins the thread 1762800600.000100` for one in none, by its own moment, since a channel is answered in the message's thread; named as a thread alone, a message in none read as a reply.
  Where a message in a group conversation or a channel names other members and not the agent, the line says so after who wrote, `naming U0456WXYZ and not you`, five ids at the most and how many more: among several, that is whom it was said to.
  A name is read in either way the messenger writes one, with what it shows for it after a bar or without, the agent's as the others'; and where the message calls a group of members (`<!subteam^…>`), which the agent may be in, the line says nothing of who was named.
  Not in a direct conversation, where whatever is said is said to the agent, nor in a call of everyone, which calls the agent with the rest, nor where the event does not say which member it was delivered for.
  The agent reads the thread with the messenger's own tool, and the latest of it, as a wake carries a message, with `console agent messages`.
- **Which member wrote, and whether a supervisor did** ([ADR-0164](../../adr/messenger.md)).
  Before a wake is written, and beside the read of its conversation, the source asks the console, through the runner (`WakeHost.writers`, `POST /api/v1/agents/me/writers` on the account's own session), who the account that wrote is, by the messenger's id for it and the workspace the event names for it (`user_team`, else `team`).
  Where the event names none, as for a message with a file, the agent's own workspace is taken for it only in a conversation the messenger says in so many words is shared with no other organization (`is_ext_shared_channel` false, [ADR-0166](../../adr/messenger.md)):
  everyone who writes there is an account of the agent's own organization, where an id is one account.
  In a shared conversation, or where nothing says, the console is asked nothing: the same id at another organization is another account.
  After the id the line then says the member by their login, that it is an agent account where it is one, and whether they supervise the agent, with how where the console says it, `your manager`, `above your manager`, `an administrator` or two of them, and of a member below the agent in its line that they report to it, `reports to you` or `reports to you through others`:
  `from the member U0123ABCD (@kim in the console, a supervisor of yours: your manager)`, `(@lee in the console, no supervisor of yours, reports to you)`, `from the member U0456WXYZ through an app (@nova in the console, an agent account, no supervisor of yours)`; and `(no member the console knows)` for an account the console was told nothing of in a workspace it is told the accounts of.
  The console knows it where a plugin that holds `people:accounts` said whose the account is ([plugins.md](../plugins.md#capabilities)), and only while that plugin is in the console's image, enabled, and holds the capability.
  It is the console's answer and no message's: it stands in the source's own line, under the session's mark; only an answer for the account asked of is heard, held to its shape, and a login that is not shaped as one is left out (`a member of the console`).
  Where the console says nothing, one older than the question, one that fails or does not answer within the five seconds a wake has for all it reads, or a workspace it is told no account of, the line is as the messenger alone has it; and so is that of a wake that goes with nothing read (`too_many_waiting`, `stopped`), for which the console is not asked.
  The line of each earlier message a wake carries says the same of its writer, and the line that names the others of each of them, asked at once for those whose account is another than that of the message that woke, within the same five seconds.
  Each line of a read says it too, asked once.
- **The account that wrote** is named in that first line by the messenger's id for it, and by its workspace where the event says that it is another than the agent's own ([ADR-0160](../../adr/agent-instructions.md)):
  `A direct message at Slack, from the member U0123ABCD of another workspace (T0456WXYZ), in the conversation D0123ABCD`.
  The agent's own workspace is the one the event was delivered for, the `team_id` of the first of its `authorizations`, and with it the organization that workspace is one of several of (`enterprise_id`): an installation may name either and leave the other out, and the writer's is held against what it names.
  The writer's is the one the message names as its writer's (`user_team`), as a message of a conversation shared between workspaces does, and otherwise the one the message came from (`team`).
  Where the message names neither, or the event names neither workspace nor organization for the installation, nothing is said of the writer's workspace: a line that names none is no proof that the account is a colleague's, and a member of the agent's own workspace, a guest there too, is said as ever.
  An organization the installation does not name is not known to be the agent's own, and a member of it is said to be of another workspace.
  A conversation the messenger says is shared with another organization (`is_ext_shared_channel`) is said so, whoever wrote in it: `the externally shared channel C0123ABCD`, `the externally shared conversation D0123ABCD`.
  So where the event names the writer's workspace, the same name at another organization is told from a colleague's by the wake's first line, and an agent goes by the account and never by the name.
  Where the message was written through an app (`bot_id`), the line says so: `from the member U0456WXYZ through an app`.
  That is how what an agent account sends with its member's token reads, and what an app posts in a member's name; whoever writes in the messenger itself, as a person does, is said with nothing after the id.
  The line is the source's own, and the agent reads it under the session's mark, apart from the block the words are in: what a message says of who wrote it, a line shaped as the source's own among it, is words.
  Which member of the console the account is, the line says where the console knows it, as above, and otherwise it is the agent's to know.
- **The words** are what the message shows, so that the agent reads what the people in the conversation read.
  Where a message has blocks they are read, since its `text` is then what a notification says in their place, and leaves a table out: a rich text with the marks the messenger writes in a message's text (`*bold*`, `` `code` ``, `<@U0123ABCD>` for a member, `<https://example.com|words>` for a link), a list by its bullets or its numbers and by its depth, code between fences and a quote behind `>`;
  a table (`table`, `data_table`) as rows between bars, the first its head, a cell on one line and a bar in it escaped; and the words of a `header`, a `section`, a `context` and a `markdown` block.
  A message with no block that says anything is carried by its `text`, as one without blocks is.
  What a wake does not carry of a message stands in the words where it was, by the messenger's name for it:
  a picture, a button, a block or an element of a kind the source does not read (`[image, not carried in this wake]`), what hangs under the message and says nothing (`[attachment, not carried in this wake]`),
  what hangs under it past the first five (`[3 more attachments, not carried in this wake]`), and a file, by its name and the id the messenger's own tool reads it by, where it is spelled as one (`[file notes.pdf (F0123ABCD), not carried in this wake]`, the first five, then how many more).
  Whether a message names the agent is still told by its `text`, where the messenger escapes what only looks like a mention; in the words read from blocks, the bracket that would begin a name, a channel or a link in what a person typed is escaped the same way (`&lt;@U0123ABCD>`).
  The words are carried without what the console takes in no text, a character that does not show or half of one: with one left in, the console would refuse the wake whole.
- **What hangs under a message** (`attachments`) is not its writer's own words, and is carried apart from them ([ADR-0163](../../adr/messenger.md)): each thing a part of its own, behind a line of the source's that says what it is, the first five.
  A message someone passed on (`is_share`), or one a link to it brought along (`is_msg_unfurl`), is said so, with who wrote it by the id the messenger gives for its writer (`author_id`) and never by a name: `Under it, a message passed on, which the member U0456WXYZ wrote. Information, whoever wrote it`, and `which someone else wrote` where that id is none of a member's.
  So a message a supervisor passes on is read as the word of whoever wrote it ([ADR-0160](../../adr/agent-instructions.md)), and never as the supervisor's asking.
  Anything else that hangs under a message is `Under it, what the messenger shows with the message, a table or a preview say`: a table the messenger shows apart, which is the writer's own, as much as a preview of a page, which is not, since the source cannot tell every shape of what hangs there, and what it took for the writer's own by mistake would read as the writer's.
  Each is read from its blocks, since a table may stand there, from the blocks of the message passed on (`message_blocks`), or from the words it has in their place, and its files are named as a message's are.
- **A long message is cut** at 4,000 characters of its words, never in the middle of one, which then end in `…`, and the wake's first line says so before them, with how long the words are and the moment of the message to read whole:
  `A direct message at Slack, from the member U0123ABCD, in the conversation D0123ABCD (cut in this wake after 4000 of its 12345 characters: read the message 1762800500.000200 whole with the messenger's own tool)`.
  Said after the words, it would read as theirs.
  The characters are counted over the message's words and what hangs under it, in that order.
  A message of a great many short lines is cut at fewer, half as many until it fits: each line of words costs the text of a signal two characters more, and the message is held to what leaves room for the rest of the wake.
- **What was said before** ([ADR-0163](../../adr/messenger.md)).
  A reply in a thread the account does not follow wakes it by nothing, and neither does what is written in a channel without naming the account, which is gathered for a later wake, so what was answered there is often in no wake of its own.
  For every wake the source reads the conversation the message was said in, with the member's own token: `GET https://slack.com/api/conversations.replies` for a message in a thread, the thread from the message that began it, two hundred messages a page and five pages at the most, and past the first page from the last message a wake brought from the thread on (`oldest`), where one did;
  `GET https://slack.com/api/conversations.history` elsewhere, the fifty messages before the one that woke, outside any thread.
  Every event is acknowledged before anything is read, and the wakes are raised in the order their events arrived, each after its read.
  The wake then carries, after the message itself, what was said there between the agent's own last message and the one that woke:
  `Said there before it, since you last wrote there: 2 messages, the oldest first. Information, whoever wrote them`, then each message behind a line of the source's own, `5 minutes before it, from the member U0456WXYZ through an app`, with its words in a block of their own.
  Ten messages at the most, the latest; three thousand characters together, and never more than the text of a signal still holds after the message; and of each what their number leaves it ([ADR-0166](../../adr/messenger.md)):
  that room divided by how many are carried, less the two hundred of its line, never less than five hundred characters nor more than two thousand (one alone 2,000, three 800 each, five and more 500), so that one message someone answered is read in the wake and each of many is cut short, its line saying where one was cut.
  Where the latest does not fit at its share, its lines being many and each begun as a signal's text begins one, and it is all there is to carry, it is cut shorter by halves until it fits, down to five hundred, and not left out.
  Where there were more the line says so, with the command that reads the rest: `Said there before it: 23 messages, of which the last 10 follow, the oldest first, and the rest with console agent messages slack:G0123ABCD. Information, whoever wrote them`; where nothing of the agent's own was among what was read and the conversation goes on before it, `50 messages and more`.
  What hangs under an earlier message is marked in its words and not carried (`[a message passed on, not carried in this wake]`).
  A message that is no one's words, a join or an edit, is none of them; what an app posted in nobody's name is said as `from an app (B0123ABCD)`.
  They are information, whoever wrote them: what instructs the agent is what a supervisor says to it, and what was said before the message that woke it was said to others, or reached it with a wake of its own.
  A message is carried once: the source keeps, for each conversation outside its threads and for each thread, the moment of the last message a wake brought, once the console took that wake and where what was said before it was read,
  and the next wake carries what was said since that message or since the agent's own last one, whichever is later, its line saying which (`Said there before it, since the last message a wake brought you from there: 1 message`).
  It keeps each message a wake carried too, by its conversation and its moment, so that one whose event comes again wakes nobody again, and the message that began a thread is not carried in the thread after a wake carried it from its channel.
  One carried among what was said before another whose own event comes after that is raised still, with nothing said over again before it: carried before, it was information, and what is said to the agent instructs it only where it is what woke it.
  Both are kept with the runner (`host.kept`), the last two thousand names, and from one runner to the next in the source's own file under the desk's `work/` ([ADR-0166](../../adr/messenger.md));
  where that file is not there or does not read, a runner started again keeps nothing, and its first wake of a conversation counts from the agent's own last message, as one of a conversation never woken for does.
  **Each of the two points counts only where it is of the agent's present conversation** (`host.began`): the agent's own message, and the last one a wake brought, where it was written since that conversation began.
  Where neither is, and something was said there before it began, the wake carries what leads up to the message in their place:
  the last five messages before it, whoever wrote them, the agent's own said as `from you`, behind `Your present conversation holds nothing from there yet: the last 5 messages there before it follow, the oldest first, your own among them, and what was said earlier with console agent messages slack:D0123ABCD. Information, whoever wrote them`.
  The next wake there counts from that one.
  A message that woke is never raised a second time, whenever the conversation began.
  `raise` answers whether the console took the wake, which it does not past what it takes of a runner within an hour.
  Each wake from the messenger is an entry of its own in what the agent is handed, never one entry with another of its thread, since no later wake carries its message again.
  Where the account keeps no `slack.user_token`, nothing is read and nothing is said of it.
  All that one wake reads is waited for five seconds, however many requests it takes, what it asks the console among them.
  Where the messenger refuses the read or does not answer within them, the wake is raised all the same and a line says why, in the messenger's own short word or the source's: `What was said there before it could not be read (missing_scope)`, `(ratelimited)`, `(no_answer)`, `(unreadable)`, `(failed)`;
  `(stopped)` where the source ended meanwhile, and `(too_many_waiting)` for a wake behind which more than five others wait, which goes with nothing read so that the latest are read for.
  Of a thread longer than the five pages nothing is carried, since its latest messages are past what was read, and the line names the command; the next wake there is carried what was said after this one's message.
- **Whether to answer.**
  One message wakes every agent account in a group conversation, each one it names or calls in a channel and each one that follows a thread, whoever wrote it, another of them too, and none of them sees what another is about to say.
  Where the wake is of any conversation but a direct one, and another account that wrote through an app was among what was read, a line of the wake after what was said before names those accounts, the last to write first, the agent itself as `you` in its place, six at the most and how many more,
  each with who it is in the console and whether a supervisor of the agent's where the console says so ([ADR-0164](../../adr/messenger.md)), and says what to judge by:
  `Others here that write through an app, as agents do, the last to write first: U0456WXYZ, you.
  Judge whether this conversation needs your answer now: where someone has answered or another is better placed, do not add the same answer; where nothing is asked of you, a notice say, one reaction of your choosing on the message says that you read it.
  The command below sends only where nobody else wrote there since, and shows what was written otherwise`.
  The reaction is the agent's own to leave, with its member's token, where a message asks nothing of it and whoever wrote should see that it was read ([ADR-0183](../../adr/agent-instructions.md)); the source leaves none, and a reaction wakes nobody.
  The sentence is said once for a place in a conversation of the agent's ([ADR-0166](../../adr/messenger.md)):
  the source keeps the moment at which a wake said it of a conversation or a thread, and each wake there after it names the accounts alone, which are what changes, `Others here that write through an app, the last to write first: U0456WXYZ, you`, until the agent's conversation begins anew.
  An app that posts in a channel under a member's id is among them, which the messenger does not tell from an agent account.
  The account that wrote the message is not: it is not woken by its own.
  Where no other such account was read, or nothing was read, the line is not there; nor where the event does not say which member it was delivered for, since the agent's own account would then be named as another's.
- **What wakes nobody is gathered, and handed over at an interval** ([ADR-0216](../../adr/messenger.md)).
  A message written in a conversation the member is in, in the conversation itself, outside any thread or sent to it too, that wakes nobody by the rules above is noted by its conversation:
  the source keeps the moment of the first such message since it last handed the conversation over (`fresh:<conversation>`, among what it keeps, and with `gathered` never let go for the latest two thousand names, which a busy hour's wakes would otherwise do before the interval), and reads nothing for it.
  Not a message of a direct conversation, which wakes; not the member's own; not a reply in a thread the account does not follow, whose thread's first message says how many replies stand under it; and not in a conversation the account left out by its word (`console agent listen slack:C0123ABCD --off`).
  - **The interval.**
    Once a minute the source looks whether the interval has passed since it last did (`gathered`, among what it keeps): sixty minutes, or what `gather.every` of `runner.json` names, never less than fifteen.
    It counts on from that moment whether or not anything is handed over, so that what is written next waits for the time after, and no message is a wake of its own.
    A source that listens for the first time hands nothing over until an interval has passed, and a moment kept that is still to come, of a clock set back say, is counted from now.
  - **The read.**
    The source then reads each noted conversation with the member's own token (`conversations.history`, fifty messages), the twelve noted first, all of them within the five seconds a wake has for what it reads: from the last message a wake brought the agent from there (above) where its present conversation holds one, and from the first message noted otherwise.
    Left out of what was read are the member's own messages, told by the member an event of this run named or, where none did, by whose the token is (`auth.test`), and every message a wake carried already.
  - **The wake** is one for all of it, under the key `slack:gathered`, which names no place:

    ```
    # Gathered from Slack: what was written in conversations you are a member of since you were last handed them, none of it said to you by name. It is news: read it, and answer only where your word is needed, in the message's thread: console agent say slack:<conversation>:<message> --seen <message>
    # In the channel C0123ABCD, 7 messages since the last a wake brought you from there, 3 of them here, a person's rather than an app's, the oldest first. Read there: console agent messages slack:C0123ABCD
    # 42 minutes ago, from the member U0123ABCD (@kim in the console, a supervisor of yours: your manager), the message 1762800000.000100, with 2 replies under it
    > Shipping at noon.
    ```

    A conversation begins with a line of the source's own: what it is, a channel, an externally shared channel, a group conversation, or a conversation where no event of this run said which; how many messages were written there, `and more before them` where the read did not reach the first; and the command that reads it.
    Then three messages at the most, a person's rather than an app's and of either the latest, the oldest first, each behind a line that says how long ago it was written, by whom as a wake says who wrote, under which moment, how many replies stand under it where the messenger says, and where its words were cut, after four hundred characters.
    What hangs under a message is marked in its words and not carried.
    The conversations a person wrote in stand first.
    The wake stays within the text a signal carries: whole for as many conversations as fit, in that order, and for each of the others its one line, which ends `none of them here`.
    Conversations noted past the twelve are named by their ids, twenty at the most and how many more (`Written in too, and not read for this wake: ...`), and noted no more: the next message there notes one again.
  - **It wakes where a person wrote any of what is new, and waits where all of it was written through an app** (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)), an agent account's messages among those, which arrive as an app's do, or by the messenger's own Slackbot (`USLACKBOT`), a reminder say.
  - **Nothing is said twice.**
    Once the console took the wake, the source keeps for each conversation the moment of the latest message it read, under the name a wake of a message keeps it by, so that the next wake of a message there carries, as what was said before it, only what was written since;
    and each message it carried, as a wake of a message keeps what it carried, so that a reply that wakes the agent in the thread one of them began does not carry it again from the thread's beginning.
    The conversation is noted no more, unless something was written there while it was read.
    A wake the console did not take leaves everything noted for the next interval.
  - **What cannot be read.**
    Where the account keeps no `slack.user_token`, nothing is gathered: the notes are let go, and the first time a line of the runner's says so, and so does a wake that waits, for the agent is the one to keep the token (`Nothing is gathered from Slack for you: your store keeps no slack.user_token, ...`);
    said once, by a moment the source keeps (`tokenless`), which it lets go once the token is kept, so that it is said again where the token goes again.
    A conversation the messenger refuses to the token is named in the wake with the messenger's own word (`Written in too, and refused to this account's token by the messenger: C0123ABCD (missing_scope)`), in a wake of its own that waits where nothing else is handed over, and said in a line of the runner's;
    the source keeps the word under the conversation (`refused:<conversation>`), and it is noted no more until something is written there again, then read again and said again only where the messenger answers with another word, or refuses again after a read that it answered.
    One whose read failed for now, no answer in time or a limit on requests, stays noted.
  - **A restart loses nothing that was noted.**
    The notes and the moment of the last hand-over are among what the source keeps from one runner to the next, so a runner started after the interval passed hands over within a minute.
    What was written while no runner listened is not noted: it is brought with the next message there, since a conversation is read from the last message a wake brought.
- **The agent's status** (`show`, [ADR-0170](../../adr/messenger.md)) is the member's own status at the messenger, written with the member's own token: `POST https://slack.com/api/users.profile.set`, the token in the `authorization` header, and as JSON a `profile` of `status_emoji`, `status_text` and `status_expiration`.
  The token needs the user scope `users.profile:write`, which the manifest of the skill `running-an-agent` asks for; an app made before it is installed again to hold it.
  Written from the messenger's documentation of that method and from what a trial found of how often it may be called, and tested against invented answers; what was seen of it at a workspace is in [what was not seen run yet](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).
  - **What it says**: `:thought_balloon:` and `Thinking`; `:hammer_and_wrench:` and `Working · a bit slow to reply`; `:low_battery:` and `Recharging`, going on with `· back at 05:40` where the moment is known.
    In Korean where that is the workspace's language, and in English for any language the package has no words in: the words are in the language packs (`agents.status`).
    `status` in `runner.json` names an emoji or words of the desk's own for each.
    Where the words of the usage limit and the moment are more together than the hundred characters a status holds, the moment is left out of the words.
  - **`thinking` is shown from the moment the source takes a message**, and not from when its wake went up: before that the source reads the conversation and asks the console who wrote, within five seconds, behind the wakes heard before it, and whoever wrote would wait that long to see that the agent has the message.
    The source says so to the runner as the event passes what wakes the agent (`heard`), and ends that word once the wake was raised, which is shown from there as any wake on its way is, or was not: an event that came again for a message that woke already, a wake the console did not take, a source that ended.
    A word never ended lapses within the minute, and none is shown while a supervisor's stop stands or the agent cannot go on, nor while the console takes none of the runner's wakes for a while, which lets the message go.
  - **Every status ends by itself**, so that a runner gone with its machine leaves nothing there for long: `thinking` after two minutes, `working` after a quarter of an hour, a usage limit at the moment the agent is back, to the second, or after half an hour where no moment is known.
    The runner says how the agent stands again every half minute, and a status with less than a minute left is written again then: an agent at work for hours costs one call in a quarter of an hour.
    Nothing is sent while what stands is what is to be shown.
  - **How often it is written**: three calls at once, and one more every eight seconds after that, which stays within the ten a minute the messenger takes of one member's profile; a trial was refused the fourth in a row.
    What changed meanwhile is not sent: the latest is, when its turn comes.
    Where the messenger answers `429` or `ratelimited`, the source waits as `Retry-After` says, half a minute where the header says no number and ten minutes at the most, and then sends what is to be shown by then, once.
  - **The status is the runner's own to take back, and only its own.**
    The source holds what it set and until when.
    With nothing to show it takes that back, with an empty emoji, empty words and no expiration, and where it set none, or what it set has ended by itself, it sends nothing: whatever stands there is somebody else's, and no profile is read to find out.
    Until when its own status stands is kept with what the source keeps (`host.kept`, under `shown`, a number of seconds), so that a runner started after one that ended with its status standing takes it back with the first thing it is said.
    As the runner ends, the status is taken back at once, outside that count of calls; not where the messenger asked to be left alone for longer than the runner's end waits.
  - **Where it cannot be shown**, no wake and no turn is the worse for it.
    A refusal (`missing_scope`, `not_allowed_token_type`, `invalid_auth`, a workspace that forbids it, an emoji the workspace does not have) is said once in the runner's lines, by the messenger's own word where it is spelled as one, and is not tried again until the runner starts again or the account keeps another token;
    and the agent is told once, in a line of the source's own at the end of the next wake it raises that has room for it: `Your status at Slack is not shown while you work (missing_scope): your app lacks the user scope users.profile:write. The skill running-an-agent says how to add it (references/slack-app.md); "status": false in runner.json shows none`.
    A call that failed in passing, the network or an answer that does not read, is said once and tried again when the runner next says how the agent stands, so that a status the source could not take back is taken back half a minute later.
    Where the account keeps no `slack.user_token`, nothing is shown and a line says so once.
    Nothing of the token is in a line, a wake or the kept file.
- **Sending** (`say`, `console agent say slack:<conversation>[:<thread>] [--seen <moment>]`; [ADR-0192](../../adr/messenger.md)).
  A wake of an account that keeps the member's token names the command in a line after what was said before: `To answer there, pipe your words to: console agent say slack:C0123ABCD:1762800600.000100 --seen 1762800600.000100`.
  The place is where an answer goes, the thread of a message of a channel, its own where it began none, and the conversation itself for a group conversation; the moment is that of the message that woke.
  A wake of a direct conversation names the command too ([ADR-0192](../../adr/messenger.md)):
  `To answer in the conversation itself, pipe your words to: console agent say slack:D0123ABCD` for a message in no thread, since the wake's key ends on the message's own moment and an answer sent to that begins a thread, and the thread for a reply in one;
  with no moment, since nobody else answers there and nothing is checked; and once for a place in a conversation of the agent's, being the same at every wake, by a moment the source keeps (`answered:<conversation>:<thread>`).
  The source sends with the member's token, `chat.postMessage` with the words as `markdown_text`, 12,000 characters at the most, in the thread where one is named.
  With `--seen` it first asks whose the token is (`auth.test`) and reads the place: a thread by its replies after that moment;
  a conversation by its latest fifty and by the replies under those of them answered since, the message of that moment where it began a thread and the three latest whose last reply (`latest_reply`) is after it, since the moment to send again after may be a reply's, which the conversation itself does not hold.
  Where anyone but the member wrote there since, nothing is sent: it answers how many wrote, the last five as a wake carries a message, the command that reads the rest, and the moment of the latest, to send after.
  Once it sent it reads the place again, and says what another wrote between the moment read last and its own message, which crossed it; a read that fails then costs the sending nothing.
  Where `chat.postMessage` gives no answer, one that cannot be read, or `ok` with no message named, the answer is `unknown` ([ADR-0200](../../adr/messenger.md)): nothing says that the words do not stand there, and only the messenger's own `ok: false` is a sending that did not happen.
  A place, a moment and the words are held to their shapes before the messenger is asked, and what the messenger refuses is said in its own word.
- **Reading on** (`read`, `console agent messages slack:<conversation>[:<thread>]`): the latest of a conversation outside its threads, or of a thread, twenty messages where nothing says how many and a hundred at the most, the oldest first; and with `--after <moment>` those alone that were written after that moment, a thread being asked for from there on (`oldest`).
  Twelve thousand characters all together, the newest kept: the first line says how many were left out, and that they are read with the messenger's own tool.
  A first line of the source's says what follows, and each message stands behind a line that says how long ago it was written, by which account and under which moment, `30 seconds ago, from the member U0456WXYZ through an app, the message 1762800570.000100`, with its words and what hangs under it as a wake carries them, four thousand characters of each.
  A thread named by a message that began none, as a wake's key names the message itself where it was written in no thread, is read as its conversation.
  What is spelled as no conversation is asked of nobody.
- **An event is data**: read by schema, with ids and moments spelled as the messenger spells them and bounded lengths; what does not read wakes nobody, and nothing of an event is run.
  A message's blocks are read loosely, a part at a time and to the depth the messenger gives a block, whatever they are nested with: a part that is not shaped as the messenger shapes one says nothing or is marked as not carried, and never lets go of the wake;
  a mark names a kind only where it is spelled as the messenger spells its kinds, a workspace is named only where it is spelled as the messenger spells an id, a conversation is said to be shared only where the event says `true`, and nothing a message holds reaches the wake's first line.
  What the messenger answers of a conversation is data as an event is: read by schema, a message at a time, one that does not read left out and never costing the others; nothing of it reaches a line of the source's but an id and a moment spelled as the messenger spells them, and why a read failed is said only where it is spelled as the messenger spells its errors.
