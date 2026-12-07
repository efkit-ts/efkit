# Releasing

> For maintainers who prepare, cut or verify a release. Kind: procedure.

Efkit releases on three channels. The repository is on **alpha**; rc and latest are
supported by the pipeline but not in use.

| Channel | Git tag          | Version         | npm dist-tag | Repository state                       |
| ------- | ---------------- | --------------- | ------------ | -------------------------------------- |
| alpha   | `v1.2.3-alpha.N` | `1.2.3-alpha.N` | `alpha`      | `.changeset/pre.json` with tag `alpha` |
| rc      | `v1.2.3-rc.N`    | `1.2.3-rc.N`    | `rc`         | `.changeset/pre.json` with tag `rc`    |
| latest  | `v1.2.3`         | `1.2.3`         | `latest`     | no `.changeset/pre.json`               |

## How the channel is enforced

- Changesets prerelease mode declares the channel. While `.changeset/pre.json` exists,
  every version it produces carries the channel name and every publish uses that
  dist-tag. Without it, versions are plain and publish as `latest`.
- `scripts/release-channel.mjs` resolves the channel. It fails CI when `pre.json` is not
  mode `pre` with tag `alpha` or `rc`, when a published package has a version that does
  not belong to the channel, or when a git tag is for another channel.
- `scripts/check-release-plan.mjs` fails a release unless every planned package is public,
  all share one version, the dist-tag is the channel, and the version has the channel's
  shape: its own prerelease name, or no prerelease part for `latest`. For a release it
  also requires the version to match the git tag.
- A tag alone cannot change the channel. Changing it means changing `pre.json` in a
  reviewed pull request.

## What runs when

| Event                            | Workflow | What happens                                                      |
| -------------------------------- | -------- | ----------------------------------------------------------------- |
| Pull request to `main`           | CI       | `check`, `integrations`, and `docs` and `release-check` if needed |
| Push to `main` (a merge)         | CI       | the same jobs again on the merged commit                          |
| Merge that changes `apps/docs`   | Docs     | build the site under its base path, check it, deploy to Pages     |
| Push of a version tag `v<x.y.z>` | Release  | verify the tarballs, then publish the packages after approval     |

Merging a pull request never publishes packages. The Release workflow starts only when a
version tag is pushed, so there is no Release run until you push one. The documentation
site is deployed by the Docs workflow alone, never by a release, so a docs-only change
ships without a package release. Run Docs by hand from Actions → Docs → Run workflow, for
example to refresh the API reference after a package change.

## Pull requests

A pull request to `main` must pass CI before it merges.

