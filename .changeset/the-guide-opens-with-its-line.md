---
"@skillcdn/console": patch
---

Breaking: the guide of an agent account's setup opens with the line said on the agent's machine, in a section of its own, `line`, and a step carries no line any more: `SetupGuideSection.line` holds it, and `SetupGuideStep.line` is gone.
After it stands what has to be there, whoever makes it, and no messenger among it: an agent account comes to its messengers itself, signs up there itself, and asks for what stops it, as the console's first message to it now says.
It names the account by its handle alone, and `SetupGuideView` says its name and its title beside it.
`SetupGuideView` folds what the agents do themselves, and `console agent setup` prints the guide without the line it was run from.
