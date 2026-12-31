# Wake sources

A page of [the runner's specification](../runner.md).

A wake source is a module that raises wakes from outside the console: what is said to the agent at a messenger, and what else is written where it is a member, gathered.
The account's settings name the ones a runner keeps beside the console's own stream (`wake`, as `["console", "slack"]`, [An agent account's settings](settings.md)), which the runner listens to itself.
One more is the runner's own and in nobody's settings, `consoles`: what the other consoles the account is a member of have for it ([Another console an account is a member of](other-consoles.md)).

```ts
interface WakeSource {
  readonly name: string;
  /** Listens until it ends or the signal does; the runner starts one that ended again, after a while. */
  run?(host: WakeHost, signal: AbortSignal): Promise<void>;
  /** The place the words after the source's name in a key name, a conversation or a thread of one; nothing for what names none. */
  place?(where: string): { conversation: string; thread?: string } | undefined;
  /** The account the words after the source's name in a word of a writer name, as its wakes spell whoever wrote; nothing for what names none. */
  writer?(named: string): string | undefined;
  /** Reads the latest of what was said where one of its wakes was raised, for `console agent messages`. */
  read?(
    host: Pick<WakeHost, "secret" | "fetch" | "writers">,
    where: string,
    /** `most` characters of each message, whole where nothing says it; `line` makes a command the account runs next of the one it is given, with the console and the account as they were named. */
    options: { limit?: number; after?: string; most?: number; line?(command: string): string; now: number; signal: AbortSignal },
  ): Promise<{ ok: true; parts: WakePart[] } | { ok: false; why: string; says?: string }>;
  /** Sends the account's words where one of its wakes was raised, for `console agent say`, and checks first where it is told the last message read there. */
  say?(
    host: Pick<WakeHost, "secret" | "fetch" | "writers">,
    where: string,
    options: {
      words: string;
      seen?: string;
      /** A thread to open by this name and send the words into, and whether only its members read it. */
      thread?: string;
      private?: boolean;
      line?(command: string): string;
      now: number;
      signal: AbortSignal;
    },
  ): Promise<
    | {
        sent: true;
        message: string;
        /** In how many messages the words went, where in more than one; the place a thread was opened at; what is said beside. */
        parts?: number;
        place?: string;
        notes?: string[];
        crossed?: WakePart[];
      }
    | { sent: false; since: WakePart[]; seen: string }
    | {
        sent: false;
        why: string;
        unknown?: boolean;
        /** The source's own sentence for it, with what the account can do. */
        says?: string;
        /** Where some of the words stand: how many of how many messages, the last of them, the words not sent, whether they are to be written otherwise, how many characters of the words given stand, the place what is left goes to where it is another. */
        stands?: { parts: number; of: number; seen: string; rest: string; otherwise?: boolean; chars?: number; place?: string };
        notes?: string[];
        crossed?: WakePart[];
      }
  >;
  /** Who alone reads what is said at a place, beside the account itself: the other end of a direct conversation, by each workspace the console may know them by. */
  onlyReader?(host: Pick<WakeHost, "secret" | "fetch">, where: string, options: { signal: AbortSignal }): Promise<{ workspace: string; account: string }[]>;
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
/** A part of a wake as it is raised: `outside` where a line names who wrote and that is somebody outside the organization. The runner goes by it in what it says of such people; it is in no text. */
type RaisedPart = WakePart | { says: string; outside: boolean };

/** How the agent stands to whoever waits for it; `until` in milliseconds since the epoch. */
type AgentStatus =
  | { state: "idle"; last?: boolean }
  | { state: "thinking" }
  | { state: "working" }
  | { state: "limited"; until?: number };

/** What the account's settings say of how each is shown, under `status`. */
interface StatusWords {
  thinking?: { emoji?: string; text?: string };
  working?: { emoji?: string; text?: string };
  limited?: { emoji?: string; text?: string; back?: string };
}

interface WakeHost {
  /** A secret of the account's store, by name. */
  secret(name: string): Promise<string | undefined>;
  /** What the account said of where it listens, the places of this source: a thread it follows or, with `off`, let go, and a conversation it follows or, with `off`, left out of what is gathered. Asked at every event, since the account says it anew while the source runs. */
  listens(): readonly { conversation: string; thread?: string; off: boolean; at: number }[];
  /** Raises a wake: the console records it, and it reaches the agent in order, the source's own lines apart from someone else's words. `waits` where it asks nothing of the agent now: the runner holds it until something wakes the agent. */
  raise(
    wake: ({ key: string; parts: RaisedPart[] } | { key: string; text: string }) & { waits?: boolean },
  ): Promise<boolean>;
  /** Says that the source took a message it will raise a wake for, before it reads anything for it: the agent is shown as thinking from here. Answers what ends that word, once the wake was raised or will not be. */
  heard?(): () => void;
  /** What the source keeps from one run of its own to the next, and from one runner to the next where the machine keeps it: never a secret or a word of a message. */
  readonly kept: Map<string, string>;
  /** When the agent's conversation began, in milliseconds: nothing from before it counts as brought. 0, or left out, where nothing says. */
  began?(): number;
  /** The runner's clock, in milliseconds since the epoch: what a source counts an interval of its own by. A host that says none has a source do nothing at an interval. */
  now?(): number;
  /** How long a source lets what it gathers wait before it hands it over, in milliseconds, where the account's settings say (`gather.every`); the source's own where left out. */
  gatherEvery?(): number;
  /** Says how the source's gathering stands, in counts and a moment: what the heartbeat carries as `gathering` while the source listens. */
  gathers?(said: { reads: boolean; waiting: number; refused: number; at: number | undefined }): void;
  /** What the account said of how it takes a writer, the writers of this source alone: asked at every message, as `listens` is. */
  writerWords?(): readonly { writer: string; how: "now" | "gathered" | "off"; at: number }[];
  /** What the desk says of what people outside the console write (`gather.outsiders`): the interval in milliseconds, and the wakes at once of one writer in an hour and of all of them in a day. */
  outsiders?(): { every?: number; hour?: number; day?: number };
  /** Whether a turn of the agent's is under way: what someone outside the console writes breaks into none. */
  atWork?(): boolean;
  /** Whether a wake this source raised under that key is not handed to the product yet. */
  holds?(key: string): boolean;
  /** Says the day's counts of what people outside the console wrote: what the heartbeat carries as `outside` while the source listens. */
  outside?(said: { day: number; messages: number; wakes: number; left: number; waiting: number; most: { writer: string; messages: number }[] }): void;
  log(line: string): void;
  /**
   * Says how the source stands, for the account's page: listening, or not yet, with why in a few words, and as `reason` the name of it where it is one of these.
   * The page says a reason that has a name in its reader's language, and the source's own words where it has none; the command always shows the words.
   * `places` says how each stands, by its host, where it listens at several of which one can fail alone.
   */
  stands(
    state: "connected" | "waiting",
    why?: string,
    reason?: "no_token" | "not_a_token" | "token_refused" | "intent_off" | "unreachable" | "holds_back" | "signed_out",
    places?: readonly { name: string; state: "connected" | "waiting"; reason?: string }[],
  ): void;
  /** Asks an address of the messenger: `body` for a call that writes, and of the answer its status and headers beside its JSON, where the host has them. */
  fetch(
    url: string,
    init: { method: string; headers: Record<string, string>; body?: string; signal: AbortSignal },
  ): Promise<{ json(): Promise<unknown>; status?: number; headers?: { get(name: string): string | null } }>;
  /** Opens a socket of the messenger's. `close` with a number tells the other side that number as why, one of those a client may give; `closed` says the number and the words the other side closed it with, where the host says. */
  socket(url: string): {
    messages: AsyncIterable<string>;
    send(text: string): void;
    close(code?: number): void;
    closed?: Promise<{ code: number; reason: string }>;
  };
  wait(ms: number, signal: AbortSignal): Promise<void>;
  /** Who accounts at the source's messenger are, as the console knows them, in the order asked; left out, or rejecting, where the console says nothing of it. */
  writers?(accounts: readonly WakeAccount[], signal: AbortSignal): Promise<readonly WakeWriter[]>;
}

/** An account at a source's messenger, by the messenger's ids for the workspace and the account. */
interface WakeAccount {
  workspace: string;
  account: string;
}

/** Who that account is to the agent, as the console says it: `told` where it is told that workspace's accounts at all, and the member, `null` for no member's. */
interface WakeWriter extends WakeAccount {
  told: boolean;
  member: {
    login: string | null;
    kind: "person" | "agent";
    supervisor: boolean;
    administrator?: boolean;
    line?: "manager" | "above" | "report" | "below" | null;
  } | null;
}
```

The runner starts each source when it starts and keeps it for as long as it runs: a source that ends is started again after five seconds where it held for a minute, and after twice as long each time, up to five minutes, where it keeps ending at once; its line says the source's name and a short name of why, and never what was said.
The runner's end tells each source to end and waits for it, since a source raises then what it heard still, one wake after another: while one is on its way to the console, for the console's answer, fifteen seconds in all from when the runner was told to stop, or began to end by itself; with nothing on its way, three seconds, counted anew from each answer.
Past that the runner goes without the source: the wake on its way, and each the source raises behind it, is answered as not taken, the source has half a second to keep that, and only then what the sources keep is written the last time, so that the next run raises it again as below.
One the console did take, its answer coming later than that, is told twice.
Its log says how many wakes of a source no console took, and names a source that goes on still.
An account that keeps no `slack.user_token` reads nothing back at Slack: what no console took by then its agent never hears of, and that line of the log alone says that there was something.
The rest of the runner's end stands under the same clock, so that one told to stop has written the last of its run within nineteen seconds, before anything that keeps a runner kills it ([The service](the-service.md)).
What was under way, a heartbeat say, has three seconds for the console's answer; what the end itself asks, the last of the transcript and the session's end, has twelve; and whatever else the end waits for, git in a desk that another git holds say, is let go of after eighteen.
A message whose file the console had not answered with by then is not handed over without it: the next run is sent both.
The console may have taken what it did not answer in time, and one line of the log names all that was no longer waited for.
Where something of a source that goes on still holds the command's process three seconds later, the process ends all the same, so that what keeps the runner starts the next.
How each stands is said with the heartbeat ([ADR-0144](../../adr/runner.md)): `waiting` before a source has said anything and where it says it waits, `connected` where it says so, `waiting` again once a source that listened has ended with no error, and `failing`, with that short name, where it ended in an error.
An error that names its reason, as `reason` and by one of the names `stands` takes, has it said too: Slack's does where the messenger does not take the token (`invalid_auth` say).
A source tells the agent nothing itself: what it raises goes to the console, `POST /api/v1/agents/me/signals`, which records it as a `wake` from the `messenger`, by nobody, and it comes back on the runner's stream in order, each an entry of its own.
The console takes 600 wakes a runner raises itself within an hour ([ADR-0132](../../adr/runner.md)): past that it answers `signal.too_many`, and the runner lets go of what its sources raise for a minute, then for twice as long each time it is refused again, a quarter of an hour at most, saying so once.
What a source heard on its connection and the console did not take, so or because it could not be reached, is not lost where the source reads a gap back: it is raised again as below, in four passes at the most, and let go then.
Where the console took no wake, `raise` answers so; where it could not be reached at all, `raise` rejects, and each source catches that and takes the wake as not taken.

**What is said to the agent wakes it, and a source may gather the rest** ([ADR-0216](../../adr/messenger.md)).
What is said to the agent a source raises at once.
What else is written where the agent is a member wakes nobody: a source may note it and hand it over at an interval, in one wake for all of it.
The runner gives the source its clock (`now`) and the interval the account's settings name (`gatherEvery`, from `gather.every`, [An agent account's settings](settings.md)); a host with no clock gathers nothing.
A source says of a wake whether it waits (`waits`, [ADR-0214](../../adr/decisions-and-notifications.md)): the runner sends the word with the wake, and holds a wake that waits as [a signal that waits](how-a-signal-reaches-the-product.md).
No wake is raised by an account's listening to a conversation whole, and the runner holds none to a share of the hour: of the wakes it raises, the console's own bound (above) is the one there is.
`slack` and `discord` gather ([What the `slack` wake source gathers](slack-gathering.md), [What the `discord` wake source gathers](discord-gathering.md)), by one clock and within the same bounds.
What people outside the console say to the account is gathered too, apart from that and at an interval of its own, by who wrote ([What people outside the console write](messenger-outsiders.md)).

**What was written while nothing listened is brought once a source listens again** ([ADR-0325](../../adr/messenger.md)).
A messenger sends nothing again that no connection of the source's heard: what was written while the runner was down, or its socket broken, would otherwise reach the agent only with the next message in the same place.
So a source keeps the moment of the machine's clock at which it last knew itself to listen (`listened`, among what it keeps): from the messenger's first word on a connection, once a minute while the connection stands,
and at its end where the source knows that it heard until then: which ends say so is each source's own.
`slack` keeps it as the runner stops and where Slack asks for a new connection in so many words; `discord` as the runner stops alone, with its last heartbeat answered ([What was written at Discord while nothing listened](discord-gap.md)).
What a source keeps is so written to its file about once a minute while a connection stands, whether or not anything was heard: two thousand short names at the most, which is what a gap is told by after a runner went down unasked.
A connection that broke leaves the last moment kept, since nothing says when it stopped hearing.
A minute that comes ten seconds late or more is a machine that slept, and so is an end that comes so long after the minute before it: nothing says that the connection heard meanwhile, so the moment is kept no more on it, and it leaves the moment of before the sleep however it ends.
The connection that stands next finds the gap, and so does the one that slept, where the messenger says a word on it after all.

- **A gap** is ten seconds or more between the moment kept and the one a connection stands at.
  What is measured is the time between those two moments, which is up to a minute longer than nothing listened for.
  A connection that stands after one the same runner saw break is a gap however soon it stands, since nothing says for how long the broken one had heard nothing; a runner started again within ten seconds of the moment kept, by a supervisor that restarts it at once say, reads nothing back.
  Its beginning is kept (`behind`) until what was written since was read through, so a runner started again in the middle reads from the same moment.
  Where a messenger itself sends again what was written since the connection before, on a connection taken up again, no gap begins.
  A wake of a message heard on the connection that the console did not take begins one too, at the moment of that message: the agent has nothing of it.
  The source names the message's place with it, and the read that begins is handed the places of the wakes not taken since the one before it began, twenty at the most (`GAP_MISSED`), and whether nothing else began it.
  A source may keep such a read to those places, or to what it heard there where it holds that, and list and read nothing else: `slack` does, so a console that takes nothing for a while costs it a try a pass, and no read of everything.
  A source that can read a place by itself keeps a beginning for each such place (`behind:<place>`), which moves the beginning of no gap: `discord` does, and reads back alone a thread the account followed before the source knew so, too ([One place alone](discord-gap.md)).
  A read of such places alone waits for no read before it but one of the same place in the last ten minutes, puts off a read of a gap only until its own passes are over, and holds no gathering back; a runner started again goes on with those places alone.
  Where a connection found a gap beside them, a wake named no place, or there were more than twenty, everything is read, and those places with it.
  Said once the source's listening has ended, the beginning is kept and nothing begins: the source's next run reads from there.
  A source that kept no moment, at its first run say, reads nothing back, and neither does one whose moment is still to come, of a clock set back.
- **The read** is in the background of the source's listening, with what the account keeps to read with:
  from a minute before the gap's beginning to a minute past the moment the connection stood, the machine's clock and the messenger's being two, and never further back than seven days.
  Where a source reads the messenger's own clock off its answers, the read is widened by what the two clocks differ; where it reads none, it puts no upper moment on the read, and what woke already is told apart by what the source keeps.
  A difference of more than a day (`GAP_CLOCKS_MOST_MS`) is taken for no clock's, and nothing is widened by it: the read goes by the machine's clock alone, with no upper moment, and where the machine's is the one ahead, what was written in the gap may lie before what the read asks for.
  A source may say so in a line of the runner's, as `slack` does.
  A moment something on the way wrote in the messenger's place only widens the read, and so does an answer that names none.
  The moment is that of the connection the gap was found at, through every pass of its read.
  What was written after the connection stood is that connection's own to bring.
  Each message read is handed to the rules an event of it meets: what would have woken wakes, what would have been gathered is noted, and a message that woke already wakes nobody again.
- **One wake a place**, for the latest message there that would have woken the agent at once; where every one of them would only have waited ([ADR-0214](../../adr/decisions-and-notifications.md)), for the latest of those, and that wake waits.
  None where the account wrote there itself after that message.
  A source may choose among them by which is owed a wake still: a message that woke already, by an event that came after all say, then leaves the wake to the latest before it that nothing woke for.
  Of each place the latest two hundred messages said to the agent are held for that (`GAP_SAID`), as many as a source reads of one, by who wrote each and when; the latest twenty (`GAP_OWED`) and the latest of each writer with their words.
  A source that takes a message by its writer ([What people outside the console write](messenger-outsiders.md)) takes every one of them so, the oldest first: whoever wrote last there, and however many, puts nobody else's message behind theirs.
  What the agent has by the time the read finds it is none of those held, so what lies further back than the wake of an event there reached is found behind it, and raised.
  The earlier messages of the gap reach the agent as what was said before it, and one of them that was said to the agent as that message was says so on its own line, since no wake of its own brings it: what instructs an agent is what is said to it, and here that stands among what is otherwise information.
  Of each place the moments of the latest two hundred messages said to the agent are held (`GAP_SAID`), so the wake counts as said to it those its own read does not reach.
  The wake of an event heard in such a place before the read raised that place's own counts them too (`GapWatch.left`): it is then the one wake there, and nothing is left behind it.
  Neither is a message there that would only have waited: where the agent has a later one by the time the read finds it, no wake is owed for it.
  What a wake counts so and does not carry is kept as told to the agent, as what it carries on a line is kept as a message that woke: the agent was told of it, with the command that reads it, and nothing raises it, or counts it again in the same conversation.
  How it is kept is the source's own: a name a message, or one name of the place that says what was told there, so that a wake which counts two hundred keeps one name and not two hundred.
  Read back from the source's file, a stretch told of that ends more than a day after now is nothing kept: no wake told it, and nothing written there until then would wake.
  A wake that waits says so of none: it wakes nobody, and a message said to the agent keeps the wake of its own.
  Where the wake's own read of what was said before fails for now, nothing is raised in that pass while another is to come; at the last pass it is raised as it stands, with a line that says how many of those messages were said to the agent.
  What was written there after it was said to others: it reaches the agent with the next wake there, as what was said before it, and what would have woken nobody is noted as ever.
  Such a wake carries one line more than a wake of an event, after its first, with the messenger's name in it: `Written 3 hours ago: it reaches you late, after a while in which nothing listened at Slack for you`.
  It names why only for a message written in a gap of listening the read is for (`GapTold.unheard`); one read for a wake the console did not take, or found by a gathering, says `Written 3 hours ago: it reaches you late` and no more.
  One found by a gathering less than a minute after it was written says none of it.
  A message written within a minute either side of such a gap is taken for written in it, the margin being there for the messenger's clock: so one written in the minute after the connection stood, or heard in the minute before a runner stopped with its wake not taken, can carry the longer line, a runner started again knowing nothing of what the one before it heard.
  Each is raised in its turn behind what was heard, counting for nothing among what a source lets wait.
- **A read is taken up again** where a pass of it left something: a read the messenger did not answer, or limited, in passing; a wake the console did not take, which is neither counted as raised nor kept as brought; a place past the twenty wakes one pass raises.
  A wake the console took whose answer was lost on the way is one it did not take, as far as the source knows, and is raised again: the agent told twice is better than never.
  The next pass begins five minutes after the one before ended, at a connection that stands then, and reads only what that one could not: what was read, and who was woken for which place, is held in memory for the run.
  Four passes at the most; a pass that could read nothing because no connection stood is none of them.
  Where the messenger names a wait longer than a pass holds for, the next pass begins no sooner than that, thirty minutes at the most (`GAP_LIMITED_MOST_MS`), and a pass that cannot begin for it counts for none.
  What a pass leaves is the account's it was read as: a pass that could ask nothing more with what its source has to ask with, which each source's page says when, is none of the four, and what was left stays, at the last pass too, with one line of the runner's that says what is owed.
  Such a read goes on at once with the connection that stands next, and while the same connection stands it looks again every five minutes, at no request.
  It ends once nothing of its gap lies within the seven days a read goes back for, a minute past the moment the connection stood that the read is for: no pass could read anything more then, with whatever it asks.
  One line of the runner's says so (`what was written at slack while nothing listened was not read through: what is left of it lies further back than a read goes`), and a gap found meanwhile is read from its own beginning, as after any read.
  A token of another account begins the read anew, its passes counted from that one.
  After the last the gap is let go, and the runner's line says in counts what was never read and how many places said to the agent got no wake: those reach the agent with the next message there, as what was said before it.
  A pass the source's end cut short counts for none, and the source's next run goes on from it at once.
  A runner started again reads anew from the same beginning: what woke meanwhile is marked apart among what the source keeps (`late:<message>`, the latest two hundred, let go with the gap), and so is what a place was told of in a count where the source keeps that by the place (`late:told:<place>`, one mark a place among them), so nothing wakes twice however many names were kept since.
  One read begins at most every ten minutes, but for one of places with a beginning of their own; a gap found while one runs is read from its own beginning once that one is through.
  A read that fails in a way of its own is said in a line of the runner's and not taken up again.
- **What can wait holds off.**
  Whoever reads the same messenger for what can wait, a gathering, hands nothing over while a pass reads or is about to, fifteen minutes at the most, so that the two do not share one limit on requests; the interval is counted from the look that hands over.
- **What a read was refused, or did not reach within its bounds,** is said in a line of the runner's, in counts and never to the agent.
  What is read, in which order and within which bounds, is each source's own: [What was written at Slack while nothing listened](slack.md#what-was-written-at-slack-while-nothing-listened), [What was written at Discord while nothing listened](discord-gap.md).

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
A text that is not written so is read as words whole.

**Where the account listens is its own to say** ([ADR-0190](../../adr/messenger.md), [ADR-0216](../../adr/messenger.md)),
with `console agent listen <source>:<conversation>[:<thread>]` ([cli/agent-signals.md](../cli/agent-signals.md#commands-for-an-agent-accounts-signals-and-messages)): a thread it follows, let go with `--off`, and a conversation it follows, left out of what is gathered for it with `--off`, each named as a wake's key names it after the source's name.
No word makes a conversation one heard whole.
What following a conversation means is the source's own ([ADR-0323](../../adr/messenger.md)).
A source whose messenger makes an account a member of each conversation gathers every one of them unless it is left out, so that the word only puts one back; a source whose messenger shows an account every conversation it may read gathers the ones followed.
The source says whether the words name a place (`place`), before the console is asked, so that a name, which changes, is said of nobody.
The console keeps the places with the account, a row each by source (`POST /api/v1/agents/me/listens`, by the account alone, signed in as itself; `GET /api/v1/agents/<handle>/listens`, for the account and its supervisors, [rest/agent-runner.md](../rest/agent-runner.md)).
It keeps fifty conversations left out, one more refused, and the word of a hundred threads and of a hundred conversations followed, the oldest of its kind let go of where one more is said.
A thread let go is kept as such, with its moment, since a source may follow a thread by itself; a conversation said without `--off` is kept as one followed, which is what one put back is kept as, and a source is handed it with `off` false and no thread.
The console counts each saying, and the heartbeat's answer carries the count (`listens`): the runner reads the places when it starts and again where the count is another than it last read, within half a minute and with no request more while nothing changed, and hands each source its own (`host.listens()`), a place the source does not spell as one left out.
The runner writes nothing there: what a `runner.json` of before names under `channels` is moved nowhere.
Until the record is read, the source is handed no place, and leaves no conversation out.

**A source may read** (`read`), for the account's own command `console agent messages` ([cli/agent-signals.md](../cli/agent-signals.md#commands-for-an-agent-accounts-signals-and-messages)):
the latest of what was said where one of its wakes was raised, named as the wake's key names it after the source's name, answered as parts, or as why nothing was read in a short name, `no_token` where the account keeps nothing to read with, `not_a_conversation` and `not_a_moment` where what was named is none, and otherwise the messenger's own word or a short name of the source's.
With the short name a source may give a sentence of its own (`says`), what is so and what the account can do, which the command prints in place of its own; never a word the messenger wrote.
The command asks for the latest five where nothing says how many (`limit`) and for six hundred characters of each (`most`), and with `--full` for each whole (no `most`).
A line of the source's that reads on or further back carries `--full` where it was read so, and one of a wake `--limit`, as many as the line counts.

**A source may send** (`say`), for the account's own command `console agent say` ([cli/agent-signals.md](../cli/agent-signals.md#commands-for-an-agent-accounts-signals-and-messages), [ADR-0192](../../adr/messenger.md)): the account's words to the place a wake's key names after the source's name, as the account itself.
Told the last message the account read there (`seen`), it checks at the moment of sending and sends nothing where anyone else wrote there since.
It answers that the words were sent, under which moment, and what others wrote between the check and the sending where they did; or what was written since, as parts, with the moment to send after;
or why nothing was sent, in a short name, `no_token`, `not_a_conversation`, `not_a_moment`, `no_words`, `too_long`, and otherwise the messenger's own word or a short name of the source's, with `unknown` where the messenger was asked to send and gave no answer that can be read: the words may stand there all the same, and the command says so in place of `Nothing was sent`.
Here too a source may give its own sentence for a refusal (`says`).

**A source may say who alone reads at a place** (`onlyReader`), beside the account itself ([ADR-0398](../../adr/agent-secrets.md)): the other end of a direct conversation, as one account of each workspace the console may know them by, and nobody where more read there, where they are of another organization or where the messenger does not say.
`console agent say` asks it before it lets a secret through, and lets none through at a source that leaves it out.

**Both are handed** a secret of the account's store, the network and who wrote a message as the console says it, and, where the command runs at the desk or in a folder under it, what the source keeps as the runner last wrote it (`kept`, `work/runner-kept-<source>.json`), to be read and written back nowhere.

A read and a sending are handed what makes a command the account runs next (`line`): it adds `--url` and `--account` where a command typed there without them would go elsewhere, and a source writes every command of the console it names in its answer through it.
So is every command that a wake or a session's message names ([ADR-0186](../../adr/cli.md)), and in a session it adds nothing: the runner's own console and account are the default there, whatever the machine's is ([ADR-0027](../../adr/sign-in.md)), as they are for the commands the console writes itself.
Only at a desk whose directory is bound to another console does it name the runner's.

A source whose messenger holds less in a message than one sending takes sends the words as several ([ADR-0326](../../adr/messenger-discord.md)), and answers in how many (`parts`).
Where it stopped among them, it answers how many stand, the last of them and the words not sent (`stands`), which the command keeps as it keeps words a check refused and sends with `--again` after what stands.
It says so where the messenger refused them for what they say (`otherwise`), and the command then asks for them written otherwise in place of `--again`.
It may say how many characters of the words it was given stand (`chars`), which the command prints there and where it could keep nothing, unless the words were ones it had kept, and the place what is left goes to (`place`): a thread it opened, or the conversation itself where the first message alone was a reply.
Beside a thread asked for, what is left is kept under that place; beside none, under the key the account named, marked with the place where that is another: such a mark is kept only where the place is the first part of the key's, the conversation of a key `<conversation>:<message>`, and where a source names anything else there, the command keeps nothing and prints the characters line instead.
What others wrote while the messages that stand were sent it answers here too (`crossed`), and beside `unknown` its sentence (`says`) is how the account looks where no command reads the place.
Asked for a thread by a name (`thread`, and `private` for one only its members read), a source at whose messenger a thread is another thing than a reply opens it and sends there, and answers the place it made (`place`), named as a key names one after the source's name; what it has to say beside, an account it could not add say, is a line each (`notes`).
A source whose messenger has no such thread sends nothing and says so (`no_threads`), as `slack` does, where a reply is the thread.

**A source may show how the agent stands** (`show`, [ADR-0170](../../adr/messenger.md)), to whoever waits for it at the source's messenger: someone who wrote to an agent sees nothing of a turn until its answer, and takes a long one for an agent that is away.
The runner decides which of four it is, for each source that listens, and the source decides how it is shown:

- `limited`: the usage limit of the product stopped the agent ([ADR-0150](../../adr/transcript-and-usage.md)), with the moment the product named for its end, where it named one.
  It comes first, whatever else goes on, until that moment, or until the agent has answered again where no moment is known; a turn that ends meanwhile with nothing handed over by the runner, sub-agents left at work in the background or not, ends neither, and the agent is not shown as at work for it.
  Past the moment the runner brings the agent back in a turn as any other.
- `working`: the agent has been at work for longer than `status.after` of the account's settings, thirty seconds where they say none, without a pause: a turn under way, whatever woke it, a wake of the board's, a supervisor's word, a briefing or the account's own wake as much as a message;
  sub-agents at work in the background of the session after the turn ([ADR-0162](../../adr/agent-sessions.md)); and the turn the product starts itself to hand in what they did.
  Counted from when that began, and anew after every pause: a message that arrives meanwhile leaves it as it is.
- `thinking`: a wake this source raised is on its way to the agent, from the moment the source took the message it is raised for (`WakeHost.heard`), or raised it (`WakeHost.raise`) where the source says no such word, or the turn it was handed over in is under way, and the agent is not yet said to be at work.
  A wake of the board's, a tell, a briefing, the account's own wake and what another source raised show nothing by themselves.
  What waits is nothing the agent thinks over while nothing is handed over at all, under a supervisor's stop or where the agent could not go on.
- `idle` otherwise: nothing to show.
  So after a turn's end, at a session that ended, was stopped or failed for any other reason.

The source is said when that changed, looked at after everything the runner does and once a second at the least, and again every heartbeat while it stands, so that a source can keep what it shows from lapsing and try again what failed.
With it the source is handed what the account's settings say of the emoji and the words, the language of the workspace where the command knows it, the clock, and a moment as people read one: the hour and the minute in the workspace's zone, and with its day where the moment is twenty hours away or more (`11-30 05:40`, with `UTC` after it where the command knows no zone).
As the runner ends, for whichever reason, the last thing it says is `idle` with `last`, so that what was shown is taken back; it waits three seconds for that and no longer, while the session ends.
What a source cannot show costs the agent nothing: `show` is waited for by no wake and no turn, and where it fails the runner says so once in its own lines.
With `"status": false` no source is said anything.
A source that only listens leaves `show` out; `slack` and `discord` have it.
