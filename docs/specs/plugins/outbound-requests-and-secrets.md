# Outbound requests and secrets

A page of [the specification of plugins](../plugins.md), whose words it uses.

Two members of [`ctx`](context.md): what a plugin asks of an outside service, by the capability `outbound:<host>`, and what it may know of the secrets its settings name.

| Member | What it is | Needs |
|---|---|---|
| `ctx.fetch(url, init)` | an outbound request, its `method` `GET` (the default), `HEAD`, `POST`, `PUT`, `PATCH`, `DELETE` or `OPTIONS` and no other (`TRACE`, which has a server send the request back, is `plugin.invalid_args`), its `body` a string, sent as UTF-8, or a `Uint8Array`, sent as it is, 10 MiB at most (`plugin.too_many` past it, before anything is sent; [ADR-0284](../../adr/plugins.md)) | `outbound:<host>` for the URL's host |
| `ctx.secrets` | `has(name, key?)`, whether it is set and not past its expiry; `status(name, key?)`, `{ set, setAt, expiresAt, source }`, `source` being `administrator` or the host of the answer it was sealed from | nothing |

Some members need more than their row:

- `ctx.fetch(url, init)`: it is answered `{ status, headers, bytes, sealed?, withheld?, text(), json() }`, a redirect as it came, never followed.
  `init` may carry `secret: { name, key?, as }` or `secrets: [...]`, five at most, `key` the key of a keyed secret and of no other ([ADR-0111](../../adr/plugin-outbound.md)),
  `as` one of `header:<name>`, `bearer` (`Authorization: Bearer`), `authorization:<Scheme>` (the same header under a scheme the plugin names, as said below), `query:<name>`, `basic` (`user:password`) and `body:<field>` (a field of a JSON object or a form body),
  and the console puts each secret there, within the `hosts` its setting names and before its expiry, and takes it out of the answer's headers and body in every form it knows (as placed, escaped as JSON, URL-encoded with the hex digits big or small, each with its slashes escaped or not, and in base64, a header's alphabet or a URL's, whole or inside a longer run of it,
  of the value and of what the request carried for it, a query's, a form's or a JSON body's spelling, for a value of 8 bytes or more;
  for `basic`, the base64 of the pair and the password alone too, [ADR-0079](../../adr/plugin-outbound.md)), `"[withheld]"` in its place, so that a server that echoes the request, or a redirect that carries its URL, hands the plugin none;
  and `seal: { <setting>: "$.path" | { path, expiresIn?, key? } }`, five at most, values of the answer's JSON the console seals as the plugin's secret settings before the plugin reads the answer, which says `"[sealed]"` in their place, `expiresIn` the seconds they last or a path to them, ten years at most,
  `key` for a keyed secret and no other the key it is sealed under, a path into the same answer (`$.team.id`) or the key itself, a setting with `hosts` sealed from their answers alone (`plugin.forbidden` before the request goes out otherwise).
  Sealing fails closed, and `sealed` says what became of each value named, by its setting: `sealed`; `absent`, nothing at the path (no such key, `null` or an empty string), nothing taken out, so that a service's error stays readable;
  `not_a_string`, `too_long` (over 4,096 characters), `echoed` (holding a secret the request carried from another setting, or from another key of the same), `no_key` (for a keyed secret, a key the answer does not hold at the path, or holds not spelled as one) or `too_many` (a key the keyed secret does not keep yet, where it keeps `max`), never sealed, `"[withheld]"` in its place;
  `not_json`, an answer that is no JSON object or array, whose body is withheld whole, the plugin reading its status and headers alone (a token endpoint that answers a form unless asked otherwise is asked with `accept: application/json`).
  A value sealed or withheld is taken out of the rest of the answer too ([ADR-0070](../../adr/plugin-outbound.md)), but one that is `too_long`:
  a value over 4,096 characters is replaced where it stood and looked for nowhere else, so a second place the answer holds it at, as it is or encoded, stays, and a plugin that wants it gone names that path too ([ADR-0269](../../adr/plugin-outbound.md)).
  A short or common string sealed or withheld is taken out wherever the answer's bytes hold it, the name of a key among it, which can garble the answer: a path names a credential, never a word ([ADR-0075](../../adr/plugin-outbound.md)).
  What is taken out is looked for in the answer as it came, never in a mark, one written for another value or the words `"[sealed]"` and `"[withheld]"` where they stand already;
  and since a value shorter than its mark makes the answer longer, an answer that its marks would make longer than an answer may be, 10 MiB, is refused as `plugin.too_many` with none of it built, what the request sealed staying sealed ([ADR-0267](../../adr/plugin-outbound.md)).
  And `withhold: ["$.path", ...]`, five paths at most, each spelled as `seal` spells one, names values of the answer's JSON the plugin is never to read and the console keeps nowhere, a credential a service hands out beside the one the plugin uses ([ADR-0264](../../adr/plugin-outbound.md)):
  `"[withheld]"` stands in the place of each before the plugin reads the answer, and a string among them of 4,096 characters at most is taken out of the rest of the answer, its headers and its body, in the forms above.
  `withheld` says what became of each, by its path: `withheld`; `not_a_string`, a value that is no string, replaced where it stood and looked for nowhere else; `too_long`, a string over 4,096 characters, the same; `absent`, nothing at the path, nothing taken out; `not_json`, the body withheld whole, as for a seal.
  The console reads what `seal` names first, a seal's `key` and `expiresIn` among it, so that either may be withheld from the plugin after it; a path named as the value to seal and to withhold is `plugin.invalid_args` before the request goes out, as a path spelled otherwise or a sixth is.
  A `body` given as a string is weighed as JSON in the plugin's thread and held there to the bound of a message, 4 MiB (`plugin.too_many`), so a longer body is sent as a `Uint8Array` ([ADR-0284](../../adr/plugins.md)).
