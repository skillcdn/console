#!/usr/bin/env bash
# Makes the smallest install on this host (README.md, "Installing with the script"): checks what
# it needs, writes the settings file with a database password of its own making when there is
# none, and brings compose.yaml up. Run again, it keeps every setting that is there and brings
# the console up on what it is told; nothing it writes is ever printed. The image it pulls is
# written to the settings by its digest, so the installation runs that image, whatever its tag
# means later, until this script is run again (ADR-0249). With --update it first moves these
# files to the newest release of the line of versions the installation is on, and with --release
# to the one named (ADR-0345): the way to a newer release, across to the next line, and back to
# the one before (upgrading.md).
#
# Usage: install.sh [options]
#
#   --update       first move these files, a git checkout, to the newest release of the line of
#                  versions the installation is on, 0.9 say: its tag is fetched from where the
#                  checkout was cloned, and that release's script runs with the other options.
#                  The settings and everything kept stay as they are. A newer line is said in
#                  the last line, and is never taken unasked
#   --release VERSION
#                  the same, to the release named: a newer one, the first of the next line once
#                  what its changelog marks Breaking: was read, or the one before to move back
#   --image REF    the console image; unless said, the image of the release these files are of
#   --build        build the image from this checkout instead, as skillcdn-console
#   --verify       before anything is written or started, check that the image was built by the
#                  release workflow of the console's repository, with gh where it is signed in,
#                  else with cosign; offline, take only a bundle that was made with --verify
#   --url ORIGIN   the origin people and agents use, such as https://console.example.com; it is
#                  what signing in is registered with, and is kept once a provider is set
#   --port PORT    the port of this host the console listens on (11199 unless said)
#   --name NAME    what docker calls this installation, skillcdn-console unless said: a second
#                  console on this host is made in a folder of its own, under a name and a port
#                  of its own, said the first time and kept in the settings
#   --bind ADDRESS the address of this host it listens on: 127.0.0.1 unless said, 0.0.0.0 where
#                  the proxy in front is on another machine
#   --packs DIR    the organization's packs: DIR/<name>, each a directory in the SkillCDN
#                  Format, is served at /local/org/<name>
#   --github-app   register the console at GitHub from here, where the settings name no identity
#                  provider yet: a page on this host sends a browser to GitHub, a person presses
#                  "Create GitHub App" there once, and what GitHub hands back is written into
#                  the settings. The origin is --url, else http://127.0.0.1:<port>, a trial's
#   --org LOGIN    with --github-app: register the app under this organization, whose members
#                  are then let in once the app is installed on it from its page
#   --admins LIST  the first administrators, by login, with commas between, made so once the
#                  console is up (its role admin, "admin grant"); with --github-app and no
#                  organization it is whoever registered the app, unless said
#   --github-url ORIGIN
#                  with --github-app: a GitHub Enterprise Server of your own in place of
#                  github.com, by its origin; its API is taken to be at ORIGIN/api/v3
#   --offline      reach nothing outside this host: check every file against the bundle's
#                  digests, stopping where they are missing or a file differs, load the images
#                  they name beside this script, and never pull
#   --whose        only look whether docker has another folder's installation under this one's
#                  name, say so where it has, and stop: what every run looks at first
#   --no-start     pull the image, write the settings and stop
#
# It reads no secret from its arguments and takes none. The database password is made here, and
# so is the secret signing in is sealed with, once the settings name an identity provider: its
# client id and secret are a person's to register and to write into .env beside this script,
# which only its owner may read, or GitHub's to hand this script with --github-app, which
# writes them there and prints neither.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
registry_image=ghcr.io/skillcdn/console
# The tag of a release in the console's repository is this, an @ and the version.
package=@skillcdn/console
# Who builds the image of a release, which --verify checks: the release workflow of the
# console's repository on its main branch, as GitHub Actions names the job that signed.
source_repo=skillcdn/console
builder=https://github.com/$source_repo/.github/workflows/release.yml@refs/heads/main
issuer=https://token.actions.githubusercontent.com
# The last release whose image was published before images were attested.
unattested=0.6.7
# The first release whose way back is promised (upgrading.md, "Moving back"): of a console
# before it, on the database a later one has migrated, nothing is.
promised=0.9.0
# Where the page that registers a GitHub App is served while it waits: beside the console's port.
registrar_port=11196
# The script that registers one, where the console's image carries its own skills.
registrar=/app/packs/skillcdn/console/skills/deploying-a-console/scripts/github-app.mjs

update=false
named=false
wanted=""
image=""
build=false
verify=false
url=""
port=""
bind=""
packs=""
github_app=false
org=""
admins=""
github_url=""
name=""
whose=false
offline=false
start=true

fail() {
  echo "install: $*" >&2
  exit 1
}

# How this script is run again, as the lines it prints say it: a copy that is not executable, or
# that was named without its directory, is run by bash and by its path.
case "$0" in
  */*) me=$(printf '%q' "$0") ;;
  *) me=$(printf '%q' "./$0") ;;
esac
[ -x "$0" ] || me="bash $me"
restore=$(printf '%q' "$(dirname "$0")")/restore.sh
there=$(printf '%q' "$here")

# What this run is told beside --update and --release, which the script of the release moved to
# is told in turn.
rest=()
while [ $# -gt 0 ]; do
  case "$1" in
    --update | --release) ;;
    --image | --url | --port | --bind | --packs | --org | --admins | --github-url | --name) [ $# -lt 2 ] || rest+=("$1" "$2") ;;
    *) rest+=("$1") ;;
  esac
  case "$1" in
    --update) update=true; shift ;;
    # That a release was named is kept apart from its name: an empty one, as a variable nobody
    # set is, names no release, and never means the newest.
    --release) [ $# -ge 2 ] || fail "--release takes a version, such as 0.9.0"; update=true; named=true; wanted=$2; shift 2 ;;
    --image) [ $# -ge 2 ] || fail "--image takes an image reference"; image=$2; shift 2 ;;
    --build) build=true; shift ;;
    --verify) verify=true; shift ;;
    --url) [ $# -ge 2 ] || fail "--url takes an origin"; url=$2; shift 2 ;;
    --port) [ $# -ge 2 ] || fail "--port takes a port"; port=$2; shift 2 ;;
    --bind) [ $# -ge 2 ] || fail "--bind takes an address"; bind=$2; shift 2 ;;
    --packs) [ $# -ge 2 ] || fail "--packs takes a directory"; packs=$2; shift 2 ;;
    --github-app) github_app=true; shift ;;
    --org) [ $# -ge 2 ] || fail "--org takes an organization's login"; org=$2; shift 2 ;;
    --admins) [ $# -ge 2 ] || fail "--admins takes logins, with commas between"; admins=$2; shift 2 ;;
    --github-url) [ $# -ge 2 ] || fail "--github-url takes an origin"; github_url=$2; shift 2 ;;
    --name) [ $# -ge 2 ] || fail "--name takes a name, such as console-2"; name=$2; shift 2 ;;
    --whose) whose=true; shift ;;
    --offline) offline=true; shift ;;
    --no-start) start=false; shift ;;
    -h | --help) sed -n '2,54p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) fail "unknown option: $1 (see --help)" ;;
  esac
done

case "$url" in
  "" | http://* | https://*) ;;
  *) fail "--url is an origin with its scheme, such as https://console.example.com" ;;
esac
url=${url%/}
case "$port" in
  "") ;;
  *[!0-9]*) fail "--port is a number" ;;
esac
case "$bind" in
  "") ;;
  *[!0-9a-fA-F.:]*) fail "--bind is an address of this host, such as 127.0.0.1 or 0.0.0.0" ;;
esac
case "$org" in
  "") ;;
  -* | *[!0-9a-zA-Z-]*) fail "--org is the organization's login at GitHub, as it reads in its address" ;;
esac
case "$admins" in
  "") ;;
  *[!0-9a-zA-Z@._,-]*) fail "--admins is logins at the provider, or addresses, with commas between and no space" ;;
esac
github_url=${github_url%/}
case "$github_url" in
  "") ;;
  http://*/* | https://*/* | *[!0-9a-zA-Z:/._-]*) fail "--github-url is your GitHub Enterprise Server's origin, such as https://github.example.com, without a path" ;;
  http://* | https://*) ;;
  *) fail "--github-url is your GitHub Enterprise Server's origin, such as https://github.example.com" ;;
