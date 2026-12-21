import { unified } from "@astrojs/markdown-remark";
import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import starlightLlmsTxt from "starlight-llms-txt";
import { createStarlightTypeDocPlugin } from "starlight-typedoc";
import starlightVersions from "starlight-versions";
import { promotionIntegration } from "./scripts/promotion-integration.mjs";
import { requireReleaseReadiness } from "./scripts/require-release-readiness.mjs";
import { validatePromotion } from "./scripts/validate-promotion.mjs";
import { validateSnapshots } from "./scripts/validate-snapshots.mjs";
import { verifyPublication } from "./scripts/verify-publication.mjs";
import { verifyReleaseSnapshot } from "./scripts/verify-release-snapshot.mjs";
import { trimBase } from "./src/base-path.mjs";
import { capabilities } from "./src/capabilities.mjs";
import { referencePackages } from "./src/reference-packages.mjs";
import { rehypeApiReference } from "./src/rehype-api-reference.mjs";
import { rehypeBase } from "./src/rehype-base.mjs";
import { versions } from "./src/versions.mjs";

// The deployed site lives under a sub-path (GitHub project pages), so the deploy sets
// these. Every other build, including the CI checks, serves the site from `/`. Components
// build links as `${import.meta.env.BASE_URL}path/`, so the base ends with a slash.
const configuredBase = trimBase(process.env.EFKIT_DOCS_BASE);
const base = configuredBase ? `${configuredBase}/` : undefined;
// The `llms.txt` files link pages by absolute URL, so a site is always set; a build that is not
// deployed uses a local address that nothing links to.
const site = process.env.EFKIT_DOCS_SITE || "http://localhost:4321";

const root = fileURLToPath(new URL("../..", import.meta.url));
requireReleaseReadiness(versions);
validateSnapshots(versions, root);
if (process.env.EFKIT_DOCS_RELEASE) {
  await verifyReleaseSnapshot(
    root,
    process.env.EFKIT_DOCS_RELEASE,
    process.env.EFKIT_DOCS_PACKED_DIR,
    referencePackages,
  );
}
await Promise.all(
  versions
    .filter((snapshot) => snapshot.status === "stable")
    .map((snapshot) => verifyPublication(snapshot.packages)),
);
if (process.env.EFKIT_DOCS_PROMOTE) {
  if (!process.env.EFKIT_DOCS_PROMOTION_BASELINE) {
    throw new Error("A verified pending-site baseline is required for promotion");
  }
  await validatePromotion(versions, process.env.EFKIT_DOCS_PROMOTE, root);
}

const docsRoot = fileURLToPath(new URL(".", import.meta.url));
const typedocConfigRoot = path.join(docsRoot, ".astro/typedoc");
mkdirSync(typedocConfigRoot, { recursive: true });
const typedocBase = JSON.parse(
  readFileSync(new URL("./tsconfig.typedoc.json", import.meta.url), "utf8"),
);
// The full declarations project includes these packages, whose declarations augment core types or
// load Effect CLI's error augmentation; keep them in each per-entry project for identical output.
const typedocAugmentations = [
  "../../packages/core/app/dist/**/*.d.ts",
  "../../packages/core/events/dist/**/*.d.ts",
  "../../packages/ui/ui-platform/dist/**/*.d.ts",
  "../../packages/core/config/*.d.ts",
  "../../packages/cli/cli/dist/**/*.d.ts",
].map((pattern) => path.resolve(docsRoot, pattern));
const typedocConfigFor = (entry) => {
  const declaration = path.resolve(docsRoot, entry.declaration);
  const marker = `${path.sep}dist${path.sep}`;
  const markerIndex = declaration.indexOf(marker);
  const packageInclude =
    markerIndex === -1
      ? `${path.dirname(declaration)}/*.d.ts`
      : `${declaration.slice(0, markerIndex + `${path.sep}dist`.length)}/**/*.d.ts`;
  const file = path.join(typedocConfigRoot, `tsconfig-${entry.output}.json`);
  writeFileSync(
    file,
    JSON.stringify({
      ...typedocBase,
      compilerOptions: {
        ...typedocBase.compilerOptions,
        types: ["node"],
        paths: { "@/*": [path.join(docsRoot, "src/*")] },
      },
      include: [packageInclude, ...typedocAugmentations],
    }),
  );
  return file;
};

