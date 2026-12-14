---
"@skillcdn/console": patch
---

Breaking: `deploy/install.sh --offline` installs nothing from a bundle without its `SHA256SUMS`, where it went on with a warning before; a bundle `bundle.sh` made has the file. And `install.sh`, run again from the files of a newer release, moves an installation that runs an image of `ghcr.io/skillcdn/console` to that release's image, where it kept the image the settings named.

The image of a release is attested as built by the release workflow of the console's repository, from this release on, and anyone can check it: `gh attestation verify oci://ghcr.io/skillcdn/console:<version> --repo skillcdn/console`, or `cosign` (the deploy guide, "Verifying a release"; ADR-0249). `install.sh` writes the image it pulled into the settings by its digest, so an installation runs that one image, whatever the tag means later, until the script is run again. `install.sh --verify` and `bundle.sh --verify` install or bundle only an image that workflow built, with `gh` signed in or `cosign` on the host, and say so where the check cannot be made; the images up to 0.6.7 carry no attestation and are refused. The image's base and the database's image are named by their digests, and `POSTGRES_IMAGE` names another image of the database on the smallest install. The skill `trying-a-console` says when to add `--verify`.
