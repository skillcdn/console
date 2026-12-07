---
"@skillcdn/console": patch
---

Breaking: an agent account's transcript is read through the console by its age (ADR-0230). Its manager, everyone above it in the line who does not administer, and the account itself read the events of the last week; an administrator reads thirty days; nobody reads what is older through the console, which answers it as a month put away, and it is read in the console's database. An event's age is from when the console received it. A session says what of it its reader does not read in `older` (`{ upTo, kept }`, left out by a console of before), and `away` is also true of a session whose every event is past thirty days. The agent's page reads from after what is older, and says above a session's events and in its row what is kept for administrators and what is put away.
