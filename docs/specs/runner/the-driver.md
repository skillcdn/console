# The driver

A page of [the runner's specification](../runner.md).

The runner knows its modules by name, from four registries (`createRunnerModules`): drivers, wake sources, services and boundaries.
The package registers `claude`, `codex` and `acp`, `console`, which is the console's own stream of signals, and `os-user`; what `runner.json` names is looked up there and is never a path to load.
A driver is a module of the first, a product each:

```ts
interface Driver {
  readonly name: string;
  /** What the product is called, and the versions of it the driver was tried with. */
  readonly product: { readonly name: string; readonly tried: readonly string[] };
  /** What the installed product is and offers, asked without starting a session. */
  probe(): Promise<{ version: string | undefined; models: string[]; efforts: string[] }>;
  /** Starts the product: resuming the conversation before where `resume` is given, with a model and an effort where they are. */
  start(options: StartOptions): DriverSession;
  /** `holdsTaken`: whether a message the driver said was taken stands in the product's conversation whatever became of the turn; left out, the runner says it whole again after a usage limit. */
  readonly can: { readonly steer: boolean; readonly images: boolean; readonly resume: boolean; readonly set: boolean; readonly holdsTaken?: boolean };
  /** The product's permission modes, the one for a run nobody attends, and the one that allows the least. */
  readonly permissions: { readonly modes: readonly string[]; readonly unattended: string; readonly least: string };
}

interface DriverSession {
  /** A message for the agent, with pictures; `now` stops the turn first, `next` goes after the current tool call. */
  send(message: { text: string; images: Picture[]; priority: "now" | "next" }): Promise<void>;
  interrupt(): Promise<void>;
  /** The model and the effort, where the product takes them in a running session; false where it does not. */
  set(choice: { model?: string; effort?: string }): Promise<boolean>;
  stop(): Promise<void>;
  /** What the product does, as whole blocks, until it ends. */
  readonly events: AsyncIterable<DriverEvent>;
}
```

A `DriverEvent` is a transcript event before its number (`kind`, `text`, `data`, attachments), or one of the driver's own words to the runner: `taken`, once for every message it was sent, when the product reads it, said back by the product, started in a turn or prompted with; `turn_completed`, with the turn's tokens where the product counts them (`tokens`:
`read`, the tokens the turn's requests of the session's own read, summed, each request reading its conversation whole; `cached`, how many of those were read from the product's cache, and `written`, what the requests wrote, each where the product says it;
and `context`, the conversation as the last of them read it), which the runner writes on the `status` the turn ends with as the facts `read`, `cached`, `written` and `context` ([ADR-0233](../../adr/transcript-and-usage.md),
[ADR-0265](../../adr/transcript-and-usage.md)), said by the `claude` and `codex` drivers;
`compacted`, where the product put the conversation so far in fewer words of its own, by which the runner counts the agent's conversation as begun anew for what a wake source brought ([ADR-0166](../../adr/messenger.md));
`background`, how many sub-agents are at work in the background of the session (`agents`), said as that changes, from the first that is, and by a driver whose product lists them alone; `turn_started`, that the product began a turn, one it starts by itself among them, said from then on;
`cannot_go_on` with `refused` or `failed` and a reason of the heartbeat's list, for `usage_limit` the moment the limit resets (`until`), where the product says, and with `crashed` how its process ended (`exit`,
a `code` and a `signal`) where it ended by itself and the driver knows nothing else of why, by which the runner brings an agent back that was at work ([ADR-0321](../../adr/agent-sessions.md));
`usage`, how much of each window of the product's allowance is used (`windows`, each a `name` in plain words, `used` from 0 to 1, `resetsAt`, and `near` where the product itself calls it near its limit), said whenever the product says so and never by a driver whose product says nothing of it;
`unknown`, that the product wrote something the driver has no reading for, with its kind in a few words of the driver's own (`what`) and never what was written, once for a kind in a session and eight kinds at the most, said by the `claude` driver alone, whose product's stream names no kind a client is to pass over;
`conversation`, the id the product resumes from next time, with `anew` where the product was asked to go on with a conversation and began this one in its place, by which the runner takes the agent's conversation to have begun with the session; `ended`, with how.

