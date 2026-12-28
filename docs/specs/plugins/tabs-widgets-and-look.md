# A plugin's pages: tabs, widgets and the look

A page of [the specification of plugins](../plugins.md), whose words it uses.

## Tabs, sub-tabs and addresses

- At the workspace, after the console's own tabs and the organization's pages, and before Settings, which is last, come the groups that hold a plugin the person has a role in; in a project the same, before the project's settings.
  A group with one plugin is a tab with the plugin's name, leading to its first page; a group with several is a tab with the group's name that opens the list of its plugins, each leading to its first page (a button whose list is a popover in the top layer, placed under the tab, so that the row of tabs, which scrolls sideways and clips what hangs out of it, clips nothing of the list;
  `NavItem.children`; a mouse resting on the tab opens the list, leaving the tab and the list closes it, and the mouse's click on the tab leads where the tab leads, the group's first page, while a finger, a pen or a key opens and closes the list by a press), and the person's menu lists the group's plugins one by one under the group's name.
  The groups the console knows have names in every language pack; a group a plugin declares has the plugin's.
  Groups and plugins are ordered by `menu.order`, then by key.
- A group's list names each plugin alone.
  A tab's name longer than about 28 characters, a group's or a plugin's, may stop with an ellipsis where the row has no room for it, and the tab's title says it whole;
  a plugin's `name` is at most 40 characters, and one of a word or two reads best in a tab, in English as in the other languages; its `description` is read on its settings page, and by an agent in the rules where it has no `agentNote`.
- A plugin with several pages at a level has a row of sub-tabs the console draws above the frame, in the manifest's order, joined to the header's tabs; a page's `wide` widens the frame as `CustomPage.wide` does.
  Views within a page are the plugin's own: `sc-subtabs` around `sc-tab`s, links or buttons, with `sc-tab-current` on the one shown, is the console's view switch.
- Addresses: `/plugins/<key>` is the first page, `/plugins/<key>/<page>` a page, `/plugins/<key>/<page>/<rest>` a page with `<rest>` handed to the frame as `path`; on a project, `/projects/<pkey>/plugins/<key>[/<page>[/<rest>]]`.
  The custom pages of a console keep `/pages/<key>` ([ADR-0010](../../adr/pages.md)).
- On a project, the tab row gains the same, for the plugins on that project with `level: project` pages, to the members who hold a role.
- A person without a role sees no tab, and a plugin's address answers not found, as a project they may not see does.

## Widgets

The front page (`/`) is one grid of square cells on which the projects and the widgets stand as tiles ([ADR-0061](../../adr/pages.md)): the widgets the person holds a role for, of the plugins that are enabled.
The grid has 12 columns where the page is at least 1520 pixels wide, 8 from 900, 6 from 560 and 4 below, and a cell is as wide as that leaves it.
A project is an `icon` of 1×1 cells or `small` of 2×2, or a glance at its board at `medium` 4×2, `large` 4×4 or `wide` 8×2, never `full` ([ADR-0105](../../adr/pages.md)).
A widget is at its size, `small` 2×2, `medium` 4×2, `large` 4×4, `wide` 8×2, `full` 8×4, filling the cells it has; the height it says is not read.
A grid offers a tile the sizes that fit it, and one kept or started at a size too wide takes the largest it comes in that fits, each width being arranged for itself; every widget has a size at most four cells across, so that a phone has one to show ([ADR-0062](../../adr/plugin-frames.md)).
Each widget is a frame with the same document and bridge, `widget=<key>` in place of `page`, its name above it; `init` carries `size`, the size the widget has on this grid, and a `size` message follows when the person changes it or the page narrows past it, so that the bundle lays itself out for the cells (`frame.context.size`, `frame.onSize`).

Over the grid stand the plugins' notices to the person, a line each ([Notices](notices.md)).

