# Status, sending and reading at Discord

A page of [the runner's specification](../runner.md); how the runner decides how the agent stands, and when it says so, is in [Wake sources](wake-sources.md), and the source itself in [The `discord` wake source](discord.md).

## The agent's status at Discord

Written from Discord's documentation of a presence and of the typing indicator, and tested against an invented connection and invented answers.
The words were seen at Discord (2026-12-26), on a phone at once and in a browser some while later, an emoji among them as it is; and so was the sign that the bot types, in a direct conversation and at a mention, which was gone after thirty seconds.

Discord has two places for how an agent stands ([ADR-0170](../../adr/messenger.md)), and the source uses both ([ADR-0327](../../adr/messenger-discord.md)): the words beside the bot's name, and the sign that the bot types.

- **The words** are the bot's custom status.
  `thinking`, `working` and `limited` are shown with the source's own words behind an emoji, `💭 Thinking`, `🛠 Working · a bit slow to reply` and `🪫 Recharging`, in the workspace's language where the package speaks it, or with the words the account's settings name under `status` ([An agent account's settings](settings.md)).
  `limited` says the moment the agent is back after them where the product named one (`🪫 Recharging · back at 05:40`), and leaves it out where the two together are more than a status holds.
  The words are one line of a hundred characters at the most.
  Discord lets no bot fill the field a status has for its emoji, and shows one among the words, so it stands there as a character.
  It is the one the settings name, where that is among the names the package knows the character of (`status-emoji.ts`: the likely ones, `:eyes:`, `:hourglass:`, `:coffee:`), and the source's own otherwise, for an emoji of a workspace's own say.
  None is put before words that begin with one of their own, nor where the two together are more than a status holds.
  `idle` takes the words away, and the bot stays shown as there.
- **They are sent over the connection the source listens on**, since Discord takes a presence over the gateway and by no call: `show` finds the connection its own source holds, by what the source keeps, which the runner hands to both.
  A presence is sent only where its words are others than those that stand, four within twenty seconds at the most, and what the runner said meanwhile is not sent: the latest is, when its turn comes.
  A session begins with what is to be shown, and after one was gone on with it is said again, since it may be another thing than when the connection ended: in its turn of the same four within twenty seconds, the latest words when the turn comes.
  Which words stand there is the connection's to say: what a session was begun with counts as shown once Discord took the session and not before, what was sent over it once it was sent, and nothing after a session was gone on with until it was said again.
- **While the source is not connected**, nothing is shown: the source says so once in a line, and once more when the status is shown again.
  Nothing is told to the agent, since Discord refuses no bot its presence.
- **As the runner ends**, nothing is taken back: the connection ends with it, and Discord shows the bot as away, its words gone with it.
  Where the runner ends while no connection stands, between two of them, there is nothing to close: Discord shows the bot as there, with the words it had, until it lets the session go by itself ([The `discord` wake source](discord.md)).
- **The sign that the bot types** is shown where something was said to the agent itself, a direct message, a message that names it or a reply to a message of its own, in its channel or thread, for as long as the runner says `thinking`, and for no call of everyone or of a role and no message of a thread it follows:
  a call of the bot's own (`POST /channels/{channel}/typing`), which Discord shows for ten seconds, made when the message is heard and every eight seconds after, the last nineteen seconds after it, so that the sign stands no longer than thirty seconds after the message was heard.
  A sign Discord took later than twenty seconds after the message would stand past the thirty: from that moment none is asked for, one that was due and is late among them, and a call still under way is given up.
  It is made with the calls the source listens with, so that a limit Discord named to whoever listens is kept to by the sign too.
  Another message in the same place counts the thirty seconds anew; the sign is shown in the latest twenty places at once.
  `working`, `limited` and `idle` end it, since no answer is seconds away then, and it is not taken up again for a message heard before; the bot's own message there ends it for that place, as Discord takes the sign away with a message.
  Where Discord refuses the sign, for a channel the bot may not write in say, that place is let go and nothing is said; a limit on requests, by whichever name Discord gives it, a failure or an answer that did not come within five seconds is asked past at the next sign; a token Discord refuses is asked no sign more with.
- With `status` set to `false` in the account's settings the runner says nothing of the agent: no words are shown, and nothing is typed.

Not said by Discord's documentation, and assumed: how often a presence may be sent, which the source holds to four within twenty seconds; whether a presence stands still once a session was gone on with, where the source says it again in its turn; how long a custom status may be; and that the sign of typing goes away once the bot's message is there.

