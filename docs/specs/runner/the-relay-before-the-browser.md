# The relay before the browser

A page of [the runner's specification](../runner.md).

`console runner browser [--window]` is what the product starts as its `chrome-devtools` server ([ADR-0207](../../adr/agent-browser.md)): a form of the command for the product and for nobody at a terminal, started in the desk on the command signed in as the account.
It starts the program that drives the browser as the driver did before it, with the same words and the same environment, and passes every message of the protocol on between the two as it came; its standard output is the protocol's, and whatever it has to say of its own goes to its standard error.
The driver names it by the runtime and the file the runner itself was started with, so that the product starts the very command the runner is, whatever a desk or a `PATH` holds under its name, and the same way on every system.
A runner that was not started by the command, one built from the package, names no relay and has the product start the program itself, as before, unless it hands its driver the command to start, `self` of the host a driver is made with: the runtime and the file of this package's command.
A browser with no relay lists no `fill_secret`, and no secret goes into its pages, by the clipboard or by any other tool: the agent tells its manager, and waits with that sign-in ([ADR-0258](../../adr/agent-browser.md)).

It adds two tools to the program's own, under the server's name, so `mcp__chrome-devtools__fill_secret` and `mcp__chrome-devtools__keep_secret` in Claude Code:

- **`fill_secret { uid | selector, frame?, name, code?, pageId? }`** types a secret of the account's store into a field.
  The field is named by its uid in a page content snapshot, or, where a snapshot gives it none, by CSS selectors, as said below.
  The relay reads the secret from the console as `console secret <name>` does, the reading noted on the account's record, and has the program type it by keys, with its own `fill` and, for a value of a hundred characters or more, its `type_text` after it, as said below;
  with `code: true` the secret is an authenticator key, in base32 or as an `otpauth://totp/` address, and what is typed is its one-time code of the moment (RFC 6238), the next one where fewer than eight seconds of this one are left.
  A key kept as an `otpauth://` address is typed as its code alone, and a call without `code` is refused; one kept bare is base32 letters, which cannot be told from a password, and is typed as it is where `code` is left out.
  A code a page takes in boxes of a digit each is filled into the first box: the program types by keys, which go where the page moves the focus.
  It answers `The secret <name> was typed into the field, at <host>.`
- **`keep_secret { name, uid | selector, expires?, pageId? }`** keeps what an element shows, a field's value or an element's words, in the store under a name: a token a service shows once, a key of an authenticator, recovery codes.
  The element is named by a uid the agent had before the value stood on the page, or by a CSS selector in the page's own document, since a snapshot taken to learn a uid would show the value.
  With `expires`, a day as `2027-03-01`, the value is kept with the day it ends on, in the one request to the console; what is no day of the calendar is refused before the page is read, and a value kept anew without it has no day, as one set anew by the command has none.
  It answers `Kept as <name>: <n> characters, from <host>, where it belongs.`, with `in <n> lines` after the characters for a value of several lines, and `, to end on <day>` where a day was said.

Where the program's tools take the page they act on by its id, as `chrome-devtools-mcp`'s do from 1.10 on unless it is started with `--no-page-id-routing`, and refuse a call without one, the two tools take `pageId` too, listed as the program lists its own and needed where the program's are.
The relay hands the program the page the agent named, as it named it, since the program gave it that id: in every call of its own, the scripts that ask the page for its host among them.
Where the agent named none, it is the one page open; of several, the one the agent took the element from cannot be told, and the tool says to call it again with the page's `pageId`, which `list_pages` gives, and does nothing.
Where the program takes no page's id, it is given none, and acts on its selected page.

**A value of one line is typed by keys, whatever its length** ([ADR-0254](../../adr/agent-browser.md)), since a field that a page's framework manages takes what is typed into it and may not take what a script set: the framework keeps the field's value itself, and learns of a change from the keys.
The program's `fill` does one or the other by the value's length, and its tool takes no word on it (read in its source, 0.23.0 and 1.16.0).
A value of under a hundred characters it types: it empties the field by a script, or leaves a beginning of the value that stands there already, gives the field the focus and types the rest by keys.
A value of a hundred characters or more it sets by a script, with the events of an input and of a change and no key.
So the relay hands `fill` no value of one line that long.
It types one in two parts: the first fifty characters by `fill`, and the rest by the program's `type_text`, whose keys go wherever the focus is.
Between the two it asks the field's page, by a script in the element's own frame and for a word made for that one question, whether it is still the secret's host and the field still holds the focus; nothing of the product's goes to the program meanwhile, and the program has ten milliseconds more to answer for each character its keys type.
After the rest it asks once more, the same way, whether the page is still that host and the field holds as many characters as the value has, since a page may move the focus in the middle of the keys and the program answers that it typed all the same:
how many characters the field holds is all that is read of it, and an element with no value of its own to count, one a page made editable, is asked whether it still holds the focus.
Where the rest did not go in, the relay has `fill` empty the field of the first part, and the tool answers which of three things is so: the field lost the focus before the keys or the keys stopped, nothing more was typed, the field was emptied, and the agent takes a snapshot and fills again;
or the rest was typed and the field was not seen to hold the whole, it was emptied, what was typed outside it may stand elsewhere on the page, and the agent reloads the page before it looks at it and fills again, and leaves a field that does the same twice;
or the program answered no more, a part of the secret may stand in the field, and the agent leaves the page or fills again, which empties the field first, before it looks at it.
Each part is a value too: it is taken out of what the program answers afterwards as the whole is, and what the program says of its keys, which is what they typed, is in no answer of the relay's; so is the end of the value from where a field came short of it, where the field said how much it holds.
A program with no `type_text` is asked for nothing where a value needs it: the tool answers with the line that installs the program's latest, and the field is left as it was.
A value of several lines is no text for keys, to which the end of a line is the key that sends a form: one of a hundred characters or more goes whole by `fill`, set by a script as the program sets it, and in a shorter one `fill` types each end of a line as that key.

**An element's words are kept a line for each line the page shows them in** ([ADR-0258](../../adr/agent-browser.md)).
The script that reads the element takes its text as its source holds it and as the page lays it out, and keeps the second where the two are the same characters, the space between them aside: recovery codes, which stand in a list or a table with nothing between them in the source, are kept a line each, a row's cells a tab apart, and the answer says how many lines.
Where the two differ, a style that writes the words in capitals or a part of them that does not show, the source's text is kept, as it was before.
What a page shows apart of a value of several lines, each line and each cell, is a value too where it is six characters or more: it is taken out of what the program answers afterwards, and looked for before a picture, as the whole is.
A shorter one is not, and the tool's answer says so: `A line of under six characters is not taken out of what the browser answers.` A value of one line that is shown as a service shows an authenticator key, an `otpauth://totp/` address or sixteen base32 letters or more in one case, is answered with one sentence more:
that where the sign-in asks for its code at another host than the page's, the host `console secrets` shows for the password, the account says that host once the page took the code it asks for (`console secret <name> --host <host>`).

The value goes between the store and the browser through the relay's process and is in nothing the product reads: not in a tool's answer, a refusal or a line of the relay's own.
What the program answers afterwards, a snapshot of the field, a request's body, a script's answer, has every value that went through the relay taken out before it goes on, `[secret <name>]` in its place: in the forms the runner takes out of a transcript ([The transcript](the-transcript.md)), and as a page's source spells it.
Each form is looked for in the answer as it came, never in a mark written for another value, whose words a value may hold.
A value a page writes back in a form of its own making is not found.
A message that its marks would make longer than the longest line the relay reads, 64 MiB, is not passed on, as one that nests too deep to go through is not, and a call that waited for it is answered that the browser's answer could not be read.
Neither side is handed a line that the relay did not read as one message, whether a value went through or not: a line longer than that, or a list of messages, which the protocol has no more since its revision of 2025-06-18.
Who waits for something of such a line is told: each call in it is answered with an error that says to send less, or one at a time, and a call whose answer stood in it is answered that the answer could not be read.
A picture's bytes are searched by nothing, and a picture is taken only of a page that shows no value, as the next paragraph says.
What the program writes to a file is searched by nothing, and the agent reads the file next: once a value went through, a call of the program's that names a file's path, by an argument whose name ends in `path` at any depth, is answered by the relay with a sentence that says to call it without, and is not passed on, until the session ends;
`take_screenshot`, whose picture an answer carries as it is anyway, and `upload_file`, which reads a file into a page, are handed theirs.
A value shorter than six characters, a PIN, is typed and kept as any other, held to its host and refused where any value is, and is not taken out of what the program answers, since it could not be told from a page's own words:
the tool's answer says so in one clause, `A value this short is not taken out of what the browser answers.`, and where no other value went through, a tool of the program's is still handed a file's path ([ADR-0229](../../adr/agent-browser.md)).
Until a value went through, a line of the program's is the line the product reads, to the character.
An answer to a call of the relay's own is the relay's alone, and one that comes after the relay stopped waiting for it is dropped: it may carry what a script was reading.

**No picture is taken of a page that shows a value that went through the relay** ([ADR-0235](../../adr/agent-browser.md)).
Once a value went through, before `take_screenshot` is passed on, the relay asks the page what it shows as text, by one script of its own in the page the agent named, by its `pageId` as given: the page's words, the text of every field but a password's that shows, and that of open shadow roots and of the frames of the page's own site, up to 1,048,576 characters.
The text comes back to the relay, which looks for every value in it as it looks in an answer, and goes nowhere else: no value is handed to the page or to the program for it.
Where the page shows one, the call is answered with the secret it shows, and to send the form or clear the field, or leave the page, and take the picture then, `take_snapshot` showing the page with it taken out.
It is answered so too, naming `take_snapshot`, where it cannot be told: a page that does not answer, one that shows more than is read, and one that shows a frame of another site at a host where a value went in the session, which no script of the page reads into.
Before any value, and where the program must be told a page and was told none, which it refuses itself, the call goes on as it came.
A value the page splits or writes otherwise, a code typed into six boxes of a digit each, is not found; nor is one shorter than six characters, which is not taken out of answers either, nor one the page draws in a picture of its own: the check guards against a picture taken by mistake, not against a page.

**A secret belongs to a host** ([ADR-0208](../../adr/agent-browser.md)), kept with it at the console ([rest/agent-secrets.md](../rest/agent-secrets.md#the-secret-store-apiv1agentsmesecrets-and-apiv1agentshandlesecrets)):
the host of the page it was first typed into or kept from, as a browser says a page's host, with the port where the address names one.
A field in a frame is at the frame's host.
`fill_secret` types a secret at its host and at no other, and `keep_secret` puts no value in the place of one that belongs elsewhere; the first use says the host to the console before anything is typed, as a first use, which the console takes only where the secret has none yet:
of two sessions that use one for the first time at once, at two hosts, the second is refused as at another host, typing nothing, and keeping nothing over a secret that was there.
The first page is trusted: a secret first typed at a wrong page belongs to that page's host, and is refused at the right one until the account says the host itself.
The refusal says where the secret belongs, where the field is, that the page that asks is given it by no other way, and how a move is confirmed:
by the host the secret belongs to, opened by its address, sending the agent on to the new host or saying so on its own pages, and never by the page that asks; then the account types `console secret <name> --host <host>`, which is its own to say ([cli/agent-secrets.md](../cli/agent-secrets.md#commands-for-an-agent-accounts-secrets)).
A sign-in through another service's page is refused nothing: the secret typed there is that service's, and belongs to its host.
A page with no host, a file or an empty page, is typed into by neither tool.
A service that uses two hosts has its secret at one all the same ([ADR-0258](../../adr/agent-browser.md)):
a second host is confirmed as a moved sign-in is, and then the account says it for the step and the first again after it, or keeps the value under a second name for the second host, `console secret <name> | console secret <second> --set`, which prints nothing;
a key kept from a settings page, whose code the sign-in asks for at another host, is said to belong to that host once the settings page took the code it asks for.

**`fill_secret` types into no page that came by plain http off the agent's machine, and into a frame only within pages of its host, of a domain its host is under, of one beside it that its own service names, or of one a supervisor approved** ([ADR-0226](../../adr/agent-browser.md)),
since whoever is on the way of plain http reads what is typed and can change the page, and the program types by keys, which go wherever the focus is, which a page around a frame can take.
A page by http is typed into at `localhost` and names under it, `127.0.0.0/8` and `[::1]`, where nothing crosses a network; elsewhere the refusal says to open the page by https, and, where the host has none, to tell the manager that its sign-in is not encrypted and leave it.
Every page around a frame, as the browser's own list of their origins says it, is at the frame's host, or at a domain the frame's host is under, whose holder holds the frame's host's name already, by https or on this machine;
a page beside the frame's host or under it, at another port or at an address in numbers, an opaque origin and a browser with no such list are refused, the refusal naming the page around and saying to open the frame's own address as a page of its own.
Two exceptions are a page that the frame's own service names and one that a supervisor approved, as the next paragraphs say, and neither is there for a page by plain http off the agent's machine or for one with no address to name.
`keep_secret` asks neither: it types nothing, a page around a frame cannot read into the frame, and what a page by plain http shows crossed the network already.

**A page beside a frame's host may hold the frame where the frame's own service names that page to it alone** ([ADR-0331](../../adr/agent-browser.md)), as a company's sign-in at `id.example.com` stands in a frame of `store.example.com`.
Where the rule above refuses a page around a frame that nobody approved, and every such page came by https and stands under one domain with the frame's host, the relay asks the frame's service itself whether those pages may hold it.
Under one domain means that the two hosts end in the same two labels, and in the same three where the last two have the shape a country's registry sells names under, two letters after three at the most (`co.uk`, `or.kr`); a name that ends in a dot and an address in numbers stand under none.
The question is a `GET` of the relay's own process for the frame's address, which the frame says once it proved its host: over https to that host alone, held to the host's certificate, with `Referer` the origin of the page right around the frame, as the browser sent it, and with no cookie.
It follows no redirect, goes through no proxy and reads the answer's head alone, 64 KiB at the most, within five seconds;
the host's name is looked for once and the connection made to the address found, and where one of the addresses is this machine's or a private network's, none is asked.
It is asked only where the secret belongs to the frame's host or, at a first use, to none yet, so that what the names of the store refuse asks nobody.

The service lets a page be there where its `Content-Security-Policy` names the page: every policy of the answer that has `frame-ancestors`, and one at least, lists the page's origin itself, its name and its port, by https or with no scheme.
`*`, `https:`, `*.example.com` and a port of `*` name nobody; a policy that only reports is none, and `X-Frame-Options` is not read.
Every page around the frame that the rule refuses and nobody approved is held to it, in the one answer.
Then the service is asked again for each of them, as from a page beside it that is not there, and has to tell the two apart: no answer after the first lets either of them in.
One whose `frame-ancestors` holds the first page's host, or a source for more than one address that takes it in (`*`, `https:`, `*.example.com`), has said nothing of that page, and neither has one that holds the made-up page's host anywhere in a policy.
For the page around a frame may have told the service of itself, by asking, by the frame's address, which it wrote, or before that, and a service that writes back what it was told, in whatever spelling, through a redirect or from a cache, names one of the two.
One that names the page whoever asks, by a single list for everybody or by what the address says, cannot be told from that, and takes a supervisor's approval, once.
The first label of the made-up page has the shape of the other's, a letter for a letter and a digit for a digit, and all after it is the same: a service that takes any name of a shape takes this one too.
The made-up page is the `Referer`, and its host stands in the path and the query wherever the other's stood.
Where it stood in one of them the service is asked once more as from the made-up page, of the address as it is, and held to the same: an address that was changed may be answered as a wrong one, by a page that names nobody, whoever asks.
Nothing is asked at all where the address holds the page's host in another spelling, in capitals, percent-encoded, in base64 or in hex, or a sign that some service reads as another or as none (a letter in full width, a backslash): a service that names the page it was told of only where that page asks would name neither then.
Nor is anything asked for a page whose own name begins with `xn--`, whose shape no made-up name has.

Only a plain `200` is an answer, each time: a redirect, a page turned away, too many requests and a failure say nothing of who may hold the frame.
Then the page is asked once more where the field stands, since the answers took a moment, and the secret is typed; the tool's answer names the pages: `The secret <name> was typed into the field, at <host>, in its frame within <page>.`
Nothing of the answers is kept: the next field asks again.
Anything else, no such header the first time, an error or no answer in time among it, takes a supervisor's approval, and no value is read.
What this leaves is a service that knows a stranger's page as one of its customers', or that names the page it was told of only where that page asks, or only for a time; under its own domain, or under a name many share, as a hosting service's, where anybody has a page.
It holds for a field named by its uid: the scripts that find one by selectors run in a page of its own, which no page is around.

**Any other page around a frame takes the approval of a supervisor of the account** ([ADR-0331](../../adr/agent-browser.md)): this secret, into a sign-in of this host, within pages of that one, each host whole with its port.
The relay reads what is approved from the console at every such field ([the REST API](../rest/agent-secrets.md)), before it asks a service, and types where each page around that the rule refuses is approved or named by the service.
Where one is neither, nothing is typed and no value is read, and the refusal names the two hosts, says first to open the frame's own address as a page of its own, and then gives two ways to ask:
a link for the manager to open, `<console>/agents/<handle>/settings?approve=<secret>&host=<the frame's host>&within=<the page's host>`, and the line of the command that an agent account who manages the account runs, `console agent secret <handle> <secret> --approve` with the two hosts ([the command](../cli/agent-secrets.md)).
The link approves nothing by being opened, and carries nothing but the three; the page reads no word of the asking session's or of the site's.
Of several pages around, the refusal asks for one at a time, and first for one that the service's word could not let be, since the others may need nobody.
Once approved the console wakes the account ([the board's wakes](the-boards-wakes.md)), which opens the page again, takes a snapshot and fills.
A secret that belongs to another host is refused for that alone, before anything is asked, with no link.

Two services that hold their sign-in so were asked in this form, signed out: one named its page the first time and let neither page in after, and the other names its page whoever asks, by the frame's address, and takes an approval.

Which host a field is at is asked of the page, and a page's word is a page's: one made to be taken for another would say the other's host.
So the page is asked twice, by scripts the program runs in the element's own frame.
The first reads the host the page has, which names the host to ask about.
The second compares the browser's own word for the address with that host and hands back a word made for this one question only where they are equal: a page elsewhere never sees the word, and has nothing to answer with.
For `fill_secret` the second asks too how the page came, and hands a page by plain http off this machine another word, which only refuses; and once the page proved to be the host by https, whose own scripts are its service's, it hands back the list of the pages around its frame with the word, and the frame's address.
`keep_secret` asks once more in the script that reads the value, before it reads anything: the value comes back between words made for that reading, and a page that came in the proven one's place meanwhile is handed back other words alone, none it could answer a value of its own with.

**`fill_secret` types into no field that the page does not show, and into none that takes fewer characters than the secret has,** whichever way the field is named.
The script that asks for the pages around the field asks it two things more, as the page has them.
Whether it shows: a field with no height, or inside an element marked `aria-hidden="true"`, is one a sign-in keeps for its next step, and it takes the focus and the keys all the same.
It is refused before the store is read, in the words of a field that took no focus, which say to go on until the page shows it.
And how many characters it takes, its `maxlength`, past which a browser drops what is typed without a word: the secret's beginning would stand in the field, where a snapshot shows it, and a part of under six characters is taken out of no answer.
So a secret that is longer is refused before it is typed and before a host is said for it, naming how many characters the field takes.
A one-time code is typed whatever the field takes, and a secret of digits alone into a field of one character, since a page may take either in boxes of a digit each; an `input` of the type `number` has no such bound.
A value that a page's own script cuts short is not seen so.

**A field that a snapshot gives no uid is named to `fill_secret` by CSS selectors, and held to the rule of a field with a uid** ([ADR-0306](../../adr/agent-browser.md)).
A sign-in may have its fields in a frame of the page's own host that the program's snapshot does not open: a script of the page reaches them, and no uid names them.
`selector` names the field and `frame` its iframe, in the place of `uid`: `frame` is looked for in the page's own document and `selector` in the frame's, and `selector` alone in the page's own document.
Each finds one element, and what is no selector finds none: no iframe or several, and no element or several, are refused, and nothing is guessed.

The scripts that find the field are run in the page's own document, where the program runs a script it is handed no element for.
So the host the secret is held to is the page's: the page is asked what it is and whether it is, as above, by https or on this machine, with its own list of the pages around it.
Every script that reads on begins by holding the page to that host and to how it came, by the browser's own word, and hands a page elsewhere nothing.
The frame is read into only where the browser lets the page's scripts read it, which it does for a frame of the page's own origin and no other, and where the frame says the page's host and how the page came: a frame of another site, a frame nested in one, and a frame with no address of its own, which a page writes itself, are refused.
No frame is asked which host a secret is typed at: what is read of a frame is read in the page's world, which the page's own scripts can change, and a page elsewhere would have its frame say the secret's host.
The list of the pages around the field's frame, as the browser gives it to that frame, is read as the list of a frame a uid names is, by the same rule.
The field is an `input` that takes text (`text`, `password`, `email`, `tel`, `url`, `search`, `number`) or a `textarea`, neither disabled nor read-only.
All of it is asked before the store is read: a call that is refused there reads no secret and says no host for one.

**Such a field is typed into by the program's `type_text` alone**, since its `fill` takes a uid.
What `fill` does before its keys a script of the relay's does: it finds the field again, gives it the focus, sees that the field holds it, and its iframe within the page, and empties it, reading nothing of what it held.
A field that does not take the focus is left as it was.
The keys go wherever the focus is, and nothing holds the page between that script and them: so the field is looked for once more after the keys, the same way.
Found, it is asked what a field with a uid is asked: for a value of a hundred characters or more whether it holds as many, and it is emptied by a script where it does not, with the same three answers; for a shorter one nothing more, so that a code goes into boxes of a digit each as with a uid.
Not found, the page went on, as a form that sends itself does, or came in the field's place before the keys, and nothing tells the two apart afterwards: a value of a hundred characters or more is answered as one whose field was not seen to hold it,
and a shorter one as typed, with one sentence more, `The page went on before the field could be asked whether it took the keys`, which says to see what the page shows, and, where that is another site's page that the host did not send the agent to, to tell the manager, since the secret may have to be changed.
A secret of several lines is not typed so, the end of a line being the key that sends a form: the tool says to name the field by its uid.
A program with no `type_text` is asked nothing, and answered with the line that installs its latest.

A refusal of a field named so says what to do next: for a selector that finds no element or several, to name the one by a selector that matches it alone, which `evaluate_script` reads off the page;
for a frame the page's scripts do not read, to name the field by its uid, which a snapshot gives in a frame of another site as below, and where none does, to ask the manager to do that step themselves;
for what is no field, to name the field itself; for a field that does not show or took no focus, to go on until the page shows it with nothing over it and fill again.
And where the program finds no element for a uid, or takes no text for one, the refusal says how a field in a frame the snapshot does not open is named.
In a frame of another host a snapshot of `chrome-devtools-mcp` 1.15.0 or later gives the fields uids as the page is.
An older one opens a frame by the role the browser gives its iframe, so that a page's own `role="none"` on it hides the frame until the attribute is removed by `evaluate_script`.
The refusals say both, the newer version first with the line that installs it: the relay asks the program for no version, and the look at the machine asks for none that new, since everything else works with an older one.

A secret kept before its console kept hosts has none, and its first use says one, as for any secret with no host yet.
Where another session of the account said meanwhile that the secret belongs to no host (`console secret <name> --host none`), the first use that said where it was used is refused in a sentence that says so, typing nothing and keeping nothing over a secret kept before, and the agent calls the tool again.
Where the command has no sign-in, the tools answer what the command says of it, and the browser is there all the same.
A program that offers neither `fill` nor `evaluate_script` is answered with the line that installs its latest; one that does not answer a call in two minutes, with a dialog that may wait for an answer; one that ended, so.
A refusal of the two tools says what the agent does next, its own step wherever one exists, and names its manager only where nothing else resolves it ([ADR-0226](../../adr/agent-browser.md)).
Where the program is not on the machine, or ends before the product let go of it, the relay ends with what installs the program on its standard error, and the product says that the server failed, as before.

**The relay answers the program for the working folders, where the product names none** ([ADR-0296](../../adr/agent-browser.md)).
The program reads and writes a file, an upload, a screenshot or a snapshot saved to a path, only within the folders its client names, the protocol's `roots`, and the system's folder for temporary files; it asks `roots/list` only of a client whose `initialize` said it names some.
Claude Code names the folder it was started in, the desk.
For a product that says nothing, as Codex, the relay adds `"roots": {}` to the capabilities of its `initialize`, everything else of the line going on as it came, and answers each `roots/list` of the program itself, `{ "roots": [{ "uri": "file:///<desk>", "name": "desk" }] }`, the desk being the directory the product started the relay in; the product is not asked.
A product that names its own is asked as before, and its answer goes on as it came.
The relay checks no path: the program does, with every link followed, so that what is outside the desk stays refused, a link in the desk that leads out of it among it (read in `chrome-devtools-mcp` 1.17.0's source, `McpContext.validatePath`; the program is not run in a test).

The `chrome` browser has no relay: there a secret goes by the system's clipboard, with two forms of the command.
`console secret <name> --copy` puts the value on the clipboard, marked to stay out of the clipboard's history and its cloud where the system has such a mark (Windows: the three formats a clipboard history reads; a Mac: the type a clipboard manager leaves alone, and nothing is copied there where it cannot be said;
Linux has none), and has it taken off after thirty seconds, if the clipboard still holds it then, by a process that is handed what the value hashes to and never the value, and reads a clipboard it cannot read then, a locked screen's, again every thirty seconds for an hour.
Where that process does not start, the value is taken off at once and the command fails.
Since no relay asks the page for its host there, the command names the host the secret belongs to, where it has one, for the agent to read the page's address against.
`console secret <name> --copy --code` puts the one-time code of the moment of an authenticator key there in the key's place, read as `fill_secret` reads one with `code`: the next code where under fifteen seconds of this one are left, or under half the time a code of that key is good for where that is less, since a turn of the agent's passes between the copy and the paste.
A key kept as an `otpauth://` address is copied as its code alone, and `--copy` without `--code` copies none of it ([ADR-0258](../../adr/agent-browser.md)).
`console secret <name> --set --from-clipboard` keeps what the clipboard holds and empties it.
The value is handed to the system's programs on their standard input, never as an argument: PowerShell on Windows, `osascript` and `pbcopy` on a Mac, `wl-copy` under Wayland and `xclip` or `xsel` under X11 on Linux, one of which is installed there.
A clipboard needs a desktop: a runner in no login has none, and Windows opens it to nobody while the screen is locked.

Seen run, on 2026-12-06: the relay against a program that is played, in the package's tests and through the command, with pages made to be taken for another host among them, and on Windows 11 as the server Claude Code 2.1.337 started through the driver, in `auto`,
where sessions signed in with `fill_secret` and kept a token with `keep_secret`, neither value in the session's record, and typed nothing at a page made to be taken for the service's; the clipboard on Windows 11, a value copied, read back the same and taken off after the wait, and refused with the screen locked.
Seen run, on 2026-12-07: the relay before the program itself, `chrome-devtools-mcp` 1.14.0 and 1.15.0, with no window and with one, on Windows 11 with Chrome 158, started as the command starts it and driven by a script as a product drives it, at local pages:
a password and a one-time code typed and read back as their marks, a token kept and read back as its mark, a field at another host and one in a frame of another host refused, and with two pages open a call that named no page refused and one that named it typed; the relay of 0.6.6 before 1.14.0 was refused every call of the two, for want of the page's id.
And that day a session of Claude Code 2.1.337 in `-p`, with the relay as its server, started by a script and not by the driver, before 1.15.0 with no window and three pages open:
it signed in with both tools, naming the page by its id from the tools' listing alone, was refused a picture while the code showed, cleared the field and took it, and took the token off its page before a picture of it, no value in its record.
Read on 2026-12-14 in the source of `chrome-devtools-mcp` 0.23.0 and 1.16.0: how its `fill` types a value and sets one, and that `type_text` types by keys into whatever holds the focus.
Seen run, on 2026-12-22: a field named by selectors, in the package's tests against a program that is played, and with the relay's own scripts and keys in a Chromium with no window on Windows 11, Playwright 1.66 standing in the place of the program, driven by a script that is no test of the repository, at local pages:
a password typed into a frame of the page's own origin, a value of a hundred and fifty characters into a text area there, and a code into six boxes of a digit each; a frame of another origin, a frame with no address and one the page wrote itself refused;
and a frame sent on to another origin before the keys answered as a page that went on, its field there holding nothing of the value.
In a Chromium driven so too, by uid, by selector and in a frame: a field with no height, one inside `aria-hidden="true"` and one with a `maxlength` under the secret's length refused and left empty, and a number typed into four boxes of a digit each.
Seen run on a Mac the same day, before the program itself, at the sign-in pages of real services, with secrets made for the trial:
a field in a frame of the page's own origin that the snapshot does not open, by `frame` and `selector`, which a fresh agent gave from the tool's description alone, and whose page took what was typed; values of 22 and of 120 characters by uid; a frame of another host refused either way; and each value taken out of the next snapshot and of what a script answered.
The relay runs on a Mac under runners, by accounts of a live console, and was started there with a window too (2026-12-23), in an account with nobody logged in at the screen.
Behind the `acp` driver on Windows (2026-12-23) both tools were called by agents in a session, and a refusal of another host was read by one, which reported it.
Seen run on a Mac on 2026-12-25, in a session of Claude Code, at the sign-ins of two services that hold theirs in a frame within a page beside its host:
one was filled by its service's own word with no approval, and finished;
the other was refused, and filled after one approval by the line a supervisor runs, which woke the account within a second and was not asked for again at the next sign-in, and it finished with a code sent by text.
There `chrome-devtools-mcp` 1.13.0 and 1.14.0 gave the frame's fields uids once the `role` attribute was removed, which did not come back between the steps, and 1.15.0, 1.16.0 and 1.17.0 as they were.
Not seen run: an approval given by the button of the account's page, and one taken back there; a sign-in finished by a field named by selectors, its password's step among it; a value of a hundred characters or more taken by a field a framework manages; the relay before the program on Linux;
the clipboard on a Mac and on Linux; a code put on a clipboard by `--copy --code` and pasted, recovery codes kept from a service's own page a line each, and a code filled into boxes of a digit each, which the package's tests hold against a program and a clipboard that are played.
