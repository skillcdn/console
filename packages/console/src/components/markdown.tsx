import {
  createContext,
  type ReactElement,
  type ReactNode,
  useContext,
  useRef,
  useState,
} from "react";
import ReactMarkdown, { type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import type { RestMention } from "../api.js";
import { isDocumentPath } from "../documents.js";
import { useWords } from "../i18n/index.js";
import { callEnd } from "../mentions.js";
import { namesIn } from "../placed-files.js";
import { firstOf, hasVisibleCharacter } from "../text.js";
import { Boundary } from "./boundary.js";
import { HiddenMark, hiddenIn, hiddenWritten, MAX_MARKS, Shown } from "./hidden.js";
import { boundWork } from "./markdown-bound.js";
import { lookForWords } from "./markdown-words.js";
import { drawAsWritten, type TextNode } from "./markdown-written.js";
import { type Picture, PictureThumb, thumbOf } from "./pictures.js";
import { useRemotePictureSrc } from "./remote-pictures.js";
import { personName } from "./ui.js";

// What people and agents write is untrusted. It is rendered as React elements, never as HTML:
// raw HTML in the source stays text, links are limited to a few schemes and open elsewhere,
// and a picture from elsewhere, named over https, is read through the console (ADR-0048),
// lazily and without a referrer, or, where the page says so, not read at all and left a link
// (ADR-0141). A link whose destination is a document's path (ADR-0009) leads to the document's
// page, when the page knows where. What Markdown leaves out of what it draws is drawn as it was
// written, and where a word is on the page nowhere the page says so (ADR-0359), so that a person
// sees what an agent reads.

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
function markHidden(node: TextNode, marks = { left: MAX_MARKS }): void {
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
      markHidden(child, marks);
      return [child];
    }
    return hiddenIn(value, marks.left).map((part) => {
      if (typeof part === "string") {
        return { type, value: part };
      }
      marks.left -= 1;
      return {
        type: "element",
        tagName: "mark",
        properties: { dataHidden: part.codePoint, dataCount: part.count },
        children: [],
      };
    });
  });
}

/** What a link and a picture of a text ask as they are drawn: the page around it, as it is then. */
interface Around extends MarkdownProps {
  /** The files the text names, each by the address that stands for it in the tree. */
  readonly files: ReadonlyMap<string, { readonly src: string; readonly name: string }>;
}
const AroundContext = createContext<Around>({ source: "", files: new Map() });

/** A mark where a character is not shown. No Markdown makes one: it stands where `markHidden` put it. */
function Hidden({ node }: ExtraProps) {
  const { dataHidden, dataCount } = node?.properties ?? {};
  return <HiddenMark codePoint={String(dataHidden)} count={Number(dataCount)} />;
}

/** Words that stand out, or whom the text names. */
function Strong({ node, children }: ExtraProps & { readonly children?: ReactNode }) {
  const { mentions, agentHref } = useContext(AroundContext);
  const named = mentions?.[Number(node?.properties.dataMention ?? -1)];
  if (named === undefined) {
    return <strong>{children}</strong>;
  }
  // The name people know them by, where the text calls them by another.
  const name = personName(named);
  const title = name.toLowerCase() === named.as.toLowerCase() ? undefined : name;
  return named.handle !== null && agentHref !== undefined ? (
    <a href={agentHref(named.handle)} title={title}>
      {children}
    </a>
  ) : (
    <strong title={title}>{children}</strong>
  );
}

interface LinkProps {
  readonly href?: string | undefined;
  readonly title?: string | undefined;
  readonly children?: ReactNode;
}

