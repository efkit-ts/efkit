# Releasing

> For maintainers who prepare, cut or verify a release. Kind: procedure.

Efkit releases all publishable packages at one shared version. A successful CI
run on `main` can publish a stable release to npm's `latest` tag; a successful
CI run on `next` can publish an `alpha` prerelease. Releases are automatic.

## Commit messages and versions

Use Conventional Commits. The release workflow considers the unreleased commits
on the branch and selects the highest applicable bump:

- A breaking change produces a major release.
- `feat` produces a minor release.
- `fix`, `perf`, and `docs` produce a patch release.
- Other non-breaking commits do not release packages.

One validated push produces at most one release. An alpha update advances the
prerelease number for its pending stable version. A documentation-only release
is a package patch release, so it versions and publishes the full package set.

The Release workflow starts when a CI push run on `main` or `next` succeeds, so a
failed CI run publishes nothing and no runner polls for CI. It releases the
commit that CI verified, generates the shared version and changelogs, builds and checks the package tarballs and documentation,
then publishes to npm and creates a Git tag and GitHub Release. Its release tag
points to the generated version commit; that commit records the source commit.
The workflow provides an npm publishing token and does not require a routine
manual approval. If no stable release exists, the first stable release starts
from the existing alpha's version.

An optional manual Release run on `main` waits for CI on that commit and accepts
a stable version. An empty
version promotes the latest alpha only when `main` matches its source. An
explicit version must be valid and newer than existing releases.

## Documentation

The workflow builds documentation from the release tag and verifies the
documented package set and declaration files against the packed tarballs. The
resulting snapshot is attached to the GitHub Release. After publication, the
Release workflow dispatches the Docs workflow on `main`; the `github-pages`
environment only accepts `main`. A successful CI push run on `next` also starts
Docs, which builds that commit and publishes it as `/vN-alpha/` without
waiting for a release, where `N` is the major of the newest alpha release.
The Docs workflow assembles the latest stable snapshot for each retained
major and the alpha documentation into one GitHub Pages deployment:

| Site path    | Contents                                             |
| ------------ | ---------------------------------------------------- |
| `/`          | Current stable, or alpha if no stable release exists |
| `/v1/`       | Latest retained v1 release                           |
| `/v2/`       | Latest retained v2 release                           |
| `/v2-alpha/` | Latest retained v2 alpha, or the `next` branch build |

Release archives remain unchanged. When more than one version is published,
assembly replaces a legacy header's static **Development** label with a
version menu in the Pages copy. Each option opens the matching page or falls
back to that version's index. Assembly also writes `versions.json` at the
site root for snapshot headers with a built-in selector. CI runs the same
assembly against published releases and freshly built documentation.

Paths are relative to the GitHub Pages project base. Older majors remain
visible until their numbers are added to
[docs-archive.json](../.github/docs-archive.json). The current stable major
cannot be excluded. Release assets remain on GitHub when a major is excluded
from the site.

## Recovery

A release can publish only part of its package set. The workflow records the
packed tarballs and checks npm for existing versions and their integrity before
publishing or retrying. It refuses to overwrite a conflicting version or move a
channel backward. Registry verification waits up to six minutes per package for
cached metadata to refresh. If npm or GitHub fails, inspect the run and its
release artifact before rerunning it; never delete or overwrite a published
version. A rerun rebuilds the tarballs, and stops if their integrity differs
from an already-published version.

An older CI run that finishes after a newer release is superseded. GitHub's
release queue is bounded, so inspect failed or cancelled runs when pushes
overlap. The newer release includes the relevant unreleased commits.

## One-time setup

1. After this setup is merged, create `next` from `main`. Protect both branches
   with pull requests and the `ci` check. Allow release automation to create
   the release tags.
2. Set `NPM_TOKEN` as a secret in the GitHub `npm` environment. The npm token
   must allow publishing and dist-tag management for the release packages and
   satisfy npm's publishing and two-factor authentication policies. Rotate it
   before it expires. Configure the environment without per-release reviewers
   for automatic releases.
3. Configure GitHub Pages to use GitHub Actions. Allow the `github-pages`
   environment to deploy from both release branches.

GitHub and npm settings, permissions, and live publication must be verified
in their respective services; local checks cannot certify them.
