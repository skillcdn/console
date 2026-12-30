import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { count, drawn } from "../testing/drawing.js";
import { BarList, Chart, FigureTable, Legend, ShareBar, Sparkline, Stat, Stats } from "./charts.js";

// The charts (ADR-0123) as markup: what is drawn, by which measures, and what a reader who
// cannot see the drawing is told. A measure is an attribute of an SVG and never a style.

const WEEKS = ["Jan 19", "Jan 26", "Feb 2", "Feb 9"];

describe("a figure", () => {
  it("is a number under its name, in a list a reader is told as names and values", () => {
    const html = drawn(
      <Stats label="The close in figures">
        <Stat label="Invoices sent" value="473" />
      </Stats>,
    );
    expect(html).toBe(
      '<dl class="sc-stats" aria-label="The close in figures"><div class="sc-stat"><dt class="sc-stat-label">Invoices sent</dt><dd class="sc-stat-value">473</dd></div></dl>',
    );
  });

  it("says how it changed: the amount with its sign, against what, and in the tone the page gives", () => {
    const good = drawn(
      <Stat
        label="Paid on time"
        value="86%"
        change={{ words: "+4 points", against: "than last month", tone: "good" }}
      />,
    );
    expect(good).toContain(
      '<dd class="sc-stat-change sc-stat-change-good"><span class="sc-stat-delta">+4 points</span> than last month</dd>',
    );
    const bad = drawn(<Stat label="Disputed" value="27" change={{ words: "+9", tone: "bad" }} />);
    expect(bad).toContain(
      '<dd class="sc-stat-change sc-stat-change-bad"><span class="sc-stat-delta">+9</span></dd>',
    );
    // Neither good nor bad where the page does not say: the sign alone says the direction.
    const plain = drawn(<Stat label="Open" value="6" change={{ words: "0" }} />);
    expect(plain).toContain('<dd class="sc-stat-change"><span class="sc-stat-delta">0</span></dd>');
  });

  it("draws the run it came by as a sparkline, an ornament beside the figure's own words", () => {
    const html = drawn(<Stat label="Sent" value="83" trend={[42, 51, 83]} />);
    expect(html).toContain('<dd class="sc-stat-trend"><svg class="sc-spark sc-series-1"');
    expect(html).toContain('aria-hidden="true"');
  });
});

describe("a sparkline", () => {
  it("is a line from amount to amount, the last amount a dot, every place a share of its box", () => {
    const html = drawn(<Sparkline values={[1, 3, 2]} label="Up, then down a little" />);
    expect(html).toBe(
      '<svg class="sc-spark sc-series-1" role="img" aria-label="Up, then down a little" focusable="false">' +
        '<line class="sc-spark-line" x1="0%" y1="88%" x2="50%" y2="12%"></line>' +
        '<line class="sc-spark-line" x1="50%" y1="12%" x2="100%" y2="50%"></line>' +
        '<circle class="sc-spark-dot" cx="100%" cy="50%"></circle></svg>',
    );
  });

  it("is a dot for one amount and nothing for none, in the colour of the series named", () => {
    const one = drawn(<Sparkline values={[4]} series={2} />);
    expect(one).toContain('class="sc-spark sc-series-3"');
    expect(count(one, "<line")).toBe(0);
    expect(one).toContain('<circle class="sc-spark-dot" cx="50%" cy="50%">');
    const none = drawn(<Sparkline values={[]} />);
    expect(none).toBe(
      '<svg class="sc-spark sc-series-1" aria-hidden="true" focusable="false"></svg>',
    );
  });
});

