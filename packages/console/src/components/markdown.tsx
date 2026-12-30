import type { ReactElement } from "react";
import ReactMarkdown, { type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { RestMention } from "../api.js";
import { isDocumentPath } from "../documents.js";
import { callEnd } from "../mentions.js";
import { namesIn } from "../placed-files.js";
import { firstOf, hasVisibleCharacter } from "../text.js";
import { Boundary } from "./boundary.js";
import { HiddenMark, hiddenIn, hiddenWritten, Shown } from "./hidden.js";
import {
  boundMarks,
  boundNesting,
  drawAsWritten,
  opensDeep,
  type TextNode,
} from "./markdown-written.js";
import { type Picture, PictureThumb, thumbOf } from "./pictures.js";
import { useRemotePictureSrc } from "./remote-pictures.js";
import { personName } from "./ui.js";

// What people and agents write is untrusted. It is rendered as React elements, never as HTML:
// raw HTML in the source stays text, links are limited to a few schemes and open elsewhere,
// and a picture from elsewhere, named over https, is read through the console (ADR-0048),
// lazily and without a referrer, or, where the page says so, not read at all and left a link
// (ADR-0141). A link whose destination is a document's path (ADR-0009) leads to the document's
// page, when the page knows where. What Markdown leaves out of what it draws is drawn as it was
// written (ADR-0359), so that a person sees what an agent reads.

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
  /**
   * Whether a mark stands where the text holds a character that is not shown and that no text a
   * member sends may hold (ADR-0358). For a record that is kept as it was written, whatever is in
   * it; any other text is refused or cleaned of them before it is kept.
   */
  readonly marksHidden?: boolean | undefined;
  /**
   * Whom the text names, as the console read it when it was written (ADR-0338): each is marked
   * where it was read, an agent account as a link to its page. Left out, nobody is.
   */
  readonly mentions?: readonly RestMention[] | undefined;
  /** Where an agent account's page is, by its handle; left out, a name leads nowhere. */
  readonly agentHref?: ((handle: string) => string) | undefined;
}

/** How much of an address is said at the most: a picture within its own may have thousands of characters. */
const MAX_SAID = 1000;

/**
 * What is said where the pointer rests on words whose address the page does not open: the title
 * there may be, and the address, which a reader of the source reads and nothing else would show.
 */
function unopened(address: string, title: string | undefined): string | undefined {
  if (address === "") {
    return title;
  }
  let said = address;
  try {
    said = hiddenWritten(decodeURI(address));
  } catch {
    // Percents that spell no text: the address as it came.
  }
  const most = said.length > MAX_SAID ? `${firstOf(said, MAX_SAID)}…` : said;
  return title === undefined ? most : `${title} (${most})`;
}

/** The address a link says and leads to, where it was made of one and of nothing else. */
const addressIn = (node: TextNode | undefined): string | undefined => {
  const said = node?.children?.length === 1 ? node.children[0]?.value : undefined;
  return said !== undefined && node?.url === `mailto:${said}` ? said : undefined;
};

