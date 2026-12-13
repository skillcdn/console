# ADR-0241: A session says where it signed in and was seen, and on what, and a trusted proxy names the place

- Status: Accepted
- Date: 2026-12-14
- Builds on the list of a person's sessions (board #309: each with what it is, when it was last used and the address it last came from, ended one by one or all the others at once) and on the client address read from a trusted proxy alone (deploy/README.md, "Behind a reverse proxy"). [ADR-0240](0240-a-request-to-connect-lasts-fifteen-minutes-and-says-where-it-came-from.md) shows the same place beside a request to connect. The route is in [specs/rest.md](../specs/rest.md).

## Context

A session in use slides and has no absolute lifetime: what bounds one is its person, who sees it and ends it. The list said of each the browser and the platform by family, when it was last used, the address it was last seen at and the day it signed in. An address alone says little to a person, and a session that signed in somewhere else than where it is used now looked like any other: the address it signed in from was not kept.

The proxy or the CDN in front of most consoles already knows where an address is, and says it in headers of its own: Cloudflare in `cf-ipcountry`, and in `cf-region` and `cf-ipcity` where the zone adds the visitor's location; CloudFront in `cloudfront-viewer-country`, `cloudfront-viewer-country-region-name` and `cloudfront-viewer-city` where the distribution forwards them, with the client's address in `cloudfront-viewer-address`.

## Decision

1. **Three settings name the headers of a client's place**: `CLIENT_COUNTRY_HEADER`, `CLIENT_REGION_HEADER` and `CLIENT_CITY_HEADER`, read from a trusted proxy alone, as the client's address is. A country is its ISO 3166-1 alpha-2 code, and `XX` and `T1` are unknown; a region or a city is the proxy's text: percent-encoding decoded where it is valid, a name sent as UTF-8 read as such, control characters dropped, cut to 80 characters, and nothing left is unknown.
2. **`PROXY_HEADERS` names a proxy's headers at once**: `cloudflare` names `cf-connecting-ip` for the address and the three above, `cloudfront` names `cloudfront-viewer-address` and its three. A header named on its own wins over the set. `cloudfront-viewer-address` carries the port after the address, an IPv6 address without brackets, and is read by its last colon. Unset, nothing is read but what is named, and the address is `x-forwarded-for` as before.
3. **A session keeps where it signed in from and where it was last seen**: the address and its place at sign-in, kept for as long as the session lives, and the address and place it was last seen at, written when the session is noted as used, hourly at most, as the address was. An address goes with its place: one seen without a place clears the place of the address before it, and a request whose address is not known leaves both as they were. A session of the command signed in as the account itself keeps the same, from the claim that began it.
4. **The list says what the browser said and where it was.** `GET /api/v1/sessions` gains, for each, `browserVersion`, the browser's major version; `device`, `desktop`, `phone` or `tablet`; `seenFrom` and `signedInFrom`, each the address and its place, every part `null` when unknown. Read from the user agent alone, from the first comment where a browser says what it runs on, and only what it states: a version or a device it does not state is `null`. The page shows the kind of device, the browser with its version and the system; when it was last active and where; when it signed in, and from where when that was another place or address. A place reads in the reader's language, a country by its name.
5. **Nothing is decided by a place.** It is shown to the session's person, and beside a request to connect to the person asked to approve it.

## Consequences

- A person who sees a session they do not recognize, or one that signed in from somewhere they have not been, ends it from any other.
- A place is the proxy's word and as good as that: a console with nothing in front that names places shows the address alone, and one that does not list its proxies in `TRUSTED_PROXIES` shows the proxy's address for every session. A proxy listed that passes on what the client sent lets a client say it is anywhere: the operator makes the proxy overwrite the headers, and closes the proxy listed to anyone but what is in front of it, as a load balancer behind CloudFront is closed to all but CloudFront's addresses, since a client that reaches it directly writes the headers the distribution would.
- A session from before this change shows no place and no sign-in address until it is next noted as used, and then the place where it was seen.
- What a browser says of itself is its own word: it names a row for the person who signed in with it and decides nothing.
- A console now keeps, with each session, the addresses and places above for as long as the session lives; an operator says so in their privacy policy.
- Rejected: keeping ended sessions as past sign-ins (a change to how every session ends, for later); asking the browser for high-entropy client hints (a header on every page, to identify a browser further than a list of one person's sessions needs); finding the place of an address in the console (a table of addresses to ship and keep current, which the proxy in front already has).