| Job                     | Runs                                      | Checks                                                                                                                                                |
| ----------------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check`                 | always                                    | `pnpm check` (build, typecheck, lint, knip, deps, tests, formatting), the channel guard and `pnpm docs:check`                                         |
| `integrations`          | always                                    | the `*.integration.test.ts` tests, plus Redis, Mongo and Kafka tests against service containers, plus `pnpm --filter @efkit/docs check:kafka-example` |
| `docs`                  | when docs inputs change                   | every check in `pnpm docs:site:check`, each reported by name                                                                                          |
| `release-check / build` | when published packages or tooling change | applies pending changesets, packs all packages, checks the plan and installs every tarball into a fresh project                                       |

A job skipped because nothing it depends on changed counts as passed for required checks.
A pull request that changes a published package adds a changeset with `pnpm changeset`.

## Releasing

Releasing is two reviewed actions: merge a version pull request, then push a tag.

### 1. Check that `main` is ready

- The latest CI run on `main` is green (Actions → CI).
- The one-time setup below is done: the `npm` environment and its `NPM_TOKEN` secret.
- Every change since the last release has a changeset in `.changeset/`.

### 2. Version the packages

```sh
git switch main && git pull
git switch -c release/next
pnpm install --frozen-lockfile
pnpm changeset version
```

`changeset version` consumes the pending changesets, writes each package's changelog, and
gives every published package the same new version. The version comes from the changesets,
not from you: the fixed group takes the highest bump any pending changeset asks for. A
breaking (`major`) changeset moves every package to the next major, so the first alpha is
`1.0.0-alpha.0` when one is pending, and `0.1.0-alpha.0` when the largest is `minor`.
Within a channel the counter then increases: `-alpha.0`, `-alpha.1`, and so on.

Read the version you got:

```sh
node -p 'require("./packages/core/package.json").version'
```

Review the diff, then commit and push:

```sh
git add -A
git commit -m "Release $(node -p 'require("./packages/core/package.json").version')"
git push -u origin release/next
```

### 3. Merge the version pull request

Open a pull request titled `Release <version>`. CI must pass; its `release-check / build`
job packs every package and installs the tarballs into a fresh project. Merge it.

### 4. Tag the merge commit

```sh
git switch main && git pull
VERSION=$(node -p 'require("./packages/core/package.json").version')
git tag "v$VERSION"
git push origin "v$VERSION"
```

The tag must be `v` plus the exact version, such as `v1.0.0-alpha.0`. The Release
workflow refuses a tag that does not match the packed version or the channel, so a typo
stops the run before anything is published.

### 5. Watch and approve the Release run

1. Open Actions → Release. The run for your tag appears within a minute. Its name shows
   the tag.
2. `build` runs first: it resolves the channel, packs every package, checks the plan and
   installs the tarballs into a fresh project. If it fails, nothing was published.
3. `publish-packages` then pauses with "Waiting for review". Open the run, press Review
   deployments, select `npm` (or `npm-latest` for a stable release), and Approve and
   deploy. This publishes exactly the verified tarballs to npm. The run has no other
   approval: the documentation site is not part of a release.

### 6. Verify

```sh
npm view @efkit/core dist-tags
pnpm add @efkit/core@alpha
```

`alpha` must point at the new version. For an alpha release, `latest` must be absent or
unchanged.

### If something fails

- **`build` fails:** nothing is published. Fix the cause on `main` through a pull request,
  delete the tag, and push it again on the new commit:

  ```sh
  git push --delete origin "v$VERSION"
  git tag -d "v$VERSION"
  ```

- **`publish-packages` fails partway:** some packages may already be on npm, and npm never
  accepts the same version twice. Do not re-run blindly: look at which packages the log
  shows as published, and decide with the maintainers whether to release the next
  prerelease number.

`@efkit/http-uws` depends on a GitHub-hosted `uWebSockets.js`, so pnpm 12 consumers
install it with `pnpm install --config.blockExoticSubdeps=false`.

## Changing channel

A channel change is its own reviewed pull request: the pull request that edits
`.changeset/pre.json`, bumps the versions and merges before the next tag is pushed. Run
the commands below on a branch, with at least one pending changeset, then follow
[Releasing](#releasing). CI rejects the pull request until the versions match the new
channel, so run `changeset version` in the same pull request.

- **alpha to rc:**

  ```sh
  pnpm changeset pre exit
  pnpm changeset pre enter rc
  pnpm changeset version
  ```

  Versions become `1.0.0-rc.N`.

- **rc to latest:**

  ```sh
  pnpm changeset pre exit
  pnpm changeset version
  ```

  `pre.json` is removed and versions become plain, such as `1.0.0`.

## One-time setup

These are repository settings that only an administrator can change.

1. **Protect `main`.** Settings → Rules → Rulesets: require a pull request and the status
   checks `check`, `integrations`, `docs` and `release-check / build`. CI also runs for
   merge queues, so the merge queue can be enabled.
2. **Restrict release tags.** In the same rulesets, allow only maintainers to create tags
   matching `v*`.
3. **npm.** Own the `@efkit` scope on npmjs.com and create a granular access token that
   can publish to it. Settings → Environments → `npm`: add the token as the secret
   `NPM_TOKEN`, add required reviewers, and limit deployment to the tag patterns
   `v*-alpha.*` and `v*-rc.*`.
4. **Stable releases.** Create the environment `npm-latest` with its own `NPM_TOKEN`,
   stricter required reviewers, and the tag pattern `v*`. Environment tag patterns cannot
   exclude prereleases, so the channel guard is what keeps an alpha tag out of `latest`.
5. **Documentation site.** Settings → Pages: set the source to GitHub Actions. In
   Settings → Environments → `github-pages`, allow deployment from the `main` branch, which
   is where the Docs workflow runs, and remove the tag rule if it is there. Leave required
   reviewers off, or every docs change waits for approval. The site is served from
   `https://<owner>.github.io/<repository>/`; the Docs workflow derives that base from the
   repository name.

Until steps 3 and 4 are done, the Release workflow stops at its approval gate and
publishes nothing.
