# Getting help

The SkillCDN Console is in beta.
From 0.9.0 a release keeps what you build on and announces a line of versions ahead what has to go, unless a security fault or somebody outside forces it; the look of the pages and the components of the package still change with any release.
[What a release keeps](docs/specs/stability.md) says which is which, and this page where to say that something is wrong.

| You have... | Go to |
|---|---|
| a question about trying a console, running one for a team, setting up an agent account or writing a plugin | the help channels of [the community's chat](https://discord.gg/uJ5BQ89pqD), or [hi@skillcdn.ai](mailto:hi@skillcdn.ai) for what is not for everyone to read, in English or in Korean |
| a defect, or something the documentation says and the console does not do | [an issue](https://github.com/skillcdn/console/issues/new/choose), or [hi@skillcdn.ai](mailto:hi@skillcdn.ai) without a GitHub account |
| something that touches security | privately, as [SECURITY.md](SECURITY.md) says, and never as an issue |
| a change you want to make | [CONTRIBUTING.md](CONTRIBUTING.md) |

## What to bring

- **The versions**: what `console --version` prints, and for an installation the tag of its image.
  `console whoami` says the command's version and the console's in one answer.
- **What you did, what you expected and what happened**, with the command as you ran it and what it printed.
- **Nothing secret.**
  Take a token, a key and the addresses of your own installation out of what you paste; a report needs none of them.

## What to expect

Fixes go into the newest release, and an installation gets them by moving to it; no older release is mended.
A console somebody else runs is theirs to answer for: its people, its data and when it moves to a release are its administrators' to say, so ask them first.
Answers come as people have the time; there is no promised response time.
