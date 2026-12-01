# ADR-0181: An agent account is made in no project, and its onboarding is the console's first message to it

- Status: Accepted
- Date: 2026-12-01
- Supersedes, of [ADR-0088](0088-an-agent-account-has-a-desk-and-is-set-up-from-an-invitation-by-signing-in-as-itself.md): the project an account starts in and the onboarding task the console made there (point 4), that the first wake is that task (point 5), and that a decision is raised from it (point 6). The rest of those points stands: who makes the account, the invitation, the setup, and that what only a person can do is a decision.
- Uses the record of signals of [ADR-0085](0085-a-runner-on-the-agents-machine-is-told-by-signals-and-runs-one-session-at-a-time.md) and its count of what is delivered ([ADR-0131](0131-a-signal-is-delivered-when-the-product-took-it-and-an-event-says-which-sub-agent-made-it.md)); [ADR-0152](0152-an-agent-does-everything-it-can-itself-and-asks-for-help-only-with-what-it-cannot-do.md) stands.

## Context

An agent account was made "in the project it starts in". The form asked for one and `console agent new` took the directory's, and the console did two things with it: it listed the account there, where the project lists its members, and it wrote the account's onboarding there as a task, "Set up @<handle>", ready and with the account at work on it, which the board then woke the account with.

An agent account works in several projects, as any member does. The project it "started in" said nothing of where it works, and read as if the account belonged to it. Whoever made the account chose a board for a task that is no project's work: setting itself up is the account's own, and what a member does for themselves is on no board unless they put it there.

The task did three things. It carried the onboarding's words to the account, as its first wake. It gave the account a run, which a decision is asked on. And it showed whoever made the account how the setup went. The console carries its own words to an account without a task already: a wake of its own on the account's record, as for a secret's day or an offer of one, which waits there until a runner connects.

## Decision

1. **An agent account is made in no project.** The form and `console agent new` take none. `POST /api/v1/agents` still takes `project`, which a command of before sends, and does nothing with it: nobody is listed anywhere and `agent.invalid_project` is answered no more. The account is in every project open to the workspace, as every member is, and a private project lists it when an owner adds it, as any member.
2. **Its onboarding is the console's first message to it**: a `wake` of source `console` under the reference `onboarding`, sent by nobody, written in the transaction that makes the account, so that there is an account with its message or neither; for a member made the account too. It waits on the account's record, and the first runner that connects is handed it as any signal not delivered yet, once by the record's own count. No kind of signal is added and a runner learns nothing new: one at the floor reads it as it reads any wake of the console's own.
3. **Its words are made as the task's were**, by `onboardingOf`, for the account and the services of its workspace, in the words of their modules: what the agent does itself, what it asks for, and the one rule. They say that this is a message and no task, and where it is read again (`console agent signals me --json`). They stay within what a signal carries, `MAX_SIGNAL_LENGTH`: names of a length a workspace hardly has would carry them past it, and they are then cut at a whole line, with a line that says so.
4. **What only a person can do is a decision, on a task the account writes.** A decision is asked on a run, so the account writes a task for its setup in a project it is in and takes it in one command, `console task new "Set up @<handle>" --project <key> --take`, and asks on that run, of whoever can do it. Where it is in no project yet, it says what it needs in its answer to the message, which its supervisors read on its page, goes on with the rest, and asks once it is in one. When nothing waits on anyone it says so to its manager, at the messenger or in its answer, and finishes the task it wrote, where it wrote one.
5. **An account made before keeps what it has**: its task and its place in the project. `console agent setup` still names a task called "Set up @<handle>" where the account's plate holds one.
6. **A command of now at a console of before** is refused the body for the `project` it lacks, with nothing made. The command then sends the account again with the project this directory or `--project` names, and that console does what it did; where none is named, it answers with the line to type. No floor moves.

## Consequences

- **Whoever makes an account chooses nothing about boards.** The form is a persona, the account it signs in with and a manager.
- **Nothing of the setup is on a board unless the account puts it there.** Its maker reads the message, and whether it was delivered, on the account's record (`console agent signals <handle>`); once a runner has handed it over, it stands at the head of the account's first session on its page, with what the agent answered. No page shows it while it waits. The standing task with its reports is gone: how the setup went is what the account says to its manager, and the task it wrote where it had something to ask.
- **An account in a workspace whose projects are all private asks nothing on a board until someone adds it to one.** The message says what to do then, and nothing notifies a supervisor of what it wrote in its answer: they read it on its page.
- **What the account reads** is one message of some 5,900 characters for a workspace that names three services, in its first session, where it was a wake of a line and a task's body of some 5,300.
- **For whoever builds on the package:** `AgentAccountFormProps` has no `projects`; `project` of `RestAgentInput` is optional and unused; `onboarding` of an agent's answer is no more answered; `onboardingOf(...).body` is the message's words, and `ONBOARDING_KEY` its reference.
- **Not seen:** the message read by an agent on a real machine, and its words tried on fresh sessions.
- **Rejected:**
  - a project that may be named or left out, with a task where it is and a message where it is not: two onboardings to keep and to explain, for a choice that says nothing of where the account works;
  - the field kept under another name, "where its first task goes": a board is still asked for, for what is no project's work;
  - a decision asked with no run, for this message alone: that a decision is raised on a run is the command's shape, and changing it is a decision of its own;
  - a kind of signal of its own, or the words handed over by the runner or by the setup: the record carries the console's words already and counts what is delivered, and a runner of before reads it;
  - the message written after the account, in a transaction of its own, as the task was, with a failure logged and passed over: an account with no onboarding, and nothing that says so;
  - the message sent in the name of whoever made the account: under a person's name it reads as a supervisor's word, and who made the account is on the feed.
