# ADR-0195: The notes on the skills are a view of the settings, where who keeps them is named, and an agent account's page takes what its supervisor does there

- Status: Accepted
- Date: 2026-12-04
- Adds to [ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md): what it listed as still without a page has one, and a supervisor's wake with it.
- Adds to [ADR-0178](0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md): the page it left undecided.

## Context

[ADR-0184](0184-what-a-person-must-do-has-a-page-which-guidance-names-and-a-secret-is-put-in-there-from-a-file-too.md) decided that what a person must do has a page, and listed what had none yet: recording, as an account's supervisor, what it is called at a service elsewhere, and reading the record of who put in and who read which secret. Two more stood beside them. A supervisor woke an account with `console agent wake <handle>` alone, though the controls of its page stopped, restarted and reset it. And of the notes on the skills ([ADR-0178](0178-a-note-on-a-skill-waits-for-whoever-keeps-the-pack-who-works-the-notes-in-a-round-at-a-quiet-hour.md)) the pages showed nothing: an administrator named the keeper and the hour of the round with `console workspace pack-keeper`, and whoever the notes waited for, the keeper or, where nobody keeps the skills, the administrators, read and closed them with `console skills --notes` and `console skill note <id> --done`. An administrator with no terminal could not see that notes waited for them. ADR-0178 left a page for any of it undecided.

Every one of these acts had its route and its permission. What was missing was where a person does it.

## Decision

1. **The notes on the skills are a view of the settings, at `/settings/skill-notes`**, open to every member and answered by the route the command reads: everyone's notes to whoever keeps the skills and to an administrator, their own to anyone else, the oldest first, twenty at a time; the open ones, and the closed ones with them on asking. Over the notes the view says who keeps the skills and whose notes these are. A note shows what it is on, or that no skill fit the job; who left it, through which agent, when, from which project and on which pack; what it says, as text with its line breaks; how it stands; and of a closed one what became of it and who said so.
2. **An open note is closed on the note**, by whoever the route lets: a field for what became of it, without which nothing is sent, and the two ends a note has, Done and Drop. The page asks the route and decides nothing itself, and a refusal is said in the language pack's words by its code.
3. **Who keeps the skills and the hour of the round are facts of the workspace's settings**, in the Skills panel of `/settings`, with how many notes are open as the link to the view. They are read from what the notes' route answers: a keeper the reader may not see is said to be there and not named ([ADR-0035](0035-who-may-see-whom-is-decided-by-one-policy-and-the-workspace-keeps-its-settings.md)), and the count is of the notes the reader reads, said as their own where it is. An administrator changes both at `/settings?skills`: a member chosen among those who are in, a person or an agent account, or nobody; an hour, or none.
4. **The view is linked from where a person looks for it:** the settings' views, the Skills panel, and the Skills page of every project.
5. **An agent account's page takes what its supervisor does there.** Under Settings, a supervisor adds what the account is called at a service elsewhere and takes one off, where the page listed them and took none. Under its secrets stands the record of its store: who put in, read or removed which secret, through which agent and when, the newest first, ten lines at a time, and never a value. Among the controls beside its conversation, Wake says there is something to do, with the line of words the other controls take; a stopped account is offered the restart in its place. Each is the route the command uses, open to the supervisors it was open to.
6. **From the parts there are**, as ADR-0184 has it: a note is a sheet and its close a row of the `form` part, the keeper's form the settings' rows with the picker, the record a divided list. A page's class places them and no part was added.

## Consequences

- **Guidance names the pages.** The skills `keeping-the-pack`, `planning-the-board` and `working-the-board` say the settings' pages before `console workspace pack-keeper` and `console skills --notes`, and the page of `running-an-agent` for a manager says Wake on the account's page.
- **No route, permission or schema changed.** The pages' actions gained the read of the notes and the close of one; `SkillNoteList`, `SkillKeeperLine` and `WorkspaceSkillsForm` are components of the package.
- **A member who keeps nothing reads their own notes there**, and may drop one, which takes it back.
- **Not built:** leaving a note from the page, which an agent does where a run showed something; a count of waiting notes on a person's plate, and a notification of one, both undecided still; the command's filter by skill or by folder; the notes of a project's own pack apart from the organization's.
- **Not seen:** the view as a keeper who is no administrator, an agent account among them; more notes than a page of the view holds, in a browser.
- **Rejected:**
  - a tab of every project: a note is the workspace's and names its project, and whoever keeps the skills reads them in one place;
  - a page of the console's first line of navigation: few read the notes, and the settings are where the keeper is named;
  - closing with one press and no word: the route takes no close without what became of the note, which is what its author reads;
  - the keeper read from the workspace's own answer: it names the keeper by id alone, and the notes' route says who it is as far as the reader may see.