const references = referencePackages
  .flatMap(({ group, entrypoints }) => entrypoints.map((entry) => ({ ...entry, group })))
  .filter((entry) => entry.kind === "declaration")
  .map((entry) => {
    const [reference, sidebar] = createStarlightTypeDocPlugin();
    return {
      plugin: reference({
        entryPoints: [entry.declaration],
        output: `api/${entry.output}`,
        tsconfig: typedocConfigFor(entry),
        typeDoc: { entryFileName: "index.md", expandParameters: true, skipErrorChecking: true },
        sidebar: { label: entry.label },
      }),
      group: entry.group,
      sidebar,
    };
  });
/**
 * The application serves `/llms-full.txt` itself, without the generated API reference. The plugin
 * defines that route unconditionally, and a route defined twice fails a coming Astro.
 */
function withoutFullRoute(plugin) {
  return {
    ...plugin,
    hooks: {
      setup(options) {
        return plugin.hooks.setup({
          ...options,
          addIntegration: (integration) =>
            options.addIntegration({
              ...integration,
              hooks: {
                "astro:config:setup": (setup) =>
                  integration.hooks["astro:config:setup"]({
                    ...setup,
                    injectRoute: (route) => {
                      if (route.pattern !== "/llms-full.txt") {
                        setup.injectRoute(route);
                      }
                    },
                  }),
              },
            }),
        });
      },
    },
  };
}

const referenceGroups = new Map();
for (const { group, sidebar } of references) {
  const items = referenceGroups.get(group) ?? [];
  items.push(sidebar);
  referenceGroups.set(group, items);
}

