# Decisions: an agent account's browser

An agent account's browser, the relay before it that types a secret and keeps it at the host it belongs to, what the browser writes once a secret went through, and how a driver hands the relay to its product.
The secret store is in [agent-secrets.md](agent-secrets.md), the drivers in [agent-sessions.md](agent-sessions.md), and the runner in [runner.md](runner.md).
How these pages are kept is in [README.md](README.md).

## ADR-0151: An agent's browser is a Chrome with no window, unless its desk names another

`browser` in `runner.json` is a name of a short list, and where the file names none it means, for a driver that starts its product with a browser, a Google Chrome with no window, driven by `chrome-devtools-mcp`, a program that is no part of the product.
The other names are the same browser with its window, the product's own browser tool, and none, which is said and never meant by saying nothing; which of them an agent uses is its own to choose.
The driver names the server to the product for that run alone, the command's relay (ADR-0207), and writes no file of the product's settings.
The program is installed on the machine, neither carried by the package nor fetched when a session starts, and keeps one profile in the OS account's home, so that a sign-in stays.
Why: the product's own browser tool needs an extension and a sign-in that a setup cannot see, a person for each agent to make them in a window, and a screen, which a server has not.
Rejected: starting the program through the registry's runner at every session, which fetches whatever was published last and needs the network; carrying it as a dependency, which every console built from the package would install; writing the server into the product's settings, which are its operator's and the agent's;
no browser where the file names none, by which an account goes without one until its desk is changed by hand.
Spec: [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`"; [cli/setting-a-machine-up.md](../specs/cli/setting-a-machine-up.md), "Setting a machine up".

## ADR-0207, ADR-0254, ADR-0258: A secret goes between the store and a page through a relay, and is in nothing the agent reads

The product starts the command's relay in place of the browser's program (ADR-0151); the relay starts the program as its maker ships it and passes the protocol on, its tools under their own names.
It adds two tools: one has the program type a secret of the account's store into a field, by keys where it is one line, or, for an authenticator key, its code of the moment; the other keeps in the store what an element shows.
Both answer in the relay's own sentences, and a value that went through is taken out of what the program answers afterwards.
A secret is typed only at its host (ADR-0208), the one safeguard, and nobody approves a value as it is typed; what a supervisor approves, once, is a page around a sign-in (ADR-0331).
The product's own browser tool, which no relay stands before, takes a secret by the system's clipboard, and an authenticator key kept as an address gives its code alone.
All the relay reads, the product's and the program's, is untrusted.
Why: a value printed for the agent to hand to the browser is in everything the model read, and the clipboard takes a desktop and a procedure an agent gets wrong.
Rejected: a second server with the two tools, whose way in is a debugging port anything on the machine can use; a script that sets the value, which stands in its text and the field's framework may not notice; the whole store read at start to search answers, each reading on the record for secrets no page sees; masking the part of a value that a field cut short.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0208, ADR-0226: A secret belongs to the host it was first used at, and is typed at no other

A secret has a host, kept with it at the console and answered wherever the secret is.
The first use says it, and at another host both tools refuse; the host is the account's own to say, and nobody's above it.
A field's host is the browser's own word for its page's address, so that no page answers for another.
A secret is typed into no plain-http page off the agent's machine, and into a frame only where every page around it is at the frame's host or a domain above it, or is let be by ADR-0331.
A refusal says what the agent does next; a move is confirmed by the host the secret belongs to, never by the page that asks, and a service of two hosts has its secret at one (ADR-0258).
Why: an agent reads pages, and one made to look like a service's sign-in asks for exactly that secret; a password offered only where it was saved is the safeguard known to work, and keys go wherever the focus is, which a page around a frame can take.
Rejected: the pairing in a file of the desk, gone with a desk made anew; a list of hosts a supervisor keeps by hand; a frame left to the agent's judgment, which a page made to deceive misleads; any page of the frame's site, which takes the list of public suffixes; several hosts or a domain for a secret, since no console knows which are one service's;
a person asked at each first use, who knows the address no better; plain http on a private network, which is a network all the same.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0331: A page beside a frame's host may hold the frame by the word of the frame's service, any other by a supervisor's approval

ADR-0226 stays the rule, with two exceptions, neither for a page by plain http off the agent's machine.
With nobody asked: both stand under one domain, and the frame's own service, asked by the relay itself, lists that page's exact origin in `frame-ancestors`.
Asked again as from a made-up page beside it, by a name of the same shape, of the address as it is and with that name for the page's, the service lets neither in, by name or by a wildcard: one that writes back or kept what it was told names one of the two.
Otherwise: a supervisor approved it, once, for that secret and those two hosts, by a link the refusal carries or by a command.
Whatever is not known for certain is refused: any answer but a 200, an address that spells the page's host in another way, a page of an `xn--` name.
Why: a company's sign-in in a frame is an empty page opened alone, and only its service knows which pages may hold it; a page forges what it says of its frame, and nobody forges the holder of the host's certificate.
What is left: a service that knows a stranger's page as one of its customers', or that names the page it was told of only where that page asks, or only for a time; under its own domain, or under a name many share, as a hosting service's, where anybody has a page.
A page let be and then broken into takes the keys, as it takes a person's; a look-alike address is told by its reader alone.
Rejected: every host under one domain; one list for everybody, which looks as one that kept what a page told it, and takes an approval once; the list of public suffixes, which knows no service's customers; the service's word given to one told nothing of the page, which such a sign-in gives to its page alone; a 4xx taken for a no to the made-up page;
the program's list of what the browser fetched, which holds a page's own words; a script's request in the frame, which names itself; the account's own say, which a page steers; requests in a list or on the board, whose words an agent writes.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0306: A field a snapshot gives no uid is named by selectors, held to the host of the page that reads it

`fill_secret` takes CSS selectors for a field with no uid, in a frame of the page's own host that a snapshot does not open.
The scripts that find it run in the page's own document: the secret is held to the host that page proves, its frame is read only where it is of that host, and the value goes by keys once a script gave the field the focus.
Why: what is read of a frame from the page's world a page elsewhere can change, so no frame is asked which host it is, and the rule of a field with a uid holds as it was.
Rejected: the frame's own word for its host, which a lying page forges; the value set by a script (ADR-0207); a count of the field after every value, which refuses a code in boxes; a hold on the page between the last question and the keys, which no tool of the program gives.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0223, ADR-0229, ADR-0235: Once a value went through the relay, the browser writes no file and pictures no page that shows it

Once a value went through the relay, and until the session ends, it passes on no call that has the program write a file but a picture; an upload, which reads one, goes on.
Before a picture it asks the page what it shows as text, by a script of its own, looks for every value there itself, and takes no picture where the page shows one or where that cannot be told; no value is handed to a page or to the program for it.
A value too short to be told from a page's own words is typed and kept as any other, held to its host, but stops no file and no picture, and the tool's answer says that it is not taken out of what the browser answers.
Why: a file the program writes and the bytes of a picture are searched by nothing and read by the agent next, and a picture taken to see where it is shows a code in its field or a token still on its page; a short value refused costs the agent two steps more, with no host held.
Rejected: searching the file the program wrote, whose form is the program's and where a value is found too late; a warning in the tool's answer, which leans on the agent's memory and does nothing for a token kept; a field masked by a style of the relay's, which changes the page and which the page's script takes off;
the program's snapshot taken by the relay to look for a value, which leaves the agent's own uids stale.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0296: Where the product names no working folders, the relay answers the browser's program with the desk

Where the product names no working folders as it begins, the relay says to the program that it does, and answers the program's question for them itself with one folder, the desk it was started in.
A product that names its own is passed through as it came.
Nothing beside the desk is named, no word is added to what the program is started with, and the relay checks no path: the program's check, with every link followed, is the one check.
Why: the program reads and writes a file only within the folders its client names, and asks only a client that said it names some, so an account uploads a file of its desk under one product and not under another, where the way round is a copy in the folder for temporary files, which other accounts of the machine may read.
Rejected: the program's option that opens every path, more than an upload needs in a tool that a page's content steers; its option that names a folder, which a version that does not know it ends on; a second check of the path in the relay, which can differ from the one that follows links.
Spec: [runner/the-relay-before-the-browser.md](../specs/runner/the-relay-before-the-browser.md), "The relay before the browser".

## ADR-0307: A driver names the browser's relay to its product with the session, and writes no configuration

The `codex` and the `acp` driver hand their product the relay before the agent's browser as the `claude` driver does: named with the conversation or session the driver opens or goes on with, for that one alone.
The account's own configuration of its product is asked of the product where it answers, and never written; a browser's server seen there besides is off for that session, and its record says so.
Why: a server of one run belongs to the run, the account's configuration is its own, and one browser holds the agent's profile at a time.
Rejected: words on the product's command line, which its maker marks as leaving; writing the relay into the account's configuration; a second browser's server left running beside the runner's; reading an agent's own files where its protocol says nothing of them.
Spec: [runner/the-codex-driver.md](../specs/runner/the-codex-driver.md), "Codex and the agent's browser"; [runner/the-acp-driver.md](../specs/runner/the-acp-driver.md), "An agent over `acp` and the browser".

## ADR-0283, ADR-0288: On a Mac the agent's browser has a home of its own and downloads into the desk

On macOS the program that drives the browser is given a home of the browser's own, by the variable the system's libraries read, and it alone: the product and every other tool keep the account's home, and the program's profile stays where it is.
The relay makes that home ready before it starts the program, within `BROWSER_HOME_READY_MS`, and starts it all the same where that fails or takes longer; a runner with no relay names the home to the program and makes nothing.
Downloads go to the desk's `work/downloads` by a link in that home, nothing inside the account's own folders is looked at, and the agent is told the place in one line of the browser server's instructions.
Why: macOS opens the place where another maker's app keeps its data, and an account's downloads, only once a person at a screen allows it, so in an account with no screen session the browser, and a look into that folder, wait without a word; an approval for each account is no step the console may add.
Rejected: the home given to the whole session, which moves every other tool's files and keychain; another `HOME`, which does not help and moves the profile; Chrome's own setting of where to download, a file it writes while it runs; telling the browser by the protocol, which a later version of the program could undo;
the downloads' place said in a session's first words, read by every account on any system (ADR-0174).
Spec: [runner/runner-json.md](../specs/runner/runner-json.md), "`runner.json`".
