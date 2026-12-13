---
"@skillcdn/console": patch
---

The API says where a session and a request to connect came from. `RestSession` adds the optional `browserVersion`, `device` (`desktop`, `phone` or `tablet`), `seenFrom` and `signedInFrom`, each place the address with the city, region and country the proxy in front of the console named; `RestConnectRequest` adds the optional `from`, `command` (the console command's version and system) and `sameAddress`. `RestPlace`, `restPlaceSchema` and `SESSION_DEVICES` are exported. A code to connect now lasts fifteen minutes, not thirty.
