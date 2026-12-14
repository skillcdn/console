# ADR-0273: A plugin that names withhold runs on no console that reads past it, and the check refuses a range that admits one

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0264](0264-a-plugin-names-values-of-an-answer-the-console-withholds-and-keeps-nowhere.md) in what holds a plugin that relies on `withhold` to the consoles that do it.

## Context

A plugin names values of an outbound answer it is never to read in `ctx.fetch`'s `withhold`, and the console takes them out before the plugin's code sees the answer (ADR-0264). A console before 0.7.0 does not know `withhold`: it reads past it and hands the answer over whole, the values named in it. ADR-0264 left the rest to the plugin: one that relies on `withhold` names `>=0.7.0` as the oldest console in its manifest's `console`. Nothing held it to that. A plugin that already ran on 0.6 and adds `withhold` keeps the range it had, and the older console it still admits gives it the credential it asked to have withheld, without a word.

Three places could hold the plugin to it. The plugin's own bundle could refuse an answer that carries no `withheld` report when withhold was asked: by then the request has been made, and a request that makes something at a service (an app, a token) has had its side when the answer is refused, which a refusal must not leave (ADR-0264 refuses a contradiction before the request goes out for this reason). Nor can the bundle ask before: `ctx` does not tell the plugin which console it runs on. The console cannot hold it either: the console that reads past `withhold` is the old one, which cannot be changed. What is left is the authoring check, which reads the built server module as text already, for what the host refuses, and reads the manifest's `console` beside it.

## Decision

`console-plugin check` refuses a server module that names `withhold` where the manifest's `console` admits a console before 0.7.0, or names no console, which admits every one.

- **Named as the built module names it.** The check reads the module as text, as it reads it for imports the host refuses and globals it removes: `withhold` as a key of an object (as written, quoted, or short for a variable of the name), as a property set (`init.withhold = paths`) or named by a string (`init["withhold"]`). The word in words, and a longer name that holds it, are none. `namesWithhold` and `WITHHOLD_SINCE` of `@skillcdn/console/plugin` are the test.
- **A range admits a console below 0.7.0 where any version below it satisfies the range**, as the console reads a range: `admitsBelow` tries the lowest version each alternative can admit, `0.0.0` and the versions its parts name, a patch after one for `>`.
- **A refusal, not a warning.** The check exits `1` and says the range and what to start it at. A warning is read past; this one would be read past at the cost of a credential.
- **The oldest console the plugin runs on is then what holds it.** A console outside the manifest's `console` does not load the plugin, so a plugin that passes runs on no console that would hand it the value.

## Consequences

- A plugin made by `console-plugin init` from 0.7.0 starts at `>=0.7.0` and passes. One that ran on 0.6 and adds `withhold` is refused until it raises its range, and its administrators then move to 0.7.0 before they upgrade it.
- What is read is text: a plugin that spells `withhold` another way, or builds `init` from names it computes, is not told. `withhold` is the plugin's own care (ADR-0264), and the check is there for an author who forgot, not against one who hides it.
- **Rejected:** a warning (read past, at the cost of a credential); the plugin's bundle refusing an answer with no `withheld` report (the request has had its side by then); the bundle asking the console's version before the request (`ctx` does not say it, and adding it to say what a range already says is a second way to say one thing); a console-side guard (the console at fault is the one that cannot change).
