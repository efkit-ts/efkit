import react from "@astrojs/react";
import starlight from "@astrojs/starlight";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { fileURLToPath } from "node:url";
import { createStarlightTypeDocPlugin } from "starlight-typedoc";
import starlightVersions from "starlight-versions";
import { promotionIntegration } from "./scripts/promotion-integration.mjs";
import { requireReleaseReadiness } from "./scripts/require-release-readiness.mjs";
import { validatePromotion } from "./scripts/validate-promotion.mjs";
import { validateSnapshots } from "./scripts/validate-snapshots.mjs";
import { verifyPublication } from "./scripts/verify-publication.mjs";
import { verifyReleaseSnapshot } from "./scripts/verify-release-snapshot.mjs";
import { referencePackages } from "./src/reference-packages.mjs";
import { rehypeBase } from "./src/rehype-base.mjs";
import { versions } from "./src/versions.mjs";

// The deployed site lives under a sub-path (GitHub project pages), so the deploy sets
// these. Every other build, including the CI checks, serves the site from `/`. Components
// build links as `${import.meta.env.BASE_URL}path/`, so the base ends with a slash.
const configuredBase = process.env.EFKIT_DOCS_BASE?.replace(/\/+$/, "");
const base = configuredBase ? `${configuredBase}/` : undefined;
const site = process.env.EFKIT_DOCS_SITE || undefined;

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
for (const snapshot of versions) {
  if (snapshot.status === "stable") {
    await verifyPublication(snapshot.packages);
  }
}
if (process.env.EFKIT_DOCS_PROMOTE) {
  if (!process.env.EFKIT_DOCS_PROMOTION_BASELINE) {
    throw new Error("A verified pending-site baseline is required for promotion");
  }
  await validatePromotion(versions, process.env.EFKIT_DOCS_PROMOTE, root);
}

const references = referencePackages
  .flatMap(({ group, entrypoints }) => entrypoints.map((entry) => ({ ...entry, group })))
  .filter((entry) => entry.kind === "declaration")
  .map((entry) => {
    const [reference, sidebar] = createStarlightTypeDocPlugin();
    return {
      plugin: reference({
        entryPoints: [entry.declaration],
        output: `api/${entry.output}`,
        tsconfig: "./tsconfig.json",
        typeDoc: { entryFileName: "index.md" },
        sidebar: { label: entry.label },
      }),
      group: entry.group,
      sidebar,
    };
  });
const referenceGroups = new Map();
for (const { group, sidebar } of references) {
  const items = referenceGroups.get(group) ?? [];
  items.push(sidebar);
  referenceGroups.set(group, items);
}

export default defineConfig({
  site,
  base,
  markdown: {
    rehypePlugins: [
      [
        rehypeBase,
        {
          base,
          releaseTag: process.env.EFKIT_DOCS_RELEASE && `v${process.env.EFKIT_DOCS_RELEASE}`,
        },
      ],
    ],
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
          ],
        },
        {
          label: "Capabilities",
          items: [
            { label: "Application configuration", link: "/capabilities/configuration/" },
            { label: "HTTP", link: "/capabilities/http/" },
            { label: "WebSockets", link: "/capabilities/websockets/" },
            { label: "gRPC and tRPC", link: "/capabilities/rpc/" },
            { label: "GraphQL", link: "/capabilities/graphql/" },
            { label: "Messaging consumers", link: "/capabilities/messaging/" },
            { label: "Schemas and validation", link: "/capabilities/schemas/" },
            { label: "File storage", link: "/capabilities/file-storage/" },
            { label: "Databases", link: "/capabilities/databases/" },
            { label: "Cache, retry, and rate limiting", link: "/capabilities/resilience/" },
            { label: "Background tasks", link: "/capabilities/tasks/" },
            { label: "Logging and health", link: "/capabilities/observability/" },
            { label: "CLI applications", link: "/capabilities/cli/" },
          ],
        },
        {
          label: "Extensions",
          items: [{ label: "Write your extension", link: "/extensions/write-your-extension/" }],
        },
        {
          label: "HTTP and WebSockets",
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