## The `claude` driver

The Claude Code binary, unmodified, over its streaming JSON input and output, as its own documentation and its own help have them.
What they state is relied on; what they leave unsaid was seen by running the driver against the binary, 2.1.321 first, and is held by fixtures written down from what it printed, in tests that call nobody.
What was not seen there, a refusal and a sign-in that ran out, is read as the documentation gives it.
A version the driver was not tried with is started all the same, and said where something went wrong and not before ([ADR-0182](../../adr/runner.md)).
A line of the stream that is no message of it, or of a type the driver neither reads nor knows to pass over (the answer to its own interrupt, `control_response`, is passed over; seen with 2.1.321 and 2.1.332), is said to the runner as `unknown`, by its kind; a system line of a subtype the driver does not read is the product's word of itself, and is passed over as before.

- **Started** as `claude -p --input-format stream-json --output-format stream-json --verbose --replay-user-messages`, in the desk, with `--model` and `--effort` where the account's settings name them, `--resume <id>` where a conversation is resumed, `--permission-mode` and `--permission-prompts none`,
  and for the `browser` `runner.json` names ([above](runner-json.md)), `--chrome` for `chrome` or `--mcp-config` with the one server of the agent's browser for `headless` and `window`, which is the command's relay before the program ([above](the-relay-before-the-browser.md)), named by the runtime and the file the runner itself was started with: nobody is at the terminal.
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
  No file of settings is written for the product: its own settings in the agent's OS account stay its operator's and the agent's, and what the driver hands in `auto` ([below](#the-claude-driver)) is a word of the command line.
  The process stays open, reading one message a line from its standard input.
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
- **A message** is one line: `{"type":"user","uuid":"...","message":{"role":"user","content":[...]},"parent_tool_use_id":null,"priority":"next"}`, the content a text block and an image block for each picture (`base64`, of the kinds the product takes), under an id of the driver's, which the product says back when it takes the message off its input.
  `priority` is the product's own: `next` is read when the tool calls under way finish, in the same turn, or starts a turn where none is under way; `now` is read in a turn of its own, and the product stops the turn under way for it only once its tool calls finish, however long they run.
  An `interrupt` with its words is therefore two lines: the request that stops the turn and the tool call in it at once, `{"type":"control_request","request_id":"...","request":{"subtype":"interrupt"}}`, which is what the product's own client library sends and does nothing where no turn is under way; and then the message, with `now`.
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
- **When the agent is done** with what it was sent: `turn_completed` follows a result only when no message the driver wrote still waits to be taken.
  A message written while a tool call runs is read in the same turn, and the two have one result; a message written as a turn was ending starts a turn of its own, and so does the message a turn was stopped for, so the result before it is not the agent done.
  A turn that was stopped ends in a result that calls itself an error and says how it ended (`terminal_reason`, `aborted_tools` or `aborted_streaming`): a `status`, and no error.
  A build that says no message back is read without, every result the end of a turn.
- **An agent that cannot go on.**
  A result whose `stop_reason` is the model's own word for an answer it would not give, `refusal`, is `cannot_go_on` with `refused` and `model_refused`.
  A result or an exit that says the product is not signed in, its login expired or its key is refused is `failed` with `sign_in`: the product's words for it are its own and no contract, so they are read by pattern, which is the first thing a version's fixtures hold.
  A process that does not start is `start`, and one that dies mid-turn `crashed`.
  What was sent to a product that did not start, or is not signed in, is kept and tried again; a turn that ended with any other error is a turn that ended, and the agent takes the next message.
