import type { ReactElement } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { isDocumentPath } from "../documents.js";
import { namesIn } from "../placed-files.js";
import { type Picture, PictureThumb, thumbOf } from "./pictures.js";
import { useRemotePictureSrc } from "./remote-pictures.js";

// What people and agents write is untrusted. It is rendered as React elements, never as HTML:
// raw HTML in the source stays text, links are limited to a few schemes and open elsewhere,
// and a picture from elsewhere, named over https, is read through the console (ADR-0048),
// lazily and without a referrer, or, where the page says so, not read at all and left a link
// (ADR-0141). A link whose destination is a document's path (ADR-0009) leads to the document's
// page, when the page knows where.

const SAFE_LINK = /^(https?:|mailto:)/i;
const SAFE_IMAGE = /^https:\/\//i;
/** Where a picture left unread may lead whoever opens it: a page, over the web. */
const SAFE_PICTURE_LINK = /^https?:\/\//i;

export interface MarkdownProps {
  readonly source: string;
  /** Where a document of the project is read, by its path; left out, such links stay text. */
  readonly docHref?: ((path: string) => string) | undefined;
  /**
   * Where a picture named in the text is read, when the text comes with files: given the
   * source of `![words](source)`, the address of the file it names, or nothing. A picture that
   * is neither one of those nor over https stays text. A link to such a file leads to it, before
   * any page of that path.
   */
  readonly fileSrc?: ((source: string) => string | undefined) | undefined;
  /**
   * Called when a picture that came with the text is pressed, to show it large over the page;
   * left out, such a picture is only seen where it is.
   */
  readonly onOpenPicture?: ((picture: Picture, opener: HTMLElement) => void) | undefined;
  /**
   * Whether a picture named in the text is left unread: shown as its words, a link to where it
   * is for whoever chooses to open it, and nothing fetched by the page showing the text. For
   * what an agent's session wrote, which nobody looked at before it is shown (ADR-0141).
   */
  readonly picturesAsLinks?: boolean | undefined;
}

/** What the tree of a text is made of, as far as it is read here: as written, then as drawn. */
interface TextNode {
  readonly tagName?: string;
  readonly properties?: Readonly<Record<string, unknown>>;
  readonly value?: string;
  readonly children?: readonly TextNode[];
  url?: string;
}

/**
 * A text drawn, and the address of every file that is seen in it, shown or led to: whoever draws
 * a text that came with files lists the rest of them after it, so that each is seen once.
 */
export function useMarkdown(props: MarkdownProps): {
  readonly text: ReactElement;
  readonly shown: ReadonlySet<string>;
} {
  const remote = useRemotePictureSrc();
  // Where the text leaves pictures unread, no name in it is one of a file.
  const fileSrc = props.picturesAsLinks === true ? undefined : props.fileSrc;
  // The files the text names, each by the address that stands for it in the tree: the one
  // written, with every character of an address's own written out, so that none is read twice.
  const files = new Map<string, { readonly src: string; readonly name: string }>();
  const shown = new Set<string>();
  const findFiles = (node: TextNode): void => {
    const src = node.url === undefined ? undefined : fileSrc?.(node.url);
    if (node.url !== undefined && src !== undefined) {
      const name = namesIn(node.url).at(-1) ?? "";
      node.url = encodeURIComponent(node.url);
      files.set(node.url, { src, name });
    }
    for (const child of node.children ?? []) {
      findFiles(child);
    }
  };
  /** Whether anything of an element is seen: a picture, or words, of signs that draw something. */
  const isSeen = (node: TextNode): boolean => {
    if (node.tagName === "img") {
      const { src, alt } = node.properties ?? {};
      return files.has(String(src)) || SAFE_IMAGE.test(String(src)) || Boolean(alt);
    }
    return node.value !== undefined
      ? /[^\s\p{Default_Ignorable_Code_Point}]/u.test(node.value)
      : (node.children ?? []).some(isSeen);
  };
  // Called for its answer and not drawn as a component, since what is listed is known by it.
  const text = ReactMarkdown({
    children: props.source,
    remarkPlugins: [remarkGfm, () => findFiles],
    // Everything passes through here unchanged; the components below decide what a URL may do.
    urlTransform(url, _, node) {
      const file = files.get(url);
      if (file !== undefined && isSeen(node)) {
        shown.add(file.src);
      }
      return url;
    },
    components: {
      a({ href, children }) {
        if (href === undefined || href === "") {
          return <span>{children}</span>;
        }
        const file = files.get(href);
        if (file !== undefined) {
          return (
            <a href={file.src} rel="nofollow ugc">
              {children}
            </a>
          );
        }
        if (href.startsWith("#")) {
          return <a href={href}>{children}</a>;
        }
        const hash = href.indexOf("#");
        const path = hash < 0 ? href : href.slice(0, hash);
        if (props.docHref !== undefined && isDocumentPath(path)) {
          return (
            <a href={`${props.docHref(path)}${hash < 0 ? "" : href.slice(hash)}`}>{children}</a>
          );
        }
        if (SAFE_LINK.test(href)) {
          return (
            <a href={href} target="_blank" rel="noopener noreferrer nofollow ugc">
              {children}
            </a>
          );
        }
        return <span>{children}</span>;
      },
      img({ src, alt, title }) {
        if (props.picturesAsLinks === true) {
          const where = typeof src === "string" ? src : "";
          const words = alt === undefined || alt.length === 0 ? where : alt;
          return SAFE_PICTURE_LINK.test(where) ? (
            <a href={where} target="_blank" rel="noopener noreferrer nofollow ugc">
              {words}
            </a>
          ) : (
            <span className="sc-prose-image-text">{words}</span>
          );
        }
        const file = typeof src === "string" ? files.get(src) : undefined;
        if (file !== undefined && props.onOpenPicture !== undefined) {
          return (
            <PictureThumb
              picture={{ ...file, thumb: thumbOf(file.src), alt: alt ?? "" }}
              onOpen={props.onOpenPicture}
            />
          );
        }
        const url =
          file?.src ?? (typeof src === "string" && SAFE_IMAGE.test(src) ? remote(src) : undefined);
        if (url === undefined) {
          return <span className="sc-prose-image-text">{alt ?? ""}</span>;
        }
        return (
          <img
            src={url}
            alt={alt ?? ""}
            title={title}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
          />
        );
      },
    },
  });
  return { text: <div className="sc-prose">{text}</div>, shown };
}

export function Markdown(props: MarkdownProps) {
  return useMarkdown(props).text;
}
