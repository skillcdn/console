// A plugin's frame on a page whose console draws its agent accounts from sets of its own, for the
// browser test of the faces a frame is handed. What the page is given, the parts of one account's
// face and the sets, the test puts on the window; the frame's document is the test's too. A plain
// script, so that the build needs nothing of its own to compile it.
import { AvatarSetsContext, PluginFrame } from "@skillcdn/console";
import { createElement } from "react";
import { createRoot } from "react-dom/client";

const { avatarParts, sets } = window.given;
const client = {
  plugin: () => ({
    frameUrl: () => "/frame.html",
    personPicture: async () => ({ avatarParts }),
  }),
};
createRoot(document.getElementById("root")).render(
  createElement(
    AvatarSetsContext.Provider,
    { value: sets },
    createElement(PluginFrame, {
      plugin: { key: "hello", version: "1.0.0", roles: [] },
      page: "greetings",
      me: { person: null, workspace: { name: "Acme" } },
      language: "en",
      client,
      navigation: { go: () => undefined },
      title: "Hello",
    }),
  ),
);
