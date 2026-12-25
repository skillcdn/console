import { useLayoutEffect, useRef, useState } from "react";
import type { RestPlugin, RestPluginNotice } from "../api.js";
import { useWords } from "../i18n/index.js";
import { type IconName, isIconName } from "../icons/index.js";
import { Icon } from "./icon.js";
import { Button, cx, LinkButton } from "./ui.js";

// What the plugins have to say to the reader (ADR-0337), over the tiles of the front page: a
// thing to do before a plugin is of use to them, one that broke, one to know, each with the way
// to it, where there is one, and the way to close it. Which stand for them is the console's to
// say; what each says, the plugin's. Takes its data as props and nothing from the network.

/** A notice that stands for the reader, with the plugin that says it. */
export interface NoticeToShow {
  readonly plugin: RestPlugin;
  readonly notice: RestPluginNotice;
}

/** How a notice is marked by what it is to the reader, in the order they stand in: what is wrong first, what is only to know last. */
const TONES: Readonly<Record<string, { readonly hue: string; readonly glyph: IconName }>> = {
  warning: { hue: "sc-category-orange", glyph: "warning" },
  todo: { hue: "sc-category-blue", glyph: "plugin" },
  info: { hue: "sc-category-gray", glyph: "info" },
};
const ORDER = Object.keys(TONES);
/** A tone this page does not know, of a later console's, is one to know. */
const toneOf = ({ notice }: NoticeToShow): string =>
  Object.hasOwn(TONES, notice.tone) ? notice.tone : "info";

/** How many stand over the tiles before the rest is folded away: the page is the reader's work, and these are a word before it. */
export const NOTICES_SHOWN = 3;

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

export interface PluginNoticesProps {
  readonly notices: readonly NoticeToShow[];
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
function NoticeMark(props: { readonly of: NoticeToShow }) {
  const { glyph, image } = props.of.notice;
  const tone = TONES[toneOf(props.of)];
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const pictured = image !== null && failed !== image;
  return (
    <span
      className={cx("sc-mark sc-mark-lg", tone?.hue, pictured && "sc-mark-pictured")}
      aria-hidden="true"
    >
      {pictured ? (
        <img className="sc-mark-image" src={image} alt="" onError={() => setFailed(image)} />
      ) : (
        <Icon name={isIconName(glyph) ? glyph : (tone?.glyph ?? "plugin")} size="lg" />
      )}
    </span>
  );
}

export function PluginNotices(props: PluginNoticesProps) {
  const words = useWords().home.notices;
  const { notices, nameOf, busy } = props;
  const [unfolded, setUnfolded] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The notice being closed, and where it stood: its row goes with the button that was pressed,
  // and the focus is put on the next one's, or on the page's first control where none is left. The
  // page may hear that it is gone before its close is answered, and until then no button is one to
  // stand on.
  const closing = useRef<{ readonly key: string; readonly at: number } | undefined>(undefined);
  useLayoutEffect(() => {
    const closed = closing.current;
    if (closed === undefined || busy || notices.some((one) => keyOf(one) === closed.key)) {
      return;
    }
    closing.current = undefined;
    if (document.activeElement !== null && document.activeElement !== document.body) {
      // Whoever closed it is somewhere else by now.
      return;
    }
    const rows = list.current?.querySelectorAll<HTMLElement>("[data-close]");
    const next = rows?.[closed.at] ?? rows?.[rows.length - 1];
    (next ?? document.querySelector<HTMLElement>("main :is(button, a[href])"))?.focus();
  }, [notices, busy]);
  // The button that showed the rest is gone with the press: the focus goes on to the first of them.
  useLayoutEffect(() => {
    if (unfolded) {
      list.current?.querySelectorAll<HTMLElement>("[data-close]")[NOTICES_SHOWN]?.focus();
    }
  }, [unfolded]);
  if (notices.length === 0) {
    return null;
  }
  const shown = unfolded ? notices : notices.slice(0, NOTICES_SHOWN);
  const rest = notices.length - shown.length;
  return (
    <div className="sc-notices">
      <ul className="sc-notices-list" aria-label={words.list} ref={list}>
        {shown.map((one, at) => {
          const { plugin, notice } = one;
          const name = nameOf(notice.name);
          const about = nameOf(notice.description);
          const href = props.href(one);
          return (
            <li key={keyOf(one)} className="sc-panel sc-panel-small sc-notice">
              <NoticeMark of={one} />
              <div className="sc-notice-what">
                <p className="sc-notice-name sc-name">{name}</p>
                <p className="sc-notice-about sc-note">{words.said(nameOf(plugin.name), about)}</p>
              </div>
              <div className="sc-notice-actions">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  // Several of one name are told apart by what each says.
                  aria-label={words.closeNamed(notice.item === "" ? name : `${name}, ${about}`)}
                  data-close=""
                  onClick={() => {
                    closing.current = { key: keyOf(one), at };
                    void props.onClose(one).then((closed) => {
                      if (!closed) {
                        closing.current = undefined;
                      }
                    });
                  }}
                >
                  {words.close}
                </Button>
                {href !== undefined && (
                  <LinkButton
                    href={href}
                    variant={toneOf(one) === "info" ? "secondary" : "primary"}
                  >
                    {notice.action === null ? words.action : nameOf(notice.action)}
                  </LinkButton>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {rest > 0 && (
        <div className="sc-show-more">
          <Button variant="secondary" size="sm" onClick={() => setUnfolded(true)}>
            {words.more(rest)}
          </Button>
        </div>
      )}
    </div>
  );
}
