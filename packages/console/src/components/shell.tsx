import { Fragment, type ReactNode, useEffect, useId, useRef } from "react";
import type { RestPerson } from "../api.js";
import { useWords } from "../i18n/index.js";
import { Icon } from "./icon.js";
import { POPOVERS, useListPopover, useMenu } from "./popover.js";
import { Avatar, Badge, cx, personName } from "./ui.js";

// The frame every page sits in (ADR-0010): a header that names the workspace and the project the
// page is on, with the person's menu at its end; a row of tabs below it with the pages of the
// level the person is on; the page itself. Takes its data as props and nothing from the network.

export interface NavItem {
  readonly href: string;
  readonly label: string;
  readonly current: boolean;
  /** A count beside the label: the decisions waiting, for example. */
  readonly count?: number | undefined;
  /** The pages the tab opens a list of, as a group of plugins does (ADR-0054); the tab itself leads to the first. */
  readonly children?: readonly NavItem[] | undefined;
}

/** The addresses of a brand's marks (ADR-0013): shown beside the workspace's name, and above it when signing in. */
export interface Brand {
  /** A small square mark, as an image the browser loads. */
  readonly symbol?: string | undefined;
  /** The name as a mark, as an image the browser loads. */
  readonly wordmark?: string | undefined;
}

/** A language the person may switch to, as the menu offers it (ADR-0012). */
export interface LanguageChoice {
  readonly tag: string;
  readonly label: string;
  readonly current: boolean;
}

export interface ShellProps {
  readonly title: string;
  /** The marks to show beside the name; none shows the name alone. */
  readonly brand?: Brand | undefined;
  /** The project the page is on, named after the workspace, with its mark when the page has it, or nothing on the workspace's own pages. */
  readonly project?:
    | { readonly name: string; readonly href: string; readonly mark?: ReactNode }
    | undefined;
  /** The pages of the level the person is on, as tabs: the project's, or the workspace's. */
  readonly nav: readonly NavItem[];
  /** The workspace's pages, reached from anywhere through the person's menu. */
  readonly menu?: readonly NavItem[] | undefined;
  /** The languages the pages speak, for the menu to switch between. */
  readonly languages?: readonly LanguageChoice[] | undefined;
  readonly onLanguage?: ((tag: string) => void) | undefined;
  readonly person: RestPerson | undefined;
  /** Follows a link inside the app without loading a document. */
  readonly onNavigate: (href: string) => void;
  readonly onSignOut?: (() => void) | undefined;
  /** Whether the feed is connected: a dot in the header says so. */
  readonly live?: boolean | undefined;
  /**
   * What the console itself has to say of every page, first at the end of the head: a
   * `HeadNotice`, and one at a time. The head stays as the page is scrolled, so that it is seen
   * wherever the person is on it and covers nothing they work with.
   */
  readonly notice?: ReactNode;
  /** What stands in the head before the person's menu: the bell their notifications open under. */
  readonly notifications?: ReactNode;
  /** Whether the page takes the whole width of the window, as the board does, rather than the column the rest read in. */
  readonly wide?: boolean | undefined;
  readonly children: ReactNode;
}

/** Whether a click on a link is a plain one, to be followed in place; a modified one is the browser's. */
export function isPlainClick(event: {
  readonly button: number;
  readonly metaKey: boolean;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
}): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/**
 * A page of a menu, by its name: followed in place for a plain click, and the menu closes. One of
 * another origin, a whole address, is the browser's to go to.
 */
function MenuLink(props: {
  readonly item: NavItem;
  readonly onFollow: (href: string) => void;
  readonly className?: string | undefined;
}) {
  const { item } = props;
  return (
    <a
      href={item.href}
      className={cx("sc-menu-link", props.className)}
      aria-current={item.current ? "page" : undefined}
      onClick={(event) => {
        if (isPlainClick(event) && item.href.startsWith("/")) {
          event.preventDefault();
          props.onFollow(item.href);
        }
      }}
    >
      {item.label}
    </a>
  );
}

/**
 * The widest name a tab shows whole, in Latin letters: the stylesheet stops a wider one short
 * with an ellipsis, about here, and the tab's title carries it whole. A plugin's name runs to
 * 40 characters.
 */
