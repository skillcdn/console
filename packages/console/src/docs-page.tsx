import { useEffect, useRef, useState } from "react";
import {
  ApiError,
  folderOf,
  type RestBacklink,
  type RestDocument,
  type RestDocumentFile,
  type RestDocuments,
  type RestProject,
  type RestVersion,
  type RestVersionSummary,
} from "./api.js";
import {
  DocumentCrumbs,
  DocumentForm,
  DocumentList,
  DocumentSearch,
  DocumentView,
  FolderView,
} from "./components/documents.js";
import { Button, Callout, EmptyState, Spinner } from "./components/ui.js";
import { type ConsoleData, lastEventOf } from "./data.js";
import { useWords } from "./i18n/index.js";
import {
  type DocsView,
  decisionHref,
  docHref,
  type Navigation,
  projectHref,
  taskHref,
} from "./router.js";
import { projectPath } from "./routes.js";
import { errorWords, saysGone, useAction } from "./use-action.js";

// The Docs page of a project (ADR-0009): the folder or the page the path names, read on its
// own since the tree may be large, and read again whenever the project's feed grows; and the
// view the address asks for (ADR-0010): a search, a form, an earlier version. Part of the
// default composition; a custom console composes the same components its own way.

export interface DocsPageProps {
  readonly project: RestProject;
  /** The path the page is on: a folder, a page, or `""` for the root. */
  readonly path: string;
  /** How the address says the path is shown. */
  readonly view: DocsView;
  readonly data: ConsoleData;
  readonly navigation: Navigation;
}

/** A document the server has no page for, as the page remembers it. */
type Found = RestDocument | null | undefined;

/**
 * In the folder's place, where the path holds no page and no folder: that nothing is here, with
 * the way to write it. A project that takes no writing, an archived one (ADR-0193), is given no
 * way and invited to none: its documents with no page say that, and nothing of a first one.
 */
export function NoPages(props: {
  /** Whether the path is the documents' root. */
  readonly root: boolean;
  /** Where a page is written here; left out where the project takes no writing. */
  readonly writeHref?: string | undefined;
}) {
  const words = useWords().docs;
  if (props.writeHref === undefined) {
    const none = props.root ? words.emptyArchived : words.emptyPath;
    return <EmptyState title={none.title} body={none.body} />;
  }
  const none = props.root ? words.emptyRoot : words.emptyPath;
  return (
    <EmptyState
      title={none.title}
      body={none.body}
      action={
        <a className="sc-button sc-button-secondary" href={props.writeHref}>
          {props.root ? words.newPage : words.writeIt}
        </a>
      }
    />
  );
}

/**
 * Over the folder and the page, or a search, where the read of them failed: said, which is no
 * path without a page and no search that found nothing, with the way to read them again.
 */
export function DocumentsUnread(props: {
  /** What the failure is said as. */
  readonly said: string;
  readonly onAgain: () => void;
}) {
  const words = useWords();
  return (
    <Callout
      tone="danger"
      action={
        <Button size="sm" onClick={props.onAgain}>
          {words.common.tryAgain}
        </Button>
      }
    >
      {props.said}
    </Callout>
  );
}

/**
 * Over a form, what the console refused its write with: where another's page is in its way, with
 * the way to that page, opened apart, so that the form keeps what was written in it.
 */
export function WriteRefused(props: {
  /** What the refusal is said as. */
  readonly said: string;
  /** The code the console refused with, if it answered. */
  readonly code: string | undefined;
  /** Where the page that is there is read. */
  readonly pageHref: string;
}) {
  const words = useWords().docs;
  const stands = props.code === "document.conflict" || props.code === "document.archived";
  return (
    <Callout
      tone="danger"
      intoView
      action={
        stands && (
          <a
            className="sc-button sc-button-secondary sc-button-sm"
            href={props.pageHref}
            target="_blank"
            rel="noopener noreferrer"
          >
            {words.openPage}
          </a>
        )
      }
    >
      {props.said}
    </Callout>
  );
}

