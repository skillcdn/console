// The pages of a desk, as the package's template/desk-web shapes them, with the page that is
// ready for a desk mounted by its line (packages/console/README.md, "A desk's pages"): what the
// browser test of a desk's records builds and serves with `console serve --records`. A plain
// script, so that the build needs nothing of its own to compile it.
import { createConsole, deskPage } from "@skillcdn/console";
import "@skillcdn/console/console.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("the page has no #root element");
}
createConsole({ title: document.title, pages: [deskPage()] }).mount(container);
