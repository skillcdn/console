import { type ClipboardEvent, type FormEvent, type ReactNode, useRef, useState } from "react";
import { agentLabel } from "../agent-name.js";
import {
  foldersAbove,
  isDocumentPath,
  MAX_DOCUMENT_LENGTH,
  MAX_DOCUMENT_PATH_LENGTH,
  MAX_FILES_PER_DOCUMENT,
  MAX_LINK_LABEL_LENGTH,
  MAX_SEARCH_LENGTH,
  MAX_TITLE_LENGTH,
  nameOf,
  type RestBacklink,
  type RestDocument,
  type RestDocumentFile,
  type RestDocumentSummary,
  type RestDocuments,
  type RestVersion,
  type RestVersionSummary,
} from "../api.js";
import { useWords } from "../i18n/index.js";
import { isPicture, namedFile, placing, unusedName } from "./files.js";
import { Markdown } from "./markdown.js";
import { afterRecorded, takenBy } from "./taken.js";
import { Badge, Button, Callout, cx, formatBytes, PersonChip, Time } from "./ui.js";

// The documents of a project (ADR-0009): a folder with its pages and its folders, the way to
// find pages by their words, one page with its versions, what it links to, what refers to it
// and its files, a picture among them shown where the body names it, and the forms to write and
// attach, a picture pasted into the body attached once the page is written. Each takes its data
// as props and nothing from the network; what people and agents wrote is text or Markdown
// rendered to elements.

/** The folder a path is in, as crumbs from the root: the root, then each folder above, then the name. */
export function DocumentCrumbs(props: {
  readonly path: string;
  readonly folderHref: (folder: string) => string;
  /** The last crumb is a link too, when the page is on something below it. */
  readonly last?: boolean | undefined;
}) {
  const words = useWords();
  const folders = props.path === "" ? [] : foldersAbove(props.path);
  const name = props.path === "" ? undefined : nameOf(props.path);
  return (
    <nav className="sc-doc-crumbs" aria-label={words.docs.folders}>
      <a href={props.folderHref("")}>{words.docs.title}</a>
      {folders.map((folder) => (
        <span key={folder}>
          <span className="sc-crumb-separator" aria-hidden="true">
            /
          </span>
          <a href={props.folderHref(folder)}>{nameOf(folder)}</a>
        </span>
      ))}
      {name !== undefined && (
        <span>
          <span className="sc-crumb-separator" aria-hidden="true">
            /
          </span>
          {props.last === true ? <a href={props.folderHref(props.path)}>{name}</a> : name}
        </span>
      )}
    </nav>
  );
}

/** Who wrote a version, and through which agent, as a chip and a word. */
export function Writer(props: {
  readonly by: RestDocumentSummary["updatedBy"];
  readonly agent: string | null;
}) {
  const words = useWords();
  return (
    <>
      <PersonChip person={props.by} />
      {props.agent !== null && (
        <span
          className="sc-feed-agent"
          title={agentLabel(props.agent) === props.agent ? words.docs.asAgentTitle : props.agent}
        >
          {words.feed.as(agentLabel(props.agent))}
        </span>
      )}
    </>
  );
}

export interface DocumentListProps {
  /** The pages, in the order the server gave them: by title in a folder, the best first in a search. */
  readonly items: readonly RestDocumentSummary[];
  readonly docHref: (path: string) => string;
  readonly empty?: ReactNode;
}