- **The model and the effort** are the product's aliases and levels, as its documentation lists them, `opus`, `sonnet`, `haiku` and `fable`, and `low`, `medium`, `high`, `xhigh` and `max`; the binary offers no list of its own to ask, and its version is read from `claude --version`, which is given thirty seconds and ended where it has not answered by then, as the runner asks between two turns too.
  They are given when the process starts, so a `set` is applied at the next session: the open one ends as soon as no turn is under way, and the next goes on with the same conversation.
- **Stopping**: the standard input is closed and the process is given a moment to end; then it is ended.
  A turn alone is stopped with the same request an interrupt begins with, which leaves the process open for the next message.
  The request ends the sub-agents in the background with the turn, each with its line that it was stopped (seen with 2.1.322).
- **Signing in** is the product's: a subscription signed in through its own flow in the agent's OS account, or the long-lived token its own command issues, which the runner provides in the environment the product reads it from when `runner.json` maps a secret to it.
  The driver never reads or keeps either.
  On a Mac the product keeps a subscription's sign-in in the login keychain, which a runner in no login does not find ([the service](the-service.md), `launchd-daemon`): the token is the way there.
  `claude setup-token` makes it, in a terminal, signed in as the subscription; it is kept as a secret of the account, `claude.token` in a desk a setup writes under that service, which maps it to `CLAUDE_CODE_OAUTH_TOKEN` (`"secrets": { "env": { "CLAUDE_CODE_OAUTH_TOKEN": "claude.token" } }`); and a store that does not hold it yet is a line of the runner's and a product that is not signed in.
  When the sign-in ends is the runner's to know and to say ahead ([ADR-0261](../../adr/runner.md)):
  by the day that secret carries where `runner.json` maps one, and else by what `claude auth status --json` says, run with what a session is handed and within the time a probe is given, of which the driver reads whether the product is signed in (`loggedIn`) and until when (`loginExpiresAt`), and nothing else.
  The longest-lived sign-in the driver names to the agent is the token of `claude setup-token`.

## The `codex` driver

The Codex binary, unmodified, run as its app server, `codex app-server` ([ADR-0153](../../adr/agent-sessions.md)): one process a session, spoken to over its standard input and output, a JSON-RPC message a line, as the product has it, without the protocol's version on the wire.
Written from the protocol as the binary itself writes it out (`codex app-server generate-ts`, 0.172.0), from the product's own source at that build, and from what the binary answered when it was spoken to signed out, 0.139.0, 0.167.0 and 0.172.0, each by hand and then through the driver (2026-11-24, on a Mac):
a thread begun and gone on with, a turn started and its message said back, a message put into a turn, a turn stopped, a turn that failed for the sign-in, what it refuses, and how its process ends.
That is what the fixtures marked so are written down from, in tests that call nobody.
A turn of a signed-in product was run through the driver on Windows with 0.171.0-alpha.13.2 (2026-11-24), which is listed as tried with 0.179.0, run on a Mac since (2026-12-22, the browser below): a command and its output, a file written in the desk, a message put into a turn while a command ran and read in that turn, a turn stopped for a message, and the allowance as the product says it.
Its reasoning, a search and what it asks leave for are read in the shapes of that protocol and were not seen; a tool of a server was, on a Mac (2026-12-22, the browser below).
The product calls its app server experimental; it is what its own terminal and its editor extension speak.

- **Started** as `codex app-server`, in the desk.
  The runner says what it is (`initialize`, with the command's own version, asking for nothing of the product's that is still an experiment and for no block a piece at a time).
  The product answers what it calls itself, the client's name, a stroke and its own version (`skillcdn-console-runner/0.171.0-alpha.13.2 (Windows ...)`), which is the build that runs: the driver starts with none older than 0.139.0, the first that says a message back under the id it was handed over with, and says why, `failed` with `start`.
  Then it begins a thread, which is the conversation: `thread/start`, with the desk as its directory, or `thread/resume` with the id a session before named, asked without its history, and again with it of a build that takes no such word (0.139.0).
  A conversation the product has no more is said in the transcript with the product's reason, and a new one begins.
  The conversations are the ones the product kept when it was run a process a turn: an id of before is gone on with.
  A build with no app server ends before it answers, which is `failed` with `start`, said with what it wrote.