describe("a list of bars", () => {
  const rows = [
    { label: "Northwind Freight", value: 48_200 },
    { label: "Halden Office Supply", value: 24_100 },
    { label: "Quay Street Print", value: 0 },
  ];

  it("gives each row its name, its figure as text and a bar as long as its amount is of the largest", () => {
    const html = drawn(<BarList label="Paid to each supplier" language="en" rows={rows} />);
    expect(html).toContain('<ul class="sc-bars" aria-label="Paid to each supplier">');
    expect(html).toContain(
      '<li class="sc-bars-row"><span class="sc-bars-label">Northwind Freight</span><span class="sc-bars-value">48,200</span>' +
        '<svg class="sc-bars-bar sc-series-1" aria-hidden="true" focusable="false">' +
        '<svg width="100%" height="100%" aria-hidden="true"><rect class="sc-bars-fill" x="-50%" width="150%" height="100%"></rect></svg></svg></li>',
    );
    expect(html).toContain('<svg width="50%" height="100%"');
    // Nothing is no bar: the figure says it.
    expect(html).toContain(
      '<span class="sc-bars-value">0</span><svg class="sc-bars-bar sc-series-1" aria-hidden="true" focusable="false"></svg>',
    );
  });

  it("is numbered for a reader where the order says something", () => {
    const html = drawn(<BarList label="Best" ranked language="en" rows={rows} />);
    expect(html).toContain('<ol class="sc-bars" aria-label="Best">');
  });

  it("leads where a name leads, says what stands after it, and writes a figure the page's way", () => {
    const html = drawn(
      <BarList
        label="How far"
        whole={100}
        rows={[
          {
            label: "Close",
            href: "/tasks/12",
            note: <em>late</em>,
            value: 72,
            words: "72%",
            series: 5,
          },
        ]}
      />,
    );
    expect(html).toContain(
      '<span class="sc-bars-label"><a href="/tasks/12">Close</a> <em>late</em></span><span class="sc-bars-value">72%</span>',
    );
    expect(html).toContain('class="sc-bars-bar sc-series-6"');
    expect(html).toContain('<svg width="72%" height="100%"');
  });

  it("keeps a name of any length whole, a small amount in sight, and a row with no amount", () => {
    const long = "Consolidated Paper and Packaging of the Lower Valley, Incorporated".repeat(4);
    const html = drawn(
      <BarList
        label="Of very different size"
        language="en"
        rows={[
          { label: long, value: 1_204_500 },
          { label: "Small", value: 3 },
          { label: "None", value: undefined },
          { id: "again", label: "Small", value: Number.NaN },
        ]}
      />,
    );
    expect(html).toContain(`<span class="sc-bars-label">${long}</span>`);
    expect(html).toContain('<svg width="1%" height="100%"');
    expect(count(html, "sc-bars-fill")).toBe(2);
    expect(count(html, '<li class="sc-bars-row">')).toBe(4);
  });

  it("takes for a name what the page shows for it, told apart by what the page names the row", () => {
    const html = drawn(
      <BarList
        label="By project"
        rows={[
          { id: "web", label: <b>Web</b>, value: 2, words: "2 done" },
          { id: "docs", label: <b>Docs</b>, value: 1, words: "1 done" },
          { label: <i>No name</i>, value: 0 },
        ]}
      />,
    );
    expect(html).toContain(
      '<span class="sc-bars-label"><b>Web</b></span><span class="sc-bars-value">2 done</span>',
    );
    expect(count(html, '<li class="sc-bars-row">')).toBe(3);
  });

  it("is an empty list for no rows", () => {
    expect(drawn(<BarList label="None" rows={[]} />)).toBe(
      '<ul class="sc-bars" aria-label="None"></ul>',
    );
  });
});