esac
case "$name" in
  "") ;;
  [!0-9a-z]* | *[!0-9a-z_-]*) fail "--name is lowercase letters, digits, - and _, a letter or a digit first, such as console-2" ;;
esac
if [ -n "$org" ] && ! $github_app; then
  fail "--org goes with --github-app: it names the organization the app is registered under"
fi
if [ -n "$github_url" ] && ! $github_app; then
  fail "--github-url goes with --github-app: it names the GitHub the app is registered at"
fi
if $build && [ -n "$image" ]; then
  fail "--build and --image name two different images"
fi
if $build && $offline; then
  fail "--build fetches what the image is built from; an offline installation takes its image from the bundle"
fi
if $build && $verify; then
  fail "--verify checks where an image of a registry came from; --build makes the image here"
fi
if $update && $offline; then
  fail "an installation without internet moves with a newer bundle: copy the bundle's files over this directory, and run ./install.sh --offline there (upgrading.md)"
fi

command -v docker >/dev/null 2>&1 || fail "docker is not installed"
docker compose version >/dev/null 2>&1 || fail "the compose plugin of docker is not installed (docker compose version)"
docker info >/dev/null 2>&1 || fail "the docker daemon does not answer; start it, or run this as a user who may use it"

# A value made of 32 random bytes, in hex: long enough for every secret the console reads.
secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 32
  else
    head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

# The digests of files, by whichever of the two tools the host has.
digests() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$@"
  else
    fail "neither sha256sum nor shasum is installed: the bundle's files cannot be checked"
  fi
}

env_file=$here/.env

# The value of a setting in the file, or nothing. A line that is commented out sets nothing.
setting() {
  [ -f "$env_file" ] || return 0
  sed -n "s/^$1=//p" "$env_file" | tail -n 1
}

# What a line of the settings says while no run here has seen the console ready (mark_first).
not_yet="# Nothing has run here yet: install.sh takes this line out once the console was ready."

# What docker calls this installation, by which compose knows its containers and its volumes:
# what the shell or the settings name, else the name compose.yaml has for every checkout alike.
named_here=${COMPOSE_PROJECT_NAME:-$(setting COMPOSE_PROJECT_NAME)}
named_here=${named_here:-$(sed -n 's/^name: *//p' "$here/compose.yaml" | head -n 1)}

# The containers of a name, those of one service of compose.yaml where it is said.
containers() {
  local only=(--filter "label=com.docker.compose.project=$1")
  [ -z "${2:-}" ] || only+=(--filter "label=com.docker.compose.service=$2")
  docker ps -aq "${only[@]}" 2>/dev/null || true
}

# The folder the containers of a name were made from: this one where any of them was, by however
# its path is spelled, a link or a drive's letter, else another's, or nothing where docker does
# not say.
folder_of() {
  local id one other=""
  for id in $(containers "$1"); do
    one=$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$id" 2>/dev/null | tr -d '\r' || true)
    [ -n "$one" ] || continue
    if [ "$one" -ef "$here" ]; then
      other=$here
      break
    fi
    other=${other:-$one}
  done
  printf '%s\n' "$other"
}

# The password compose would hand the database from here, or nothing where it cannot be told. It
# is asked of compose: the shell's goes before the file's, as in the installation made by hand,
# and a line of the file may have quotes or a comment. What compose prints doubles each $, and a
# value with a backslash is one no address of a database holds as it is.
password_here() {
  (cd "$here" && docker compose config --format json postgres </dev/null 2>/dev/null) | tr -d '\r' |
    sed -nE 's/^.*"POSTGRES_PASSWORD": *"(([^"\\]|\\.)*)".*$/\1/p' | head -n 1 |
    sed -e 's/\$\$/$/g' -e 's/\\u0026/\&/g' -e 's/\\u003c/</g' -e 's/\\u003e/>/g' -e '/\\/d' || true
}

# Whether this folder's password is the one the database of a name was made with: "yes" where it
# opens it, or, where the database does not run, where its container was made with it; "no"
# where it is refused; nothing where neither can be told. A database keeps the password of its
# first start, so this holds where the folder was moved, and where another folder's containers
# took the place of this one's. The password goes in the environment, and is no argument.
these_settings_open() {
  local box said
  local -x PGPASSWORD
  PGPASSWORD=$(password_here)
  [ -n "$PGPASSWORD" ] || return 0
  box=$(containers "$1" postgres | head -n 1 || true)
  [ -n "$box" ] || return 0
  # By the container's own address: on its loopback PostgreSQL asks for no password.
  if said=$(MSYS_NO_PATHCONV=1 docker exec -e PGPASSWORD "$box" sh -c 'psql -h "$(hostname -i | cut -d" " -f1)" -U console -d console -Atc "select 1"' 2>&1 </dev/null); then
    echo yes
    return 0
  fi
  case "$said" in
    *"password authentication failed"*) echo no ;;
    *) [ "$(password_of "$box")" != "$PGPASSWORD" ] || echo yes ;;
  esac
}

# The password a container of the database was made with, or nothing.
password_of() {
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$1" 2>/dev/null | tr -d '\r' | sed -n 's/^POSTGRES_PASSWORD=//p' | head -n 1 || true
}

# The number of a second console that is free here: docker has nothing of the name console-<number>,
# and no container that runs publishes the port that goes with it, 11299 with 2.
free_number() {
  local number=2
  while [ "$number" -lt 100 ] && [ -n "$(
    containers "console-$number"
    docker volume ls -q --filter "label=com.docker.compose.project=console-$number" 2>/dev/null
    docker ps -q --filter "publish=$((11099 + number * 100))" 2>/dev/null
  )" ]; do
    number=$((number + 1))
  done
  echo "$number"
}

