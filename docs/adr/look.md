# Decisions: the look

What the console's pages look like and how that look is kept: the stylesheet and its parts, the light ground, the width of a page, the brand, the charts and their colours, the icon pack, and an agent account's avatar.
What the pages show and at which address is in [pages.md](pages.md), and a plugin's frame, which is given the stylesheet and its tokens, is in [plugin-frames.md](plugin-frames.md).
What an agent account keeps of its avatar is in [agent-accounts.md](agent-accounts.md), and a desk's pages are in [desks.md](desks.md).
How these pages are kept is in [README.md](README.md).

## ADR-0106: A look is a part with a file and a row, and a page places its parts

The stylesheet's sources are the tokens, the reset, a file a part and a file a page, read in that order and joined by the build into the one stylesheet the package ships.
A look is written once, in a part, which is a file and a row of a catalogue; a page's file lays out its own elements and places parts, and gives nothing a look.
The stylesheet writes a colour in the tokens only, and a component sets a style on an element only for a measure it computed.
`pnpm check:styles` holds all of it and says with each refusal what to do instead; what the pages still draw themselves is a list that only gets shorter.
A plugin's page may name what the catalogue lists, and its check holds its bundle to that.
Why: a rule that is only a sentence asks its reader to know the parts, and nobody, an agent least of all, reads one long file to learn them; each page then draws its own look, which re-skinning through the tokens does not reach.
Rejected: a class per declaration composed in the component, which leaves a part nowhere to change once and a plugin nothing to name; cascade layers, under which every page's rule beats every part's state; a count that may not rise, which lets a new look in for each one taken out.
Spec: [packages/console/src/styles/AGENTS.md](../../packages/console/src/styles/AGENTS.md), "The files" and "What a page's rule may say"; [plugins/authoring.md](../specs/plugins/authoring.md), "Authoring".

## ADR-0040: The pages are light by default, and the package carries one look

The default look is light: the stylesheet says a light colour scheme and every colour token takes a light value, on which the brand's blue, its type, its glass and the light in its field are kept.
The package carries that one look and no switch of themes, and the look is re-skinned through the tokens: a console of one's own that wants dark pages sets the colour tokens and the colour scheme in a stylesheet of its own, and passes a wordmark that reads on them.
The default console shows the black wordmark of the brand's package (ADR-0013).
Why: people work the board for hours and a dark field is too heavy for a working tool; the look is the stylesheet's tokens, so a light ground is a change of their values and of nothing a console built on the package names.
Rejected: a theme switch with dark kept as the default, which leaves the default console heavy; both themes in the package at once, which doubles every colour decision for a look nobody has asked for.
Spec: [packages/console/README.md](../../packages/console/README.md), "The components and the composition".

## ADR-0136: A page has a widest, and a wider window gives the rest to its gutters

A page is at most `--sc-width-page` wide, and a window wider than that gives what is over to the gutters.
The header, the tabs and the page are inset by the one gutter, so the three keep one edge.
A page that wants every bit of the window keeps a gutter of its own, `--sc-gutter-wide`: the board, the calendar, a goal's board, and a page of a console of one's own or of a plugin that says it is wide; under such a page the header and the tabs are as wide as it.
Why: with no widest, what stretches with its container stretches with the window, a table's columns at the start of an empty row and an editor's line far too long, and what has a width of its own stands at the edge of an empty pane; a plugin's frame is as wide as the page it stands in, so it is bounded with it and the plugin does nothing.
Rejected: a widest for each part, which every table, editor and grid of cards would name and the next part would forget; the page centred at the width of its prose, since a list of cards, a table and a form beside a list use the room well; a wide page bounded too, since a board's columns are what a wide screen is for.
Spec: [packages/console/README.md](../../packages/console/README.md), "The components and the composition" and "Pages of your own"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Tabs, sub-tabs and addresses".

## ADR-0013: The default brand comes from a published package of the main repository, through a slot

The console carries a slot for a brand and no brand: the composition takes the addresses of a symbol and a wordmark, which the pages show with the workspace's name, and left out, they show the name alone.
The default console fills the slot from `@skillcdn/brand`, a published package of the main repository that its build imports, the page's icons with it; the license check allows that package by name and says why.
Nothing of the marks is in this repository, as a file, a data URL or a copy; a console of one's own passes its own marks to the slot and sets its own favicon in its own page.
Why: SkillCDN's name and marks are trademarks under the main repository's trademark policy and not under the license of the code, and the main repository decides what the package carries and on what terms; the console consumes it and never copies from it (rule 7 of `AGENTS.md`).
Rejected: copying the assets here, which puts trademarked files in an open-source repository and breaks rule 7; loading them at run time from a SkillCDN deployment, which makes the pages depend on the network for their own frame and is not what the policy allows; a data URL in the console's package, a copy by another name.
Spec: [packages/console/README.md](../../packages/console/README.md), "The components and the composition"; [README.md](../../README.md), "Relationship to SkillCDN".

## ADR-0123, ADR-0250: Charts are parts, placed by measures and drawn by the stylesheet, the tooltip included

