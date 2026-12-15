# ADR-0287: A picture's preview is drawn by the console in a thread of its own, within bounds read off its header

- Status: Accepted
- Date: 2026-12-15
- Amends [ADR-0263](0263-a-picture-handed-in-is-kept-without-what-is-written-beside-its-image-and-one-that-cannot-be-read-to-its-end-is-refused.md), which rejected drawing a picture again on the server: the kept file stays as it is, and a preview is drawn from it beside it.

## Context

A picture put on the board is kept as it was handed in, without what is written beside its image (ADR-0263). Wherever it is seen small, the whole file travels: a phone's photograph of three to six megabytes for a thumbnail ten lines of text high, on every page that lists it, and to a plugin that posts it to a messenger, which takes a few hundred kilobytes and a side of a couple of thousand pixels at most. An agent that looks at a picture through the command reads every byte of it into its context's budget.

ADR-0263 rejected drawing a picture again on the server as the largest attack surface the console could take on: a decoder reads bytes anyone who may hand a file in chose, and the decoders that are fast are written in C. The need is general, for the pages, the API, the command and the plugins alike, and it is met here without the risk that rejection named.

## Decision

1. **A preview is a picture drawn from a kept one at one of a few sizes.** The sizes are the longest side, `PREVIEW_EDGES`, 512, 1024, 1600 and 2048, each with a bound on its bytes, `previewBytesAtMost`, the size squared (256 KiB to 4 MiB). A preview is derived: it never replaces the kept file, and it is kept nowhere but in the memory of the process that drew it.
2. **Only a PNG or a JPEG is drawn from, told by its leading bytes**, never by its name or its media type. An animated PNG is drawn from its default image. A WebP, a GIF and anything else have no preview, until a decoder of theirs meets point 4.
3. **A picture is weighed by its header before a byte of its image is decoded.** Its width and height come from its header (`IHDR`, or the first frame `SOFn`), with what decoding it holds: a PNG's data inflated twice over and eight bytes a pixel, a JPEG's blocks of 64 samples at 700 bytes each and four bytes a pixel, and what writing the preview holds, sixteen bytes a pixel of the preview. Past 320 MiB of that, or a side past 16,384 pixels, it is too large. A phone's photograph of twelve million pixels fits; one of twenty-four does not, and its file is answered in its place.
4. **It is decoded by code that cannot overwrite memory**: `fast-png` and `jpeg-js`, written in JavaScript, whose mistakes are exceptions. A decoder is added to the one list of them (`KINDS` in `previews/draw.ts`) only if it is kept up, cannot overwrite memory (written in a language that cannot, or held in WebAssembly that imports nothing of the system), and is under a permissive license.
5. **Each decoder is held to the header's word.** A PNG's image data is inflated first by the console, no further than its header says it runs, and the decoder is handed the image's chunks alone: its colour profile, inflated by the decoder whole however far it runs, is read by the console within 1 MiB, and its words never. A JPEG's decoder is given the header's size and the work allowed as its own bounds. A decoded image of another size than its header said is thrown away.
6. **The preview is shrunk by the average of the pixels each of its pixels covers, turned as its camera said, and written again** with the picture's colour profile (a PNG's `iCCP`, `sRGB`, `gAMA` and `cHRM`, or a JPEG's `ICC_PROFILE` parts, put together and whole) and nothing else: no camera data, no words, no turn. A PNG is written as a PNG where it is within the bytes, else as a JPEG; a JPEG as a JPEG; a JPEG over white where the picture was clear; at a quality of 82, then 70, then 55, until it is within the bytes. A picture already a PNG or a JPEG, upright, still, within the size and the bytes, is its own preview, answered as it is kept.
7. **Drawing runs in one thread of its own**, a worker thread started with an empty environment and a heap of 192 MiB, one picture at a time, and never in a thread that answers requests. Sixteen pictures wait at most, four of them one asker's; past that the answer is busy. A picture drawn longer than fifteen seconds has its thread ended, and the next starts another. A thread that ends or fails under a picture is the picture's failure, and the process goes on. A thread with nothing to draw for a minute is ended. Shutdown ends it, and answers what waits as busy.
8. **What the thread answers is believed as far as its bytes say it**: a PNG or a JPEG of the size it says, upright, within the size and the bytes, or nothing.
9. **What was drawn is kept in memory, and what failed is remembered.** 32 MiB of previews, by the picture's hash and the size, the one used longest ago let go first; a picture that failed or ran out of time is not tried again for ten minutes, by its hash, a thousand of them at most. Two askers of the same preview at once wait for one drawing. None of it is in storage, and none of it makes an answer differ: another process answers the same.
10. **Whoever may read the file may read its preview, and is decided first.** Every address that serves a file finds it as the asker may see it before anything is read, queued or drawn:
    - the API takes `?preview=<size>` on the addresses of the board's files, a decision's, a page's, a signal's and a session's pictures, and answers the preview under its own kind, read off its bytes, `inline`, with `nosniff`, the policy that runs nothing and `x-preview: <size>`; where none is drawn, the file itself, with `x-preview: none` and `x-preview-reason` (`unsupported`, `too_large`, `busy`, `failed`); a size outside the list is `request.invalid`;
    - a plugin reads `ctx.console.decisions.file(decision, file, { preview })`, `{ contentType, width, height, bytes }`, and `null` where none is drawn; a size outside the list is `plugin.invalid_args`;
    - the command saves one with `console file <id> --preview <size>`;
    - the pages show a picture's thumbnail from its preview at 1024, and the picture itself when it is opened.

