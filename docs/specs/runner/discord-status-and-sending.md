# Status at Discord

A page of [the runner's specification](../runner.md); how the runner decides how the agent stands, and when it says so, is in [Wake sources](wake-sources.md), and the source itself in [The `discord` wake source](discord.md).
Written from Discord's documentation of a presence and of the typing indicator, and tested against an invented connection and invented answers: neither was seen at Discord.

## The agent's status at Discord

Discord has two places for how an agent stands ([ADR-0170](../../adr/messenger.md)), and the source uses both ([ADR-0327](../../adr/messenger-discord.md)): the words beside the bot's name, and the sign that the bot types.

- **The words** are the bot's custom status.
  `thinking`, `working` and `limited` are shown with the source's own words, `Thinking`, `Working · a bit slow to reply` and `Recharging`, in the workspace's language where the package speaks it, or with the words `runner.json` names under `status` ([`runner.json`](runner-json.md)).
  `limited` says the moment the agent is back after them where the product named one (`Recharging · back at 05:40`), and leaves it out where the two together are more than a status holds.
  The words are one line of a hundred characters at the most.
  A bot's status carries no emoji, so the emoji `runner.json` names is left out.
  `idle` takes the words away, and the bot stays shown as there.
- **They are sent over the connection the source listens on**, since Discord takes a presence over the gateway and by no call: `show` finds the connection its own source holds, by what the source keeps, which the runner hands to both.
  A presence is sent only where its words are others than those that stand, four within twenty seconds at the most, and what the runner said meanwhile is not sent: the latest is, when its turn comes.
  A session begins with what is to be shown, and after one was gone on with it is said again, since it may be another thing than when the connection ended.
  Which words stand there is the connection's to say: what a session was begun with counts as shown once Discord took the session and not before, and what was sent over it once it was sent.
- **While the source is not connected**, nothing is shown: the source says so once in a line, and once more when the status is shown again.
  Nothing is told to the agent, since Discord refuses no bot its presence.
- **As the runner ends**, nothing is taken back: the connection ends with it, and Discord shows the bot as away, its words gone with it.
- **The sign that the bot types** is shown where a message that wakes the agent was heard, in its channel or thread, for as long as the runner says `thinking`:
  a call of the bot's own (`POST /channels/{channel}/typing`), which Discord shows for ten seconds, made when the message is heard and every eight seconds after, the last so that the sign stands no longer than thirty seconds after the message was heard.
  It is made with the calls the source listens with, so that a limit Discord named to whoever listens is kept to by the sign too.
  Another message in the same place counts the thirty seconds anew; the sign is shown in the latest twenty places at once.
  `working`, `limited` and `idle` end it, since no answer is seconds away then, and it is not taken up again for a message heard before; the bot's own message there ends it for that place, as Discord takes the sign away with a message.
  Where Discord refuses the sign, for a channel the bot may not write in say, that place is let go and nothing is said; a limit on requests, by whichever name Discord gives it, a failure or an answer that did not come within five seconds is asked past at the next sign.
- With `"status": false` in `runner.json` the runner says nothing of the agent: no words are shown, and nothing is typed.

Not said by Discord's documentation, and assumed: how often a presence may be sent, which the source holds to four within twenty seconds; how long a custom status may be; and that the sign of typing goes away once the bot's message is there.
