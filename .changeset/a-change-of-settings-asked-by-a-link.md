---
"@skillcdn/console": patch
---

An agent account that is told to change what is its supervisors' to say, who answers for its costs, how often messages reach it or where it runs, is answered by `console agent settings` with an address to send to one of them. It opens the account's settings with the change filled in, says what would change and that nothing is saved yet, and saves that with one press; opening it changes nothing, and to whoever may not change it, it says who may. Each member it names stands there with their login or handle beside the name. Where the settings say so already, the command says that, and gives no address.

`wake` and `costs` are changed one by one too: `--set costs=+kim,-@lee` puts one on the list and takes one off, and leaves the rest as it stands, also where somebody else changed it at the same moment.

In the package: `agentSettingsHref`, the `change` of the `agent` route, `SettingSaid` and `restCostMemberSchema`.
