import { type ReactNode, useEffect } from "react";
import {
  LanguageContext,
  type LanguagePack,
  packFor,
  useLanguage,
  useWords,
} from "../i18n/index.js";
import { Boundary } from "./boundary.js";
import { Ground } from "./shell.js";
import { Button, Callout } from "./ui.js";

/**
 * Around a page, inside what stands on every page: where the page throws as it is drawn, it says
 * so in its place, with a way to load it again, and the header and the menu stay.
 */
export function PageBoundary(props: {
  /** The address of the page within: at another, what is there is drawn anew. */
  readonly address: string;
  readonly children: ReactNode;
}) {
  return (
    <Boundary of={props.address} instead={<NotShown />}>
      {props.children}
    </Boundary>
  );
}

/**
 * Around the whole screen, for what no page's boundary holds: the header, the sign-in page, what
 * decides which page is drawn. What it says stands alone, with the way to the first page too.
 */
export function ScreenBoundary(props: {
  /** The languages the pages speak: it stands above where one was chosen. */
  readonly languages: readonly LanguagePack[];
  readonly children: ReactNode;
}) {
  return (
    <Boundary of="" instead={<ScreenNotShown languages={props.languages} />}>
      {props.children}
    </Boundary>
  );
}

const loadAgain = (): void => globalThis.location.reload();

function NotShown(props: { readonly children?: ReactNode }) {
  const words = useWords().common.notShown;
  return (
    <Callout
      tone="danger"
      title={words.title}
      action={
        <Button size="sm" onClick={loadAgain}>
          {words.again}
        </Button>
      }
    >
      <p>{words.body}</p>
      {props.children}
    </Callout>
  );
}

function ScreenNotShown(props: { readonly languages: readonly LanguagePack[] }) {
  const none = useLanguage();
  // The pages say on the document which language they are in, and it outlives them.
  const said = typeof document === "undefined" ? undefined : document.documentElement.lang;
  const pack = packFor(said, props.languages) ?? none;
  // Nothing of the console is left to draw the page a step back leads to.
  useEffect(() => {
    globalThis.addEventListener("popstate", loadAgain);
    return () => globalThis.removeEventListener("popstate", loadAgain);
  }, []);
  return (
    <LanguageContext.Provider value={pack}>
      <Ground>
        <NotShown>
          <p>
            <a href="/">{pack.messages.common.notShown.first}</a>
          </p>
        </NotShown>
      </Ground>
    </LanguageContext.Provider>
  );
}
