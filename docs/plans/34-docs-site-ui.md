# Docs site UI plan

> For the agent shipping roadmap item 34. Kind: procedure.

Rebuild the docs site's interactive elements with React and shadcn/ui and
settle the version selector. The roadmap item is [34. Docs site
UI](../roadmap.md); the site stays a Starlight documentation site.

## Facts

- The site is `apps/docs`: Starlight `0.40.0`, `starlight-versions`
  `0.10.2` (see `apps/docs/package.json`), sidebar in
  `apps/docs/astro.config.mjs`, components in `apps/docs/src/components`.
- The custom components to migrate are `Header.astro`,
  `SectionNavigation.astro`, `ThemeSelect.astro`, `ThemeProvider.astro`,
  `VersionedBanner.astro`, `DevelopmentBanner.astro`,
  `SnapshotStatus.astro`, `DevelopmentStatus.astro`, `PageTitle.astro`,
  `VersionNotice.astro`, `Sidebar.astro`, and `SidebarItems.astro`; delete
  each one's `<style>` and inline `<script>` as it moves to shadcn.
- The version selector exists twice today: the development `<select
  class="docs-version">` inside `apps/docs/src/components/ThemeSelect.astro`
  (options computed from `getCollection("docs")`, `?page-unavailable=1`
  fallback, `location.assign(select.value)` on change) and the assembled
  `<details class="efkit-version-nav">` injected by
  `scripts/docs-assembly.mjs`, whose `navigation()` replaces the
  `<span data-efkit-version-selector>` placeholder that
  `apps/docs/src/components/Header.astro` renders when
  `apps/docs/src/versions.mjs` exports a nonempty `versions` array.
- The deploy gate is decided: `.github/workflows/release.yml` dispatches
  `.github/workflows/docs.yml` on `main` (a `workflow_dispatch` POST with
  `ref: main`) after every publication, and the `github-pages` environment
  accepts deployments from `main` only. Deploys from `next` fail at job
  startup; a stale selector on the deployed site is that failure's symptom.
- The browser verification is `apps/docs/scripts/check-versions.mjs`
  (Playwright chromium + axe-core): it builds a fixture with
  `starlight-versions`, parses the version options with the regex
  `/<select\b[^>]*class="[^"]*\bdocs-version\b[^"]*"[\s\S]*?<\/select>/`,
  and asserts option triples such as `["Development", "/new-page/"],
  ["v2", "/v2/new-page/"], ["v1", "/v1/?page-unavailable=1"]`, the hidden
  `page-unavailable` notice, and the `data-pagefind-filter="version:v1"`
  marker. Run it with `pnpm --filter @efkit/docs check:versions`.
- A full site build is `pnpm --filter @efkit/docs build` (runs
  `apps/docs/scripts/build.mjs`: example builds, artifact checks,
  `reference-index.mjs`, `tsc --noEmit`, `astro build --force`). On a fresh
  checkout, `packages/rest`, `packages/apidocs`, `packages/renderer`,
  `packages/renderer-react`, `packages/client-mailer`, and
  `packages/config` have no `dist/`, and the TypeDoc reference generation
  fails on the missing declarations — build those package `dist`s first.

## Steps

1. **Verify the deploy gate.** Confirm the `release.yml` dispatch-on-`main`
   change is on the deploy branch, so alpha and stable snapshots both reach
   the assembled site before the selector is migrated.

2. **Add the React and shadcn foundation.** Install the React integration
   and shadcn/ui, configure the theme to the current Starlight colors, and
   migrate one pilot component first: the theme switch in
   `apps/docs/src/components/ThemeSelect.astro`.

3. **Migrate element by element.** Replace each listed component with a
   shadcn primitive behind a React component, keeping the current visual
   language and behavior.

4. **One version dropdown.** Replace both existing selectors with one React
   shadcn dropdown: each version lists its channel (latest, stable, alpha),
   its version number, and whether the page exists in that snapshot, with
   the `?page-unavailable=1` fallback.

5. **Verify.** Extend `check-versions.mjs` for the new dropdown markup and
   run `pnpm --filter @efkit/docs check:versions`, `check:links`,
   `check:browser`, and a full `pnpm --filter @efkit/docs build`.

6. **Close.** Remove the roadmap item when it ships and delete this plan
   file.
