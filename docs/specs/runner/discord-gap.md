# What was written at Discord while nothing listened

A page of [the runner's specification](../runner.md); the moments a gap is told by, the passes of a read and the one wake a place are every source's, and are in [Wake sources](wake-sources.md).
Written from Discord's documentation and tested against invented frames and answers, as [the source](discord.md) is: none of it was seen at Discord.

- **What was written while nothing listened is read once the source listens again** ([ADR-0325](../../adr/messenger.md)), with the bot's own token, and each message is handed to the rules an event of it meets.
  - **When it reads.**
    Never after a session gone on with: Discord itself sends again what that connection missed, and the source takes it as it takes any event.
    After a session begun anew, where the moment kept (`listened`) is ten seconds or more before the moment the session stood: the runner was down, its machine asleep, or Discord took the session no more.
    And however soon the session stands, where a connection of this runner ended before it in any way but the runner's own stop: nothing says for how long such a connection had heard nothing.
    Only the runner's stop says that the source heard until a connection's end, so only then is the moment kept at an end; every other end leaves the last one kept, up to a minute old.
    A word of Discord's on a session that stands says that its connection lives, and nothing more: where a minute came late on it, of a machine that slept, the gap is found at that word, from the moment kept before the sleep, as [Wake sources](wake-sources.md) has it for every source.
    A frame the machine took in before it slept says nothing of what was written while it slept, so only a session gone on with says that nothing was missed; what the connection brought meanwhile woke already, and is raised by nothing again.
    A wake of a message heard on the session that the console did not take begins a gap at that message's moment, as [Wake sources](wake-sources.md) has it: the read finds the message and raises it.
  - **A sweep and its passes.**
    The whole read of a gap is a sweep, and one go of it a pass: four passes at the most, five minutes apart, each reading only what the one before could not.
    What a sweep read and raised is held in memory for as long as the runner runs.
  - **The places**, two hundred a sweep, in the order of what is said to the agent first.
    The direct conversations the source keeps by name (`direct:<channel>`), the latest heard in first and a hundred at the most: each is read, whatever was written there.
    Then the places of the bot's servers in which Discord says something was written since the gap began (`last_message_id`, as each server is said after a session begins, and as messages are heard since), the latest written in first:
    the threads the account follows that the bot is a member of, or whose membership nothing said yet, and the channels it follows;
    then the places the source keeps a name of and the session names not (`brought:<place>`, `followed:<place>`, and what the account said to follow), the latest kept first, twenty a sweep:
    Discord is asked what each is (`GET /channels/<id>`), and one that is a thread of a server the bot is in, written in since the gap began, is read, which is how a thread archived in the gap is found;
    then every other channel and thread written in since, where a message that names the account or calls it would have woken it.
    Forty of the two hundred are held for those last, and what either kind leaves unused goes to the other.
    A forum or a media channel holds threads and no message of its own, and is asked nothing.
    A channel Discord hides from the bot (the flag `1 << 17`, of a channel it may not view) is asked nothing: Discord says nothing to go by of such a channel but its id, and a read there would be refused, which counts toward what Discord shuts a bot out for.
  - **The servers** of a session are said one by one after its first word.
    A pass reads the direct conversations first and then waits until each server the session named was said, for as long as a message waits for them: five seconds at the most.
    A server Discord says while a pass reads is read by that pass: the places are listed once more, and nothing read is read again.
    A session begun anew while a pass reads empties what the source knows, and Discord says every server again: the pass judges nothing it read against that.
    Before it hands the messages of a place to the rules it waits as at its beginning, five seconds at the most, and lists the places once more by what the new session said.
    A place whose server the source does not hold then, or a thread it does not, is not counted as read and is the next pass's (`1 place it was not answered for`); a thread the pass asked Discord of itself is known again by that answer.
    A server Discord has not said by the end of a pass, one that was unavailable, leaves the pass something, counted against the servers whose places the pass listed: the next pass reads its places where Discord said it since, and after the last pass the runner's line says how many it never said.
    The source keeps a hundred servers and no more (`MAX_SERVERS`): those a session named past that are never said to it, and the line counts them apart, at every pass (`2 servers past what the source keeps`).
  - **The read of a place** is of its latest hundred messages before a minute past the moment the session stood (`GET /channels/<id>/messages`, `before`), and of the hundred before those where the first hundred were all of the gap: two hundred messages a place.
    Of them the sweep takes those written since a minute before the gap began, never further back than seven days, and before that minute past the moment the session stood: what was written after it is the session's own to bring.
    Both moments are Discord's, as a message's is: the machine's clock is set against Discord's by the moment the latest answer of Discord's said it was sent at (`Date`) as the sweep's first pass began, which after a session begun anew is its answer to where to connect.
    The read begins earlier by what Discord's clock is behind the machine's and ends later by what it is ahead, and so does what a wake heard meanwhile tells as written in the gap.
    Where no answer said a moment, or one further than a day from the machine's, no upper moment is put on the read: a place is read from its latest message, and what the session brought already is told apart by what woke.
    Discord's documentation says that a read answers the newest first, and not which messages a read `after` an id answers where there are more than were asked for; so the sweep reads back from the end, as a wake reads what was said before a message.
    A message Discord answers of another place, or one that does not read, is none of the place's.
    A channel or a thread that Discord says was written in before that moment and that answers no message at all is not read, and the line names it (`no_messages`): Discord answers so where a bot may view a channel and not read its history.
  - **Each message is met as its event would have been**, by the one code an event meets ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)), the oldest first:
    a direct message, a mention, a reply to a message of the bot's, a call of everyone or of a role it holds and a message of a thread followed are said to the agent;
    the account's own message has it follow the place, and a message that names it has it follow the channel or the thread, as an event's does;
    and what wakes nobody in a channel followed is noted for [what is gathered](discord-gathering.md), which hands nothing over while a pass reads.
    A message of a thread the source does not know as the bot's waits for no event to come after it.
  - **One wake a place** for the whole sweep, under the key an event's wake has, with the line that says it comes late ([What a wake from Discord says](discord-wake-text.md#the-key-and-the-first-line-of-a-wake-from-discord)):
    for the latest message there that would have woken the agent at once, and where every one would only have waited, a message of a thread followed that names others say, for the latest of those, which waits.
    What was said there before it is read as the wake is raised, as for any wake, so the earlier messages of the gap stand in it once, each that was said to the agent too behind a line that says so ([What was said before a message at Discord](discord-wake-text.md#what-was-said-before-a-message-at-discord)).
    Where an earlier message of the gap has the account follow the place from there on, the place's one wake says so, whichever message wakes: the message that began it has no wake of its own to say it in.
    A message that woke already, in the minute before the gap or on the session since, is raised by nothing, and neither is a place where the account wrote after the latest said to it, nor a message whose wake would wait that another wake carried since.
    Whoever wrote sees that the agent has the message, as with an event's, and a wake that would have waited waits.
    Twenty wakes a pass, the places read first: a place past that gets its wake in the next pass.
    A wake the console did not take is not counted, nothing is kept of it, and nothing more is raised in that pass: the next pass raises it again.
    The wake is handed the ids of what the sweep judged said to the agent there, so its count of the rest includes those its own read does not reach.
    Where the wake's own read of what was said before fails for now, nothing is raised in that pass while another is to come, and the place is owed its wake still;
    at the last pass, or where Discord refuses the read, the wake is raised as it stands, with how many were said to the agent (`What was said there before it could not be read (unavailable). Of it, 1 message was said to you as the one that woke you was: console agent messages discord:<place>`).
  - **Discord's limits on requests.**
    A pass asks one request after another, half a second apart, which leaves the reads of a wake and what the account sends their share of what Discord takes.
    Where Discord answers that there were too many (status 429), the pass waits for as long as it says and asks again: three times a read and five minutes a pass in all, past either of which it asks nothing more in that pass.
    It waits a minute at the most at a time.
    A limit for longer is the place's alone where it is one on that place's reads, which Discord counts apart from every other place's: the place is left to the next pass and the pass goes on.
    Where it is a limit on every call, each place after it says the same at no request, and the pass asks no more once three in a row did.
    So it does once three reads in a row went unanswered, a Discord that is not there not being asked two hundred times over, and with a token Discord takes no more it asks nothing after the first refusal: the next pass asks again.
    A place Discord refuses costs that place alone, for the whole sweep.
    What is none of Discord's own answer, a refusal that carries no code of its (`http_403`, `http_404`) or an answer that does not read (`unreadable`), is asked again in the next pass, and three such in a row end the pass as three unanswered do.
  - **One pass asks 420 times at the most** where each request is answered: two pages for each of two hundred places, and twenty questions of what a place is; a read asked again after a limit, three times at the most, is beside them.
    Half a second apart that is three and a half minutes of requests, beside the five seconds the servers are waited for and the five minutes a pass is held for limits at the most.
    Beside them each wake it raises reads its place as any wake does, twenty wakes a pass.
  - **The runner's line** says a pass in counts, which add up over a sweep: `the discord wake source read what was written in the last 3 hours, after nothing listened for a while: 2 direct conversations, 5 channels and 1 thread, 2 wakes raised`.
    After it, where there is any: what was not read, past the bounds or refused, by the source's short name of why (`; not read: 3 past what one sweep reads, 1 it refused (missing_access)`); how many places held more than a sweep reads of one (`; 1 longer than a sweep reads`);
    and what the next pass takes up (`; it reads again in 5 minutes: 2 places it was not answered for, 1 server Discord did not say yet, 1 wake not raised yet`).
    After the last pass it says what was never read (`2 Discord did not answer for`, `1 server Discord did not say`) and how many places got no wake (`; 1 place said to the agent got no wake`).
    A pass that finds no token to read with says `the discord wake source could not read what was written while nothing listened (no_token): it reads again in 5 minutes`, and what is owed where a pass before it read (`; left: 1 wake not raised`).
    What a pass leaves is the bot's it was read as: it stays while the account keeps no token, and where the token is another bot's by the next pass the read begins anew, which a line says.
    None of it is said to the agent, and nothing is kept of a refusal.
  - **What it does not find.**
    The first message ever from someone in a direct conversation, written in a gap: Discord lists a bot none of its direct conversations, so the source knows one only once it heard a message there, and this one reaches the agent with that person's next message, as what was said before it.
    A thread archived in the gap that the source keeps no name of: one the bot is a member of in which no wake brought the agent, the account never wrote and nobody named it.
    What was written in a channel Discord hides from the bot, which an event would not have brought either.
    Of a place with more than two hundred messages since, the earlier ones.
    What four passes could not read, and a wake the console took at none of them: those reach the agent with the next message there, as what was said before it.
    What was written in the ten seconds before a runner was started again at once, whose moment kept says no gap.
  - **What is assumed of Discord**, where its documentation says nothing.
    That a read `before` an id answers the latest messages before it, as a wake's read of what was said before a message assumes already.
    That `GET /channels/<id>` answers, for an archived thread the bot may view, its last message and whether the bot is a member, and that its messages can be read while it is archived.
