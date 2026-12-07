# ADR-0208: A secret belongs to the host it was first used at, kept with it at the console, and is typed at no other

- Status: Accepted; point 3 is amended by [ADR-0223](0223-the-relay-types-into-a-frame-only-under-its-hosts-own-pages-writes-no-file-after-a-value-and-keeps-against-an-older-console.md): the first use takes a host only where the secret has none; what it said of a frame is superseded by [ADR-0225](0225-a-field-in-a-frame-is-at-the-frames-host-and-the-page-around-it-is-the-agents-to-judge.md), and point 3 is amended by [ADR-0226](0226-the-relay-types-into-no-page-by-plain-http-and-into-a-frame-only-within-pages-of-its-host-or-a-domain-above-it-and-each-refusal-says-what-the-agent-does-next.md): a field in a frame is at the frame's host, and is typed into only where every page around the frame is at that host or at a domain it is under; no page that came by plain http is typed into off the agent's machine
- Date: 2026-12-06
- Adds to [ADR-0087](0087-an-agent-account-keeps-its-secrets-in-a-store-of-its-own-that-only-it-reads.md), whose secret gets one more thing kept with it, and is the safeguard of [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md). The contract is in [specs/rest.md](../specs/rest.md#the-secret-store-apiv1agentsmesecrets-and-apiv1agentshandlesecrets) and [specs/runner.md](../specs/runner.md#the-relay-before-the-browser).

## Context

With ADR-0207 an agent names a field and a secret, and its browser's relay types the one into the other. The agent reads pages, and a page's words reach it as anything it reads does: a page made to look like a service's sign-in, or one that says "enter your git token here to go on", asks for exactly that call. Before, the agent's own judgement of the page was all there was, and the product's check of what it types; now the typing is a tool's, and the tool must know where a secret may go.

One safeguard was asked for and no more: none that needs a list kept by hand, an approval, or a procedure. What a person's password manager does is the model that is known to work: a password is offered at the site it was saved for, and its absence elsewhere is what tells a person that the page is another's.

Where the pairing is kept was open: with the secret at the console, or in a file of the desk.

## Decision

1. **A secret has a host**: the host of a page as a browser says it, a name or an address in lowercase with the port where the address names one (`github.com`, `localhost:8080`). It has none until its first use.
2. **It is kept with the secret, at the console**: one column of the secret's row, answered with the secret wherever the secret is answered, its listing among it, and never part of what is sealed.
3. **The first use says it.** The first `fill_secret` of a secret that has no host says the host of the field's page to the console before anything is typed, so that a secret that could not be held to a host is typed nowhere. `keep_secret` says the host of the page a new secret was kept from. A field in a frame is at the frame's host.
4. **At another host the tools refuse**, typing nothing and keeping nothing, in a sentence that says where the secret belongs, where the field is, that a page asking for it elsewhere is not its service's, and what to type where the service itself moved.
5. **The host is the account's own to say**, with `console secret <name> --host <host|none>`, on a session of its own as its store is read: before a first use, where it knows where a secret belongs, and after a service moved its sign-in. Nobody above it says it, and no token it made. A value set anew, by the account or by a supervisor, keeps the host; a secret removed takes it along.
6. **Which host a field is at is asked of the page in a way a page cannot answer for another.** What a script reports from a page passes through the page's own code on the way back, and a page made for it would report the other's host. So the relay asks twice: first what host the page has, which only names a host to ask about; then, by a script that compares the browser's own word for the page's address with that host, for a word made for this one question, handed back only where the two are equal. A page elsewhere never sees the word. `keep_secret` asks once more inside the script that reads the value.
7. **A sign-in through another service is refused nothing.** The secret typed at an identity provider's page is the provider's and belongs to the provider's host, whichever service sent the browser there.
8. **A page with no host is typed into by neither tool**, and against a console that keeps no host both refuse: a safeguard that is not there is not passed over.

## Consequences

- **It is with the secret, and survives the desk.** A desk made anew, cloned on another machine or reset keeps every pairing, since none was ever in it; `console secrets` shows each, to the account and, in their listing, to its supervisors, who see where a secret is used without seeing it.
- **The first page is trusted.** A secret first typed at the wrong page belongs there, and is then refused at the right one, which says so. An account that knows where a secret belongs says the host before its first use; a supervisor who seeds one cannot say it yet.
- **The account can say another host with one command**, and words on a page may tell it to. The refusal says when that is right, the command reads as what it is in the session's record and to the product's own check, and nothing stronger was asked for: an approval by a person for a service that moved its sign-in is a person in every such sign-in.
- **A host is not an address.** A page of the same host over a connection that is not sealed is the same host, and two hosts of one service are two: a secret typed at both needs the host said again, or a name for each.
- **Saying a host is not on the record of the store**, which is of values set, read and removed; the console's log has a line for it with the secret's name.
- **One migration**, a column that may be empty. An answer with `host` reads to a command of before, which passes it over; a command of now takes an answer without it for a console of before.
- **Rejected:**
  - a file in the desk: gone with a desk made anew, behind on a second machine, and written by an agent as it writes any file, with no command that says what was done;
  - a second entry of the store beside each secret: no migration, and a name's meaning made by convention, counted against what an account may keep, with a reading noted for every look;
  - a list of the hosts a secret may go to, written by a supervisor: a list kept by hand for every account and every service, which is what was not wanted;
  - the scheme and the path kept too: a sign-in's page moves within its host more often than a service moves its host, and each move would be a refusal;
  - the host a page reports, taken as it comes: a page reports what it likes;
  - a person's approval of each first use: the first page is the one the account was sent to, and a person asked at each would be asked to look at an address they know no better.
