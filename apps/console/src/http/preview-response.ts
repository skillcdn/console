import { isPreviewEdge, PREVIEW_EDGES, type PreviewEdge } from "@skillcdn/console/api";
import type { Context } from "hono";
import * as z from "zod";
import type { Previews } from "../previews/previews.js";
import { errorBody } from "./app.js";
import { filenameParameters } from "./kept-pictures.js";
import { askedOf } from "./query.js";
import type { AppEnv } from "./request-context.js";

// A picture's preview over the API (ADR-0287): `?preview=<size>` on an address that serves a
// file, asked of the address after it has found the file and decided that the asker may read it,
// so that nothing is read, queued or drawn for anyone else. The preview is answered under its
// own kind, read off its bytes, with the policies every file is served with; where none is drawn,
// the file itself, said so in a header.

/** What an address that serves a file reads of its query: the size of a preview, where one is asked. */
export const previewQuery = z.object({
  preview: z.enum(PREVIEW_EDGES.map((edge) => String(edge))).optional(),
});

/** The size a request asks a preview at, nothing where it asks none, or the refusal of one no size is. */
export function previewAsked(c: Context<AppEnv>): PreviewEdge | undefined | Response {
  const query = askedOf(c, previewQuery);
  if (query.success && query.data.preview === undefined) {
    return undefined;
  }
  const edge = Number(query.data?.preview);
  return isPreviewEdge(edge)
    ? edge
    : c.json(
        errorBody(
          "request.invalid",
          "preview: one of the sizes PREVIEW_EDGES lists, such as 1024.",
        ),
        400,
      );
}

const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg" } as const;

/** A file's name for its preview: the same, under the preview's own kind. */
export function previewName(name: string, type: keyof typeof EXTENSIONS): string {
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  return `${stem}.${EXTENSIONS[type]}`;
}

/**
 * The preview of a picture at the size asked, as the response; nothing where none is drawn, with
 * the headers that say so set for the file that is answered in its place. `load` reads the
 * picture's bytes, once, and only where no preview kept answers.
 */
export async function previewResponse(
  c: Context<AppEnv>,
  previews: Previews,
  picture: { readonly sha256: string; readonly name: string },
  load: () => Promise<Uint8Array>,
  edge: PreviewEdge,
  asker: string,
): Promise<Response | undefined> {
  const answer = await previews.of(picture.sha256, load, edge, asker);
  if (answer.kind === "none") {
    c.header("x-preview", "none");
    c.header("x-preview-reason", answer.reason);
    return undefined;
  }
  c.header("x-preview", String(edge));
  c.header("content-type", answer.type);
  c.header("content-length", String(answer.bytes.byteLength));
  c.header(
    "content-disposition",
    `inline; ${filenameParameters(previewName(picture.name, answer.type))}`,
  );
  c.header("x-content-type-options", "nosniff");
  c.header("content-security-policy", "default-src 'none'; sandbox");
  c.header("cross-origin-resource-policy", "same-origin");
  // A copy of its own: what is kept is kept for the next asker as it is.
  return c.body(new Uint8Array(answer.bytes).buffer);
}

/** A loader that reads once, however often it is asked: the preview's, then the file's in its place. */
export function readOnce(
  read: () => Promise<Uint8Array | undefined>,
): () => Promise<Uint8Array | undefined> {
  let reading: Promise<Uint8Array | undefined> | undefined;
  return () => {
    reading ??= read();
    return reading;
  };
}
