# Working on how a page looks

How the console's pages get their look, and the rules for whoever changes one, a person or an agent. `pnpm check:styles` holds every rule on this page and refuses a change that breaks one; [ADR-0106](../../../../docs/adr/0106-a-look-is-a-part-with-a-file-and-a-row-and-a-page-places-its-parts.md) says why.

Read the root [`AGENTS.md`](../../../../AGENTS.md) and the package's [`AGENTS.md`](../../AGENTS.md) first. The catalogue of the parts is [`README.md`](README.md), beside this file.

The short of it: **a look is written once, as a part, and a page is built from the parts.** A page never draws something of its own. If you are about to write a colour, a border, a radius, a shadow or a font size in a page's file, the part you need is in the catalogue, or it is a new part, which is a decision and not a line of CSS.

## The files

`console.css` is the order the files are read in and nothing else; the build joins them into the one stylesheet the package ships.

| File | Holds | May say |
|---|---|---|
| `tokens.css` | Every value: the colours, the type, the space, the shape, and the palettes a class carries (a category's hue, a badge's tone). | Custom properties only. This is the one file a colour is written in. |
| `base.css` | The reset the pages need. | Rules about elements, not classes. |
| `parts/<part>.css` | One part each: what a button, a badge, a pane, a row of facts looks like, in every size and state. | Anything, read from the tokens. Its classes are the ones its row of the catalogue lists. |
| `pages/<page>.css` | Where a page puts its parts. Its first line names the sources whose classes it holds. | Layout only (see below). |
| `drawn-by-pages.json` | The classes the pages still draw themselves, from before this rule. | It only gets shorter. Never add to it to pass the check. |

## How to change a page

1. **Find the part.** Read the catalogue before writing a class. Most parts have a component in `components/ui.tsx`; use the component where there is one.
2. **Build the page from parts**, in the component: a pane is `sc-panel`, a label over a group `sc-eyebrow`, a quiet line `sc-muted`, a state a `Badge`, a row of things added to and taken from `sc-chips` of `Chip`s.
3. **Place them** with a class of the page's own, in the page's file under `pages/`: a grid, a gap, a margin, a width. That class lays its own element out and moves parts about. It gives nothing a look.
4. **If a part should look different, change the part**, in its file, for every page at once. If the thing is new, it is a new part: a file under `parts/` and a row in the catalogue. Whether the console needs another part is the designer's decision; ask before adding one, and say which existing part came closest and why it did not do.
5. **Look at it** before the commit: `pnpm dev`, at a phone's width and on a wide screen, in English and in Korean. `/parts` on that server shows every part by itself.

## What a page's rule may say

A rule in `pages/` is about one of two things, and the check reads which from its selector.

- **An element of the page's own** (the last class named is the page's): how it lays out what is in it. `display`, the grid and flex properties, `gap`, `padding`, sizes, `position`, `overflow`, text alignment and wrapping.
- **A part, where this page puts it** (the last class named is a part's, under a class of the page's): the same, but for `padding`. A page says where a part is, how much room it has and how what is in it is laid out. Its padding, its colours, its borders, its radius and its type are the part's own.

Everything else is a look: `color`, `background`, `border`, `border-radius`, `box-shadow`, `outline`, `font-*`, `line-height`, `letter-spacing`, `text-transform`, `text-decoration`, `opacity`, `filter`, `transition`, `animation`, a custom property. A look goes in a part.

Three more things the check holds:

- **Every rule in a page's file names a class of that page.** A rule about a part alone changes the part everywhere and belongs in the part's file.
- **A page's class is that page's alone.** What two pages share is a part.
- **A class a component names is in the stylesheet, and a class of the stylesheet is named by a component.** A name with no rule draws nothing; a rule nothing names is deleted in the same change.

A component sets a style on an element (`style={...}`) only for a measure it computed: a place, a share, a height. Never a colour, never a size of type. The check knows how many each source has.

## Adding to a part, adding a part

- **A variant** (another size, another tone) is a class of the part, in its file, named `sc-<part>-<variant>`. Say what it is for in the row.
- **A new part** is a file `parts/<name>.css`, its import in `console.css` among the parts, and a row of the catalogue. It reads every value from the tokens, takes its name from what it is and not from the page it was first needed on, and has a place on `/parts` of the development server (`apps/console/web/src/parts.tsx`), where it is looked at by itself.
- **A new value** (a colour, a size) is a token in `tokens.css`, listed in the package's `README.md` and in `src/tokens.ts`, which sends the tokens to a plugin's pages.
- **Taking a part out** takes its file, its import and its row, in the change that takes its last use.
