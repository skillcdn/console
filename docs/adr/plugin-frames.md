# Decisions: a plugin's frames

A plugin's pages and widgets as a person sees them: the sandboxed frame the console serves, the bridge it speaks over, what a frame holds and how a link leaves it, and the sizes a widget comes in.
What a plugin is, its capabilities and its host process are in [plugins.md](plugins.md), and who may do what through one in [plugin-permissions.md](plugin-permissions.md).
The grid of the front page, on which a person arranges the widgets, is in [pages.md](pages.md), and the stylesheet and the charts a frame is given in [look.md](look.md).
How these pages are kept is in [README.md](README.md).

## ADR-0054: A plugin's pages run in a sandboxed frame and speak only to their plugin

A plugin's page never runs in the console's own document but in one served under a content security policy and a sandbox, with an opaque origin.
It loads its plugin's prebuilt bundle and the console's stylesheet from the console and nothing else, connects nowhere, takes no `style` attribute, only a style a script sets, carries no cookie and no session, and may be embedded by the console's page alone (ADR-0083).
It speaks with the console's page over an allow-listed bridge, each accepting the other alone, and the page performs its calls with the person's session under the plugin's own routes alone: a page holds the authority of its plugin's server module, as the person using it.
The console draws the tabs and the addresses from the manifest and hands the frame its look; a widget is such a frame, and a plugin's settings are the console's own pages, with no plugin code on them.
Why: code in the console's own document runs as the person, with their session on every route, an open door beside a server side bounded by capabilities (ADR-0050).
Rejected: pages composed into the console's build, the person's whole authority and a build per deployment; a second origin for frames, a hostname per deployment; a frame on the console's own origin, where the cookie travels.
Spec: [plugins/the-frame.md](../specs/plugins/the-frame.md), "The frame"; [plugins/the-bridge.md](../specs/plugins/the-bridge.md), "The bridge"; [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Tabs, sub-tabs and addresses" and "The look"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "The settings pages".

## ADR-0064, ADR-0066: A frame holds no WebRTC unless its plugin holds the capability, and one file says how

A frame holds no WebRTC: the console serves every script of a bundle beginning with a line that takes it out wherever the script runs, and the frame's policy lets in no script but its own version of the bundle, so no realm runs a line of a plugin's before that one.
`outbound:webrtc` lifts it for one plugin's pages: a capability of the outbound family that is no host, opens none and is opened by none, required or optional as any is (ADR-0060).
How a frame is held is apart from what a capability says, in `frame-holds.ts` alone.
Where it is optional, and so may be withdrawn while the version stays, the plugin's scripts are kept in no cache.
Why: `connect-src` does not govern WebRTC and no browser honours a directive for it, so a frame could reach any server from the person's browser with what it was shown; it goes to any address a page names, which consent to one host cannot say; and how a frame is held will change, which no consent should.
Rejected: a nonce, a secret the browser's violation report gives away; a second policy or `strict-dynamic`, under which WebKit lets `import()` reach any host; any `outbound:<host>` lifting it, consent to one host turned into consent to every address; a family such as `frame:webrtc`, which names where it is enforced;
a second address of the scripts so that they cache, which moves the state into the frame's document, its policy and the route.
Spec: [plugins/security-and-limits.md](../specs/plugins/security-and-limits.md), "Security model"; [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [plugins/the-frame.md](../specs/plugins/the-frame.md), "The frame".

## ADR-0067, ADR-0078: A frame opens its links itself, in a new tab, and the browser holds it to a press in it

A frame opens a link itself: its sandbox may open a window, which is a page as any, out of the sandbox, and `open` of the frame's SDK opens a web or a mail address and nothing else, in a new tab with no opener and no referrer.
The browser holds the frame to a press in it, one window a press, and the console's page has no part in it.
A link takes no confirmation and no capability, and a path of the console's stays `navigate`'s.
Why: a link in a plugin's page opens as a link does anywhere, and a page could already send what it is shown to any address the person follows; a browser keeps a press for the whole page, so the console's page cannot tell a press in a frame from a frame that acts as if there were one, while the browser counts a press in a frame for that frame and the pages above it alone.
Rejected: the console's page opening the address for a frame, since it tells a press in the frame neither by the focus, which a frame may take itself, nor by refusing a while after its own presses, which refuses a person's press in the frame; a confirmation before every link, which makes a link a dialog; a capability, which an administrator would consent to for every plugin that shows a link.
Spec: [plugins/the-frame.md](../specs/plugins/the-frame.md), "The frame"; [plugins/the-bridge.md](../specs/plugins/the-bridge.md), "The bridge".

## ADR-0063: A frame reads a person's picture by the person, and a plugin reads who was granted a role

A frame asks for a person's picture by the person: a route under its plugin's own path, called through the bridge, serves it through the cache and under the guard of the console's own pictures (ADR-0048), and takes no address.
An agent account's is the face the pages around the frame draw (ADR-0097): the route answers the parts it is drawn from, and the console's page draws it from this console's own sets and hands the frame the picture, saying whose it is.
It is open as the people are: to a person in a role of a plugin that holds `people:read`, of the people that person may see, or of anyone where it holds `people:read:all`.
A plugin reads who was granted a role of its own, under the same capabilities, and an administrator, who holds every role, is not listed for that alone.
Why: a frame has no network and no session, and one that could name an address could make the console ask a host of its choosing, and so carry out whatever it put in the address; a plugin that cannot ask who holds a role keeps a second list of those people in its settings.
Rejected: opening the frame's `img-src` to the console's pictures route, which no session reaches from an opaque origin and whose address would be the frame's to choose; opening it to the git hosts, where a viewer's address reaches the host; listing administrators among the holders, so that every decision of a plugin would reach every administrator;
drawing an agent account's face on the server, which holds the package's sets and not those a console's pages bring (`persona.avatarSets`), and so would show another face there; handing a frame the parts, with which every bundle carries the drawing and still not the sets.
Spec: [plugins/rest-and-command.md](../specs/plugins/rest-and-command.md), "REST"; [plugins/the-bridge.md](../specs/plugins/the-bridge.md), "The bridge"; [plugins/capabilities.md](../specs/plugins/capabilities.md), "Capabilities"; [plugins/roles-and-settings.md](../specs/plugins/roles-and-settings.md), "Roles and grants".

## ADR-0059, ADR-0062: A widget comes in the sizes it declares, one of them a phone's, and its frame is told its size

A widget comes in sizes of one family, each a number of cells of the front page's grid, and in nothing else: its manifest declares those it comes in and the one it starts at, and there is no free resizing.
Every widget has a size a phone's grid holds, or its manifest is refused; a grid offers the sizes that fit it, and a widget kept or started at one too wide takes the largest it comes in that fits.
The frame is told the size it has on this grid, at the start and when that changes, never one it is not shown at, and lays itself out for those cells.
Which widgets stand where is the person's to arrange (ADR-0061).
Why: the person at the page knows what they want to see and the plugin knows which layouts it can draw; a frame cannot lay itself out for every width, and a widget laid out for more cells than it is given has no way to know.
Rejected: free resizing, which a frame cannot follow and under which the grid would not hold; a widget that scrolls sideways on a phone, in a page that scrolls the other way; hiding what does not fit, a widget the person added gone from the phone with nothing to say why; telling the frame the columns alone, so that every plugin writes the same narrow layout under a name that says otherwise.
Open: widgets on a project's pages, which wait for the need.
Spec: [plugins/tabs-widgets-and-look.md](../specs/plugins/tabs-widgets-and-look.md), "Widgets"; [plugins/manifest.md](../specs/plugins/manifest.md), "The manifest"; [plugins/the-bridge.md](../specs/plugins/the-bridge.md), "The bridge".