## Sending and reading at Discord

Written from Discord's documentation of a message, of a thread, of the limits on requests and of its errors, and tested against invented answers.
Seen at a real server: a message, a reply, a thread, private or not, or from a message, a forum's post, long words cut with a block of code closed and opened again, a channel and a thread read, and `unknown_place` ([what was not](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md)).

- **A place** is named as a wake's key names it after the source's name, by ids alone: `discord:<channel>` for a channel, a direct conversation or a thread by its own id, and `discord:<channel>:<id>` for something of that channel.
  The second id is asked of Discord (`GET /channels/{id}`): where it answers a thread whose parent is the channel, the place is that thread, and where it knows no channel by it (`unknown_channel`), the message of the channel is asked for (`GET /channels/{channel}/messages/{id}`), and the place is that message where Discord answers it.
  A thread begun from a message has the message's id, so one name serves both, and the thread is where the talk went on.
  Where such a thread was taken away, its message stands and says nothing of it: Discord takes its mark that a thread hangs there back (`HAS_THREAD`).
  Words for the thread are no answer to that message, which would call its writer before the whole channel, so the key names no place either (`unknown_place`) where one of three things says that a thread was there:
  what the source keeps knew a place by the id, a wake having brought the agent from it or the account having written in it or followed it, which the account's own command reads of its desk, run there or in a checkout under it (`work/runner-kept-discord.json`);
  the message of `--seen` is none of the channel's, the answer then naming the command that reads the message the key names; or the message is Discord's own that a thread was opened from none, whose id is the thread's.
  Where none of them does, the words are a reply to the message, and what is read is the channel from that message on, or after the one `--after` names: the first line of the answer names the channel, and no thread.
  Discord's own message that a thread was opened from an older one has an id of its own, and names no place: the answer says what it is.
  **Nothing is written or read anywhere but the place named.**
  Where Discord knows neither a thread nor a message of the channel by the second id, a thread that was taken away, a private one among them, or an id mistyped, the key names no place (`unknown_place`).
  Nothing is sent and nothing read then, and the answer says so with where the channel itself is: `Nothing was sent (unknown_place): Discord knows no thread and no message of the channel <channel> by the id <id> now: …`.
  Where the bot may not read the message, the answer names the permission, and nothing is sent.
  What Discord answers by a channel of its own, by a thread of another channel or by another id than the one asked for names no place (`not_a_conversation`, `unreadable`).
  A direct conversation is named by its channel's id; opening one with an account by the account's id is the agent's own call, as the skill `running-an-agent` says.
- **Sending** (`say`, `console agent say discord:<channel>[:<thread or message>] [--seen <message>] [--thread <name> [--private]]`; [ADR-0192](../../adr/messenger.md), [ADR-0326](../../adr/messenger-discord.md)) is the bot's own call, with the bot's token: `POST /channels/{channel}/messages` with the words as `content`.
  To a channel, a direct conversation or a thread the words are a message; to a message of a channel they are a reply to it (`message_reference`, with `fail_if_not_exists` on, as Discord has it where nothing is said: a reply whose message was taken away meanwhile is refused, and never made a message of the channel in its place).
  Where Discord refuses a reply so, the message is asked for once more, and where it is gone the answer is `unknown_place` as above.
  What a pipe adds around the words, empty lines before and blank space after, is none of them.
- **Who alone reads there** (`onlyReader`, asked only for words with a secret in them; [ADR-0398](../../adr/agent-secrets.md)): the one recipient of a direct conversation (`GET /channels/{channel}`, type 1), as each server the bot is in may know them; nobody in a channel, a thread or a conversation of several, or where Discord does not say.
- **Whom the words call** is said with every message (`allowed_mentions`): accounts, roles and everyone, as the words name them (`parse` of `users`, `roles` and `everyone`), which is what Discord does where nothing is said, spelled out so that it does not change under the source; and the writer of the message a reply answers (`replied_user`), which Discord leaves uncalled unless asked.
  A reply is the agent's answer to someone, who is told of it as a member's reply would tell them.
  What the bot may not call, everyone where it lacks the permission, Discord leaves uncalled by itself.
