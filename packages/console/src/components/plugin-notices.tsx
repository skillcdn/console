import { useLayoutEffect, useRef, useState } from "react";
import type { RestNotice, RestPlugin, RestPluginNotice } from "../api.js";
import { useLanguage, useWords } from "../i18n/index.js";
import { type IconName, isIconName } from "../icons/index.js";
import { noticePage, noticeWords } from "../own-notices.js";
import { Icon } from "./icon.js";
import { Button, cx, formatInstant, LinkButton } from "./ui.js";

// What waits for the reader to look at, at the top of the front page: what the console itself
// found broken or about to end (ADR-0404), and what the plugins have to say (ADR-0337), a thing to
// do before a plugin is of use to them, one that broke, one to know. One card with a line for
// each, the gravest first, with the way to it, where there is one, and the way to close it: a word
// before the reader's own work, which stands under it on the first screen, a phone's too. Which
// stand for them is the console's to say; what a plugin's says, the plugin's. Takes its data as
// props and nothing from the network.

/** A notice that stands for the reader, with the plugin that says it. */
export interface NoticeToShow {
  readonly plugin: RestPlugin;
  readonly notice: RestPluginNotice;
}

/** How a notice is marked by what it is to the reader, in the order they stand in: what is wrong first, what is only to know last. */
const TONES: Readonly<Record<string, { readonly hue: string; readonly glyph: IconName }>> = {
  warning: { hue: "sc-category-orange", glyph: "warning" },
  todo: { hue: "sc-category-blue", glyph: "info" },
  info: { hue: "sc-category-gray", glyph: "info" },
};
const ORDER = Object.keys(TONES);
/** A tone this page does not know, of a later console's, is one to know. */
const toneOf = ({ notice }: { readonly notice: { readonly tone: string } }): string =>
  Object.hasOwn(TONES, notice.tone) ? notice.tone : "info";

/** How many stand over the tiles before the rest is folded away: the page is the reader's work, and these are a word before it. */
export const NOTICES_SHOWN = 3;
/** How many of those on a phone, where a line takes four or five. */
const SHOWN_ON_PHONE = 1;

/**
 * The notices that stand for the reader, what is wrong before what is to do before what is to
 * know. Within one tone the last of each notice stands before the second of any, and those in the
 * plugins' order, so that one notice about many things does not fold every other away.
 */
export function pluginNoticesToShow(plugins: readonly RestPlugin[]): readonly NoticeToShow[] {
  return plugins
    .flatMap((plugin) => {
      const seen = new Map<string, number>();
      return plugin.state !== "enabled"
        ? []
        : (plugin.notices ?? []).map((notice) => {
            const place = seen.get(notice.key) ?? 0;
            seen.set(notice.key, place + 1);
            return { shown: { plugin, notice }, place };
          });
    })
    .sort(
      (one, other) =>
        ORDER.indexOf(toneOf(one.shown)) - ORDER.indexOf(toneOf(other.shown)) ||
        one.place - other.place,
    )
    .map(({ shown }) => shown);
}

/** One of the list, whoever says it. */
interface Row {
  readonly id: string;
  readonly tone: string;
  /** An icon of its own, a plugin's; the tone's where it has none. */
  readonly glyph: IconName | undefined;
  readonly image: string | null;
  readonly name: string;
  readonly about: string;
  readonly href: string | undefined;
  readonly action: string;
  /** What its button closes, to whoever hears it alone. */
  readonly closes: string;
  readonly close: (() => Promise<boolean>) | undefined;
}

