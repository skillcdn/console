import { PERSON_HEADER, SECRET_HEADER } from "@skillcdn/console/api";
import { describe, expect, it } from "vitest";
import { callsOf, type Source, type SourceNode, sourceOf, sourcesIn } from "../testing/sources.js";
import {
  BY_HEADER,
  CREDENTIALS,
  HEADERS_READ_OTHERWISE,
  QUERIES_READ_BY_THEMSELVES,
  SIGN_INS,
} from "../testing/ways-in.js";

// Every way in a request has beside its path and its body is on a list (ADR-0371), and each list
// is what the sources read: a query past what its route declares, a header, a credential. A route
// that begins to read one is asked by nothing until it is said here what the word stands for.

const sources = sourcesIn("");

/** A request, by the names the sources give one. */
const REQUEST = /(?:^|[.\s(])(?:req|request|raw|incoming)$/;
/** The names of headers the sources write as a word of their own. */
const NAMED: Readonly<Record<string, string>> = { PERSON_HEADER, SECRET_HEADER };

interface Member extends SourceNode {
  readonly object?: SourceNode;
  readonly property?: SourceNode;
}

/** What a source reads of a request by one of some members, each as it is written: the call, with what it is taken apart into or handed to. */
function readOf(source: Source, members: ReadonlySet<string>): SourceNode[] {
  return source.nodes.filter((node: Member) =>
    node.type === "MemberExpression"
      ? members.has(source.said(node.property)) && REQUEST.test(source.said(node.object))
      : // Taken apart: `const { headers } = request`.
        node.type === "VariableDeclarator" &&
        node.id?.type === "ObjectPattern" &&
        REQUEST.test(source.said(node.init)) &&
        [...members].some((member) => new RegExp(`\\b${member}\\b`).test(source.said(node.id))),
  );
}
const isAt = (one: SourceNode | null | undefined, other: SourceNode): boolean =>
  one?.start === other.start && one.end === other.end;
const callOf = (source: Source, callee: SourceNode): SourceNode | undefined =>
  source.nodes.find((node) => node.type === "CallExpression" && isAt(node.callee, callee));
const within = (source: Source, node: SourceNode): string =>
  `${source.path}: ${source.said(node).replace(/\s+/g, " ")}`;

const isIn = (one: SourceNode, other: SourceNode): boolean =>
  one.start >= other.start && one.end <= other.end;
/** What something is read by, member after member and call after call: `new URL(a).searchParams.get("b")` of the `new URL(a)`. */
function readFrom(source: Source, node: SourceNode): SourceNode {
  const outer = source.nodes.find(
    (one: Member) =>
      (one.type === "MemberExpression" && isAt(one.object, node)) ||
      (one.type === "CallExpression" && isAt(one.callee, node)),
  );
  return outer === undefined ? node : readFrom(source, outer);
}
const handedTo = (source: Source, given: SourceNode): SourceNode | undefined =>
  source.nodes.find(
    (node) =>
      (node.type === "CallExpression" || node.type === "NewExpression") &&
      node.arguments?.some((one) => isAt(one, given)),
  );

/**
 * What is read of a whole address, as it is written: what of the address that is made of it,
 * whom it is handed to, or, where it is given a name, each thing that is read by that name in
 * the function it stands in.
 */
function readOfAddress(source: Source, address: SourceNode): SourceNode[] {
  const taker = handedTo(source, address);
  if (taker?.type !== "NewExpression" || source.said(taker.callee) !== "URL") {
    return [taker ?? readFrom(source, address)];
  }
  const read = readFrom(source, taker);
  const named = source.nodes.find(
    (node) => node.type === "VariableDeclarator" && isAt(node.init, read),
  );
  const name = named?.id;
  if (named !== undefined && name?.type === "ObjectPattern") {
    return [named];
  }
  if (read !== taker) {
    return [read];
  }
  if (named === undefined || name?.type !== "Identifier") {
    return [handedTo(source, taker) ?? taker];
  }
  // The smallest function around it is the last that begins before it and ends after it.
  const around = source.nodes.filter((node) => /Function/.test(node.type) && isIn(named, node));
  const scope = around.at(-1);
  const uses = source.nodes.filter(
    (node) =>
      node.type === "Identifier" &&
      source.said(node) === source.said(name) &&
      !isAt(node, name) &&
      (scope === undefined || isIn(node, scope)),
  );
  const reads = uses.flatMap((use) => {
    const outer = readFrom(source, use);
    return outer !== use ? [outer] : (handedTo(source, use) ?? []);
  });
  return [named, ...reads];
}

/** What reads a query or a whole address, and the names it is taken apart into. */
function queriesRead(from: readonly Source[] = sources): string[] {
  return from.flatMap((source) => {
    const read = readOf(source, new Set(["query", "queries", "url"])).flatMap((member: Member) => {
      if (member.type === "MemberExpression" && source.said(member.property) === "url") {
        return readOfAddress(source, member);
      }
      const call = callOf(source, member) ?? member;
      const apart = source.nodes.find(
        (node) =>
          node.type === "VariableDeclarator" &&
          node.id?.type === "ObjectPattern" &&
          isAt(node.init, call),
      );
      return [apart ?? call];
    });
    return read.map((node) => within(source, node));
  });
}
/** The same words in a second place of a source are a second reading, and are said to be. */
const counted = (all: readonly string[]): string[] =>
  sorted(all).map((one) => {
    const times = all.filter((other) => other === one).length;
    return times === 1 ? one : `${one}, ${times} times`;
  });

/** What reads headers: the names of those read by one, and what reads them otherwise. */
function headersRead(): { readonly names: Set<string>; readonly otherwise: Set<string> } {
  const names = new Set<string>();
  const otherwise = new Set<string>();
  for (const source of sources) {
    for (const member of readOf(source, new Set(["header", "headers"]))) {
      // `request.headers.get("host")` is a reading by a name, as `c.req.header("host")` is.
      const outer = source.nodes.find(
        (node: Member) => node.type === "MemberExpression" && isAt(node.object, member),
      );
      const isGet = outer !== undefined && /\.(?:get|has)$/.test(source.said(outer));
      const read = callOf(source, isGet ? outer : member);
      const named = source.said(read?.arguments?.[0]);
      const name = /^"[^"]+"$/.test(named) ? named.slice(1, -1) : NAMED[named];
      if (read !== undefined && name !== undefined) {
        names.add(name);
        continue;
      }
      const handed = source.nodes.find(
        (node) =>
          node.type === "CallExpression" && node.arguments?.some((given) => isAt(given, member)),
      );
      otherwise.add(within(source, read ?? handed ?? outer ?? member));
    }
  }
  return { names, otherwise };
}

