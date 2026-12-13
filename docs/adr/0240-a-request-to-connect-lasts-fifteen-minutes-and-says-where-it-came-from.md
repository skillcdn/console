# ADR-0240: A request to connect lasts fifteen minutes and says where it came from

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0011](0011-an-agent-connects-with-a-short-code-a-person-approves-and-the-token-is-never-shown.md) in how long a request lasts (it said ten minutes; the console gave thirty); builds on [ADR-0047](0047-a-connection-request-is-bounded-per-address-and-the-oldest-not-yet-approved-makes-way.md) (a request keeps the address it came from) and [ADR-0241](0241-a-session-says-where-it-signed-in-and-was-seen-and-on-what-and-a-trusted-proxy-names-the-place.md) (the place of an address, as a trusted proxy names it). The routes are in [specs/rest.md](../specs/rest.md).

## Context

`console login` asks the console to connect as nobody, and prints the console's page for a code with the code; an agent that runs the command relays both to its person, who opens the page signed in, compares the code with the one the command showed, and approves. Anyone may ask to connect, and the page of a request said only what the request said of itself: a name, the code, and when it was asked.

The code ties a page to the command of the person who ran it. Someone who was sent the link of a request they never made, in a chat or a mail that says "please approve my agent", has no code to compare it with, and nothing on the page told them that the request was made somewhere they are not. Approved, the token or the session goes to whoever asked. It is the known weakness of every sign-in by a code a person approves elsewhere, and the flow stays: what changes is what the page says before the button.

A request lasted thirty minutes. A code stays good for saying yes for as long as it lasts, to whoever reads it.

## Decision

1. **A request lasts fifteen minutes**, enough for a page that reaches its person through an agent's message. The command goes on claiming past that time as before, so it is the console that ends a request.
2. **A request keeps where it came from**: the address of the client that asked, as before, the place a trusted proxy names for it (a country, a region, a city, as ADR-0241 reads them), and the request's `user-agent`, cut to 200 characters. They go with the request, at the claim, the refusal or its time.
3. **The page's answer says it.** `GET /api/v1/connect/<code>`, and the answer to an approval, gain `from`, the address and the place, each part `null` when unknown; `command`, the version and the system of the console command when the request's user agent is that command's, and `null` for anything else that asked; and `sameAddress`: whether the request came from the address the person's browser asks from, `null` when either is not known. Each is optional in the package's schema, which an older console does not answer.
4. **The page shows when and where a request was made**, beside what it showed: when it was asked and until when it can be approved, the place and the address it came from, and the command that sent it. Under them, where there is something to approve, one line: that the request came from the same address as this browser, said calmly, or a caution that it came from another address than this browser's and is to be approved only by someone who ran the command themselves on another machine, a remote server or a container. Where either address is unknown the page says neither.
5. **The person compares the code and does not type it**, as before.

## Consequences

- Someone sent the link of a request they did not make sees a request from somewhere they are not, with a caution, before the button that approves.
- The same address is no proof: every machine behind one address looks alike, and a command on a remote server always comes from another address than its person's browser, which is why that case is named in the caution and not refused. The code stays what ties a page to a command.
- What a request says of itself, its name and its user agent, is its own word; the address is what the console saw. A console behind a proxy it does not list in `TRUSTED_PROXIES` sees every request come from the proxy, so every request looks as if it came from the browser's own address: an operator behind a proxy lists it (deploy/README.md).
- A console keeps the address, the place and the user agent of a request for its fifteen minutes and until the next sweep, as it kept the address.
- Rejected: making the person type the code (whoever ran the command types what they can compare by looking, and a stranger's request is what the place and the caution are for); refusing a request from another address (a command on a remote server or in a container is the ordinary case); a notice after an approval with a way to undo it (the Agents page and the Sessions page list what was connected and end it, and a notice to the person who just pressed the button tells them nothing new); finding the place of an address in the console (a table of addresses to ship and keep current, which the proxy in front already has).
