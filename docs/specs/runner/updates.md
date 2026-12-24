# Updates of the command and of the product

A page of [the runner's specification](../runner.md), beside [A session's life](a-sessions-life.md).

## A newer command is taken, or installed

- **The runner takes an update of its command by itself** ([ADR-0101](../../adr/runner.md)).
  At every heartbeat it reads the version of the package it runs from, as the package's manifest on the machine says it now.
  Another version than its own, seen twice, a heartbeat's interval apart, is an update; a manifest that does not read says nothing, and two looks a moment apart, as when the agent's state changes, are one.
  From then on nothing more is handed to the product, the turn under way ends in its own time, the open session ends as `restarted`, with a status that says why, and the runner ends with exit code `0`.
  A supervisor's `interrupt` still stops the turn under way meanwhile; its words are not handed over, and reach the runner started after, as everything sent meanwhile does.
  The service starts it again, as after any end, on the new command; the next signal begins a session that goes on with the conversation, and what was sent meanwhile is sent again from the console's record.
  A runner started by hand ends the same way, says so, and is started again by hand.
  The runner starts no process in its own place.
  How the versions go together, and what moves each in a deployment, is [versions.md](../versions.md).
- **Where it knows how, the runner installs a newer command itself** ([ADR-0220](../../adr/runner.md)).
  Where the console's answers name a version of three numbers newer than its own, refused as too old or not, at work or at rest, the runner installs it with the package manager that installed its command, for the machine or in a project (`npm install -g @skillcdn/console@0.6.7`,
  `pnpm add -g`, `yarn global add`, `bun add -g`, or the project's own form, in the directory the package is installed in), with no shell, and on Windows through the system's interpreter, told to look for the manager nowhere but where programs are.
  It says so on its output (`the console runs 0.6.7, and this runner runs from 0.6.6: the runner installs 0.6.7 itself, the way its command was installed`), signals and heartbeats go on meanwhile, nothing of what the manager prints is kept, and an agent at rest is not woken for it.
  Where the install ended well and the package it runs from is that version now, the runner takes the update as above; where it failed, did not end within ten minutes, or left the package as it was, the runner says why on its output (`the runner could not install 0.6.7 of its command: npm ended in 243`), and the agent is told as below, with why.
  A version it could not install is tried again after a day, or at once where the console names another; a runner started again tries once more.
  A runner that ends while its install is under way, told to stop say, lets it end: a package manager puts the old command aside before the new one is there.
  That is for as long as what keeps the runner gives it ([The service](the-service.md)): systemd ninety seconds, launchd twenty, after which each kills the runner; on Windows nothing ends it but the next start of its task, which ends a runner left behind with what that started.
  The command says that the install goes on, ends once it did, and says how; a runner that follows in the same process, for a changed `runner.json`, begins no second one beside it.
  A command run from a checkout or fetched for the moment, or whose install is not known, installs nothing itself.
- A runner the console refuses as too old (`client.outdated`) that does not install the console's version itself, or could not, says so on its own output, with the command that installs the console's version the way this command was installed, and, once, to its agent in the open session, with that command, and with `The runner could not install it itself: npm ended in 243.` where it tried:
  the agent installs it, and the runner takes the update as above.
  That message is a turn of the agent's as any other is, so the update is taken when the agent is done with it and never while the install runs.
  The command names the console's version where the console said one that is a version, and `latest` otherwise.
  Where the agent cannot, it tells whom it reports to.
  The runner keeps trying meanwhile.
  What the open session does is on its record all the while, its end for the update too: the console takes that of a runner it refuses ([ADR-0025](../../adr/cli.md)), and nothing is kept on the machine for it.

## The agent is told of a newer command

