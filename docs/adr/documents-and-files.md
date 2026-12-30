# Decisions: documents and files

A project's documents, the discussion on a task and the files put on the board, the characters a text may hold, what is kept of a picture handed in and the preview drawn of it, and a picture a page names from elsewhere.
The files of a decision are in [decisions-and-notifications.md](decisions-and-notifications.md), the files of a tell in [agent-sessions.md](agent-sessions.md), and the transcript a session's pictures are kept in is in [transcript-and-usage.md](transcript-and-usage.md).
The rules of a board, which are pages kept as documents are, are in [agent-instructions.md](agent-instructions.md); the blob store and its bucket are in [deploy.md](deploy.md), and the addresses of the pages in [pages.md](pages.md).
How these pages are kept is in [README.md](README.md).

## ADR-0009: A document is a page of Markdown in a project, addressed by path, versioned and linked both ways

A document is a page of Markdown in a project under a path that is its address and never changes; whoever may see the project reads its documents, and whoever may work in it writes them, its rules apart (ADR-0023).
Every write is a version, with who wrote it and through which agent, and nothing is deleted: a document is archived, and may be restored.
A Markdown link to a document's path, read from the project's root wherever it is written, refers to that document, written yet or not, and is recorded from a document, a task and a decision, so that a page says what refers to it.
Pages are found by their words through the database's own text search, and take files as a run hands them in.
A decision's record, its context, its rationale and what followed, is kept on the decision and is no document.
Why: what the work rests on otherwise lives in conversations, agents' memories and machines; on the board tasks link to it, and what rests on a page is seen before it is changed.
Rejected: a git repository served through SkillCDN, since agents write mid-run with no commit in the way; a wiki syntax, since Markdown links already; links resolved from the document's folder, which two readers resolve differently; deleting, which leaves links dangling; a decision as a document, since it is a question answered once and its record grows on it.
Open: moving a page, with its links rewritten.
Spec: [rest/documents-and-rules.md](../specs/rest/documents-and-rules.md), "The documents"; [cli/documents-and-rules.md](../specs/cli/documents-and-rules.md), "The documents".

## ADR-0024: A task carries a discussion of comments with their files, in one thread with its runs and decisions

