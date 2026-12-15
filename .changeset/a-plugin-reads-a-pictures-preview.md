---
"@skillcdn/console": patch
---

A picture put on the board can now be read as a preview the console draws: a PNG or a JPEG no longer on its longer side than 512, 1024, 1600 or 2048 pixels (`PREVIEW_EDGES`), within `previewBytesAtMost` of that size, upright, with the picture's colour profile and nothing else written beside its image (ADR-0287). The kept file is unchanged.

- **Plugins.** `ctx.console.decisions.file(decisionId, fileId, { preview: 1024 })` answers `{ contentType, width, height, bytes }`, a `PicturePreview`, for a message or a page that shows the picture; `null` where the decision's file is out of reach, as before, and where no preview is drawn: a file that is not a PNG or a JPEG by its bytes (a WebP, a GIF), one too large to draw, or a console drawing too many others just now. A size outside the list is `plugin.invalid_args`. `PREVIEW_EDGES`, `isPreviewEdge` and `previewBytesAtMost` are exported from `@skillcdn/console/plugin` and `@skillcdn/console/api`. A console before this one answers the file itself.
- **The API.** Every address that serves a file takes `?preview=<size>` and answers the preview under its own `content-type`, with `x-preview: <size>`; where none is drawn, the file itself with `x-preview: none` and `x-preview-reason` (`unsupported`, `too_large`, `busy` or `failed`). A size outside the list is `request.invalid`.
