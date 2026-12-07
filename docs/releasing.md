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

1. Create a branch from `main` and run `pnpm changeset version`. It consumes the pending
   changesets, bumps all 42 packages to the next version of the current channel, and
   writes the changelogs.
2. Open a pull request named for the version, for example `Release 1.0.0-alpha.0`, and
   merge it once CI passes.
3. Tag the merge commit and push the tag:

   ```sh
   git switch main && git pull
   git tag v1.0.0-alpha.0
   git push origin v1.0.0-alpha.0
   ```

4. The Release workflow resolves the channel, verifies the tarballs, then waits for you to
   approve its environment: `npm` for alpha and rc, `npm-latest` for latest. Approving
   publishes exactly the verified tarballs.
5. After the packages are published, it waits for approval of `github-pages`, then
   deploys the documentation site.
6. Check the result, using the channel's dist-tag:

   ```sh
   npm view @efkit/core dist-tags
   pnpm add @efkit/core@alpha
   ```

The first release is `1.0.0-alpha.0`; Changesets cannot start a prerelease at `.1`.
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
   Settings → Environments → `github-pages`, add required reviewers and allow the tag
   pattern `v*`, because the default rule only allows branches.

Until steps 3 to 5 are done, the Release workflow stops at its approval gates and
publishes nothing.
