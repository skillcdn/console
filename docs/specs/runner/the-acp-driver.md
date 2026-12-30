# The `acp` driver

A page of [the runner's specification](../runner.md); what every driver is to the runner is in [The driver](the-driver.md).

Any product that speaks the Agent Client Protocol, version 1: the command `runner.json` names as `product`, started once for a session and spoken to over its standard input and output, a JSON-RPC message a line, with the runner as the protocol's client.
Written from the protocol's documentation and the types it publishes, and held by fixtures in its shapes, in tests that call nobody; what an agent does beside the protocol is said in the points below.
Run on Windows 11 by the driver alone, with no runner around it, on 2026-11-12 and on 2026-12-22, against three agents that speak the protocol:

| Agent | Versions | Its model |
|---|---|---|
| The adapter that puts Claude Code behind the protocol (`claude-agent-acp`) | 0.106.0 over Claude Code 2.1.322, then 0.118.1 over 2.1.333 | A lower model of a signed-in account, both times |
| The adapter that puts Codex behind it (`codex-acp`) | 2.6.0 over Codex 0.167, then 2.16.1 over 0.178.0 | A lower model of a signed-in account, then a scripted one on the machine, with no account |
| OpenCode, which speaks the protocol itself | 1.19.6, on 2026-12-22 | A scripted one on the machine, with no account |

- Seen with each: what it is and offers asked, a turn with a shell command and its result, and a tool of the browser.
- With the two adapters, on the first day: a change to a file; a message read now, which stopped the turn and was the next; an interrupt; the level of effort set in a running session; a conversation gone on with in a new process; a picture handed over and read; and leave asked for, given and refused.
  With the one for Codex also the model set in a running session, a conversation that was not there begun anew with the agent's reason, and a model it does not offer left to the product's own.
- With the one for Claude Code again on the second day, and besides: a conversation that was not there, a session stopped in a turn, the product ended from outside in a turn, which is `crashed`, and `/compact`.
  No picture was handed over that day.
- With the one for Codex on the second day, by the scripted model: `/compact`, a usage limit, a key the model's service refused, and no sign-in at all, which is `sign_in`.
- A product that is not on the machine is said as not found, `failed` with `start`.
- Not seen: 2.16.1 of the adapter for Codex with an account and a model of its own; any of the three on a Mac or on Linux; and the runner whole with one of them.
  The runner whole, with this driver, was run against a scripted agent only, which is where a model chosen in a running session was seen to stay the old one on the agent's page, and the calls of a second turn, numbered as the first's, to be missing from the transcript; both are corrected.

## Starting an agent over `acp`, and its session

- **Started** as the command and the words `runner.json` names, in the desk.
  The runner says `initialize` with version 1, what it is with the command's own version (`clientInfo`), and offers no file and no terminal of its own (`fs` and `terminal` both off), so that the agent works with its own tools in the desk, and a request for one is answered as a method that is not offered.
  A product that answers with another version is `failed` with `start`.
- **The session** is opened with `session/new`, the desk as its directory and, where `browser` is `headless` or `window`, the browser's relay as its one MCP server ([ADR-0307](../../adr/agent-browser.md)), else none.
  A conversation is gone on with where the agent can: `session/resume` where it resumes, `session/load` where it only loads, with what it replays then left unread; an agent that does neither begins a new one, and the transcript says so.
  A conversation the agent cannot go on with, one it has no more or never kept, is said in the transcript with the agent's reason, and a new one begins, as one begins where the conversation kept was another driver's; an agent that says it is not signed in is said as that.
  The id of the session is the conversation's.

## An agent over `acp` and the browser

- **The browser** is named with the session, begun or gone on with, in the protocol's shape for a server the agent starts itself, which every agent of the protocol is to take: `chrome-devtools`, the command and its words as the `claude` driver names them.
  Of the runner's variables it is named `XDG_CONFIG_HOME`, where it is set, a path by which the relay finds the command's sign-in, and `CONSOLE_DEFAULT_URL` and `CONSOLE_DEFAULT_ACCOUNT`, by which it takes the runner's own among several.
  The session the driver opens to ask what an agent offers is named none.
  Nothing of the agent's own configuration is read or written, and the protocol has no word for a server that did not start: an agent whose own configuration names a browser's server has two, of which one has the profile, and a session whose server did not start says nothing of it.
  An account that keeps a browser of its own arrangement names `"none"`.
  An agent that refuses a session it is named the server with is opened one without it, and the transcript says so, with the agent's reason.
  Seen with the three agents at `headless` (2026-12-22, `chrome-devtools-mcp` 1.17.0): each started the relay in the desk and offered its model the browser's tools with the relay's own, `fill_secret` among them, and a local page was opened and a script read its title;
  under Claude Code also in a conversation gone on with, and at `none` with no such tool; under Codex also a picture of the page, handed in.
  A product ended from outside with the browser open left no process behind.
  Where the program was missing, the relay ended with 1 and the session said nothing of it, as above.
  Codex may ask its model for the first time before the server is up: the tools were missing from that request of a session, and there in a later one of the same turn.
  The adapter for Claude Code and OpenCode start the server with the variables they have themselves; Codex starts it with a few of the system's and none of the runner's but the one it is named, which it was seen to pass on.
  So a sign-in given in `CONSOLE_URL` and `CONSOLE_TOKEN` is not found by the relay there, and `fill_secret` and `keep_secret` have no store to ask: the protocol names a server's variables with their values only, and a token is not written into a session; the `codex` driver names them without.
  The relay's two tools were called in sessions of Codex, by a scripted model, and of Claude Code (2026-12-23), at a console and at pages on the machine, with an invented account and invented secrets:
  the relay found the command's sign-in under the `XDG_CONFIG_HOME` it was named, with both, and in the account's home, with Codex; `fill_secret` typed the whole value into a field named by its uid and into one named by a selector, and at another host typed nothing and said why;
  `keep_secret` kept the token a page showed; a page that repeated the value was read with `[secret <name>]` in its place, and no picture of it was taken; neither value stood in an event of the driver's, in what the model was sent or in what the product kept of the session.
  At `window`, under Codex, a window opened with the page, which was read, and was gone with the session.
  Not seen: the sign-in in the account's home under Claude Code, and an agent that refuses a session with the server.

## A turn over `acp`, and why none is steered

- **A turn** is `session/prompt`: what arrived together as one prompt, each message a block of text, with its pictures as `image` blocks where the agent takes them (`promptCapabilities.image`).
  The session says whether it does once the agent has said so, and the runner then hands a picture over as a file alone, saying so; for a message sent before that, the driver adds a line saying how many were not shown and where they are in the desk.
  How the turn ended is the answer's `stopReason`: `end_turn` is a turn completed; `cancelled` one that was stopped; `max_tokens` and `max_turn_requests` are said as a `status` and are a turn that ended; `refusal` is the model's, `refused`; an error on the request is said, and is a turn that ended.
  A turn the agent itself ends as cancelled where it was refused leave, which nobody stopped, is said as that.
  What a turn cost is not said (`turn_completed` with no `tokens`), though the three agents above send a `usage` with the answer: the protocol calls it unstable and has it count the session, the two adapters count the turn's requests summed, and OpenCode the last request of the turn alone, with nothing in it that says which.
- **No message is taken in a turn** (`steer: false`).
  One that arrives while a turn runs is the next turn's; one that is to be read now, and an `interrupt`, say `session/cancel` first, and the agent answers the turn as cancelled.
  Looked at again on 2026-11-24, in the protocol's own pages, its client library (2.9.1) and the source of the two adapters as published then, the one that puts Codex behind the protocol (2.10.0) and the one that puts Claude Code behind it (0.110.1), none of them run ([ADR-0153](../../adr/agent-sessions.md)).
  Version 1, which the driver speaks, has no message in a turn: `session/prompt` is answered when the turn ends, and `session/cancel` is all a client may say meanwhile.
  Version 2 lets a client prompt while the agent works, the agent putting the message in at once or holding it, in the order received, with no word for which it did; it is a preview that its authors say may change in any release, a client asks for it by the version it names when it begins, and it ends a turn otherwise than version 1 does, so that speaking it is another driver's worth of reading.
  Over it, one adapter puts the message in at once and the other holds it until the turn ends.
  Both adapters also take a request of their own beside the protocol, `_session/steering`, which they say they do in what they answer first (`_meta.steering.supported`) and which is proposed for the protocol:
  it puts a message into the turn under way and answers that it did, and over version 1 says nothing more of it, so the driver could not say when the agent read it, which is when a message is `taken` and delivered.
  One adapter lets go of such a message where the turn is stopped before it was read, and the other stops the answer the model is giving to put it in.
  So that request is not spoken, and the driver stays as it is until the protocol itself has a message in a turn and says when it was read.
  Codex and Claude Code each have a driver of their own that takes one.

## What is read of an agent over `acp`

- **What it reads** are the `session/update` notifications.
  The agent's message and its thought arrive in pieces and are kept until whole: an `assistant` and a `thinking` block each, ended by whatever comes that is something else.
  A `tool_call` is a `tool_call` event, its title with its input, said once the input is whole: an agent may open a call with nothing in it and send what it is called with in updates, a field at a time, and the protocol has no word for the last of them.
  So a call is said when the agent runs it, asks leave for it, ends it or says anything of it that is no input, before the agent's next words, and else ten seconds after the last of its input came;
  what is said of another call says nothing of this one, since calls made together are written, asked leave for and run in turns;
  a call opened under an id whose call is done is another call, so that an agent that numbers its calls anew at every turn has each of them on the record; the update that completes it or fails it a `tool_result`, with what the call held last: an update names what changed and leaves the rest as it was, so what was said when the call began is its result where its end says the status alone.
  The result is the text of its content, a file by its path with what became of it (written, changed, removed), and its pictures handed in;
  where the content holds no text, what the call's command printed, which an agent may send beside the protocol while the command runs (`_meta.terminal_output`, whole, or `_meta.terminal_output_delta`, a piece at a time, shown to 200,000 characters and kept a little beyond, so that it is cut once the secrets are out of it); and its output as data where there is neither.
  Output that is the answer of a server's tool, which an agent may hand on as it came (`rawOutput` with the answer's `content`, under `result` or not) and not as the call's content, is read as that content, its words and its pictures, or as why the tool did not answer.
  The protocol names no sub-agent, so no event says one made it.
  A `plan` is a `status`.
  A choice the agent changed is kept, and said to the runner where it is the model or the effort.
  The rest, the commands it offers, its mode, what it used and what a person typed said back, is none of the transcript's.
  What the agent tells beside its work, a warning or an error of its own, is taken as a `notice` (the client says that it takes them, `session.notices`, or an agent says such a thing as its own words in the middle of an answer): a `status`, or an `error` where the agent says it is one.
  That the agent put the conversation in fewer words (`compaction_update`, which the client says it takes, `session.compaction`, or an agent shows it as a tool call) is a `status` with `compacted: true` and the driver's `compacted` to the runner, as with `claude` ([ADR-0166](../../adr/messenger.md)), once for each; one that failed is a `status` with the agent's reason, and its summary is not read.
  A block is its words, without the empty lines an agent may begin or end it with.

