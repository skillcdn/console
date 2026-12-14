---
"@skillcdn/console": patch
---

A plugin names values of an answer it is never to read. `ctx.fetch(url, { withhold: ["$.credentials.verification_token"] })` takes five paths at most, each spelled as `seal` spells one. The console puts `"[withheld]"` where each value stood before the plugin reads the answer, takes a string among them out of the rest of the answer, headers and body, and keeps it nowhere. The answer's `withheld` says what became of each, by its path (`WithholdOutcome`): `withheld`, `not_a_string`, `absent`, or `not_json`, where the body is withheld whole. A path named as the value to `seal` too is refused before the request goes out. `createTestContext` does the same to the answer of the test's `fetch`, by the console's own code, so that a plugin's test proves its path names the value. From 0.7.0; a console of before hands the answer over whole, so a plugin that relies on it names `>=0.7.0` in its manifest's `console`.