describe("a share", () => {
  it("is one bar with its parts one after the other, a gap between them, and each part's figures as text", () => {
    const html = drawn(
      <ShareBar
        label="How the invoices stand"
        language="en"
        parts={[
          { name: "Paid", value: 300 },
          { name: "Waiting", value: 75 },
          { name: "Disputed", value: 25 },
        ]}
      />,
    );
    expect(html).toContain(
      '<div class="sc-share" role="group" aria-label="How the invoices stand">',
    );
    expect(html).toContain(
      '<rect class="sc-share-part sc-series-1" x="0%" width="75%" height="100%">',
    );
    expect(html).toContain(
      '<rect class="sc-share-part sc-series-2" x="75%" width="18.75%" height="100%">',
    );
    expect(html).toContain(
      '<rect class="sc-share-part sc-series-3" x="93.75%" width="6.25%" height="100%">',
    );
    // A gap where one part ends and the next begins, in the colour of the surface.
    expect(html).toContain('<line class="sc-share-gap" x1="75%" x2="75%" y1="0" y2="100%">');
    expect(count(html, "sc-share-gap")).toBe(2);
    expect(html).toContain(
      '<span class="sc-legend-name">Paid</span><span class="sc-legend-value">300 · 75%</span>',
    );
    expect(html).toContain('<span class="sc-legend-value">25 · 6%</span>');
  });

  it("draws nothing for a whole of nothing, and still names its parts", () => {
    const html = drawn(
      <ShareBar label="Nothing yet" language="en" parts={[{ name: "Paid", value: 0 }]} />,
    );
    expect(count(html, "<rect")).toBe(0);
    expect(html).toContain('<span class="sc-legend-value">0 · 0%</span>');
  });

  it("never says a part that is something is none, nor one that is not all is all", () => {
    const html = drawn(
      <ShareBar
        label="A part far smaller"
        language="en"
        parts={[
          { name: "Paid", value: 99_940, words: "99,940 paid" },
          { name: "Disputed", value: 60 },
        ]}
      />,
    );
    expect(html).toContain('<span class="sc-legend-value">99,940 paid · &gt;99%</span>');
    expect(html).toContain('<span class="sc-legend-value">60 · &lt;1%</span>');
    // The small part is drawn, at the least a mark is drawn at.
    expect(html).toContain(
      '<rect class="sc-share-part sc-series-2" x="99%" width="1%" height="100%">',
    );
  });

  it("wears the neutral past the sixth part", () => {
    const html = drawn(
      <ShareBar
        label="Seven"
        language="en"
        parts={["a", "b", "c", "d", "e", "f", "g"].map((name) => ({ name, value: 1 }))}
      />,
    );
    expect(html).toContain('class="sc-share-part sc-series-6"');
    expect(html).toContain('class="sc-share-part sc-series-rest"');
    expect(html).toContain('class="sc-legend-key sc-series-rest"');
  });
});

describe("a legend", () => {
  it("is each series' colour as a key beside its name, the name in the colour of text", () => {
    const html = drawn(
      <Legend label="The series" items={[{ name: "Sent" }, { name: "Paid", series: 4 }]} />,
    );
    expect(html).toBe(
      '<ul class="sc-legend" aria-label="The series">' +
        '<li class="sc-legend-item"><span class="sc-legend-key sc-series-1" aria-hidden="true"></span><span class="sc-legend-name">Sent</span></li>' +
        '<li class="sc-legend-item"><span class="sc-legend-key sc-series-5" aria-hidden="true"></span><span class="sc-legend-name">Paid</span></li></ul>',
    );
  });

  it("keys a line by a stroke", () => {
    const html = drawn(<Legend mark="line" items={[{ name: "Sent" }]} />);
    expect(html).toContain('class="sc-legend-key sc-legend-key-line sc-series-1"');
  });
});

describe("a table of figures", () => {
  it("is rows by columns, numbers as the language writes them, with what they come to at the foot", () => {
    const html = drawn(
      <FigureTable
        caption="Invoices by week"
        language="en"
        columns={["Week", "Sent", "Paid"]}
        rows={[
          { label: "Jan 19", values: [1042, 30.456] },
          { label: "Jan 26", values: ["none", undefined] },
        ]}
        foot={{ label: "In all", values: [1042, 30.456] }}
      />,
    );
    expect(html).toContain('<div class="sc-figures-box"><table class="sc-figures">');
    expect(html).toContain('<caption class="sc-visually-hidden">Invoices by week</caption>');
    expect(html).toContain(
      '<thead><tr><th scope="col">Week</th><th scope="col">Sent</th><th scope="col">Paid</th></tr></thead>',
    );
    expect(html).toContain('<tr><th scope="row">Jan 19</th><td>1,042</td><td>30.46</td></tr>');
    // Words stand as they are, and where there is no figure the cell is empty.
    expect(html).toContain('<tr><th scope="row">Jan 26</th><td>none</td><td></td></tr>');
    expect(html).toContain(
      '<tfoot><tr><th scope="row">In all</th><td>1,042</td><td>30.46</td></tr></tfoot>',
    );
  });

  it("takes for a row's name what the page shows for it", () => {
    const html = drawn(
      <FigureTable
        caption="By day"
        columns={["Day", "A"]}
        rows={[
          { id: "2026-11-11", label: <time dateTime="2026-11-11">Nov 11</time>, values: ["1"] },
          { label: <i>No name</i>, values: ["2"] },
        ]}
      />,
    );
    expect(html).toContain(
      '<tr><th scope="row"><time dateTime="2026-11-11">Nov 11</time></th><td>1</td></tr><tr><th scope="row"><i>No name</i></th><td>2</td></tr>',
    );
  });

  it("shows its caption where the page asks, and has as many cells as columns whatever a row holds", () => {
    const html = drawn(
      <FigureTable
        caption="Shown"
        captionShown
        columns={["Name", "A"]}
        rows={[{ label: "One", values: [1, 2, 3] }]}
      />,
    );
    expect(html).toContain('<caption class="">Shown</caption>');
    expect(html).toContain('<tr><th scope="row">One</th><td>1</td></tr>');
  });

  it("keeps its columns' heads in place and says them alone where the page shows them elsewhere", () => {
    const html = drawn(
      <FigureTable
        caption="The second day"
        columnsShown={false}
        columns={["Began", "Took"]}
        rows={[{ label: "9:00", values: ["0:12"] }]}
      />,
    );
    // The cells stay, which give the columns their widths; their words are said and not shown.
    expect(html).toContain(
      '<thead class="sc-figures-head-unshown"><tr><th scope="col"><span class="sc-visually-hidden">Began</span></th><th scope="col"><span class="sc-visually-hidden">Took</span></th></tr></thead>',
    );
    expect(drawn(<FigureTable caption="Shown" columns={["Began"]} rows={[]} />)).toContain(
      '<thead><tr><th scope="col">Began</th></tr></thead>',
    );
  });
});

