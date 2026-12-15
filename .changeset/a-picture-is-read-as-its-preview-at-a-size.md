---
"@skillcdn/console": patch
---

A picture's preview (ADR-0287) is read by the client, the command and the pages.

- **The client.** `readFilePreview` and `readDecisionFilePreview` read a file of the project or of a decision as its preview at a size, and say whether the console drew one or answered the file itself, and why; `previewUrl` gives a file's address for its preview.
- **The command.** `console file <id> --preview <size>` saves the preview, under the file's name with the preview's ending, and says when it saved the file itself instead.
- **The pages.** A picture's thumbnail shows its preview at 1024, and the picture itself opens large when pressed: a thumbnail of a phone's photograph is some 200 KB where it was the whole file.