export function DocsPage(props: DocsPageProps) {
  const pack = useWords();
  const words = pack.docs;
  const { project, path, view, data, navigation } = props;
  const [listing, setListing] = useState<RestDocuments | undefined>(undefined);
  const [document, setDocument] = useState<Found>(undefined);
  // The versions of a page as last asked for, held with the path they are of, so that one
  // page's are never shown under another: the list, and whether the last read of it failed,
  // which is said over what was read before.
  const [versions, setVersions] = useState<
    | {
        readonly of: string;
        readonly items: readonly RestVersionSummary[] | undefined;
        readonly failed: boolean;
      }
    | undefined
  >(undefined);
  const [version, setVersion] = useState<RestVersion | undefined>(undefined);
  // The earlier version the address asks for that is not shown, by its number: whether the
  // page has none of that number, or the read of it failed, which is another thing.
  const [unread, setUnread] = useState<
    { readonly number: number; readonly gone: boolean } | undefined
  >(undefined);
  // What a search found, by the words it was for, so that no list stands under other words.
  const [results, setResults] = useState<
    { readonly of: string; readonly found: RestDocuments } | undefined
  >(undefined);
  // What a read of the folder and the page failed with, and how often a person asked for it
  // again, which is what reads again; what a search failed with is said apart, as its own, and
  // searched again by a press of its own.
  const [unreadAs, setUnreadAs] = useState<string | undefined>(undefined);
  const [asked, setAsked] = useState(0);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const [searched, setSearched] = useState(0);
  const { busy, error, code, act } = useAction();
  // Where the form of a new page was last sent to; and the page it wrote, where a picture sent
  // after the words was refused: the page is its own by then, and the next write goes on from it.
  const [sentTo, setSentTo] = useState("");
  const begun = useRef<RestDocument | undefined>(undefined);
  const { actions } = data;
  const key = project.key;
  // An archived project's pages are read (ADR-0193): nothing here leads to a form, which the
  // console would refuse what was written in.
  const written = project.archivedAt === null;
  // What last happened to a page of the project.
  const heard = lastEventOf(data, (event) => event.documentId !== null);
  const isNew = view.kind === "new";
  useEffect(() => {
    if (!isNew) {
      begun.current = undefined;
    }
  }, [isNew]);
  const wanted = view.kind === "read" ? view.version : undefined;
  const query = view.kind === "search" ? view.q : undefined;
  const latest = document?.version;
  /** The read of the folder and the page that is under way. */
  const reading = useRef<AbortController | undefined>(undefined);
  /**
   * Shows a page as a change of it was answered: not over another one the person went on to
   * meanwhile. A read under way may hold the page as it was before: it is given up for another.
   */
  const show = (changed: RestDocument) => {
    setDocument((shown) => (shown?.path === changed.path ? changed : shown));
    if (reading.current !== undefined) {
      reading.current.abort();
      reading.current = undefined;
      setAsked((count) => count + 1);
    }
  };

  // The folder and the page at the path, asked for again whenever a page of the project changed,
  // and when a person asks after a read that failed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the feed's last event and `asked` are the triggers
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    reading.current = controller;
    setUnreadAs(undefined);
    const load = async () => {
      const [folder, found] = await Promise.all([
        actions.documents({ folder: path }, signal),
        path === ""
          ? Promise.resolve<Found>(null)
          : actions.document(path, signal).catch((failure: unknown): Found => {
              if (failure instanceof ApiError && failure.code === "document.not_found") {
                return null;
              }
              throw failure;
            }),
      ]);
      if (signal.aborted) {
        return;
      }
      reading.current = undefined;
      setListing(folder);
      setDocument(found);
      if (found !== null && found !== undefined) {
        actions
          .documentVersions(path, signal)
          .then((answer) => {
            if (!signal.aborted) {
              setVersions({ of: path, items: answer.items, failed: false });
            }
          })
          .catch(() => {
            if (!signal.aborted) {
              setVersions((held) => ({
                of: path,
                items: held?.of === path ? held.items : undefined,
                failed: true,
              }));
            }
          });
      } else {
        setVersions(undefined);
      }
    };
    load().catch((failure: unknown) => {
      if (!signal.aborted) {
        setUnreadAs(errorWords(failure, words.couldNotLoad, pack));
      }
    });
    return () => controller.abort();
  }, [actions, path, heard, asked]);

  // The earlier version the address asks for, once the page is known.
  useEffect(() => {
    setUnread(undefined);
    if (wanted === undefined || latest === undefined) {
      setVersion(undefined);
      return;
    }
    const controller = new AbortController();
    actions
      .documentVersion(path, wanted, controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) {
          setVersion(answer);
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setUnread({ number: wanted, gone: saysGone(failure) });
        }
      });
    return () => controller.abort();
  }, [actions, path, wanted, latest]);

  // The search the address asks for, over all the project's pages, and asked for again when a
  // person asks after one that failed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `searched` is the trigger
  useEffect(() => {
    setProblem(undefined);
    if (query === undefined) {
      setResults(undefined);
      return;
    }
    const controller = new AbortController();
    actions
      .documents({ q: query }, controller.signal)
      .then((answer) => {
        if (!controller.signal.aborted) {
          setResults({ of: query, found: answer });
        }
      })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) {
          setProblem(errorWords(failure, words.searchFailed, pack));
        }
      });
    return () => controller.abort();
  }, [actions, pack, query, words, searched]);

  const toDoc = (target: string) => docHref(key, target);
  const toFolder = (folder: string) => docHref(key, folder);
  const toFile = (file: RestDocumentFile) => `${projectPath(key, "docs", path)}/files/${file.id}`;
  const toTask = (backlink: RestBacklink) =>
    backlink.number === null ? projectHref(key) : taskHref(key, backlink.number);
  const toDecision = (decisionId: string) => decisionHref(key, decisionId);
  /** The plain address of what the page is on. */
  const here = toDoc(path);
  // The pictures put into the body are attached once the page is written, one request each.
  const attachAll = async (
    at: string,
    files: readonly File[],
    written: RestDocument,
  ): Promise<RestDocument> => {
    let page = written;
    for (const file of files) {
      page = await actions.attachDocumentFile(at, {
        name: file.name,
        bytes: file,
        ...(file.type === "" ? {} : { contentType: file.type }),
      });
    }
    return page;
  };
  const page = document !== null && document !== undefined ? document : undefined;
  /** The folder a new page goes in: this one, or the one the page shown is in. */
  const folder = page === undefined ? path : folderOf(path);

  const search = (typed: string) =>
    navigation.go(typed === "" ? here : docHref(key, path, { kind: "search", q: typed }));

  const head = (
    <>
      <div className="sc-page-head">
        <h1 className="sc-page-title">{words.title}</h1>
        {written && !isNew && (
          <a className="sc-button sc-button-primary" href={docHref(key, folder, { kind: "new" })}>
            {words.newPage}
          </a>
        )}
      </div>
      <DocumentSearch key={query ?? ""} query={query} busy={busy} onSearch={search} />
      {unreadAs !== undefined && (
        <DocumentsUnread said={unreadAs} onAgain={() => setAsked((count) => count + 1)} />
      )}
      {problem !== undefined && (
        <DocumentsUnread said={problem} onAgain={() => setSearched((count) => count + 1)} />
      )}
      {error !== undefined && (
        <WriteRefused
          said={isNew && code === "document.conflict" ? words.taken : error}
          code={isNew || view.kind === "edit" ? code : undefined}
          pageHref={isNew ? toDoc(sentTo) : here}
        />
      )}
    </>
  );

  if (view.kind === "search") {
    const found = results?.of === view.q ? results.found : undefined;
    return (
      <>
        {head}
        <section aria-label={words.found}>
          <h2 className="sc-section-title">{words.pagesWith(view.q)}</h2>
          {found === undefined ? (
            // A search that failed is said in the head, and nothing waits under it.
            problem === undefined && (
              <div className="sc-loading">
                <Spinner label={words.searching} />
              </div>
            )
          ) : (
            <DocumentList
              items={found.items}
              docHref={toDoc}
              empty={<EmptyState title={words.noPageHasWords} />}
            />
          )}
        </section>
      </>
    );
  }

  if (isNew) {
    return (
      <>
        {head}
        <section className="sc-panel" aria-label={words.newPageAria}>
          <DocumentForm
            folder={folder}
            busy={busy}
            onSubmit={(input) =>
              void act(
                async () => {
                  setSentTo(input.path);
                  const own = begun.current?.path === input.path ? begun.current : undefined;
                  const written = await actions.writeDocument(input.path, {
                    title: input.title,
                    body: input.body,
                    baseVersion: own?.version ?? input.baseVersion,
                  });
                  begun.current = written;
                  return attachAll(written.path, input.files, written);
                },
                (written) => navigation.replace(toDoc(written.path)),
              )
            }
            onCancel={() => navigation.back(here)}
          />
        </section>
      </>
    );
  }

  if (document === undefined && listing === undefined) {
    // A read that failed is said in the head, and nothing waits under it.
    return (
      <>
        {head}
        {unreadAs === undefined && (
          <div className="sc-loading">
            <Spinner label={words.loading} />
          </div>
        )}
      </>
    );
  }

  if (page !== undefined) {
    if (view.kind === "edit") {
      return (
        <>
          {head}
          <section className="sc-panel" aria-label={words.editPageAria}>
            <DocumentForm
              document={page}
              busy={busy}
              onSubmit={(input) =>
                void act(
                  async () => {
                    const written = await actions.writeDocument(page.path, {
                      title: input.title,
                      body: input.body,
                      baseVersion: input.baseVersion,
                    });
                    // The page as it stands from here on, whatever becomes of the pictures.
                    show(written);
                    show(await attachAll(page.path, input.files, written));
                  },
                  () => navigation.replace(here),
                )
              }
              onCancel={() => navigation.back(here)}
            />
          </section>
        </>
      );
    }
    const archived = page.archivedAt !== null;
    const listed = versions?.of === path ? versions : undefined;
    return (
      <>
        {head}
        <DocumentView
          document={page}
          version={wanted !== undefined && version?.number === wanted ? version : undefined}
          unread={wanted !== undefined && unread?.number === wanted ? unread : undefined}
          versions={listed?.items}
          versionsUnread={listed?.failed === true}
          docHref={toDoc}
          folderHref={toFolder}
          fileHref={toFile}
          taskHref={toTask}
          decisionHref={toDecision}
          busy={busy}
          editHref={archived || !written ? undefined : docHref(key, path, { kind: "edit" })}
          versionHref={(number) =>
            number === undefined ? here : docHref(key, path, { kind: "read", version: number })
          }
          onArchive={() =>
            void act(async () => {
              show(await actions.archiveDocument(page.path));
            })
          }
          onRestore={() =>
            void act(async () => {
              show(await actions.restoreDocument(page.path));
            })
          }
          // Answered with whether the console took it: the form keeps the file and its name where not.
          onAttach={(file, label) =>
            act(async () => {
              const bytes = new Uint8Array(await file.arrayBuffer());
              show(
                await actions.attachDocumentFile(page.path, {
                  name: file.name,
                  bytes,
                  ...(file.type === "" ? {} : { contentType: file.type }),
                  ...(label === undefined ? {} : { label }),
                }),
              );
            })
          }
        />
      </>
    );
  }

  const something =
    listing !== undefined && (listing.folders.length > 0 || listing.items.length > 0);
  return (
    <>
      {head}
      {path !== "" && <DocumentCrumbs path={path} folderHref={toFolder} />}
      {something && listing !== undefined ? (
        <FolderView listing={listing} docHref={toDoc} folderHref={toFolder} />
      ) : (
        <NoPages
          root={path === ""}
          writeHref={written ? docHref(key, path, { kind: "new" }) : undefined}
        />
      )}
    </>
  );
}
