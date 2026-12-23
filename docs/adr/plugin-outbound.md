# Decisions: what a plugin asks of the outside

A plugin's requests to a service and their secrets: what the console seals of an answer, a value for each key, and what it withholds.
What a plugin is, its capabilities and its host process are in [plugins.md](plugins.md); an agent account's secrets are another store, in [agent-secrets.md](agent-secrets.md).
How these pages are kept is in [README.md](README.md).

## ADR-0070, ADR-0075, ADR-0079, ADR-0267, ADR-0269: A secret is sealed by the console from an answer and never comes back to the plugin

A plugin never holds a secret's value: the console puts a secret setting into an outbound request where the plugin names it, and seals as a setting a value of the answer the plugin names, handing the answer over with a mark in its place.
A setting may name the only hosts its secret goes to and is sealed from; one that verifies signatures signs nothing and goes into no request; a secret keeps where it came from and when it expires, and stands unset past that.
Sealing fails closed: a value named to seal never reaches the plugin, and the answer says what became of it.
Nothing a request carried comes back: every secret placed and value sealed or withheld is taken out of the answer in every encoding the console knows; an answer its marks make longer than an answer may be is refused, and a value longer than a secret may be is replaced only where it stood.
Why: a service's credentials arrive in answers to requests the plugin made, and one handed over whole is the plugin's to log and to keep in a record; a seal failing open hands over the token the plugin believes sealed, and a host that echoes a request carries a secret back.
Rejected: withholding whole a body its marks make too long, an empty answer to a call that succeeded; a mark as long as its value, which says the length; looking for a longer value in every encoding as well, long searches for what no service sends twice.
Spec: [plugins/outbound-requests-and-secrets.md](../specs/plugins/outbound-requests-and-secrets.md), "Outbound requests and secrets"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Settings".

## ADR-0111: A secret setting may keep one value per key

A secret setting declared keyed keeps one value for each key, up to a number it names, in a table of its own beside the secrets of one value.
A key is no secret: the plugin names it or the console reads it from the answer the value is sealed from, and pages, commands and the feed show it.
A value is sealed, placed, listed, forgotten and moved by its key, and an administrator sets or removes one key at a time; a keyed secret is never required and goes into requests alone, and all that holds of a seal holds of one under a key.
Why: a plugin never holds a secret's value, so it cannot keep in its records the tokens of a service installed in several places at once, which hands out one for each installation.
Rejected: a number of fixed settings, a limit chosen by hand and empty settings on the administrator's page; a setting and a secret for each project, which copies a token that belongs to an installation into every project of it; keyed signing secrets, which no plugin needs yet;
a key column in the table of the secrets of one value, whose primary key would change under the writes of the release before.
Spec: [plugins/manifest.md](../specs/plugins/manifest.md), "The manifest"; [plugins/outbound-requests-and-secrets.md](../specs/plugins/outbound-requests-and-secrets.md), "Outbound requests and secrets"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Settings".

## ADR-0264, ADR-0273: A plugin names values of an answer the console withholds and keeps nowhere

An outbound request may name values of the answer's JSON to withhold: the console takes each out before the plugin reads the answer, a mark in its place, and seals, stores and logs it nowhere.
A string withheld is taken out of the rest of the answer as a sealed one is (ADR-0079); withholding fails closed and the answer says what became of each value, as for a seal, and one value is sealed or withheld, never both.
One code of the package reads the paths and replaces the values, for the console and the context of a plugin's own tests.
Withholding is the plugin's own care, with no setting and no capability, and no guard against the plugin.
`console-plugin check` refuses a server module that names `withhold` where its manifest admits a console that does not know the option.
Why: a service hands out more credentials than a plugin uses, and one the plugin read is a careless line away from a log or a record; a console that does not know the option hands the answer over whole without a word, after the request took effect at the service.
Rejected: a secret setting declared to be discarded, a row of settings for a value kept nowhere; withholding every field named like a credential, a guess wrong both ways; a warning from the check, read past at the cost of a credential; taking the strings inside a withheld object out of the rest too, which breaks a body for a word as short as an id.
Spec: [plugins/outbound-requests-and-secrets.md](../specs/plugins/outbound-requests-and-secrets.md), "Outbound requests and secrets"; [plugins/authoring.md](../specs/plugins/authoring.md), "Authoring".

## ADR-0328: A plugin names the scheme its secret goes into the `authorization` header under

A secret goes into the `authorization` header under whichever scheme the plugin names, by one placement for every scheme: the scheme is the plugin's own word, held to the shape of a token, and the value is the secret as its service handed it out.
All that holds of a placed secret holds of it: the hosts it goes to, its expiry, and that the value comes back in no answer (ADR-0070).
The pair of basic authentication keeps its own placement, which encodes it and knows the password alone, and is refused under a scheme.
Why: services name schemes of their own for a token in that header, and a plugin, which never holds the value, cannot write the header itself.
Rejected: a placement for each service, a list the console would grow with every service a plugin calls; the scheme kept inside the secret and placed as a header whole, which has an administrator type a prefix before a token and leaves no way to place one sealed from an answer;
a header the plugin writes with a mark where the secret goes, a template to read where a scheme and a value are all such a header holds.
Spec: [plugins/outbound-requests-and-secrets.md](../specs/plugins/outbound-requests-and-secrets.md), "Outbound requests and secrets".