/** What is drawn as an `@`, itself or as a character's number or name, and the backslashes that make words of one. */
const SIGN = /\\[\\&@]|@|&(?:#0{0,5}64|#[xX]0{0,4}40|commat);/g;

/**
 * Marks whom a text names in the tree of it, at the `@` of each call the console read and at no
 * other, whatever stands there: what called nobody when it was written looks like it. What is a
 * link stays as it is, but where a name that is an address was made one of after its `@`.
 */
function markMentions(root: TextNode, source: string, mentions: readonly RestMention[]): void {
  const calls = new Map(
    mentions.flatMap(({ as, at }, of) => at.map((place) => [place, { as, of }] as const)),
  );
  const words = (value: string): TextNode => ({ type: "text", value });
  // Where in the source the next words drawn are looked for: each `@` in them is the next there.
  let from = 0;
  const callHere = () => {
    let sign: RegExpExecArray | null;
    do {
      SIGN.lastIndex = from;
      sign = SIGN.exec(source);
      from = sign === null ? source.length : sign.index + sign[0].length;
    } while (sign?.[0] === "\\\\" || sign?.[0] === "\\&");
    return sign === null ? undefined : calls.get(sign.index);
  };
  const mark = (node: TextNode, linked: boolean): void => {
    if (node.children === undefined) {
      return;
    }
    const drawn: TextNode[] = [];
    let taken: TextNode | undefined;
    for (const [nth, child] of node.children.entries()) {
      from = child.position?.start.offset ?? from;
      if (child.type === "text" && child.value !== undefined) {
        const text = child.value.normalize();
        let written = 0;
        for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1)) {
          const call = callHere();
          if (call === undefined || linked) {
            continue;
          }
          const last = at === text.length - 1;
          const said = last ? `@${addressIn(node.children[nth + 1]) ?? ""}` : text.slice(at);
          const end = callEnd(said, 0, call.as);
          if (end === undefined || (last && end < said.length)) {
            continue;
          }
          drawn.push(words(text.slice(written, at)), {
            type: "strong",
            children: [words(said.slice(0, end))],
            data: { hProperties: { dataMention: call.of } },
          });
          written = at + end;
          taken = last ? node.children[nth + 1] : undefined;
        }
        drawn.push(written === 0 ? child : words(text.slice(written)));
      } else {
        mark(child, linked || child.type === "link" || child.type === "linkReference");
        if (child !== taken) {
          drawn.push(child);
        }
      }
      from = child.position?.end.offset ?? from;
    }
    node.children = drawn;
  };
  mark(root, false);
}