## What an agent over `acp` asks leave for

- **What the agent asks leave for** (`session/request_permission`) is answered at once, since nobody is at a terminal, and recorded as a `permission` event.
  `permissions` in `runner.json` says how, in the driver's own two words, there being no one product to take a word from: `allow`, the one where it names none, takes the option that allows the call once, since an agent refused everything does no work; `deny` takes the one that refuses it once, for an agent that is to do only what its own mode lets it without asking.
  An agent that offers neither is answered that the request was cancelled.
  What an agent does without asking is its own mode's, and the protocol has a session say its modes and set one: a choice of the category `mode`, or `session/set_mode` ([ADR-0091](../../adr/agent-sessions.md)).
  The mode the other two drivers name, in which the product works without asking and a review of its own holds back what looks unsafe, is the agent's to have under whatever name it gives it; the protocol has no word for it.
  So `permissions` may also name one of the agent's own modes: the session is set to it, and what the agent still asks is refused, since the mode is what it may do with nobody there.
  Where `permissions` names none, an agent the driver was run against is set to the mode it has for a run nobody attends, and what it still asks is refused: `agent`, its automatic review, for the adapter that puts Codex behind the protocol, which in that mode asked nothing in the runs seen, a file written beside the desk included, and in `read-only` asked leave to write;
  `auto` for the adapter that puts Claude Code behind it, which starts in it where the model has one, or in the one its account's settings name, and in its manual mode, `default`, asked leave to write.
  The adapter for Codex at 2.16.1 asked nothing in `read-only` either: a review of its own answered in the runner's place.
  Any other agent, OpenCode among them, runs in its own mode and is allowed each call once, as above: the driver cannot tell an agent that asks only for what its review held back from one that asks for everything, so whoever prepares its desk names its mode.
  A mode named that the agent does not offer is a mistake in the desk's file: the transcript says so with the modes the agent offers, the agent runs in its own, and what it asks is refused.
  When an agent gains such a mode, naming it in `runner.json` is all its desk needs; the driver's list of what each agent calls it (`UNATTENDED_MODES` in `acp.ts`, beside the versions tried) is where it becomes the default, once it was run.