Figures on a page are drawn with the charts, parts of the look like any other (ADR-0106): on the console's own pages, on a desk's, its ready page too, on a console of one's own and in a plugin's frame.
Every measure is an attribute of an SVG, a share of the box its part's class gives it, computed by a module that depends on nothing; nothing is a pixel a script measured, and nothing is a style on an element.
The figures under the pointer show in a tooltip of the chart's own, which stands in the markup of every point and is shown and placed by the stylesheet.
A chart has one scale, draws a series in one of six colours (ADR-0134), and says what it shows to a reader who cannot see it.
Why: a plugin's frame refuses a `style` written in markup and lets a script alone set one (ADR-0054), so a chart drawn as markup is placed by attributes; a chart placed by measures is as wide as where it is put with no script watching its size, and a plugin's bundle without React draws it from the measures alone.
Rejected: a charting library, a dependency with a look of its own, sized by scripts and styled on elements; a round chart for a whole in its parts, since angles are read worse than lengths; a tooltip that follows the pointer or opens in the top layer, placed by a script; the browser's own tooltip, which comes late; a tooltip above the plot, cut off by whatever stands over the chart.
Spec: [packages/console/README.md](../../packages/console/README.md), "Charts" and "A desk's pages"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "The look".

## ADR-0134, ADR-0138: A series is drawn in six colours held to checks, and a progress bar in two of them

The six colours of a series (ADR-0123) are held to checks and not to taste: any two stand a least distance apart to full colour vision and under protanopia and deuteranopia, and each stands out on the console's light grounds and on a dark one; a test holds both.
Their order begins with two that stand well apart, and what is past the sixth wears the neutral, never a seventh hue.
A series' colour is for marks: a name stands in the colour of text, and a page says good and bad in words and tones, never by which series a thing is.
A progress bar is drawn as a share is, what is done and what is at work in two of the six with a gap between, and a bar a plugin draws on its track takes them too.
Why: lines cross and any part may stand beside any other, charts use the first colours most, and a console re-skinned dark by its tokens must keep the six; a bar beside a chart of the same thing shows one green and one blue.
Rejected: an orange or a yellow among the six, the point's own colour and, where it stands out on both grounds, a brown; the bar in the tone for success and the accent, or the charts' two moved to those, which undoes a set picked together and checked pair by pair; a colour for each of the board's states on the bar, which reads as noise;
a new set of six, since the checks leave the same families of hue and it would read no better.
Spec: [packages/console/README.md](../../packages/console/README.md), "Charts"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "The look".

## ADR-0142, ADR-0149: The console has one icon pack, drawn on one grid and used by name

One pack serves the console's pages, a plugin's pages and a prototype: a glyph is lines on one grid in one stroke and the text's colour, with at most one part tinted in the accent under them, and a page asks for one by its name.
A glyph is one SVG file and the files are the source; the package draws from data a reader writes from them, never from markup, and the reader takes the shapes of a line drawing and nothing else.
The data is a module that depends on nothing, and the names are surface: a glyph is redrawn freely under its name, and a name is taken out only as a breaking change.
A project's mark may show an icon of the pack in its symbol's place, as a plugin's manifest may ask (ADR-0155).
Why: glyphs drawn where each is needed leave a plugin's page nothing to take, so each page draws in a style of its own; a file from an agent or a tool is untrusted; lines alone look like any line set.
Rejected: a set taken from elsewhere, another product's look and a license to carry; a font or one sprite file, which serve neither a frame's policy nor a glyph in its text's colour; a glyph's name stored in a project's `symbol`, which an older page would show as letters.
Spec: [packages/console/README.md](../../packages/console/README.md), "Icons"; [packages/console/icons/README.md](../../packages/console/icons/README.md), "The grid"; [rest/projects.md](../specs/rest/projects.md), "`GET /api/v1/projects`".

## ADR-0097, ADR-0099, ADR-0102: An agent account's avatar is a planet of flat shapes, filled as pixels by the package

An agent account's avatar is a small planet, flat and in two tones: the parts an account keeps (ADR-0084) are places in a set, among its bodies, surfaces, ramps of colours, what stands beside a body and grounds, with a seed for the squares strewn on the ground.
A set is data, outlines with their colours, and says how full its planet is drawn; the package fills the outlines itself, with no SVG and nobody else's renderer, in the page that shows it or the command writing a file; the console keeps and takes no picture (ADR-0084).
A test holds a set by a digest of its data and the drawing by a digest of what it draws, so a released set never changes and another look is another set.
A deployer's own set is data too, drawn within a bound whatever it holds.
An agent account's picture is a soft square where a person's is round.
Why: a picture file is needed where there is no browser, a page's policy takes an image the page made itself, and the same parts must give the same pixels on every machine; a shape tells an agent account from a person at a glance, before a badge is read.
Rejected: a near-white ground or one with a hue for the first set, which the ramps close to it sink into; a generated face, a cartoon of a few shapes that wants a hand the generator does not have.
Spec: [rest/agent-accounts.md](../specs/rest/agent-accounts.md), "`GET /api/v1/agents/<handle>` and `PATCH /api/v1/agents/<handle>`"; [packages/console/README.md](../../packages/console/README.md), "The components and the composition".