- **The mode** is said whole when the thread is begun or gone on with, in the product's own words: its three sandboxes, `read-only`, `workspace-write` and `danger-full-access`, in which whatever the sandbox does not allow is asked of nobody and refused; and `approve-for-me`, in which the desk may be written and the product's own reviewer answers what would otherwise be asked of a person.
  With nobody at its terminal the product runs in `read-only`, where a file written is refused, so the driver names `approve-for-me` where `runner.json` names none.
  A mode named that is none of these begins the thread in `read-only`.
  The product answers the sandbox the conversation runs in: one that allows more than was asked is not gone on with, `failed` with `start`, and one that allows less is said in the line that says the product started, with the sandbox in its facts, since a product whose own sandbox is not set up on the machine answers `read-only` (seen on Windows with 0.171.0, in a home it had set nothing up in).
  One the driver does not know by its word is said in that line as it came, since how much it allows is not known.
  What the product asks of a person all the same, leave for a command or a change, more than the mode allows, a question, is refused at once and recorded as a `permission` event; a request for anything the runner did not offer is answered as a method that is not offered.
- **The browser** is said with the thread (ADR-0307): where `browser` is `headless` or `window`, the settings a thread is begun or gone on with carry the server `chrome-devtools` as a table of the product's own configuration (`config`, under `mcp_servers`), for that thread alone.
  Nothing of it is a word of the product's command line, and the account's own configuration is not written; a thread keeps none of it, so one gone on with is told again.
  The table says the command, its words (`runner browser`, with `--window` for a window), the desk as the server's directory, which is what the relay answers the program's question of folders with ([the relay](the-relay-before-the-browser.md)), and that it is on.
  It names, without a value, the variables the command finds its sign-in by (`XDG_CONFIG_HOME`, `CONSOLE_URL`, `CONSOLE_TOKEN`), since the product starts a server with a few variables of its own choosing, and the relay asks the store as the account the runner is signed in as.
  The product lays the table over an entry of the same name in the account's configuration, key by key: such an entry is started as the runner's, and what it says beside, its own variables or the tools it leaves out, stays.
  Before the thread opens the driver asks the product for its configuration as the desk sees it (`config/read`), and an entry there that starts a browser under another name, the program by its name in any of its words or the relay by its two, is said off for the thread (`enabled`), since one browser uses the profile at a time.
  The transcript says which, and what takes it out (`codex mcp remove <name>`); a build that does not answer for its configuration is handed the server all the same.
  An account that keeps a browser of its own arrangement names `"none"`, and the driver then says nothing of servers.
  A server that does not start is said by the product by name, with the thread open all the same (`mcpServer/startupStatus/updated`): the driver says it once in the transcript, with what installs the program and the product's own reason, cut as everything shown is.
  The mode decides of the server's tools as of every tool, and the driver gives no leave for them.
  Seen on a Mac with 0.179.0 (2026-12-23):

  | Mode | A tool of the browser's server |
  |---|---|
  | `read-only`, `workspace-write` | Refused at once (`MCP tool call requires approval, but approval policy is never`), but for the ones marked as only reading, `list_pages`, `wait_for` and `select_page` among the eight. Opening a page, a snapshot and `fill_secret` are not, so the browser is of no use there. |
  | `approve-for-me` | Each call is looked at by the product's own reviewer. All were approved, `fill_secret` among them. |
  | `danger-full-access` | Runs unasked. |

  The account's own entry of the server's name with `default_tools_approval_mode = "approve"` opens every tool of it in `read-only` too, and the sandbox goes on refusing what a command writes.
  That entry, `danger-full-access` and the tools marked as only reading were seen with a model that was played, before the product's own binary; the rest in turns of a signed-in account.
  In `approve-for-me` a `fill_secret` that the message did not ask for was approved where the desk's `AGENTS.md` said how to sign in; where only a page's words asked for a secret, the product's agent called nothing.
  Seen on Windows with 0.179.0 (2026-12-22), signed out, in homes of its own, by hand and then through the driver with a server that stood in for the relay: it was started for a thread begun, and for one gone on with by another process, in the desk, with the variables named and none other of the runner's;
  over an entry of the same name, whose own variables stayed; an entry that starts a browser under another name was not started, and one that starts none was; a command that is not on the machine was said as that; and the home's configuration was the same file after.
  The keys of the table are in the product's source at 0.139.0 too.
  Seen on a Mac with 0.179.0 (2026-12-22), by the driver with no runner around it.
  Signed in, in a desk that names no browser, which means `headless`: the relay and the browser's program were started, one of each over an entry of the same name in the account's configuration; a page was opened and read from its snapshot;
  the relay's two tools stood in the list, and `fill_secret` typed a secret into a password's field, its value in nothing of the session's record; and the account's configuration was the same file after.
  Signed out, with conversations opened and no turn: an entry under another name was off for the thread, and the transcript said so and what takes it out.
  With `"none"`, signed in and signed out, nothing was named and an entry of the account's own stayed as it was.
  The product itself writes one line into its configuration, whatever the driver names, `"none"` among it: `trust_level = "trusted"` under `[projects."<desk>"]`, for a desk it opens the first time.
  Signed in there on 2026-12-23: a conversation gone on with by another process had the browser's tools again, what was signed in at in it, and what was said in it before;
  and with `window`, where nobody is logged in at the screen, the browser opened with its window, and with none again once the conversation was gone on with under `headless`.
  Not seen: a window at a screen someone is logged in at, a call the reviewer refuses, a session a runner of 0.8.0 started, and any of it on Linux, where the variables the product passes by itself, `HOME` and `PATH` among them, are read from its source.
