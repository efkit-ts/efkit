# Releasing

Efkit is in alpha. Every release is a `-alpha.N` prerelease published under the `alpha`
npm dist-tag, so `latest` is never moved.

## How alpha is enforced

- `.changeset/pre.json` keeps Changesets in prerelease mode with the `alpha` tag.
  Every version it produces is `-alpha.N`, and every publish uses the `alpha` dist-tag.
- `scripts/check-alpha.mjs` fails CI when `pre.json` is missing, is not tagged `alpha`,
  or a published package carries a version that is not an alpha.
- `scripts/check-release-plan.mjs` fails a release unless every planned package is a
  public prerelease with the `alpha` dist-tag, all share one version, and that version
  matches the git tag.
- Only a tag matching `v*-alpha.*` starts the Release workflow.

## Pull requests

A pull request to `main` must pass CI before it merges.

| Job                     | Runs                                      | Checks                                                                                                          |
| ----------------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `check`                 | always                                    | `pnpm check` (build, typecheck, lint, tests, formatting), the alpha guard and `pnpm docs:check`                 |
| `integrations`          | always                                    | the `*.integration.test.ts` tests, plus Redis, Mongo and Kafka tests against service containers                 |
| `docs`                  | when docs inputs change                   | every check in `pnpm docs:site:check`, each reported by name                                                    |
| `release-check / build` | when published packages or tooling change | applies pending changesets, packs all packages, checks the plan and installs every tarball into a fresh project |

A job skipped because nothing it depends on changed counts as passed for required checks.
A pull request that changes a published package adds a changeset with `pnpm changeset`.

## Releasing an alpha

1. Create a branch from `main` and run `pnpm changeset version`. It consumes the pending
   changesets, bumps all 41 packages to the next `-alpha.N`, and writes the changelogs.
2. Open a pull request named for the version, for example `Release 0.1.0-alpha.0`, and
   merge it once CI passes.
3. Tag the merge commit and push the tag:

   ```sh
   git switch main && git pull
   git tag v0.1.0-alpha.0
   git push origin v0.1.0-alpha.0
   ```

4. The Release workflow builds and verifies the tarballs, then waits for you to approve
   the `npm` environment. Approving publishes exactly the verified tarballs.
5. After the packages are published, it waits for approval of `github-pages`, then
   deploys the documentation site.
6. Check the result:

   ```sh
   npm view @efkit/core dist-tags
   pnpm add @efkit/core@alpha
   ```

   `alpha` must point at the new version and `latest` must be absent or unchanged.

The first release is `0.1.0-alpha.0`; Changesets cannot start a prerelease at `.1`.
`@efkit/http-uws` depends on a GitHub-hosted `uWebSockets.js`, so pnpm 12 consumers
install it with `pnpm install --config.blockExoticSubdeps=false`.

## One-time setup

These are repository settings that only an administrator can change.

1. **Protect `main`.** Settings → Rules → Rulesets: require a pull request and the status
   checks `check`, `integrations`, `docs` and `release-check / build`. CI also runs for
   merge queues, so the merge queue can be enabled.
2. **Restrict release tags.** In the same rulesets, allow only maintainers to create tags
   matching `v*`.
3. **npm.** Own the `@efkit` scope on npmjs.com and create a granular access token that
   can publish to it. Settings → Environments → `npm`: add the token as the secret
   `NPM_TOKEN`, add required reviewers, and limit deployment to the tag pattern
   `v*-alpha.*`.
4. **Documentation site.** Settings → Pages: set the source to GitHub Actions. In
   Settings → Environments → `github-pages`, add required reviewers and allow the tag
   pattern `v*-alpha.*`, because the default rule only allows branches.
5. **Remove the temporary branch trigger** in `.github/workflows/ci.yml` if it is still
   present, so CI runs only for pull requests, merge queues and `main`.

Until steps 3 and 4 are done, the Release workflow stops at its approval gates and
publishes nothing.
