import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { parseAst } from "vite";

// The app's own source, read as a program, for a test that holds how something is written
// wherever it is written: a check of every route, say, that no request would reach alone.

/** A node of a program, as far as such a test reads one. */
export interface SourceNode {
  readonly type: string;
  readonly start: number;
  readonly end: number;
  /** What a call calls. */
  readonly callee?: SourceNode;
  /** What a call is given. */
  readonly arguments?: readonly SourceNode[];
  /** What a declaration names. */
  readonly id?: SourceNode | null;
  /** What a variable begins as. */
  readonly init?: SourceNode | null;
}

/** A source of the app: its path under `src/`, its text, every node of it, and a node as it is written. */
export interface Source {
  readonly path: string;
  readonly text: string;
  readonly nodes: readonly SourceNode[];
  said(node: SourceNode | null | undefined): string;
  /** The line a node begins on. */
  lineOf(node: SourceNode): number;
}

const ROOT = fileURLToPath(new URL("..", import.meta.url));

function filesIn(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "testing" ? [] : filesIn(path);
    }
    return entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [path] : [];
  });
}

/** Every node of a program, or of a part of one, a parent ahead of what is in it. */
export function nodesOf(value: unknown): SourceNode[] {
  const found: SourceNode[] = [];
  const walk = (one: unknown): void => {
    if (typeof one !== "object" || one === null) {
      return;
    }
    if ("type" in one && typeof one.type === "string") {
      found.push(one as SourceNode);
    }
    for (const each of Object.values(one)) {
      walk(each);
    }
  };
  walk(value);
  return found;
}

/** A source by its text, for a test of what a reading of one says. */
export const sourceOf = (path: string, text: string): Source => ({
  path,
  text,
  nodes: nodesOf(parseAst(text, { lang: "ts" }).body),
  said: (node) => (node === undefined || node === null ? "" : text.slice(node.start, node.end)),
  lineOf: (node) => text.slice(0, node.start).split("\n").length,
});

/** The sources of the app under a folder of `src/`, the tests and what serves them left out. */
export function sourcesIn(folder: string): Source[] {
  return filesIn(join(ROOT, folder)).map((file) =>
    sourceOf(relative(ROOT, file).replaceAll("\\", "/"), readFileSync(file, "utf8")),
  );
}

/** The calls among some nodes whose callee is written as `named` says. */
export const callsOf = (
  source: Source,
  nodes: readonly SourceNode[],
  named: RegExp,
): SourceNode[] =>
  nodes.filter((node) => node.type === "CallExpression" && named.test(source.said(node.callee)));
