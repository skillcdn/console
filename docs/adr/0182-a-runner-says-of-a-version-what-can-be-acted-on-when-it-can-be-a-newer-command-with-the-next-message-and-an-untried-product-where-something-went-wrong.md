# ADR-0182: A runner says of a version what can be acted on, when it can be: a newer command with the next message, and an untried product where something went wrong

- Status: Accepted
- Date: 2026-12-01
- Adds to [ADR-0101](0101-a-runner-ends-for-an-update-of-its-command-and-its-service-starts-it-again.md), whose point 4 has a runner tell its agent what installs the console's version only once the console refuses it as too old.
- Amends [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md), whose consequences have a version of the product the driver was not tried with "said on the agent's page". The rest of both stands.

## Context

A runner knows two versions that are not its own doing: the console's, which every answer names ([ADR-0025](0025-the-command-names-its-version-on-every-request-and-the-console-holds-it-to-the-range-it-takes.md)), and its product's, which the product says when it starts. Of each it said something, and neither word reached anyone who could act on it at the moment they could.

**The command.** Patches of a line come days apart, three in four days at one point, and the oldest command a console takes stays where it is through them. Ten minutes after a console moved to a patch, its agent accounts' runners were one behind: nothing was refused, and what the newer runner does, parts in a wake, a moment in the heartbeat, a first line that changed, was missed until each was updated. An agent learned of it two ways. The command prints a line on its standard error, once a day for a pair of versions, among the output of whatever the agent ran; whether it is followed rests on one sentence of the desk. And a supervisor's `console agent tell`, an account at a time, by that account's supervisors alone, which someone has to remember at every release. The runner itself told its agent only once the console refused it (ADR-0101, point 4), which is when a line changes.

**The product.** A driver holds the versions of its product it was run against, since it rests on what the product's documentation leaves unsaid, and the account's page and `console agent` showed "a version the driver was not tried with" for any other. A product updates itself every few days. The accounts of a live console wore the label from the day after they were set up, and worked without fault under it. A warning that always stands is read by nobody, and there was nothing for a supervisor who read it to do.

## Decision

1. **A runner tells its agent that a newer command exists, once for a version of the console.** It holds the console's version, read off the answers it gets anyway, against the version it runs from, by the rule the command judges itself by (`judgeClient`): older than the console, and within what the console takes. A console that says no version, or words that are none, says nothing; neither does a runner whose own version is not known.
2. **With the next message the agent is handed, ahead of it, under the runner's own header.** A turn begins with that message anyway, so none is begun for an update, and nothing interrupts a turn under way. An agent with nothing to do is told when it next has: what a newer runner does is of no use to one at rest.
3. **In the words of ADR-0101:** the versions, that nothing is refused meanwhile, the command that installs the console's version the way this command was installed, that the runner sees the update and is started again with it by itself once no turn is under way, and whom to tell where the agent cannot. The runner installs nothing, and neither does the console.
4. **Told once.** The version told of is kept with the runner's state (`newer`), so a runner started again says nothing twice, and an agent that could not update is not asked at every start. A console that moves on is said once more. Nothing is said while the package on the machine is another version already: the runner ends for that by itself.
5. **A version of the product the driver was not tried with is no standing word of the account.** Its page and `console agent` show the product and its version. `tried` stays in what a heartbeat says and in the record of a session, as the oldest commands a console takes send and read it.
6. **Where something went wrong under such a version, the session's record says that the version may be why**, in a `status` event and in a line of the runner's own, once in a session: where the driver says the product failed, with `crashed` or `start`, or the session ended as crashed and nothing the product said explains it. A sign-in that ran out, a model's refusal and a usage limit say why themselves. The line names the version, the newest the driver was tried with, and what to try: a newer console command, whose driver may know it.
7. **A driver says what it has no reading for**, as `unknown` with the kind in a few words of its own, never what was written: a line that is no message of the product's stream, or one of a type the driver neither reads nor knows to pass over. Once for a kind in a session, eight kinds at the most. The `claude` driver says it; the drivers of a protocol that names what a client passes over, `codex` and `acp`, do not. The runner writes it in its own lines once for a kind in a session, whatever the version; under a version the driver was not tried with it is on the record too, once for a kind, whichever session first met it, since the kinds said are kept with the runner's state (`unknown`, thirty-two at the most). The record of a failure after it names the kinds of that session, three at the most.

## Consequences

- **A release reaches every agent account with its next piece of work**, whoever supervises it, and nobody sends a tell for it. The install is part of the turn that carries the word; the runner is started again after that turn (ADR-0101), and the conversation goes on.
- **What the command prints on its standard error stays**, once a day: it is what a person's own agent reads, which has no runner.
- **An agent whose turn never ends because its product changed how it says so does not crash.** Where the product then writes a kind of line the driver does not know, the record says so at that line, with the version. Where it changed a line the driver reads, nothing notices: the driver reads what it can of a line and takes the rest as absent, as it did.
- **A kind of line a new version writes at every session, and that matters to nobody, is on a record once** for a desk, and in the runner's lines once a session, until the driver names it.
- `RunnerOptions` gains `consoleVersion`, optional: a runner given none says nothing of a newer command. `DriverEvent` gains `unknown`, and a runner's state `newer` and `unknown`, both read as data, bounded, and left out by a file of before.
- **Not seen run:** an account of a live console told of a newer command; a product that wrote a line the driver does not know. The `claude` driver was run once against Claude Code 2.1.332 on Windows, for a turn with a tool call and an interrupt: it wrote no kind of line but the six the driver reads and the answer to the interrupt.
- **Rejected:**
  - a tell to several accounts at once (`console agent tell --all`), as the request first had it: someone remembers it at every release, it reaches only the accounts one supervises, and nothing else asked for it. It is a decision of its own where something does;
  - a turn begun for the update, when no turn is under way: it spends an allowance to tell an agent at rest, at whatever hour the console moved;
  - the runner or the console installing the update: ADR-0101 says why not;
  - the word of a newer command at every start, or every day: an account that cannot install reads it for nothing;
  - the label kept, in a quieter place: it stands all the same;
  - a notification to a supervisor that a product updated itself: nothing to do until something fails, and the record says it then;
  - the record's line for what the driver does not read at every session, or for a system line of a subtype it does not read: a product says many things of itself that a driver has no use for.
