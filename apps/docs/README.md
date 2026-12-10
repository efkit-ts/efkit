# Documentation site

The site describes the development workspace and tagged releases.

## Branding

Pieces is the Efkit logo: a square grid with one module assembled from four
smaller pieces. The [canonical SVG](./public/logo.svg) uses `currentColor`.
It defaults to black; when inlined, it inherits CSS `color`.
The header uses this same SVG as a CSS mask, so its color follows the docs'
brand accent in both themes.

Use the mask with a Tailwind color utility or a CSS `color` value:

```html
<span class="efkit-logo size-8 text-brand" aria-hidden="true"></span>
<span class="efkit-logo size-8" style="color: #7c3aed" aria-hidden="true"></span>
```

These examples are decorative; keep a visible name or accessible label beside
the mark. An external SVG loaded through `<img>` does not inherit its parent's
text color.

The [SVG favicon](./public/favicon.svg) uses the same geometry and the brand
colors for the browser's light or dark color scheme. Keep its colors aligned
with the theme accents when changing the palette.

The wordmark uses **IBM Plex Mono Bold (700)**, licensed under the
SIL Open Font License 1.1. Its fixed-width letters echo the logo's regular grid.
Inter Variable is the reading font. Both fonts are self-hosted through
Fontsource; visitors do not contact an external font service.

## Styling

Tailwind CSS 4 runs through `@tailwindcss/vite`, with
`@astrojs/starlight-tailwind` providing Starlight's compatibility styles and
theme-aware `dark:` variant. The imports, cascade layers, fonts, and brand
palette live in [site.css](./src/styles/site.css).
Interactive Starlight overrides use React islands and shadcn/ui primitives.
The shadcn configuration is [components.json](./components.json), and its
generated primitives live in [src/components/ui](./src/components/ui).

`text-brand` and `bg-brand` use the current theme's `--sl-color-accent`.
Use Tailwind utilities in Astro, Markdown, and MDX content. Starlight's existing
typography, focus styles, and reduced-motion behavior remain in place.

## Build and verify

Build the package declarations before building the site:

```sh
pnpm build
pnpm --filter @efkit/docs build
pnpm --filter @efkit/docs check:links
pnpm --filter @efkit/docs check:references
pnpm --filter @efkit/docs check:versions
pnpm --filter @efkit/docs check:snapshot-manifest
pnpm --filter @efkit/docs check:browser
pnpm --filter @efkit/docs check:first-run
pnpm --filter @efkit/docs check:nest-example
pnpm --filter @efkit/docs check:core
pnpm --filter @efkit/docs check:scaffolder
pnpm --filter @efkit/docs check:artifacts
pnpm --filter @efkit/docs check:example-hosts
pnpm --filter @efkit/docs check:transports
```

After `pnpm build`, `pnpm docs:site:check` runs the checks above together.
The documentation workflow runs these checks on pull requests and pushes to
`main`. Its integration job runs the Redis, MongoDB, and Kafka cases against
dedicated service containers.

## Verify the tutorials locally

From the workspace root, run `pnpm build`, then
`pnpm --filter @efkit/docs check:first-run`. The check creates a project with
the packed scaffolder and installs its Efkit dependencies from local
tarballs. It type-checks, builds, and runs the examples in the generated
project.

## Site and release checks

The browser checks use Google Chrome on macOS and Chromium on Linux. Set
`CHROME_PATH` to select another executable. Set `DOCS_SCREENSHOTS_DIR` to an
existing directory to save browser screenshots.

The development package index and API references are generated from workspace
manifests and built declaration entrypoints. The site uses TypeScript 6.0.3
for TypeDoc because TypeDoc 0.28.20 does not list the workspace's TypeScript
7 beta as a supported peer.

Archived entries in `src/versions.mjs` require a unique `slug`, a `sourceTag`,
a `status` of `pending` or `stable`, and a `packages` map. Each package record
names its `version`, its own `sourceTag`, and the verified tarball's SHA-512
`integrity`. Before building, the site verifies those tags against
their package manifests and compares the versions and entrypoints with the
archived package index. Archived content, its package index, and the Starlight version
metadata must already exist. These checks do not certify reference provenance
or authorize a release.

The source-embedded snapshot mechanism remains blocked until its release-set
filtering and reference provenance are verified. The release workflow instead
builds each tagged site separately after checking the complete package set and
its reference declarations against the packed tarballs. GitHub Pages assembles
those release assets into the retained major-version and alpha paths.
The header version menu identifies each snapshot's channel and availability,
opens the matching page when available, and otherwise links to that version's
index. The site root selects the latest stable version, or alpha before the
first stable release.

After packing the approved tag, run
`pnpm --filter @efkit/docs check:packed <slug> <directory>` to compare each
tarball's identity and SHA-512 integrity with the pending snapshot. The
check also compares the packed entrypoints with each package's tagged
manifest and checks that their files are present. The checkout must be clean
and match the snapshot's source tag. Set
`EFKIT_DOCS_PACKED_DIR` to that directory when running `check:first-run` to
exercise the supplied packages in a fresh consumer. Add `--first-run-only` to
check the core examples without requiring the optional cache, task, client, and
messaging packages.

After publishing every package in a pending snapshot, run
`pnpm --filter @efkit/docs check:publication <slug>`. The command checks the
public registry's version and integrity for every listed package.

The NestJS comparison check installs its own pinned dependencies in a temporary
project. It initializes `reflect-metadata` there for NestJS constructor
injection and body validation. Efkit itself does not require it.

The Kafka example check creates and deletes the example's fixed topic names.
Run it only with a dedicated disposable broker:

```sh
EFKIT_TEST_KAFKA_BROKER=127.0.0.1:19092 EFKIT_TEST_KAFKA_DISPOSABLE=1 \
  pnpm --filter @efkit/docs check:kafka-example
```