export interface PluginNoticesProps {
  readonly notices: readonly NoticeToShow[];
  /** The console's own (ADR-0404), as it answers them; none where left out. */
  readonly own?: readonly RestNotice[] | undefined;
  /** How many more of the console's own stand than it answers. */
  readonly ownMore?: number | undefined;
  /** Closes one of the console's own, which the reader is not shown again before its next occasion, and answers whether it did. */
  readonly onCloseOwn?: ((notice: RestNotice) => Promise<boolean>) | undefined;
  /** Where a notice is seen to: the plugin's page it names. Nothing for one that is only read. */
  readonly href: (notice: NoticeToShow) => string | undefined;
  /** A text of a manifest in the reader's language. */
  readonly nameOf: (texts: Readonly<Record<string, string>>) => string;
  readonly busy?: boolean | undefined;
  /** Closes a notice, which the reader is not shown again unless the plugin says it anew, and answers whether it did. */
  readonly onClose: (notice: NoticeToShow) => Promise<boolean>;
}

/** One about another item, or for another occasion, is another, which stands where the one that was closed stood. */
const keyOf = ({ plugin, notice }: NoticeToShow): string =>
  JSON.stringify([plugin.key, notice.key, notice.item, notice.occasion]);

/** What a notice is known by at a glance: the picture its plugin ships, and an icon of the pack where there is none or it does not come. */
function NoticeMark(props: { readonly of: Row }) {
  const { glyph, image } = props.of;
  const tone = TONES[props.of.tone];
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const pictured = image !== null && failed !== image;
  return (
    <span
      className={cx("sc-mark sc-mark-md", tone?.hue, pictured && "sc-mark-pictured")}
      aria-hidden="true"
    >
      {pictured ? (
        <img className="sc-mark-image" src={image} alt="" onError={() => setFailed(image)} />
      ) : (
        <Icon name={glyph ?? tone?.glyph ?? "info"} />
      )}
    </span>
  );
}

/** The rows of the list, the gravest first; of one tone the console's before the plugins', and of those the last of each before the second of any. */
function useRows(props: PluginNoticesProps): readonly Row[] {
  const pack = useLanguage();
  const words = pack.messages.home.notices;
  const { nameOf, onCloseOwn } = props;
  const places = new Map<string, number>();
  const placeOf = (key: string): number => {
    const place = places.get(key) ?? 0;
    places.set(key, place + 1);
    return place;
  };
  const own = (props.own ?? []).flatMap((notice) => {
    const said = noticeWords(notice, pack.messages, (at) => formatInstant(at, pack.tag));
    if (said === undefined) {
      // One of a console newer than this page, which has no words for it.
      return [];
    }
    const row: Row = {
      id: JSON.stringify([null, notice.key, notice.item, notice.occasion]),
      tone: toneOf({ notice }),
      // Its tone's: what it is about is said by its name, and that it is wrong by more than a colour.
      // What only ends soon is right until then.
      glyph: notice.what === "ending" ? "clock" : undefined,
      image: null,
      name: said.name,
      about: said.says,
      href: noticePage(notice),
      action: said.action,
      closes: `${said.name}, ${said.says}`,
      close: notice.closes && onCloseOwn !== undefined ? () => onCloseOwn(notice) : undefined,
    };
    // As the console ordered them: an account that does not run before what of it works badly.
    return [{ row, place: 0 }];
  });
  const said = props.notices.map((one) => {
    const { plugin, notice } = one;
    const name = nameOf(notice.name);
    const about = nameOf(notice.description);
    const tone = toneOf(one);
    const row: Row = {
      id: keyOf(one),
      tone,
      glyph: isIconName(notice.glyph) ? notice.glyph : tone === "todo" ? "plugin" : undefined,
      image: notice.image,
      name,
      about: words.said(nameOf(plugin.name), about),
      href: props.href(one),
      action: notice.action === null ? words.action : nameOf(notice.action),
      // Several of one name are told apart by what each says.
      closes: notice.item === "" ? name : `${name}, ${about}`,
      close: () => props.onClose(one),
    };
    return { row, place: placeOf(`${plugin.key}/${notice.key}`) };
  });
  return [...own, ...said]
    .sort(
      (one, other) =>
        ORDER.indexOf(one.row.tone) - ORDER.indexOf(other.row.tone) || one.place - other.place,
    )
    .map(({ row }) => row);
}