function Link({ href, title, children }: LinkProps) {
  const { files, docHref } = useContext(AroundContext);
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
  if (docHref !== undefined && isDocumentPath(path)) {
    return (
      <a href={`${docHref(path)}${hash < 0 ? "" : href.slice(hash)}`} title={title}>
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
}

interface PictureProps extends ExtraProps {
  readonly src?: string | Blob | undefined;
  readonly alt?: string | undefined;
  readonly title?: string | undefined;
}

function PictureOf({ node, src, alt = "", title }: PictureProps) {
  const { files, source, picturesAsLinks, onOpenPicture } = useContext(AroundContext);
  const remote = useRemotePictureSrc();
  /** The address no picture came from. */
  const [gone, setGone] = useState<string>();
  const where = typeof src === "string" ? src : "";
  const asWords = (words: string) => (
    <span className="sc-prose-image-text" title={unopened(where, title)}>
      {words}
    </span>
  );
  if (picturesAsLinks === true) {
    const words = alt === "" ? where : alt;
    return SAFE_PICTURE_LINK.test(where) ? (
      <a href={where} title={title} target="_blank" rel="noopener noreferrer nofollow ugc">
        {words}
      </a>
    ) : (
      asWords(words)
    );
  }
  const file = files.get(where);
  const url = file?.src ?? (SAFE_IMAGE.test(where) ? remote(where) : undefined);
  if (url === undefined) {
    return asWords(alt);
  }
  // A picture that cannot be had says its words; one with none would be a gap that says nothing.
  if (gone === url) {
    const { start, end } = node?.position ?? {};
    return asWords(source.slice(start?.offset, end?.offset));
  }
  const onError = hasVisibleCharacter(alt) ? undefined : () => setGone(url);
  if (file !== undefined && onOpenPicture !== undefined) {
    return (
      <PictureThumb
        picture={{ ...file, thumb: thumbOf(file.src), alt }}
        title={title}
        onOpen={onOpenPicture}
        onGone={onError}
      />
    );
  }
  return (
    <img
      src={url}
      alt={alt}
      title={title}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={onError}
    />
  );
}

const COMPONENTS: Components = { mark: Hidden, strong: Strong, a: Link, img: PictureOf };

/** What was read and drawn of a text, and what it was made of. */
interface Drawn {
  readonly of: string;
  /** What the page said of each address in it: the file it names, or that it names none. */
  readonly asked: ReadonlyMap<string, string | undefined>;
  readonly files: Around["files"];
  readonly shown: ReadonlySet<string>;
  /** Nothing where the text stands as its source. */
  readonly tree: ReactElement | undefined;
  /** Whether a word of the text is on the page nowhere. */
  readonly misses: boolean;
}

function draw(props: MarkdownProps, of: string): Drawn {
  const { source, picturesAsLinks, mentions = [] } = props;
  const asked = new Map<string, string | undefined>();
  // Each by the address that stands for it in the tree: the one written, with every character of
  // an address's own written out, so that none is read twice.
  const files = new Map<string, { readonly src: string; readonly name: string }>();
  const fileNamed = (url: string): string | undefined => {
    const src = fileOf(props, url);
    asked.set(url, src);
    return src;
  };
  const findFiles = (node: TextNode): void => {
    if (node.url !== undefined) {
      const src = fileNamed(node.url);
      if (src !== undefined) {
        const name = namesIn(node.url).at(-1) ?? "";
        node.url = encodeURIComponent(node.url);
        files.set(node.url, { src, name });
      }
    }
    for (const child of node.children ?? []) {
      findFiles(child);
    }
  };
  const markNamed = (root: TextNode): void => {
    if (mentions.length > 0) {
      markMentions(root, source, mentions);
    }
  };
  /** Whether a picture is seen where the text names it: itself, or the words that stand for it. */
  const showsPicture = (url: string, alt: string): boolean =>
    picturesAsLinks === true
      ? hasVisibleCharacter(alt === "" ? url : alt)
      : fileNamed(url) !== undefined || SAFE_IMAGE.test(url) || hasVisibleCharacter(alt);
  const drawWritten = (root: TextNode): void => drawAsWritten(root, source, showsPicture);
  const words = lookForWords(source);
  try {
    const shown = new Set<string>();
    // Called for its answer and not drawn as a component, since what is listed is known by it.
    const tree = ReactMarkdown({
      children: source,
      remarkPlugins: [
        remarkGfm,
        boundWork(),
        () => markNamed,
        () => drawWritten,
        () => words.read,
        () => findFiles,
      ],
      rehypePlugins: [
        () => words.drawn,
        ...(props.marksHidden === true ? [() => (root: TextNode) => markHidden(root)] : []),
      ],
      // Everything passes through here unchanged; the components decide what a URL may do.
      urlTransform(url) {
        const file = files.get(url);
        if (file !== undefined) {
          shown.add(file.src);
        }
        return url;
      },
      components: COMPONENTS,
    });
    return { of, asked, files, shown, tree, misses: words.missing() };
  } catch {
    // Nothing somebody wrote takes the page away from whoever opens it, or holds it up: a text
    // that takes too long to draw, or that what reads it gives up on, stands as its source.
    return { of, asked, files, shown: new Set(), tree: undefined, misses: false };
  }
}

/** The file an address in a text names. Where the text leaves pictures unread, no name in it is one of a file. */
const fileOf = (props: MarkdownProps, url: string): string | undefined =>
  props.picturesAsLinks === true ? undefined : props.fileSrc?.(url);

/** Under a text a word of which is on the page nowhere: that it is so, and its source, once pressed. */
function Misses(props: { readonly children: ReactNode }) {
  return (
    <details className="sc-prose-misses">
      <summary>{useWords().prose.misses}</summary>
      {props.children}
    </details>
  );
}

/**
 * A text drawn, and the address of every file that is seen in it, shown or led to: whoever draws
 * a text that came with files lists the rest of them after it, so that each is seen once. What
 * was drawn is kept while the text and what the page says of its files are the same: a page is
 * drawn anew for anything that changes on it, and a long text takes its time each time.
 */
export function useMarkdown(props: MarkdownProps): {
  readonly text: ReactElement;
  readonly shown: ReadonlySet<string>;
} {
  const { source, picturesAsLinks, marksHidden, mentions } = props;
  const kept = useRef<Drawn>(undefined);
  const of = JSON.stringify([source, picturesAsLinks, marksHidden, mentions]);
  let drawn = kept.current;
  if (drawn?.of !== of || ![...drawn.asked].every(([url, src]) => fileOf(props, url) === src)) {
    drawn = draw(props, of);
    kept.current = drawn;
  }
  const asWritten = <pre>{marksHidden === true ? <Shown text={source} /> : source}</pre>;
  return {
    text: (
      <div className="sc-prose">
        <AroundContext.Provider value={{ ...props, files: drawn.files }}>
          <Boundary of={source} instead={asWritten}>
            {drawn.tree ?? asWritten}
            {drawn.misses ? <Misses>{asWritten}</Misses> : null}
          </Boundary>
        </AroundContext.Provider>
      </div>
    ),
    shown: drawn.shown,
  };
}

export function Markdown(props: MarkdownProps) {
  return useMarkdown(props).text;
}
