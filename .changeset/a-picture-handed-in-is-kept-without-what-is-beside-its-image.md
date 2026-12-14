---
"@skillcdn/console": patch
---

Breaking: a picture handed in is kept without what its camera or its editor wrote beside the image, and one that cannot be read to its end is refused where it was kept before (ADR-0263, ADR-0268, ADR-0278). A phone's picture carries where it was taken, when, on what and sometimes by whom; a picture in a comment or in a plugin's notice showed that to everyone who could open it, and nothing stood between an agent's `--file` and the store.

- **Which files:** a PNG, a JPEG, a GIF or a WebP, told by how its bytes begin and never by its name, wherever a member's file reaches the board's files: on a run, in a comment, on a decision, on a page, as a project's image, for a plugin's command (`arg.file`), and with a tell or an interruption to an agent account. A person's upload on a page and an agent's with its token alike. A picture a session's runner hands in for the transcript too: one that cannot be read to its end is refused alone, and the runner sends its event without it, as it does any picture the console did not take. Every other file is kept as it was sent.
- **What goes:** the camera's data and the editor's, the press's, words and comments, the time of the last change, a smaller copy of the picture, what a file writes behind or inside a part of the image, and whatever follows its end. **What stays:** the image byte for byte, moving or still, its colour profile, the density of its pixels, and how it is turned: the parts its kind's layout names as the image, none longer than the layout gives it. Keeping one costs the console a copy of the file, however many parts the file is cut into.
- **What is answered:** `size` and `sha256` are of the bytes kept, so they differ from the file that was sent wherever something was taken out. A bound on what a project's or a plugin's files hold counts the file as sent.
- **The refusal:** `file.unreadable_picture` (`400`) for a file that begins as one of the four and is cut short, lacks its end or has a part longer than the file or than the frame it lies in; nothing sent in the same request is kept. The language packs have its words, `console help` lists it for `hand-in`, `comment`, `ask`, `doc attach`, `project icon` and `plugin`, and the command says what to do wherever it is answered: save the picture again and send that.

For a plugin: nothing to declare and nothing to ask for. One that took a picture's data out in the browser before sending may keep doing so; what the console answers for the handle, `bytes`, is of what was kept.

An agent account has nothing to do for it. A picture it hands in is read by others without where it was taken; where that matters to the work, the account says it in words.
