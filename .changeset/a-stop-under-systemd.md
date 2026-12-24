---
"@skillcdn/console": patch
---

On Linux, stopping the runner's service tells the runner alone (`KillMode=mixed` in its unit), which ends the agent's product, its jobs and an install of a newer command in order. Before, systemd told everything at once: the product was cut with its work not put away, and an install could be cut between the old command and the new, which left the machine none. A stop takes as long as the runner's end does, and what the agent left running is killed once the runner ended, with no word before. A unit written before has the line from `console agent setup --refresh` on.
