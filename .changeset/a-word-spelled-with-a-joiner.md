---
"@skillcdn/console": patch
---

Words of Persian, Hindi, Marathi, Bengali, Malayalam, Kannada, Telugu, Sinhala and the other languages that are spelled with U+200C or U+200D are taken, in a title, a name, a label and a status as well as in a text.
The console refused the whole of what was written for one before.
A joiner is taken where such a word has one, beside a virama or a letter of a script whose letters join, a word of English, of code or in quotes with its Persian ending among them; between letters of English it is refused by its name and its place as before.
So is U+200B taken beside a letter, a digit or a sign of Thai, Lao, Khmer or Burmese, which are written with no space between words: the space bar of a keyboard of Khmer writes it, and a title, a date or a whole sentence typed there was refused.
Where one of them was typed twice, one is kept.
Mongolian's U+180E is taken between two of its letters.
A handle, a key, an address, a path and a file's name take none.
In what a messenger brings an agent account such words stay as they were written.

A text past its bound is refused for its length alone, and is not looked through for more: a few hundred thousand joiners held the console up for seconds.

In `@skillcdn/console/api` the rule is asked by what a text is, `key`, `line` or `text` (`TextKind`): `takenText("line")`, `textProblem(value, "text")`.

Breaking: `hasForbiddenCodePoint` of `@skillcdn/console/api` takes that word as its second argument, where it took whether a text has several lines: `"text"` for `true`, and `"line"` for a title or a name; left out, it is `"key"`, which takes the least.
