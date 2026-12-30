// Which repository a git started by a script acts on. git tells a hook, and a command a rebase
// runs, where its repository is through the environment (GIT_DIR and the rest), and a git started
// from there acts on that repository whatever folder it is started in: `git init` and
// `git add --all` in a scratch folder then rewrite the caller's own index and configuration. So a
// script here never hands its own environment to a git it starts: it says which repository it
// means, by one of the two functions below.
import process from "node:process";
import { fileURLToPath } from "node:url";

/** What tells git where its repository, its working tree and its index are, in place of the folder. */
const PLACES = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_ALTERNATE_OBJECT_DIRECTORIES",
  "GIT_NAMESPACE",
  "GIT_PREFIX",
];

/** A folder with no configuration of git's in it, in the place of a home: this one. */
const NO_HOME = fileURLToPath(new URL(".", import.meta.url));

/**
 * The environment of a git that acts on the repository of the folder it is started in: the
 * caller's, without what would point it at another. A check and a packer run under a hook read
 * the checkout they are in, by its folder, as they do when a person runs them.
 */
export function ofItsFolder(environment = process.env) {
  const own = { ...environment };
  for (const name of PLACES) delete own[name];
  return own;
}

/**
 * The environment of a git that acts on a scratch folder a test made: nothing of git's from the
 * caller at all, and neither the user's configuration nor the system's, so that a line-end
 * setting, an ignore list or a hook of the machine's changes nothing of what a test sees. git
 * finds a person's ignore list and attributes by their place in the home as well, with no
 * configuration that names them, so that place is shut too. And a git from before 2.32 does not
 * know the name that shuts the user's configuration: it reads the home's, so the home is one that
 * has none. The path that stands for no file is the same word on every system: git reads it
 * itself.
 */
export function ofAScratchFolder(environment = process.env) {
  const own = {};
  for (const [name, value] of Object.entries(environment)) {
    if (!name.toUpperCase().startsWith("GIT_")) own[name] = value;
  }
  return {
    ...own,
    HOME: NO_HOME,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    XDG_CONFIG_HOME: "/dev/null",
  };
}