export default defineConfig({
  site,
  base,
  redirects: {
    "/capabilities/databases/": `${base ?? "/"}extensions/databases/`,
    "/capabilities/websockets/": `${base ?? "/"}capabilities/messaging/#websocket`,
  },
  markdown: {
    processor: unified({
      rehypePlugins: [
        rehypeApiReference,
        [
          rehypeBase,
          {
            base,
            releaseTag: process.env.EFKIT_DOCS_RELEASE && `v${process.env.EFKIT_DOCS_RELEASE}`,
          },
        ],
      ],
    }),
  },
  vite: {
    plugins: [tailwindcss()],
    resolve: {
      alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
      tsconfigPaths: false,
    },
  },
  integrations: [
    react(),
    starlight({
      title: "Efkit",
      favicon: "/favicon.svg",
      social: [{ icon: "github", label: "GitHub", href: "https://github.com/efkit-ts/efkit" }],
      customCss: ["./src/styles/site.css"],
      expressiveCode: {
        themes: ["github-dark", "github-light"],
        useStarlightUiThemeColors: true,
      },
      routeMiddleware: "./src/api-reference-sidebar.mjs",
      components: {
        ThemeProvider: "./src/components/ThemeProvider.astro",
        ThemeSelect: "./src/components/ThemeSelect.astro",
        Header: "./src/components/Header.astro",
        Sidebar: "./src/components/Sidebar.astro",
        Banner: versions.length
          ? "./src/components/VersionedBanner.astro"
          : "./src/components/DevelopmentBanner.astro",
        ...(versions.length
          ? {
              PageTitle: "./src/components/PageTitle.astro",
            }
          : {}),
      },
      plugins: [
        ...references.map(({ plugin }) => plugin),
        withoutFullRoute(
          starlightLlmsTxt({
            projectName: "Efkit",
            description:
              "Efkit is a TypeScript application toolkit. Modules register services and handlers; Efkit runs them with Effect and manages their resources. The host runs the application and chooses any network server.",
            details:
              "Capabilities such as HTTP, events, messaging, RPC, GraphQL and UI are packages that plug into the module system. Code examples use standard decorators; a page shows Node and Bun tabs where the runtime changes the code, and the UI section uses Ripple. llms-small.txt is the way in: getting started, fundamentals, tooling and the core of the UI guides. The rest of the UI, capabilities, extensions and guides have their own sets, and llms-full.txt holds every page. The generated API reference is not part of these files; the package index lists every package.",
            optionalLinks: [
              {
                label: "GitHub",
                url: "https://github.com/efkit-ts/efkit",
                description: "Source, issues and releases",
              },
            ],
            // The abridged file is the way in: what an agent needs to build an application the
            // Efkit way. The migration guide, the UI reference pages (recipes, slots, the Vite
            // plugin, how it works, troubleshooting) and the capability, extension and guide pages
            // are in their own sets and in the full file, and the API reference is generated. A
            // section of a kept page that only matters later carries `data-llms-full-only`.
            customSelectors: { small: ["[data-llms-full-only]"] },
            exclude: [
              "api/**",
              "capabilities/**",
              "contributing/**",
              "examples/**",
              "extensions/**",
              "guides/**",
              "reference/**",
              "get-started/nestjs*",
              "ui/auth*",
              "ui/dialog*",
              "ui/forms*",
              "ui/how-it-works*",
              "ui/http*",
              "ui/password-strength*",
              "ui/phone-number*",
              "ui/recipes*",
              "ui/slots*",
              "ui/troubleshooting*",
              "ui/vite*",
              ...versions.map(({ slug }) => `${slug}/**`),
            ],
            promote: ["index*", "get-started/**"],
            customSets: [
              {
                label: "Get started",
                paths: ["get-started/**"],
                description: "Install Efkit and build a first application, HTTP route and CLI",
              },
              {
                label: "Fundamentals",
                paths: ["fundamentals/**"],
                description: "Modules, providers, dependency injection and lifecycles",
              },
              { label: "Guides", paths: ["guides/**"], description: "Task-sized tutorials" },
              {
                label: "Capabilities",
                paths: ["capabilities/**"],
                description: "HTTP, events, messaging, RPC, GraphQL and other capabilities",
              },
              {
                label: "Extensions",
                paths: ["extensions/**"],
                description: "Extension packages and how to write one",
              },
              {
                label: "UI",
                paths: ["ui/**"],
                description:
                  "Pages, layouts and slots with Ripple or React, the Vite plugin and server actions",
              },
              {
                label: "Tooling",
                paths: ["tooling/**"],
                description: "The CLI, scaffolding and the compiler",
              },
            ],
          }),
        ),
        ...(versions.length
          ? [starlightVersions({ current: { label: "Development" }, versions })]
          : []),
      ],
      sidebar: [
        { label: "Introduction", link: "/", attrs: { "data-nav-icon": "home" } },
        {
          label: "Installation",
          link: "/get-started/installation/",
          attrs: { "data-nav-icon": "download" },
        },
        {
          label: "First application",
          link: "/get-started/first-application/",
          attrs: { "data-nav-icon": "terminal" },
        },
        {
          label: "First HTTP route",
          link: "/get-started/first-http/",
          attrs: { "data-nav-icon": "globe" },
        },
        {
          label: "Coming from NestJS",
          link: "/get-started/nestjs/",
          attrs: { "data-nav-icon": "layers", "data-nav-end": "" },
        },
        {
          label: "Fundamentals",
          items: [
            { label: "Architecture", link: "/fundamentals/effect/" },
            { label: "Modules and providers", link: "/fundamentals/modules/" },
            { label: "Events and middleware", link: "/fundamentals/events/" },
            { label: "Application lifecycle", link: "/fundamentals/lifecycle/" },
            { label: "Application configuration", link: "/fundamentals/configuration/" },
          ],
        },
        {
          label: "Tooling",
          items: [
            { label: "Efkit CLI", link: "/tooling/scaffolding/" },
            { label: "Compiler and builds", link: "/tooling/compiler/" },
            { label: "Development configuration", link: "/tooling/development-config/" },
          ],
        },
        {
          label: "Guides",
          items: [
            { label: "Configure an application", link: "/guides/configuration/" },
            { label: "Dependency injection and layers", link: "/guides/dependency-injection/" },
            { label: "Try module visibility", link: "/guides/module-visibility/" },
            { label: "Try provider lifetimes", link: "/guides/provider-lifetimes/" },
            { label: "Try middleware and errors", link: "/guides/middleware-errors/" },
            { label: "Cache a read", link: "/guides/cache/" },
            { label: "Run an in-process task", link: "/guides/in-process-task/" },
            { label: "Call an HTTP client", link: "/guides/http-client/" },
            { label: "Test an application", link: "/guides/testing/" },
            { label: "Deploy and shut down", link: "/guides/deployment/" },
            { label: "Use the docs with an LLM", link: "/guides/llms-txt/" },
          ],
        },
        {
          label: "Capabilities",
          items: capabilities,
        },
        {
          label: "Extensions",
          items: [{ label: "Write your extension", link: "/extensions/write-your-extension/" }],
        },
        {
          label: "UI",
          items: [
            { label: "Overview", link: "/ui/" },
            { label: "Get started", link: "/ui/getting-started/" },
            {
              label: "Build",
              items: [
                { label: "Vite and assets", link: "/ui/vite/" },
                { label: "Pages and layouts", link: "/ui/pages-and-layouts/" },
                { label: "Slots and detail views", link: "/ui/slots/" },
                { label: "Data and services", link: "/ui/data-and-services/" },
                { label: "Components", link: "/ui/components/" },
              ],
            },
            {
              label: "Run",
              items: [
                { label: "Server and browser", link: "/ui/server-and-browser/" },
                { label: "How it works", link: "/ui/how-it-works/" },
              ],
            },
            {
              label: "Features",
              items: [
                { label: "Forms", link: "/ui/forms/" },
                { label: "Dialog", link: "/ui/dialog/" },
                { label: "Auth", link: "/ui/auth/" },
                { label: "HTTP client", link: "/ui/http/" },
                { label: "Phone number", link: "/ui/phone-number/" },
                { label: "Password strength", link: "/ui/password-strength/" },
              ],
            },
            {
              label: "Help",
              items: [
                { label: "Recipes", link: "/ui/recipes/" },
                { label: "Troubleshooting", link: "/ui/troubleshooting/" },
              ],
            },
          ],
        },
        {
          label: "HTTP",
          items: [
            { label: "REST resources", link: "/extensions/rest/" },
            { label: "File uploads", link: "/extensions/upload/" },
          ],
        },
        {
          label: "Change tracking",
          items: [
            { label: "Change tracker", link: "/extensions/change-tracker/" },
            { label: "State machine", link: "/extensions/state-machine/" },
          ],
        },
        {
          label: "Feature flags",
          items: [
            { label: "Feature flags", link: "/extensions/feature/" },
            { label: "LaunchDarkly adapter", link: "/extensions/feature-launchdarkly/" },
            { label: "Unleash adapter", link: "/extensions/feature-unleash/" },
          ],
        },
        {
          label: "Databases",
          items: [{ label: "Database integrations", link: "/extensions/databases/" }],
        },
        {
          label: "Schemas",
          items: [{ label: "API documents", link: "/extensions/api-documents/" }],
        },
        {
          label: "Rendering",
          items: [
            { label: "Renderer", link: "/extensions/renderer/" },
            { label: "JSX renderer", link: "/extensions/renderer-jsx/" },
            { label: "Email components", link: "/extensions/email/" },
          ],
        },
        {
          label: "Outbound clients",
          items: [
            { label: "Overview", link: "/extensions/client/" },
            { label: "HTTP client", link: "/extensions/client-fetch/" },
            { label: "gRPC client", link: "/extensions/client-grpc/" },
            { label: "Kafka client", link: "/extensions/client-kafka/" },
            { label: "Mail client", link: "/extensions/client-mailer/" },
          ],
        },
        {
          label: "Tooling",
          items: [{ label: "Schema generation", link: "/extensions/schema-generation/" }],
        },
        { label: "Examples", items: [{ label: "Example applications", link: "/examples/" }] },
        {
          label: "Contributing",
          items: [
            { label: "Ways to contribute", link: "/contributing/" },
            { label: "Reporting issues", link: "/contributing/reporting-issues/" },
            { label: "Pull requests", link: "/contributing/pull-requests/" },
            { label: "Codebase overview", link: "/contributing/codebase/" },
            { label: "Development workflow", link: "/contributing/workflow/" },
          ],
        },
        {
          label: "API reference",
          link: "/reference/packages/",
          attrs: { "data-api-reference-index": "" },
        },
        ...[...referenceGroups].map(([label, items]) => ({ label, items })),
      ],
    }),
    ...(process.env.EFKIT_DOCS_PROMOTE
      ? [
          promotionIntegration(
            process.env.EFKIT_DOCS_PROMOTE,
            process.env.EFKIT_DOCS_PROMOTION_BASELINE,
          ),
        ]
      : []),
  ],
});
