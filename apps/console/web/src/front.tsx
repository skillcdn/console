// The front door's own pages (ADR-0367), for a deployment that holds several workspaces: what the
// image answers at the origin of PUBLIC_URL there. The marks and the faces are the console's.
import symbol from "@skillcdn/brand/symbol.svg";
import wordmark from "@skillcdn/brand/wordmark-black.svg";
import "@skillcdn/console/console.css";
import { mountFrontDoorPages } from "@skillcdn/console/front-door";
import "pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("the page has no #root element");
}
mountFrontDoorPages(container, { brand: { symbol, wordmark } });
