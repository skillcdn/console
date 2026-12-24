---
"@skillcdn/console": patch
---

The settings forms send what was changed on them and nothing else: a form left open while somebody else changed the workspace sent that person's change back as it was before, with whatever was saved, and a service so sent back woke every agent account to set itself up again. The workspace's own settings, its services and who keeps its skills are each held to the workspace the form opened on.
The messengers are sent as one list and a service with all its values, so what was changed there is laid on them as they stand when the form is saved: a messenger or an account name somebody else added meanwhile stays, and one they took away stays away.

A refusal of the console's is brought into view on these forms and where a page is written, which on a phone stood far above the button that was pressed.

On the services form:

- A messenger the form does not know is called by its name, and each service's fields are named for the service they are of, for whoever hears the page and does not see it.
- Taking a messenger off moves the focus to the next one's button, and never drops it.
- A service to sign in through is chosen among those people sign in through at this console, since it refuses any other. `WorkspaceServicesForm` takes them as `signIn`, and offers every kind the package knows without it.
- "Another" git host asks for its name, where it began as one called `other`; a name of blanks is said to be none, where it was left out without a word; and another name takes none of the values typed for the one before it.
- Where an agent's name at a service cannot be put together yet, the form says which of the workspace's names it waits for. A value that is not written as its service takes it is marked at its field, with why right under it.

For whoever builds on the package: `WorkspaceServicesForm` lays what was changed on the `workspace` it was given last, and hands `onSubmit` a patch that names nothing where somebody else made the same change meanwhile: there is nothing to send then, and the console refuses a patch that names nothing. `Callout` takes `intoView`, for a refusal said far from what was pressed, and the language packs hold `accountWaits` and `parameterHints.form` under `settings.services`.