/** Has what is drawn of a text say where a character stands that is not shown: its words, its code, its HTML, which stays text, and what a picture and a link are called. */
function markHidden(node: TextNode): void {
  const { alt, title } = node.properties ?? {};
  if (typeof alt === "string" || typeof title === "string") {
    node.properties = {
      ...node.properties,
      ...(typeof alt === "string" ? { alt: hiddenWritten(alt) } : {}),
      ...(typeof title === "string" ? { title: hiddenWritten(title) } : {}),
    };
  }
  node.children = node.children?.flatMap((child): readonly TextNode[] => {
    const { type, value } = child;
    if ((type !== "text" && type !== "raw") || value === undefined) {
      markHidden(child);
      return [child];
    }
    return hiddenIn(value).map((part) =>
      typeof part === "string"
        ? { type, value: part }
        : {
            type: "element",
            tagName: "mark",
            properties: { dataHidden: part.codePoint, dataCount: part.count },
            children: [],
          },
    );
  });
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
  const { mentions = [] } = props;
  const markNamed = (root: TextNode): void => {
    if (mentions.length > 0) {
      markMentions(root, props.source, mentions);
    }
  };
  /** Whether a picture is seen where the text names it: itself, or the words that stand for it. */
  const showsPicture = (url: string, alt: string): boolean =>
    props.picturesAsLinks === true
      ? hasVisibleCharacter(alt === "" ? url : alt)
      : files.has(url) || SAFE_IMAGE.test(url) || hasVisibleCharacter(alt);
  const bound = (root: TextNode): void => boundNesting(root, props.source);
  const drawWritten = (root: TextNode): void => drawAsWritten(root, props.source, showsPicture);
  const options: Options = {
    children: props.source,
    remarkPlugins: [
      remarkGfm,
      boundMarks,
      () => bound,
      () => findFiles,
      () => markNamed,
      () => drawWritten,
    ],
    rehypePlugins: props.marksHidden === true ? [() => markHidden] : [],
    // Everything passes through here unchanged; the components below decide what a URL may do.
    urlTransform(url) {
      const file = files.get(url);
      if (file !== undefined) {
        shown.add(file.src);
      }
      return url;
    },
    components: {
      // No Markdown makes one: it stands where `markHidden` put it.
      mark({ node }) {
        const { dataHidden, dataCount } = node?.properties ?? {};
        return <HiddenMark codePoint={String(dataHidden)} count={Number(dataCount)} />;
      },
      strong({ node, children }) {
        const named = mentions[Number(node?.properties.dataMention ?? -1)];
        if (named === undefined) {
          return <strong>{children}</strong>;
        }
        // The name people know them by, where the text calls them by another.
        const name = personName(named);
        const title = name.toLowerCase() === named.as.toLowerCase() ? undefined : name;
        return named.handle !== null && props.agentHref !== undefined ? (
          <a href={props.agentHref(named.handle)} title={title}>
            {children}
          </a>
        ) : (
          <strong title={title}>{children}</strong>
        );
      },
      a({ href, title, children }) {
        if (href === undefined || href === "") {
          return <span title={title}>{children}</span>;
        }
        const file = files.get(href);
        if (file !== undefined) {
          return (
            <a href={file.src} title={title} rel="nofollow ugc">
              {children}
            </a>
          );
        }
        if (href.startsWith("#")) {
          return (
            <a href={href} title={title}>
              {children}
            </a>
          );
        }
        const hash = href.indexOf("#");
        const path = hash < 0 ? href : href.slice(0, hash);
        if (props.docHref !== undefined && isDocumentPath(path)) {
          return (
            <a href={`${props.docHref(path)}${hash < 0 ? "" : href.slice(hash)}`} title={title}>
              {children}
            </a>
          );
        }
        if (SAFE_LINK.test(href)) {
          return (
            <a href={href} title={title} target="_blank" rel="noopener noreferrer nofollow ugc">
              {children}
            </a>
          );
        }
        return <span title={unopened(href, title)}>{children}</span>;
      },
      img({ src, alt, title }) {
        const where = typeof src === "string" ? src : "";
        if (props.picturesAsLinks === true) {
          const words = alt === undefined || alt.length === 0 ? where : alt;
          return SAFE_PICTURE_LINK.test(where) ? (
            <a href={where} title={title} target="_blank" rel="noopener noreferrer nofollow ugc">
              {words}
            </a>
          ) : (
            <span className="sc-prose-image-text" title={unopened(where, title)}>
              {words}
            </span>
          );
        }
        const file = typeof src === "string" ? files.get(src) : undefined;
        if (file !== undefined && props.onOpenPicture !== undefined) {
          return (
            <PictureThumb
              picture={{ ...file, thumb: thumbOf(file.src), alt: alt ?? "" }}
              title={title}
              onOpen={props.onOpenPicture}
            />
          );
        }
        const url =
          file?.src ?? (typeof src === "string" && SAFE_IMAGE.test(src) ? remote(src) : undefined);
        if (url === undefined) {
          return (
            <span className="sc-prose-image-text" title={unopened(where, title)}>
              {alt ?? ""}
            </span>
          );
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
  };
  // Nothing somebody wrote takes the page away from whoever opens it, or holds it up: a text
  // nested too deep to be read as Markdown, or that what reads it gives up on, stands as its
  // words, and so does one that throws later, as what was read of it is drawn.
  const asWritten = (
    <pre>{props.marksHidden === true ? <Shown text={props.source} /> : props.source}</pre>
  );
  let text: ReactElement | undefined;
  try {
    // Called for its answer and not drawn as a component, since what is listed is known by it.
    text = opensDeep(props.source) ? undefined : ReactMarkdown(options);
  } catch {
    shown.clear();
  }
  return {
    text: (
      <div className="sc-prose">
        <Boundary of={props.source} instead={asWritten}>
          {text ?? asWritten}
        </Boundary>
      </div>
    ),
    shown,
  };
}

export function Markdown(props: MarkdownProps) {
  return useMarkdown(props).text;
}
