# ADR-0226: The relay types into no page by plain http, and into a frame only within pages of its host or a domain above it, and each refusal says what the agent does next

- Status: Accepted; point 5, where it names the refusal of a value under six characters, is amended by [ADR-0229](0229-a-value-too-short-to-be-taken-out-of-an-answer-is-typed-and-kept-by-the-relay-held-to-its-host-and-said-to-be-shown.md): such a value is typed and kept by the relay, held to its host, and the answer says it is not taken out of what the browser answers
- Date: 2026-12-07
- Supersedes [ADR-0225](0225-a-field-in-a-frame-is-at-the-frames-host-and-the-page-around-it-is-the-agents-to-judge.md), which superseded point 1 of [ADR-0223](0223-the-relay-types-into-a-frame-only-under-its-hosts-own-pages-writes-no-file-after-a-value-and-keeps-against-an-older-console.md): what that point decided is decided again here, point 1. Amends [ADR-0208](0208-a-secret-belongs-to-the-host-it-was-first-used-at-kept-with-it-at-the-console-and-is-typed-at-no-other.md), point 3, in which frame is typed into, and its consequence that a page of the same host by a connection that is not sealed is typed into as any other.

## Context

ADR-0225 left a frame within a page of another site to the agent's judgment, to spare a rule and its words. A refusal of the relay costs no context: its sentence is read by the agent it refuses, when it needs it, and nothing is added to what every session reads. And judgment fails on the page made to deceive it: a page that frames a service's real sign-in looks like the service. The program types by keys, which go to whatever holds the focus, and a page around a frame can take the focus while they are typed. A page that came by plain http is the same case on the network: whoever is on the way reads what is typed, and can change the page.

So the relay blocks where the problem is clear, says after the block what the agent does next by itself, and names a person only where nothing else resolves it, with what to ask.

## Decision

1. **A field in a frame is typed into only where every page around the frame is at the frame's own host, or at a domain that host is under, by https or on this machine,** as the browser's own list of the origins around a frame says it, read in the frame once it proved its host. Whoever holds a domain holds every name under it already, so a page there adds nobody. A page beside the frame's host (`www.` beside `login.`) or under it, another port, an address in numbers, an opaque origin, and a browser with no such list are refused. The refusal names the page around, says to open the frame's own address as a page of its own, and, where the service works only inside that page, to ask the manager to do that step themselves.
2. **A page that came by plain http is typed into only on this machine** (`localhost` and names under it, `127.0.0.0/8`, `[::1]`), where nothing crosses a network. The same script that proves the page's host asks how it came, and a page by plain http elsewhere is handed a word that only refuses, never the one that proves. The refusal says to open the page by https, and where the host has none, to tell the manager that its sign-in is not encrypted and leave it.
3. **`keep_secret` asks neither:** it types nothing, a page around a frame cannot read into the frame, and what a page by plain http shows came over the network already.
4. **A refusal that names another host says how a move is confirmed:** by the host the secret belongs to, opened by its address, sending the agent on to the new host or saying so on its own pages; never by the word of the page that asks, which is given the secret by no other way either.
5. **Every other refusal says the next step,** the agent's own wherever one exists:
   - no host: open the service's own address;
   - a page that did not prove its host: try once more, then open the host by its address;
   - an element not found: a snapshot for `fill_secret`, a CSS selector for `keep_secret`, since a snapshot taken while the value shows would show it;
   - a value under six characters, which cannot be taken out of what the browser answers: typed by the agent into the same field, read with `console secret <name>`, or kept with `console secret <name> --set`;
   - a key that does not read, an `otpauth:` value without `code`: fill without `code`, or with it;
   - an element that shows nothing or cannot be read: the element that shows the value, by a selector or by a uid had before;
   - a call the program did not answer in two minutes is said apart from a program that ended: a dialog may wait;
   - a program without the tools: the line that installs its latest;
   - a console that keeps no host: ask the manager to have it updated to the command's version;
   - too long, a file's path after a value, the arguments, no sign-in, a refusal of the console, the program missing: as before, each already saying what to do.
6. **`console secret <name> --copy` names the host the secret belongs to,** for the `chrome` browser, before which no relay stands: the agent reads the page's address against it.

## Consequences

- A service that signs in, or takes a payment, only inside a frame under another site's page is not typed into by the relay: a person does that step. A frame within the pages of its own site beside its host is opened as a page of its own first.
- A service on a network that answers by plain http alone is not typed into from the agent's browser.
- Nothing is added to the tools' descriptions, the desk, the skills or a page of help read every session; the help of `console secret <name> --host` says the rule.
- **Rejected:**
  - leaving the frame to the agent's judgment (ADR-0225): the page made to deceive is the one judgment misreads;
  - the same site in full, a host beside the frame's among it: telling it from two parties under one public suffix takes the list of public suffixes, a dependency kept current by hand, and a heuristic in its place lets those two parties pass;
  - asking the browser whether two pages are of one site, by `document.domain` or a cookie: each changes the service's page;
  - refusing `keep_secret` from a frame or by plain http: it guards nothing there;
  - plain http on a private network taken as this machine: what is typed crosses a network all the same;
  - pointing the agent to the clipboard of the `chrome` browser where the relay refuses: the same page takes the same keys there.
