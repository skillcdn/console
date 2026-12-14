# ADR-0232: A usage limit is said with the window it stands in, which the console reads from what the product said of its windows

- Status: Accepted; how the board's notice says the window (point 4) is amended by [ADR-0260](0260-a-wake-carries-what-someone-else-wrote-of-the-thing-it-names-apart-from-the-consoles-own-lines-and-a-briefing-names-a-task-by-its-number.md) for a manager whose runner reads a wake in parts: it is carried apart, as the runner's word
- Date: 2026-12-07
- Adds to [ADR-0150](0150-a-runner-waits-out-its-products-usage-limit-and-tells-its-agent-before-it.md), point 1, by which the account's page, `console agent <handle>` and `agent.state_changed` say why an account stands as `failed` and until when, and to [ADR-0156](0156-an-agent-account-shows-what-its-products-allowance-has-used-and-when-it-resets.md), whose windows it reads.

## Context

An account whose product reached its usage limit stands as `failed`, with `usage_limit` and the moment the limit ends (ADR-0150). A subscription has windows that end hours apart from each other or days apart, a short one and the week for Claude Code, and the account's manager plans by which one it is: an account back in three hours keeps its work, one back on Friday has it given to another.

What the manager was told named neither. The notice of the board said "The agent account @mira, which reports to you, failed (usage_limit)", the reason's word as it is kept and no moment. `console agent <handle>` said until when, and the windows the product last said, one line below, so that the window could be told by reading the two lines together and matching a moment. A team read an account due back in a few hours as stopped for the week, and planned its work again.

The console has what it takes to say it. A runner says how much of each window is used and when it resets whenever the product says so (ADR-0156), Claude Code with every request, and the console keeps the windows with the account. The limit's moment is what the product said of the request it refused, which is the reset of the window that refused it.

## Decision

1. **A usage limit is said with the window it stands in, where the product said which.** The window is the one of those its product last said that resets when the limit ends, within a minute; where the limit names no end, or several windows end with it, the one of them used up. Where that is not one window, none is named, and none is guessed between two.
2. **The console reads it, and the runner sends nothing new.** It is read from the windows kept with the account and the limit's moment, by one rule in the package (`usageLimitWindow`), which the console, the command and the pages share. No field is added to the heartbeat, no column to the database, and a runner of 0.6.6 is read as it is.
3. **`agent.state_changed` carries it as `window`**, the name the product gave it (`5-hour`, `weekly`), where the reason is `usage_limit` and the rule names one. A plugin that tells people reads it beside `until`.
4. **The board's notice to the manager says it in words**: "stopped at its product's usage limit, in its 5-hour window, until <moment>; its runner brings it back by itself", each part said where it is known. It waits, as it did: the account gets over it by itself, and asks its manager nothing.
5. **`console agent <handle>` and the pages say it after the reason**: `why: usage limit, in its 5-hour window`, and on the account's page and its card, the reason with the window by the name the usage shows it under, "(5 hours)", "(Week)", in the reader's language. So does a line of the feed.

## Consequences

- A manager reads a few hours apart from the week from the notice alone.
- **A product that says nothing of its windows is named none**: Codex and a product over `acp`, as their drivers read them (ADR-0150). Their limit is said as before, with the moment where one was said.
- **A window said after the limit is read too.** The command and the pages read the rule when they are asked, from what is kept then. The event and the notice are written when the limit is told, from what the console had by that heartbeat, and are left without a window where the product had said nothing of its windows yet.
- **Versions apart.** A command or a page of before reads no `window` in an event and says the limit as before. An event of a console of before carries none.
- **Rejected:**
  - a field of the runner's for the window the refused request named: the same name, read from the same answer of the product, at the cost of a field in the heartbeat and a column, and nothing for the runners already out;
  - the window in the runner's status at the messenger: it says when the account is back already, which is what whoever waits there plans by.