- **A turn** is `turn/start`: what arrived together as one input, each message under its own header, under an id of the driver's, with the model and the effort where the account's settings name them.
  The product says a message back when it reads it, as an item of the turn under that id, which is when the driver says `taken`.
- **A message is taken in a turn** (`steer: true`).
  One that arrives while a turn runs is put into that turn, `turn/steer`, naming the turn it is meant for; the product reads it when the step under way is done, a model's answer with the tool calls it asked for, and says it back: then where 0.139.0 was spoken to, and as soon as it is put in with 0.171.0, where the answer of that turn held what the message asked for.
  A build that did not say which it is has no message put into a turn until it said one back.
  They are put in one at a time, in the order they arrived.
  A message the product does not put in, the turn being over or one of a kind it puts none into (a review, a compaction), waits for that turn's end and is the next turn's, read with whatever else waited.
  One that was put in and never said back by the turn's end was not read: the product lets go of it where the turn is stopped first (seen with 0.139.0, which answered that it was put in and kept nothing of it), so the driver starts the next turn with it, before whatever else waits.
  One that is to be read now, an `interrupt` with its words, stops the turn first, `turn/interrupt`, and is the turn after.
  A turn the product began by itself is known by what it says, and a message is put into it the same way.
  `turn_completed` is said when a turn ended and nothing waits.
