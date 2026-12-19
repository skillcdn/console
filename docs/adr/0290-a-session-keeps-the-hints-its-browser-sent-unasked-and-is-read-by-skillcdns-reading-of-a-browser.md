# ADR-0290: A session keeps the hints its browser sent unasked, and is read by SkillCDN's reading of a browser

- Status: Accepted
- Date: 2026-12-19
- Amends [ADR-0241](0241-a-session-says-where-it-signed-in-and-was-seen-and-on-what-and-a-trusted-proxy-names-the-place.md), point 4, which read a session from its user agent alone, by a reader of the console's own. Builds on [ADR-0256](0256-a-session-that-ended-is-kept-as-a-past-sign-in-for-a-bounded-time-without-its-secret-and-a-session-says-how-it-signed-in.md), by which a past sign-in is the session's own row. The route is in [specs/rest.md](../specs/rest.md).

## Context

A session's row says what holds it: the browser with its version, the system and the kind of device, read from the user agent the browser sent when the session began ([ADR-0241](0241-a-session-says-where-it-signed-in-and-was-seen-and-on-what-and-a-trusted-proxy-names-the-place.md), point 4), by a reader the console kept for itself.

A user agent says less with every release of the browsers. One built on Chromium sends a line frozen in its system's version and its device's model; a browser built on another often names itself in its brands and nowhere in the line; and a windowless Chrome, `HeadlessChrome/159`, was read as a system with no browser on it. What the line no longer says, the same browsers send beside it, unasked, in three headers: `sec-ch-ua` (the brands and their major versions), `sec-ch-ua-mobile` and `sec-ch-ua-platform`. The console did not keep them.

SkillCDN answers the same question for the sessions of its own deployments, and from 0.7.1 publishes its answer: `browserSaidOf`, which takes from a request's headers what the browser said of itself and cuts it, and `deviceFactsOf`, which reads that. Two readers of one header drift apart, and the standard stays in the main repository (rule 7).

## Decision

1. **A session keeps the three hints beside the user agent.** `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform`, taken at the request that begins the session and cut there by `browserSaidOf`: the user agent to 512 characters, the brands to 512, the platform to 64, and whether it is a mobile as yes, no or not said. They are the columns `hint_brands`, `hint_mobile` and `hint_platform` of `sessions`, null each for a browser that sends none, for a session of the command and for a session begun before they were kept. A past sign-in is the same row and keeps the same, for as long as it is kept.
2. **The console asks a browser for nothing.** It sends no `Accept-CH` and runs no script for this: what is kept is what a browser sends on every request to any site. Asking for the hints a browser gives only when asked stays rejected, as in ADR-0241.
3. **The reading is SkillCDN's.** A session and a past sign-in are read with `deviceFactsOf` of `@skillcdn/core`: the hints first, the user agent for what they leave out, and nothing a browser did not state. The console's own reader is removed, and no second set of rules lives here: a browser read wrongly is a change proposed in the main repository and adopted by version.
4. **`GET /api/v1/sessions` gains the system's version and the device's model**: `platformVersion` and `model`, of a living session and of a past one, and so of an agent account's sign-ins as its supervisors read them; `null` each where the browser did not state it, which is most browsers of today for the model, and optional to a client, since a console of before answers neither. The list says them in the session's line where stated: the version after the system, the model after both.
5. **An earlier row is read from its user agent alone**, by the same reading, and nothing is filled in after the fact: there is nothing to read its hints from.
6. **They decide nothing, and are never answered as they were sent.** What a browser says of itself is its own word: it names a row for the session's member, and for whoever supervises an agent account of that account's sessions ([ADR-0084](0084-an-agent-account-is-a-member-of-its-own-with-a-manager-above-it.md), point 5), as before. Only the reading leaves the server: the families the reading knows, the numbers, and a brand's or a model's own name where it is plain letters, digits and a few signs within forty characters, and no other word of what was sent.

## Consequences

- A windowless Chrome reads as Chrome with its version; a browser that names itself in its brands alone reads by its own name; a phone and a tablet are told apart by the browser's own word where the line is frozen; the system's version is said where the user agent still states one that is true, and no longer where the line is known to be frozen.
- What a row reads as follows SkillCDN's reading: a later release that reads a browser better reads the rows already kept better, since the words are kept as they were sent, cut, and never the reading.
- What a browser sends is untrusted data. It is cut at the edge by one function, kept as text, read by bounded patterns and shown as text: a header of a megabyte, control characters and thousands of brands leave a line of each kept and nothing of them in an answer, which the tests hold.
- A console now keeps three more short values with each session, for as long as the session lives and its past sign-in is kept. They say no more than a user agent said before the browsers froze it; the operator's note of what a session keeps, "what the browser said it is", covers them.
- The pages need a console of this release for the two new facts; against an earlier one the line is the one it was.
- Rejected: keeping the console's reader and teaching it the hints (two sets of rules that drift, against rule 7); keeping the reading in the row instead of what was said (a reading fixed on the day of the sign-in, which no later release mends); asking for the hints a browser gives only when asked (a header on every page, to identify a browser further than a list of one member's sessions needs); filling earlier rows in (nothing kept to read from).
