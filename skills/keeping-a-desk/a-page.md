# A page of a desk: the shell, what it reads, what it is built from

Phase 4 of [keeping-a-desk](SKILL.md), read where the member asked to see something, before the page is planned.
Paths below are under the desk's `web/`, and `<package>/` is `node_modules/@skillcdn/console/` there, whose `README.md` is [the package's](/packages/console/README.md).

1. **The shell.**
   `console desk . --web`, run in the desk, writes `web/` where it holds nothing: one empty page of the member's own, on the version of the package the command is.
   `src/main.tsx` mounts `page` from `src/page.tsx` beside it; the page's key is `mine`, its address `/pages/mine`, and `/` opens on it.
   Then `npm install` and `npm run build`, which says nothing of its own where it went well and leaves `dist/index.html`; `README.md` says how the pages are built, served and stopped.
2. **A page** is one entry of the `pages` handed to `createConsole` in `src/main.tsx`: a key, which is its address (`/pages/<key>`), a label, which is its tab, and a function that renders it.
   What the member asks to see first goes on the empty page; another page is another entry.
   What the function is given: `<package>/README.md`, "Pages of your own"; what the readers of a collection answer and what the small parts take: the same file, "A desk's pages".
   Those two sections are read before the page is written, and the package's types are not dug through.
   The file is long, some 70,000 characters, and the rest of it is not about a desk: find the headings first, `grep -n "^### " <package>/README.md`, and read from each of the two to the heading after it, not the file whole.
3. **What a page reads.**
   The desk's own files, with `fetch` at `/records/<path>`, each read when it is asked for; and the board, as the member, through the client the page is given.
   Nothing of another origin, and no token.
   `console serve dist --records ../records` serves both: JSON, pictures, video, sound and PDF are shown in place, anything else is a download ([records.md](/docs/specs/records.md#serving)).
4. **What a page is built from:** the console's parts, each named with the component that renders it in `<package>/src/styles/README.md`, "The catalogue" ([in the repository](/packages/console/src/styles/README.md)).
   A page places parts and writes no colour, border or type of its own, so that it looks as the console does.
   For figures there are the charts, each exported from `@skillcdn/console`, with their props in `<package>/README.md`, "Charts":
   - `Stat`, and `Stats` for a row of them: a figure with its label and, where given, its change and a sparkline.
   - `BarList`: a ranking or a comparison, each a label, a bar and a value.
   - `Chart`: columns or lines over time (`kind: "columns" | "line"`), one to a few series.
   - `Sparkline`: one figure over time, as a small line.
   - `ShareBar`: the parts of a whole in one bar, with its legend.
   - `Legend`: the series by their colours.
   - `FigureTable`: rows by columns, the numbers aligned.

   A view of figures is laid out in this order: the few numbers that matter first (`Stats`), then one chart, then what breaks them down (`BarList`).
   No figure stands twice at one level: a chart carries its own figures as a table for a reader who cannot see it, so a `FigureTable` beside it is for figures the chart does not show.
   Where there is nothing yet, the view says in a sentence what would fill it (`EmptyState`) and draws no empty axis.
   The ready views below are laid out so.
5. **What is ready,** for a member who wants exactly that, in `<package>/README.md`, "A desk's pages".
   Each shows the collections of [collections.md](collections.md) or the member's own work on the board:
   - `deskPage()`: all of the below as one page, one more entry of `pages`, at `/pages/desk` (`DESK_PAGE_KEY`).
   - `DeskRecords`: the collections, read from `/records/` and shown whole, composed of the next four; it opens on the list of collections, and where an item was used is on the item's own view, so a member who asked to see that at a glance wants a page of their own.
   - `DeskCollections`: the collections, each with its items counted by status.
   - `DeskCollectionView`: a collection's items, narrowed by status.
   - `DeskItemView`: an item with its preview, how it did as figures, where it was used, its files, and its figures by day.
   - `DeskCollectionResults`: each metric and each ratio in all, then one metric the member picks: by week as a chart, and the items that did best by it.
   - `DeskStanding`: the decisions that wait, the open runs and the open tasks.
   - `DeskFiguresView`: how many tasks were done and how the runs ended, then what was done by week, by project and by category.
   - `DeskArchive`: the closed tasks and the ended runs, found by words.
   - `readDeskRecords`: reads the collections for a page of one's own, every file bounded and parsed.
6. **Build, serve, show.**
   `npm run build`, which went well where it ended in 0 and `dist/index.html` is there, not by what it printed; then `npm run serve` and `http://127.0.0.1:11197/`: the page answers, and `/api/v1/me` there names the member.
   The page is checked with what the desk keeps, an empty state where it keeps nothing yet: no sample is made to fill it.
   Then the member is given the address, with the server left up, and asked whether it is what they wanted to see; the run stops there for them, and phases 5 and 6 wait for their answer, so that what is written down and pushed is what they saw.
   The server is the agent's own to stop, by ending the process it started, once they have looked or said to: say that it was stopped, and how the pages are started again.
   Whether a server is up is asked of its address before it is said, since a session that comes back may no longer hold the process it started.
   A look at an empty state is a look at a sentence: once the first entry is kept, the member is offered the look again, at the page with it.

Where a page shows what someone else wrote, the hard rules of [building-a-console](/skills/building-a-console/SKILL.md) hold for it.
