# ADR-0264: A plugin names values of an answer the console withholds and keeps nowhere

- Status: Accepted; a string longer than a secret may be is replaced where it stood and looked for nowhere else, `too_long` among the outcomes, and `withholdAnswer` is given the bound, under [ADR-0269](0269-a-value-longer-than-a-secret-may-be-is-replaced-where-it-stood-and-looked-for-nowhere-else.md)
- Date: 2026-12-14
- Amends [ADR-0070](0070-a-secret-is-sealed-by-the-console-from-an-answer-and-goes-where-its-setting-says.md) and [ADR-0075](0075-a-secret-never-comes-back-to-a-plugin-and-sealing-fails-closed.md), under which what a plugin names of an answer is sealed as a secret setting, or withheld where it cannot be sealed: a value may now be named to be withheld alone, with no setting to seal it as. The contract is in [specs/plugins.md](../specs/plugins.md).

## Context

A plugin never reads a secret. The console puts one into a request, and takes one out of an answer where the plugin names it in `seal`, the answer saying `"[sealed]"` in its place (ADR-0070, ADR-0075). `seal` names a secret setting, so it covers the values the plugin will use again: a token, a signing secret.

A service hands out more than a plugin uses. The answer that makes an app at a service carries, beside the signing secret the plugin seals, a client secret and a verification token it has no use for; an exchange answers with a refresh token a plugin that never refreshes does not want. Each is a credential all the same, and the plugin read it: the answer crossed into the plugin's thread whole but for what was sealed, and from there one careless line puts it in a log, a record or an event.

Neither way of keeping it out was right. Declaring a secret setting for a value nobody will use keeps a credential the organization then has to guard, shows an administrator a setting that means nothing, and spends one of the five seals of a request. Leaving it be trusts every plugin to drop what it read.

## Decision

`ctx.fetch` takes `withhold`: five paths at most into the answer's JSON, each spelled as `seal` spells one (`$.credentials.verification_token`, `$.items.0.token`).

- **Taken out before the plugin reads the answer, and kept nowhere.** `"[withheld]"` stands where each value stood. The value is sealed as nothing, stored in no table and written to no log: the console's line of the request says the paths and what became of each, never a value.
- **Out of the rest of the answer too.** A string withheld is taken out of the answer's headers and the rest of its body in every form the console knows a value to come back in ([ADR-0079](0079-a-secret-is-taken-out-of-an-answer-in-the-encodings-a-service-sends-it-back-in.md)), as a value sealed is. A value that is no string, an object or a number, is replaced where it stood and looked for nowhere else: there is no one text to look for, and a string inside an object may be as short and as common as an id, which cannot be taken out of a body without breaking it. A plugin that wants the strings inside gone names each.
- **Failing closed, in the words of `seal`.** The answer's `withheld` says what became of each value, by its path: `withheld`; `not_a_string`, replaced where it stood alone; `absent`, nothing at the path (no such key, `null` or an empty string), nothing taken out, so that a service's error stays readable; `not_json`, an answer that is no JSON object or array, whose body is withheld whole, since nothing in it can be told apart from the values named.
- **After what the same request seals.** The console reads what `seal` names first, a seal's `key` and `expiresIn` among it, then withholds: a value may be read by the console for a seal and never by the plugin. A path named as the value to seal and to withhold is refused with `plugin.invalid_args` before the request goes out, as a path spelled otherwise or a sixth is. A value is sealed or withheld, and a request with a side elsewhere is not made for a contradiction found after it.
- **One code, the console's and the test context's.** The paths are read and the values replaced by `validateWithhold` and `withholdAnswer` of `@skillcdn/console/plugin`. The console calls them, and `createTestContext` calls them on the answer the test's `fetch` gives, so that a plugin's own test proves its path names the value. The test context takes a string out of the rest of the answer as it stands and as JSON spells it; the other encodings are the console's to take out. The grammar of a path, and reading and marking one, moved there from the console, so that `seal` and `withhold` spell a path by one rule.

## Consequences

- A plugin that makes an app at a service, or exchanges a code, names what it will not use and holds no credential it has no use for. No setting is declared for it and no capability asked: withholding only narrows what `outbound:<host>` already lets the plugin read.
- `withhold` is the plugin's own care, not a guard against the plugin: a value a plugin does not name it reads, as before. What a plugin must never read whatever it names is a secret setting, which the console alone puts in and takes out.
- A short or common string withheld is taken out wherever the bytes of the answer hold it, the name of a key among it, as a sealed one is. A path is for a credential, not for a word.
- A console of before 0.7.0 does not know `withhold` and hands the answer over whole. A plugin that relies on it names `>=0.7.0` in its manifest's `console`.
- **Rejected:** a secret setting declared to be discarded (a declaration, a row of settings and an administrator's eye for a value that is kept nowhere); withholding every field whose name reads like a credential's (a guess that is wrong both ways, and an answer the plugin's author cannot predict); taking the strings inside a withheld object out of the rest of the answer (it breaks the body for a word as short as an id); letting one path be sealed and withheld, the seal winning (two readings of one line, where a refusal is read once).
