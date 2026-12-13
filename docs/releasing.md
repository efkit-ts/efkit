# Releasing

> For maintainers who prepare, cut or verify a release. Kind: procedure.

Efkit releases all publishable packages at one shared version. Follow the
[release channels in AGENTS.md](../AGENTS.md#release-channels).

## Automatic releases

When Release is enabled, successful push CI on `main` or `next` can start a
release. A Conventional Commit that changes documentation on `main` can
advance the v2 patch. On `next`, a releasable commit starts `3.0.0-alpha.0` or
increments the latest v3 prerelease number. The planner uses published tags
from both branches to validate that the selected version advances its channel.

## Run a release manually

1. In GitHub Actions, open **Release**, then **Run workflow**. Select `main` or
   `next`.
2. Leave **version** blank to use automatic selection, or enter the complete
   npm version without a `v` prefix. For example, enter
   `2.0.2` for a docs-only patch after `2.0.1` on `main`, or `3.0.0-alpha.0`
   to start the v3 alpha line on `next`.
3. Check that the selected commit passes push CI. Release waits for CI on
   that exact commit before preparing artifacts.

If you enter a version, the workflow publishes exactly that version or fails
validation.
On `main`, the version must advance the patch within the current v2 minor,
and the source must contain documentation changes without runtime changes.
On `next`, the v3 alpha must be newer than the existing stable and alpha tags,
even when the stable source is on a different branch. Stable releases use
npm's `latest` tag; prereleases use `alpha`. Conventional commits supply
release notes.

Release builds and checks the package tarballs and documentation, publishes
the packages to npm, and creates a Git tag and GitHub Release. The tag points
to the generated version commit, which records the CI-verified source.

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
version menu in the Pages copy. The menu reads `v<major>` with its channel
(`alpha`, `latest` or `stable`) and lists the newest major first. Each option
opens the matching page or falls back to that version's index. Assembly also
writes `versions.json` at the site root for snapshot headers with a built-in
selector. CI runs the same assembly against published releases and freshly
built documentation.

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
version. To retry, use the same source commit and exact requested version.
The rerun rebuilds the tarballs and stops if their integrity differs from an
already-published version. A completed release on that commit is left unchanged.

A release request for a commit superseded by a newer release on the same
channel is rejected.

## One-time setup

1. After this setup is merged, create `next` from `main`. Protect both branches
   with pull requests and the `ci` check. Allow release automation to create
   the release tags.
2. Set `NPM_TOKEN` as a secret in the GitHub `npm` environment. The npm token
   must allow publishing and dist-tag management for the release packages and
   satisfy npm's publishing and two-factor authentication policies. Rotate it
   before it expires.
3. Configure GitHub Pages to use GitHub Actions. Allow the `github-pages`
   environment to deploy from both release branches.

GitHub and npm settings, permissions, and live publication must be verified
in their respective services; local checks cannot certify them.
