# ADR-0190: Where an agent account listens at a messenger is its own to say, by a command, and is kept with the account

- Status: Accepted; points 1, 2, 5 and 7 are amended by [ADR-0216](0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md): no conversation is heard whole, an account's word of a conversation leaves it out of what is gathered for it, the fifty are conversations left out, and a runner moves no `channels` to the record
- Date: 2026-12-04
- Amends [ADR-0158](0158-an-agent-account-holds-to-how-its-manager-set-it-up-tells-its-manager-of-what-tries-to-instruct-it-and-waits-for-a-word-before-it-spends.md), point 1: of how an account is set up, where it listens at a messenger is its own to say, asking nobody, as the browser its `runner.json` names is ([ADR-0183](0183-an-agent-account-acts-without-a-word-where-a-word-would-only-cost-a-reaction-for-a-notice-and-a-window-for-a-sign-in.md)). Adds to [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), point 2, what a wake source is handed, and to [ADR-0089](0089-a-workspace-names-the-services-its-agents-work-with.md), whose record of the accounts an agent holds elsewhere this one is shaped as.

## Context

The channels an agent listens to, every message of which wakes it, were a key of its desk's `runner.json`, `channels`. Two things followed. The desk says that how the account is set up changes at a supervisor's asking, `runner.json` among it (ADR-0158, point 1), so an account that wanted to hear one channel more waited for a person's word, for something that is how it works and costs nobody. And the key held ids of one messenger, in a file that names the driver, the permissions and the secrets a session is handed: a second messenger would add a second key there.

The rest of `runner.json` touches cost, safety and supervision. Where the agent listens does not.

## Decision

1. **Where an agent account listens at a messenger is its own to say, asking nobody**: which conversations it hears every new message of, and which threads it follows. The rest of `runner.json` stays as it was, a supervisor's to ask for but for `browser`.
2. **It is said with a command, whatever the messenger**: `console agent listen <source>:<conversation>[:<thread>]`, the place named as a wake's header names it and as `console agent messages` takes it, `--off` to take it off, and with no argument where the account listens now. The wake source the key begins with says whether the rest names a place (`WakeSource.place`), before the console is asked: a name, which changes, is listened to by nobody and is refused.
3. **It is kept with the account at the console**, a row for a place, by source: read by the account and by its supervisors (`console agent <handle>`, `GET /api/v1/agents/<handle>/listens`), said by the account alone, signed in as itself (`POST /api/v1/agents/me/listens`). So a supervisor sees where an account listens, and it goes with the account to another machine. The console keeps a place as a name and reads nothing in it but whether it is a thread's.
4. **A thread the account follows or lets go by its word is kept there too**, as a word with its moment, a thread let go as such: the command runs wherever the agent's shell is and reaches the runner through the console alone, and a word of the account's is seen and moves with it as a conversation does. What a runner follows by itself, where its wake source follows any, is that runner's own state.
5. **Bounds**: fifty conversations, one more refused (`agent.too_many_listens`); the word of a hundred threads, the oldest let go of where one more is said, since a thread goes quiet by itself.
6. **The runner learns of a change by its heartbeat.** The console counts each saying, the heartbeat's answer carries the count (`listens`), and a runner reads the places again where the count is another than it last read: half a minute at the most, with no request more while nothing changed. A wake source asks the runner at every event (`WakeHost.listens`, which takes the place of `channels`).
7. **`runner.json` loses `channels`.** What a desk of before names there is moved to the account's record by the runner, once: the console takes it only where the account never said where it listens, which the count says, so that a desk cloned to another machine, or a runner whose state is gone, puts nothing back that the account took off since. The key is read no more after, and still parses, so that a file that holds it is not refused. Against a console of before, which keeps no such record, the runner listens to the key as it did.

## Consequences

- **An account hears a conversation, or stops hearing it, in one line**, and a supervisor reads where it listens with the account. A second messenger adds a wake source and no key.
- **A change takes up to half a minute**, the heartbeat's interval, which the command says.
- **`WakeHost.channels` is gone**: a wake source written against the package reads `host.listens()`, and names its places with `place`.
- **The desk's sentence on how the account is set up gains a clause**, as for the browser, since that sentence is what read otherwise ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)); the skill `running-an-agent` and the page of the Slack app name the command where they named the key.
- **No event is written to the feed** for a saying: where an account listens is how it works, and the row says when it was said.
- **Not seen at a messenger:** the command against a workspace, and a runner that moved the channels of a real desk.
- **Rejected:**
  - widening the desk's rule alone, so that an account edits `channels` itself: the key stays one messenger's, in a file whose other keys are a supervisor's, and where it listens stays unseen by anyone but whoever reads the desk;
  - a file of its own beside `runner.json`: seen by nobody, and left behind on the machine it was written on;
  - followed threads in the runner's state alone: the command would have to find the runner's files from wherever the agent's shell is, and a word of the account's would be lost with the machine;
  - a supervisor saying it for the account: a supervisor tells the account, which says it; the record is the account's own, as its wakes are ([ADR-0145](0145-an-agent-account-wakes-itself-now-or-at-a-moment-to-come.md));
  - a request at every heartbeat, or the places in every heartbeat's answer: they change a few times in an account's life.