# Stops where docker has another installation of this one's name on this host (ADR-0171): compose
# would put this folder's containers in the place of that one's, on its database, which these
# settings do not open, and neither console would run. Before anything is pulled, written or
# started. An installation made by hand keeps its password where only its operator knows: in the
# folder its containers were made from it goes on. Where no console is found in that folder it may
# be this one, moved, which cannot be told: it is said, with what is missing, and no way to
# delete the board.
not_anothers() {
  local project=$1 folder volume="" line others="" i number untold=false password_first
  [ -n "$project" ] || return 0
  [ "$(these_settings_open "$project")" != yes ] || return 0
  folder=$(folder_of "$project")
  [ "$folder" != "$here" ] || return 0
  [ -f "$folder/compose.yaml" ] || untold=true
  if [ -n "$folder" ] && $untold; then
    line="docker has a console called $project on this host already, made in $folder, where none is found now: it may be this one, moved, and nothing here opens its database"
  elif [ -n "$folder" ]; then
    line="docker has a console called $project on this host already, and it is another folder's: $folder"
  else
    # Its containers are gone and its database is not: a first run, which would make a password
    # of its own, does not open it.
    if ! $whose && [ ! -f "$env_file" ] && [ -z "${POSTGRES_PASSWORD:-}" ]; then
      volume=$(docker volume ls -q --filter "label=com.docker.compose.project=$project" --filter label=com.docker.compose.volume=postgres-data 2>/dev/null | head -n 1 || true)
    fi
    [ -n "$volume" ] || return 0
    line="docker has the database of a console called $project on this host already ($volume), and this folder has no settings: its password, which alone opens it, is in neither a .env beside this script nor the environment"
  fi
  number=$(free_number)
  password_first="say the password of its database: put the .env it ran with beside this script, or set POSTGRES_PASSWORD in the environment, and run this again."
  {
    echo "install: $line"
    # restore.sh, which asks this first, came to bring a board back: it is told of no way to give
    # one up.
    if $whose; then
      echo "  Nothing was changed. A restore from here would put the backup in the place of that console's board."
      if $untold; then
        echo "  To restore its board, $password_first"
      elif [ -f "$folder/restore.sh" ]; then
        echo "  To restore that one's board, run the script of its own folder, with the backup:"
        echo "    bash $(printf '%q' "$folder/restore.sh")"
      else
        echo "  To restore that one's board, run restore.sh in the folder it was made in, or put that folder's .env beside this script and run this again."
      fi
      echo "  To restore into a second console beside it, make that one here first, with a name and a port of its own, and run this again:"
      echo "    $me --name console-$number --port $((11099 + number * 100))"
      exit 1
    fi
    echo "  Nothing was changed. Begun from here, this console would take the place of that one on its database, and neither would run."
    if $untold; then
      echo "  To go on with that one, $password_first"
    elif [ -n "$folder" ] && [ -f "$folder/install.sh" ]; then
      echo "  To go on with that one, run its own script:"
      echo "    bash $(printf '%q' "$folder/install.sh")"
    else
      echo "  To go on with that one, run the script of the folder it was made in, or put that folder's .env beside this script and run this again."
    fi
    # What this run was told goes on being said, but for the name and the port of before.
    for ((i = 0; i < ${#rest[@]}; i += 1)); do
      case "${rest[i]}" in
        --name | --port) i=$((i + 1)) ;;
        *) others="$others $(printf '%q' "${rest[i]}")" ;;
      esac
    done
    echo "  To have a second console beside it, give this one a name and a port of its own:"
    echo "    $me$others --name console-$number --port $((11099 + number * 100))"
    $untold || echo "  To give that one up: this deletes its containers and its database, with everything on its board, and nothing brings it back:
    docker compose -p $project down -v"
  } >&2
  exit 1
}

if [ -n "$name" ] && [ "$name" != "$named_here" ]; then
  # A name is an installation's from its first start: under another, compose would begin an
  # empty database, and what is on the board would seem gone. One made by hand is told by its
  # containers, since no run of this script wrote its settings.
  if [ "$(these_settings_open "$named_here")" != no ] &&
    { { [ -n "$(setting CONSOLE_IMAGE)" ] && ! grep -qxF "$not_yet" "$env_file"; } || [ "$(folder_of "$named_here")" = "$here" ]; }; then
    fail "the console of this folder is called $named_here, and keeps that name: a second console is made in a folder of its own, with --name there. Nothing was changed"
  fi
  export COMPOSE_PROJECT_NAME=$name
  named_here=$name
fi
not_anothers "$named_here"
! $whose || exit 0

# A value of what the registration of a GitHub App answered, by its name, or nothing.
registered=""
answered() {
  printf '%s\n' "$registered" | sed -n "s/^$1=//p" | tail -n 1
}

# Writes a setting, in place of the line that set it before.
set_setting() {
  local key=$1 value=$2 rest
  rest=$(mktemp)
  if [ -f "$env_file" ]; then
    grep -v "^$key=" "$env_file" >"$rest" || true
  fi
  printf '%s=%s\n' "$key" "$value" >>"$rest"
  cat "$rest" >"$env_file"
  rm -f "$rest"
}

# The digest of what a `docker pull` fetched, read from what the pull printed: the digest of
# what the name meant in the registry at that moment. The same in bundle.sh.
pulled_digest() {
  sed -n 's/^Digest: \(sha256:[0-9a-f]\{64\}\)[[:space:]]*$/\1/p' | tail -n 1
}

# Checks that the image of a digest was built by the release workflow of the console's
# repository (ADR-0249): the attestation that workflow signed for the digest is asked of GitHub
# by gh, where gh is signed in, and is otherwise read by cosign beside the image in its
# registry. Says which of the two checked, in `verified`. The same in bundle.sh.
verified=""
verify_provenance() {
  local ref=$1
  if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
    echo "verifying where $ref came from, with gh"
    gh attestation verify "oci://$ref" --repo "$source_repo" --cert-identity "$builder" || return 1
    verified=gh
  elif command -v cosign >/dev/null 2>&1; then
    echo "verifying where $ref came from, with cosign"
    cosign verify-attestation --type slsaprovenance1 --certificate-oidc-issuer "$issuer" \
      --certificate-identity "$builder" "$ref" >/dev/null || return 1
    verified=cosign
  else
    fail "--verify needs gh, signed in (gh auth login), or cosign 3 or newer, and this host has neither"
  fi
}

# The release these files are of: named by the bundle, else read from the checkout.
release=""
bundled=""
if [ -f "$here/VERSION" ]; then
  release=$(sed -n 's/^version=//p' "$here/VERSION")
  bundled=$(sed -n 's/^image=//p' "$here/VERSION" | head -n 1)
  [ -n "$image" ] || image=$bundled
elif [ -f "$here/../packages/console/package.json" ]; then
  release=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$here/../packages/console/package.json" | head -n 1)
fi

# The three numbers of a release, with spaces between, or nothing for what is none.
numbers() {
  case "$1" in
    "" | *[!0-9.]* | .* | *. | *..*) return 0 ;;
  esac
  local IFS=.
  # shellcheck disable=SC2086
  set -- $1
  if [ $# -eq 3 ]; then
    echo "$1 $2 $3"
  fi
}

# Whether the first release is newer than the second. Neither, where one of them is no release.
newer() {
  local a b
  a=$(numbers "$1")
  b=$(numbers "$2")
  if [ -z "$a" ] || [ -z "$b" ]; then
    return 1
  fi
  # shellcheck disable=SC2086
  set -- $a $b
  if [ "$1" -ne "$4" ]; then
    [ "$1" -gt "$4" ]
  elif [ "$2" -ne "$5" ]; then
    [ "$2" -gt "$5" ]
  else
    [ "$3" -gt "$6" ]
  fi
}

# Whether the installation runs the image of a release, which follows the release these files
# are of, or has none yet; an image of its own it keeps.
follows_releases() {
  case "$(setting CONSOLE_IMAGE)" in
    "" | "$registry_image" | "$registry_image":* | "$registry_image"@*) return 0 ;;
    *) return 1 ;;
  esac
}

