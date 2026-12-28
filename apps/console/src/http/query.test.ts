import { describe, expect, it } from "vitest";
import { callsOf, nodesOf, type Source, type SourceNode, sourcesIn } from "../testing/sources.js";

// What a route reads of its query is what it declares where it is registered (`query.ts`), which
// the record of what a release keeps is printed from. A route that read another schema fails when
// it is asked; what is held here is that every one is written right, asked by a test or not.

const sources = sourcesIn("http");

/** The schemas some code reads a query by: itself, or through a function that `readers` names. */
function readIn(source: Source, node: SourceNode, readers: ReadonlyMap<string, readonly string[]>) {
  const calls = callsOf(source, nodesOf(node), /^\w+$/);
  return new Set(
    calls.flatMap((call) => {
      const named = source.said(call.callee);
      return named === "askedOf" ? [source.said(call.arguments?.[1])] : (readers.get(named) ?? []);
    }),
  );
}

/** The functions that read a query for the routes that call them, by name: a file's own, then those another file exports. */
function readersOf(source: Source, exported: ReadonlyMap<string, readonly string[]>) {
  const readers = new Map(exported);
  for (const node of source.nodes) {
    const written = node.type === "FunctionDeclaration" ? node : node.init;
    if (written && node.id && written.type.includes("Function")) {
      const read = [...readIn(source, written, exported)];
      if (read.length > 0) {
        readers.set(source.said(node.id), read);
      }
    }
  }
  return readers;
}

describe("a route", () => {
  it("declares the query it reads, and reads the one it declares", () => {
    const exported = new Map(
      sources
        .filter(({ path }) => path === "http/preview-response.ts")
        .flatMap((source) => [...readersOf(source, new Map())]),
    );
    expect(exported.size).toBeGreaterThan(0);
    const wrong: { at: string; declares: string[]; reads: string[] }[] = [];
    let declaring = 0;
    for (const source of sources) {
      const readers = readersOf(source, exported);
      for (const route of callsOf(
        source,
        source.nodes,
        /^app\.(get|post|put|patch|delete|on|all)$/,
      )) {
        const declares = (route.arguments ?? []).flatMap((one) =>
          callsOf(source, [one], /^takes$/).map((call) => source.said(call.arguments?.[0])),
        );
        const reads = [...readIn(source, route, readers)];
        declaring += declares.length;
        if (declares.join() !== reads.join()) {
          wrong.push({ at: `${source.path}:${source.lineOf(route)}`, declares, reads });
        }
      }
    }
    expect(wrong).toEqual([]);
    // Fewer, and the routes are not read as they are written.
    expect(declaring).toBeGreaterThan(40);
  });
});
