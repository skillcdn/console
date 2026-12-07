# ADR-0225: A field in a frame is at the frame's host, and the page around it is the agent's to judge

- Status: Superseded by [ADR-0226](0226-the-relay-types-into-no-page-by-plain-http-and-into-a-frame-only-within-pages-of-its-host-or-a-domain-above-it-and-each-refusal-says-what-the-agent-does-next.md): a field in a frame is typed into only where every page around the frame is at its host or at a domain its host is under, by https or on this machine, and the refusal says what the agent does next
- Date: 2026-12-07
- Supersedes point 1 of [ADR-0223](0223-the-relay-types-into-a-frame-only-under-its-hosts-own-pages-writes-no-file-after-a-value-and-keeps-against-an-older-console.md), which had the relay refuse a field in a frame below a page of another host. [ADR-0208](0208-a-secret-belongs-to-the-host-it-was-first-used-at-kept-with-it-at-the-console-and-is-typed-at-no-other.md), point 3, stands again as it was written: a field in a frame is at the frame's host.

## Context

ADR-0223 had the relay type into a frame only where every page around it is at the secret's host, since the program types by keys and a page around a frame could take the focus in the middle of the typing. It refused a sign-in that a service shows only in a frame under another host's page, such as a payment or an identity provider's frame within a shop's page, and needed a sentence for the agent to act on. An agent reads the page it is on before it types anything, and judges what is safe with a secret as it judges the rest of its work; a rule and its words for one case cost every agent that meets it, to guard against what the agent can see.

## Decision

1. **A field in a frame is at the frame's host,** whatever page is around it, and is typed into where the secret belongs to that host, as ADR-0208 said.
2. **Whether to type a secret into a frame within a page of another host is the agent's to judge,** as it sees the page. Nothing is added to the tools' descriptions, the help or a skill for it.

## Consequences

- A service that signs in only inside a frame under another host's page is signed in to as any other.
- A page around a frame that takes the focus while a secret is typed can have what is typed after it. The relay does not guard against it; the agent's reading of the page does.
- **Rejected:** keeping the refusal of ADR-0223, point 1: it costs a step and a sentence where an agent can judge, and refuses services that work only so.