- **A runner tells its agent of a newer command, once for a version of the console** ([ADR-0182](../../adr/runner.md)).
  Every answer of the console says its version; where that is newer than the command the runner runs from and the console still takes this one, the runner tells its agent so, under the runner's header:
  `A newer command exists: the console runs 0.6.4, and this runner runs from 0.6.3. Nothing is refused meanwhile. Update it once what you are at allows: npm install -g @skillcdn/console@0.6.4`, then that the runner sees the update and is started again with it by itself, and whom to tell where the agent cannot.
  It is said only where the runner does not install that version itself, or could not, as above ([ADR-0220](../../adr/runner.md)), and where it could not the runner's version is followed by why:
  `and this runner runs from 0.6.3 and could not install it itself: npm ended in 243.` An agent at work is told with the next message it is handed, ahead of the signals, and nothing is said into its turn.
  An agent at rest is woken for it ([ADR-0204](../../adr/runner.md)):
  the runner hands it the word as a message of its own, which says `and you were woken for this alone` in the place of `once what you are at allows`, begins a turn as any message does, and leaves a line on the session's record that the runner woke the agent and for which version; no signal is raised at the console for it.
  An agent rests where no turn is under way and nothing goes on in its session, nothing that wakes waits to be handed to it, no supervisor stopped it, no usage limit and no cool-down holds it, and the runner is about to end its session for nothing; the runner looks with every heartbeat.
  A wake whose session could not be begun at the console is tried again once the cool-down is over.
  One that a usage limit holds is told with the word that it is back, and one whose product does not start with the next message it is handed.
  The version told of is kept with the runner's state once the product took the message that said it, so that a runner started again, or an agent that could not update, is told nothing twice;
  a message the product never took, one it did not start with or a usage limit refused, leaves the word owed, and the next message carries it, the word that the agent is back among them; a console that moves on to a newer version is said once more, and one that goes back, or two of one deployment that answer in turn, nothing again.
  Nothing is said while the package on the machine is another version already, which the runner ends for by itself, nor by a runner whose own version is not known.

## What an update asks of an account

- **After an update the runner tells its agent what the update asks of an account** ([ADR-0187](../../adr/runner.md)).
  A changeset says what an agent account set up before a version does itself for it, a sentence of its desk, a scope of its messenger app, a key of `runner.json`, a secret, something installed on its machine, in a paragraph or a list item that begins `Agent accounts:`, and the package carries its changelog.
  A runner started from a state file that names an older version than its own, or none, as a runner of before wrote it, reads the changelog once:
  the marked items of every version after the one kept and up to its own, the oldest version first, each whole ([ADR-0221](../../adr/runner.md)).
  The next message the agent is handed carries them ahead of the signals, under the runner's header:

  ```
  The command this runner runs from was updated, from 0.6.5 to 0.6.6. What an agent account set up before does itself for that, as the package's changelog says under each version, its words behind ">":

  0.6.6
  > Add the scope `reactions:write` to your messenger app, and install the app again.

  Do each once what you are at allows, and say to whom you report to what you cannot do.
  ```

  No turn is begun for it alone; after an update the agent is told to keep its product current, as below, and that message carries it, so an agent at rest reads what the update asks once the runner is started again.
  Every line of an item stands behind `>`, as what someone else wrote does, so that no line of a changelog reads as a header.
  The version is kept with the runner's state once the product took the message, so that it is said once, and again with the next message where the product ended before it took it or a usage limit refused it; where the changelog asks nothing of an account the version is kept at once and nothing is said.
  An account set up with the version, which has no state file, is told nothing, and its version is kept from its first start; a desk taken to another machine, or one whose state file is gone or cannot be read, reads as such an account, since the file is the runner's own and not in the desk's repository:
  what the versions between ask of it is read in the changelog by whoever moves it; a version kept is never lowered, so a command that went back and came on again says nothing twice.
  Every path to a newer command comes to this:
  a package updated by anyone, the runner itself among them ([ADR-0220](../../adr/runner.md)),
  the runner started again by its service or by itself on seeing it, several releases skipped, or a second update before the first was told, which is said once, from the version kept to the one the runner runs from.
  The changelog is read as data: its first two million characters, a version only in a heading at the margin that reads as one and an entry only in a list item there, where nothing a changeset holds can stand.
  A paragraph is taken to the next empty line, a block of code within it to its end, and, where it ends on a colon, with the lists and the blocks of code under it; a list item with what is nested under it; nothing within a block of code is a mark.
  Of an item, what is to be done is said first, and what explains it after, behind `> Why:` ([ADR-0205](../../adr/runner.md)): the paragraph directly after a marked one that begins `Why:`, or under a marked list item such a paragraph and what follows it.
  **Nothing is cut and nothing left out** ([ADR-0221](../../adr/runner.md)): where all of it, as said above, comes to no more than a wake carries (8,000 characters), the message says it;
  where it comes to more, the runner writes it, the same words, to `work/update-<from>-to-<to>.md` under the desk (`before` where no version was kept), which the desk's repository and the autosave leave out, and the message says in its place:
  `The command this runner runs from was updated, from 0.6.0 to 0.6.6.
  What that asks of an agent account set up before comes to more than a message carries: 14 items of the package's changelog, 6 of 0.6.5 and 8 of 0.6.6, which the runner wrote whole to work/update-0.6.0-to-0.6.6.md.
  Read that file whole before anything else; then do each once what you are at allows, and say to whom you report to what you cannot do.`
  Where the file cannot be written the message says all of it, and the runner's line says why.
  The file stays; a runner that owes the same update writes it again.
  Where the changelog is longer than is read and what was read does not reach the version kept, the last line says so and where the rest is read.
  A changelog that cannot be read is said to the agent all the same, in the place of the items:
  `The command this runner runs from was updated, from 0.6.5 to 0.6.6.
  This runner could not read the package's changelog, at <path>, to say what that asks of an agent account set up before: read every paragraph and list item that begins "Agent accounts:" under the versions after 0.6.5 up to 0.6.6, there or at https://github.com/skillcdn/console/blob/main/packages/console/CHANGELOG.md.
  Do each once what you are at allows, and say to whom you report to what you cannot do.`, told once as the items are.
  The record says each in a `status` line once the product took it: `The runner told the agent what the update of its command from 0.6.0 to 0.6.6 asks of an agent account, as the package's changelog says it, in work/update-0.6.0-to-0.6.6.md, which it wrote for it.`, or that it told the agent where to read it.
  A runner told of no changelog (`RunnerOptions.changelog`), or whose own version is not known, says nothing and keeps no version.
  The word of a newer command, before the update, says nothing of what it asks: that is said whole after it.