const sorted = (all: Iterable<string>): string[] => [...new Set(all)].sort();

describe("a way in", () => {
  it("by a query is what its route declares, or is named with why it names nothing of a workspace's", () => {
    expect(
      counted(queriesRead()),
      "declare what the route reads of its query (`takes`, http/query.ts), or name the reading in QUERIES_READ_BY_THEMSELVES (testing/ways-in.ts) with why nothing of a workspace's is named by it",
    ).toEqual(sorted(Object.keys(QUERIES_READ_BY_THEMSELVES)));
  });

  it("by a whole address is what is read of it or whom it is handed to, each place by itself", () => {
    const read = (body: string): string[] =>
      counted(queriesRead([sourceOf("a.ts", `const f = (request: Request) => { ${body} };`)]));
    expect(read("return pathOf(request.url);")).toEqual(["a.ts: pathOf(request.url)"]);
    expect(read("return known(new URL(request.url).host);")).toEqual([
      "a.ts: new URL(request.url).host",
    ]);
    expect(
      read('pathOf(request.url); const task = new URL(request.url).searchParams.get("task");'),
    ).toEqual(['a.ts: new URL(request.url).searchParams.get("task")', "a.ts: pathOf(request.url)"]);
    expect(read("pathOf(request.url); return () => pathOf(request.url);")).toEqual([
      "a.ts: pathOf(request.url), 2 times",
    ]);
    expect(read('return ask(new URL("/", request.url));')).toEqual([
      'a.ts: ask(new URL("/", request.url))',
    ]);
    // By a name it is given: what is read by the name.
    expect(
      read(
        'const url = new URL(request.url); g(url); url.pathname; return url.searchParams.has("a");',
      ),
    ).toEqual([
      "a.ts: g(url)",
      "a.ts: url = new URL(request.url)",
      "a.ts: url.pathname",
      'a.ts: url.searchParams.has("a")',
    ]);
    expect(read("const { searchParams } = new URL(request.url);")).toEqual([
      "a.ts: { searchParams } = new URL(request.url)",
    ]);
    expect(read("const { url } = request;")).toEqual(["a.ts: { url } = request"]);
    expect(read("return request.url.slice(1);")).toEqual(["a.ts: request.url.slice(1)"]);
  });

  it("by a header is named with what the header stands for", () => {
    const { names, otherwise } = headersRead();
    expect(
      sorted(names),
      "say in BY_HEADER (testing/ways-in.ts) what the header names, so that another workspace's is asked for by it, or that it names nothing",
    ).toEqual(sorted(Object.keys(BY_HEADER)));
    expect(
      sorted(otherwise),
      "say in HEADERS_READ_OTHERWISE (testing/ways-in.ts) what is read there",
    ).toEqual(sorted(Object.keys(HEADERS_READ_OTHERWISE)));
  });

  it("as somebody is a kind of sign-in that is tried at another workspace, or signs nobody in", () => {
    const found = sources.flatMap((source) =>
      callsOf(source, source.nodes, /^(?:newToken|readBearer|readCookie)$/).map((call) =>
        within(source, call),
      ),
    );
    expect(
      sorted(found),
      "say in CREDENTIALS (testing/ways-in.ts) which kind of sign-in it is, and have the test of the wall knock with a new one, or why it signs nobody in",
    ).toEqual(sorted(Object.keys(CREDENTIALS)));
    // And each kind is one the sources make and read.
    const kinds = Object.values(CREDENTIALS).flatMap((one) => (typeof one === "string" ? [] : one));
    expect(sorted(kinds)).toEqual(sorted(SIGN_INS));
  });
});
