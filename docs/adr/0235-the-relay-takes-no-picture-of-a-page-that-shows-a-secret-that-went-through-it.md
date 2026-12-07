# ADR-0235: The relay takes no picture of a page that shows a secret that went through it

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md), point 3, where a picture's bytes are left as they are, and [ADR-0223](0223-the-relay-types-into-a-frame-only-under-its-hosts-own-pages-writes-no-file-after-a-value-and-keeps-against-an-older-console.md), where `take_screenshot` goes on after a value.

## Context

Every text the browser's program answers has a value that went through the relay taken out, and a picture does not: its bytes are searched by nothing. A one-time code is typed into a field that shows its text, and a token kept from a page still stands on it. A picture taken then, which an agent takes to see where it is, holds the value in the session's record: seen on Windows with the program itself, a code typed and the next picture showing it. A sentence that warns against a picture asks the agent to remember it, and does nothing for a kept token; a field masked by a style the relay puts on the page changes the page, misses the words a token stands in, and the page's own script can take the style off.

## Decision

1. **Once a value went through, the relay asks the page what it shows before it passes `take_screenshot` on**, by one script of its own in the page the agent named, by its `pageId` as given: the page's words, the text of every field but a password's that shows, and that of open shadow roots and frames of the page's own site, up to 1,048,576 characters. The text comes back to the relay, which looks for every value in it as it looks in an answer, and goes nowhere else: no value is handed to a page or to the program for it.
2. **Where the page shows one, no picture is taken.** The tool answers which secret the page shows, and to send the form or clear the field, or leave the page, and take the picture then; `take_snapshot` shows the page with it taken out.
3. **Where it cannot be told, no picture is taken either:** a page that does not answer, one that shows more than is read, and one that shows a frame of another site at a host where a value went in this session, which no script of the page reads into. Each says so, and names `take_snapshot`.
4. **Before any value, and where the program must be told a page and was told none, the call goes on as it came:** in the second case the program refuses it itself.

## Consequences

- The agent sees where it is by a picture as before, at the cost of one script before it once a value went through, and by `take_snapshot` while a page shows a value.
- A value the page splits or writes otherwise, a code typed into six boxes of a digit each, is not found; nor is one shorter than six characters, which is not taken out of answers either ([ADR-0229](0229-a-value-too-short-to-be-taken-out-of-an-answer-is-typed-and-kept-by-the-relay-held-to-its-host-and-said-to-be-shown.md)), nor one a page draws in a picture of its own. It guards against a picture by mistake, not against a page.
- **Rejected:** a warning in `fill_secret`'s answer, which leans on the agent's memory and does nothing for a token; a field masked by the relay, which changes the page and misses the words a token stands in; the relay's own snapshot, which would leave the agent's uids stale.
