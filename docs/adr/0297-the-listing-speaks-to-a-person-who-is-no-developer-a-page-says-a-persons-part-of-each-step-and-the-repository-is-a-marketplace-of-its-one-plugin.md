# ADR-0297: The listing speaks to a person who is no developer, a page says a person's part of each step, and the repository is a marketplace of its one plugin

- Status: Accepted; that the name stays the listing's own (point 2) is amended by [ADR-0300](0300-the-listing-stands-under-the-products-name-skillcdn-console-and-says-guide-right-under-it.md): the product's, SkillCDN Console
- Date: 2026-12-19
- Amends [ADR-0175](0175-the-console-is-listed-in-the-directories-of-ai-apps-as-one-plugin-a-connection-to-its-pack-and-the-skill-that-is-the-way-in.md): point 4 in whom the words are written for, point 2 in where the plugin's skill sends an AI that runs no commands, and its rejection of anything of the plugin at the repository's root, in one file.

## Context

The listing of ADR-0175 was read again before it is submitted, three ways.

- **By what the two directories ask today.** One now takes a package only when its connection says how it signs in, `none` for an address that asks for nothing. Both refuse a listing that is there to advertise, that names a price or a subscription, or whose words promise what it does not do. One lists an approved connection only once somebody publishes it, and puts a plugin's later versions live by themselves unless that is turned off.
- **By a fresh agent playing a chat app,** with the address's four tools and nothing else, asked the listing's own starter prompts and the cases of its review. The answers were right. The way to them was not: "what does hiring an AI employee take?" cost three pages of a skill written to the agent that sets one up, some forty-five thousand characters, before two reference pages said it. "Where do I answer a decision?" was pieced together from decision records. A person with no coding agent was handed a command with no word on where it is typed.
- **By the same agent as a stranger** who runs a small business. The subtitle read as an app that does the hiring; "console", "coding agent" and "an account of its own" stopped the reader; the Korean read as translated.

Claude Code's own validation of the plugin also asks its page for the line that installs it, which names a marketplace.

## Decision

1. **The words are for a person who is no developer.** They keep skillcdn.ai's voice: hire an AI team, put the work on the board, and just decide. The sentence after says what the plugin is, the guide to that. Each thing it offers is said as what it explains, never as work it does. A word a stranger stops at is said in plain words where it first stands. No price, no cost, no subscription: the test refuses the words.
2. **The subtitle says guide:** `Guide to hiring an AI team`. The name stays the listing's own, written once in each manifest.
3. **A page says a person's part of each step:** `docs/a-persons-guide.md`. What they have ready, what they do themselves and in which order, and the sentence to say to a coding agent, for trying the console, hiring an AI employee and a console for the team; what a person does on the pages every day; how a feature of their own is added; and how someone with no coding agent gets one. It repeats in short what the skills say in full, and says that the skill is right where they differ.
4. **An AI that runs no commands reads that page, and not a skill.** `docs/start.md` says so under "Where you run no commands", and the plugin's skill sends a chat app there first. A skill is loaded there only for a detail the page leaves out.
5. **The review's cases follow:** the three starter prompts and the question of a decision are answered from the page, and each case that must not pass says what is answered instead.
6. **The connection of the portable format says `none`** for its sign-in, under `extensions.com.openai.auth` on the server's entry.
7. **The repository is a marketplace of this one plugin.** `.claude-plugin/marketplace.json` at the root names `skillcdn-console` by its path, `./listing/plugin`, and the plugin's page says the line that installs it from there. The file is a list. It is no plugin, connects nothing for whoever works in a checkout, and a directory reads none of it.

## Consequences

- A chat app answers a starter prompt from one page of some eight thousand characters, in the listing's own words.
- The person's guide is a second home for what a step takes. It changes with the skill it names, and the map of the documents says so.
- The words say less than skillcdn.ai's front page does of what the console is for, where saying more would read as the plugin doing it.
- The plugin installs in Claude Code from this repository with no directory.
- What a directory's portal refuses that this does not know is added to the test, as before.

## Alternatives considered

- **A page per skill for a person,** as a reference of each. Four pages to keep, each a skill's version, where one page is read by its section.
- **The skills rewritten with the person's part first.** They are written to the agent that carries a step out, and are right for it.
- **The name with "Guide" in it.** It would say what the subtitle and the first paragraph say, and the name is the organization's to choose.
- **The plugin listed in another repository's marketplace only.** The line on the plugin's own page would then name a repository this one does not hold.
