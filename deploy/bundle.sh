#!/usr/bin/env bash
# Makes the bundle an installation without internet is made from (README.md, "An installation
# without internet"): run where there is internet, it puts the images, the files an installation
# runs and the command for the agents' machines into one directory, with the digest of every
# file. Carry the directory over, and run its install.sh with --offline. The database's image is
# the one compose.yaml beside this script names, by its digest (ADR-0249).
#
# Usage: bundle.sh [options] [directory]
#
#   --image REF     the console image to take along; unless said, the image of the release this
#                   checkout is of. An image this host built is taken as it is, with --no-pull
#   --platform P    the platform of the installation, linux/amd64 or linux/arm64; unless said,
#                   this machine's
#   --no-pull       take the images this host has, and fetch none
#   --no-command    leave out the command for the agents' machines
#   --verify        make the bundle only if the console image was built by the release workflow
#                   of the console's repository: checked with gh where it is signed in, else
#                   with cosign, and written into VERSION
#
# The directory is ./skillcdn-console-bundle unless named. Nothing of an installation's own goes
# into a bundle: no settings, no secret, no pack.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
registry_image=ghcr.io/skillcdn/console
package=@skillcdn/console
# Who builds the image of a release, which --verify checks: the release workflow of the
# console's repository on its main branch, as GitHub Actions names the job that signed.
source_repo=skillcdn/console
builder=https://github.com/$source_repo/.github/workflows/release.yml@refs/heads/main
issuer=https://token.actions.githubusercontent.com
# The last release whose image was published before images were attested.
unattested=0.6.7

image=""
platform=""
pull=true
with_command=true
verify=false
out=""

fail() {
  echo "bundle: $*" >&2
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    --image) [ $# -ge 2 ] || fail "--image takes an image reference"; image=$2; shift 2 ;;
    --platform) [ $# -ge 2 ] || fail "--platform takes a platform"; platform=$2; shift 2 ;;
    --no-pull) pull=false; shift ;;
    --no-command) with_command=false; shift ;;
    --verify) verify=true; shift ;;
    -h | --help) sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    -*) fail "unknown option: $1 (see --help)" ;;
    *) [ -z "$out" ] || fail "one directory, not two: $1"; out=$1; shift ;;
  esac
done

if $verify && ! $pull; then
  fail "--verify checks the image as its registry gives it; --no-pull takes the image this host has"
fi

# The digests of files, by whichever of the two tools the host has.
digests() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$@"
  else
    fail "neither sha256sum nor shasum is installed"
  fi
}

# The digest of what a `docker pull` fetched, read from what the pull printed: the digest of
# what the name meant in the registry at that moment. The same in install.sh.
pulled_digest() {
  sed -n 's/^Digest: \(sha256:[0-9a-f]\{64\}\)[[:space:]]*$/\1/p' | tail -n 1
}

# Checks that the image of a digest was built by the release workflow of the console's
# repository (ADR-0249): the attestation that workflow signed for the digest is asked of GitHub
# by gh, where gh is signed in, and is otherwise read by cosign beside the image in its
# registry. Says which of the two checked, in `verified`. The same in install.sh.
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

command -v docker >/dev/null 2>&1 || fail "docker is not installed"
digests /dev/null >/dev/null
[ -f "$here/../packages/console/package.json" ] || fail "run this from the repository: the release is read from it"
if $with_command; then
  command -v npm >/dev/null 2>&1 || fail "npm is not installed, and it fetches the command for the agents' machines; leave the command out with --no-command"
fi

release=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' "$here/../packages/console/package.json" | head -n 1)
[ -n "$release" ] || fail "the release of this checkout could not be read"
# The database's image is the one the installation's own file names for a variable nothing
# sets, the default of `${POSTGRES_IMAGE:-image}`: what an installation runs, with its digest.
database_image=$(sed -n 's/^ *image: \${POSTGRES_IMAGE:-\(.*\)}[[:space:]]*$/\1/p' "$here/compose.yaml" | head -n 1)
[ -n "$database_image" ] || fail "compose.yaml names no image of the database"
image=${image:-$registry_image:$release}
out=${out:-skillcdn-console-bundle}
[ ! -e "$out" ] || fail "$out is there already; name another directory, or remove it"