describe("a chart over time", () => {
  it("draws a column a point, from zero to its amount, with the scale beside it and the points' names under it", () => {
    const html = drawn(
      <Chart
        title="Invoices sent by week"
        language="en"
        points={WEEKS}
        series={[{ name: "Sent", values: [25, 50, 0, 100] }]}
      />,
    );
    expect(html).toContain('<figure class="sc-chart">');
    // One series is named by the heading: no legend.
    expect(html).not.toContain('<ul class="sc-legend"');
    // The scale's round amounts, the largest first, and a line across at each.
    expect(html).toContain(
      '<div class="sc-chart-axis"><span class="sc-chart-tick">100</span><span class="sc-chart-tick">75</span><span class="sc-chart-tick">50</span><span class="sc-chart-tick">25</span><span class="sc-chart-tick">0</span></div>',
    );
    expect(html).toContain('<line class="sc-chart-gridline" x1="0" x2="100%" y1="25%" y2="25%">');
    expect(html).toContain(
      '<line class="sc-chart-gridline sc-chart-gridline-zero" x1="0" x2="100%" y1="100%" y2="100%">',
    );
    // A column's box runs from its amount to zero; the shape in it is cut square on zero.
    expect(html).toContain(
      '<svg class="sc-chart-column sc-series-1" aria-hidden="true" focusable="false"><svg y="75%" width="100%" height="25%" aria-hidden="true"><rect class="sc-chart-bar" y="0" width="100%" height="150%"></rect></svg></svg>',
    );
    expect(html).toContain('<svg y="0%" width="100%" height="100%" aria-hidden="true">');
    // Nothing is no column, and still a place among the others.
    expect(count(html, "sc-chart-slot")).toBe(4);
    expect(count(html, "sc-chart-bar")).toBe(3);
    expect(html).toContain(
      '<div class="sc-chart-slot"><svg class="sc-chart-column sc-series-1" aria-hidden="true" focusable="false"></svg></div>',
    );
    expect(html).toContain(
      '<div class="sc-chart-labels"><span class="sc-chart-label sc-chart-label-start">Jan 19</span><span class="sc-chart-label">Jan 26</span><span class="sc-chart-label">Feb 2</span><span class="sc-chart-label sc-chart-label-end">Feb 9</span></div>',
    );
  });

  it("stacks its columns where the page asks: a column a point, the first series at its foot", () => {
    const html = drawn(
      <Chart
        title="Turns by day"
        language="en"
        points={["Mon", "Tue", "Wed"]}
        stacked
        series={[
          { name: "Tool called", values: [6, 0, 3] },
          { name: "No tool called", values: [2, 4, 0] },
        ]}
      />,
    );
    // The scale holds what the series come to together.
    expect(html).toContain('<span class="sc-chart-tick">8</span>');
    // One column a point; each series a segment in its colour, square where another stands on it.
    expect(count(html, '"sc-chart-column"')).toBe(3);
    expect(html).toContain(
      '<svg class="sc-chart-column" aria-hidden="true" focusable="false"><svg class="sc-series-1" y="25%" width="100%" height="75%" aria-hidden="true"><rect class="sc-chart-bar" y="-50%" width="100%" height="200%"></rect></svg><svg class="sc-series-2" y="0%" width="100%" height="25%" aria-hidden="true"><rect class="sc-chart-bar" y="0" width="100%" height="150%"></rect></svg><line class="sc-chart-gap" x1="0" x2="100%" y1="25%" y2="25%"></line></svg>',
    );
    // A series that adds nothing has no segment, and the top one is round.
    expect(html).toContain(
      '<svg class="sc-chart-column" aria-hidden="true" focusable="false"><svg class="sc-series-2" y="50%" width="100%" height="50%" aria-hidden="true"><rect class="sc-chart-bar" y="0" width="100%" height="150%"></rect></svg></svg>',
    );
    // A reader who cannot see it is told each series' own amounts, and the pointer too, in the
    // point's tooltip: its name, then a row a series.
    expect(html).toContain('<th scope="row">Mon</th><td>6</td><td>2</td>');
    expect(html).toContain(
      '<div class="sc-chart-tip"><span class="sc-chart-tip-name">Mon</span>' +
        '<span class="sc-legend-key sc-series-1"></span><span class="sc-legend-name">Tool called</span><span class="sc-legend-value">6</span>' +
        '<span class="sc-legend-key sc-series-2"></span><span class="sc-legend-name">No tool called</span><span class="sc-legend-value">2</span></div>',
    );
    // Stacked, a point is one column: the tooltip stands as near as beside one mark.
    expect(html).toContain('<div class="sc-chart-points">');
  });

  it("draws a series in the colour that is named for it, and in the neutral what is told apart by none", () => {
    const series = [
      { name: "Known", values: [3, 1] },
      { name: "Not known", values: [1, 2], series: -1 },
      { name: "Late", values: [1, 1] },
    ];
    for (const more of [{ stacked: true }, {}, { kind: "line" as const }]) {
      const html = drawn(
        <Chart
          title="Turns by day"
          language="en"
          points={["Mon", "Tue"]}
          series={series}
          {...more}
        />,
      );
      // In the legend, in the drawing and in each point's tooltip alike.
      expect(html).toMatch(/sc-series-rest"[^>]*><\/span><span class="sc-legend-name">Not known/);
      expect(html).toMatch(
        /sc-legend-key[^"]* sc-series-rest"><\/span><span class="sc-legend-name">Not known/,
      );
      expect(html).toMatch(/<(svg|g) class="(sc-chart-column )?sc-series-rest"/);
      // The place of the others among the series is what it was.
      expect(html).not.toContain("sc-series-2");
      expect(html).toMatch(/sc-series-3"[^>]*><\/span><span class="sc-legend-name">Late/);
    }
  });

  it("says its figures to a reader who cannot see it, as a table, and hides the drawing from them", () => {
    const html = drawn(
      <Chart
        title="Invoices sent and paid by week"
        language="en"
        points={WEEKS.slice(0, 2)}
        series={[
          { name: "Sent", values: [1042, 51] },
          { name: "Paid", values: [30, undefined] },
        ]}
      />,
    );
    expect(html).toContain('<div class="sc-chart-frame" aria-hidden="true">');
    expect(html).toContain(
      '<div class="sc-visually-hidden"><table><caption>Invoices sent and paid by week</caption>' +
        '<thead><tr><td></td><th scope="col">Sent</th><th scope="col">Paid</th></tr></thead>' +
        '<tbody><tr><th scope="row">Jan 19</th><td>1,042</td><td>30</td></tr>' +
        '<tr><th scope="row">Jan 26</th><td>51</td><td></td></tr></tbody></table></div>',
    );
    // Two series: a legend, each a box as its columns are.
    expect(html).toContain(
      '<ul class="sc-legend"><li class="sc-legend-item"><span class="sc-legend-key sc-series-1" aria-hidden="true"></span><span class="sc-legend-name">Sent</span></li>',
    );
    // The columns of a point stand side by side, each in its series' colour.
    expect(html).toContain('class="sc-chart-column sc-series-2"');
    // What a point says to the pointer over it, in a tooltip of the console's own (ADR-0250):
    // every series that has an amount there. A point's share of the plot answers the pointer,
    // one after the other over the marks; a point of the second half shows its tooltip before
    // it, so that it stays in the plot, and columns side by side keep it clear of the group.
    expect(html).toContain(
      '<div class="sc-chart-points sc-chart-points-grouped"><div class="sc-chart-point"><div class="sc-chart-tip"><span class="sc-chart-tip-name">Jan 19</span>' +
        '<span class="sc-legend-key sc-series-1"></span><span class="sc-legend-name">Sent</span><span class="sc-legend-value">1,042</span>' +
        '<span class="sc-legend-key sc-series-2"></span><span class="sc-legend-name">Paid</span><span class="sc-legend-value">30</span></div></div>',
    );
    expect(html).toContain(
      '<div class="sc-chart-point sc-chart-point-end"><div class="sc-chart-tip"><span class="sc-chart-tip-name">Jan 26</span>' +
        '<span class="sc-legend-key sc-series-1"></span><span class="sc-legend-name">Sent</span><span class="sc-legend-value">51</span></div></div>',
    );
    // The browser's own tooltip is not asked for beside it.
    expect(html).not.toContain("<title>");
  });

  it("names a point alone in its tooltip where no series has an amount there, and one series by its amount alone", () => {
    const html = drawn(
      <Chart
        title="Invoices sent by week"
        language="en"
        points={["a", "b", "c"]}
        series={[{ name: "Sent", values: [4, undefined, 2] }]}
      />,
    );
    expect(html).toContain(
      '<div class="sc-chart-points"><div class="sc-chart-point"><div class="sc-chart-tip"><span class="sc-chart-tip-name">a</span>' +
        '<span class="sc-chart-tip-only sc-legend-value">4</span></div></div>' +
        '<div class="sc-chart-point"><div class="sc-chart-tip"><span class="sc-chart-tip-name">b</span></div></div>',
    );
    expect(html).not.toContain("<title>");
  });

  it("draws a line from point to point, a dot where it ends, and leaves a gap where a point has no amount", () => {
    const html = drawn(
      <Chart
        title="Hours by week"
        kind="line"
        language="en"
        points={["a", "b", "c", "d", "e"]}
        series={[
          { name: "Close", values: [0, 50, undefined, 100, 100] },
          { name: "Audit", values: [undefined, undefined, 25, undefined, undefined] },
        ]}
      />,
    );
    expect(html).toContain('<g class="sc-series-1">');
    expect(html).toContain(
      '<line class="sc-chart-line" x1="10%" y1="100%" x2="30%" y2="50%"></line>',
    );
    expect(html).toContain('<line class="sc-chart-line" x1="70%" y1="0%" x2="90%" y2="0%"></line>');
    // Two stretches: nothing is drawn across the point that has no amount.
    expect(count(html, 'class="sc-chart-line"')).toBe(2);
    // The dot where the first line ends, and the one amount of the second, which has none beside it.
    expect(html).toContain('<circle class="sc-chart-dot" cx="90%" cy="0%"></circle>');
    expect(html).toContain(
      '<g class="sc-series-2"><circle class="sc-chart-dot" cx="50%" cy="75%"></circle></g>',
    );
    expect(count(html, '<circle class="sc-chart-dot" ')).toBe(2);
    expect(html).toContain('class="sc-legend-key sc-legend-key-line sc-series-2"');
    expect(html).not.toContain("sc-chart-column");
    // Under the pointer a line wears a dot at the point for each series that has an amount
    // there, and the tooltip keys a series by a stroke. Amounts that all stand in the upper
    // half of the plot leave its foot to the tooltip.
    expect(html).toContain(
      '<div class="sc-chart-point"><svg class="sc-chart-marks" aria-hidden="true" focusable="false">' +
        '<circle class="sc-chart-dot sc-series-2" cx="50%" cy="75%"></circle></svg>' +
        '<div class="sc-chart-tip"><span class="sc-chart-tip-name">c</span>' +
        '<span class="sc-legend-key sc-legend-key-line sc-series-2"></span><span class="sc-legend-name">Audit</span><span class="sc-legend-value">25</span></div></div>',
    );
    expect(html).toContain(
      '<div class="sc-chart-point sc-chart-point-end sc-chart-point-low"><svg class="sc-chart-marks" aria-hidden="true" focusable="false">' +
        '<circle class="sc-chart-dot sc-series-1" cx="50%" cy="0%"></circle></svg>' +
        '<div class="sc-chart-tip"><span class="sc-chart-tip-name">d</span>',
    );
    expect(count(html, "sc-chart-marks")).toBe(5);
  });

  it("is a column for one point, and a dot for a line of one point", () => {
    const column = drawn(
      <Chart
        title="One"
        language="en"
        points={["Mar 9"]}
        series={[{ name: "Sent", values: [8] }]}
      />,
    );
    expect(count(column, "sc-chart-bar")).toBe(1);
    expect(column).toContain('<span class="sc-chart-label">Mar 9</span>');
    const line = drawn(
      <Chart
        title="One"
        kind="line"
        language="en"
        points={["Mar 9"]}
        series={[{ name: "Sent", values: [8] }]}
      />,
    );
    expect(count(line, 'class="sc-chart-line"')).toBe(0);
    expect(line).toContain('<circle class="sc-chart-dot" cx="50%" cy="0%"></circle>');
  });

  it("says the words the page gives where no point has an amount, and draws nothing", () => {
    const html = drawn(
      <Chart
        title="Invoices sent by week"
        points={WEEKS}
        series={[{ name: "Sent", values: [undefined, Number.NaN] }]}
        empty="No figures are recorded yet."
      />,
    );
    expect(html).toBe(
      '<figure class="sc-chart"><figcaption class="sc-visually-hidden">Invoices sent by week</figcaption><p class="sc-muted">No figures are recorded yet.</p></figure>',
    );
    expect(drawn(<Chart title="None" points={[]} series={[]} />)).toBe(
      '<figure class="sc-chart"><figcaption class="sc-visually-hidden">None</figcaption></figure>',
    );
  });

  it("holds amounts of very different size and amounts below zero by one scale", () => {
    const sizes = drawn(
      <Chart
        title="Sizes"
        language="en"
        points={["a", "b"]}
        series={[{ name: "Posted", values: [3, 1_204_500] }]}
      />,
    );
    // A scale that reaches ten thousand is marked short; the figures stay in full.
    expect(sizes).toContain('<span class="sc-chart-tick">1.5M</span>');
    expect(sizes).toContain('<span class="sc-chart-tick">500K</span>');
    expect(sizes).toContain(
      '<span class="sc-chart-tip-name">b</span><span class="sc-chart-tip-only sc-legend-value">1,204,500</span>',
    );
    expect(sizes).toContain("<td>1,204,500</td>");
    // The small amount is drawn at the least a mark is drawn at, and never as nothing.
    expect(sizes).toContain('<svg y="99%" width="100%" height="1%" aria-hidden="true">');
    const below = drawn(
      <Chart
        title="Net"
        language="en"
        points={["a", "b"]}
        series={[{ name: "Net", values: [10, -5] }]}
      />,
    );
    expect(below).toContain('<span class="sc-chart-tick">-5</span>');
    // A column below zero hangs from zero, and its shape is cut square there.
    expect(below).toContain(
      '<svg y="66.667%" width="100%" height="33.333%" aria-hidden="true"><rect class="sc-chart-bar" y="-50%" width="100%" height="150%"></rect></svg>',
    );
  });

  it("writes as many of the points' names as fit, fewer in a narrow box, the last always", () => {
    const days = Array.from({ length: 30 }, (_, index) => `Day ${index + 1}`);
    const html = drawn(
      <Chart
        title="By day"
        language="en"
        points={days}
        series={[{ name: "Entries", values: days.map(() => 1) }]}
      />,
    );
    // Six letters and two between: eleven in a wide box, so every third; four in a narrow one,
    // so every ninth, which is every third of those.
    expect(html).toContain('<span class="sc-chart-label sc-chart-label-end">Day 30</span>');
    // Names a step apart are wider than a point's share, in a wide box too: the row says so, and
    // the stylesheet keeps the name at an end inside the chart. Four names that each fit say nothing.
    expect(html).toContain('<div class="sc-chart-labels sc-chart-labels-stepped">');
    expect(html).toContain('<span class="sc-chart-label sc-chart-label-wide">Day 27</span>');
    expect(html).toContain('<span class="sc-chart-label">Day 21</span>');
    expect(html).toContain('<span class="sc-chart-label sc-chart-label-wide"></span>');
    expect(html.match(/<span class="sc-chart-label[^"]*">Day /g)).toHaveLength(10);
  });

  it("leaves its figures to the page that shows them beside it, and says only what it is", () => {
    const html = drawn(
      <Chart
        title="Clicks by week"
        figures="beside"
        language="en"
        points={WEEKS}
        series={[{ name: "Clicks", values: [1, 2, 3, 4] }]}
      />,
    );
    expect(html).toContain(
      '<figure class="sc-chart"><figcaption class="sc-visually-hidden">Clicks by week</figcaption><div class="sc-chart-frame" aria-hidden="true">',
    );
    expect(html).not.toContain("<table");
  });

  it("is shorter where the page asks, writes amounts the page's way, and takes two points of one name", () => {
    const html = drawn(
      <Chart
        title="Short"
        size="short"
        points={["Mon", "Mon"]}
        series={[
          { name: "Hours", values: [1.5, 3] },
          { name: "Hours", values: [2, 1] },
        ]}
        format={(value) => `${value} h`}
      />,
    );
    expect(html).toContain('<figure class="sc-chart sc-chart-short">');
    expect(html).toContain('<span class="sc-chart-tick">3 h</span>');
    expect(html).toContain(
      '<span class="sc-chart-tip-name">Mon</span>' +
        '<span class="sc-legend-key sc-series-1"></span><span class="sc-legend-name">Hours</span><span class="sc-legend-value">1.5 h</span>' +
        '<span class="sc-legend-key sc-series-2"></span><span class="sc-legend-name">Hours</span><span class="sc-legend-value">2 h</span>',
    );
    expect(count(html, "sc-chart-slot")).toBe(2);
  });
});

describe("what the charts are given", () => {
  it("is shown as text, whatever it says", () => {
    const hostile = '<img src=x onerror="alert(1)">';
    const html = drawn(
      <>
        <Chart
          title={hostile}
          language="en"
          points={[hostile]}
          series={[{ name: hostile, values: [1] }]}
        />
        <BarList label={hostile} rows={[{ label: hostile, value: 1, words: hostile }]} />
        <ShareBar label={hostile} parts={[{ name: hostile, value: 1, words: hostile }]} />
        <FigureTable
          caption={hostile}
          columns={[hostile, "A"]}
          rows={[{ label: hostile, values: [hostile] }]}
        />
        <Stats>
          <Stat label={hostile} value={hostile} change={{ words: hostile, against: hostile }} />
        </Stats>
        <Legend items={[{ name: hostile, words: hostile }]} />
        <Sparkline values={[1, 2]} label={hostile} />
      </>,
    );
    expect(html).not.toContain("<img");
    expect(html).toContain("&lt;img src=x onerror=");
  });

  it("is placed by attributes alone: no chart sets a style on an element", async () => {
    const html = drawn(
      <>
        <Chart title="t" points={WEEKS} series={[{ name: "a", values: [1, 2, 3, 4] }]} />
        <Chart
          title="t"
          kind="line"
          points={WEEKS}
          series={[{ name: "a", values: [1, 2, 3, 4] }]}
        />
        <BarList label="b" rows={[{ label: "a", value: 1 }]} />
        <ShareBar label="s" parts={[{ name: "a", value: 1 }]} />
        <Sparkline values={[1, 2]} />
      </>,
    );
    expect(html).not.toContain("style=");
    // Nor does the source: a colour and a size are the stylesheet's, and so that the charts go
    // into a plugin's bundle without the console, the source leans on React and the measures.
    const source = await readFile(fileURLToPath(new URL("./charts.tsx", import.meta.url)), "utf8");
    expect(source).not.toMatch(/style=\{/);
    expect([...source.matchAll(/ from "([^"]+)";$/gm)].map((found) => found[1])).toEqual([
      "react",
      "../charts.js",
    ]);
  });
});