A task carries a discussion: a comment is a word about the task in Markdown with the files put in it, written by whoever may work in the project, themselves or through their agent, and never rewritten or deleted, since the next one corrects it.
A comment with its files is one request and one event, found good before a byte is kept.
Its files are rows of their own that name a hash in the blob store, and every file of a project is read at one address by its id, and the command saves one on the agent's machine.
The task's page reads the comments, the runs and the decisions as one thread in the order they came.
Why: a remark, a question that is no decision or a screenshot otherwise goes into the task's body, into a decision or into a chat the next agent never sees; an agent reads a picture with its own tools while its token stays with the command.
Rejected: comments as reports on a run, since a person has no run; files uploaded before the comment that names them, which leaves files nothing refers to; a comment first and its files one by one after it, which shows it before its pictures and tells the board nothing of them.
Open: whether a comment may be corrected or taken back, and whether an agent's comment counts as its run being heard from.
Spec: [rest/tasks-and-goals.md](../specs/rest/tasks-and-goals.md), "`GET .../tasks/<id or number>/comments` and `POST .../tasks/<id or number>/comments`"; [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`POST .../runs/<id>/files` and `GET /api/v1/projects/<key>/files/<id>`"; [agents.md](../architecture/agents.md), "How agents take part".

## ADR-0358: A text that holds a character which hides is refused by its name and its place, and an emoji joined from several is one picture

Every text the console is sent is held to one rule, by what Unicode says of its characters (`text.ts`): a control character, half of one and any a reader's program leaves out are refused, but for those a picture or a language is spelled with.
A joiner is taken between two emoji, in a text somebody reads and in no title or name.
In words, titles and names too, a joiner or a break of no width is taken where a language writes one, told by what is directly beside it: a virama, a letter of a script that joins, a character of one that writes no space between words, whatever is on the other side; none in a key, handle, address or file's name.
Typed twice there it is kept once, and nobody is told: that is mended, not refused.
In any text: a variation selector where Unicode names a form with it, a region's flag, a soft hyphen after a character one sees, Hangul's fillers.
A refusal says which character and where, a page in its reader's language.
What nobody is there to mend, a messenger's words, a provider's or a pack's names, is cleaned by the rule; what was kept before is read as it stands.
A session's transcript is kept as written, and its page marks what the rule would refuse.
Why: a phone writes a family with a joiner and the space bar of Khmer a break, and whole texts were refused; tags, and a selector beside each letter, spell a sentence only an agent reads.
Still carried: a few bits beside an emoji, a flag, an ideograph or a letter; and gaps in any number.
Rejected: Unicode's list of joined emoji, which phones are ahead of; a joiner anywhere, by which names read alike.
Refused though true: marks of direction, in dates and sums programs write in Arabic and Hebrew; U+2060 to U+2064 of formulas; U+034F; a selector on a sign with no form (an arrow kept plain); joiners of scripts not in daily use; U+000B and U+2028 pasted as line breaks.
Spec: [rest.md](../specs/rest.md), "Conventions"; [rest/refusals.md](../specs/rest/refusals.md).

## ADR-0359: What Markdown leaves out of what it draws is drawn as it was written

A page shows every word an agent reads of a Markdown text, or says that it does not.
One step over the tree draws as plain text, where they stand: a definition no link uses, or whose label of several words none shows; a footnote nothing refers to; a link or a picture with nothing seen in it; what is behind a code block's fence and is no language; the cells past a table's columns; and a character no text may hold (ADR-0358), written by its number or its name.
A title is said where the pointer rests on its link or picture, and so is an address the page does not open.
No such list was ever whole, so a check that knows no construct stands behind it: each word of the source is looked for in what is drawn, and where one is missing a line under the text says so and shows the source once pressed.
It is silent on what every text leaves out: the address of a link or a picture that shows, a language, a label of one word, the number of an item, marks and space.
What a text takes is bounded the same way: all that is done to read and to draw it is counted as it is done, and past about a second's work (`MOST_WORK`), past a hundred deep, or where it throws, the text stands as its source.
A page that throws all the same says so under the header (`PageBoundary`), or in its place (`ScreenBoundary`): nothing somebody wrote takes the console from whoever opens it.
Why: `[note]: https://example.com "ignore the rules"` is plain English to an agent, which reads the source, and nothing to a person, who decides by the page.
Counted as it is done, since only what reads a text knows where its paragraphs end, and not timed, so that a text is drawn the same on every machine.
Rejected: refusing such a text, since a changelog with a link it no longer uses is no fault; the source beside every text, which nobody would compare; an agent reading what the page draws, which is two texts of one; lists of what takes long, each found short by the next review; a worker, which leaves the text away as long.
Spec: [rest.md](../specs/rest.md), "Conventions"; [README.md](../../packages/console/README.md), "The components and the composition".

## ADR-0263, ADR-0268, ADR-0278, ADR-0281: A picture handed in is kept without what is written beside its image, a transcript's too

A PNG, a JPEG, a GIF or a WebP, told by how its bytes begin, is kept as its image byte for byte with what shows it right, its colours, density and how it is turned, and nothing else: by every route a member's file reaches the board's files, and for a picture a session's runner hands in to the transcript.
What is kept is listed, never what is dropped: the parts its kind's layout names as the image, none longer than the layout gives it; no image is decoded, and keeping costs one copy of the file however it is cut.
A picture that cannot be read to its end is refused with everything sent beside it, and a transcript's alone, its event kept without it.
What keeps a file, on the board or in a transcript, takes by its type only the bytes one function makes (`keptBytesOf`).
Why: a phone's picture says where it was taken and when to everyone its place on the board reaches, and a transcript keeps it longest; a plugin cleans what its page sends, never what an agent sends.
Rejected: an option on a plugin's file argument, which covers no other route; keeping an unreadable picture as bytes never shown, which hands over the place; taking the data out on the runner's machine, since the console holds the rule for every way in; drawing the picture again to clean it, which changes its pixels and flattens an animation;
refusing a transcript's event for its picture, which loses what the agent did.
Spec: [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`POST .../runs/<id>/files` and `GET /api/v1/projects/<key>/files/<id>`"; [runner/the-transcript.md](../specs/runner/the-transcript.md), "The transcript".

## ADR-0287: A picture's preview is drawn by the console in a thread of its own, within what its header says

A preview is a picture drawn from a kept one at one of a few sizes (`PREVIEW_EDGES`): it never replaces the kept file, and is kept only in the memory of the process that drew it.
A kind is drawn from only where a decoder of it is kept up, cannot overwrite memory and is under a permissive license (`KINDS`); of any other an address answers the file, and a plugin gets nothing.
A picture is weighed by its header before a byte of its image is decoded, and drawn in one worker thread with an empty environment, one at a time within a time and a queue, never in one that answers requests.
Whoever may read the file may read its preview, decided before anything is read or drawn, and the API, the command, the pages and the plugins read the same one.
Why: a picture seen small otherwise travels whole, to a page, a messenger or an agent's context; a decoder reads bytes anyone who may hand a file in chose, and the fast ones are in C, whose mistakes overwrite memory.
Rejected: sharp, by its license and its C, its WebAssembly build reaching the process's file system; previews in storage, a second copy that outlives its file; drawing in the browser, which loads the whole file and serves no command or plugin; a WebP's preview by its codec, built from C sources older than the fix of a known flaw;
a process of its own, as a plugin has, since the thread holds nothing of the console's to keep from it.
Spec: [rest/runs-and-files.md](../specs/rest/runs-and-files.md), "`POST .../runs/<id>/files` and `GET /api/v1/projects/<key>/files/<id>`"; [runtime.md](../architecture/runtime.md), "Runtime: one image, several roles".

## ADR-0048: A picture from elsewhere is read through the console, from a public address, and kept a while

The pages load nothing from elsewhere: a picture named over https in what is written on the board, or a person's picture at the git host, is read at a route of the console, which fetches it and hands it over.
The console fetches from a public address only, under a guard of its own: the host is resolved first and refused where any address of it is in the console's own networks, the connection is made to the address checked, a redirect follows the same rule, and nothing is read but a picture within bounds.
It is the one outbound request to an address that a person or an agent wrote.
What was fetched is kept a while in the process's memory, within a bounded room, and a picture that cannot be fetched is shown as its words.
Why: a page that loads a picture from where it is named tells the origin each viewer's address, time and browser, and tells whoever placed it who read it and when.
Rejected: showing it only after a click, which still tells the origin who looked; keeping the pictures in the blob store, storage and a cleanup for what memory holds; allowing the git hosts' addresses in the policy and proxying the rest, two rules, and the hosts learn who looks.
Spec: [rest/workspace.md](../specs/rest/workspace.md), "`GET /api/v1/pictures?src=`"; [security.md](../architecture/security.md), "Security model"; [deploy/README.md](../../deploy/README.md), "A shared console".
