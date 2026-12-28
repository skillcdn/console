import { useCallback, useEffect, useMemo, useState } from "react";
import { isPlainClick } from "./components/shell.js";
import type { Navigation } from "./router.js";

// Where the pages are and how a person moves between them, shared by the console's composition
// and the front door's: the address is the browser's, and a page is a step in its history.

/** How many steps back from a history entry stay within the app: kept on the entry itself. */
function depthOf(state: unknown): number {
  return typeof state === "object" &&
    state !== null &&
    "scDepth" in state &&
    typeof state.scDepth === "number"
    ? state.scDepth
    : 0;
}

/**
 * The browser's location as the app reads it, and the ways to move: one history entry per step
 * the person takes, none for the same address again, a replacement for a redirect or for what a
 * form made, and back to where a form was opened from when that is within the app. `visit`
 * counts the addresses gone to, one come back to among them.
 */
export function useNavigation(initialPath: string | undefined) {
  const read = useCallback(
    () =>
      typeof window === "undefined"
        ? { pathname: initialPath ?? "/", search: "" }
        : { pathname: window.location.pathname, search: window.location.search },
    [initialPath],
  );
  const [{ location, visit }, setPlace] = useState(() => ({ location: read(), visit: 0 }));
  const moved = useCallback(() => {
    const now = read();
    setPlace((last) => {
      // A step along one page, to a part of it, is no other visit of it.
      const same = now.pathname === last.location.pathname && now.search === last.location.search;
      return { location: now, visit: same ? last.visit : last.visit + 1 };
    });
  }, [read]);
  useEffect(() => {
    window.addEventListener("popstate", moved);
    return () => window.removeEventListener("popstate", moved);
  }, [moved]);
  const navigation = useMemo<Navigation>(() => {
    const show = (href: string, replace: boolean) => {
      if (typeof window === "undefined") {
        return;
      }
      const { pathname, search, hash } = window.location;
      if (href === `${pathname}${search}${hash}`) {
        return;
      }
      const depth = depthOf(window.history.state);
      if (replace) {
        window.history.replaceState({ scDepth: depth }, "", href);
      } else {
        window.history.pushState({ scDepth: depth + 1 }, "", href);
        window.scrollTo({ top: 0, left: 0, behavior: "instant" });
      }
      moved();
    };
    return {
      go: (href) => show(href, false),
      replace: (href) => show(href, true),
      back: (fallback) => {
        if (typeof window !== "undefined" && depthOf(window.history.state) > 0) {
          window.history.back();
        } else {
          show(fallback, true);
        }
      },
    };
  }, [moved]);
  return { location, visit, navigation };
}

/**
 * Every plain click on a link to one of the console's own addresses is followed in place, from
 * here, wherever the link is: in a document, in a feed line, in a task. A modified click, a link
 * elsewhere, a file of the API, a sign-in, and a jump within the page stay the browser's.
 */
export function useFollowLinks(
  navigation: Navigation,
  isPage: (pathname: string, search: string) => boolean,
): void {
  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || !isPlainClick(event)) {
        return;
      }
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!(anchor instanceof HTMLAnchorElement)) {
        return;
      }
      if ((anchor.target !== "" && anchor.target !== "_self") || anchor.hasAttribute("download")) {
        return;
      }
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) {
        return;
      }
      const { pathname, search } = window.location;
      if (url.pathname === pathname && url.search === search && url.hash !== "") {
        return;
      }
      if (!isPage(url.pathname, url.search)) {
        return;
      }
      event.preventDefault();
      navigation.go(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [navigation, isPage]);
}
