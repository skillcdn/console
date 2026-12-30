# The `codex` driver

A page of [the runner's specification](../runner.md); what every driver is to the runner is in [The driver](the-driver.md).

The Codex binary, unmodified, run as its app server, `codex app-server` ([ADR-0153](../../adr/agent-sessions.md)): one process a session, spoken to over its standard input and output, a JSON-RPC message a line, as the product has it, without the protocol's version on the wire.
Written from the protocol as the binary itself writes it out (`codex app-server generate-ts`, 0.172.0), from the product's own source at that build, and from what the binary answered when it was spoken to signed out, 0.139.0, 0.167.0 and 0.172.0, each by hand and then through the driver (2026-11-24, on a Mac):
a thread begun and gone on with, a turn started and its message said back, a message put into a turn, a turn stopped, a turn that failed for the sign-in, what it refuses, and how its process ends.
That is what the fixtures marked so are written down from, in tests that call nobody.
A turn of a signed-in product was run through the driver on Windows with 0.171.0-alpha.13.2 (2026-11-24), which is listed as tried with 0.179.0, run on a Mac since (2026-12-22, the browser below): a command and its output, a file written in the desk, a message put into a turn while a command ran and read in that turn, a turn stopped for a message, and the allowance as the product says it.
Its reasoning, a search and what it asks leave for are read in the shapes of that protocol and were not seen; a tool of a server was, on a Mac (2026-12-22, the browser below).
The product calls its app server experimental; it is what its own terminal and its editor extension speak.

## Starting Codex, its sandbox and its mode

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

## Codex and the agent's browser

- **The browser** is said with the thread ([ADR-0307](../../adr/agent-browser.md)): where `browser` is `headless` or `window`, the settings a thread is begun or gone on with carry the server `chrome-devtools` as a table of the product's own configuration (`config`, under `mcp_servers`), for that thread alone.
  Nothing of it is a word of the product's command line, and the account's own configuration is not written; a thread keeps none of it, so one gone on with is told again.
  The table says the command, its words (`runner browser`, with `--window` for a window), the desk as the server's directory, which is what the relay answers the program's question of folders with ([the relay](the-relay-before-the-browser.md)), and that it is on.
  It names, without a value, the variables the command finds its sign-in by (`XDG_CONFIG_HOME`, `CONSOLE_URL`, `CONSOLE_TOKEN`, `CONSOLE_DEFAULT_URL`, `CONSOLE_DEFAULT_ACCOUNT`), since the product starts a server with a few variables of its own choosing, and the relay asks the store as the account the runner is signed in as.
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

## A turn of Codex, and steering one under way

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
- **Pictures** are handed to it as files (`images: true`, `imageFiles: true`): each as a `localImage` of the input, by the path the runner wrote it at, under the desk.
  Only a path under `work/inbox/<number>/` is handed over.
  A picture went with a turn of the product run a process a turn (0.167.0); over the app server it was not seen read.

## What is read of Codex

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

## When Codex cannot go on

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

## Codex's model, stopping and signing in

- **The model and the effort** are said with a turn and are the conversation's from then on, so a `set` is taken from the next turn on, with no session ended for it (`set: true`).
  A choice left at the product's own is not said, and the conversation goes on with what it last ran with: a thread keeps its model, its effort and its mode from one session to the next (seen).
  What the product offers is asked of the product: `codex debug models`, the models it lists for a person to choose from and their levels of effort;
  its version is read from `codex --version`, each given thirty seconds and ended where it has not answered by then, and from what the product calls itself once a session is greeted: a thread says the build that began it, which is another once the product was updated.
- **Stopping** closes the product's input, on which it ends by itself (seen, a turn under way or none), then asks it to end, then ends it.
- **Signing in** is the product's own, in the agent's OS account, as with `claude`.
  Whether a product signed in again while its process runs takes the next turn signed in was not seen: a `restart` begins a process that does.
  An account under this driver works signed in on a Mac that has nobody logged in ([the service](the-service.md), `launchd-daemon`; seen 2026-12-22 with 0.179.0); where the product keeps its sign-in there was not looked at, and a setup writes nothing for it.
  The product renews its sign-in by itself and names no end, so the runner asks it nothing and says nothing ahead ([ADR-0261](../../adr/runner.md)): a sign-in that ended is the reason `sign_in`, as before.
