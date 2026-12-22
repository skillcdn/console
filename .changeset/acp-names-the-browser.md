---
"@skillcdn/console": patch
---

The `acp` driver names the agent's browser to the agent: with `browser` in the desk's `runner.json` at `headless`, which is what a file that names none means, or at `window`, the session it opens or goes on with is named the browser's relay, `console runner browser`, as the MCP server `chrome-devtools`, in the Agent Client Protocol's own shape for a server the agent starts itself. Nothing of the agent's own configuration is read or written. An agent that refuses a session with the server is opened one without it, and the session's record says so. Seen on Windows with Claude Code and Codex behind their adapters and with OpenCode, each of which opened a page with it.

Agent accounts: behind the `acp` driver your agent is named the runner's browser from this version on, unless your `runner.json` says otherwise. To use it: see that Google Chrome and its program are on the machine (`npm install -g chrome-devtools-mcp@latest`, on Node.js 20.19, 22.12 or later), and take a server that starts a browser out of your agent's own configuration. To keep a browser you set up yourself, or to have none: write `"browser": "none"` in your desk's `runner.json`. It is done when a tool of the browser opens a page, or, for none, when the file holds the line.

Why: a desk written for an agent behind `acp` names no browser, and a `runner.json` that names none means `headless`. Nothing tells the runner of a server in your agent's own configuration, and one browser uses your profile at a time. The protocol has no word for a server that did not start either: where the program is missing, your session says nothing of it and has no browser.
