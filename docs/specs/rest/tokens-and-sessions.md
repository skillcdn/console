# Signing in, tokens and sessions

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## Signing in

Not part of the REST API, and described in [`deploy/README.md`](../../../deploy/README.md#signing-in): `GET /auth/<provider>/login?return_to=` and `GET /auth/<provider>/callback` for each provider the deployment has (`gh`, `google`; any other is nothing), and `POST /auth/logout` from the console's own pages.
A page learns why a sign-in did not complete from `?sign_in=denied|expired|failed|full|refused|suspended` on the page it was for.
`full` is what a workspace that holds as many people, or agent accounts, as it may tells an account it would let in ([ADR-0365](../../adr/workspaces.md)); one that nothing lets in is told `refused` there as anywhere.
`suspended` is what a workspace that is suspended tells an account that has never signed in to it ([ADR-0361](../../adr/workspaces.md)): it lets in whoever it has written down, writing their session alone, and nobody new.
Where a deployment holds several workspaces, a workspace has no callback: its `login` sends the browser to the deployment's front door, which sends it back to `GET /auth/ticket` (`AUTH_ROUTES.ticket`) with `ticket=`, or with `error=denied|failed` where there is none ([deploy/workspaces.md](../../../deploy/workspaces.md#signing-in)).

## Connecting an agent

`POST /api/v1/connect`, `GET /api/v1/connect/<code>`, `POST /api/v1/connect/<code>/approve`, `POST /api/v1/connect/<code>/deny` and `POST /api/v1/connect/claim`: how an agent gets its token without anyone copying one ([ADR-0011](../../adr/sign-in.md)).

`POST /api/v1/connect` is nobody's: the command sends `{ "agent" }` (what the agent calls itself and where it runs, a line up to `MAX_TOKEN_NAME_LENGTH`) and is answered `201` with `{ "code", "url", "secret", "expiresAt", "interval" }`:
a code of eight characters in two groups (`ABCD-EFGH`, from an alphabet without look-alikes) for a person to approve, the console's own page for it, a secret (`cns_c_...`) the command claims with and shows nowhere,
when the request expires (fifteen minutes after it began, [ADR-0240](../../adr/sign-in.md)), and how many seconds the command waits between claims.
The answer is read within bounds (`restConnectionSchema`):
the code up to 64 characters, the page's address up to `MAX_URL_LENGTH`, the secret up to `MAX_SECRET_LENGTH`, the instant up to 40 characters and the wait up to 600 seconds, none empty, each no wider than the command's credentials file reads back,
since the route answers nobody and the command keeps the answer while it waits ([ADR-0129](../../adr/sign-in.md)); an answer beyond them is not a console's, and is refused.
A workspace holds a hundred requests at once that nobody approved yet, from wherever they come ([ADR-0047](../../adr/sign-in.md)).
Whoever begins one past those is let in all the same, and the oldest of the network that holds most makes way, whose claim is `connect.not_found` from then on.
A network is an IPv4 address, or the 64 bits of an IPv6 one, as the trusted proxies resolve it, looked for among the widest networks first, so that somebody who begins from many networks of one provider or one site is counted as one.
Requests whose address the console cannot tell are counted as one network's.
A request its person approved makes way for nothing and takes nobody's room; a person holds ten of those that no command claimed yet, and approving one more is `connect.too_many` (`429`) until one is claimed or out of time.
On a deployment where nobody signs in, `POST /api/v1/connect` and the claim are answered `auth.required`.

`GET /api/v1/connect/<code>`, for a person signed in, answers what asks: `{ "code", "agent", "createdAt", "expiresAt", "approved", "as", "from", "command", "sameAddress" }`.
A code is read as a person types it: any case, with or without the hyphen.
Where the request came from ([ADR-0240](../../adr/sign-in.md)): `from`, `{ "address", "country", "region", "city" }` as a session's `seenFrom` is, each part `null` when unknown;
`command`, `{ "version", "platform" }` when the request's user agent is the console command's (`platform` `null` for a system it does not name), `null` for anything else that asked; and `sameAddress`, whether the request came from the address this request is made from, `null` when either is not known.
The request keeps its address, its place and its user agent, cut to 200 characters, until it is claimed, refused or out of time.
`POST .../approve`, from the console's own pages, takes what `POST /api/v1/tokens` takes (`name`, `expiresInDays`) and answers the request, approved, as `GET` does; `POST .../deny` takes the request away and answers `204`.

`POST /api/v1/connect/claim` takes `{ "secret" }` and answers `202` with `{ "status": "pending", "expiresAt" }` while nobody approved, or `200` with `{ "status": "connected", "token", "secret" }` once: the token is made then, for the approver, as any token of theirs is, and the request goes with it, so that a second claim is `connect.not_found`.
Nothing secret rests in the database meanwhile: the hash of the command's secret, and never a token.

A connection may ask to be the account itself ([ADR-0084](../../adr/agent-accounts.md)): the command sends `as: "self"` beside `agent` (`"agent"`, or nothing, is an agent's connection as above), which is how an agent account's own command signs in.
It is an agent account's alone: a person who asks what waits under its code, or approves it, is refused with `connect.agent_account_only`, and the request stays for the account.
A session a person's command was handed before that was so ended with the upgrade and stands among their past sign-ins as `expired`; one handed while the upgrade went on lets nobody in and is listed nowhere.
To the account `GET /api/v1/connect/<code>` answers `as: "self"`, and the page asks whether the command is it: `POST .../approve` takes no name and no days for it, and whoever approves says "this is me".
The claim answers `200` with `{ "status": "signed_in", "session", "secret" }`: a session of the command's, begun then from where the claim comes, called what the command called itself, kept for as long as it is used and ended when left unused for `SESSION_TTL_DAYS`, as a browser's is; and its secret, this once, which the command presents as a token is presented.
A request that is refused because the member is out is no use of the session: it is refused with the reason, as a token is ([ADR-0044](../../adr/sign-in.md)), and works again when they are back within the days it had left; out for longer, the account signs its command in again.
The session is listed among the member's own ([`GET /api/v1/sessions`](#get-apiv1sessions-delete-apiv1sessionsid-and-delete-apiv1sessionsothers)) and ended there, or by a supervisor of an agent account ([`.../sign-ins`](agent-accounts.md#get-apiv1agentshandlesign-ins-and-delete-sign-insid)).

## `GET /api/v1/tokens` and `POST /api/v1/tokens`

The tokens of whoever is signed in, for their agents, scripts and consoles of their own: managed by a person signed in on the console's own pages, never with a token, so that a token which leaks cannot outlive its removal through tokens of its own.
`GET` answers `{ "items": [token, ...] }`, the live ones newest first: `id`, `name`, `createdAt`, `expiresAt` (or `null` for a token that does not expire), `lastUsedAt` (or `null`; noted at most hourly), `client` (the version of the command that last presented it, `0.1.18`, noted with its last use and whenever it changes;
or `null` when the last to present it named none, [ADR-0025](../../adr/cli.md)), and never a secret.
`POST` takes `name` (what the person calls it: the agent it is for, where it runs; what the board shows at work unless the agent says otherwise, and what an event names as the agent) and optionally `expiresInDays` (`1` to `MAX_TOKEN_DAYS`;
`DEFAULT_TOKEN_DAYS` when left out; `null` for a token that does not expire, where the organization allows one; `token.expiry_at_most` otherwise) and answers `201` with `{ "token": token, "secret": "cns_t_..." }`: the secret this once, which the server keeps only as a hash.

## `DELETE /api/v1/tokens/<id>`

Takes one of the asker's tokens away, whoever holds it, and answers `204`.
A token that is not the asker's is `token.not_found`.

## `DELETE /api/v1/me/token`

The token the request is made with gives itself up, so that it is good for nothing from now on, and the answer is `204`: what `console logout` does, so that a token forgotten on a machine does not outlive it.
The one thing a token does about the tokens; with a browser's session, which has none to give, it is `request.invalid`.
A command signed in as the account itself gives its session up the same way, and that session is good for nothing from then on.
A token whose person is out is refused here as everywhere ([ADR-0044](../../adr/sign-in.md)): the console keeps it for when they are back in, and the command forgets it on the machine.

## `GET /api/v1/people/<id>/tokens` and `DELETE /api/v1/people/<id>/tokens/<token id>`

An administrator's sight of everyone's agents ([ADR-0011](../../adr/sign-in.md)):
the live tokens of any person, as `GET /api/v1/tokens` lists one's own, and the way to take one away, from the console's own pages; `auth.forbidden` for a member, `person.not_found` for an id that is nobody's, `token.not_found` for a token that is not that person's.

## `GET /api/v1/sessions`, `DELETE /api/v1/sessions/<id>` and `DELETE /api/v1/sessions/others`

Where whoever is signed in is signed in:
their browsers, and any command signed in as the account itself ([ADR-0084](../../adr/agent-accounts.md)), each a session with its `kind`, `browser` or `command`, and for a command's its `name`, what the command called itself when it signed in (`null` for a browser's, as `browser` and `platform` are `null` for a command's).
For a person signed in on the console's own pages, never with a token or a command's session (`auth.session_required`), so that a credential which leaks reaches no session of its member's.
`GET` answers `{ "items": [session, ...], "idleDays": 30, "past": [past sign-in, ...], "historyDays": 90 }`, the current session first and then the last used first: `id`, `current` (whether it is the session this request was made on), `createdAt`, `lastSeenAt` (noted at most hourly), `expiresAt` (the idle limit from the last use;
`idleDays` says it in days, the deployment's `SESSION_TTL_DAYS`), `browser` and `platform` (what the browser called itself when the session began, read as families, `Chrome` on `Windows`, or `null` for either the console does not know), `address` (where the browser last came from, as the server saw it behind a trusted proxy or not, noted with the last use, or `null`), and never the cookie's token.
As the last use is noted, and `expiresAt` moves with it, the answer writes the browser's cookie again for as many days, so that a browser in use keeps it as long as its session: not where the answer is one that is kept (`cache-control` other than `no-store`), which leaves it to the next hour's.
More of the browser ([ADR-0241](../../adr/sign-in.md)):
`browserVersion` (the browser's major version, as what it called itself states it, or `null`), `device` (`desktop`, `phone` or `tablet`, or `null` where it does not say), and `seenFrom` and `signedInFrom`, each `{ "address", "country", "region", "city" }`: where it was last seen, the address above with its place, and where it signed in from;
a place as the trusted proxy named it (`CLIENT_COUNTRY_HEADER` and the like, deploy/README.md), a country by its ISO 3166-1 alpha-2 code, each part `null` when unknown, and every part of `signedInFrom` `null` for a session begun before the console kept it;
and `signedInWith`, the key of the provider its person signed in through (`gh`, `google`), `null` for a command's session, which a browser signed in already approved, and for a session begun before the console kept it ([ADR-0256](../../adr/sign-in.md)).
And of what it runs on ([ADR-0290](../../adr/sign-in.md)):
`platformVersion`, the system's version where the browser stated one that is not known to be frozen (`14`, `18.1`), and `model`, the device's model where it stated one, each `null` otherwise, as the model is for most browsers of today.
A session is read from its user agent and from the three hints a browser sends unasked, `sec-ch-ua`, `sec-ch-ua-mobile` and `sec-ch-ua-platform`, kept when it began and cut to a line each, with `deviceFactsOf` of `@skillcdn/core`: the hints first, the user agent for what they leave out, and alone for a session begun before the console kept them.
Nothing a browser sent is answered as it was sent.
`past` is the asker's sessions that ended, the last ended first and fifty at most, each kept for `historyDays` after its end, the deployment's `SESSION_HISTORY_DAYS` (`0`: none is kept, and `past` is empty).
A past sign-in says what a living session says of itself, `id`, `kind`, `name`, `browser`, `browserVersion`, `platform`, `platformVersion`, `device`, `model`, `createdAt`, `lastSeenAt`, `seenFrom`, `signedInFrom` and `signedInWith`, each `null` where it is not known, with `endedAt` and `endedBy`:
`sign_out` (its holder signed out there: a browser that signed out or ended its own row, a command that ran `console logout`), `ended` (its member ended it from another session of theirs), `supervisor` (a supervisor of an agent account ended it) or `expired` (left unused for `SESSION_TTL_DAYS`, at the moment its time ran out).
The hash of a session's token is removed the moment it ends: a past sign-in signs nobody in, and is never found by a token.
`DELETE .../<id>` ends one of the asker's sessions and answers `204`; the current one ends with its cookie, which the answer takes away; another person's, or one already ended, is `session.not_found`.
`DELETE .../others` ends every session of the asker but the one the request is made on, and answers `204`.
A session not used for `SESSION_TTL_DAYS` ends on its own, which is the one policy for a session left alone.
