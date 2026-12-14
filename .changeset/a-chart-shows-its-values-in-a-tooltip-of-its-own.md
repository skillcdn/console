---
"@skillcdn/console": patch
---

Breaking: a plain bundle that writes a chart's markup itself writes it anew, as the last sentence says; whoever draws with `Chart` changes nothing. A chart over time shows the figures under the pointer at once, in a tooltip of its own: the point's name and a row a series, keyed as the legend keys it, and a line wears a dot at the point. The browser's own tooltip, which came after a wait, is gone. The stylesheet shows and places it, inside the plot, with no script and no style on an element, so `Chart` draws it on a console's page, a desk's and in a plugin's frame alike (ADR-0250). A plain bundle that writes the chart's markup itself writes a `div` of the class `sc-chart-point` a point, holding its `sc-chart-tip`, inside one `sc-chart-points` over the marks, as `Chart` does; the class `sc-chart-hit` is gone from `console.css`.
