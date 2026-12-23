import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LanguageContext, type LanguagePack } from "../i18n/index.js";
import type { RestTask } from "../schemas.js";

// How a test looks at a component: as the markup it is drawn as. It loads no component of its own.

/** What a component is drawn as, in English. */
export const drawn = (node: ReactNode): string => renderToStaticMarkup(node);

/** The same in another language of the console: `drawnIn(KOREAN, ...)`. */
export const drawnIn = (pack: LanguagePack, node: ReactNode): string =>
  drawn(<LanguageContext.Provider value={pack}>{node}</LanguageContext.Provider>);

/** What a person reads of it: the words alone, one space between any two. */
export const textOf = (html: string): string => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

/** How many times a piece stands in it. */
export const count = (html: string, piece: string): number => html.split(piece).length - 1;

/** What a page does of a press that no test of a drawing makes. */
export const nothing = (): undefined => undefined;

/** Where a task's page is, in the project the tests draw. */
export const taskHref = (task: Pick<RestTask, "number">): string =>
  `/projects/web/tasks/${task.number}`;
