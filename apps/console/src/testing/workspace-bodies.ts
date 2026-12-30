import * as api from "@skillcdn/console/api";
import * as z from "zod";
import { BY_QUERY } from "./workspace-routes.js";

// Test support: which things a body can name and no request named (ADR-0371). A route declares no
// body where it is registered, so the package's schemas are listened to instead: what each is
// handed as a request is read, held against the fields by which it could name a thing. An id is
// known by its type. A word is known by its name alone, the names a query has for a thing, so
// that a field that names one by a new word is still for whoever adds it to think of. Not compiled.

/** The words a body names a thing by, beside those a query does. */
const NAMING = new Set([
  "project",
  ...Object.keys(BY_QUERY).filter((name) => BY_QUERY[name] !== null),
]);

/** Fields that no request names beside another, each with why nothing is missed by it. */
const ASIDE: Readonly<Record<string, string>> = {
  "restDecisionInputSchema.deciderId": "deciderIds with one in it, and read as that",
  "restAgentPatchSchema.login":
    "given once, to an account made with none, as agents-in-the-cloud.int.test.ts does",
};

interface Said {
  readonly type?: string;
  readonly format?: string;
  readonly properties?: Readonly<Record<string, Said>>;
  readonly items?: Said;
  readonly anyOf?: readonly Said[];
}
const under = (at: string, name: string): string => (at === "" ? name : `${at}.${name}`);

/** The fields of a body by which it could name a thing, each by the names that lead to it. */
function namingIn(said: Said, at = ""): string[] {
  return [
    ...(said.format === "uuid" || (said.type === "string" && NAMING.has(at.split(".").at(-1) ?? ""))
      ? [at]
      : []),
    ...(said.anyOf ?? []).flatMap((one) => namingIn(one, at)),
    ...(said.items === undefined ? [] : namingIn(said.items, at)),
    ...Object.entries(said.properties ?? {}).flatMap(([name, one]) =>
      namingIn(one, under(at, name)),
    ),
  ];
}

/** The fields a body was sent with, by the same names. */
function sentIn(body: unknown, at = ""): string[] {
  if (Array.isArray(body)) {
    return body.flatMap((one) => sentIn(one, at));
  }
  return typeof body !== "object" || body === null
    ? []
    : Object.entries(body).flatMap(([name, one]) => [
        under(at, name),
        ...sentIn(one, under(at, name)),
      ]);
}

export interface Bodies {
  /** How many of the package's schemas read something. */
  readonly read: number;
  /** The fields that could name a thing, of the schemas that read something, and that nothing sent had. */
  unasked(): string[];
}

/** Listens, from now on, to what every schema of the package's API is handed. */
export function listenToBodies(): Bodies {
  const sent = new Map<string, Set<string>>();
  const schemas = Object.entries(api as Readonly<Record<string, unknown>>)
    .filter(([name]) => /^rest\w+Schema$/.test(name))
    .map(([name, one]) => ({ name, schema: one as z.core.$ZodType }));
  for (const { name, schema } of schemas) {
    const read = schema as unknown as { safeParse: (body: unknown, ...more: unknown[]) => unknown };
    const own = read.safeParse;
    read.safeParse = (body, ...more) => {
      const fields = sent.get(name) ?? new Set();
      sent.set(name, fields);
      for (const field of sentIn(body)) {
        fields.add(field);
      }
      return own.call(schema, body, ...more);
    };
  }
  return {
    get read() {
      return sent.size;
    },
    unasked: () =>
      schemas.flatMap(({ name, schema }) => {
        const fields = sent.get(name);
        if (fields === undefined) {
          return [];
        }
        const said = z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) as Said;
        return [...new Set(namingIn(said))]
          .filter((field) => !fields.has(field))
          .map((field) => `${name}.${field}`)
          .filter((field) => !(field in ASIDE));
      }),
  };
}