## Consequences

- A thumbnail of a phone's photograph is some 200 KB where it was its whole file, and a plugin hands a messenger a picture it takes.
- The api and the worker each hold a thread that may take what point 3 allows while it draws, one picture at a time, and its 32 MiB of previews. Measured on a developer's PC (Node 24, Windows), drawing to 1600:

  | Picture | File | Time in its thread | Peak beyond before | Preview |
  |---|---|---|---|---|
  | 2880×1800 PNG, a screen | 449 KB | 0.4 s (0.6 s with the thread started) | 62 MB (101 MB) | 1600×1000 PNG |
  | 2880×1800 PNG of noise | 15.6 MB | 0.9 s (1.0 s) | 83 MB (104 MB) | 1600×1000 JPEG, 1.6 MB |
  | 4032×3024 JPEG, sampled as a phone samples it | 3.3 MB | 1.0 s (1.3 s) | 217 MB (240 MB) | 1600×1200 JPEG, 203 KB |
  | 4032×3024 JPEG, every colour sampled at every pixel | 6.7 MB | 1.6 s | 407 MB | refused: reckoned 467 MiB |
  | 6000×4000 JPEG, sampled as a phone samples it | 6.6 MB | 1.8 s | 403 MB | refused: reckoned 506 MiB |

  The reckoning of point 3 is above every peak measured. The bounds are the console's constants, in `previews/previews.ts`; a deployment with more memory to give may raise them in a change.
- A file of a kind no preview is drawn of costs one read of its header, and its file is answered as before.
- Someone who may hand files in can keep the thread busy, at most fifteen seconds a picture and four pictures waiting: what others ask is answered with the file itself meanwhile, never with an error, and the picture that took too long is not drawn again for ten minutes.
- A plugin's preview and a page's are the same preview, drawn once.
- **Rejected:**
  - **sharp, and libvips under it**: LGPL-3.0-or-later, which the license check refuses, and C, whose mistakes overwrite memory.
  - **sharp's WebAssembly build** (`@img/sharp-wasm32` 0.35.6): it reaches the file system of the process itself, compiled with Emscripten's `NODERAWFS` (`fs.openSync`, `fs.readSync` in its glue code), so the sandbox WebAssembly would give is not there; its license is `Apache-2.0 AND LGPL-3.0-or-later AND MIT`, and it carries libwebp 1.6.0 and libvips 8.18.8 as C compiled.
  - **`@jsquash/webp` 1.5.0**, for a WebP's preview: its codec's Makefile pins libwebp at commit `d2e245ea9e959a5a79e1db0ed2085206947e98f2`, untouched since 2023-06-09 and built from a pin of 2021, before the fix of CVE-2023-4863, and its README says `Version: v1.0.2`. A WebP has no preview until a decoder meets point 4.
  - **Previews kept in storage beside the file**: a file taken away would leave its preview behind, and the store would hold a second copy of every picture for a size the pages may change.
  - **Drawing in the thread that answers requests**: a slow picture would hold every request behind it.
  - **A process of its own under the permission model**, as plugins are: the thread holds nothing of the console's to keep from it, with an empty environment and only the picture's bytes, and a process would cost a start for every picture after one that hung.
  - **Every kind a browser shows**, drawn by the browser: the pages would still load the whole file, and the API, the command and the plugins would have nothing.