- `authorization:<Scheme>`, among what `as` may be ([ADR-0328](../../adr/plugin-outbound.md)): the request's header reads `authorization: <Scheme> <the secret>`, for a service that names a scheme of its own for a token, `authorization:Bot` say.
  The scheme is written as the plugin spells it, a letter, then letters, digits or `-`, 32 characters at the most, and the value as the setting keeps it.
  A scheme spelled otherwise is `plugin.invalid_args` before the request goes out, and so is `Basic`, however it is spelled: `basic` is what encodes the pair, and what knows the password alone to take it out of an answer.
  The header takes the place of an `authorization` the plugin set itself, as that of `bearer` and of `basic` does.
  The value is taken out of an answer as a bearer's is, which leaves the scheme standing before the mark; its hosts and its expiry hold as for any placement.
  A console of before this placement refuses it too, as a placement it does not know (`plugin.invalid_args`), with nothing sent: a plugin that places a secret so names, in its manifest's `console`, no console older than the one that brought it.
- `ctx.secrets`: for a keyed secret ([ADR-0111](../../adr/plugin-outbound.md)), `key` names the value, and without one they answer for the value it kept from before it was keyed; `keys(name)`, each key a keyed secret keeps with how its value stands, `{ key, set, setAt, expiresAt, source }`;
  `forget(name, key)`, the value under a key removed where what it stood for is gone, answering whether there was one; `move(name, key)`, the value kept from before the setting was keyed put under a key as it was sealed, for an upgrade, answering whether there was one, a new key past `max` refused (`plugin.too_many`) and the value left where it was;
  `sign(name, payload, algorithm)` and `verify(name, payload, signature, algorithm)` with `hmac-sha256`; a secret declared `use: "verify"` signs nothing and goes into no request, and a keyed one is used in requests alone; never the value.
  A request or a `sign` that uses a secret with no value to use is refused with `plugin.secret_unset`, and nothing is sent; `verify` answers `false`.
  `has` and `status` say whether a value is kept, so one sealed under a key this deployment no longer has is set to them and refused by the call: a plugin handles the call's refusal whatever they answered.
  One that names no secret setting of the manifest is the plugin's mistake, `plugin.invalid_args`.
