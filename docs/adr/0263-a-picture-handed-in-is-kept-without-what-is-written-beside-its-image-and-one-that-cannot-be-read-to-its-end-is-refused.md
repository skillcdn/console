# ADR-0263: A picture handed in is kept without what is written beside its image, and one that cannot be read to its end is refused

- Status: Accepted
- Date: 2026-12-14

## Context

A file handed in was kept as its bytes and handed back as its bytes. A picture a phone or a camera wrote carries more than its image: where it was taken, when, on what device, sometimes by whom, words an editor added, a smaller copy of the picture as it was before it was cropped, and on some phones a short film after its end. Whoever reads the picture's place on the board reads all of that with it: a picture in a notice every member reads shows every member where it was taken.

A plugin's page can take that out in the browser before it sends a picture, and one does. It cannot do so for what an agent sends: `--file` of the command uploads first and hands the plugin a handle, and a plugin's server never reads a file's bytes ([plugins.md](../specs/plugins.md)). The same holds for every file an agent hands in on a run, puts in a comment or on a decision, or attaches to a page: nothing stood between the bytes and the store. Guidance that told agents not to send a picture as its camera wrote it was all there was.

Two shapes were weighed: a plugin asks for it per argument (`arg.file` with an option), or the console does it for every picture it keeps. The first leaves every route that is not a plugin's as it was, and every new plugin to remember.

## Decision

1. **A picture handed in is kept without what is written in it beside the image.** A PNG, a JPEG, a GIF or a WebP, the four kinds the console shows in place, told by how the bytes begin and never by a name or a media type ([security.md](../architecture/security.md)). What goes: the camera's data (EXIF) and the editor's (XMP), the press's (IPTC), words and comments, the time of the last change, a smaller copy of the picture, what applications of their own wrote, and whatever follows the picture's end.
2. **What it takes to show the picture right stays:** the image, moving or still, byte for byte, nothing drawn again; its colour profile and what else says its colours; the density of its pixels; and how it is turned. The turn is the one thing kept of the camera's data: where the data says the picture is turned (an orientation of 2 to 8), a camera's data of that one entry is written in its place, for a JPEG, a WebP and a PNG alike, and none where the picture is upright or the data cannot be read.
3. **By a list of what is kept, never of what is dropped.** Each kind's layout names the parts that are the image; every other part goes, known or not. A new kind of data a camera starts to write is left out without a change here.
4. **A picture that cannot be read to its end is refused:** `file.unreadable_picture`, `400`, and nothing that came with it in the same request is kept. A file that begins as one of the four and is cut short, lacks its end, or has a part longer than the file cannot be taken apart, so what is beside its image cannot be told from the image. It is not kept as it is: that would keep exactly what this decision takes out, behind a file made to be unreadable.
5. **For every file a member hands in to the board's files:** on a run, in a comment, on a decision, on a page, as a project's mark, for a plugin's command, and with a tell or an interruption to an agent account. One function keeps a file there (`keepHandedIn`), it takes only bytes that went through the other (`keptBytesOf`), which the type holds, and a test fails on a file kept any other way. A person's upload on a page and an agent's with its token are the same request.
6. **What is said of a file is said of the bytes kept:** its size and its SHA-256, on the row, in the answer and in what a plugin is told of it. A file is counted against a project's or a plugin's bound as it was sent, before any byte is kept, and is never kept larger than it was sent. A picture kept once is kept the same again.
7. **Not the transcript.** A picture a session's runner hands in for the transcript is a record of what an agent's tools returned, on a shelf of its own with an age of its own ([ADR-0086](0086-a-session-leaves-a-transcript-that-is-kept-for-good.md)), read by the account's supervisors alone: it is kept as the runner sent it.
8. **No other kind of file.** A file of another kind is kept as it was sent, a picture of a kind the console does not show in place among them (HEIC, AVIF, TIFF), and so is a document that names its author. The four are the pictures a page shows to whoever opens it; the rest a reader must choose to save and open.

## Consequences

- A notice, a comment or a hand-in with a phone's picture no longer shows where it was taken, whoever sent it and through whichever plugin. A plugin does nothing for it and asks for nothing; one that cleaned pictures in the browser may keep doing so or stop.
- An agent that hands in a picture reads back a `size` and a `sha256` that are not those of the file on its disk. Nothing compared them; a program that will, compares with what the console answered.
- A truncated picture that a browser would still have drawn in part is refused, with a sentence that says to save it again. This is the cost of point 4, taken knowingly.
- The camera's data is gone for readers who wanted it: when and on what a picture was taken is said in words where it matters.
- No dependency is added: each kind is taken apart by its layout in one pass over its bytes, within the bound on a file (`MAX_FILE_BYTES`), with no image decoded.
- **Rejected:** an option on a plugin's file argument (covers plugins that ask, and no other route); drawing the picture again on the server (a decoder for four kinds as a dependency, pixels changed, an animation flattened, and the largest attack surface the console would have); keeping an unreadable picture as bytes of no kind, to be saved and never shown (it still hands the place and the device to whoever saves it); dropping the turn with the rest (a phone's picture would lie on its side).