There is no default layout.
On a width the person arranged, what they have not seen yet takes the first room reading from the top, at the size it starts at: a project made since, the widgets of a plugin as soon as it is enabled.
Where several arrived, on a page with any width arranged, they take their rooms in the order such a page always had: the widgets placed `home:top`, the projects, then the widgets placed `home:bottom`, so that an arranged page stands as it stood ([ADR-0348](../../adr/pages.md)).
For someone who has arranged nothing, every tile they may see stands in the page's order: the projects first, in rows of their own, and under them the widgets placed `home:top`, then those placed `home:bottom`, each at the size it starts at, at the first room reading from the top ([ADR-0147, ADR-0348](../../adr/pages.md)):
a widget at its `defaultSize` where the grid fits it, else at the largest of its `sizes` that fits, a project an icon on one cell.
The page is the same looked at and being arranged, and no size is chosen for the person: no widget is drawn larger or smaller than that to lead the page or to close a row, and a frame is told the size of the cells it has.
While arranging, a button closes the page up where it has gaps, each tile in the order they are read moved to the first room from the top that the others leave it, each at the size it has, until none moves, so that no tile goes further down and the page grows no longer, which on the page nobody arranged lets a widget in beside the projects' last row,
and another puts the page back as nobody arranged it, every width unarranged and every tile taken off back on it, which Done keeps as `{ hidden: [], layouts: {} }` and Cancel lets go ([ADR-0109](../../adr/pages.md)).
`GET /api/v1/me` answers `home`, `{ hidden: [<tile>, ...], layouts: { "12"?, "8"?, "6"?, "4"?: [{ tile, x, y, size }, ...] } }`, or `null` while they have arranged nothing: the tiles they took off, which stay off, and what they arranged at each width, a tile being `project:<id>` or `widget:<plugin>:<widget>`; `PATCH /api/v1/me` with `home` keeps it.
A width nobody arranged, when another was, reads the same order packed from the top, each tile at the size kept at the other width where this grid has it, else at the size it starts at.

Edit layout opens nothing on the page.
A tile is taken in hand with the mouse, or with a finger that rests on it a moment first, and put down on any cell; empty cells stay empty.
Where it would land shows the tile, faint, and those in the way slide aside as it comes, the nearest first.
On a tile of its own shape, the tiles of that shape between the two places each move one place towards the one it left; a smaller tile gives way to the nearest room, and a larger one stays, the tile landing beside it.
The arrow keys move the tile with the focus a cell, and Delete takes it off.
While the front page is open its tiles keep in the document the order they came in, since a frame moved in the document loads again; the keyboard's order is the page's own from the next load ([ADR-0061](../../adr/pages.md)).
Each tile carries the way off the page and the sizes it comes in; a tile one cell wide, narrower than a row of them, carries one button, the icon pack's "more", labelled with the size it has, that opens the list of its sizes over the tiles, under it or, where the window has no room below, over it.
What was taken off is listed to add back, Done keeps it all and Cancel lets it go.
A tile the person may no longer see, for a role gone or a plugin disabled, is out of sight and comes back where it stood, or at the nearest room where something took its cells since.

## The look

The console's page reads its computed `--sc-*` tokens (the list is `CONSOLE_TOKENS` in the package) and sends them in `init.theme` and in `theme`; the frame's SDK sets them on `:root`, so that a custom console's look reaches its plugins' pages.
A token's value is sent whole, up to `MAX_THEME_VALUE_LENGTH` characters; a longer one is left out, and the frame keeps what its own `console.css` says there, since half a value is none.
`GET /api/v1/plugin-runtime/console.css` is the package's `console.css`, so that the `sc-*` classes work in a frame.
Tokens added to the console's set for plugins: `--sc-color-info` and `--sc-color-info-subtle`; `--sc-color-neutral` and `--sc-color-neutral-subtle`, a state neither good nor bad; `--sc-series-1` to `--sc-series-6`, the colours a series of a chart is drawn in; `--sc-numeric`, the font features for tabular numerals.
A plugin's pages write a moment as the console's do, the day and the time of day, the year only where it is another than this one's, the hour as the language writes one ([ADR-0135](../../adr/pages.md)); a plugin formats its own, and the console does not do it for a frame.
A bar a plugin draws on the progress track (`sc-progress-bar`) takes the series' colours, as the console's own does ([ADR-0138](../../adr/look.md)).
Figures are drawn with the console's charts, parts like the others (the rows `series` to `figures` of the package's catalogue, `src/styles/README.md`; [ADR-0123](../../adr/look.md)):
the frame's `console.css` carries their classes, every measure of a chart is an attribute of an SVG, since the frame's policy, a `style-src` with no `'unsafe-inline'`, refuses a `style` attribute, written in markup or set by `setAttribute`, and leaves alone what a script sets through `element.style`,
as the SDK sets the tokens, and `@skillcdn/console/charts` computes the measures for a plain bundle, where a bundle of React takes the components from `@skillcdn/console`.
A plugin's own classes begin with `pl-<key>-`; `console-plugin check` warns of others, and holds the `sc-*` classes a bundle uses to the parts of the catalogue: a class of one of the console's own pages lays that page out, is that page's alone and changes with it, and is refused in a plugin's.
A page pads itself by `--sc-space-4` on every side, for the shadows of what is in it, which the frame would cut; the frame of a page stands that far outside the page's column, so that the page's first words line up with the tabs above it.
A widget pads nothing: the box the console draws around it does.
The frame's `lang` is the person's language, which the SDK sets at `init` on a document served as `en`, and the console shows the manifest's names in it; the words inside the frame are the plugin's, from `init.language`.