/** The pages of a folder, or found by a search: each with its title, its path, and who wrote it last. */
export function DocumentList(props: DocumentListProps) {
  const words = useWords().docs;
  if (props.items.length === 0) {
    return <>{props.empty ?? null}</>;
  }
  return (
    <ul className="sc-docs" aria-label={words.pages}>
      {props.items.map((document) => (
        <li
          key={document.id}
          className="sc-sheet sc-sheet-large sc-sheet-raised sc-sheet-hover sc-doc-row"
        >
          <a className="sc-doc-title" href={props.docHref(document.path)}>
            {document.title}
          </a>
          {document.archivedAt !== null && <Badge tone="neutral">{words.archived}</Badge>}
          <span className="sc-doc-meta sc-fine">
            <code className="sc-doc-path">{document.path}</code> <span>·</span>{" "}
            <span>{words.version(document.version)}</span> <span>·</span>{" "}
            <Writer by={document.updatedBy} agent={document.agent} />{" "}
            <Time iso={document.updatedAt} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export interface FolderViewProps {
  /** The folder as the server listed it. */
  readonly listing: RestDocuments;
  readonly docHref: (path: string) => string;
  readonly folderHref: (folder: string) => string;
  readonly empty?: ReactNode;
}

/** A folder: its folders, then its pages. */
export function FolderView(props: FolderViewProps) {
  const words = useWords().docs;
  const { listing } = props;
  return (
    <div className="sc-folder">
      {listing.folders.length > 0 && (
        <ul className="sc-folders" aria-label={words.folders}>
          {listing.folders.map((folder) => (
            <li key={folder}>
              <a className="sc-folder-link" href={props.folderHref(folder)}>
                {nameOf(folder)}/
              </a>
            </li>
          ))}
        </ul>
      )}
      <DocumentList
        items={listing.items}
        docHref={props.docHref}
        empty={listing.folders.length === 0 ? props.empty : undefined}
      />
    </div>
  );
}

export interface DocumentSearchProps {
  /** The words searched for now, if any. */
  readonly query?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly onSearch: (query: string) => void;
}

/** The way to find pages by their words. An empty search goes back to the folders. */
export function DocumentSearch(props: DocumentSearchProps) {
  const words = useWords().docs;
  const [query, setQuery] = useState(props.query ?? "");
  return (
    <form
      className="sc-doc-search"
      aria-label={words.searchLabel}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSearch(query.trim());
      }}
    >
      <input
        className="sc-input"
        type="search"
        placeholder={words.searchPlaceholder}
        aria-label={words.searchLabel}
        maxLength={MAX_SEARCH_LENGTH}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      <Button type="submit" size="sm" disabled={props.busy === true}>
        {words.find}
      </Button>
    </form>
  );
}

export interface DocumentFormProps {
  /** The document to write a new version of; left out, a new page is written. */
  readonly document?: RestDocument | undefined;
  /** The folder a new page goes in, as the path's first part. */
  readonly folder?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  readonly onSubmit: (input: {
    readonly path: string;
    readonly title: string;
    readonly body: string;
    /** The version the writing began from; `0` for a new page, which is written over none that stands there. */
    readonly baseVersion?: number | undefined;
    /** The pictures pasted or chosen into the body, to attach once the page is written. */
    readonly files: readonly File[];
  }) => void;
  readonly onCancel?: (() => void) | undefined;
}

/** Writing a page: its path (once), its title, and its body in Markdown. */
export function DocumentForm(props: DocumentFormProps) {
  const words = useWords();
  const form = words.docs.form;
  const existing = props.document;
  const [path, setPath] = useState(
    existing?.path ?? (props.folder === undefined || props.folder === "" ? "" : `${props.folder}/`),
  );
  const [title, setTitle] = useState(existing?.title ?? "");
  const [body, setBody] = useState(existing?.body ?? "");
  const [files, setFiles] = useState<readonly File[]>([]);
  // The page as its writing began, and as it was last sent from here. The page is read again
  // while the form is open, and what another wrote meanwhile is not what this was written from:
  // a write is held to the version of the words the form knows, and refused where they are others.
  const began = useRef(existing);
  const last = useRef<{ readonly title: string; readonly body: string } | undefined>(undefined);
  const ready = title.trim().length > 0 && (existing !== undefined || isDocumentPath(path));

  // A picture pasted or chosen goes with the page, placed in the text where pictures are read,
  // under a name no file of the page has yet; the page carries only so many files.
  const room = MAX_FILES_PER_DOCUMENT - (existing?.files.length ?? 0);
  const add = (chosen: readonly File[]): void => {
    const added: string[] = [];
    let held = files;
    for (const file of chosen) {
      if (!isPicture(file.type) || held.length >= room) {
        continue;
      }
      const taken = [
        ...(existing?.files.map((attached) => attached.file.name) ?? []),
        ...held.map((kept) => kept.name),
      ];
      const name = unusedName(file.name, taken);
      const kept = name === file.name ? file : new File([file], name, { type: file.type });
      held = [...held, kept];
      added.push(name);
    }
    setFiles(held);
    if (added.length > 0) {
      setBody((current) => placing(current, added));
    }
  };
  const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = [...event.clipboardData.files].filter((file) => isPicture(file.type));
    if (pasted.length === 0) {
      return;
    }
    event.preventDefault();
    add(pasted);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) {
      return;
    }
    // Its own words come back as a version of the page where a picture sent after them was refused.
    if (last.current?.title === existing?.title && last.current?.body === existing?.body) {
      began.current = existing;
    }
    last.current = { title: title.trim(), body };
    props.onSubmit({
      path: existing?.path ?? path,
      title: title.trim(),
      body,
      files,
      baseVersion: began.current?.version ?? 0,
    });
  };

  return (
    <form className="sc-form" onSubmit={submit}>
      <label className="sc-field">
        <span className="sc-field-label">{form.path}</span>
        <input
          className="sc-input"
          value={path}
          maxLength={MAX_DOCUMENT_PATH_LENGTH}
          required
          disabled={existing !== undefined}
          placeholder="guides/onboarding"
          onChange={(event) => setPath(event.target.value.trim().toLowerCase())}
        />
        {existing === undefined && <span className="sc-muted">{form.pathHint}</span>}
      </label>
      <label className="sc-field">
        <span className="sc-field-label">{form.title}</span>
        <input
          className="sc-input"
          value={title}
          maxLength={MAX_TITLE_LENGTH}
          required
          onChange={(event) => setTitle(event.target.value)}
        />
      </label>
      <label className="sc-field">
        <span className="sc-field-label">{form.body}</span>
        <textarea
          className="sc-input sc-textarea sc-doc-editor"
          value={body}
          maxLength={MAX_DOCUMENT_LENGTH}
          rows={16}
          placeholder={form.bodyPlaceholder}
          onChange={(event) => setBody(event.target.value)}
          onPaste={paste}
        />
      </label>
      {files.length > 0 && (
        <ul className="sc-chosen-files" aria-label={form.pictures}>
          {files.map((file) => (
            <li key={file.name} className="sc-chosen-file">
              <span>{file.name}</span> <span className="sc-muted">{formatBytes(file.size)}</span>{" "}
              <Button
                variant="ghost"
                size="sm"
                aria-label={form.removeFile(file.name)}
                onClick={() => setFiles((current) => current.filter((held) => held !== file))}
              >
                ×
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="sc-doc-form-pictures">
        <label className="sc-button sc-button-ghost sc-button-sm sc-file-choice">
          {form.addPictures}
          <input
            className="sc-file-input"
            type="file"
            accept="image/*"
            multiple
            onChange={(event) => {
              add([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
          />
        </label>
        <span className="sc-field-hint">{form.pictureHint}</span>
      </div>
      {props.error !== undefined && (
        <p className="sc-form-error" role="alert">
          {props.error}
        </p>
      )}
      <div className="sc-form-actions">
        <Button type="submit" variant="primary" disabled={props.busy === true || !ready}>
          {existing === undefined ? form.write : form.writeVersion}
        </Button>
        {props.onCancel !== undefined && (
          <Button variant="ghost" onClick={props.onCancel}>
            {words.common.cancel}
          </Button>
        )}
      </div>
    </form>
  );
}

/** What refers to a page, each by what people call it, linked where the page knows where. */
function BacklinkItem(props: {
  readonly backlink: RestBacklink;
  readonly docHref: (path: string) => string;
  readonly taskHref?: ((backlink: RestBacklink) => string) | undefined;
  readonly decisionHref?: ((decisionId: string) => string) | undefined;
}) {
  const words = useWords().docs;
  const { backlink } = props;
  if (backlink.kind === "document") {
    return (
      <a href={props.docHref(backlink.path ?? "")}>
        {backlink.title} <code className="sc-doc-path">{backlink.path}</code>
      </a>
    );
  }
  if (backlink.kind === "task") {
    const said = (
      <>
        <span className="sc-card-number">#{backlink.number}</span> {backlink.title}
      </>
    );
    return props.taskHref === undefined ? (
      <span>{said}</span>
    ) : (
      <a href={props.taskHref(backlink)}>{said}</a>
    );
  }
  const said = (
    <>
      {words.decisionPrefix}
      {backlink.title}
    </>
  );
  return props.decisionHref === undefined ? (
    <span>{said}</span>
  ) : (
    <a href={props.decisionHref(backlink.id)}>{said}</a>
  );
}

export interface DocumentFilesProps {
  readonly files: readonly RestDocumentFile[];
  /** Where a file's bytes are read, by its id. */
  readonly fileHref: (file: RestDocumentFile) => string;
  /**
   * Called with a file to attach, and answers whether the console took it: the form keeps the
   * file and its name where it did not. Left out, nothing can be attached here.
   */
  readonly onAttach?: ((file: File, label: string | undefined) => unknown) | undefined;
  readonly busy?: boolean | undefined;
}

/** The files attached to a page, and the way to attach one. */
export function DocumentFiles(props: DocumentFilesProps) {
  const words = useWords().docs;
  const [label, setLabel] = useState("");
  const [chosen, setChosen] = useState<File | undefined>(undefined);
  return (
    <section className="sc-task-section" aria-label={words.files}>
      <h2 className="sc-section-title">{words.files}</h2>
      {props.files.length > 0 && (
        <ul className="sc-link-list">
          {props.files.map((attached) => (
            <li key={attached.id}>
              <a href={props.fileHref(attached)} rel="nofollow ugc">
                {attached.label ?? attached.file.name}
              </a>{" "}
              <span className="sc-muted">
                {attached.label === null ? "" : `${attached.file.name}, `}
                {formatBytes(attached.file.size)}, {words.by}{" "}
              </span>
              <Writer by={attached.addedBy} agent={attached.agent} />{" "}
              <Time iso={attached.createdAt} />
            </li>
          ))}
        </ul>
      )}
      {props.onAttach !== undefined && (
        <form
          className="sc-doc-attach"
          onSubmit={(event) => {
            event.preventDefault();
            if (chosen !== undefined) {
              const sent = { file: chosen, label: label.trim() };
              // The file and its name stay until the console took them: a refusal leaves both
              // in the form, to be sent again, with what went wrong said by the page.
              void takenBy(
                props.onAttach?.(sent.file, sent.label === "" ? undefined : sent.label),
              ).then((taken) => {
                setChosen((current) => (taken && current === sent.file ? undefined : current));
                setLabel((current) => afterRecorded(current, sent.label, taken));
              });
            }
          }}
        >
          <div className="sc-doc-attach-file">
            <label className="sc-button sc-button-secondary sc-file-choice">
              {words.chooseFile}
              <input
                key={chosen === undefined ? "none" : "some"}
                className="sc-file-input"
                type="file"
                aria-label={words.fileToAttach}
                onChange={(event) => setChosen(event.target.files?.[0] ?? undefined)}
              />
            </label>
            <span
              className={cx("sc-small", "sc-doc-attach-chosen", chosen === undefined && "sc-muted")}
            >
              {chosen === undefined ? words.noFileChosen : chosen.name}
            </span>
          </div>
          <input
            className="sc-input"
            placeholder={words.labelPlaceholder}
            maxLength={MAX_LINK_LABEL_LENGTH}
            value={label}
            onChange={(event) => setLabel(event.target.value)}
          />
          <Button
            type="submit"
            variant="primary"
            disabled={chosen === undefined || props.busy === true}
          >
            {words.attach}
          </Button>
        </form>
      )}
    </section>
  );
}

export interface DocumentViewProps {
  readonly document: RestDocument;
  /** An earlier version shown in place of the latest, when a person asked for one. */
  readonly version?: RestVersion | undefined;
  /**
   * The earlier version asked for that is not shown, by its number: one the page has not
   * (`gone`), or one whose read failed. Said over the latest, which is shown in its place.
   */
  readonly unread?: { readonly number: number; readonly gone: boolean } | undefined;
  /** The versions, newest first, when the page has read them. */
  readonly versions?: readonly RestVersionSummary[] | undefined;
  /** Whether the read of the versions failed: said in their place, or over those read before. */
  readonly versionsUnread?: boolean | undefined;
  readonly docHref: (path: string) => string;
  readonly folderHref: (folder: string) => string;
  readonly fileHref: (file: RestDocumentFile) => string;
  /** Where a task that refers to the page is read. */
  readonly taskHref?: ((backlink: RestBacklink) => string) | undefined;
  readonly decisionHref?: ((decisionId: string) => string) | undefined;
  readonly busy?: boolean | undefined;
  readonly error?: string | undefined;
  /** Where the page is edited; left out where the person may not, or the page is archived. */
  readonly editHref?: string | undefined;
  /** Where a version of the page is read, by its number, or the latest again with nothing. */
  readonly versionHref?: ((number: number | undefined) => string) | undefined;
  /** The ways to change the page; each left out where the person may not. */
  readonly onArchive?: (() => void) | undefined;
  readonly onRestore?: (() => void) | undefined;
  /** Attaches a file, and answers whether the console took it. */
  readonly onAttach?: ((file: File, label: string | undefined) => unknown) | undefined;
}

/** One page: its latest version or an earlier one, its links both ways, its files, its versions. */
export function DocumentView(props: DocumentViewProps) {
  const words = useWords();
  const docs = words.docs;
  const { document, version } = props;
  const versions = props.versions ?? [];
  const archived = document.archivedAt !== null;
  // A picture attached to the page is shown where the body names it by its file name, as it is.
  const named = (source: string): string | undefined => {
    const name = namedFile(source);
    const attached = document.files.find(
      (candidate) => candidate.file.name === name && isPicture(candidate.file.contentType),
    );
    return attached === undefined ? undefined : props.fileHref(attached);
  };
  const shown = version ?? {
    number: document.version,
    title: document.title,
    body: document.body,
    author: document.updatedBy,
    agent: document.agent,
    createdAt: document.updatedAt,
  };
  return (
    <article className={cx("sc-doc", archived && "sc-doc-archived")}>
      <DocumentCrumbs path={document.path} folderHref={props.folderHref} />
      <header className="sc-task-header">
        <h1 className="sc-task-title">{shown.title}</h1>
        <div className="sc-task-badges">
          {archived && <Badge tone="neutral">{docs.archived}</Badge>}
          {version !== undefined && version.number !== document.version && (
            <Badge tone="warning">{docs.versionOf(version.number, document.version)}</Badge>
          )}
        </div>
      </header>
      <div className="sc-task-body">
        <div className="sc-task-main">
          {archived && <p className="sc-sheet sc-muted sc-doc-notice">{docs.archivedNotice}</p>}
          {props.error !== undefined && (
            <p className="sc-form-error" role="alert">
              {props.error}
            </p>
          )}
          {version === undefined && props.unread !== undefined && (
            <Callout tone={props.unread.gone ? "warning" : "danger"}>
              {props.unread.gone
                ? docs.noSuchVersion(props.unread.number)
                : docs.versionCouldNotLoad(props.unread.number)}
            </Callout>
          )}
          {shown.body.trim().length > 0 ? (
            <Markdown source={shown.body} docHref={props.docHref} fileSrc={named} />
          ) : (
            <p className="sc-muted">{docs.nothingOnPage}</p>
          )}
        </div>
        <aside className="sc-task-aside" aria-label={docs.facts}>
          <dl className="sc-facts">
            <div>
              <dt>{docs.form.path}</dt>
              <dd>
                <code className="sc-doc-path">{document.path}</code>
              </dd>
            </div>
            <div>
              <dt>{docs.versions}</dt>
              <dd>
                {docs.version(shown.number)}
                {version !== undefined && props.versionHref !== undefined && (
                  <>
                    {" "}
                    · <a href={props.versionHref(undefined)}>{docs.showLatest}</a>
                  </>
                )}
              </dd>
            </div>
            <div>
              <dt>{docs.author}</dt>
              <dd>
                <Writer by={shown.author} agent={shown.agent} /> <Time iso={shown.createdAt} />
              </dd>
            </div>
          </dl>
          {(props.editHref !== undefined ||
            props.onArchive !== undefined ||
            props.onRestore !== undefined) && (
            <div className="sc-task-actions">
              {!archived && props.editHref !== undefined && (
                <a className="sc-button sc-button-secondary" href={props.editHref}>
                  {words.common.edit}
                </a>
              )}
              {!archived && props.onArchive !== undefined && (
                <Button variant="ghost" onClick={props.onArchive} disabled={props.busy === true}>
                  {docs.archive}
                </Button>
              )}
              {archived && props.onRestore !== undefined && (
                <Button onClick={props.onRestore} disabled={props.busy === true}>
                  {docs.restore}
                </Button>
              )}
            </div>
          )}
          {document.links.length > 0 && (
            <section className="sc-task-section" aria-label={docs.refersTo}>
              <h2 className="sc-section-title">{docs.refersTo}</h2>
              <ul className="sc-link-list">
                {document.links.map((link) => (
                  <li key={link.path}>
                    <a href={props.docHref(link.path)}>{link.title ?? link.path}</a>{" "}
                    {link.title === null ? (
                      <span className="sc-muted">{docs.noPageThereYet}</span>
                    ) : (
                      <code className="sc-doc-path">{link.path}</code>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {document.backlinks.length > 0 && (
            <section className="sc-task-section" aria-label={docs.referredToBy}>
              <h2 className="sc-section-title">{docs.referredToBy}</h2>
              <ul className="sc-link-list">
                {document.backlinks.map((backlink) => (
                  <li key={`${backlink.kind}-${backlink.id}`}>
                    <BacklinkItem
                      backlink={backlink}
                      docHref={props.docHref}
                      taskHref={props.taskHref}
                      decisionHref={props.decisionHref}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
          {(document.files.length > 0 || (!archived && props.onAttach !== undefined)) && (
            <DocumentFiles
              files={document.files}
              fileHref={props.fileHref}
              onAttach={archived ? undefined : props.onAttach}
              busy={props.busy}
            />
          )}
          {(versions.length > 0 || props.versionsUnread === true) && (
            <section className="sc-task-section" aria-label={docs.versions}>
              <h2 className="sc-section-title">{docs.versions}</h2>
              {props.versionsUnread === true && (
                <p className="sc-field-hint" role="alert">
                  {docs.versionsCouldNotLoad}
                </p>
              )}
              {versions.length > 0 && (
                <ol className="sc-divided sc-versions">
                  {versions.map((entry) => (
                    <li key={entry.number} className="sc-small sc-version">
                      {props.versionHref === undefined || entry.number === shown.number ? (
                        <span className="sc-version-number">{docs.version(entry.number)}</span>
                      ) : (
                        <a
                          className="sc-version-number"
                          href={props.versionHref(
                            entry.number === document.version ? undefined : entry.number,
                          )}
                        >
                          {docs.version(entry.number)}
                        </a>
                      )}
                      <span className="sc-version-title sc-name">{entry.title}</span>
                      <span className="sc-version-meta sc-fine">
                        <Writer by={entry.author} agent={entry.agent} />{" "}
                        <Time iso={entry.createdAt} />
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          )}
        </aside>
      </div>
    </article>
  );
}