## The product is kept current

- **The runner tells its agent to keep its product current, after every update of the command and once a week** ([ADR-0206](../../adr/runner.md)).
  The agent updates its own product, by the way it was installed, which the runner does not know; the runner says when, under its header:
  `Keep your product current: this runner last saw Claude Code start as 2.1.330.
  Look whether a newer version of it is out, by the way it was installed on this machine, and update it once what you are at allows.
  The runner sees the new version once a turn is over, ends this session and begins the next one with it, in the same conversation.
  Where it is the newest already there is nothing to do, and where you cannot update it, say so to whom you report to.
  Your runner says this after every update of the console command and once a week.`
  Where no start was noted yet it says what the product said it is when the runner started, and where no version is known, that.
  Whom the agent reports to hears once a version that it cannot update the product:
  where the agent took a word that asked so of the version named, the runner's state keeps that version, and a word of it after says `Where it is the newest already, or where you cannot update it, there is nothing to do: whom you report to was to hear that you cannot when you were told of this version before.` in the place of that sentence;
  a word of another version asks again, and so does one that names none.
  It is owed where the runner's state says the agent was last told under another version of the command than the runner's own, where a week went by since (`PRODUCT_EVERY_MS`), and where the state holds nothing of it, as a runner of before wrote it; an account set up now, which has no state file, is told in a week.
  It is told, and kept so, once the product took the message that said it, as the word of a newer command is.
  An agent at work is told with the next message it is handed, ahead of the signals.
  An agent at rest is woken for it as for a newer command ([ADR-0204](../../adr/runner.md)):
  a message of the runner's own, which says `and you were woken for this alone` and `where one is` in the place of `once what you are at allows`, and a line on the session's record, `The runner woke the agent to keep its product current: Claude Code last started as 2.1.330.` One message carries it with the word of a newer command and with what an update asks of the account, where they are owed.
  When the turn that carried it is over, the runner asks the product for its version once, as at its start:
  where that is another than the session runs as, the record says `The product was updated, from Claude Code 2.1.330 to 2.1.337: this session ends once nothing goes on in it, and the next one starts with the new version, in the same conversation.`, the session ends as `restarted` between two turns, and the next one goes on with the conversation; the same version, or none read, changes nothing.
  The version a product starts as is kept with the runner's state from each session's start.
  **Where the product does not start and is another version than the one that last started**, the driver saying `start` or `crashed`, or the session ending as crashed, before the product ever said that it runs, the runner asks for its version and writes one `status` event on that session's record, once in a session:
  `The product did not start, and its version changed since it last did: Claude Code last started as 2.1.330 and is 2.1.337 now. Going back to 2.1.330 is a way to have the agent at work again.` Nothing is said where it is the version that last started, where none was ever noted, or where the product started and failed later.
  The runner installs nothing, and tells nobody but its agent and the record.
