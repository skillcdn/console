# ADR-0267: An outbound answer is no longer than an answer may be with its marks in it, and no value is looked for in a mark

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0266](0266-a-frame-holds-the-longest-answer-the-console-hands-a-plugin-whole-and-an-answer-over-it-is-refused-and-never-written.md) in where an outbound answer that grew is refused, which it left to the frame, and [ADR-0075](0075-a-secret-never-comes-back-to-a-plugin-and-sealing-fails-closed.md) in where a value taken out of an answer is looked for. The rest of both stands. The contract is in [specs/plugins.md](../specs/plugins.md), "The context", `ctx.fetch`.

## Context

The console takes values out of an outbound answer before the plugin reads it: a secret the request carried, a value it seals, a value the plugin names to withhold, each in every form it may come back in, with `"[withheld]"` where it stood (ADR-0075, [ADR-0079](0079-a-secret-is-taken-out-of-an-answer-in-the-encodings-a-service-sends-it-back-in.md), [ADR-0264](0264-a-plugin-names-values-of-an-answer-the-console-withholds-and-keeps-nowhere.md)). The mark is ten bytes. A value shorter than that makes the answer longer where it is taken out, by nine bytes a place for a value of one character, and a value is as short as the service that sends it, or the path that names it, makes it.

The answer was written again for each form in turn, and the next form was looked for in what the last had left, its marks among it. An answer of 10 MiB of one character, that character a value named, came to 100 MiB: built from two pieces for each place and joined, while the process did nothing else for seconds and held many times the answer. A second short value that is a letter of the mark was found in every mark of the first and multiplied it, and a mark that stood where a value was sealed was written over the same way. The frame's bound refused the result (ADR-0266), after it was built.

## Decision

1. **An outbound answer is no longer than an outbound answer may be once its marks stand in it.** The bound an answer is read under, 10 MiB, is the bound of what is handed over. An answer that its marks would make longer, or that is longer where its JSON was written again with them, is refused to the plugin as `plugin.too_many`, the code an answer over the bound is refused with as it is read. The line the console logs says the plugin, the host and the bound, never a value. What the request sealed stays sealed, as where a frame refuses an answer.
2. **Its length is counted before anything is written.** Each form is searched for once in the answer, the longest first. A place found is spoken for in one copy of the answer, which the next search reads, and the length follows as the places are found. The forms shorter than the mark come last, so from the first of them the length only grows, and the search stops at the mark that passes the bound. What fits is written once, into bytes of the length counted.
3. **No value is looked for in a mark.** A form is found in the answer as it came: not in a mark written for another form, and not in the words `"[sealed]"` and `"[withheld]"` where they stand in the answer, which is how a value's own place reads once it was sealed or withheld. A form longer than a mark's words that holds them is taken out whole, as before. The test context does the same to the answer of a test's `fetch`.

## Consequences

- An answer costs the console a search of it for each form and one writing, whatever a service put in it. Several short values make of an answer what each makes, and no more.
- A plugin that seals or withholds a value of a few characters out of a long answer is refused where the answer holds the value often. `plugin.too_many` says so, and a path is for a credential, not for a word (ADR-0264).
- An answer of between 10 and 11 MiB with its marks, which a frame holds, is refused where ADR-0266 handed it over. A plugin reads one number for an outbound answer.
- A value that is part of a mark's words, `seal` or `held`, stays in the marks. They are the console's words and say nothing of it.
- The headers of an answer are not counted. The reader of an answer takes them within a bound of its own, 16 KiB as Node reads them, and their marks make ten times that at most, which a frame holds.
- An answer's JSON written again with its marks is still built before it is measured. It is longer than it came by its numbers written out alone, some four times at most, and is refused after.
- **Rejected:** leaving it to the frame's bound (the console builds what it then refuses, at the cost above); withholding the body whole (a plugin would read an empty answer to a call that succeeded, where a refusal says what happened; a body is withheld whole only where nothing in it can be told apart, ADR-0075); a shorter mark, or one as long as the value (the mark is what a plugin reads and tests against, and a mark of the value's length says its length); a bound on how often a value may stand in an answer (a second number for what the length already says); searching the marks too (the multiplication this ends, for a value that says nothing where it is found in the console's own words).
