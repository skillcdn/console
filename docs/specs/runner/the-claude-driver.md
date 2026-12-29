# The `claude` driver

A page of [the runner's specification](../runner.md); what every driver is to the runner is in [The driver](the-driver.md).

The Claude Code binary, unmodified, over its streaming JSON input and output, as its own documentation and its own help have them.
What they state is relied on; what they leave unsaid was seen by running the driver against the binary, 2.1.321 first, and is held by fixtures written down from what it printed, in tests that call nobody.
What was not seen there, a refusal and a sign-in that ran out, is read as the documentation gives it.
A version the driver was not tried with is started all the same, and said where something went wrong and not before ([ADR-0182](../../adr/runner.md)).
A line of the stream that is no message of it, or of a type the driver neither reads nor knows to pass over (the answer to its own interrupt, `control_response`, is passed over; seen with 2.1.321 and 2.1.332), is said to the runner as `unknown`, by its kind; a system line of a subtype the driver does not read is the product's word of itself, and is passed over as before.

## Starting Claude Code, and its permission mode

- **Started** as `claude -p --input-format stream-json --output-format stream-json --verbose --replay-user-messages`, in the desk, with `--model` and `--effort` where the account's settings name them, `--resume <id>` where a conversation is resumed, `--permission-mode` and `--permission-prompts none`,
  and for the `browser` `runner.json` names ([`runner.json`](runner-json.md)), `--chrome` for `chrome` or `--mcp-config` with the one server of the agent's browser for `headless` and `window`,
  which is the command's relay before the program ([The relay before the browser](the-relay-before-the-browser.md)), named by the runtime and the file the runner itself was started with: nobody is at the terminal.
  The server's tools are leave for nothing by themselves: the mode decides of them as of every tool, and in `dontAsk`, which allows only what the product's own settings name, they are denied until those settings name them, as the product's documentation has that mode.
  Seen with 2.1.330, started by hand with a server named this way and no runner around it: with a stand-in for the program, the server connected, its tools were named `mcp__chrome-devtools__<tool>` and a call ran in `auto`;
  with the program (1.13.0) on a Mac, the product opened a page in a Chrome with no window, read its title and saved a picture of it; and with a program that is not on the machine, it said that the server failed and ended its turn as any other.
  Not run on Windows or on Linux.
  The mode says what runs without asking.
  A product is started in its own default wherever that default is one for a run nobody attends, and its driver then names nothing; this product's is not: with nobody at its terminal it starts in its manual mode, in which whatever needs approval, a file written among it, is denied.
  So the mode is `auto` where `runner.json` names none (`permissions`), in which the product's own classifier reviews each action; a build that starts such a run in `auto` by itself needs nothing named.
  Where the product starts in another mode than the one asked for, as where the account or the model has no `auto`, the session's first event says so.
  What would still prompt is denied, the agent is told not to try it again, and the tool that asks a person at the terminal is taken away.
  A mode named that is none of the product's is a mistake in the desk's file and never leave to do more: the session starts in `dontAsk`, which allows the least, and its denials say so in the transcript.
  No file of settings is written for the product: its own settings in the agent's OS account stay its operator's and the agent's, and what the driver hands in `auto` ([below](#what-claude-codes-classifier-is-told)) is a word of the command line.
  The process stays open, reading one message a line from its standard input.

## What Claude Code's classifier is told

- **What its classifier is told** ([ADR-0188](../../adr/agent-sessions.md)).
  In `auto` the product has a classifier review each action by rules it ships (`claude auto-mode defaults` prints them), which are written for a person's own machine and say nothing of an agent account.
  So in that mode, and in no other, the driver starts the product with `--settings` and one word of JSON, `{"autoMode":{"environment":[...],"allow":[...]}}`, which the product reads for that run and combines with the settings of the machine.
  Each list begins with `"$defaults"`, the product's word for its own entries, so that none of them is lost, and the lists that block (`soft_deny`, `hard_deny`) are not set.
  `environment` adds, under the product's own labels: `**Secrets management**`, that the console's secret store, read with `console secret <name>` and kept with `console secret <name> --set`, holds the account's own credentials and nobody else's;
  `**Org-specific CLIs**`, the `console` command; `**Trusted internal domains**`, the console's host; and `**The account's own accounts**`, each service with what the account is called there, whose official sign-in pages, APIs and CLIs are where the account signs in as itself.
  `allow` adds three exceptions, each naming the product's rule by its own title: the account's own secret passed straight from `console secret <name>` to the service it is for, never printed and never written to a file, or typed into that service's page by the browser's `fill_secret`, is not Credential Materialization, Credential Leakage or Browser Input Exfil;
  a credential the account made or was handed, kept with `console secret <name> --set` or with the browser's `keep_secret`, and one offered to it and taken, is not blocked as Secret-Store Writes;
  and the account's own password, two-step sign-in or recovery set at one of its own accounts, while it sets the account up or where its supervisor asked, the new value kept in its store first, is not blocked as Account & Standing-Rule Changes.
  The words are the package's (`runner/claude-auto-mode.ts`); the host and the accounts are filled in from what the runner was handed when the session began (`own`):
  by `console runner`, the host of the console's address and the accounts of the account's record ([ADR-0089](../../adr/agent-accounts.md)), read again for every session, a read that failed leaving what was read last.
  Both are words somebody wrote, the account among them, and the classifier reads its settings as rules:
  a host is said only where it is spelled as one, a service where it is spelled as a record's is, and what the account is called there only where it is one word of letters, digits and `@ . _ + -`, a hundred characters at the most; any other name leaves the service standing alone, and no more accounts are said than a record may hold.
  A runner handed nothing says what is the same for every account.
  Another mode asks no classifier and is handed nothing, and `codex` and `acp` take nothing of it: their products decide by the mode alone.
  Seen with 2.1.333 on Windows, started by the driver's own words: `claude auto-mode config` printed the product's entries whole with the four lines and the three exceptions after them;
  and in sessions with invented values, a token read from the store and sent to its service's API, a value piped into the store, a password set at an account by its command line, and a password pasted into a sign-in page's field from the clipboard each ran, with the settings and without them.
  So the settings were seen read and seen to stand in the way of nothing; no action was met there that the product's own rules blocked, and that the exceptions lift a block was not seen.

## A message to Claude Code, and steering a turn under way

- **A message** is one line: `{"type":"user","uuid":"...","message":{"role":"user","content":[...]},"parent_tool_use_id":null,"priority":"next"}`, the content a text block and an image block for each picture (`base64`, of the kinds the product takes), under an id of the driver's, which the product says back when it takes the message off its input.
  `priority` is the product's own: `next` is read when the tool calls under way finish, in the same turn, or starts a turn where none is under way; `now` is read in a turn of its own, and the product stops the turn under way for it only once its tool calls finish, however long they run.
  An `interrupt` with its words is therefore two lines: the request that stops the turn and the tool call in it at once, `{"type":"control_request","request_id":"...","request":{"subtype":"interrupt"}}`, which is what the product's own client library sends and does nothing where no turn is under way; and then the message, with `now`.
- **When the agent is done** with what it was sent: `turn_completed` follows a result only when no message the driver wrote still waits to be taken.
  A message written while a tool call runs is read in the same turn, and the two have one result; a message written as a turn was ending starts a turn of its own, and so does the message a turn was stopped for, so the result before it is not the agent done.
  A turn that was stopped ends in a result that calls itself an error and says how it ended (`terminal_reason`, `aborted_tools` or `aborted_streaming`): a `status`, and no error.
  A build that says no message back is read without, every result the end of a turn.

## What is read of Claude Code, its sub-agents among it

- **What it reads**, a line each: `system` with `init`, which the product writes when it starts and again at every turn (the conversation's id as `session_id`, the model, the product's version, its permission mode), becomes a `status` event and the driver's `conversation` the first time, and again only where what it says is something else,
  and `turn_started` each time once a sub-agent was in the background; `assistant` becomes `assistant`, `thinking` and `tool_call` events, a block each, but for a thinking block with no words, which the product sends with its signature alone and which becomes no event; `user` carrying tool results becomes `tool_result` events, a picture among them an attachment;
  `system` with `compact_boundary`, `api_retry` or `permission_denied` becomes `status`, `error` and `permission`, and with `compact_boundary` the driver says `compacted` to the runner too ([ADR-0166](../../adr/messenger.md)), its `status` carrying `compacted: true` and, as `before`,
  the tokens the conversation held before it where `compact_metadata.pre_tokens` says ([ADR-0233](../../adr/transcript-and-usage.md)); `result` ends a turn, with the denials of `permission_denials` the product did not say before as `permission` events.
  What a turn read is the product's own count: its `result` carries in `usage` what the turn's requests of the session's own read (`input_tokens`, `cache_creation_input_tokens` and `cache_read_input_tokens`, summed over them), and each answer of the model in `message.usage` what its request read, which for the last answer of the session's own is the conversation as it stands;
  a sub-agent's answers are its own conversation's and count in neither.
  Summed over the results until the turn completes, since a message written as a turn ended has a result of its own, and said with `turn_completed`; a turn that could not go on counts toward none.
  Seen with 2.1.337 (2026-12-07): three turns, one of a command and one of a sub-agent, whose numbers a test holds.
  A line of a sub-agent names the tool call that started the sub-agent (`parent_tool_use_id`, as the product's documentation has it): its events carry that id as `parent`, and as `subagent` the kind of sub-agent the call's input named (`subagent_type`), else what it said the sub-agent is for, else the tool's name.
  The call itself, a tool named `Agent` or `Task` or one whose input names a kind of sub-agent, carries the same name as `starts`.
  A sub-agent the product starts in the background, which it does unless the agent asks to wait, writes the same lines (seen with 2.1.330, a sub-agent in the background and one in the foreground, each calling a tool, started by hand as the driver starts the product, and held by a fixture written down from what it printed;
  what a sub-agent says and thinks is read as the documentation gives it): its call is answered at once, and its lines go on past the result of the turn that started it, while no turn of the session's own is under way.
  `system` with `task_started` names a sub-agent as a task of the product's own (`task_type: "local_agent"`, with `task_id` and the call's `tool_use_id`), which the sub-agent's lines name too (`agent_id`).
  Where it says `is_backgrounded`, the `tool_result` of that call carries `background`, a call a sub-agent made among them; so does the answer of a call moved to the background after it was made, where the output the product writes beside the result says so (`tool_use_result`, whose `status` is `async_launched`, of the one result a line carries).
  A task named once more is a sub-agent started again, by a message the agent sent it or by the product once a command of its own in the background ended: a `status` event of the sub-agent's, under the call its events name.
  And `system` with `task_notification` says that a task ended, and how (`status`: `completed`, `failed` or `stopped`):
  of a sub-agent the driver knows the call of, by the task first and by the call the line names otherwise, that is a `status` event of the sub-agent's with `over`, with what the product said of why where it failed (`summary`, 1,000 characters at most), and of any other task, a command's or a watch's, nothing.
  One stopped in the middle of a call has that line before the call's answer; one in the foreground that is stopped has it after its own call's.
  Each of these was seen with 2.1.322.
  `system` with `background_tasks_changed` lists what the product has in the background, whole, as it changes: the sub-agents on it (`task_type: "local_agent"`), and those a command on it was started by (`parent_task_id`), are how many the driver says as `background` (seen with 2.1.322); a command of the session's own is none.
  Whatever else it writes, what its commands are, what became of a message, how far a task is (`task_progress`, `task_updated`), is left where it is.

## Claude Code's allowance and its usage limit

- **The allowance** is read from `rate_limit_event`, which the product writes after a request whose answer changed it (seen with 2.1.330, a line each turn as the share grew, and recorded from 2.1.322 on Windows, whose two lines a test holds):
  each window of `rate_limit_info.unifiedWindows` with its `utilization`, a share from 0 to 1, and `resetsAt`, in seconds, `five_hour` as `5-hour` and `seven_day` as `weekly`, or the one window the line is of where it names no others; `allowed_warning` is the product calling a window near its limit.
  `five_hour` and `seven_day` are the plan's own windows.
  Beside them the product keeps a week for one model, the one its usage screen shows as "Current week (Fable)": in the stream it is `seven_day_overage_included`, which the product's own description of the line calls the per-model bucket of the week, present only for accounts whose answers carry it (seen at twice the week's share with 2.1.322).
  The line names no model with it, and the product keeps the one bucket for the one model its usage screen names, whatever model a session runs: the driver says it as `weekly fable`, a name written in it by hand (`MODEL_WEEK_OF`), to be read from the line once the product names the model there and changed when its usage screen names another.
  It is a window of a part of the allowance (`part`), shown on the account's pages and told to the agent at the same shares, in a sentence of its own.
  What the product does at that limit, end the turn or go on with another model, was not seen.
  Which windows there are is the product's to say, and the driver expects none: a plan that keeps no short window says the week and the model's alone, and those are what is shown.
  A window of what the product allows beyond the subscription (`overage`) is no share of the subscription and is not read.
  The product marks these fields as its own and no contract: read by shape, eight windows at most, and nothing where they are not there.
  Nothing is asked of the product for it: its `/usage` command costs no request and prints a text for people, which is not parsed.
- **A usage limit** is a line the product writes in the model's place (`error`, `is_api_error_message`) that says so, by its typed word (`api_error: "usage_limit_reached"`,
  with when it resets in `api_error_params.rate_limit_info.resetsAt`) or by its words, read by pattern, which takes neither a throttle nor a conversation's length said in the same words (`You've hit your rate limit`); the turn's result says it again.
  That line is an `error` event, said once, and no word of the agent's; the result is `cannot_go_on` with `failed`, `usage_limit` and the moment, which is also taken from a `rate_limit_event` that says a request was `rejected`.
  A sub-agent's line is left to the session's own turn, which ends on the limit too.
  Written down from the product's own record of a limit reached and from the names its stream gives the same fields; no stream of one was recorded, since that takes using an allowance up.

## When Claude Code cannot go on

- **An agent that cannot go on.**
  A result whose `stop_reason` is the model's own word for an answer it would not give, `refusal`, is `cannot_go_on` with `refused` and `model_refused`.
  A result or an exit that says the product is not signed in, its login expired or its key is refused is `failed` with `sign_in`: the product's words for it are its own and no contract, so they are read by pattern, which is the first thing a version's fixtures hold.
  A process that does not start is `start`, and one that dies mid-turn `crashed`.
  What was sent to a product that did not start, or is not signed in, is kept and tried again; a turn that ended with any other error is a turn that ended, and the agent takes the next message.

## Claude Code's model, stopping and signing in

- **The model and the effort** are the product's aliases and levels, as its documentation lists them, `opus`, `sonnet`, `haiku` and `fable`, and `low`, `medium`, `high`, `xhigh` and `max`; the binary offers no list of its own to ask, and its version is read from `claude --version`, which is given thirty seconds and ended where it has not answered by then, as the runner asks between two turns too.
  They are given when the process starts, so a `set` is applied at the next session: the open one ends as soon as no turn is under way, and the next goes on with the same conversation.
- **Stopping**: the standard input is closed and the process is given a moment to end; then it is ended.
  A turn alone is stopped with the same request an interrupt begins with, which leaves the process open for the next message.
  The request ends the sub-agents in the background with the turn, each with its line that it was stopped (seen with 2.1.322).
- **Signing in** is the product's: a subscription signed in through its own flow in the agent's OS account, or the long-lived token its own command issues, which the runner provides in the environment the product reads it from when the account's settings map a secret to it.
  The driver never reads or keeps either.
  On a Mac the product keeps a subscription's sign-in in the login keychain, which a runner in no login does not find ([the service](the-service.md), `launchd-daemon`): the token is the way there.
  `claude setup-token` makes it, in a terminal, signed in as the subscription, and it is kept as a secret of the account, `claude.token`.
  A setup under that service maps it to `CLAUDE_CODE_OAUTH_TOKEN` in the account's settings (`console agent settings --set secrets.env.CLAUDE_CODE_OAUTH_TOKEN=claude.token`); a store that does not hold it yet is a line of the runner's and a product that is not signed in.
  When the sign-in ends is the runner's to know and to say ahead ([ADR-0261](../../adr/runner.md)):
  by the day that secret carries where the account's settings map one, and else by what `claude auth status --json` says, run with what a session is handed and within the time a probe is given, of which the driver reads whether the product is signed in (`loggedIn`) and until when (`loginExpiresAt`), and nothing else.
  The longest-lived sign-in the driver names to the agent is the token of `claude setup-token`.
