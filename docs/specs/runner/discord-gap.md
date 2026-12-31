# What was written at Discord while nothing listened

A page of [the runner's specification](../runner.md); the moments a gap is told by, the passes of a read and the one wake a place are every source's, and are in [Wake sources](wake-sources.md).
Written from Discord's documentation and tested against invented frames and answers, as [the source](discord.md) is: what of it was seen at Discord, and what was not, is [one list](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).

- **What was written while nothing listened is read once the source listens again** ([ADR-0325](../../adr/messenger.md)), with the bot's own token, and each message is handed to the rules an event of it meets.
  - **When it reads.**
    Never after a session gone on with: Discord itself sends again what that connection missed, and the source takes it as it takes any event.
    After a session begun anew, where the moment kept (`listened`) is ten seconds or more before the moment the session stood: the runner was down, its machine asleep, or Discord took the session no more.
    And however soon the session stands, where a connection of this runner ended before it in any way but the runner's own stop: nothing says for how long such a connection had heard nothing.
    Only the runner's stop says that the source heard until a connection's end, so only then is the moment kept at an end; every other end leaves the last one kept, up to a minute old.
    A word of Discord's on a session that stands says that its connection lives, and nothing more: where a minute came late on it, of a machine that slept, the gap is found at that word, from the moment kept before the sleep, as [Wake sources](wake-sources.md) has it for every source.
    A frame the machine took in before it slept says nothing of what was written while it slept, so only a session gone on with says that nothing was missed; what the connection brought meanwhile woke already, and is raised by nothing again.
    A wake of a message heard on the session that the console did not take has the message's place read back alone, as below: the read finds the message and raises it.
  - **A sweep and its passes.**
    The whole read of a gap is a sweep, and one go of it a pass: four passes at the most, five minutes apart, each reading only what the one before could not.
    What a sweep read and raised is held in memory for as long as the runner runs.
  - **The places**, two hundred a sweep, in the order of what is said to the agent first.
    The direct conversations the source keeps by name (`direct:<channel>`), the latest heard in first and a hundred at the most: each is read, whatever was written there.
    Then the places of the bot's servers in which Discord says something was written since the gap began (`last_message_id`, as each server is said after a session begins, and as messages are heard since), the latest written in first:
    the threads the account follows that the bot is a member of, or whose membership nothing said yet, and the channels it follows;
    then the places the source keeps a name of and the session names not, twenty a sweep:
    what the account said to follow, the latest said first, then what it follows by itself (`followed:<place>`), then where a wake brought the agent from (`brought:<place>`, of a thread whether or not that wake could read it), each the latest kept first, so that a thread archived long ago takes no place before one the account said to follow.
    A thread it keeps such a name of, and knows from an event that says nothing of the bot's membership, one archived in the gap and locked since say, is asked of too, in its turn among those followed: by the answer, the bot is a member of it or not, and what was written there is judged by that.
    Where Discord does not answer for now, the thread is the next pass's.
    A thread the source knows by a word of the bot's membership alone, the bot added to it or taken out of it and nothing said of the thread itself, counts as one the session names not, but where the pass read it already among the threads the account follows.
    So does one Discord says only while the pass reads other places, an archived thread somebody writes in again say: the places were listed without it.
    Discord is asked what each is (`GET /channels/<id>`), and one that is a thread of a server the bot is in, written in since the gap began, is read, which is how a thread archived in the gap is found.
    What it answers of a thread known by such a word alone is taken into what the source knows, where it is a place the source takes, whatever was written there, so that a later gap asks nothing of it.
    One Discord refuses the question of, or answers as a place the source takes nothing of, is asked of again by the next gap, as any place the session names not.
    One the pass leaves to the next is left with Discord's answer kept in what the pass leaves, however it came to be left: of a server the session named and Discord did not say yet, its read not answered for now or answered by a page that does not read, or not judged against a session begun anew.
    The next pass judges it by that answer at no second question, whatever took the place out of what the source knows in between, a session begun anew say, and it takes no second of the twenty.
    An answer that names another place is none of the place's and is not kept: the place is left to the next pass as one Discord did not answer for, and is asked of again there.
    How many such places were past the twenty is said in the runner's line (`6 past what one sweep asks Discord of`);
    then every other channel and thread written in since, where a message that names the account or calls it would have woken it.
    Forty of the two hundred are held for those last, and what either kind leaves unused goes to the other.
    A forum or a media channel holds threads and no message of its own, and is asked nothing.
    A channel Discord hides from the bot (the flag `1 << 17`, of a channel it may not view) is asked nothing: Discord says nothing to go by of such a channel but its id, and a read there would be refused, which counts toward what Discord shuts a bot out for.
  - **One place alone** is read back where the source listened all the while and the agent may have nothing of what stands there: Discord is asked of that place, and no other is read, raised in or counted from.
    It is the place of a wake the console did not take, from that message on; a place that turned out a thread, from the message that had the account follow it on; and a thread the account follows by its word, from the word on.
    Of such a thread the source knows what it passed over as nobody's before it knew the word and holds no more ([What arrives before the event it is read by](discord.md#which-discord-messages-wake-the-agent)), the latest message of each of a thousand threads.
    Where that stands after the word, the thread is read as the bot's join was tried, whether or not Discord took it; a message that woke by its own event is no reason to read, and what is heard from then on wakes at once.
    Once the bot is in the thread it is read too where the source was sent nothing of what was written since the word, of a private thread the bot was no member of or one the source knew nothing of, and where a runner before this one stopped within a minute of the word, by when it may not have known it.
    Each such place has a beginning of its own, kept as `behind:<place>` until its read is through: a runner started again in the middle reads those places and nothing else.
    What a wake tells as said to the agent in a gap goes by that beginning in that place, and by none anywhere else; a gathering goes by none of them, and hands over what it would with no such read.
    The runner's line names no while in which nothing listened: `the discord wake source read the places where the agent may have missed a message (a thread followed before the source knew so, or a wake the console did not take): 0 direct conversations, 0 channels and 1 thread, 1 wake raised`.
  - **The servers** of a session are said one by one after its first word.
    A pass reads the direct conversations first and then waits until each server the session named was said, for as long as a message waits for them: five seconds at the most.
    A server Discord says while a pass reads is read by that pass: the places are listed once more, and nothing read is read again.
    A session begun anew while a pass reads empties what the source knows, and Discord says every server again: the pass judges nothing it read against that.
    Before it hands the messages of a place to the rules it waits as at its beginning, five seconds at the most, and lists the places once more by what the new session said.
    A place whose server the source does not hold then, or a thread it does not, is not counted as read and is the next pass's (`1 place it was not answered for`); a thread the pass asked Discord of itself is known again by that answer, and where it could not be judged in this pass the answer is kept for the next, as for every such place a pass leaves.
    A server Discord has not said by the end of a pass, one that was unavailable, leaves the pass something, counted against the servers whose places the pass listed: the next pass reads its places where Discord said it since, and after the last pass the runner's line says how many it never said.
    The source keeps a hundred servers and no more (`MAX_SERVERS`): those a session named past that are never said to it, and the line counts them apart, at every pass (`2 servers past what the source keeps`).
  - **The read of a place** is of its latest hundred messages before a minute past the moment the session stood (`GET /channels/<id>/messages`, `before`), and of the hundred before those where the first hundred were all of the gap: two hundred messages a place.
    Of them the sweep takes those written since a minute before the gap began, never further back than seven days, and before that minute past the moment the session stood: what was written after it is the session's own to bring.
    Both moments are Discord's, as a message's is: the machine's clock is set against Discord's by the moment the latest answer of Discord's said it was sent at (`Date`) as the first pass of the sweep begins that has one to go by, which after a session begun anew is its answer to where to connect; every pass after it reads by the same difference, whatever an answer says since.
    The read begins earlier by what Discord's clock is behind the machine's and ends later by what it is ahead, and so does what a wake heard meanwhile tells as written in the gap.
    Where no answer said a moment, or one further than a day from the machine's, no upper moment is put on the read: a place is read from its latest message, and what the session brought already is told apart by what woke.
    A thread the bot was no member of as the gap began is read from its latest message too, whatever the clocks say, at the same number of requests: a message of the gap may have the account follow it, and what the session brought after that was nobody's as it was heard, the thread not being read yet.
    Of what stands past that moment there, and of what the session brings of the thread while its pages are read, the sweep takes only what stands after such a message.
    Discord's documentation says that a read answers the newest first, and not which messages a read `after` an id answers where there are more than were asked for; so the sweep reads back from the end, as a wake reads what was said before a message.
    A message Discord answers of another place, or one that does not read, is none of the place's.
    A channel or a thread that Discord says was written in before that moment and that answers no message at all is not read, and the line names it (`no_messages`): Discord answers so where a bot may view a channel and not read its history.
    That goes by what Discord said of the place's last message as it first named the place to the session, where that message is of the gap: a message heard on the session since moves the last id the source keeps of the place, and says nothing of the gap.
  - **Each message is met as its event would have been**, by the one code an event meets ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)), the oldest first:
    a direct message, a mention, a reply to a message of the bot's, a call of everyone or of a role it holds and a message of a thread followed are said to the agent;
    the account's own message has it follow the place, and a message that names it has it follow the channel or the thread, as an event's does;
    and what wakes nobody in a channel followed is noted for [what is gathered](discord-gathering.md), which hands nothing over while a pass reads.
    Not noted is what the agent has by then, which the place's wake or one before it carried or brought it past: a gathering would read the channel for it and find nothing new.
    A read that waits for a connection owes nothing meanwhile, since no pass of it begins: a gathering reads the channel then and raises what was said to the agent itself, and the read that follows tells that apart by what woke.
    A channel a gathering leaves for a read that owes it its wake, and a wake of what a gathering found said to the agent that the console did not take, each cost a whole interval, since the gathering marks its moment before it reads.
    What stands in a server from before the bot was added to it is nobody's, but for what names the account.
    A message of a thread the source does not know as the bot's waits for no event to come after it.
    An app's answer that is still to come as the read meets it, or a wake's own read of what was said before, has no words yet: it is remembered as one heard is, and the change that ends it wakes the agent where it was said to it ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)).
    One that was still to come as the source last heard or met it, and has its words by the read, is of the gap whenever it was posted: its place is read for it too, though nothing was written there since.
    Whether the bot is a member of a thread, and whether the account follows a place, is judged as it stands when the place is read, not as it stood when the message was written; what was written in a thread before the bot last joined it is nobody's at the read as at an event ([Which Discord messages wake the agent](discord.md#which-discord-messages-wake-the-agent)).
    But what stands after a message that has the account follow the thread is the agent's at the read as at an event, though the bot joins only then: heard live, that message would have had it join at once.
    So the place's one wake tells of all of it, as in a thread followed since before the gap.
    A message the source met before, heard in the minute before the gap say, begins nothing again: what Discord said of the bot's membership since stands, and the bot does not join again a thread somebody took it out of after that message.
  - **One wake a place** for the whole sweep, under the key an event's wake has, with the line that says it comes late ([What a wake from Discord says](discord-wake-text.md#the-key-and-the-first-line-of-a-wake-from-discord)):
    for the latest message there that would have woken the agent at once, and where every one would only have waited, a message of a thread followed that names others say, for the latest of those, which waits.
    The latest that is owed a wake still, of the latest twenty held for that: one that woke already, by its own event come after the session stood, leaves the wake to the latest before it that nothing woke for, and where none is owed the place is done.
    What was said there before it is read as the wake is raised, as for any wake, so the earlier messages of the gap stand in it once, each that was said to the agent too behind a line that says so ([What was said before a message at Discord](discord-wake-text.md#what-was-said-before-a-message-at-discord)).
    One of them that a wake carried before as information, a wake that waits say, raised between the moment the session stood and the read of the place, is counted in the heading still, whatever that wake marked as brought: nothing woke for it.
    Where the wake then carries nothing of what was said before, a line of its own says how many (`Of what was said there before it, 1 message was said to you as the one that woke you was: console agent messages discord:<place> --limit 20`).
    What stands before the account's own later message there is neither marked nor counted: the account was there since.
    Where an earlier message of the gap has the account follow the place from there on, the place's one wake says so, whichever message wakes: the message that began it has no wake of its own to say it in.
    In a thread it has the bot join too; and where no wake is owed there, an event's having told of that message, or Discord did not take the join with the wake, the bot joins once the thread was read ([Where the account listens at Discord](discord.md#where-the-account-listens-at-discord)).
    A message that woke already, in the minute before the gap or on the session since, is raised by nothing, and neither is a place where the account wrote after the latest said to it, nor a message whose wake would wait that another wake carried since.
    What the account wrote there on a session counts so however late the read comes to the place: the source remembers its own latest message of a thousand places, in memory alone.
    Whoever wrote sees that the agent has the message, as with an event's, and a wake that would have waited waits.
    The bot is shown as typing in the place only once the wake went up: one that comes back with nothing raised shows nothing.
    Twenty wakes a pass, the places read first: a place past that gets its wake in the next pass.
    A wake the console did not take is not counted, nothing is kept of it, and nothing more is raised in that pass: the next pass raises it again.
    The wake is handed the ids of what the sweep judged said to the agent there, so its count of the rest includes those its own read does not reach.
    So is the wake of an event heard there after the sweep judged the place and before it raised its wake, and nothing is owed there then.
    Where the wake's own read of what was said before fails for now, nothing is raised in that pass while another is to come, the place is owed its wake still, and the try is one of the pass's twenty;
    at the last pass, or where Discord refuses the read, the wake is raised as it stands, with how many were said to the agent (`What was said there before it could not be read (unavailable). Of it, 1 message was said to you as the one that woke you was: console agent messages discord:<place> --limit 20`).
    A place whose wake came back unread is tried no more in that pass; and a message a wake counted as said to the agent without carrying it is kept as told, the agent having been told of it with the command that reads it: in one name of its place, whatever the count, so that nothing raises it, or counts it again in the same conversation ([what a wake says](discord-wake-text.md)).
  - **Discord's limits on requests.**
    A pass asks one request after another, half a second apart, which leaves the reads of a wake and what the account sends their share of what Discord takes.
    Where Discord answers that there were too many (status 429), the pass waits for as long as it says and asks again: three times a read and five minutes a pass in all, past either of which it asks nothing more in that pass.
    It waits a minute at the most at a time.
    A limit for longer is the place's alone where it is one on that place's reads, which Discord counts apart from every other place's: the place is left to the next pass and the pass goes on.
    Where it is a limit on every call, each place after it says the same at no request, and the pass asks no more once three in a row did.
    Whoever paces the passes is told the longest wait of those three then ([wake sources](wake-sources.md)): the next pass begins no sooner than that, thirty minutes at the most, so that no pass is spent on a Discord that answers nothing, and the pass's line says that wait where it says five minutes (`it reads again in 30 minutes`).
    So it does once three reads in a row went unanswered, a Discord that is not there not being asked two hundred times over, and with a token Discord takes no more the pass stops at the first refusal, as said under the runner's line.
    A place Discord refuses costs that place alone, for the whole sweep.
    What says nothing of the place and may last, a refusal that carries no code of Discord's (`http_<status>`), an answer that does not read (`unreadable`) or a number of Discord's that refuses whatever is asked for now (`request_blocked`, `overloaded`, `disabled_for_now`), is asked again in the next pass, and three such in a row end the pass as three unanswered do.
    In a pass after the first, a place whose last answer was such is asked of after the other places, so that what may answer is not kept behind what lasted, and the last line names why (`3 Discord did not answer for (http_403)`).
    A refusal whose code is 0 is taken as carrying none.
  - **One pass asks 420 times at the most** where each request is answered: two pages for each of two hundred places, and twenty questions of what a place is.
    One question more is asked of each thread whose membership nothing said and that the source keeps a name of; a read asked again after a limit, three times at the most, is beside them.
    Half a second apart that is three and a half minutes of requests, beside the five seconds the servers are waited for and the five minutes a pass is held for limits at the most.
    Beside them each wake it raises reads its place as any wake does, twenty wakes a pass.
  - **The runner's line** says a pass in counts, which add up over a sweep: `the discord wake source read what was written in the last 3 hours, after nothing listened for a while: 2 direct conversations, 5 channels and 1 thread, 2 wakes raised`.
    After it, where there is any: what was not read, past the bounds or refused, by the source's short name of why (`; not read: 3 past what one sweep reads, 1 it refused (missing_access)`); how many places held more than a sweep reads of one (`; 1 longer than a sweep reads`);
    and what the next pass takes up (`; it reads again in 5 minutes: 2 places it was not answered for, 1 server Discord did not say yet, 1 wake not raised yet`).
    After the last pass it says what was never read (`2 Discord did not answer for`, `1 server Discord did not say`) and how many places got no wake (`; 1 place said to the agent got no wake`).
    A pass that can ask nothing stops at once: the source has no calls as it begins, or does not know the bot's own account; Discord refused the token its calls were made with; or what they were made with is no token by its shape.
    So does one whose calls were ended under it, as they are where the account keeps that token no more and after the wait that follows a refusal for good ([the source](discord.md)).
    Such a pass is none of the four and lets nothing go, at the last pass either.
    The read a wake makes of what was said before its message is an asking of the pass's as any other: it is made with the calls the pass began with, never with those of a session that stood since, which may be another bot's, and where it is answered so, that wake is not raised and the pass stops the same.
    It says `the discord wake source cannot read what was written while nothing listened for now (no_token): it reads on once it can ask again`, with the source's short name of why (`no_token`, `unauthorized`, `not_a_token`) and what is owed where a pass before it read (`; left: 1 wake not raised`, or `; left: the places not read yet` where no wake is owed), once, until a pass is answered again.
    The read goes on at once with the session that stands next, and while the same session stands it looks again every five minutes, at no request.
    What a pass leaves is the bot's it was read as: where the token is another bot's by the next pass the read begins anew, its four passes counted from that one, which a line says.
    What stays meanwhile is bounded as ever: the places of one sweep in memory, and the gap's beginning, kept until its read is through and read no further back than seven days.
    None of it is said to the agent, and nothing is kept of a refusal.
  - **What it does not find.**
    The first message ever from someone in a direct conversation, written in a gap: Discord lists a bot none of its direct conversations, so the source knows one only once it heard a message there, and this one reaches the agent with that person's next message, as what was said before it.
    A thread archived in the gap that the source keeps no name of: one the bot is a member of in which no wake brought the agent, the account never wrote and nobody named it as far as the source heard, a mention written in the gap itself among what it did not.
    One in which the account wrote for the first time in the gap itself is such a thread too, and its join is asked with its next message there.
    What was written in a thread, or in a server, during an earlier membership of the bot's, read after the bot left it and was added again: Discord says the latest joining alone (`join_timestamp`, `joined_at`), and what was written before that is nobody's, but for what names the account.
    What was written in a channel Discord hides from the bot, which an event would not have brought either.
    What was written in a channel the bot may view and not read the history of, which answers no message at all (`no_messages`).
    The places of the servers past the hundred the source keeps, for a bot in more than that.
    Of a place with more than two hundred messages since, the earlier ones.
    What four passes could not read, and a wake the console took at none of them: those reach the agent with the next message there, as what was said before it.
    What was written in the ten seconds before a runner was started again at once, whose moment kept says no gap.
    An app's answer posted more than a minute before the gap began, still to come as the runner stopped or as far as it had heard by then, that ended before the read that follows met it: the answers still to come are remembered in memory alone, and nothing says of such a message when its words were written.
    One still to come as the runner is started again that ends on the new run, where no read of that run met it before it ended: it wakes nobody as it ends, and is not noted for a gathering either.
    An app's answer that stands among what a wake counted, where it had not ended as the runner stopped, or its own wake was not taken by then: what was counted is kept as told, the answer with it.
    An app's answer in a thread that does not name the account, still to come as a session began anew and ended on that session, where that session names the thread no more, archived since, or says that the bot joined it after the answer was posted: what the session says of the thread is all there is to go by then.
  - **What is assumed of Discord**, where its documentation says nothing.
    That a read `before` an id answers the latest messages before it, as a wake's read of what was said before a message assumes already.
    That `GET /channels/<id>` answers, for an archived thread the bot may view, its last message, and that its messages can be read while it is archived.
    That the moment an answer says it was sent at (`Date`) is, to within the minute the read allows either side, the clock Discord makes a message's id by.
    That the moment Discord says the bot joined a thread (`join_timestamp`) is since when the thread's messages were the bot's to hear.
    That the answer carries the bot's own thread member where the bot is one is what Discord's page says, and nothing assumed.
