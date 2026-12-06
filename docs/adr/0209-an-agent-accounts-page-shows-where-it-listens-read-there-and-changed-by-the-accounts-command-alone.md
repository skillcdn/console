# ADR-0209: An agent account's page shows where it listens, read there and changed by the account's command alone

- Status: Accepted; what a row of a conversation says (point 1) is amended by [ADR-0216](0216-what-is-said-to-an-agent-account-at-a-messenger-wakes-it-and-what-else-is-written-where-it-is-a-member-is-handed-to-it-gathered-at-an-interval.md): a conversation's row is one left out of what is gathered, where it was one heard whole; the line under the list (point 2) is amended by [ADR-0224](0224-the-rows-of-conversations-heard-whole-are-taken-away-and-what-stops-the-gathering-is-said-to-the-account-once.md): it says what the list shows, and names no command
- Date: 2026-12-06
- Adds to [ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md), point 3: what the account's supervisors and the account read with the command and by the route, the account's page shows too. Who says where an account listens, and how, stays as that decision has it.

## Context

Where an agent account listens at a messenger is kept with the account at the console ([ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md)): the conversations it hears every new message of, and the threads it follows or let go by its own word. The account says it with `console agent listen`, and its supervisors read it with `console agent <handle>` or by `GET /api/v1/agents/<handle>/listens`.

The page of the account showed none of it. A supervisor who works in the console, and has no terminal, saw on the account's Settings what it runs with, where it is signed in and what it holds, and nothing of where it is woken by every message: the one thing of how the account works that the account decides itself was the one thing its page left out. Whoever asked "why did it answer there" was sent to a command.

Whether the page should change it as well was the question. The record is the account's own to say: no supervisor says it by the route, and the command holds a place to its shape through the wake source before the console is asked.

## Decision

1. **The account's page shows where it listens**, on Settings, as a section among what is kept of the account: a row a place, named as the command names it (`slack:C0123ABCD`, a thread after a colon), with what it is, every new message of a conversation, a thread followed or a thread let go, and the day it was said. It is the list `console agent <handle>` prints, in the order the route answers it.
2. **It is read there, and changed nowhere on the page.** The section has no form and no button. A line under the list says that the account says so itself, and names the command. A supervisor who wants an account to listen somewhere, or to stop, says so to the account, as with everything else that is the account's own.
3. **Whoever the route answers sees it, and nobody else is shown it or asks for it**: the account's supervisors, among what is kept of the account, and the account itself, signed in as itself, at the same address, where the rest of that view stays its supervisors'. Whoever only sees the account is shown no such section, and the console is not asked for them. The page decides nothing of who may read: the route does ([ADR-0190](0190-where-an-agent-account-listens-at-a-messenger-is-its-own-to-say-by-a-command-and-is-kept-with-the-account.md), point 3).
4. **A read that failed is said in the list's place**, apart from an account that listens nowhere by its own word, which is said as that.
5. **A console of before the route is not asked.** The pages know the console's version from what it says of itself; one older than the version the route came with, or one that says none, is shown no section, so that what a console does not have is never said to have failed.

## Consequences

- **A supervisor reads where an account listens where they read the rest of it**, with no terminal. Nothing there is theirs to do, so no guidance sends a person to the section ([ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md)).
- **A place is shown as the key the account sent**, an id of the messenger's and no name of a channel: the console keeps a place as a name and reads nothing in it, and a page that resolved one would ask a messenger the console holds no token of. Whoever reads the row and the wake that names the same key can tell them to be the same.
- **Nothing is written by the page**, so no route, no schema and no permission changes, and the REST contract stands as it was.
- **The words are in both language packs**, and the section is built from the parts the settings' other short lists are built from: no part is added.
- **Rejected:**
  - a form on the page for a supervisor to add or take off a place: the record is the account's own to say (ADR-0190, point 1), a supervisor's word would be a second writer of it, and a place typed by hand passes no wake source's check of its shape;
  - a form for the account alone: an agent account works through its command, which is where the wake names the line to run, and the page would be a second way to do one thing for a member who does not use pages;
  - showing the list on the account's first view, to anyone who sees the account: where it listens is how the account is set up, which is its supervisors' to read, as the route has it;
  - asking every console and reading a route that is not there as "nowhere": a request that fails on every look, and a page that says "nowhere" of a console that keeps no such record.
