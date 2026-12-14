---
"@skillcdn/console": patch
---

A plugin answers a decision for a person in the person's own words. `ctx.console.decisions.answer(id, { own }, { for })` takes `own` beside `optionKey` and `option`, one of the three: one line within `MAX_OPTION_LABEL_LENGTH`, held as `POST .../decisions/<id>/answer` holds it. The words become one more option of the decision, marked as the person's and chosen, and `console:decision.answered` names them as `option` with no `optionKey`, as it does for an answer typed on the pages. `DecisionAnswer` of `@skillcdn/console/plugin` has the field. A console before 0.7.0 refuses such an answer as naming no option (`plugin.invalid_args`), so a plugin that offers it names 0.7.0 as the oldest console it runs on.
