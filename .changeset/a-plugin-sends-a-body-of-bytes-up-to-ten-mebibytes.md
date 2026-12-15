---
"@skillcdn/console": patch
---

A plugin sends bytes through `ctx` as bytes, up to 10 MiB ([ADR-0284](https://github.com/skillcdn/console/blob/main/docs/adr/0284-a-call-on-ctx-carries-its-bytes-as-bytes-up-to-what-an-answer-may-be-and-its-host-writes-no-frame-over-the-bound.md)). Until now a call on `ctx` was measured as JSON, which spells a `Uint8Array` as up to twelve characters a byte. So a `ctx.fetch` body over about 340 KB was refused as `plugin.too_many`, a picture uploaded to a messaging service among it, and so was a payload of bytes of that size to `ctx.secrets.sign` or `verify`. Its bytes are now counted as bytes: up to `MAX_PLUGIN_OUTBOUND_BYTES`, 10 MiB, beside up to 4 MiB of JSON. A query's export file counts its bytes the same way, within the 4 MiB of an answer.

For a plugin's author:

- **Request body:** `ctx.fetch` takes a string, sent as UTF-8, or a `Uint8Array`, a `Buffer` among them. Past 10 MiB it is `plugin.too_many`, and a body of any other kind is `plugin.invalid_args`, before anything is sent.
- **Frame:** a call with a 10 MiB body has about a mebibyte left for its URL and headers. A longer call is refused as `plugin.too_many`, and the plugin's host stays up.
- **Nothing to change:** code that sent smaller bodies works as before.
