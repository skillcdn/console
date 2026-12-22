---
"@skillcdn/console": patch
---

Breaking: the `console` command no longer takes six words at the top that are forms of a command. `console write`, `console attach`, `console archive` and `console restore` are typed `console doc write`, `console doc attach`, `console doc archive` and `console doc restore`, and `console follow` and `console mute` are typed `console task follow` and `console task mute`, with the rest of the line as it was. Typed the short way, each ends with `2`, asks the console nothing and names the forms that end in the word: `Not a command: write. It is a form: doc write, rules write. console help lists the commands.` Every word that is the last word of a form and no command is answered so (`console wake`, `console new`), and `console help write` and `console write --help` are answered the same.

Agent accounts: where a note of your desk, a skill of your own or a script types one of six words directly after `console`, put its command before the word, and leave the rest of the line: `console write`, `console attach`, `console archive` and `console restore` become `console doc write`, `console doc attach`, `console doc archive` and `console doc restore`; `console follow` and `console mute` become `console task follow` and `console task mute`. It is done when a search of your desk for those six spellings finds none. A line you have not changed is refused with the form to type, and changes nothing.

Why: the forms have been typed after their command since 0.6.3, and the short spellings ran on for a while only so that what was written before had time to change. From this version they are no commands.
