---
"@skillcdn/console": patch
---

Breaking: a language pack of your own moves with the pages: against 0.8.3 the English pack gained 795 words, lost 1 and takes 3 in another form.

Whoever hands `createConsole` a pack of their own adds what is gained, or a page throws or leaves a gap where it reads one; nothing reads what is lost. A group marked whole is new, with the number of its words. A pack typed as `Messages` is told each of these by the compiler, and the English pack, `en`, has them all to begin from.

**Gained**

- At the top: `kept` (whole, 56), `notices` (whole, 111), `prose` (whole, 1)
- `agents`: `place` (whole, 16)
- `agents.accounts`: `hosting` (whole, 8), `noLogin`
- `agents.accounts.form`: `place` (whole, 7), `nextCloud`
- `agents.page`: `cloud` (whole, 125), `move` (whole, 30)
- `agents.page.live`: `toolCalls` (whole, 2), `hidden`
- `agents.page.live.working`: `queued`
- `agents.page.live.lines`: `conversation_elsewhere`, `turn_waits`, `turn_goes_on`, `turn_goes_on_unseen`, `call_interrupted`, `pictures_refused`, `model_kept`, `session_kept`, `session_not_used`, `turn_unheard`, `report_cut`, `report_elsewhere`, `settings_changed`, `outcome_unknown`, `outcome_unknown_own`
- `agents.page.live.lines.ends_for`: `settings`
- `agents.page.live.lines.no_session`: `unset`, `environment`, `thread`, `refused`
- `agents.page.sessions`: `atConsole`
- `agents.page.settings`: `wakes` (whole, 28), `environments` (whole, 14), `signIn` (whole, 50), `runs` (whole, 83)
- `agents.page.settings.listens`: `writers`, `unknown`, `hows` (whole, 3)
- `agents.page.settings.listens.places`: `console`
- `agents.page.settings.record.action`: `said`
- `agents.page.settings.runner`: `atConsole`, `sourceNames` (whole, 1), `outside` (whole, 4)
- `agents.page.settings.runner.sourceReasons`: `signed_out`
- `agents.page.start`: `hosted` (whole, 2), `orHosted` (whole, 2)
- `agents.page.start.account`: `none`, `give`
- `agents.page.state`: `setting_up`, `notBegun`, `nextSteps` (whole, 2)
- `agents.page.tell`: `stopAway`
- `agents.page.turns`: `callsNotKnown`, `endsNotKnown`, `notKnownSeries`, `sizeNotKnown`
- `agents.page.turns.ends`: `unheard`
- `board`: `connect` (whole, 3)
- `common`: `removeSecretAsk`, `notKnown`, `unseenCharacter`, `pluginEnd` (whole, 4), `pluginEnded`, `administratorsWaiting`, `fields` (whole, 15), `notShown` (whole, 4), `press` (whole, 2), `uncover`, `cover`
- `decisions`: `cost` (whole, 2)
- `errors`: `connect.agent_account_only`, `decision.changed_meanwhile`, `decision.for_supervisors`, `decision.not_yours_to_relay`, `person.still_in`, `person.erase_now_forbidden`, `outsider.is_member`, `outsider.is_place`, `agent.too_many_writers`, `agent.setting_own`, `agent.setting_supervised`, `agent.settings_changed`, `agent.settings_too_large`, `agent.no_hosting`, `agent.no_move`, `agent.sign_in_not_begun`, `agent.sign_in_not_linked`, `agent.sign_in_unread`,
  `agent.environment_not_found`, `agent.too_many_environments`, `secret.in_words`, `agent.too_many_reports`, `wake.comes_again`, `agent.login_taken`, `agent.has_login`, `agent.no_login`, `request.limited`, `request.too_slow`, `invitation.label_invalid`, `invitation.label_taken`, `invitation.name_invalid`, `invitation.no_address`, `invitation.no_room`, `invitation.not_now`, `invitation.not_open`,
  `invitation.too_many`, `invitation.unknown`, `visitor.required`, `operator.required`, `sign_in.expired`, `workspace.administrator_refused`, `workspace.another_under_way`, `workspace.being_opened`, `workspace.bound_invalid`, `workspace.changed_meanwhile`, `workspace.closed`, `workspace.end_of_nothing`, `workspace.end_past`, `workspace.host_front`, `workspace.host_invalid`, `workspace.host_needed`, `workspace.host_taken`,
  `workspace.login_git_host_only`, `workspace.login_google_only`, `workspace.login_invalid`, `workspace.not_made`, `workspace.not_served`, `workspace.set_unknown`, `workspace.slug_invalid`, `workspace.slug_taken`, `workspace.suspended`, `workspace.too_many_agents`, `workspace.too_many_bytes`, `workspace.too_many_people`,
  `workspace.too_many_plugins`, `workspace.unavailable`
- `feed`: `operator`, `removedMember`
- `feed.event`: `erasureAsked`, `erasureCalledOff`, `decisionRelayed`, `personErased`, `agentSignInEnded`, `agentMove`, `boundNear`, `bounds` (whole, 5), `notesWaiting`, `pluginRecovered`, `pluginEnded`
- `feed.personField`: `settings`, `sign_in`, `environments`
- `home.notices`: `beyond`
- `notifications.kinds`: `added`, `joined`, `skills`
- `notifications.settings.groups`: `membership`, `skills`
- `notifications.settings.hints`: `membership`, `skills`
- `people`: `deactivatedKept`, `erase`, `erasedOn`, `callOffErasure`, `erasureCalledOff`, `eraseNow`, `eraseNowConfirm`, `eraseAsk` (whole, 10), `removed`, `anAgent`, `erased` (whole, 7)
- `plugins`: `reasons` (whole, 18)
- `projects.empty`: `titleMember`
- `settings`: `usage` (whole, 14)
- `settings.workspace`: `name`, `nameHint`, `nameNow`, `signInNote`, `signInNoteHint`, `signInLink`, `signInLinkHint`, `contact`, `contactHint`, `policyLink`, `policyLinkHint`, `lineNone`, `addressProblem`, `lineProblem` (whole, 2)
- `shell`: `workspaces`
- `signIn`: `kept`
- `signIn.failure`: `full`, `suspended`

**Lost**

- `errors`: `team.invalid_name`

**In another form**

- `agents.page.offers.own`: `(origin: string) => string`, where it was a text
- `agents.page.turns.atWork`: `(share: string | undefined) => string`, where it was `(share: string) => string`
- `agents.page.turns.day`: `(turns: number, idle: number, notKnown: number) => string`, where it was `(turns: number, idle: number) => string`