const TAB_LABEL_WHOLE = 28;

/** The characters a name runs about twice as wide in: Hangul, the Chinese characters, kana, the full-width forms. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u;

/** How wide a name runs, in Latin letters. */
function widthOf(label: string): number {
  let width = 0;
  for (const character of label) {
    width += WIDE.test(character) ? 2 : 1;
  }
  return width;
}

/** A tab's name, as the stylesheet may stop it short, and the title that then says it whole. */
function tabLabel(label: string): { readonly title: string | undefined } {
  return { title: widthOf(label) > TAB_LABEL_WHOLE ? label : undefined };
}

/** How long a mouse rests on a tab before its list opens: one passing along the row opens nothing. */
const HOVER_OPEN_MS = 80;
/** How long a list stays once the mouse has left it and its tab: the moment it takes to cross from one to the other. */
const HOVER_LEAVE_MS = 200;

/**
 * A tab that opens a list of pages, as a group of several plugins does. The list is a popover:
 * in the top layer, out of the row of tabs, which scrolls sideways and clips whatever hangs out
 * of it, and dismissed by a click elsewhere or the escape key, as the browser does it. A mouse
 * resting on the tab opens it, and leaving the tab and the list closes it; a mouse's click on
 * the tab, with the list open under it already, goes where the tab leads, the group's first
 * page; a finger, a pen or a key opens and closes the list by a press. Placed under its tab
 * when it opens; closed once used, when the row scrolls or the window changes, and when the
 * window loses the focus, as it does to a click in a plugin's frame, which the page never sees.
 */
