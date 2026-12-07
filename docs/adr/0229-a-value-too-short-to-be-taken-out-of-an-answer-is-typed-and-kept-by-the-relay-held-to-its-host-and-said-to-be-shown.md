# ADR-0229: A value too short to be taken out of an answer is typed and kept by the relay, held to its host, and said to be shown

- Status: Accepted
- Date: 2026-12-07
- Amends [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md), point 3, where it has a value shorter than six characters go through neither tool, and [ADR-0226](0226-the-relay-types-into-no-page-by-plain-http-and-into-a-frame-only-within-pages-of-its-host-or-a-domain-above-it-and-each-refusal-says-what-the-agent-does-next.md), point 5, where it names the refusal of such a value.

## Context

A value shorter than six characters, a PIN, cannot be taken out of what the browser answers: a page's own words could be it, and every one of them would be put out of sight. So the relay refused it, and after ADR-0226 the refusal had the agent read it with `console secret <name>` and type it with the browser's `fill` itself: two steps more, and a value typed so is held to no host. The person decided that such a value being seen in the session is acceptable, and that convenience matters more.

## Decision

1. **`fill_secret` types, and `keep_secret` keeps, a value shorter than six characters as any other,** in one call: held to its host, its first use saying the host, and refused at every page where any value is, another host, a frame within a page of another site and a page by plain http off the agent's machine among them.
2. **It is not taken out of what the browser answers afterwards,** and where no other value went through, the program's tools are still handed a file's path: what it is in is searched for it nowhere.
3. **The tool's answer says so, in one clause, for such a value alone:** `A value this short is not taken out of what the browser answers.` Nothing is added to the tools' descriptions, the help, the desk or the skills.

## Consequences

- A PIN goes into its field in one call, never at another host, and may stand in the session's record afterwards, as the answer says.
- A one-time code, six digits or more, and every longer value are taken out as before.
- **Rejected:** the refusal of ADR-0226, which had the agent read the value and type it itself: two steps more, with no host held.
