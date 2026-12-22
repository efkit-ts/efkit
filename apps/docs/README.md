# Documentation site

The site describes the development workspace and tagged releases.

## Branding

The [canonical SVG](./public/logo.svg) is the blue folded-ribbon mark. The
header renders the mark separately from the Efkit wordmark, which uses
Inter Bold with `-0.06em` letter spacing.

Use the mark with the shared CSS class:

```html
<span class="efkit-logo size-8" aria-hidden="true"></span>
```

The mark is decorative here; keep a visible name or accessible label beside it.

The [SVG favicon](./public/favicon.svg) uses the same mark in both light and
dark themes. The site uses a darker primary in light mode and a lighter
primary in dark mode for readable text, links and icons.

| Color            | Value     |
| ---------------- | --------- |
| Primary (light)  | `#2B6BEA` |
| Primary (dark)   | `#60A5FA` |
| Primary subtle   | `#EFF6FF` |
| Text primary     | `#0F172A` |
| Text secondary   | `#64748B` |
| Border / divider | `#E2E8F0` |

Geist Variable is the reading font. Geist Mono Variable is the code font. Both fonts
are self-hosted through Fontsource; visitors do not contact an external font
service.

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

## llms.txt

The build writes `llms.txt`, `llms-small.txt`, `llms-full.txt` and one file per
section under `_llms-txt/`, with `starlight-llms-txt`. The plugin needs the
site's address, so a build that sets no `EFKIT_DOCS_SITE` uses a local one. The
abridged file leaves out the capability, extension and guide pages; the full
file, written by `src/pages/llms-full.txt.js`, leaves out only the generated API
reference and archived versions, which would make it millions of characters.
`check:llms` verifies the links and sizes.

## Build and verify

Build the package declarations before building the site:

```sh
pnpm build
pnpm --filter @efkit/docs build
pnpm --filter @efkit/docs check:links
pnpm --filter @efkit/docs check:llms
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

The browser checks drive the executable that `CHROME_PATH` names. Without it,
they run the first Chrome or Chromium that the `PATH` names, and, when the
`PATH` names none, the Chrome that is installed on the machine. Set
`DOCS_SCREENSHOTS_DIR` to an existing directory to save browser screenshots.

The development package index and API references are generated from workspace
manifests and built declaration entrypoints. Signatures show argument types,
and generic types render with their reference links intact. Type parameter
details retain descriptions, constraints, and defaults without repeating
bare names already shown in a signature. The site uses TypeScript 6.0.3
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
The header version menu lists the latest stable release, opens the matching
page when available, and otherwise links to its index. Historical snapshot
URLs remain accessible. The site root selects the latest stable version, or
alpha before the first stable release.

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
