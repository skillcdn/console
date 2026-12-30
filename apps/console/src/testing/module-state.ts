import { parseSync } from "vite";

// Test support: what a module keeps from one request to the next (ADR-0371). A process that
// serves several workspaces loads every module once, so what stands at the top of one is every
// workspace's at once: a cache there answers one workspace with what another put in. This reads
// a source and says what of it could hold something, so that a test can hold every such place to
// a reason. Not compiled.

/** What the parser hands over, read as loosely as it is walked. */
interface Node {
  readonly type: string;
  readonly [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === "object" && value !== null && typeof (value as Node).type === "string";

const childrenOf = (node: Node): Node[] =>
  Object.values(node).flatMap((value) =>
    Array.isArray(value) ? value.filter(isNode) : isNode(value) ? [value] : [],
  );

const named = (node: unknown): string | undefined =>
  isNode(node) && (node.type === "Identifier" || node.type === "PrivateIdentifier")
    ? (node.name as string)
    : undefined;

/** What a value is written as, without the words that are the compiler's alone. */
function bare(node: Node): Node {
  const inner = node.expression;
  return [
    "TSAsExpression",
    "TSSatisfiesExpression",
    "TSNonNullExpression",
    "TSTypeAssertion",
    "ParenthesizedExpression",
  ].includes(node.type) && isNode(inner)
    ? bare(inner)
    : node;
}

/** The name a chain of members and calls begins with: `a` of `a.b[c].d()`, and `this.b` of `this.b.c`. */
function rootOf(node: Node): string | undefined {
  const one = bare(node);
  if (one.type === "MemberExpression" && isNode(one.object)) {
    return bare(one.object).type === "ThisExpression"
      ? `this.${memberOf(one) ?? "?"}`
      : rootOf(one.object);
  }
  if (one.type === "CallExpression" && isNode(one.callee)) {
    return rootOf(one.callee);
  }
  if (one.type === "ChainExpression" && isNode(one.expression)) {
    return rootOf(one.expression);
  }
  // `new X().y()`: what begins it is the class.
  if (one.type === "NewExpression" && isNode(one.callee)) {
    return rootOf(one.callee);
  }
  return named(one);
}

/** Whether a chain is members alone, so that what is changed at its end is the very thing it begins with, and not what a call of it answered. */
function isOwnPart(node: Node): boolean {
  const one = bare(node);
  return one.type === "MemberExpression" && isNode(one.object)
    ? isOwnPart(one.object)
    : named(one) !== undefined;
}

/** The name of a member asked for, however it is asked. */
const memberOf = (node: Node): string | undefined =>
  node.type === "MemberExpression"
    ? node.computed === true
      ? isNode(node.property) && node.property.type === "Literal"
        ? String(node.property.value)
        : undefined
      : named(node.property)
    : undefined;

/** Values of these are read and never changed, or change nothing that is somebody's. */
const UNCHANGING = new Set(["URL", "TextEncoder", "TextDecoder", "RegExp", "Error"]);
/** What a collection is made with is a table; one made empty is made to be filled. */
const COLLECTIONS = new Set(["Set", "Map"]);
/** The members by which a collection, a list, a table of addresses or bytes are changed. */
const CHANGING = new Set([
  "set",
  "add",
  "delete",
  "clear",
  "push",
  "pop",
  "shift",
  "unshift",
  "splice",
  "sort",
  "reverse",
  "fill",
  "copyWithin",
  "addAddress",
  "addRange",
  "addSubnet",
  "write",
]);
/** The same of bytes, by the kind of number each writes: `writeUInt32BE`, `setFloat64`, `swap16`. */
const CHANGING_BYTES =
  /^(?:write(?:Big)?(?:U?[Ii]nt|Float|Double)|set(?:Big)?(?:Uint|Int|Float)\d|swap\d)/;
const changes = (member: string): boolean => CHANGING.has(member) || CHANGING_BYTES.test(member);
/** The functions of the platform that write to what they are handed, wherever among it. */
const FILLING = new Set([
  "copy",
  "encodeInto",
  "getRandomValues",
  "randomFill",
  "randomFillSync",
  "read",
  "readSync",
  "readv",
  "readvSync",
]);
/** What such a function is handed, each thing by itself where several come in a list or by name. */
function handedIn(given: Node): Node[] {
  const one = bare(given);
  return one.type === "ArrayExpression"
    ? childrenOf(one).flatMap(handedIn)
    : one.type === "ObjectExpression"
      ? childrenOf(one).flatMap(({ value }) => (isNode(value) ? handedIn(value) : []))
      : [one];
}

/** What an assignment writes to: a member itself, or each one a pattern takes apart into. */
function writtenIn(target: Node): Node[] {
  const one = bare(target);
  switch (one.type) {
    case "MemberExpression":
      return [one];
    case "AssignmentPattern":
      return isNode(one.left) ? writtenIn(one.left) : [];
    case "Property":
      return isNode(one.value) ? writtenIn(one.value) : [];
    case "ArrayPattern":
    case "ObjectPattern":
    case "RestElement":
      return childrenOf(one).flatMap(writtenIn);
    default:
      return [];
  }
}

/**
 * Whether what is waited for is a module of these sources, loaded where it stands: it gives what
 * an `import` of it gives, its exports, and what it keeps is said where it is read itself.
 */
const loadsOurOwn = (awaited: Node | undefined): boolean =>
  awaited?.type === "ImportExpression" &&
  isNode(awaited.source) &&
  awaited.source.type === "Literal" &&
  String(awaited.source.value).startsWith(".");

/** Values that are bytes, by what makes one. */
const BYTES =
  /^(?:Buffer|DataView|(?:Shared)?ArrayBuffer|(?:Big)?(?:Uint|Int|Float)\d+(?:Clamped)?Array)$/;
/**
 * Whether bytes are made by their length alone, and not of a content that stands there. They are
 * made to be filled, as a `Set` made empty is, however it is done: a list of the ways to write
 * to them is never whole. What is no list, no text and no call is a length, or may be one.
 */
function isMadeByLength(made: Node): boolean {
  const callee = isNode(made.callee) ? bare(made.callee) : undefined;
  if (made.type === "CallExpression") {
    return (
      callee !== undefined &&
      rootOf(callee) === "Buffer" &&
      /^alloc/.test(memberOf(callee) ?? "alloc")
    );
  }
  const [first] = (made.arguments as unknown[]).filter(isNode).map(bare);
  return (
    BYTES.test(named(callee) ?? "") &&
    !["ArrayExpression", "CallExpression", "TemplateLiteral"].includes(first?.type ?? "") &&
    typeof first?.value !== "string"
  );
}

/** Functions: what stands in one is made anew by each call. */
const FUNCTIONS = ["FunctionExpression", "ArrowFunctionExpression", "FunctionDeclaration"];

/** Why a value made once, as its module is loaded, could keep something; nothing where it could not. */
function keptBy(value: Node | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const one = bare(value);
  if (["NewExpression", "CallExpression"].includes(one.type) && isMadeByLength(one)) {
    return "bytes made by their length, to be filled";
  }
  switch (one.type) {
    case "NewExpression": {
      const made = isNode(one.callee) ? (named(one.callee) ?? "something") : "something";
      const given = Array.isArray(one.arguments) ? one.arguments.length : 0;
      const root = isNode(one.callee) ? rootOf(one.callee) : undefined;
      if (UNCHANGING.has(made) || root === "Intl" || (COLLECTIONS.has(made) && given > 0)) {
        return undefined;
      }
      return `new ${made}`;
    }
    case "CallExpression": {
      const callee = isNode(one.callee) ? bare(one.callee) : undefined;
      // A function called where it stands: what it keeps to itself is kept as long as the module.
      if (callee !== undefined && FUNCTIONS.includes(callee.type)) {
        return "a function called where it stands";
      }
      return `what ${(callee === undefined ? undefined : rootOf(callee)) ?? "a call"}() answers`;
    }
    case "AwaitExpression":
      return loadsOurOwn(isNode(one.argument) ? bare(one.argument) : undefined)
        ? undefined
        : "what was waited for as the module is loaded";
    case "ConditionalExpression":
      return (
        keptBy(isNode(one.consequent) ? one.consequent : undefined) ??
        keptBy(isNode(one.alternate) ? one.alternate : undefined)
      );
    case "LogicalExpression":
      return (
        keptBy(isNode(one.left) ? one.left : undefined) ??
        keptBy(isNode(one.right) ? one.right : undefined)
      );
    // Several values of one: a table of collections is as much a place to keep something.
    case "ObjectExpression":
      return (
        (one.properties as Node[])
          // `...cache()`: what is spread keeps what it closes over.
          .map((property) => property.value ?? property.argument)
          .map((value) => (isNode(value) ? keptBy(value) : undefined))
          .find((said) => said !== undefined)
      );
    case "ArrayExpression":
      return (one.elements as unknown[])
        .map((element) => (isNode(element) ? keptBy(element) : undefined))
        .find((said) => said !== undefined);
    default:
      return undefined;
  }
}

/** Whether a pattern moves as it is asked: with `g` or `y`, `test` and `exec` begin where the last one ended. */
const isMoving = (value: Node | undefined): boolean => {
  const one = value === undefined ? undefined : bare(value);
  const flags = one?.type === "Literal" ? (one.regex as { flags?: string } | undefined)?.flags : "";
  return /[gy]/.test(flags ?? "");
};

/** What a declaration of a module's own scope gives a name to. */
function namesIn(pattern: Node): string[] {
  const name = named(pattern);
  return name !== undefined ? [name] : childrenOf(pattern).flatMap(namesIn);
}

/**
 * What of a source could keep something between two requests, each as `name: why`. The top of
 * the module and the static members of its classes are what is looked at: a `let`, a collection
 * made empty, a value of a class, what a function answers, a table something in the module
 * writes to, its own or one it was given by another, a pattern that moves, and what is said to a
 * module that is somebody else's. That a value is written to is said beside what made it, so that
 * no maker of constants hides it, and bytes made by their length are said to be made to be filled,
 * whoever made them: once, and filled by each request in one line more.
 * A name written to inside a function that has one of its own by that name is said too: whoever
 * reads the module once sees that it is another. What is not seen is a table that goes by a second
 * name or as a parameter's default, or that is handed to a function of these sources which fills
 * it.
 */
export function moduleStateOf(source: string, path = "module.ts"): string[] {
  const { program, errors } = parseSync(path, source);
  if (errors.length > 0) {
    throw new Error(`${path} was not read: ${errors[0]?.message ?? "it holds an error"}`);
  }
  const tree = program as unknown as Node;
  const found: string[] = [];

  // Everything the module changes, by the name the change begins with.
  const changed = new Map<string, string>();
  // The same, of what is changed itself and not what a call of it answers: `a.b.set()`, not `a().set()`.
  const itself = new Map<string, string>();
  const change = (root: string, how: string, target: Node): void => {
    changed.set(root, how);
    if (isOwnPart(target)) {
      itself.set(root, how);
    }
  };
  const asked = new Set<string>();
  // A function of the source's own may be called as one of the platform's is: `read(FILE)`.
  const own = new Set<string>();
  const declares = (node: Node): void => {
    const given = node.type === "VariableDeclarator" && isNode(node.init) ? bare(node.init) : node;
    const name = FUNCTIONS.includes(given.type) ? named(node.id) : undefined;
    if (name !== undefined) {
      own.add(name);
    }
    for (const child of childrenOf(node)) {
      declares(child);
    }
  };
  declares(tree);
  let sets = false;
  const walk = (node: Node): void => {
    // The words that are the compiler's alone change nothing, and are half of a source.
    if (node.type.startsWith("TS") && bare(node) === node && !node.type.startsWith("TSParameter")) {
      return;
    }
    sets ||= SETTING.has(memberOf(node) ?? named(node) ?? "");
    if (
      ["AssignmentExpression", "ForOfStatement", "ForInStatement"].includes(node.type) &&
      isNode(node.left)
    ) {
      for (const target of writtenIn(node.left)) {
        const root = rootOf(target);
        if (root !== undefined) {
          change(root, "is written to", target);
        }
      }
    }
    if (
      node.type === "UpdateExpression" ||
      (node.type === "UnaryExpression" && node.operator === "delete")
    ) {
      const argument = isNode(node.argument) ? bare(node.argument) : undefined;
      const root = argument?.type === "MemberExpression" ? rootOf(argument) : undefined;
      if (argument !== undefined && root !== undefined) {
        change(root, "is written to", argument);
      }
    }
    if (node.type === "CallExpression" && isNode(node.callee)) {
      const callee = bare(node.callee);
      const member = memberOf(callee);
      const root = callee.type === "MemberExpression" ? rootOf(callee.object as Node) : undefined;
      if (root !== undefined && member !== undefined) {
        if (changes(member)) {
          change(root, `is written to by ${member}`, callee.object as Node);
        }
        if (member === "test" || member === "exec") {
          asked.add(root);
        }
      }
      const called = named(callee) ?? "";
      const fills = member ?? (own.has(called) ? "" : called);
      if (FILLING.has(fills)) {
        for (const handed of (node.arguments as unknown[]).filter(isNode).flatMap(handedIn)) {
          const filled = rootOf(handed);
          if (filled !== undefined) {
            change(filled, `is written to by ${fills}`, handed);
          }
        }
      }
      const [first] = node.arguments as unknown[];
      if (
        (root === "Object" || root === "Reflect") &&
        member !== undefined &&
        ["assign", "defineProperty", "defineProperties", "setPrototypeOf", "set"].includes(
          member,
        ) &&
        isNode(first)
      ) {
        const target = rootOf(first);
        if (target !== undefined) {
          change(target, `is written to by ${root}.${member}`, first);
        }
      }
    }
    for (const child of childrenOf(node)) {
      walk(child);
    }
  };
  walk(tree);

  const values = (kind: string, name: string, value: Node | undefined): void => {
    const why =
      kind === "let" || kind === "var"
        ? [kind]
        : [
            keptBy(value),
            changed.get(name),
            isMoving(value) && asked.has(name) ? "a pattern that moves as it is asked" : undefined,
          ];
    found.push(...why.filter((one) => one !== undefined).map((one) => `${name}: ${one}`));
  };
  const classes = (node: Node, name: string): void => {
    const body = isNode(node.body) ? (node.body.body as Node[]) : [];
    for (const member of body) {
      if (member.type === "StaticBlock") {
        found.push(`${name}: a static block`);
      }
      if (
        (member.type !== "PropertyDefinition" && member.type !== "AccessorProperty") ||
        member.static !== true
      ) {
        continue;
      }
      const key = `${name}.${named(member.key) ?? "?"}`;
      const value = isNode(member.value) ? member.value : undefined;
      const why =
        member.readonly === true
          ? [keptBy(value), changed.get(`this.${named(member.key) ?? "?"}`)]
          : ["a static field that may be changed"];
      found.push(...why.filter((one) => one !== undefined).map((one) => `${key}: ${one}`));
    }
  };
  const statement = (node: Node): void => {
    switch (node.type) {
      case "ExportNamedDeclaration":
        if (isNode(node.declaration)) {
          statement(node.declaration);
        }
        return;
      case "ExportDefaultDeclaration":
        if (isNode(node.declaration)) {
          if (/Declaration$/.test(node.declaration.type)) {
            statement(node.declaration);
          } else {
            values("const", "default", node.declaration);
          }
        }
        return;
      case "VariableDeclaration":
        if (node.declare === true) {
          return;
        }
        for (const one of node.declarations as Node[]) {
          for (const name of isNode(one.id) ? namesIn(one.id) : []) {
            values(node.kind as string, name, isNode(one.init) ? one.init : undefined);
          }
          if (isNode(one.init) && bare(one.init).type === "ClassExpression") {
            classes(bare(one.init), (isNode(one.id) ? named(one.id) : undefined) ?? "a class");
          }
        }
        return;
      case "ClassDeclaration": {
        const name = named(node.id) ?? "a class";
        classes(node, name);
        if (itself.has(name)) {
          found.push(`${name}: ${itself.get(name)}`);
        }
        return;
      }
      // A table another module holds is as much kept where it is filled from here.
      case "ImportDeclaration":
        for (const one of node.specifiers as Node[]) {
          const name = named(one.local);
          if (name !== undefined && itself.has(name)) {
            found.push(`${name}: ${itself.get(name)}`);
          }
        }
        return;
      case "FunctionDeclaration": {
        const name = named(node.id);
        if (name !== undefined && changed.has(name)) {
          found.push(`${name}: ${changed.get(name)}`);
        }
        return;
      }
      case "ExportAllDeclaration":
      case "EmptyStatement":
        return;
      // Not a declaration and not an import: something is done as the module is loaded, once
      // for every workspace. Setting another module right is the most of it, and is said.
      default:
        if (!node.type.startsWith("TS")) {
          found.push(
            `${rootOf(isNode(node.expression) ? node.expression : node) ?? node.type}: done as the module is loaded`,
          );
        }
        return;
    }
  };
  for (const node of tree.body as Node[]) {
    statement(node);
  }
  // What is the process's own, written to from wherever it is.
  for (const everyones of ["globalThis", "process", "global"]) {
    if (changed.has(everyones)) {
      found.push(`${everyones}: ${changed.get(everyones)}`);
    }
  }
  if (sets) {
    found.push("a setting of the whole process: is changed");
  }
  return [...new Set(found)];
}

/** What sets a library or the platform right for everything in the process at once. */
const SETTING = new Set([
  "setTypeParser",
  "setGlobalDispatcher",
  "setDefaultResultOrder",
  "setDefaultAutoSelectFamily",
  "setServers",
  "globalAgent",
  "enterWith",
]);
