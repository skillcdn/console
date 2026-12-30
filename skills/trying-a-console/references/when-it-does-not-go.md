# When a step does not go

`install.sh` keeps every setting it wrote: run again after a fix, it goes on from where it stood.
What it prints never holds a secret, so its lines may be read to the person as they are.

| What is seen | What to do |
|---|---|
| `the docker daemon does not answer` | Docker is not running: the person starts Docker Desktop, or the service. Run the script again. |
| Port 11199 is taken, or `docker compose` says a port is allocated | `bash console/deploy/install.sh --port <another>`: the console is then at `http://127.0.0.1:<another>`, the address of every later step. |
| `docker has a console called ... on this host already`, or `the database of a console called ...` | Nothing was changed. An earlier install is on this computer, below: [A console that is there already](#a-console-that-is-there-already). |
| Signing in at this console signs the person out of another one at `127.0.0.1` | A browser keeps one session for `127.0.0.1`, whatever the port. Each console is opened in a window of its own: another profile of the browser, or a private window. |
| `port 11196 of this host must be free` | Whatever listens on 11196 is stopped; the page that registers the app has no other port. |
| `no image ... could be pulled` | The registry is not reached, or holds no image of that version: `bash console/deploy/install.sh --build` builds it from the clone, which takes some minutes: in the background where the host cuts a command short. |
| `--verify needs gh, signed in ... or cosign`, or `where ... came from could not be verified` | Nothing was installed. The machine has neither tool, or the release has no attestation, as those up to 0.6.7 have none. Tell the person which; without `--verify` the script installs the image and does not check who built it, which is theirs to choose. |
| `unknown option: --github-app` | The release is older than this skill. The app is registered by hand, below. |
| `the image ... does not carry the script that registers a GitHub App` | An image of an older release was named: leave `--image` out, or register by hand, below. |
| `Nobody pressed "Create GitHub App" within 600 seconds` | Nothing was registered. Say the address to the person again, and run step 3 again. |
| GitHub shows an error in place of the app to confirm | Tell the person what GitHub's page says, and register by hand, below. Put GitHub's words in the last message, so that they can be reported. |
| `GitHub refused the exchange`, or its answer was not taken | An app may stand at GitHub with nothing taken from it: the person deletes it (Settings, Developer settings, GitHub Apps), and step 3 is run again. |
| `unknown option: --update` | The clone is of a release before 0.9.0: its one move is made by hand, as [the guide to upgrading](/deploy/upgrading.md#moving-to-a-newer-release) says, and every later one with `--update`. |
| `files of this checkout were changed here` | Nothing moved. `git -C console status` names the files; what was changed is put back or kept aside on the person's word, and the script is run again. |
| `this checkout holds what was committed on this host` | Nothing moved. The script names the commits and prints the commands that carry them over to the release: say to the person what the commits are, and run the commands one by one on their word. |
| `nothing here says which release this installation runs` | Nothing moved. The settings name the image by no version: the person says which release to run, and `--release <version>` names it. |
| `moving there would move it back`, or `running them would move it back` | Nothing moved: the script goes to no older release unasked. Going back is the person's word and `--release <version>`. |
| `is a release before 0.9.0` | Nothing moved. Going back there is a backup restored, not a move: [the guide to upgrading](/deploy/upgrading.md#moving-back) gives the order, on the person's word. |
| `git does not take these files for a checkout it may move` | The lines above it, marked `git:`, say why. A clone another user of the machine made is moved by that user. |
| `no image of ... could be pulled`, after `--update` | Nothing moved: the release's image is not published yet, or the registry is not reached. Run it again later, or name the release before with `--release <version>`. |
| `the console did not start`, or `did not become ready` | Nothing that was kept is gone. `(cd console/deploy && docker compose logs --tail 30 migrate api)` says why; the settings file is not what to read. Tell the person the two ways on that the script printed: what the log names mended and the script run again, or the release that ran before, with the command it names. |
| Signing in ends on a refusal | The console was opened as `localhost`: open `http://127.0.0.1:11199/`. Or the account that signed in is not the one that pressed: `bash console/deploy/install.sh --admins <their login>` names the first administrator, and they sign in again. |
| The press was made by another account than the person meant | The app is that account's, and it is the first administrator. `--admins <login>` makes another; from `console/deploy`, `docker compose run --rm --no-deps api admin revoke <the first login>` then takes the role back from the first; the app itself is deleted and made again only by its owner. |
| `EACCES` from `npm install -g`, which ends with 243 | npm installs into a folder of root's here, as a Node.js of the system's packages does. Say so to the person, and give npm a folder of their own: `npm config set prefix ~/.local`, then `export PATH="$HOME/.local/bin:$PATH"`, a line their shell's start file gets too, and the install again. Never with `sudo`: the command would be root's, and so would every update of it. |
| `console login` ends with exit 3 | The approval still waits: tell the person the address and the code again, and run the same command again while the code lasts. |
| `node --version` is older than 24 | 22 runs the command today and is not what the package is tested on; older does not run it. The person installs a current Node.js. |

## A console that is there already

Docker knows a console by its name, `skillcdn-console`, and not by its folder.
An earlier install may be there though its folder was deleted, where it was not taken down first.
The script says which folder it is of, and the ways on; the person chooses:

- **Going on with that one:** its own script, in its folder, and nothing of this one's.
- **A second one beside it:** the line it prints with `--name` and `--port`, which names what is free here: `--name console-2 --port 11299` for the first.
  The name is said this once, and the port is then the one of every later address.
- **Giving that one up:** `docker compose -p skillcdn-console down -v`, which deletes that board with everything on it: on their word alone.
  The script does not print it where that console's folder is gone and nothing here opens its database: it may be the person's own, moved, and is asked about first.
  Then step 2 is run again.

## Registering by hand

Where the script cannot register the app, the person does, as [the deploy guide](/deploy/README.md#signing-in) says: at GitHub, Settings, Developer settings, OAuth Apps, New OAuth App, with `http://127.0.0.1:11199` as the homepage and `http://127.0.0.1:11199/auth/gh/callback` as the callback, then a client secret.
They write two lines into `console/deploy/.env` themselves, where they wait commented out: `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`.
The agent does not open the file, and the secret is not said in the chat.
Then:

```sh
bash console/deploy/install.sh --url http://127.0.0.1:11199 --admins <their GitHub login>
```

and the workflow goes on at step 4.
