# Releasing

> For maintainers who prepare, cut or verify a release. Kind: procedure.

Efkit releases all publishable packages at one shared version. Follow the
[release channels in AGENTS.md](../AGENTS.md#release-channels).

## Automatic releases

When Release is enabled, successful push CI on `main` or `next` can start a
release. On `main`, the highest Conventional Commit impact since the last
stable release selects a major, minor or patch version. On `next`, a
releasable commit advances the alpha sequence; after a stable release, the
next automatic alpha starts at least at the next minor version. The planner
uses published tags from both branches and the versions already published on
npm to validate and advance the selected version.
An automatic release requires a releasable commit in the push that passed CI.
Non-breaking commits of type `docs`, `chore`, or `ci`, or scoped to `docs` or
`ci`, do not trigger a release, even when earlier feature or fix commits remain
unreleased. A release still uses all unreleased commits to select its version
and notes.

## Run a release manually

1. In GitHub Actions, open **Release**, then **Run workflow**. Select `main` or
   `next`.
2. Leave **version** blank to use automatic selection, or enter the complete
   npm version without a `v` prefix. For example, enter
   `3.0.0` on `main`, or `3.1.0-alpha.0` on `next`.
3. Check that the selected commit passes push CI. Release waits for CI on
   that exact commit before preparing artifacts.

If you enter a version, the workflow publishes exactly that version or fails
validation.
On `main`, the stable version must be newer than the previous stable release.
On `next`, the exact `-alpha.N` version must be newer than both the existing
stable and alpha tags, even when the stable source is on a different branch.
Stable releases use npm's `latest` tag; prereleases use `alpha`. Conventional
commits supply release notes.

Release builds and checks the package tarballs and documentation, publishes
the packages to npm, and creates a Git tag and GitHub Release. The tag points
to the generated version commit, which records the CI-verified source.

Bun runs CI verification, release orchestration and the Astro build in tagged
documentation. Release invokes the docs build from the checked-out source,
so older tags retain their original build commands. Node still runs pnpm,
the tsrs-dependent package builds, the generated examples' schema CLIs and
the npm CLI. The workflow publishes the same pnpm-packed tarballs through npm.

## Documentation

The workflow builds documentation from the release tag and verifies the
documented package set and declaration files against the packed tarballs. The
resulting snapshot is attached to the GitHub Release. After publication, the
Release workflow dispatches the Docs workflow on `main` once after a successful
channel CI, whether or not a package release was needed. Failed CI and pull
request runs do not publish or deploy. If planning or publication fails, Docs
still assembles the existing published snapshots. The `github-pages`
environment only accepts `main`. Docs does not deploy a live branch build, so
documentation content changes appear in the next published snapshot:

| Site path    | Contents                                             |
| ------------ | ---------------------------------------------------- |
| `/`          | Current stable, or alpha if no stable release exists |
| `/v1/`       | Latest retained v1 release                           |
| `/v2/`       | Latest retained v2 release                           |
| `/v3/`       | Latest retained v3 release                           |
| `/v3-alpha/` | Latest retained v3 alpha release                     |

Assembly retains snapshot pages and updates their version menus. It
writes `versions.json` at the site root, listing each snapshot's slug, version,
channel and pages; the version selector lists the full latest stable version,
plus the full newest alpha version when it is later. CI runs the same assembly
against published releases. Both the CI and Docs workflows run assembly on Bun.

Paths are relative to the GitHub Pages project base. Historical snapshots stay
accessible by URL even though they are not listed in the selector. Stable
majors may be explicitly excluded in [docs-archive.json](../.github/docs-archive.json);
the current stable major cannot be excluded. Release assets remain on GitHub
when a major is excluded from the site.

## Recovery

A release can publish only part of its package set. The workflow records the
packed tarballs and checks npm for existing versions and their integrity before
publishing or retrying. It refuses to overwrite a conflicting version or move a
channel backward. Registry verification waits up to fifteen minutes per package
for the registry to confirm the published version and channel tag. Automatic
releases advance past versions already published on npm, even when a failed run
did not create their tag. If npm or GitHub fails, inspect the run and its
release artifact before rerunning it; never delete or overwrite a published
version. To retry the same version, use the same source commit and exact
requested version. The rerun rebuilds the tarballs and stops if their integrity
differs from an already-published version. A completed release on that commit is
left unchanged.

A release request for a commit superseded by a newer release on the same
channel is rejected.

## One-time setup

1. Protect `main` and `next` with pull requests and the `ci` check. Allow
   release automation to create the release tags.
2. Set `NPM_TOKEN` as a secret in the GitHub `npm` environment. The npm token
   must allow publishing and dist-tag management for the release packages and
   satisfy npm's publishing and two-factor authentication policies. Rotate it
   before it expires.
3. Configure GitHub Pages to use GitHub Actions. Allow the `github-pages`
   environment to deploy from `main`.

GitHub and npm settings, permissions, and live publication must be verified
in their respective services; local checks cannot certify them.