# The release the installation runs, or nothing where nothing says it: the number its settings
# name the image by; else, for a name that is no number, as :latest and a digest alone are, the
# version the image of a release names in its label, read from the console's container, which is
# what runs, and from the image the settings name where no container says it. An image of the
# installation's own is asked nothing: its label is its builder's to write.
running() {
  local kept said id label
  kept=$(setting CONSOLE_IMAGE)
  if [ -z "$kept" ] || ! follows_releases; then
    return 0
  fi
  label='{{ index .Config.Labels "org.opencontainers.image.version" }}'
  said=""
  case "$kept" in
    "$registry_image":*) said=${kept#"$registry_image":}; said=${said%%@*} ;;
  esac
  if [ -z "$(numbers "$said")" ]; then
    id=$(cd "$here" && docker compose ps -q api 2>/dev/null | head -n 1) || id=""
    said=""
    [ -z "$id" ] || said=$(docker inspect --format "$label" "$id" 2>/dev/null | tr -d '\r' | head -n 1) || said=""
  fi
  if [ -z "$(numbers "$said")" ]; then
    said=$(docker image inspect --format "$label" "$kept" 2>/dev/null | tr -d '\r' | head -n 1) || said=""
  fi
  [ -z "$(numbers "$said")" ] || echo "$said"
}

# Whether the console of this installation answers that it is healthy.
healthy() {
  local id
  id=$(cd "$here" && docker compose ps -q api 2>/dev/null | head -n 1) || return 1
  [ -n "$id" ] && [ "$(docker inspect --format '{{.State.Health.Status}}' "$id" 2>/dev/null)" = healthy ]
}

# What the installation runs as this run begins, before anything is written: its release, and the
# image its settings name, whoever's it is. Where it runs an image of the releases and nothing
# says of which, no run that was not told the release goes on: it could not know that it moves
# nothing back.
ran=$(running)
was=$(setting CONSOLE_IMAGE)
was_of_releases=true
follows_releases || was_of_releases=false
unsaid=false
if [ -z "$ran" ] && [ -n "$was" ] && $was_of_releases; then
  unsaid=true
fi
# Whether nothing has run here yet, which is said to whoever's first installation fails, since
# there is nothing they could go back to: the settings name no image and there is no console's
# container; or a line in the settings says that the runs before this one never saw it ready.
first=false
if [ -z "$was" ]; then
  [ -n "$(cd "$here" && docker compose ps -aq api 2>/dev/null)" ] || first=true
elif grep -qxF "$not_yet" "$env_file" && ! healthy; then
  first=true
fi
mark_first() {
  local rest
  if $first; then
    grep -qxF "$not_yet" "$env_file" || printf '%s\n' "$not_yet" >>"$env_file"
  elif grep -qxF "$not_yet" "$env_file"; then
    rest=$(mktemp)
    grep -vxF "$not_yet" "$env_file" >"$rest" || true
    cat "$rest" >"$env_file"
    rm -f "$rest"
  fi
}
# The release the files were of before the run that handed over to this script moved them.
files_before=${SKILLCDN_CONSOLE_FILES_BEFORE:-}
[ -n "$(numbers "$files_before")" ] || files_before=""
stop_unsaid() {
  fail "nothing here says which release this installation runs: its settings name the image as $(setting CONSOLE_IMAGE), which is no release's number, and neither the console's container nor that image names one. So that no run moves it back unasked, say which release to run, with $me --release <version>, or which image, with --image"
}

# The newer lines of versions that --update found and did not take (ADR-0345), each by its newest
# release, in their order: said in the last line of the run, where it is read, by the script of
# the release moved to as well. Lines are crossed one by one, so the next is the one it names the
# way to.
newer_lines=""
for one in ${SKILLCDN_CONSOLE_NEWER_LINES:-}; do
  [ -z "$(numbers "$one")" ] || newer_lines=${newer_lines:+$newer_lines }$one
done
say_newer_lines() {
  local next line one lines="" under read
  [ -n "$newer_lines" ] || return 0
  next=${newer_lines%% *}
  line=${next%.*}
  for one in $newer_lines; do
    lines=${lines:+$lines, }${one%.*}
  done
  under="under $next"
  [ "$next" = "$line.0" ] || under="from $line.0 to $next"
  read="what the changelog marks Breaking: $under (packages/console/CHANGELOG.md of the repository), then run: $me --release $next"
  if [ "$next" = "$newer_lines" ]; then
    echo "A newer line of versions is out, $line, and --update stays on the line the installation is on. To cross, first read $read"
  else
    echo "Newer lines of versions are out, $lines, and --update stays on the line the installation is on. They are crossed one by one, each once what its own releases mark Breaking: was read and done. The next is $line: first read $read"
  fi
}

# Git's own words where it refuses, each line marked as its own: what it says of a checkout that
# is another user's, or of a remote that does not answer, is what the operator can act on.
said_by_git() {
  printf '%s\n' "$1" | sed -e '/^[[:space:]]*$/d' -e 's/^/  git: /' >&2
}