- **What it reads** are the product's notifications of the conversation's thread; another thread's, an agent's it started say, are none of the session's.
  An item that is an `agentMessage` becomes `assistant`, and its `reasoning` `thinking`;
  a `commandExecution`, a `fileChange`, an `mcpToolCall` and a `webSearch` become `tool_call` when they start and `tool_result` when they complete, a command with its output and what it ended in, what a server's tool answered as its words with its pictures handed in, or as data where it holds neither, and one its sandbox or its reviewer did not let run as an error;
  an `error` becomes an `error`, a try that is made again among them, said once where the product writes it twice.
  A block is read whole, at its end.
  An item names no agent it is of, so no event says a sub-agent made it.
  What it says of the account's allowance (`account/rateLimits/updated`, of no thread) is said on as `usage`, each window named by how long it lasts, `weekly` for 10,080 minutes and `5-hour` for 300, with its share, the product's hundredths as a share from 0 to 1, and the moment it resets, the product's seconds in milliseconds;
  an update says some windows, and one that says nothing new is not said on (seen with 0.171.0: `{ usedPercent: 4, windowDurationMins: 10080, resetsAt: 1795927747 }`, several times a turn).
  An update is of one bucket, named by its `limitId`:
  `codex` is the plan's own, the one a signed-in product answered with when asked, and any other is a quota kept apart, another model's say, whose windows are said with the bucket's name after their own (`weekly GPT-5.3-Codex-Spark`, by its `limitName`, or its id where it has none) and as windows `apart`, so that an update of one is never read as the plan's:
  shown on the account's pages, and told to the agent at no share, since nothing here knows that the session's requests are counted on it.
  Written from the product's protocol; no such bucket was seen.
  Of what else the product says of the account, nothing is read: its credits are a balance and no share of a window, a member's spend limit (`individualLimit`) and the resets an account was granted were not seen with a value.
  What it counts of the conversation's requests (`thread/tokenUsage/updated`, once after each, a turn's by its `turnId`) is what a turn read ([ADR-0233](../../adr/transcript-and-usage.md)):
  `last` is the request, whose `inputTokens` counts what it read from the cache in it, so the turn's `read` is their sum until the agent is done and its `context` the last of them; `total`, the thread's since the process began, is not read, nor is a count said with no turn under way or of a turn that ended.
  Seen with 0.174.0-alpha.17 on Windows (2026-12-07), a signed-in product and a lower model over two turns, a command and its answer, two requests, then a word, one: `inputTokens` 14,493 then 14,752, of them 11,648 and 14,336 from the cache, and 17,532 for the second turn; the fixture keeps those numbers alone.
  Whatever else it writes, how the thread stands, what it plans, what its reviewer found, is left where it is.
- **An agent that cannot go on.**
  A product that is not there to start, or that opens no conversation in two minutes, is `failed` with `start`.
  A turn that failed because the product is not signed in is `failed` with `sign_in`: seen signed out, as the status the service answered with (`401`) beside the product's words, and read by its own word for it (`unauthorized`) and by pattern too.
  The process stays, and what a supervisor says next is tried in it.
  A process that ends by itself is `crashed` once the conversation was open, and nothing is sent again, since what a turn was at is not known.
  A turn the product itself says failed is a turn that ended, and the agent takes the next message, as it does after a turn the product refused to start;
  but one that failed on the usage limit, by the product's own word for it (`usageLimitExceeded`) or by its words, is `failed` with `usage_limit`, with the reset of the window the product last said is used up where it said one, and the runner waits it out.
  A session that is being stopped says of a turn only that a message the product said back was taken, and not that the turn completed: what it was handed and did not take is the runner's to settle.
  What the product wrote of a sign-in as it ended counts before the conversation opened alone.
  The product has no word of its own for an answer the model would not give.
- **The model and the effort** are said with a turn and are the conversation's from then on, so a `set` is taken from the next turn on, with no session ended for it (`set: true`).
  A choice left at the product's own is not said, and the conversation goes on with what it last ran with: a thread keeps its model, its effort and its mode from one session to the next (seen).
  What the product offers is asked of the product: `codex debug models`, the models it lists for a person to choose from and their levels of effort;
  its version is read from `codex --version`, each given thirty seconds and ended where it has not answered by then, and from what the product calls itself once a session is greeted: a thread says the build that began it, which is another once the product was updated.
- **Pictures** are handed to it as files (`images: true`, `imageFiles: true`): each as a `localImage` of the input, by the path the runner wrote it at, under the desk.
  Only a path under `work/inbox/<number>/` is handed over.
  A picture went with a turn of the product run a process a turn (0.167.0); over the app server it was not seen read.
