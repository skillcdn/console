# ADR-0250: A chart's values are shown in a tooltip of the console's own, which the stylesheet places

- Status: Accepted
- Date: 2026-12-14
- Amends [ADR-0123](0123-charts-are-parts-placed-by-measures-and-drawn-by-the-stylesheet.md), point 6 in its last sentence and the consequence that followed from it: a point said its figures to the pointer through the browser's own tooltip. The rest of ADR-0123 stands, and this decision is held to it: a chart is placed by measures and drawn by the stylesheet, and no style is set on an element.

## Context

A chart over time answered the pointer with the browser's own tooltip, a `<title>` in the share of the plot a point has. It came late, after the pointer had rested for about a second, it looked like nothing else of the console, and a reader who moved along the columns to compare them read one figure at a time with a wait before each. On the page that shows where an agent account's turns went, the chart is read exactly that way.

ADR-0123 had weighed a tooltip of the console's own and left it out for one reason: one placed by a script would be a place set as a style, which a plugin's frame refuses, and a script that follows the pointer is state in every chart, of no use to a plain bundle that writes the parts' markup itself.

Neither is needed. A point's share of the plot is already an element as wide as the point and as tall as the plot. A tooltip that is its child is placed by the stylesheet from that share, and shown by the stylesheet while the pointer is on it.

## Decision

1. **A chart shows the figures under the pointer in a tooltip of its own, at once.** Over the marks stand the points' shares of the plot, side by side, one a point (`sc-chart-points`, `sc-chart-point`). The share under the pointer is washed, as it was, and shows its tooltip (`sc-chart-tip`): the point's name, then a row a series that has an amount there, its key, its name and its amount, the amounts in one column; a chart of one series shows the amount alone, since its heading names the series. What it says is what the browser's tooltip said. A line wears a dot at the point for each of its series while the pointer is there.
2. **The stylesheet shows it and places it; nothing is scripted and nothing is a style on an element.** The tooltip is in the markup of every point, not displayed, and `:hover` displays it. In a wide chart it stands beside the point it is of, after the point in the first half of the plot and before it in the second, clear of the point's own marks: a group of columns side by side keeps it further off than one mark does. In a narrow one it stands in the corner of the plot away from the pointer. It is inside the plot either way, so nothing around a chart clips it and no page scrolls sideways for it. A line whose amounts at the point all stand in the upper half of the plot has it at the foot. The component names which case a point is by a class (`sc-chart-point-end`, `sc-chart-point-low`, `sc-chart-points-grouped`), computed from the measures; the widths are shares of the chart's own box, read by container units.
3. **The tooltip never takes the pointer.** It lies over the neighbouring points and lets the pointer through to them, so that moving along the chart moves from point to point without the tooltip standing in the way.
4. **It is an element of the `chart` part, and its rows are the legend's.** Its surface is the one a menu opens on, the raised ground with its border and its shadow, read from the tokens; a row's key, name and amount wear the `legend` part's classes, so a series is keyed in the tooltip as it is over the chart. No part and no token is added.
5. **The browser's own tooltip is gone from the chart**, so the two never show together.
6. **A reader who cannot see the chart is told what they were told.** The drawing, the tooltips in it included, is hidden from a screen reader, and the chart's figures stand under it as a table, or beside it where the page shows them. This is as ADR-0123 has it.
7. **Every chart over time has it**, on the console's pages, on a desk's and on a plugin's: it is the component's, and the classes are in `console.css`, which a plugin's frame is given. A plain bundle that writes the part's markup itself gets it by writing the same elements, with no script.

## Consequences

- A chart's markup grows by a tooltip a point. A chart of thirty points and three series is about a hundred and fifty small elements more, none displayed until the pointer is there.
- A plain bundle that wrote the old markup, a `rect` of the class `sc-chart-hit` with a `<title>`, keeps the browser's tooltip and loses the wash under the pointer, whose class is gone from the stylesheet. It gets both back by writing the new elements.
- The tooltip covers what is beside the point while it shows: a neighbouring column's top, a stretch of a line. It is placed clear of the point it is of, and the figures it covers are said by their own points.
- On a touch screen a tap on a point shows its tooltip, as a tap sets what the pointer is over there, and a tap elsewhere takes it away.
- Nothing is reached by the keyboard that was not before: the browser's tooltip was the pointer's alone too, and a point is no stop of the tab key, of which a chart of thirty points would add thirty. A sighted reader without a pointer reads the figures where the page shows them beside the chart. A chart whose points are walked with the arrow keys would be scripted state in the component, and is left until a page asks for it.
- The tooltip stays while the pointer is on its point and cannot be dismissed without moving the pointer; it holds no control and nothing that is not also in the chart's table.
- Rejected: a tooltip that follows the pointer, placed by a script (a style on an element, which a plugin's frame refuses, and state in every chart); a tooltip above the plot (clipped by whatever stands over the chart, and under a page's head where the chart is at the top of the window); the popover of the top layer, as a menu's panel is (opened and placed by a script).
