# ADR-0223: The relay types into a frame only under its host's own pages, has the browser write no file after a value, and keeps a secret against an older console

- Status: Accepted; point 1 is superseded by [ADR-0225](0225-a-field-in-a-frame-is-at-the-frames-host-and-the-page-around-it-is-the-agents-to-judge.md), itself superseded by [ADR-0226](0226-the-relay-types-into-no-page-by-plain-http-and-into-a-frame-only-within-pages-of-its-host-or-a-domain-above-it-and-each-refusal-says-what-the-agent-does-next.md): a field in a frame is typed into only where every page around the frame is at its host or at a domain its host is under, by https or on this machine; `keep_secret` reads from any frame; where `take_screenshot` goes on after a value it is amended by [ADR-0235](0235-the-relay-takes-no-picture-of-a-page-that-shows-a-secret-that-went-through-it.md): no picture of a page that shows one
- Date: 2026-12-07
- Amends [ADR-0208](0208-a-secret-belongs-to-the-host-it-was-first-used-at-kept-with-it-at-the-console-and-is-typed-at-no-other.md), point 3, in what host a field in a frame is at and how the first use takes a host, and [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md), points 3, 4 and 9, in what the program may do once a value went through it, in how an authenticator's address is typed, and in what `keep_secret` does against a console that keeps no host.

## Context

The review before the release of the relay found three places where it held less than its records said. A field in a frame was taken to be at the frame's host, so a page of another host that framed the secret's own sign-in had the keys typed into the frame while it held the focus. The value was taken out of what the program answered, and the program could still be asked to write a page, a trace or a snapshot to a file, which nothing searched. And against a console that keeps no host, `keep_secret` refused, so a value an agent had just been handed by a page was lost.

## Decision

1. **A field in a frame is typed into only where every page around the frame is at the secret's host too,** as the browser's own list of the pages around a frame says. A browser that keeps no such list, and a frame under an opaque origin, are refused. The refusal says to open the frame's own address, where the field is at its host. `keep_secret` reads from such a frame by the same rule.
2. **Once a value went through the relay, the program writes no file** until the session ends: a call of its tools with an argument whose name ends in `path` is refused, in a sentence, and not passed on. A picture (`take_screenshot`) and an upload, which reads a file, go on: a picture's bytes were left as they are already (ADR-0207, point 3).
3. **Against a console that keeps no host with a secret, `keep_secret` of a new name keeps the value,** and says that it belongs to no host and that `fill_secret` types it nowhere until the console is updated. `fill_secret`, and `keep_secret` over a secret kept before, refuse there as before.
4. **The host is taken at the first use only where the secret has none,** in one statement at the console, so that two first uses at once bind one host and the other is refused as a host that is not the secret's.
5. **An authenticator's address is typed only as its code:** an `otpauth:` value is refused unless `code: true` is given. A key in bare base32 cannot be told from a password, and is typed as it is where `code` is left out.

## Consequences

- A sign-in that a service shows only in a frame under a page of another host is not typed into; the agent opens the frame's own address. A service with no such address cannot be signed in to by the relay, and its secret goes by the clipboard of the `chrome` browser, or by a person.
- What the program saves for an agent after a sign-in is a picture alone: a page's source or a trace is read in the answer, where the value is taken out.
- A value kept against an older console waits there, typed nowhere, until the console names hosts.
- **Rejected:**
  - typing into a frame by the frame's host alone: the page around it chooses where the focus is;
  - searching what the program wrote to a file for the value: the file's form is the program's, and a value in it is found too late.
