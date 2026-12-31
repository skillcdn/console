# Status, sending and reading at Slack

A page of [the runner's specification](../runner.md); what every wake source is to the runner is in [Wake sources](wake-sources.md).

## The agent's status at Slack

- **The agent's status** (`show`, [ADR-0170](../../adr/messenger.md)) is the member's own status at the messenger, written with the member's own token: `POST https://slack.com/api/users.profile.set`, the token in the `authorization` header, and as JSON a `profile` of `status_emoji`, `status_text` and `status_expiration`.
  The token needs the user scope `users.profile:write`, which the manifest of the skill `running-an-agent` asks for; an app made before it is installed again to hold it.
  Written from the messenger's documentation of that method and from what a trial found of how often it may be called, and tested against invented answers; what was seen of it at a workspace is in [what was not seen run yet](../../../skills/running-an-agent/references/what-was-not-seen-run-yet.md).
  - **What it says**: `:thought_balloon:` and `Thinking`; `:hammer_and_wrench:` and `Working · a bit slow to reply`; `:low_battery:` and `Recharging`, going on with `· back at 05:40` where the moment is known.
    In Korean where that is the workspace's language, and in English for any language the package has no words in: the words are in the language packs (`agents.status`).
    `status` in the account's settings names an emoji or words of its own for each.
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
    and the agent is told once, in a line of the source's own at the end of the next wake it raises that has room for it: `Your status at Slack is not shown while you work (missing_scope): your app lacks the user scope users.profile:write. The skill running-an-agent says how to add it (references/slack-app.md); status=false in your settings shows none (console agent settings)`.
    A call that failed in passing, the network or an answer that does not read, is said once and tried again when the runner next says how the agent stands, so that a status the source could not take back is taken back half a minute later.
    Where the account keeps no `slack.user_token`, nothing is shown and a line says so once.
    Nothing of the token is in a line, a wake or the kept file.

## Sending and reading at Slack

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
- **Who alone reads there** (`onlyReader`, asked only for words with a secret in them; [ADR-0398](../../adr/agent-secrets.md)): the member `conversations.info` names as the other end of a direct conversation (`is_im`), by the workspace and the organization `auth.test` says the account is of.
  Nobody in a channel or a group conversation, in a conversation shared with another organization (`is_ext_shared`), or where Slack refuses to say, `missing_scope` for want of `im:read` among it.
- **Reading on** (`read`, `console agent messages slack:<conversation>[:<thread>]`): the latest of a conversation outside its threads, or of a thread, twenty messages where nothing says how many, which the command says as five, and a hundred at the most, the oldest first; and with `--after <moment>` those alone that were written after that moment, a thread being asked for from there on (`oldest`).
  Twelve thousand characters all together, the newest kept: the first line says how many were left out, and that they are read with the messenger's own tool.
  A first line of the source's says what follows, and each message stands behind a line that says how long ago it was written, by which account and under which moment, `30 seconds ago, from the member U0456WXYZ through an app, the message 1762800570.000100`, with its words and what hangs under it as a wake carries them, six hundred characters of each.
  With `--full` it is all of it, forty thousand at the most, which is what a message at Slack holds; and the line that reads on carries `--full` where it was asked with.
  Of who wrote, the line says what a wake's says ([What a wake from Slack says](slack-wake-text.md)): that they are of another workspace, and what an account of the agent's own that the console knows nobody for is.
  This command reaches nothing the runner remembers, so it asks Slack itself whose the token is (`auth.test`), beside the console, and who the latest five such writers are (`users.info`); what a sending shows of what others wrote since says the same.
  A thread named by a message that began none, as a wake's key names the message itself where it was written in no thread, is read as its conversation.
  What is spelled as no conversation is asked of nobody.