## When an agent over `acp` cannot go on

- **An agent that cannot go on.**
  A product that is not there to start, or that opens no session in two minutes, is `failed` with `start`.
  The protocol's own code for a request it takes only when signed in (`-32000`), and an error that says so, is `failed` with `sign_in`; what an error says is its message with what it carries beside it (`data`), since an agent may say no more than that something failed and put why there.
  A process that ends by itself is `crashed`, or `start` where it ends before its session is open.
  An error on a turn's request that says the usage limit is reached, read by pattern and seen with the adapter for Codex (2.16.1) as a scripted model answered it, is `failed` with `usage_limit` and no moment, and the session stays open for the runner to try again; the protocol has no word for an allowance, so the agent is told nothing before the limit.
  What the driver cannot tell is a turn the agent ended as completed while saying, in its own words, that it failed, as the adapter for Codex did in 2.6.0, by its source, with an error of its model: that is a turn completed, with the agent's words in the transcript.
  In 2.16.1 a usage limit and a refused key are errors on the request.

## The model over `acp`, stopping and signing in

- **The model and the effort** are the session's choices of the categories `model` and `thought_level` (`configOptions`): what the agent offers is what the account's settings choose from, each set with `session/set_config_option` when the session opens and when a `set` arrives, in a running session (`set: true`).
  What the session runs with is said when it opens and again whenever that changed, by a `set` taken or by the agent itself, so that the heartbeat's `running` is what the agent runs with now and not what its session began with.
  What it offers is asked without a session to run: the product is started, asked what it is (`agentInfo`, whose name is what the runner calls it and whose version is its version), a session is opened for its choices and closed again where the agent closes one (`sessionCapabilities.close`), and it is left.
- **Stopping** closes the product's input, then asks it to end, then ends it.
- **Signing in** is the product's own, in the agent's OS account, as with `claude`: the protocol's `authenticate` is not spoken, since it asks a person.
  Nothing is known of when it ends, and nothing is said ahead ([ADR-0261](../../adr/runner.md)).
