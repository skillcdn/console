// What changed between two texts, by line, as a feed keeps it and a notification quotes it
// (ADR-0257): unified hunks, a line of context around each change, within a bound of length and
// a bound a line, and said to be cut where a bound cut it. Pure, and of a bounded cost whatever
// the texts: what it compares is what a person or an agent wrote.

/** The bounds a diff is kept within. */
export interface LineDiffBounds {
  /** The most characters of the diff's text. */
  readonly length: number;
  /** The most characters of one line of it, past its mark; a longer line ends in `…`. */
  readonly line: number;
  /** How many unchanged lines stand before and after a change; one where none is said. */
  readonly context?: number;
  /**
   * The most pairs of lines compared to find what stayed. Past it, the lines between the first
   * and the last that differ are told as taken out and put in whole.
   */
  readonly pairs?: number;
}

export interface LineDiff {
  /**
   * The hunks, as a unified diff spells them: `@@ -<line>,<lines> +<line>,<lines> @@`, then each
   * line after a space where it stayed, `-` where it was taken out, `+` where it was put in.
   * Empty where nothing but the ends of lines changed.
   */
  readonly text: string;
  /** How many lines were put in and taken out, of the whole change and not of what `text` holds. */
  readonly added: number;
  readonly removed: number;
  /** Whether a bound cut `text`: a hunk left out or ended early, or a line shortened. */
  readonly cut: boolean;
}

const DEFAULT_PAIRS = 1_000_000;

type Step = " " | "-" | "+";

/** A step with the line it is of, and how many lines of each text stand before it. */
interface Row {
  readonly step: Step;
  readonly line: string;
  readonly old: number;
  readonly new: number;
}

/** A text as its lines, whatever ends them: a change of line ends alone is no change of a line. */
const linesOf = (text: string): string[] => text.split(/\r\n|\n|\r/);

/**
 * How one run of lines becomes another: each line kept, taken out or put in, the longest run of
 * kept lines there is where the two are small enough to compare, and everything taken out then
 * put in where they are not.
 */
function stepsOf(left: readonly string[], right: readonly string[], pairs: number): Step[] {
  const n = left.length;
  const m = right.length;
  // The table below counts in sixteen bits, which the shorter of the two must fit.
  if (n === 0 || m === 0 || n * m > pairs || Math.min(n, m) > 65_535) {
    return [...new Array<Step>(n).fill("-"), ...new Array<Step>(m).fill("+")];
  }
  // Lines as numbers, so that the table compares numbers and never a long line twice.
  const ids = new Map<string, number>();
  const idOf = (line: string): number => {
    const known = ids.get(line);
    if (known !== undefined) {
      return known;
    }
    ids.set(line, ids.size);
    return ids.size - 1;
  };
  const x = Int32Array.from(left, idOf);
  const y = Int32Array.from(right, idOf);
  // kept[i * width + j]: how many lines stay between left from i and right from j.
  const width = m + 1;
  const kept = new Uint16Array((n + 1) * width);
  const at = (i: number, j: number): number => kept[i * width + j] ?? 0;
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      kept[i * width + j] =
        x[i] === y[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const steps: Step[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) {
      steps.push(" ");
      i += 1;
      j += 1;
    } else if (at(i + 1, j) >= at(i, j + 1)) {
      steps.push("-");
      i += 1;
    } else {
      steps.push("+");
      j += 1;
    }
  }
  for (; i < n; i += 1) {
    steps.push("-");
  }
  for (; j < m; j += 1) {
    steps.push("+");
  }
  return steps;
}