function TabGroup(props: { readonly item: NavItem; readonly onNavigate: (href: string) => void }) {
  const id = useId();
  const tab = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const { open, show, hide, toggle } = useListPopover(tab, panel);
  const resting = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  // What pressed the tab last. The press is asked and not the click after it: a click may be no
  // pointer's event at all, and a WebKit says "mouse" of the click it makes of a finger's tap.
  const pressedBy = useRef("");
  const { item } = props;
  const after = (ms: number, what: () => void) => {
    clearTimeout(resting.current);
    resting.current = setTimeout(what, ms);
  };
  useEffect(() => () => clearTimeout(resting.current), []);
  return (
    <div
      className="sc-tab-group"
      // The list is a child of this box, wherever the browser draws it: a mouse over either is
      // over the box, and leaving the box is leaving both.
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          after(HOVER_OPEN_MS, show);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          after(HOVER_LEAVE_MS, hide);
        }
      }}
    >
      <button
        type="button"
        ref={tab}
        className={cx("sc-tab", "sc-tab-summary", item.current && "sc-tab-current")}
        aria-current={item.current ? "page" : undefined}
        aria-expanded={open}
        aria-controls={id}
        popoverTarget={id}
        {...tabLabel(item.label)}
        onPointerDown={(event) => {
          pressedBy.current = event.pointerType;
        }}
        onClick={(event) => {
          event.preventDefault();
          clearTimeout(resting.current);
          // A mouse had the list open under it before it clicked. A key's click counts no presses.
          if (event.detail > 0 && pressedBy.current === "mouse") {
            hide();
            props.onNavigate(item.href);
            return;
          }
          toggle();
        }}
      >
        <span className="sc-tab-label">{item.label}</span>
        <Icon name="chevron-down" size="xs" className="sc-menu-caret" />
      </button>
      <div
        id={id}
        ref={panel}
        popover="auto"
        hidden={!POPOVERS && !open}
        className="sc-menu-panel sc-tab-group-panel"
      >
        <div className="sc-menu-list">
          {(item.children ?? []).map((child) => (
            <MenuLink
              key={child.href}
              item={child}
              className="sc-group-link"
              onFollow={(href) => {
                hide();
                props.onNavigate(href);
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

/** The person's menu: who they are, the workspace's pages, the languages, and the way out. Closes once used. */
function PersonMenu(props: {
  readonly person: RestPerson;
  readonly items: readonly NavItem[];
  readonly languages: readonly LanguageChoice[];
  readonly onLanguage: ((tag: string) => void) | undefined;
  readonly onNavigate: (href: string) => void;
  readonly onSignOut: (() => void) | undefined;
}) {
  const words = useWords();
  const { details, close } = useMenu();
  const follow = (href: string) => {
    close();
    props.onNavigate(href);
  };
  const { person } = props;
  return (
    <details className="sc-menu" ref={details}>
      <summary className="sc-menu-summary" aria-label={words.shell.menu(personName(person))}>
        <Avatar person={person} size="sm" />
        <span className="sc-person-login">{personName(person)}</span>
        <Icon name="chevron-down" size="xs" className="sc-menu-caret" />
      </summary>
      <div className="sc-menu-panel">
        <p className="sc-menu-who">
          <span>{person.name ?? person.login}</span>
          {person.name !== null && <span className="sc-muted">{person.login}</span>}
        </p>
        <nav className="sc-menu-list" aria-label={words.shell.workspace}>
          {props.items.map((item) =>
            item.children !== undefined && item.children.length > 0 ? (
              // A group of plugins, one by one under the group's name: where a tab opens a list.
              <Fragment key={item.href}>
                <p className="sc-menu-heading">{item.label}</p>
                {item.children.map((child) => (
                  <MenuLink key={child.href} item={child} onFollow={follow} />
                ))}
              </Fragment>
            ) : (
              <MenuLink key={item.href} item={item} onFollow={follow} />
            ),
          )}
        </nav>
        {props.languages.length > 1 && props.onLanguage !== undefined && (
          <fieldset className="sc-menu-languages">
            <legend className="sc-menu-heading">{words.common.language}</legend>
            {props.languages.map((language) => (
              <button
                key={language.tag}
                type="button"
                lang={language.tag}
                className={cx("sc-menu-link", language.current && "sc-menu-chosen")}
                aria-pressed={language.current}
                onClick={() => {
                  close();
                  props.onLanguage?.(language.tag);
                }}
              >
                {language.label}
              </button>
            ))}
          </fieldset>
        )}
        {props.onSignOut !== undefined && (
          <button
            type="button"
            className="sc-menu-link sc-menu-out"
            onClick={() => {
              close();
              props.onSignOut?.();
            }}
          >
            {words.shell.signOut}
          </button>
        )}
      </div>
    </details>
  );
}

export interface HeadNoticeProps {
  /** The mark in the head: a word or two. */
  readonly label: string;
  readonly tone: "accent" | "warning";
  /** What it says once opened, and what the person does about it. */
  readonly title: string;
  readonly body: string;
  readonly action: ReactNode;
  /** Whether the page says it over itself on a wide screen, where the mark is then not shown. */
  readonly narrow?: boolean | undefined;
}

/**
 * A mark in the page's head for something that holds of every page, which the person opens to
 * read what it is and to do something about it: it takes no room of the page, no focus and no
 * words of whoever is typing.
 */
export function HeadNotice(props: HeadNoticeProps) {
  const { details } = useMenu();
  return (
    <details
      className={cx("sc-menu", "sc-head-notice", props.narrow === true && "sc-head-notice-narrow")}
      ref={details}
    >
      <summary className="sc-menu-summary" title={props.title}>
        <Badge tone={props.tone}>{props.label}</Badge>
      </summary>
      <div className="sc-menu-panel sc-menu-panel-list">
        <div className="sc-menu-note">
          <p className="sc-menu-title">{props.title}</p>
          <p>{props.body}</p>
          <div className="sc-empty-action">{props.action}</div>
        </div>
      </div>
    </details>
  );
}

/** The field the pages lie on, for a page without the shell: signing in, and the wait before it. */
export function Ground(props: { readonly children: ReactNode }) {
  return (
    <div className="sc-shell">
      <main className="sc-main">{props.children}</main>
    </div>
  );
}

export function Shell(props: ShellProps) {
  const words = useWords();
  // Where the tabs scroll sideways, the current one is brought into the bar's view.
  const tabs = useRef<HTMLElement>(null);
  const current = props.nav.find((item) => item.current)?.href;
  useEffect(() => {
    const bar = tabs.current;
    if (current === undefined || bar === null) {
      return;
    }
    const bring = () => {
      const tab = bar.querySelector<HTMLElement>(".sc-tab-current");
      if (tab === null) {
        return;
      }
      const left = tab.offsetLeft - bar.offsetLeft;
      // The last part of the bar fades where it scrolls (the stylesheet's mask): a tab there
      // counts as out of view.
      const seen = bar.scrollWidth > bar.clientWidth ? bar.clientWidth * 0.85 : bar.clientWidth;
      if (left < bar.scrollLeft || left + tab.offsetWidth > bar.scrollLeft + seen) {
        bar.scrollLeft = left - (bar.clientWidth - tab.offsetWidth) / 2;
      }
    };
    bring();
    // The tabs grow once the page's face has loaded, and the bar narrows with the window: either
    // may put the current tab out of view again.
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const watch = new ResizeObserver(bring);
    watch.observe(bar);
    const inner = bar.firstElementChild;
    if (inner !== null) {
      watch.observe(inner);
    }
    return () => watch.disconnect();
  }, [current]);
  const follow = (href: string) => (event: React.MouseEvent) => {
    if (isPlainClick(event)) {
      event.preventDefault();
      props.onNavigate(href);
    }
  };
  return (
    <div className="sc-shell">
      <a className="sc-skip" href="#sc-content">
        {words.shell.skipToContent}
      </a>
      <header className="sc-header">
        <div className="sc-header-inner">
          <a className="sc-brand" href="/" onClick={follow("/")} aria-label={props.title}>
            {props.brand?.symbol !== undefined && (
              <img className="sc-brand-symbol" src={props.brand.symbol} alt="" />
            )}
            {props.brand?.wordmark !== undefined ? (
              <img className="sc-brand-wordmark" src={props.brand.wordmark} alt="" />
            ) : (
              <span className="sc-brand-name">{props.title}</span>
            )}
          </a>
          {props.brand?.wordmark !== undefined && (
            // With the marks in the brand's place, the workspace is named after them, as a crumb.
            <span className="sc-crumb">
              <span className="sc-crumb-separator" aria-hidden="true">
                /
              </span>
              <a className="sc-crumb-link" href="/" onClick={follow("/")}>
                {props.title}
              </a>
            </span>
          )}
          {props.project !== undefined && (
            <span className="sc-crumb">
              <span className="sc-crumb-separator" aria-hidden="true">
                /
              </span>
              <a
                className="sc-crumb-link"
                href={props.project.href}
                onClick={follow(props.project.href)}
              >
                {props.project.mark}
                {props.project.name}
              </a>
            </span>
          )}
          <div className="sc-header-end">
            {props.live !== undefined && (
              <span
                className={cx("sc-live", props.live && "sc-live-on")}
                title={props.live ? words.shell.live : words.shell.reconnecting}
              >
                <span className="sc-visually-hidden">
                  {props.live ? words.shell.live : words.shell.reconnecting}
                </span>
              </span>
            )}
            <div role="status">{props.notice}</div>
            {props.person !== undefined && props.notifications}
            {props.person !== undefined && (
              <PersonMenu
                person={props.person}
                items={props.menu ?? []}
                languages={props.languages ?? []}
                onLanguage={props.onLanguage}
                onNavigate={props.onNavigate}
                onSignOut={props.onSignOut}
              />
            )}
          </div>
        </div>
        {props.nav.length > 0 && (
          <nav ref={tabs} className="sc-tabs" aria-label={words.shell.pages}>
            <div className="sc-tabs-inner">
              {props.nav.map((item) =>
                item.children !== undefined && item.children.length > 0 ? (
                  <TabGroup key={item.href} item={item} onNavigate={props.onNavigate} />
                ) : (
                  <a
                    key={item.href}
                    href={item.href}
                    className={cx("sc-tab", item.current && "sc-tab-current")}
                    aria-current={item.current ? "page" : undefined}
                    {...tabLabel(item.label)}
                    onClick={follow(item.href)}
                  >
                    <span className="sc-tab-label">{item.label}</span>
                    {item.count !== undefined && item.count > 0 && (
                      <span className="sc-nav-count">{item.count}</span>
                    )}
                  </a>
                ),
              )}
            </div>
          </nav>
        )}
      </header>
      <main id="sc-content" className={cx("sc-main", props.wide === true && "sc-main-wide")}>
        {props.children}
      </main>
    </div>
  );
}
