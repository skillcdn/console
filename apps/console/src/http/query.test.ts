import { describe, expect, it } from "vitest";
import { callsOf, nodesOf, type Source, type SourceNode, sourcesIn } from "../testing/sources.js";

// What a route reads of its query is what it declares where it is registered (`query.ts`), which
// the record of what a release keeps is printed from. A route that read another schema fails when
// it is asked; what is held here is that every one is written right, asked by a test or not. The
// same goes for the parts of a form (`form.ts`) and the events of a stream (`stream.ts`).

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

  it("declares the form it reads and the stream it opens, and reads and opens those it declares", () => {
    const wrong: { at: string; declares: string[]; uses: string[] }[] = [];
    const used = new Set<string>();
    const made = new Set<string>();
    for (const source of sources) {
      // The forms and the streams the module makes, by the name of their constant.
      const own = new Set(
        source.nodes.flatMap((node) =>
          node.type === "VariableDeclarator" &&
          node.id &&
          /^(?:takesForm|tells)\(/.test(source.said(node.init ?? undefined))
            ? [source.said(node.id)]
            : [],
        ),
      );
      for (const name of own) {
        made.add(`${source.path} ${name}`);
      }
      const usedIn = (node: SourceNode, within: ReadonlyMap<string, readonly string[]>) =>
        callsOf(source, nodesOf(node), /^\w+(?:\.(?:read|open))?$/).flatMap((call) => {
          const [name = "", method] = source.said(call.callee).split(".");
          return method === undefined ? (within.get(name) ?? []) : own.has(name) ? [name] : [];
        });
      // A form is read by a function its routes share as well.
      const readers = new Map<string, readonly string[]>();
      for (const node of source.nodes) {
        if (node.id && node.init?.type.includes("Function")) {
          readers.set(source.said(node.id), usedIn(node.init, new Map()));
        }
      }
      for (const route of callsOf(source, source.nodes, /^app\.(get|post|put|patch|delete)$/)) {
        const declares = (route.arguments ?? [])
          .map((one) => /^(\w+)\.declared$/.exec(source.said(one))?.[1])
          .filter((name) => name !== undefined);
        const uses = [...new Set(usedIn(route, readers))];
        for (const name of uses) {
          used.add(`${source.path} ${name}`);
        }
        if (declares.join() !== uses.join()) {
          wrong.push({ at: `${source.path}:${source.lineOf(route)}`, declares, uses });
        }
      }
    }
    expect(wrong).toEqual([]);
    expect([...used].sort()).toEqual([...made].sort());
    // Fewer, and the forms and the streams are not read as they are made.
    expect(made.size).toBeGreaterThan(6);
  });
});
