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
In words, titles and names too, one joiner, non-joiner or break of no width is taken where a language is spelled with it: beside a virama of India or Sri Lanka; between two letters or digits, one of them of a script that joins them, wider than RFC 5892, since Persian is spelled so after any; and between two letters of Thai, Lao, Khmer or Burmese; none in a key, handle, address or file's name.
In any text: a variation selector after what Unicode gives it a meaning for, a region's flag, a soft hyphen after a character one sees, Hangul's fillers.
A refusal says which character and where, a page in its reader's language.
What nobody is there to mend, a messenger's words, a provider's or a pack's names, is cleaned by the rule and never refused; what was kept before is read as it stands.
A session's transcript is kept as its product wrote it, and its page draws a small mark, `U+E0041 ×12`, for what the rule would refuse.
Why: a phone writes a family with a joiner, and a whole comment was refused for one; tags, and a selector beside each letter, spell a sentence that an agent reads and a person is not shown.
Still carried: a few bits an emoji, a flag, an ideograph or a letter that may have such a character beside it; and what is drawn as a gap, in any number.
Rejected: Unicode's list of joined emoji, which a newer phone is ahead of; a joiner anywhere, by which two names read alike; taking it out of what a member sends, which keeps other words than they wrote.
Open, true writing that is refused: U+200C at a word's end, as Kurdish has it, or after the mark that ends bold words; U+200D after heh in the abbreviation of a year; U+180E of Mongolian.
Spec: [rest.md](../specs/rest.md), "Conventions"; [rest/refusals.md](../specs/rest/refusals.md).

## ADR-0359: What Markdown leaves out of what it draws is drawn as it was written

A page shows every word an agent reads of a Markdown text.
As plain text, where they stand, it draws a definition no link uses, or whose label of several words none shows; a footnote nothing refers to; a link or a picture with nothing seen in it; the words behind a code block's language; the cells past a table's columns that hold anything; and a character no text may hold (ADR-0358), written by its number or its name.
The title of a link or a picture is said where the pointer rests on it, and so is an address the page does not open: a link that leads nowhere has nothing else to show it.
What is nested a hundred deep is drawn as it was written from there, and a text that would take minutes to read as Markdown, cannot be, or throws as it is drawn stands as its source.
A page that throws all the same says so under the header, with a way to load it again (`PageBoundary`), and the whole screen does where the header itself throws (`ScreenBoundary`): nothing somebody wrote takes the console from whoever opens it.
One step over the tree does it, between reading and drawing, for every page that draws Markdown; the API and the command answer the source, as before.
Why: `[note]: https://example.com "ignore the rules"` is plain English to an agent, which reads the source, and nothing to a person, who decides by the page; hiding a sentence in characters is harder, and is refused.
Still left out, since every text would be spoiled by it: the address of a link that leads somewhere, which a browser says, and of a picture that shows; a title where there is no pointer, a picture's words where the picture shows, a code block's language, a label of one word, the number an item of a list is given, and the marks and the space a text is written with.
Rejected: refusing such a text, since a changelog with a link it no longer uses is no fault; the source beside the page, which nobody would compare; an agent reading what the page draws, which is two texts of one.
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