/** A line within its bound: whole, or its beginning and `…`, never half of a character of two units. */
function bounded(line: string, most: number): { readonly text: string; readonly cut: boolean } {
  if (line.length <= most) {
    return { text: line, cut: false };
  }
  const last = line.charCodeAt(most - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? most - 1 : most;
  return { text: `${line.slice(0, end)}…`, cut: true };
}

/**
 * What changed from `before` to `after`, by line. The cost is bounded by the bounds given and by
 * the lengths of the two texts, which whoever calls has bounded already.
 */
export function lineDiff(before: string, after: string, bounds: LineDiffBounds): LineDiff {
  const context = Math.max(0, Math.floor(bounds.context ?? 1));
  const a = linesOf(before);
  const b = linesOf(after);
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) {
    head += 1;
  }
  let tail = 0;
  while (
    tail < a.length - head &&
    tail < b.length - head &&
    a[a.length - 1 - tail] === b[b.length - 1 - tail]
  ) {
    tail += 1;
  }
  const steps = stepsOf(
    a.slice(head, a.length - tail),
    b.slice(head, b.length - tail),
    bounds.pairs ?? DEFAULT_PAIRS,
  );
  if (steps.length === 0) {
    return { text: "", added: 0, removed: 0, cut: false };
  }
  // Every step of the middle with the line it is of: the lines before the first change are the
  // same in both texts, so the middle begins `head` lines down each.
  const rows: Row[] = [];
  let old = head;
  let fresh = head;
  for (const step of steps) {
    rows.push({ step, line: (step === "+" ? b[fresh] : a[old]) ?? "", old, new: fresh });
    old += step === "+" ? 0 : 1;
    fresh += step === "-" ? 0 : 1;
  }
  /** A line outside the middle, which stayed: `at` lines down the old text. */
  const stayed = (at: number): Row => ({
    step: " ",
    line: a[at] ?? "",
    old: at,
    new: at < head ? at : at + b.length - a.length,
  });
  // The hunks: each run of changes with the context around it, and two runs one hunk where the
  // lines between them are the context of both.
  const hunks: Row[][] = [];
  let index = 0;
  while (index < rows.length) {
    if (rows[index]?.step === " ") {
      index += 1;
      continue;
    }
    let end = index;
    for (let next = index + 1; next < rows.length; next += 1) {
      if (rows[next]?.step !== " ") {
        end = next;
      } else if (next - end > context * 2) {
        break;
      }
    }
    const hunk: Row[] = [];
    // The context before and after: of the middle where it has enough, and of the lines before
    // the first change and after the last where it has not.
    for (let back = context; back >= 1; back -= 1) {
      const at = index - back;
      const row = at >= 0 ? rows[at] : head + at >= 0 ? stayed(head + at) : undefined;
      if (row !== undefined) {
        hunk.push(row);
      }
    }
    hunk.push(...rows.slice(index, end + 1));
    for (let on = 1; on <= context; on += 1) {
      const at = end + on;
      const row =
        at < rows.length
          ? rows[at]
          : at - rows.length < tail
            ? stayed(a.length - tail + at - rows.length)
            : undefined;
      if (row !== undefined) {
        hunk.push(row);
      }
    }
    hunks.push(hunk);
    index = end + 1;
  }
  // The text, within its bound: a hunk that does not fit whole ends at the last line that does,
  // its head counting the lines it holds, and nothing follows it.
  const headAtMost = "@@ -, +, @@".length + 4 * String(Math.max(a.length, b.length)).length;
  const parts: string[] = [];
  let length = 0;
  let cut = false;
  for (const hunk of hunks) {
    const between = parts.length === 0 ? 0 : 1;
    let room = bounds.length - length - between - headAtMost;
    const lines: { readonly row: Row; readonly text: string }[] = [];
    for (const row of hunk) {
      const line = bounded(row.line, bounds.line);
      const text = `${row.step}${line.text}`;
      if (text.length + 1 > room) {
        break;
      }
      cut = cut || line.cut;
      room -= text.length + 1;
      lines.push({ row, text });
    }
    const first = lines[0]?.row;
    // Context alone tells of no change: a hunk cut before its first change is left out.
    if (first === undefined || !lines.some(({ row }) => row.step !== " ")) {
      cut = true;
      break;
    }
    const olds = lines.filter(({ row }) => row.step !== "+").length;
    const news = lines.filter(({ row }) => row.step !== "-").length;
    // As a unified diff counts: a side with no line is named by the line before it.
    const side = (before: number, count: number) => `${count === 0 ? before : before + 1},${count}`;
    const part = [
      `@@ -${side(first.old, olds)} +${side(first.new, news)} @@`,
      ...lines.map(({ text }) => text),
    ].join("\n");
    parts.push(part);
    length += between + part.length;
    if (lines.length < hunk.length) {
      cut = true;
      break;
    }
  }
  return {
    text: parts.join("\n"),
    added: steps.filter((step) => step === "+").length,
    removed: steps.filter((step) => step === "-").length,
    cut,
  };
}
