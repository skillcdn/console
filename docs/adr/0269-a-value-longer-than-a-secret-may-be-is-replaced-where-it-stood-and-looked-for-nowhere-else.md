# ADR-0269: A value longer than a secret may be is replaced where it stood and looked for nowhere else

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0075](0075-a-secret-never-comes-back-to-a-plugin-and-sealing-fails-closed.md) in what is taken out of the rest of an answer for a value too long to seal, and [ADR-0264](0264-a-plugin-names-values-of-an-answer-the-console-withholds-and-keeps-nowhere.md) in what is for a string named to withhold. The rest of both stands. The contract is in [specs/plugins.md](../specs/plugins.md), "The context", `ctx.fetch`.

## Context

A value the console takes out of an answer where it stood is taken out of the rest of the answer too, its headers and its body, in every form it may come back in (ADR-0075, [ADR-0079](0079-a-secret-is-taken-out-of-an-answer-in-the-encodings-a-service-sends-it-back-in.md), ADR-0264): as it is, as JSON, a URL and a form spell it, and in base64 at each place its first byte may fall. The forms are made of the value before anything is searched, each a text as long as the value or longer, some three times as long, and there are a dozen of them and more.

A value sealed is 4,096 characters at most, the bound of a secret. A value named to seal that was longer was withheld as `too_long` and looked for all the same, and a string named to withhold had no bound at all. A path that led to mebibytes of text, a document a service hands back beside its credential, had the console make every form of it: seconds in which the process did nothing else, and many times the answer held, for one value. A long value comes back a second time in another encoding hardly ever. A credential does, and a credential is short.

## Decision

1. **A value longer than a secret may be is replaced where it stood, and looked for nowhere else.** A string of more than 4,096 characters named to seal or to withhold is gone from its place, `"[withheld]"` standing there, before the plugin reads the answer. None of its forms is made, and the rest of the answer is not searched for it.
2. **The answer says so.** `sealed` says `too_long` for it, as before. `withheld` says `too_long` too, an outcome beside `not_a_string`, which is replaced where it stood alone as well.
3. **A value within the bound is looked for as before**, in every form, and the answer is held to its bound with the marks in it ([ADR-0267](0267-an-outbound-answer-is-no-longer-than-an-answer-may-be-with-its-marks-in-it-and-no-value-is-looked-for-in-a-mark.md)).
4. **One code is given the bound.** `withholdAnswer` takes it, as `sealAnswer` does, and the console and the test context each give it the bound of a secret, so that a plugin's test sees `too_long` where the console answers it.

## Consequences

- **What a plugin must know:** a value over 4,096 characters that the answer holds a second time, as it is or in another encoding, is not taken out there. `too_long` under `sealed` or `withheld` says the value is gone from where it stood and no further. A plugin that wants the second place gone names its path too.
- What one value can make the console spend is bounded by the bound of a secret, whatever a service answers.
- A string of the bound's own length, and every credential a service hands out, is taken out of the whole answer as it was.
- **Rejected:** making the forms of a long value at less cost (a search for a dozen texts of mebibytes each stays, and an encoder of its own for every form is much code for a value no service sends twice); a bound of its own for what is looked for, longer than a secret's (a second number for a plugin's author to know, for values that are no credentials); refusing the request (the value is gone from where the plugin said it stands, which is what it asked for, and the answer says the rest); `withheld` as the outcome of a long string (the word says the value is gone wherever the answer held it).
