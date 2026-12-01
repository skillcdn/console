---
"@skillcdn/console": patch
---

What a person must do in the console is done at a page, and what tells a person to do it names the page (ADR-0184). Many who use a console have no terminal, and wherever an agent told a person what to do it handed them a command: a supervisor asked for a `.env` was given `console agent secret <handle> <name> --file`. The page for it was there and nothing said so, and it took less than the command did.

- **A secret of an agent account takes a file on its page.** Under Settings, where a supervisor seeds one, and in the form a member offers one with, "Choose a file" takes the text of a file as the value, a `.env` of several lines among them, as `--file` does: whole but for the one newline it ends with, read in the browser and sent as the value, never as a file. The chosen file stands in the field's place by its name and size, and nothing of its text is shown. A file that is no text, one with nothing in it, and a text longer than a value may be (8,192 bytes) are each refused there with a sentence.
- **The day a value ends on is said on the page too**, beside the file's choice, as `--expires` says it. A value ends on no day unless one is chosen: "Value ends: Never" is what stands chosen, and the day's field is there once "On a day" is. The day is the value's own, a token made for a time say, and never the offer's, which waits its seven days.
- **One address for whoever has a secret**, `/agents/<handle>/settings`: a member who opens it and supervises the account not is shown the way to offer one, where the page said only that the view is its supervisors'.
- **Guidance names the page.** An account's onboarding, the console's first message to it, the setup guide and the guide of a GitLab service account say where a secret is put in by that address, where they named `console agent secret`; the skill `running-an-agent` says the page first and the command as the terminal's way.
- The form a supervisor seeds with holds a name to the store's rule as it is typed, lowercase and within 64 characters, as the form of an offer does.
- A language pack of your own gains `agents.page.secretFile` (`choose`, `remove`, `ends`, `endsNever`, `endsOnDay`, `expiresOn`, `tooLarge`, `notText`, `empty`, `unread`).
- `@skillcdn/console/api` exports what a file comes to as a value, for the command and the pages alike: `secretOfText`, `secretOfFile` with `SecretFileRefusal`, and `MAX_SECRET_FILE_BYTES`.
