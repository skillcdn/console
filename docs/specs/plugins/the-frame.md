# The frame

A page of [the specification of plugins](../plugins.md), whose words it uses.

`GET /api/v1/plugins/<key>/frame?page=<key>` (or `widget=<key>`), with `&project=<key>` on a project, answers a document the console writes, with no session needed and nothing a session would add:

```html
<!doctype html>
<html lang="en" data-console="<origin>" data-plugin="<key>" data-page="<key>">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="stylesheet" href="<origin>/api/v1/plugin-runtime/fonts.css">
  <link rel="stylesheet" href="<origin>/api/v1/plugin-runtime/console.css">
  <link rel="stylesheet" href="<origin>/api/v1/plugins/<key>/web/<version>/index.css">
</head>
<body><div id="root"></div><script type="module" src="<origin>/api/v1/plugins/<key>/web/<version>/index.js"></script></body>
</html>
```

with the headers `content-security-policy: default-src 'none'; script-src <origin>/api/v1/plugins/<key>/web/<version>/; style-src <origin>/api/v1/plugins/<key>/web/ <origin>/api/v1/plugin-runtime/; img-src <origin>/api/v1/plugins/<key>/web/ data: blob:;
font-src <origin>/api/v1/plugins/<key>/web/ <origin>/api/v1/plugin-runtime/; connect-src 'none'; frame-ancestors <origin>; base-uri 'none'; form-action 'none'; sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox`,
`referrer-policy: no-referrer`, `x-content-type-options: nosniff` and `cache-control: no-store`.
`<origin>` is the origin of the page that embeds the frame, read from the request's `referer`: `PUBLIC_URL`'s, or the loopback a person's own console is served on by `console serve` ([ADR-0014](../../adr/cli.md)); any other, or none, is not found.
A plugin that is not enabled, or a page or a widget it does not declare, is answered 404 with a blank document under `default-src 'none'; script-src 'sha256-<its one script>'; frame-ancestors <origin>; base-uri 'none'; form-action 'none'; sandbox allow-scripts`, whose one script tells the page `unavailable`, so that a frame never shows an answer meant for a program.
The console's page embeds the frame as `<iframe sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox" referrerpolicy="origin" src=...>`, a page's with `scrolling="no"` as well (below).
The document's origin is opaque: no cookie travels, the API is out of reach, and its scripts are the bundle's alone.
`allow-forms` is there so that a page's form fires its `submit` event, which a browser drops with the submission otherwise; `form-action 'none'` keeps a submission from going anywhere, so a page handles the event itself and speaks over the bridge.
`allow-popups` and `allow-popups-to-escape-sandbox` are there so that a link a person presses opens in a new tab:
the browser lets the frame open a window for a press in it alone, one a press, and the window is a page as any, out of the sandbox, with no opener and no referrer as `frame.open` opens it ([ADR-0078](../../adr/plugin-frames.md));
the console's page admits no frame but its own under `frame-src 'self'`, so a window a plugin opened with an opener could send the frame nowhere.
The headers are proven by an integration test, and a browser is seen to enforce them by `pnpm test:browser`, a real Chromium against the console listening on this machine, apart from `pnpm check` (`apps/console/src/http/plugin-frame.browser.test.ts`).
The files of the bundle, `GET .../web/<version>/<path>`, are served from the package's `web` directory with `cache-control: public, max-age=31536000, immutable` (`no-store` on the preview console of `pnpm dev:plugins`, where a plugin is rebuilt under one version and a browser that kept a build would run it against a server that answers something else),
`cross-origin-resource-policy: cross-origin` and `access-control-allow-origin: *`, since the frame's origin is not the console's and a module script, as a font, is fetched with CORS; the console's stylesheet for frames carries the same two.
A script of the bundle is served one line longer than it was built, by the line that takes WebRTC out ([Security model](security-and-limits.md#security-model)), unless the plugin holds `outbound:webrtc`: a source map is a line out, and an `integrity` attribute of the plugin's own does not match ([ADR-0064](../../adr/plugin-frames.md)).
The document links `fonts.css` before the stylesheet: the `@font-face` rules of the console's own build, their files served at `GET /api/v1/plugin-runtime/assets/<file>`, fonts alone, so that a frame reads in the console's faces; empty where the server has no build.
In a frame document the stylesheet paints no background and lets the document be as tall as its content (`html[data-console]`), so that the box the console draws shows through and the frame shrinks as well as grows.
A page's frame never scrolls itself: it is as tall as its page, the console's page scrolls it, and the console embeds it with `scrolling="no"`, which the HTML standard has a browser keep from scrolling whatever the document's `overflow`, so that a wheel over a page moves the console's page,
also where the frame is a fraction of a pixel shorter than its page or its height has yet to catch up with a page that grew (Firefox scrolls a frame by that much and holds the wheel to it); a page at the most a frame grows to, 20,000 pixels, scrolls the rest of itself inside, and a widget's frame is as its document has it.
Until the page has drawn, the console shows a spinner in the frame's place and the frame not at all: until the page grows past the height it had before it drew anything, which its first `resize` says, or five seconds after the frame loaded or said `ready`, whichever is first, so that a page that draws nothing is shown as it is.
A dialog or a popover a plugin's page opens stays within its frame ([ADR-0054](../../adr/plugin-frames.md)).
A bundle holds no secret, since anyone may fetch it.
The console's own pages gain `frame-src 'self'` in their policy and nothing else.