# The images, before anything is written. A reference with a digest is pulled by the digest and
# saved under its name without it: a loaded image answers to its name alone, and install.sh
# tells the installation's settings the names (ADR-0249).
image_digest=""
names=""
for ref in "$image" "$database_image"; do
  name=${ref%@*}
  if $pull; then
    echo "pulling $ref"
    said=$(docker pull ${platform:+--platform "$platform"} "$ref" 2>&1) ||
      fail "no image $ref could be pulled ($(printf '%s\n' "$said" | tail -n 1)); name the console's with --image, or take what this host has with --no-pull"
    [ "$name" = "$ref" ] || docker tag "$ref" "$name"
    [ "$ref" != "$image" ] || image_digest=$(printf '%s\n' "$said" | pulled_digest)
  elif [ "$name" != "$ref" ] && docker image inspect "$ref" >/dev/null 2>&1; then
    # This host has it under the digest, as an installation made here pulled it.
    docker tag "$ref" "$name"
  else
    docker image inspect "$name" >/dev/null 2>&1 || fail "this host has no image $name, and --no-pull fetches none"
  fi
  names="$names $name"
done

if $verify; then
  [ -n "$image_digest" ] || fail "--verify checks an image by the digest its registry knows it under, and the pull of $image named none"
  verify_provenance "${image%@*}@$image_digest" ||
    fail "where $image came from could not be verified, and no bundle was made. The images of the releases up to $unattested were published without an attestation, and so is an image of your own"
fi

mkdir -p "$out/images"
out=$(cd "$out" && pwd)

# These files, as the installation runs them, with the guide to what comes after the first
# install. The settings file is the installation's own.
for file in compose.yaml install.sh restore.sh README.md upgrading.md moving.md workspaces.md; do
  cp "$here/$file" "$out/$file"
done
cp "$here/../.env.example" "$out/.env.example"
cp "$here/../LICENSE" "$here/../NOTICE" "$out/"
chmod +x "$out/install.sh" "$out/restore.sh"

echo "saving the images"
# shellcheck disable=SC2086
docker save $names | gzip >"$out/images/images.tar.gz"

# What was taken along, by the digest a registry knows it under where it has one.
{
  echo "version=$release"
  echo "image=${image%@*}"
  # The digest the registry gave the console image under, and what checked where it came from.
  [ -z "$image_digest" ] || echo "image_digest=$image_digest"
  [ -z "$verified" ] || echo "verified=$verified"
  # The name the database's image is loaded under, which install.sh tells the settings.
  echo "database_image=${database_image%@*}"
  for ref in $names; do
    echo "# $ref $(docker image inspect --format '{{.Id}}{{range .RepoDigests}} {{.}}{{end}}' "$ref")"
  done
} >"$out/VERSION"

if $with_command; then
  # The command with everything it depends on, as npm keeps what it fetched: a machine inside
  # installs from this cache alone. Installed here into a directory that is thrown away, with no
  # script of any package run.
  echo "fetching the command, $package@$release, with what it depends on"
  scratch=$(mktemp -d)
  npm install --global --prefix "$scratch" --cache "$out/command" --ignore-scripts --no-audit --no-fund --loglevel=error "$package@$release" >/dev/null || {
    rm -rf "$scratch"
    fail "npm could not fetch $package@$release: check out a release that is published, or leave the command out with --no-command"
  }
  rm -rf "$scratch"
  # What npm notes of this machine beside what it fetched is none of the bundle's.
  find "$out/command" -mindepth 1 -maxdepth 1 ! -name _cacache -exec rm -rf {} +
  echo "command=$package@$release" >>"$out/VERSION"
fi

echo "writing the digests"
(cd "$out" && find . -type f ! -name SHA256SUMS | LC_ALL=C sort | while IFS= read -r file; do digests "$file"; done >SHA256SUMS)

echo
echo "The bundle is in $out ($(du -sh "$out" | cut -f1))."
[ -z "$verified" ] || echo "Where its console image came from was verified with $verified, and its VERSION says so."
echo "Carry the directory to the installation and run: ./install.sh --offline"
if $with_command; then
  echo "On each agent's machine, with Node.js 24 there: npm install -g --offline --cache <the bundle>/command $package@$release"
fi