# Moves these files to another release (--update, --release, ADR-0345): its tag is fetched from
# where this checkout was cloned and checked out, and the script of that release then runs in
# place of this one, with the other options. Nothing of the installation is touched here: the
# settings and the packs are no files of the checkout. The shell has read this function whole
# before it runs, and never reads on in a file that changed under it: every way out of it after
# the files moved ends the script or hands over to the other one.
move_files() {
  local top tag changed said all one on line newest own count oldest base at again depth
  ! $named || [ -n "$(numbers "$wanted")" ] || fail "--release is a version of the console, such as 0.9.0"
  command -v git >/dev/null 2>&1 || fail "git is not installed, and it fetches the files of a release"
  if ! said=$(git -C "$here" rev-parse --show-toplevel 2>&1); then
    said_by_git "$said"
    fail "git does not take these files for a checkout it may move, and says why above. Where they are a checkout another user cloned, run this as the user who cloned them. Where they are no checkout, take the files of the release, a clone of its tag or a bundle, put $env_file beside their install.sh, and run that (upgrading.md). Nothing was changed"
  fi
  top=$said
  if $named; then
    # Named, any release is gone to but one before the first whose way back is promised: such a
    # console is not started on a database a later one has migrated without its operator saying so.
    if $start && newer "$promised" "$wanted"; then
      fail "$wanted is a release before $promised, and nothing is promised of it on the database as a later release left it: it is not started here. The way there is the backup taken before the move, restored first with $restore --no-start <its folder>, and the files taken after it with $me --release $wanted --no-start (upgrading.md, \"Moving back\"). Nothing was changed"
    fi
  else
    # Unnamed, the newest release of the line the installation is on: the line of what runs,
    # and of these files where nothing runs yet. A newer line is crossed by name alone, since
    # its first release may take away what a plugin or an agent's machine of this line uses.
    ! $unsaid || stop_unsaid
    if ! said=$(git -C "$top" ls-remote --tags --refs origin "refs/tags/$package@*" 2>&1); then
      said_by_git "$said"
      fail "the releases could not be read from where this checkout was cloned (git ls-remote origin), and git says why above; name one with --release <version>. Nothing was changed"
    fi
    all=$(printf '%s\n' "$said" |
      sed -n 's#^.*refs/tags/.*@\([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)$#\1#p' |
      sort -t. -k1,1n -k2,2n -k3,3n)
    [ -n "$all" ] || fail "where this checkout was cloned from names no release (git ls-remote origin); name one with --release <version>. Nothing was changed"
    newest=$(printf '%s\n' "$all" | tail -n 1)
    on=${ran:-$release}
    if [ -z "$(numbers "$on")" ]; then
      wanted=$newest
    else
      line=${on%.*}
      while IFS= read -r one; do
        case "$one" in
          "$line".*) wanted=$one ;;
        esac
      done <<EOF
$all
EOF
      [ -n "$wanted" ] || fail "where this checkout was cloned from names no release of the line this installation is on, $line (git ls-remote origin); name one with --release <version>. Nothing was changed"
    fi
    # No run moves an installation back unasked: a remote that knows fewer releases than what
    # runs, as a mirror that stood still does, is not followed there.
    if newer "$on" "$wanted"; then
      fail "this installation runs $on, and the newest release of its line where this checkout was cloned from is $wanted: moving there would move it back. Nothing was changed. To go there all the same, name it: $me --release $wanted"
    fi
    # The newest release of each line after that one.
    newer_lines=$(printf '%s\n' "$all" | awk -F. -v at="$wanted" '
      seen { line = $1 "." $2; if (kept != "" && line != last) print kept; last = line; kept = $0 }
      $0 == at { seen = 1 }
      END { if (kept != "") print kept }' | tr '\n' ' ')
    newer_lines=${newer_lines% }
    export SKILLCDN_CONSOLE_NEWER_LINES=$newer_lines
  fi
  # An image of the installation's own is no release's: the files move, and the image is said.
  if [ -z "$image" ] && ! $build && ! follows_releases; then
    echo "this installation runs an image of its own, $(setting CONSOLE_IMAGE), and keeps it: name the one to run with --image"
  fi
  if [ "$wanted" = "$release" ]; then
    echo "these files are of $release already"
    return 0
  fi
  changed=$(git -C "$top" status --porcelain --untracked-files=no) || fail "git could not say whether files of this checkout were changed"
  [ -z "$changed" ] || fail "files of this checkout were changed here, and moving to $wanted would write over them: put the changes aside first (git -C $top status); nothing was changed"
  # Commits made on this host, which no branch of the remote and no tag has, are the operator's
  # changes to the files, a volume put elsewhere in compose.yaml say. Checking a release out
  # would leave them behind and start the console without them, so they are named, with the way
  # to carry them over, and nothing moves.
  own=$(git -C "$top" rev-list HEAD --not --remotes --tags) || fail "git could not say whether this checkout holds commits of its own; nothing was changed"
  if [ -n "$own" ]; then
    count=$(printf '%s\n' "$own" | wc -l | tr -d '[:space:]')
    oldest=$(printf '%s\n' "$own" | tail -n 1)
    base=$(git -C "$top" rev-parse --quiet --verify --short "$oldest^" 2>/dev/null) || base=""
    tag=$package@$wanted
    at=$(printf '%q' "$top")
    again="$me --release $wanted"
    for one in ${rest[@]+"${rest[@]}"}; do
      again="$again $(printf '%q' "$one")"
    done
    depth=""
    [ "$(git -C "$top" rev-parse --is-shallow-repository 2>/dev/null)" != true ] || depth=" --depth 1"
    {
      echo "install: this checkout holds what was committed on this host and no release has, $count in all. Moving to $wanted would leave that behind, and start the console without it:"
      git -C "$top" log --no-decorate --format='  %h %s' -n 5 HEAD --not --remotes --tags
      [ "$count" -le 5 ] || echo "  ... and the rest: git -C $at log --oneline HEAD --not --remotes --tags"
      if [ -z "$base" ]; then
        echo "Nothing was changed. It shares no commit with the releases, so nothing here says how it is carried over: take a clone of the release, and bring what was changed there."
      elif [ -z "$(git -C "$top" rev-list --merges HEAD --not --remotes --tags)" ]; then
        # One after the other on top of a release: put on top of the other one as they are, but
        # for what that one has already.
        echo "Nothing was changed. To carry that over, run these three: the first takes the files of $wanted from the remote, the second keeps what is here under a name, and the third puts what was committed here on top of $wanted and then starts the console."
        echo "  git -C $at fetch$depth origin tag $tag"
        echo "  git -C $at branch kept-${release:-before}"
        echo "  git -C $at rebase --onto refs/tags/$tag $base && $again"
        echo "Where git stops at a conflict, $wanted and a commit of this host changed the same lines and nothing was started: mend the file as git says, go on with git rebase --continue, and then run $again"
      elif newer "$wanted" "$release"; then
        # A merge among them holds what no commit beside it does, and is not taken apart.
        echo "Nothing was changed. There is a merge among them, so the way on is one more: merge $wanted into what is here, and start the console from that."
        echo "  git -C $at fetch origin tag $tag"
        echo "  git -C $at merge --no-edit refs/tags/$tag && $again"
        echo "Where git stops at a conflict, both changed the same lines and nothing was started: mend the file and commit as git says, and then run $again"
      else
        echo "Nothing was changed. There is a merge among them, and what was merged is not taken back out by this script: take a clone of $wanted, and bring what was changed there."
      fi
    } >&2
    exit 1
  fi
  # The image before the files: a release whose image is not published yet moves nothing.
  if [ -z "$image" ] && ! $build && follows_releases; then
    echo "taking the image of $wanted before any file moves"
    docker pull "$registry_image:$wanted" >/dev/null 2>&1 ||
      fail "no image of $wanted could be pulled from $registry_image: the release is not published there yet, or no registry answered. Nothing was changed"
    rest+=(--image "$registry_image:$wanted")
  fi
  tag=$package@$wanted
  echo "fetching the files of $wanted"
  # A checkout that holds one commit, as a clone of a tag made with --depth 1 does, stays so.
  if [ "$(git -C "$top" rev-parse --is-shallow-repository 2>/dev/null)" = true ]; then
    git -C "$top" fetch --quiet --depth 1 origin "refs/tags/$tag:refs/tags/$tag" || fail "the tag $tag could not be fetched from where this checkout was cloned; nothing was changed"
  else
    git -C "$top" fetch --quiet origin "refs/tags/$tag:refs/tags/$tag" || fail "the tag $tag could not be fetched from where this checkout was cloned; nothing was changed"
  fi
  git -C "$top" checkout --quiet --detach "refs/tags/$tag" || fail "the files of $wanted could not be checked out; the installation runs as it did"
  echo "these files are of $wanted now, and were of ${release:-no release} before; the installation follows"
  export SKILLCDN_CONSOLE_FILES_BEFORE=$release
  exec bash "$here/install.sh" ${rest[@]+"${rest[@]}"}
}
if $update; then
  move_files
  # The release asked for is the one these files are of: the image is that release's, whatever
  # the installation ran, so that a move back that was asked for is made.
  if [ -z "$image" ] && ! $build && follows_releases; then
    image=$registry_image:$release
  fi
