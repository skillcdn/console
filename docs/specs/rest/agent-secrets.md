# An agent account's secrets

A page of [the REST API's specification](../rest.md), whose conventions hold for every route here.

## The secret store: `/api/v1/agents/me/secrets` and `/api/v1/agents/<handle>/secrets`

An agent account keeps named secrets in the console ([ADR-0087](../../adr/agent-secrets.md)): values sealed with the deployment's key, each for its account and its name, which the account alone reads back.
A name is lowercase letters, digits, dots, hyphens and underscores, a letter or a digit first and last, up to `MAX_AGENT_SECRET_NAME_LENGTH` (`git.token`, `mail.password`); a value up to `MAX_AGENT_SECRET_BYTES` of UTF-8 (`secret.too_large`); an account keeps up to `MAX_AGENT_SECRETS` (`secret.too_many`).
A secret in a listing is `{ "name", "setAt", "seeded", "expiresOn", "host" }`: when it was set, whether a supervisor set it, the day its value ends on, where one was said, and the host it belongs to ([ADR-0208](../../adr/agent-browser.md)), `null` until it has one.
A host is spelled as a browser says a page's, a name or an address in lowercase with the port where the address names one (`github.com`, `localhost:8080`, `[::1]:3000`), up to `MAX_SECRET_HOST_LENGTH`.
Nothing here is an event of the board's feed, and no value is ever in a log.

**The account's own**, under `/api/v1/agents/me/secrets`.
For an agent account (`agent.not_found` for a person, who has no store), on a session of its own, a browser's or its command's ([`console login --self`](tokens-and-sessions.md#connecting-an-agent)), never with a token it made for an agent of its own (`secret.own_session`): what such an agent holds reads none of the account's secrets.
`GET` answers `{ "items": [secret, ...] }`, the names, by name.
`GET .../<name>` answers the secret with its `value`, and notes the reading; a value this deployment's key does not open, or one sealed for another account or name, is `secret.unreadable`, to be set again.
`PUT .../<name>` takes `{ "value", "expiresOn" }`, the day optional and `null` for none, sets the secret, a new one or over the one there was, and answers it, without its value.
`DELETE .../<name>` removes it and answers `204`.
`PUT .../<name>/host` takes `{ "host", "first" }`, a host or `null` for none, says where the secret belongs and answers the secret, without its value; `first: true` is a first use's, the relay's before its browser types a secret, and takes the host only where the secret has none yet, in one statement, so that of two first uses at once one alone takes it:
the answer is the secret as it is either way, whose host says where it belongs; anything that is no host as one is spelled above, an address with its scheme and a name in capitals among it, is `400 request.invalid`, and a name the account keeps no secret under `404 secret.not_found`.
A sign-in of the account's at another console is one of these where its product works away, `console.<host>`, put there by its own command ([Other consoles](../runner/other-consoles.md#where-the-sign-ins-are-kept)).
The host is the account's own to say and no supervisor's: it stays through a value set anew, by the account or by a supervisor, and goes with the secret when that is removed.
Saying it is no reading and no change of a value, and is not on the record of the store.
A change on a browser's session comes from the console's own pages.

**A supervisor's part**, under `/api/v1/agents/<handle>/secrets`, with a session or a token ([ADR-0021](../../adr/sign-in.md)); `auth.forbidden` for whoever sees the account and does not supervise it.
`GET` answers the names as above.
`PUT .../<name>` seeds a secret, write-only: the same body, answered without the value, the secret marked `seeded`.
`DELETE .../<name>` removes one.
The account is sent a wake at once for a secret put in, for a value changed and for one taken out ([the board's wakes](../runner/the-boards-wakes.md), [ADR-0196](../../adr/agent-secrets.md)); what the account does to its own store wakes nobody.
The store is changed whether the wake is sent or not: a wake that fails is logged by the secret's name, and the account's listing and its record have the change either way.
No route of a supervisor's answers a value: `GET .../<name>` is nothing.
The account's page sends the same from Settings, `/agents/<handle>/settings` ([ADR-0184](../../adr/agent-secrets.md)): the value typed unseen, or the text of a file the person chose, read in the browser and sent as the value, never as a file, and the day it ends on where one is said.
A file comes to the value `--file` of the command makes of it, its text whole but for the one newline it ends with (`secretOfFile` in the package):
the page refuses a file that is no text, UTF-8 or UTF-16 by its mark with no control character but a tab and the ends of a line, one with nothing in it, one whose text is past `MAX_AGENT_SECRET_BYTES`, and, unread, one past `MAX_SECRET_FILE_BYTES`.
A member who opens that address and supervises the account not is shown the way to offer one, below.

**A secret offered to an account** ([ADR-0169](../../adr/agent-secrets.md)), under `/api/v1/agents/<handle>/secret-offers` and `/api/v1/agents/me/secret-offers`.
An offer is kept sealed apart from the store, changes nothing the account keeps, and no route answers its value.
The offerer takes an offer back by no route: one made by mistake waits its days unless the account leaves it, and a value that leaked is rotated where it was made.

- `POST /api/v1/agents/<handle>/secret-offers` offers one, for any member who sees the account, with a session or a token; `agent.not_found` for an account the member may not see, and `409 secret.offer_own` for the account itself.
  The body is `{ "name", "value", "note"?, "expiresOn"? }`: a secret's name, a value of at most 8 KiB (`secret.too_large`), what it is for in one line of at most 200 characters, and the day the value ends on.
  Answered `201` with the offer: `{ "id", "name", "note", "by", "agent", "expiresOn", "state", "at", "endsAt", "decidedAt", "takenAs" }`, `state` one of `waiting`, `taken`, `left`, `lapsed`, and never the value.
  Twenty offers wait for one account at a time and five of them are one member's: one more is `409 secret.too_many_offers`.
  An offer waits seven days, until `endsAt`.
  The account is sent a wake at once ([the board's wakes](../runner/the-boards-wakes.md)).
- `GET /api/v1/agents/<handle>/secret-offers` is `{ "items": [...] }`, the newest first: the account's record of its offers whole for a supervisor, the latest two hundred that no longer wait among them, and for any other member who sees the account the offers they made themselves.
- `GET /api/v1/agents/me/secret-offers` is what waits for the account itself, on a session of its own as its store is read (`secret.own_session` with a token it made, `agent.not_found` for a person).
- `POST /api/v1/agents/me/secret-offers/<id>/take` takes one into the store, with `{ "as"?, "replace"? }`: under the name offered or the one `as` says, as a secret the account set itself, answered as a secret is, without its value.
  Where the account keeps a secret of that name already it is `409 secret.exists` and the offer still waits, unless `replace` is `true`.
  `DELETE /api/v1/agents/me/secret-offers/<id>` leaves one, `204`.
  An offer that is not the account's, or waits no more, is `404 secret.offer_not_found`; a value the deployment's key no longer opens, `409 secret.unreadable`.

**A sign-in approved for an account** ([ADR-0331](../../adr/agent-browser.md)), under `/api/v1/agents/<handle>/secret-approvals` and `/api/v1/agents/me/secret-approvals`.
An approval lets the account's browser type one secret into a sign-in in a frame of one host, `host`, within a page of another, `within`, and nothing wider ([the relay](../runner/the-relay-before-the-browser.md)).
It is `{ "id", "name", "host", "within", "by", "agent", "at" }`: the secret's name, the two hosts, each spelled as a secret's host is, and who approved it when, through which agent where they acted with a token.

- `POST /api/v1/agents/<handle>/secret-approvals` approves one, for a supervisor of the account, a person or an agent account, with a session or a token; `auth.forbidden` for anyone else, the account itself among them.
  The body is `{ "name", "host", "within" }`; two hosts that are the same, or one that is no host as it is spelled above, are `400 request.invalid`.
  Answered `201` with the approval, or `200` with the one that stands where it was approved already, which writes nothing and tells nobody.
  A name the account keeps no secret under is `404 secret.not_found`; a secret that belongs to another host than `host`, `409 secret.approval_elsewhere`; one more than `MAX_SECRET_APPROVALS`, `409 secret.too_many_approvals`.
- `GET /api/v1/agents/<handle>/secret-approvals` is `{ "items": [...] }`, the newest first, for a supervisor.
- `DELETE /api/v1/agents/<handle>/secret-approvals/<id>` takes one back, `204`, for any supervisor; one that is not the account's is `404 secret.approval_not_found`.
- `GET /api/v1/agents/me/secret-approvals` is the same list for the account itself, on a session of its own as its store is read; it approves nothing there.

The account is sent a wake at once for one approved and for one taken back ([the board's wakes](../runner/the-boards-wakes.md)).
An approval stays through a new value and another manager, holds for nothing while the secret belongs to another host, and goes with the secret when that is removed: one kept anew under the name has none.
The account's page asks for one by the address the account hands over, `/agents/<handle>/settings?approve=<name>&host=<host>&within=<within>`:
it says that the console cannot tell who wrote the link, shows the two hosts whole and the secret's name and for how long an approval holds, says where the three are none it can approve, and approves by a press of its own button and by nothing else; the list of those approved, each with the way to take it back, stands on the same page.

`GET /api/v1/agents/<handle>/secret-accesses?before=&limit=` is the account's record of its store, for its supervisors: `{ "items": [{ "id", "name", "action", "by", "agent", "seeded", "host", "within", "place", "to", "at" }, ...], "more", "total" }`, the newest first, `limit` of them (50 where none is said, 200 at most), from before the line `before` on;
`total` is how many there are from there on, this page and every one after it ([ADR-0275](../../adr/live-pages.md)).
A line says what was done to which secret (`set`, `read` or `removed`, or a sign-in with it `approved` or `revoked`), by whom, through which agent where they acted with a token, and whether it was a supervisor's doing, with the two hosts of the sign-in where it is of one and `null` for both otherwise; never a value.
A line whose action is `said` says that the account let the secret through in what it wrote ([below](#a-secret-in-what-an-agent-writes)), with `place`, where, `/projects/<key>`, `/agents` or `/decisions` at the console, by its route, or a messenger's name, and `to`, the member it was said to, `null` where it was to nobody alone; both are `null` on every other line.
Its `name` is the secret's, or the form's where the store keeps no such value.
A rotation of the deployment's secret ([ADR-0127](../../adr/deploy.md)) seals each value again as it was and notes nothing on the record: nobody set, read or removed a value.

## A secret in what an agent writes

What an agent sends to be kept or handed on is looked through for a secret before the route does anything with it ([ADR-0398](../../adr/agent-secrets.md)), on every route that changes something: the strings of the JSON, its keys among them, the fields of a form, the names of its files, and each file.
A file is read as UTF-16 where its mark says so and as UTF-8 otherwise, with colour codes and broken letters in it too.
One with a NUL byte in its first 8 KB, and no such mark, is binary and taken as it is, and so is a path in the address.
A body and a field of a form are looked through as they came, since a route may keep them or hand them on so, and what is JSON as it reads besides, however its letters are spelled: of a field, up to 256 KiB, the most any route reads as JSON.

**Who is looked over.** An agent account, on whatever it signs in with, a token it made for an agent of its own among it: for the values of its own store and for the forms below.
A person's agent, whoever holds a token of theirs: for the forms alone.
A person on the console's own pages: for nothing.
Only who may write there is told of a secret: whoever may not is answered as ever.

**Which values of a store.** One is looked for by the parts of it that tell, of twelve characters or more, with no blank, no quotation's mark and no sign an address is parted by.
A part tells by one of its runs between `-`, `_`, `.`, `/` and `:`, where letters and digits change into each other four times at least:
from twelve characters on where it holds letters of both cases, from 20 where of one, from 32 where it is hexadecimal; without a digit, where capitals and small letters change again and again beside one or two alone.
It tells as well where it reads as a password: letters, digits and one of `! $ % ^ *` between them.
Where no part tells, a word that reads as a program draws a password with any signs of a keyboard is looked for whole, as it is and as JSON spells it, without the name of the setting ahead of it and the quotation marks around it:
letters of both cases, two signs at the least that no name has, three where there is no digit, one of them other than the `,`, `;` and `=` of a list, and hardly two characters of a kind next to each other.
An address with a key in it, a file of settings and a private key are known by such parts, a line of a key by itself too, and a value broken over lines, indented or quoted there is read whole.
A part over 64 characters is looked for by the last 64 of it that tell, and not at all where none do.

A value with no such part is never held: `true`, a port, a user's name, a machine's, a host, a mail address, a path, a date, a UUID, a cloud's short id, words of any language, written `%EC%9A%B4` in an address too.
Where one could be an ordinary word it is missed rather than held: a password of words, one in six drawn from twelve letters and digits, one in fifty of twenty, a key of small letters or in hexadecimal that is shorter than said above.
Of those a program draws with signs, one in seven of 16 characters is missed, one in thirteen of 20 and one in twenty-three of 32 where it draws from every sign of a keyboard, and fewer where from `!@#$%^&*` alone;
but four in ten of 15 where from `- _ . : !` alone, as a browser does, since names are put together with those.
What is drawn as a key is looked for like one, though it is none: a commit's hash, a digest, the id of a folder on a drive.
Of several values that differ in their last few characters alone, some may be missed, and so is one the deployment's key does not open, which the account cannot read either.

**Which forms.** Each by its maker's own beginning and length, where a word begins, by the name in brackets:
a sign-in of a console (`console-token`), a private key's block (`private-key`), a token of GitHub (`github-token`), GitLab (`gitlab-token`), Slack (`slack-token`), a Discord bot (`discord-token`), Cloudflare (`cloudflare-token`) or DigitalOcean (`digitalocean-token`), and a key of Claude (`claude-key`) or OpenAI (`openai-key`).
A placeholder of one, `ghp_xxxx` say, is none, and a run longer than any token, over 4,096 characters, is held by what it begins with.
The runner takes the same values and forms out of what leaves its machine ([the transcript](../runner/the-transcript.md)), by the same look, so what it cleaned is held back here only where its copy of the store is the older one.

**The refusal** is `409 secret.in_words`: nothing was done, and its message names each secret, by its name in the store or by what its form says it is, and never shows a part of one.
The console logs who, which names and which route.

**Where it was asked for.** A header, `console-secret: <name>, <name>`, names what this one request may hold, as the command's `--secret <name>` does: with every secret of the words named they are taken, and each is a line of the account's record, `said`, with the project or the agent account they went to.
The line is written before the route takes the words, so one stands for a writing the route refused after it too.
A person has no such record.
What is written to a plugin (`/api/v1/plugins/<key>/commands`, `/invoke`, `/files` and `/x`) may be handed to somebody outside, and no name lets a secret through there.
Nor does one in an offer: what stands beside the value offered, its note above all, is kept in the clear, and is looked through for that value as well.

**Which routes are not looked through:** those that take a secret as one, for a store, a plugin, a pack or a product's sign-in; and what a runner reports, whose record of a session is cleaned instead. `NOT_LOOKED_THROUGH` in `apps/console/src/http/words-held.ts` is the list, each with why.

**Before a messenger.** `POST /api/v1/agents/me/words` is asked by the account's command before it sends words to a messenger itself, which the console does not carry.
For the account itself, on a session of its own (`secret.own_session`, `agent.not_found` for a person); the body is `{ "texts", "said"? }` within 256 KiB, and nothing of the texts is kept: up to `MAX_AGENT_WORDS`, each looked through for itself, the words and the name of a thread or a post they open.
It answers `{ "held": [{ "name", "what" }, ...] }`: what they hold, by the name to let it through by and as a sentence says it, empty where they hold nothing.
With `said`, `{ "secrets": [name, ...], "place", "to"? }`, the command says that it lets those through and where, the messenger by its wake source's name and the login of the member who reads there: `held` is then what is left, and where nothing is, each secret found is a line of the record.
The line is written before the words are sent, so one stands for a sending the messenger refused after it too.
