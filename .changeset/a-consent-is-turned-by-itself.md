---
"@skillcdn/console": patch
---

What a plugin may do and can go without is turned on or off one at a time on its settings page, laid on what the plugin holds at that moment.
Before, each press sent the whole list as the page had read it, so of two administrators at one plugin the later gave back what the other had just taken away, or took away what they had given.

`PATCH /api/v1/plugins/<key>/consent` takes `{ "optional": { "<capability>": true } }`, or `false`, beside the whole list as `consent`, which it takes as before and `console plugin <key> capabilities --consent` still sends; one request names one of the two.
What a plugin requires cannot be taken away either way, and the event tells all the plugin holds from then on.
For whoever builds on the package: `updateConsent` of a plugin's client takes such a record as well as a list.
