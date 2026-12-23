import { type ComponentType, createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageContext, type LanguagePack } from "../i18n/index.js";
import type { RestTask } from "../schemas.js";

// How a test looks at a component: as the markup it is drawn as. It loads no component of its own.

/** What a component is drawn as, in English. */
export const drawn = (node: ReactNode): string => renderToStaticMarkup(node);

/** The same in another language of the console: `drawnIn(KOREAN, ...)`. */
export const drawnIn = (pack: LanguagePack, node: ReactNode): string =>
  drawn(<LanguageContext.Provider value={pack}>{node}</LanguageContext.Provider>);

/**
 * Draws one component with what every test of a file gives it, and what one test says beside or in
 * its place: `const drawBoard = drawer(Board, { taskHref, onOpen: nothing })`, then
 * `drawBoard({ tasks })`. What is not given and may not be missing, the types ask of each test.
 */
export const drawer =
  <Props extends object, Key extends keyof Props>(
    component: ComponentType<Props>,
    given: Pick<Props, Key>,
  ) =>
  (says: Omit<Props, Key> & Partial<Props>, pack?: LanguagePack): string => {
    const node = createElement(component, { ...given, ...says } as unknown as Props);
    return pack === undefined ? drawn(node) : drawnIn(pack, node);
  };

/** What a person reads of it: the words alone, one space between any two. */
export const textOf = (html: string): string => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** How many times a piece stands in it. */
export const count = (html: string, piece: string): number => html.split(piece).length - 1;

/**
 * The meters drawn, each as a person reads it: its name, what stands beside it and its figure,
 * then the length of its bar and its tone, as in `Memory · 15 GB of 16 GB [93.75%] full`.
 */
export const metersOf = (html: string): string[] =>
  [
    ...html.matchAll(
      /<div class="sc-progress(?: sc-progress-(near|full))?"><div class="sc-progress-head">(.*?)<\/div>(<svg.*?<\/svg>)?/gs,
    ),
  ].map(([, tone, head = "", bar]) => {
    const words = head.split(/(?=<span class="sc-progress-)/).map((word) => textOf(word).trim());
    const length = bar === undefined ? "" : ` [${/ width="([^"]+)"/.exec(bar)?.[1] ?? "0%"}]`;
    return `${words.join(" · ")}${length}${tone === undefined ? "" : ` ${tone}`}`;
  });

/** What a page does of a press that no test of a drawing makes. */
export const nothing = (): undefined => undefined;

/** Where a task's page is, in the project the tests draw. */
export const taskHref = (task: Pick<RestTask, "number">): string =>
  `/projects/web/tasks/${task.number}`;