- **Stopping** closes the product's input, on which it ends by itself (seen, a turn under way or none), then asks it to end, then ends it.
- **Signing in** is the product's own, in the agent's OS account, as with `claude`.
  Whether a product signed in again while its process runs takes the next turn signed in was not seen: a `restart` begins a process that does.
  An account under this driver works signed in on a Mac that has nobody logged in ([the service](the-service.md), `launchd-daemon`; seen 2026-12-22 with 0.179.0); where the product keeps its sign-in there was not looked at, and a setup writes nothing for it.
  The product renews its sign-in by itself and names no end, so the runner asks it nothing and says nothing ahead ([ADR-0261](../../adr/runner.md)): a sign-in that ended is the reason `sign_in`, as before.

## The `acp` driver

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

- **Started** as the command and the words `runner.json` names, in the desk.
  The runner says `initialize` with version 1, what it is with the command's own version (`clientInfo`), and offers no file and no terminal of its own (`fs` and `terminal` both off), so that the agent works with its own tools in the desk, and a request for one is answered as a method that is not offered.
  A product that answers with another version is `failed` with `start`.
- **The session** is opened with `session/new`, the desk as its directory and, where `browser` is `headless` or `window`, the browser's relay as its one MCP server (ADR-0307), else none.
  A conversation is gone on with where the agent can: `session/resume` where it resumes, `session/load` where it only loads, with what it replays then left unread; an agent that does neither begins a new one, and the transcript says so.
  A conversation the agent cannot go on with, one it has no more or never kept, is said in the transcript with the agent's reason, and a new one begins, as one begins where the conversation kept was another driver's; an agent that says it is not signed in is said as that.
  The id of the session is the conversation's.
- **The browser** is named with the session, begun or gone on with, in the protocol's shape for a server the agent starts itself, which every agent of the protocol is to take: `chrome-devtools`, the command and its words as the `claude` driver names them, and of the runner's variables `XDG_CONFIG_HOME` alone, where it is set: a path, by which the relay finds the command's sign-in.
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
- **The model and the effort** are the session's choices of the categories `model` and `thought_level` (`configOptions`): what the agent offers is what the account's settings choose from, each set with `session/set_config_option` when the session opens and when a `set` arrives, in a running session (`set: true`).
  What the session runs with is said when it opens and again whenever that changed, by a `set` taken or by the agent itself, so that the heartbeat's `running` is what the agent runs with now and not what its session began with.
  What it offers is asked without a session to run: the product is started, asked what it is (`agentInfo`, whose name is what the runner calls it and whose version is its version), a session is opened for its choices and closed again where the agent closes one (`sessionCapabilities.close`), and it is left.
- **An agent that cannot go on.**
  A product that is not there to start, or that opens no session in two minutes, is `failed` with `start`.
  The protocol's own code for a request it takes only when signed in (`-32000`), and an error that says so, is `failed` with `sign_in`; what an error says is its message with what it carries beside it (`data`), since an agent may say no more than that something failed and put why there.
  A process that ends by itself is `crashed`, or `start` where it ends before its session is open.
  An error on a turn's request that says the usage limit is reached, read by pattern and seen with the adapter for Codex (2.16.1) as a scripted model answered it, is `failed` with `usage_limit` and no moment, and the session stays open for the runner to try again; the protocol has no word for an allowance, so the agent is told nothing before the limit.
  What the driver cannot tell is a turn the agent ended as completed while saying, in its own words, that it failed, as the adapter for Codex did in 2.6.0, by its source, with an error of its model: that is a turn completed, with the agent's words in the transcript.
  In 2.16.1 a usage limit and a refused key are errors on the request.
- **Stopping** closes the product's input, then asks it to end, then ends it.
- **Signing in** is the product's own, in the agent's OS account, as with `claude`: the protocol's `authenticate` is not spoken, since it asks a person.
  Nothing is known of when it ends, and nothing is said ahead ([ADR-0261](../../adr/runner.md)).