/** What of a row takes the focus: the way to close it where it may be closed, and the way to it otherwise. */
const focusOf = (row: Element | undefined): HTMLElement | null | undefined =>
  row?.querySelector<HTMLElement>("[data-close]") ?? row?.querySelector<HTMLElement>("a[href]");

export function PluginNotices(props: PluginNoticesProps) {
  const pack = useWords();
  const words = pack.home.notices;
  const { busy } = props;
  const notices = useRows(props);
  /** Once the rest is shown, which was the first of it. */
  const [unfolded, setUnfolded] = useState<number | undefined>(undefined);
  const list = useRef<HTMLUListElement>(null);
  // The notice being closed, and where it stood: its row goes with the button that was pressed,
  // and the focus is put on the next one's, or on the page's first control where none is left. The
  // page may hear that it is gone before its close is answered, and until then no button is one to
  // stand on.
  const closing = useRef<{ readonly key: string; readonly at: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const closed = closing.current;
    if (closed === undefined || busy || notices.some((one) => one.id === closed.key)) {
      return;
    }
    closing.current = undefined;
    if (document.activeElement !== null && document.activeElement !== document.body) {
      // Whoever closed it is somewhere else by now.
      return;
    }
    const rows = list.current?.children;
    (
      focusOf(rows?.[closed.at] ?? rows?.[rows.length - 1]) ??
      document.querySelector<HTMLElement>("main :is(button, a[href])")
    )?.focus();
  }, [notices, busy]);
  // The button that showed the rest is gone with the press: the focus goes on to the first of them.
  useLayoutEffect(() => {
    if (unfolded !== undefined) {
      focusOf(list.current?.children[unfolded])?.focus();
    }
  }, [unfolded]);
  if (notices.length === 0) {
    return null;
  }
  const folded = unfolded === undefined;
  const shown = folded ? notices.slice(0, NOTICES_SHOWN) : notices;
  const beyond = shown.length === notices.length ? (props.ownMore ?? 0) : 0;
  // The stylesheet knows the reader's screen and the page does not: both ways to the rest are
  // drawn, each for the screen it is of, and those a phone folds away are marked.
  const more = [
    { at: SHOWN_ON_PHONE, className: "sc-notices-on-phone" },
    { at: NOTICES_SHOWN, className: "sc-notices-on-wide" },
  ].filter(({ at }) => folded && notices.length > at);
  return (
    <div className="sc-panel sc-panel-small">
      <ul
        className="sc-notices-list sc-divided"
        aria-label={(props.own ?? []).length > 0 ? pack.notices.list : words.list}
        ref={list}
      >
        {shown.map((one, at) => {
          const { close } = one;
          return (
            <li
              key={one.id}
              className={cx("sc-notice", folded && at >= SHOWN_ON_PHONE && "sc-notice-later")}
            >
              <NoticeMark of={one} />
              <p className="sc-notice-what sc-small">
                <strong>{one.name}</strong> <span className="sc-muted">{one.about}</span>
              </p>
              {one.href !== undefined && (
                <div className="sc-notice-way">
                  <LinkButton href={one.href} variant="ghost" size="sm">
                    {one.action}
                  </LinkButton>
                </div>
              )}
              {close !== undefined && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="sc-button-glyph"
                  disabled={busy}
                  aria-label={words.closeNamed(one.closes)}
                  title={words.close}
                  data-close=""
                  onClick={() => {
                    closing.current = { key: one.id, at };
                    void close().then((closed) => {
                      if (!closed) {
                        closing.current = undefined;
                      }
                    });
                  }}
                >
                  ×
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {more.map(({ at, className }) => (
        <div key={className} className={cx("sc-notices-more", className)}>
          <Button variant="ghost" size="sm" onClick={() => setUnfolded(at)}>
            {words.more(notices.length - at)}
          </Button>
        </div>
      ))}
      {beyond > 0 && <p className="sc-notices-more sc-note">{words.beyond(beyond)}</p>}
    </div>
  );
}
