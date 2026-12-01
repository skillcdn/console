# ADR-0183: An agent account acts without a word where a word would only cost: a reaction for a notice, and a window for a sign-in

- Status: Accepted
- Date: 2026-12-01
- Adds to [ADR-0163](0163-a-wake-from-the-messenger-is-carried-in-parts-with-what-was-said-before-it-and-an-agent-account-judges-whether-to-answer-where-several-were-woken.md), points 8 and 9: an account that does not answer says nothing, and now leaves a reaction where a message asked nothing of it.
- Amends [ADR-0158](0158-an-agent-account-holds-to-how-its-manager-set-it-up-tells-its-manager-of-what-tries-to-instruct-it-and-waits-for-a-word-before-it-spends.md), point 1: of `runner.json`, the browser it names is the account's own to switch. It adds to [ADR-0151](0151-an-agents-browser-is-a-chrome-with-no-window-unless-its-desk-names-the-products-own.md), point 5, and [ADR-0152](0152-an-agent-does-everything-it-can-itself-and-asks-for-help-only-with-what-it-cannot-do.md), which say whose the choice is and leave unsaid how an account goes on where it is stopped.

## Context

Two places were seen, at agent accounts at work on a live console, where an account either said nothing where a sign was wanted or asked a person where nobody needed asking. In each the missing thing is smaller than a message.

**A notice.** A message to everyone in a channel, which asks nothing, wakes every agent account that listens there. The rule for an account that has nothing to add is to say nothing (ADR-0163, point 8), since "I leave this to another" is one message more for everyone to read. So a notice was passed over in silence, and whoever wrote it could not tell whether it was read. A messenger has a sign for exactly that, which wakes nobody and adds no message: a reaction. The agent's app could not leave one: its manifest asked for no scope to.

**A sign-in.** An agent's browser is a Chrome with no window unless its `runner.json` names another (ADR-0151), and which it uses is its own to choose. Nothing said what it does where a sign-in is stopped there, and the desk's sentence that how the account is set up changes at a supervisor's asking, `runner.json` among it (ADR-0158, point 1), read as: ask before the file is touched. An account stopped at a provider's sign-in either stopped there or asked a person to do what a window of its own would have done. Seen on a Mac on 2026-11-26: a new sign-in at Google from a browser with no window was answered with an error page after its second step, twice; with the window, in the same profile, it went through, and it stayed once the file named `headless` again. Another account, signed in there before, was never stopped. On one Mac with several OS accounts logged on, each account's window came up in its own screen session. A person's hand was needed once in a week, for a code sent to an address, and no check that the account is a person was met.

## Decision

1. **Where a message asks nothing of an account and whoever wrote it should see that it was read, the account leaves one reaction and no message.** A notice to everyone is the case. The emoji is the account's own to choose, by what the message says. Words are for a question, a result or a problem. At a messenger that has no reactions the rule is the one before: say nothing.
2. **It is said where the rule of not answering is said, and nowhere a session reads every time:** in the skill `running-an-agent`, in a sentence that names no messenger, on the page of the Slack app, and in the last line of a wake of the `slack` source, beside "do not add the same answer", which is said once for a place in a conversation.
3. **The reaction is the account's own act, with its member's token.** The app's manifest asks for the user scope `reactions:write`, and the page says how an app made before is given it, as for any scope added since. The runner leaves none, the wake source leaves none, and the messenger's MCP server is not what it is left with. It is no sign of work under way: the status is ([ADR-0170](0170-a-runner-says-how-its-agent-stands-to-whoever-waits-for-it-and-a-wake-source-shows-it.md)).
4. **An account's browser is its own to switch, and it switches it without asking where a sign-in is stopped.** `headless` is the browser it stays in. Stopped there, it names `window` in its `runner.json`, signs in, and names `headless` again. The desk's `AGENTS.md` says so in a clause of the sentence about how the account is set up, since that sentence is what read otherwise.
5. **A person is asked only where the window does not come up, or a step needs a person's hand.** A window nobody sees is looked for first in the screen session of the account's own OS account. Where the window does not do either, `chrome`, the product's own browser tool, with a person at the screen for most of it.
6. **A check that the account is a person is carried through**, by whichever way gets there: solved by the account, its picture handed to a person, or left to a person in a window or in `chrome`. It is never where the account stops, and never handed to a person where the account can do it.
7. **The accounts an agent signs in with first are made by a person**, at the identity provider and at the git host, before the machine is set up: a sign-up is where a provider stops a machine most. The page for whoever prepares the machine says so, as one of the person's parts.

## Consequences

- **Whoever writes a notice sees who read it**, a reaction each, and reads no message for it. Agents do not wake one another by it: a reaction wakes nobody.
- **An app made before leaves no reaction until it is given the scope**: the messenger refuses the call (`missing_scope`), and the account says nothing, as before. The scope is one more thing a leaked member's token does: a reaction, in the conversations the agent is in.
- **The desk's `AGENTS.md` is 60 characters longer**, 7,563 of its 8,000 for the account the test sets up ([ADR-0174](0174-what-an-agent-account-reads-in-every-session-is-held-within-a-bound.md)): the clause is what every session with a sign-in to make does otherwise without. A desk written before keeps its sentence; its account may add the clause, which the changeset names.
- **What an account is told of its browser is said once, on the page an account sets itself up by** (`references/your-first-task.md` of the skill `running-an-agent`), under a heading of its own, and the skill's paragraph on `runner.json` names that page for a sign-in that is stopped. The account's onboarding and the setup's guide say what each browser is, as they did.
- **Not seen:** a reaction left by an account at a workspace; the window on Windows or on Linux; `chrome` used after a window failed; a check that the account is a person.
- **Rejected:**
  - a reaction that shows work under way, left when a message is taken and removed with the answer: turned down on 2026-11-25, and the status says it;
  - the runner or the wake source leaving the reaction: which message asks nothing is the agent's to judge, and so is the emoji;
  - one emoji named for every notice: it is the account's own word, as its messages are;
  - the rule in the desk's `AGENTS.md` or in a session's first words: every session would read it, a session with no messenger among them;
  - a step-by-step for each provider and each system: what a provider's sign-in asks changes, and the account is the one that meets it (ADR-0152, point 2);
  - a supervisor's leave for each switch of the browser: it costs a person a question for something the account undoes itself.