- **One message is made once.**
  Each goes under a word of its own, made for that sending and never from the words (`nonce`, twenty-five characters, with `enforce_nonce`), by which Discord answers the message it made already where the same word comes again within a few minutes.
  Where Discord gives no answer that reads, a request that failed, a failure of its own, an answer with no message in it, the source asks once more under the same word.
  It answers `unknown` ([ADR-0200](../../adr/messenger.md)) wherever that second asking does not answer the message: with no answer again, and with a refusal too, a limit say, since a refusal of the second says nothing of what the first made.
  What Discord refused at the first asking is not asked again.
  Neither is what no request was under way for as the sending ended, never asked or refused for a limit that was then waited out, which [the bot's calls](discord.md) say of a call (`unasked`): that message was not sent, and the answer says so, with why, and never that the words may stand there.
  That the same sending again sends it once is said only where nothing of the sending took effect, no thread opened or found hanging and no message standing:
  `Nothing was sent (no_answer): that is certain, since the sending timed out or was stopped, with no request to Discord under way. Sending it again sends it once.`
  Beside a thread or a message that stands, the same command again would open a second thread or write the first message twice: the answer says no such thing there, and the command's next line is the one that sends what is left.
- **Words longer than a message go as several** ([ADR-0326](../../adr/messenger-discord.md)): one sending takes 12,000 characters, as at Slack, and a message of Discord holds 2,000, so they go as ten messages at the most, in order, each sent once the one before stood.
  A message ends at the end of a line where one is within its last five hundred characters, else at a space there, else where it is full; the empty lines between two messages are left out.
  Where it is full, the cut moves back to before what it would cut in two.
  That is a mark Discord reads as one thing (`<@id>`, `<@&id>`, `<#id>`, an emoji of a server, a moment, a command) and `@everyone` and `@here`, since half of one calls nobody; an address that began within the three hundred characters before it, with the angle bracket before it where one is; and what one glyph is made of, a face with its colour, a letter with its accent, a flag.
  A space within such a mark, which a command's name may hold, is no place to cut either: the mark goes whole into the next message.
  A mark is one where its id is one as [the bot's calls](discord.md) spell an id, and by the same rule: angle brackets around any other number are words like the rest.
  A cut never makes a name call that the words had as code: whom the messages call together is whom the words call as one.
  So a span of code, between one or two backticks and as many again, and a backslash with what it shows are no place to cut either, at a line's end, at a space or where the message is full: the cut is before them.
  A span that began further back than that, and has no place to cut before it, is closed where the message ends, at a line's end or a space of its own where one is near, and opened again in the next.
  A span runs over the end of a line, and not over a line that begins with three backticks, which is a block whatever stands before it.
  What no rule of these keeps whole is a row of more backticks than the cut backs off, which it may leave as two rows that Discord reads otherwise.
  A block of code (three backticks) that is open where a message ends is closed in it and opened again in the next with the language it named, whether its line ended with a break or with a carriage return before it, so that each message shows as code what was written as code; a block that would only begin or only end there is kept whole on one side.
  With a block that begins the next message goes a backslash directly before its fence with what it shows: a backtick so shown, left behind with no fence against it, would close a backtick left alone, and the names between the two would call nobody.
  No message is a block with nothing in it: empty lines that would be all a message holds of a block are left out.
  Every message takes some of the words, so the cutting ends whatever they are made of: a glyph longer than a message, which nothing keeps whole, is cut where the message is full.
  The first message alone is the reply.
  A length is counted as a text's length is, which is never fewer than Discord counts.
  More than 12,000 characters are refused before anything is sent (`too_long`).
  Within them, words no sending is made of are refused before anything is sent too, each by what is so.
  Words of which no message comes, blank space and empty lines in a block of code longer than a message, are words that are none (`no_words`), with a sentence that says that nothing in them shows.
  Words that come to more than ten messages, glyphs of nearly two thousand characters one after another say, are refused under a name of their own (`too_many_messages`), with what to do: send them in two sendings.
- **Where one of them is not sent**, the source answers how many stand, the id of the last that does, why the next was not sent, and the words from there on, with the code that was open there opened again.
  The command keeps those words as it keeps words a check refused ([ADR-0218](../../adr/cli.md)) and prints the line that sends them after what stands, `console agent say <place> --seen <the last message that stands> --again`.
  What the server's own moderation refused, words or a link in them, is refused again as it is: the source says so beside, and the command asks for the rest written otherwise and prints the line without `--again`.
  After a reply the rest goes to the channel itself, `discord:<channel>`, as messages of their own: the first message alone answered, and the rest answers nobody a second time.
  It is kept under the place the account named, the reply's own, marked with where it goes, so that nothing kept for the channel is replaced: the line printed names the reply's place, and `--again` there sends what is kept to the channel, which the command says (`Sent to discord:<channel> the words kept at <moment> under discord:<channel>:<message>`; with `--json`, `stands.under` and `to`).
  What is kept so goes to the channel as plain messages: `--again` with `--thread`, with `--private` beside it or without, is refused there as a misuse before anything is asked, with the line to type.
  A mark names the conversation of the key it is kept under and nothing else, in the file too: words kept go nowhere else, whatever the file says.
  The command writes one only for what is left after a reply, and words a check refuses at the same key later are kept without one, to go as the reply they are.
  It cannot tell a thread's id from a message's without asking Discord, so a mark written into the file by hand under a thread's key sends that thread's kept words to its channel: the file is the account's own on its machine, and nothing but the command writes it.
  A sending that stands in a conversation named alone, whole or in its first messages, and into no thread it opened there, takes away what was kept to go there, the words kept under the conversation's own key and every rest marked for it: what is kept for a place is of before once anything was sent there, whichever words went.
  A sending named otherwise, a reply, a thread, `--again` of what a reply left, and one that opens a thread, takes away what is kept under the key it names, and nothing else; other words kept there stay where a thread opened under a channel takes none of the words sent.
  The command cannot tell what a reply left, sent by hand as it says to send it, from other words, so the line of the sending says which of it went, and what the machine could not take away, by the place alone: its sentences, and `taken` and `stale` of `--json`, are in the command's page ([cli/agent-signals.md](../cli/agent-signals.md#commands-for-an-agent-accounts-signals-and-messages)).
  Where the command keeps nothing, an account known by the environment's pair alone, it says how many characters of the words sent stand (`stands.chars`), for the agent to cut its own words by, and never prints words back; `--json` says both, `chars` and `kept`.
  Of words `--again` sent it says no count, which would be of the words kept and not of those the agent holds, and prints the line that reads what stands in its place.
  Beside a message nothing says the outcome of, the count is of what is known to stand, and the command says so: `At least the first 1,994 characters of the words sent stand`, and that what is left is known only once the place is read.
  Where the first is refused and no thread was opened, nothing was sent, and the answer says so alone.
  A limit is waited out within fifteen seconds for a call; a longer one is answered by its name, `ratelimited`, or the name of the limit Discord numbers (`slowmode`, `write_limit`), with how long Discord asks for, an hour at the most: the sentence ends with it (`Again in 30 seconds.`) wherever Discord named the seconds, and says `Send again later.` where it did not.
  From a minute on it is said in whole minutes, rounded up, so never as less than Discord asks for.
  Inside the runner the calls are those the source listens with, so that a limit Discord named to one who asks is kept to by the other; the account's own command, where nothing listens, asks with calls of its own and the token the account keeps.
- **The check at the moment of sending** (`--seen <message>`, the id of the last message the agent read there, as a wake's last line names it): the source asks who the bot is (`GET /users/@me`) and reads what was written after that message (`GET /channels/{channel}/messages` with `after`, a hundred at once), before anything is opened or sent.
  In a thread, in a direct conversation and in a channel named alone, every message there counts that is someone's words and not the bot's own: a join, a pin and a thread begun are nobody's words.
  At a message of a channel that is answered outside a thread, the channel whole would refuse nearly every answer in a busy one, so what counts is what replies to that message, what its writer wrote, and what names the bot; the writer is read with the message itself (`GET /channels/{channel}/messages/{message}`), by which the place was found.
  Where anyone wrote, nothing is sent: the source answers how many, the last five as a wake carries a message, the command that reads the rest, and the id of the latest message read there, to send after.
  The count said is of what counts there.
  Where a hundred came, it reads the latest hundred besides; where the two readings do not meet, what is between them was not read, and the answer says so: `or more` after the count with why, where something counted, and a line beside `Sent` where nothing read counted and the words went.
  Once it sent, it reads the place again and says with the answer what another wrote between the message read last and its own last message, which crossed it, whether all of the words were sent or some of them stand; a read that fails then costs the sending nothing.
  A post opened in a forum is checked by nothing, since a forum holds no messages of its own.
- **A thread is opened by a name** (`--thread "<name>"`, one line of 1 to 100 characters), and the words go into it:
  from the message the place names (`POST /channels/{channel}/messages/{message}/threads`), which is how a talk that grew moves out of a channel;
  under a channel named alone (`POST /channels/{channel}/threads`), one everyone of the channel reads (`type` 11, and 10 under an announcement channel, whose threads are a kind of their own), or with `--private` one only its members read, in a text channel alone (`private_in_announcement` elsewhere);
  and in a forum or a media channel as a post, whose first message is the first of the words.
  The answer names the new place whole, `discord:<channel>:<thread>`, which is where the agent writes next.
  A thread begun from a message is held to the message's id, and whatever else Discord answers, a channel that is no thread or a thread of another channel, is written into by nobody.
- **A private thread's members** are the accounts the words name (`<@id>`), the first twenty: each is added (`PUT /channels/{thread}/thread-members/{account}`) before the words are sent, so that whoever they name is there to be called.
  A name in a block of code, between backticks or behind a backslash is taken for none Discord calls by, and is not added: the words are read for it as they are for the cut above, a span over a line's end and one that holds a backtick among them.
  An account's id is held to the rule of the calls too: a name around any other number is nobody's, and is not added.
  The bot itself is the thread's member already, and is neither added nor counted: it is known by the check's own answer where one was asked for (`--seen`), else by the thread's own answer, which names whoever opened it (`owner_id`), or else by asking who the bot is.
  Where none of the three says, no check, an answer without `owner_id` and an asking that failed, nobody is left out: the bot's own name is added as the others are, which Discord answers for a member who is one already as for one it added.
  One that could not be added is said by its id and the short name of why, beside the answer that the words were sent, and costs nothing else; where the words name nobody, or the bot alone, a line says that the bot is the thread's one member.
  One Discord was never asked to add, the sending having ended first, is said in a line of its own, as not added and not as refused.
  Where the first message is then refused, a line says who was added to the thread that holds no words; where nothing says whether it was sent, who was added, and no more.
  The thread is opened so that its members may add others (`invitable`), since by Discord's documentation nobody who does not manage threads adds anyone to one that is not.
  Whoever manages threads in the channel reads a private thread without being its member, which the skill says to the agent.
- **What opens no thread is refused before anything is sent**, each with what to type instead:
  a place that is a thread already (`already_a_thread`), a direct conversation or a channel of another kind (`no_threads_there`), `--private` from a message (`private_from_message`) or in a forum (`private_in_forum`), `--private` without `--thread` (`private_without_thread`), and a name that is none (`not_a_name`).
  Where a message is named the source asks for no channel's kind, so a thread from a message of a direct conversation is refused by Discord itself: the answer is `wrong_channel_kind`, with the same to do, and nothing was sent.
  Where Discord gave no answer to read when it was asked to open one from a message, the source asks whether a thread hangs from the message now (`GET /channels/{message}`), and writes into the one that does.
  Whose asking opened that thread nothing says, so the answer claims no opening: it names no place it made, the place named being the thread's own now, and a line says that a thread hangs from the message and that the words went into it; where the first of them is not sent there, the answer says that the thread hangs there, and nothing of a thread opened.
  Otherwise nothing was sent, and the answer says that a thread may stand there with none of the words in it and how one looks: from a message, with the command that reads the place; under a channel, where no command lists threads, with the call of the bot's own that does (`GET /guilds/{server}/threads/active`).
  That none hangs from the message yet is said only where Discord answered so (`unknown_channel`): where the look itself failed, or the opening was answered by what is no thread of the message, the answer says that it is not known whether one hangs.
  A post of a forum is made with its first message, and Discord's documentation names no word to make one under, so it is asked once: with no answer the outcome is `unknown`, and the answer names the same call in place of a read, since a forum holds no messages of its own.
  Where Discord was never asked to open the thread or to make the post, the sending having ended first, nothing was opened: the source looks for none, and the answer is that nothing was sent.
  A forum that takes a post only under a tag refuses the post (`tag_required`), since the command gives none.
  Where the thread stands and its first message was refused, the answer names the thread and says that none of the words stand in it, and the line printed sends into it and opens no second.
  At Slack a reply is the thread: `--thread` is refused there (`no_threads`) and nothing is sent.
- **What Discord refuses is said in the source's own words**, by the short name of [the bot's calls](discord.md) and a sentence of what is so and what the account can do, and never by a word Discord wrote: `Nothing was sent (missing_permissions): your bot may not write there: whoever manages the channel gives it Send Messages, and Send Messages in Threads for a thread.`
  The permission is named by what was asked, to write, to read, to open a thread, a private one or a post, as Discord's settings name it;
  an archived thread, which Discord opens by itself for a message unless it is locked, a locked one, a forum that takes posts alone and a channel of a kind that takes no message, an account that takes no direct message of the bot's or shares no server with it each have their sentence;
  Discord refuses a message to a forum by the number it has for any channel that takes none (`not_a_text_channel`, seen at a real server), so that sentence names the post a forum takes;
  so have words Discord took for empty (`empty_message`, apart from the command's own `no_words`), the server's own moderation of words or of a thread's name, a token Discord refuses and a place that is gone.
  A channel's slow mode has one too, though by Discord's documentation it does not hold a bot.
  A number of Discord's that the source has no words for is said by its short name alone.
- **The sign that the bot types ends** where the bot wrote, for a source that runs beside its own sending: `say` tells what the source keeps of it, for the channel and for the thread.
  The account's own command keeps none of it, and there the source hears the bot's own message, or Discord takes the sign away within its ten seconds.
- **Reading** (`read`, `console agent messages discord:<channel>[:<thread or message>] [--limit <n>] [--after <message>] [--full]`): the latest of a channel, a direct conversation or a thread, twenty where nothing says how many, which the command says as five, and fifty at the most, the oldest first.
  A first line of the source's says what follows, and each message stands behind a line that says how long ago it was written, by which account, under which id and which message it answers,
  `30 seconds ago, from the account 600000000000000002 through an app, the message 1300000000000000005, in answer to the message 1300000000000000001`, with its words and what hangs under it as a wake carries them, six hundred characters of each, or all of it with `--full`, ten thousand at the most, which is what a message at Discord holds with what it embeds.
  In a thread begun from a message, the message it was begun from is shown first, where the read reaches the thread's beginning.
  A forum answers a read with no message and no refusal, so where a channel answers none the source asks which kind it is (`GET /channels/{id}`): of a forum or a media channel nothing is read (`forum_channel`), and the answer says how its posts are found and read.
  Where the place is a message of a channel that is answered outside a thread, the read is that message and what was written in the channel after it; with `--limit 1` it is the message alone, and the first line names the command that reads on, since nothing after it was read.
  With `--after`, it is the first of what was written after that message, and where more may follow, the first line names the command that reads on, `console agent messages <place> --after <the last message shown>`, with `--full` where it was asked with.
  Twelve thousand characters all together: of the latest the newest are kept, read onward the oldest, and the first line says what was left out.
  Only someone's words are shown, and only they count towards how many are asked for: where Discord's own messages stand among what came, the read goes on past them for as many as it lacks, three requests at the most.
  Who wrote is asked of the console by the server the place is of ([ADR-0164](../../adr/messenger.md)), which a thread's own answer says and a channel is asked for, and by the bot's other servers (`GET /users/@me/guilds`), twenty at the most all together, as a wake's line is: what says most of an account is said.
  What cannot be learned of it costs the console's word alone.

Not said by Discord's documentation, and assumed:
that a post's first message has the id of its thread;
that a thread without a message opens under an announcement channel at all, as the kind such a channel's threads have;
that a name in a block of code, between backticks or behind a backslash calls nobody;
that a block of code nobody closes runs to the end of the words, by which the cut closes it in every message but the last;
that six backticks in a row are a block with nothing in it;
that a span of code runs over the end of a line, and ends before a line that begins with three backticks;
that a thread's own answer names its server;
that Discord counts a message's two thousand characters no stricter than a text's length;
that the word a message is sent under holds across a failure of Discord's own;
and whether the account that opened a private thread adds members to it where its members may not, which is why the source opens one whose members may.

Not said by it either, and seen at a real server (2026-12-25):
that a read with `after` and a number answers the messages next after that one, the newest of them first, for the id of a message that is gone too;
that an id which is a message's, and that of a thread that was taken away, is answered as no channel (`unknown_channel`);
that a message whose thread was taken away reads as one no thread ever hung from, its mark and its `thread` gone at once, and that a thread opened from it again has the same id;
that a reply whose message is gone is refused with `50035` (`invalid_form`), where the source asks for the message, as it does where it is `unknown_message`;
and that a message to an archived thread opens it, and one to a thread whose first message is gone goes there.
Words reach the source as text read from standard input, which holds no half of a pair of characters: a file of kept words edited by hand could bring one, the cut passes it through as it is, and what Discord answers a message that holds one has not been seen.
