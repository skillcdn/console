# ADR-0254: `fill_secret` types a value of one line by keys whatever its length, a long one in two parts

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0207](0207-a-secret-goes-between-an-agent-accounts-store-and-a-page-through-a-relay-before-its-browser-and-is-in-nothing-the-agent-reads.md), point 2, where the relay has the program's own tool type a value: a value of one line and a hundred characters or more is typed by two of the program's tools. The contract is in [specs/runner.md](../specs/runner.md#the-relay-before-the-browser).

## Context

The relay had the program's `fill` type every value, and the specification said that the program types by keys. Read in the program's source, `chrome-devtools-mcp` 0.23.0 and 1.16.0, it does so only for a value of under a hundred characters: it empties the field by a script, gives it the focus and types. A value of a hundred characters or more it sets by a script, with the events of an input and of a change and no key, and its tool takes no word that moves the bound.

A field that a page's framework manages keeps its value in the framework, which learns of a change from what is typed. A value set by a script stands in the field and may be missing from what the form sends: a token of a hundred characters or more, which several services hand out, filled into another service's settings. ADR-0207 had rejected typing by a script for that reason, and for a long value the program did it all the same.

## Decision

1. **A value of one line is typed by keys, whatever its length.** One of under a hundred characters goes by the program's `fill`, as before. A longer one goes in two parts: its first fifty characters by `fill`, which empties the field, gives it the focus and types, and the rest by the program's `type_text`, whose keys go wherever the focus is.
2. **Between the two parts the field's page is asked whether the keys would still reach the field, and after them whether they did.** The first by a script in the element's own frame, for a word made for that one question, handed back only where the page is still the secret's host and the field still holds the focus. Keys the program typed are not keys the field took, since a page may move the focus in the middle of them and the program answers that it typed all the same: so the page is asked once more after the rest, the same way, whether it is still that host and the field holds as many characters as the value has. How many it holds is all the script reads of the field, never what they are; an element with no value of its own to count, one a page made editable, is asked whether it still holds the focus. Nothing of the product's goes to the program meanwhile, as during every call of the two tools, and the program has ten milliseconds more to answer for each character its keys type, as it gives itself.
3. **Where the rest did not go in, the field is emptied of the first part, and the answer says which of three things is so.** The field lost the focus before the keys, or the keys stopped: nothing more is typed, the relay has `fill` empty the field, and the agent takes a snapshot and fills again. Or the rest was typed and the field was not seen to hold the whole, because it lost the focus in the middle of the keys or takes fewer characters than the value has: the relay has `fill` empty the field all the same, what was typed outside it went wherever the focus went and may stand elsewhere on the page, and the agent reloads the page before it looks at it and fills again, and leaves a field that does the same twice. Or the program answered no more, and is not waited for a second time: a part of the secret may stand in the field, and the agent leaves the page or fills again, which empties the field first, before it looks at it.
4. **A part is a value too.** Each is taken out of what the program answers afterwards as the whole is, and what the program says of its keys, which is what they typed, is in no answer of the relay's. So is the end of the value from where a field came short of it, where the field said how much it holds: that is what went elsewhere when the focus left the field once, and it is taken out from then on, where it is six characters or more.
5. **A value of several lines is typed as before.** To keys the end of a line is the key that sends a form. One of a hundred characters or more goes whole by `fill`, set by a script as the program sets it; a shorter one is typed, each end of a line as that key.
6. **A program with no `type_text` is asked for nothing where a value needs it:** the tool answers with the line that installs the program's latest, and the field is left as it was.
7. **The specification and the skill say what happens:** that a field is emptied by a script before it is typed into, which values are typed and which are set, and what an agent does where a field did not take the whole.

## Consequences

- A long token goes into a field a framework manages as a short one does. It costs three calls more of the program, and the time its keys take: a secret is at most 8,192 bytes.
- A field that gives the focus up once it holds the whole value has the whole value, and is answered as typed: what is asked after the keys is how much the field holds, not where the focus is. A field that takes fewer characters than a long secret has is refused, where a shorter value typed by `fill` alone is not asked.
- What went elsewhere when the focus left a field and came back cannot be told from a count, and is taken out of nothing: the answer says to reload the page before it is looked at, whichever way the keys went.
- What ADR-0226 says of a frame holds for every value of one line now: the keys go wherever the focus is. The question between the two parts is asked of the element's own frame, which proved its host; whether that frame still holds the page's focus is not a thing its script can say, as it could not within one call of `fill` either.
- The bound is the program's and is read nowhere but in its source: the first part is fifty characters, so that it stays under a bound the program lowers a good way. One raised would cost nothing.
- Seen run against a program that is played, which fills and types as the source read does. Not seen run before the program itself, nor taken by a field a framework manages.
- **Rejected:**
  - correcting the sentence alone, and leaving a long value to the script: true, and the field that most needs the keys would go without them;
  - a script of the relay's that sets the value in a way a framework notices: the value would stand in a script's text, and each framework notices another way (ADR-0207);
  - one key a call, by `press_key`: a call a character, and each named in what the program answers;
  - a click on the field and the whole value by `type_text`: a click does on a page whatever a click does there, and `fill` is what finds that the element is a field and empties it;
  - several lines by keys into a field of several lines: which field takes the end of a line as text is the page's to know, and a form sent in the middle of a secret is worse than a value set by a script.