fi

if $offline; then
  # An installation without internet is made from a bundle, and a bundle is held to its digests:
  # without them nothing says that what arrived is what was made, so nothing is installed.
  [ -f "$here/SHA256SUMS" ] || fail "there is no SHA256SUMS beside this script, and an offline installation is made from a bundle whose files are held to it; nothing was installed. Make the bundle with bundle.sh where there is internet, and carry the whole directory"
  echo "checking the files of the bundle against its digests"
  (cd "$here" && digests -c SHA256SUMS | { grep -v ': OK$' || true; }) || fail "a file of the bundle is not what the bundle was made with; nothing was installed"
  # Nothing can be asked of a registry here. What a bundle says of its image was written when
  # it was made, where the image was verified, and is under the digests just checked.
  if $verify; then
    how=""
    [ ! -f "$here/VERSION" ] || how=$(sed -n 's/^verified=//p' "$here/VERSION" | head -n 1)
    if [ -z "$how" ] || [ "$image" != "$bundled" ]; then
      fail "--verify takes a bundle made with bundle.sh --verify, and the image it names; this one does not say that the image was verified"
    fi
    echo "the bundle's image was verified when the bundle was made (with $how)"
  fi
  for archive in "$here"/images/*.tar "$here"/images/*.tar.gz; do
    [ -f "$archive" ] || continue
    # Only what the digests name is of the bundle: an archive put beside it is not loaded.
    sed 's/^[0-9a-f]* [ *]//' "$here/SHA256SUMS" | grep -qxF "./images/$(basename "$archive")" ||
      fail "images/$(basename "$archive") is not a file of the bundle, whose digests do not name it; nothing was installed"
    echo "loading $(basename "$archive")"
    docker load -i "$archive" >/dev/null
  done
fi

if $build; then
  [ -f "$here/Dockerfile" ] && [ -f "$here/../package.json" ] || fail "--build needs the repository these files came from"
  image=skillcdn-console
  echo "building $image"
  docker build -f "$here/Dockerfile" -t "$image" "$here/.."
fi

# The image: the one this run names, or the bundle's; else the one the settings name, when it
# is the installation's own. An image of the releases' registry is not: it follows the release
# these files are of, so that running the script again from the files of a newer release moves
# the installation to that release.
pull=true
if [ -z "$image" ]; then
  kept=$(setting CONSOLE_IMAGE)
  case "$kept" in
    "" | "$registry_image" | "$registry_image":* | "$registry_image"@*)
      # A run that was not asked to moves no installation back: files of an older release than
      # the one that runs, as a checkout is after --image named a newer one, stop here, and so
      # does a run that cannot know which release runs.
      ! $unsaid || stop_unsaid
      if newer "$ran" "$release"; then
        fail "this installation runs $ran, and these files are of $release: running them would move it back. Move the files forward with $me --update, or say which release to run with $me --release <version>"
      fi
      image=$registry_image:${release:-latest}
      ;;
    *) image=$kept; pull=false ;;
  esac
fi
if $offline || $build; then
  pull=false
fi

# What a registry gives is written to the settings by its digest (ADR-0249): the settings then
# name one image, whatever its tag means later, and a restart or `docker compose up` runs that
# image until this script is run again. An image built or loaded here keeps its name.
if $pull; then
  echo "pulling $image"
  if said=$(docker pull "$image" 2>&1); then
    digest=$(printf '%s\n' "$said" | pulled_digest)
    [ -z "$digest" ] || image=${image%@*}@$digest
  elif docker image inspect "$image" >/dev/null 2>&1; then
    # No registry gave it now. The digest the settings hold for this name stays, where this
    # host still has that image.
    kept=$(setting CONSOLE_IMAGE)
    if [ "${kept%@*}" = "${image%@*}" ] && docker image inspect "$kept" >/dev/null 2>&1; then
      image=$kept
    fi
    echo "no registry gave $image now: the image this host has is taken" >&2
  else
    fail "no image $image could be pulled, and this host has none of that name ($(printf '%s\n' "$said" | tail -n 1)); name one with --image, or build it from the repository with --build"
  fi
elif $offline && ! docker image inspect "$image" >/dev/null 2>&1; then
  fail "this host has no image $image, and an offline installation pulls none; the bundle's images/ holds what it was made with"
fi

if $verify && ! $offline; then
  case "$image" in
    *@sha256:*) ;;
    *) fail "--verify checks an image by the digest a registry knows it under, and $image has none: it was built or loaded on this host" ;;
  esac
  verify_provenance "$image" ||
    fail "where $image came from could not be verified, and nothing was installed. The images of the releases up to $unattested were published without an attestation, and so is an image of your own"
  echo "the release workflow of $source_repo built it (checked with $verified)"
fi

# The password of a first settings file. Where compose has one already it is kept, since it is the
# database's: the shell's, else the one this folder's own database was made with by hand. Else
# one is made here.
first_password() {
  local made=${POSTGRES_PASSWORD:-}
  if [ -z "$made" ] && [ "$(folder_of "$named_here")" = "$here" ]; then
    made=$(password_of "$(containers "$named_here" postgres | head -n 1)")
  fi
  case "$made" in
    "") secret ;;
    *[!0-9a-zA-Z._~-]*) printf "'%s'" "$(printf '%s' "$made" | sed "s/'/\\\\'/g")" ;;
    *) printf '%s' "$made" ;;
  esac
}

# The settings file: made once, readable by its owner alone, and never replaced.
umask 077
if [ ! -f "$env_file" ]; then
  echo "writing $env_file"
  cat >"$env_file" <<'EOF'
# The settings of this installation (README.md, "Environment contract"). install.sh wrote it and
# keeps what is here; .env.example lists every variable the console reads.
#
# Signing in (README.md, "Signing in"): install.sh --github-app registers the console at GitHub
# with one press and writes the lines itself. Or register the console at the identity provider
# your people use, take the mark off the front of one provider's two lines, fill them in, and
# run install.sh again with --url and --admins <your login>. A git host of your own is named by
# GITHUB_WEB_URL and GITHUB_API_URL, as .env.example says, before either.
# GITHUB_CLIENT_ID=
# GITHUB_CLIENT_SECRET=
# GOOGLE_CLIENT_ID=
# GOOGLE_CLIENT_SECRET=
EOF
  set_setting POSTGRES_PASSWORD "$(first_password)"
else
  echo "keeping the settings of $env_file"
  [ -n "$(setting POSTGRES_PASSWORD)" ] || fail "$env_file sets no POSTGRES_PASSWORD; set one, or move the file away to have one made"
fi
chmod 600 "$env_file" 2>/dev/null || true
mark_first
set_setting CONSOLE_IMAGE "$image"
[ -z "$name" ] || set_setting COMPOSE_PROJECT_NAME "$name"
# compose.yaml names the database's image by its digest, and an image loaded from a bundle
# answers to its name alone: offline, the settings name it as the bundle carries it.
if $offline && [ -f "$here/VERSION" ]; then
  carried=$(sed -n 's/^database_image=//p' "$here/VERSION" | head -n 1)
  [ -z "$carried" ] || set_setting POSTGRES_IMAGE "$carried"
fi
[ -z "$port" ] || set_setting CONSOLE_PORT "$port"
[ -z "$bind" ] || set_setting CONSOLE_BIND "$bind"
if [ -n "$packs" ]; then
  [ -d "$packs" ] || fail "--packs names no directory: $packs"
  set_setting PACKS_PATH "$(cd "$packs" && pwd)"
fi

# A GitHub App registered from here (--github-app, ADR-0171). The console's image carries the
# script: it serves one page on this host, which sends a browser to GitHub, and waits for the
# person's press there. What GitHub hands back is read from the script's standard output into
# the settings, and is never an argument, a line printed or a file of its own. An installation
# that names a provider keeps it.
app_registered=false
app_page=""
if $github_app; then
  if [ -n "$(setting GITHUB_CLIENT_ID)$(setting GOOGLE_CLIENT_ID)" ]; then
    echo "$env_file names an identity provider already: it is kept, and no app is registered"
  else
    if [ -n "$org" ] && [ -z "$admins" ]; then
      fail "an app registered under an organization names no person: say who the first administrators are with --admins <login>"
    fi
    listening=$(setting CONSOLE_PORT)
    origin=${url:-$(setting PUBLIC_URL)}
    origin=${origin:-http://127.0.0.1:${listening:-11199}}
    # MSYS, under which Git Bash runs on Windows, would rewrite the path in the container.
    MSYS_NO_PATHCONV=1 docker run --rm --entrypoint node "$image" -e 'require("node:fs").accessSync(process.argv[1])' "$registrar" >/dev/null 2>&1 \
      || fail "the image $image does not carry the script that registers a GitHub App; the image of the release these files are of does. Name it with --image, or register the app by hand (README.md, \"Signing in\")"
    # A git host of the organization's own: named here, or in the settings already. The console
    # signs people in at the same one, so what is named here is kept with the app.
    host_web=${github_url:-$(setting GITHUB_WEB_URL)}
    host_api=${github_url:+$github_url/api/v3}
    host_api=${host_api:-$(setting GITHUB_API_URL)}
    asked=(--url "$origin" --host 0.0.0.0 --port "$registrar_port")
    [ -z "$org" ] || asked+=(--org "$org")
    [ -z "$host_web" ] || asked+=(--web-url "$host_web")
    [ -z "$host_api" ] || asked+=(--api-url "$host_api")
    echo "registering the console at $origin as a GitHub App"
    registered=$(MSYS_NO_PATHCONV=1 docker run --rm --init -p "127.0.0.1:$registrar_port:$registrar_port" --entrypoint node "$image" "$registrar" "${asked[@]}" | tr -d '\r') \
      || fail "no GitHub App was registered, and the settings are as they were; the lines above say why (port $registrar_port of this host must be free)"
    client_id=$(answered GITHUB_CLIENT_ID)
    client_secret=$(answered GITHUB_CLIENT_SECRET)
    app_id=$(answered GITHUB_APP_ID)
    app_key=$(answered GITHUB_APP_PRIVATE_KEY)
    if [ -z "$client_id" ] || [ -z "$client_secret" ]; then
      fail "the registration answered no client id and secret; the settings are as they were"
    fi
    if [ -n "$org" ] && { [ -z "$app_id" ] || [ -z "$app_key" ]; }; then
      fail "the registration answered no app id and key for the organization; the settings are as they were"
    fi
    if [ -n "$github_url" ]; then
      set_setting GITHUB_WEB_URL "$host_web"
      set_setting GITHUB_API_URL "$host_api"
    fi
    set_setting GITHUB_CLIENT_ID "$client_id"
    set_setting GITHUB_CLIENT_SECRET "$client_secret"
    if [ -n "$org" ]; then
      set_setting GITHUB_APP_ID "$app_id"
      set_setting GITHUB_APP_PRIVATE_KEY "$app_key"
      set_setting GITHUB_ORG "$org"
    fi
    app_registered=true
    app_page=$(answered GITHUB_APP_URL)
    # Whoever registered an app of their own is the first administrator, unless one is named.
    if [ -z "$admins" ] && [ "$(answered GITHUB_APP_OWNER_TYPE)" = User ]; then
      admins=$(answered GITHUB_APP_OWNER)
    fi
    [ -n "$url" ] || url=$origin
    registered=""
    client_secret=""
    app_key=""
  fi
fi

# Signing in is whole or not there: the console does not start on half of it. A provider is a
# person's to register, or GitHub's to hand over above; the origin and the secret follow it here.
provider=false
if [ -n "$(setting GITHUB_CLIENT_ID)" ] && [ -n "$(setting GITHUB_CLIENT_SECRET)$(setting GITHUB_CLIENT_SECRET_FILE)" ]; then
  provider=true
fi
if [ -n "$(setting GOOGLE_CLIENT_ID)" ] && [ -n "$(setting GOOGLE_CLIENT_SECRET)$(setting GOOGLE_CLIENT_SECRET_FILE)" ]; then
  provider=true
fi
if $provider; then
  [ -z "$url" ] || set_setting PUBLIC_URL "$url"
  [ -n "$(setting PUBLIC_URL)" ] || fail "$env_file names an identity provider, and signing in needs the origin people use: run this again with --url"
  [ -n "$(setting AUTH_SECRET)$(setting AUTH_SECRET_FILE)" ] || set_setting AUTH_SECRET "$(secret)"
elif [ -n "$admins" ]; then
  fail "--admins names who is let in first, through an identity provider, and $env_file names none: say it with --github-app, or once a provider is there"
elif [ -n "$(setting PUBLIC_URL)$(setting AUTH_SECRET)$(setting AUTH_SECRET_FILE)" ]; then
  fail "$env_file sets PUBLIC_URL or AUTH_SECRET and no identity provider, and the console does not start on half of signing in: set a provider's client id and secret there, or take those lines out"
fi

# The first administrators are the database's (ADR-0244): made with the image's role admin, once
# the schema is there, by login. A login nobody has signed in with is let in, and made an
# administrator at its first sign-in.
grant_admins() {
  local login
  local IFS=,
  for login in $admins; do
    [ -n "$login" ] || continue
    docker compose run --rm --no-deps -T api admin grant "$login" \
      || fail "$login was not made an administrator; the line above says why"
  done
}

if ! $start; then
  echo "settings written; bring the console up with: (cd $there && docker compose up -d)"
  [ -z "$admins" ] || echo "then make the first administrators with: (cd $there && docker compose run --rm --no-deps api admin grant <login>), for each of: $admins"
  say_newer_lines
  exit 0
fi

# What is said where the console did not come up, in words for whoever keeps it running and is
# no developer: how it stands, that nothing kept is gone, where the reason is, and the ways on.
# The way back names what ran as this run began, where that is known: its release, and its image
# by name where that one or the one that did not start is no release's, since the settings keep
# such an image whatever the files are of. Nothing leads back to what never ran.
not_started() {
  local to=${ran:-$files_before} by="" what
  if $build && [ "$was" = "$image" ]; then
    by=" --build"
  elif ! $was_of_releases || ! follows_releases; then
    by=" --image $was"
    [ "$was" != "$image" ] || by=" --image <the image that ran before>"
  fi
  [ "$to" != "$release" ] || to=""
  what="$to, which ran before"
  [ -z "$by" ] || what="$to and the image that ran before"
  {
    echo "install: $1"
    echo "  Nothing that was kept was removed: the database, the files and the settings are there."
    echo "  Why is in the lines above, and in what the console wrote as it began:"
    echo "    (cd $there && docker compose logs migrate api)"
    if $first; then
      echo "  Nothing has run here before, so there is nothing to go back to. Mend what those lines name, and run this again:"
    else
      echo "  There are two ways on. Mend what those lines name, and run this again:"
    fi
    if $offline; then echo "    $me --offline"; else echo "    $me"; fi
    if $first; then
      :
    elif $offline; then
      echo "  Or go back to the release that ran before: put the files of its bundle over these, and run the same (upgrading.md, \"Moving back\")."
    elif [ -z "$to" ] && [ -n "$by" ] && [ "$by" != " --build" ]; then
      echo "  Or go back to the image that ran before:"
      echo "    $me$by"
    elif [ -z "$to" ]; then
      echo "  Or go back to the release that ran before (upgrading.md, \"Moving back\"):"
      echo "    $me --release <its version>$by"
    elif newer "$promised" "$to"; then
      echo "  Or go back to $what. It is a release before $promised, so the backup taken before the move is restored first, and its files are taken after it (upgrading.md, \"Moving back\"):"
      echo "    $restore --no-start <the folder of the backup>"
      echo "    $me --release $to$by --no-start"
      echo "    (cd $there && docker compose up -d)"
    else
      echo "  Or go back to $what:"
      echo "    $me --release $to$by"
    fi
  } >&2
  exit 1
}

cd "$here"
up=(docker compose up -d)
if $offline; then
  up+=(--pull never)
fi
# A `migrate` that fails ends compose with the console of before removed and the new one not
# started: the console is down, and compose's own line says nothing of what to do.
if ! "${up[@]}"; then
  if up_id=$(docker compose ps -q --status running api 2>/dev/null) && [ -z "$up_id" ]; then
    not_started "the console did not start, and is stopped."
  fi
  not_started "the console did not start as it was asked to. A console may still run here: (cd $there && docker compose ps) says what does."
fi

listening=$(setting CONSOLE_PORT)
listening=${listening:-11199}
echo "waiting for the console to be ready"
ready=false
for _ in $(seq 1 60); do
  if healthy; then
    ready=true
    break
  fi
  sleep 2
done
$ready || not_started "the console was started and did not become ready in two minutes: it may still be starting, or it ends as it begins."
first=false
mark_first
[ -z "$admins" ] || grant_admins

# The release that answers, as the console says it in every answer of its API: asked inside its
# container, so that the host needs nothing more for it. It is what the line below names, and
# after a move it is the check that the move was made.
answers=$(MSYS_NO_PATHCONV=1 docker compose exec -T api node -e 'fetch("http://127.0.0.1:11199/api/v1/me").then((answer) => console.log(answer.headers.get("console-version") ?? ""), () => {})' 2>/dev/null | tr -d '\r' | head -n 1) || answers=""
case "$answers" in
  *[!0-9A-Za-z.+-]*) answers="" ;;
esac

echo
echo "SkillCDN Console ${answers:+$answers }is running at http://127.0.0.1:$listening (image $image)."
if $provider; then
  echo "People sign in at $(setting PUBLIC_URL)."
  administrators=$(docker compose run --rm --no-deps -T api admin list 2>/dev/null | tr -d '\r' || true)
  case "$administrators" in
    "" | "nobody administers"*) echo "Nobody administers it yet: make the first with $me --admins <login>" ;;
    *) echo "$administrators" ;;
  esac
  [ -z "$(setting ADMINS)" ] || echo "ADMINS in $env_file is read no more: the logins it named were made administrators once, and are kept on the People page since. Take the line out."
  if $app_registered; then
    echo "The GitHub App that signs them in is ${app_page:-among the GitHub Apps of whoever registered it (Settings, Developer settings)}: it is changed and deleted there."
    [ -z "$org" ] || echo "Install it on $org, so that the console reads who is a member${app_page:+: $app_page/installations/new}."
  fi
else
  origin=${url:-https://console.example.com}
  echo "Nobody can sign in yet. Have this script register the console at GitHub, with one press in a"
  echo "browser signed in there:"
  echo "  $me --github-app"
  echo "Or register it yourself at the identity provider your people use, with the callback"
  echo "$origin/auth/gh/callback at a git host or $origin/auth/google/callback at Google; write its"
  echo "client id and secret into $env_file; then run:"
  echo "  $me --url $origin --admins <your login>"
fi
packs_path=$(setting PACKS_PATH)
owner=$(setting PACKS_OWNER)
echo "Packs: a directory <name> under ${packs_path:-$here/packs} is served at /local/${owner:-org}/<name>; the console's own skills are at /local/skillcdn/console."
echo "Settings and secrets: $env_file."
echo "Put TLS in front before anything but this host reaches it (README.md, \"Behind a reverse proxy\")."
say_newer_lines
