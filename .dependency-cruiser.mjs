import { existsSync, readdirSync, readFileSync } from "node:fs";
import { packageDirectories } from "./scripts/package-directories.mjs";

// Cross-unit rules over the resolved import graph (workspace imports resolve to source through
// the root tsconfig paths). Layering inside one app is the oxlint `efkit/architecture` preset's job.

const workspace = (kind) =>
  readdirSync(kind, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(`${kind}/${entry.name}/package.json`))
    .map((entry) => entry.name);

const directories = packageDirectories();
const packages = Object.keys(directories);
const apps = workspace("apps");
const examples = workspace("examples");

/** A `types` target `dist/x.d.ts` in a manifest's `exports` is emitted from `src/x.ts`. */
const publicEntries = (name) => {
  const { exports } = JSON.parse(
    readFileSync(`packages/${directories[name]}/package.json`, "utf8"),
  );
  return Object.values(exports)
    .map((entry) => (typeof entry === "object" ? entry.types : undefined))
    .filter((target) => typeof target === "string" && target.startsWith("./dist/"))
    .map(
      (target) =>
        `packages/${directories[name]}/${target.replace(/^\.\/dist\//, "src/").replace(/\.d\.ts$/, ".ts")}`,
    );
};

const forbidden = [
  {
    name: "no-circular",
    severity: "error",
    comment: "Runtime imports must not form a cycle, within a package or across packages.",
    from: {},
    to: {
      circular: true,
      preCompilationOnly: false,
      viaOnly: { dependencyTypesNot: ["pre-compilation-only"] },
    },
  },
  {
    name: "not-to-unresolvable",
    severity: "error",
    comment:
      "The docs app imports Astro's virtual modules and keeps illustrative snippets; applications import the modules `@efkit/vite` generates.",
    from: { pathNot: "^apps/docs/" },
    to: { couldNotResolve: true, pathNot: "^virtual:efkit/" },
  },
  {
    name: "utils-is-self-contained",
    severity: "error",
    comment: "Core depends on utils, so utils has no Efkit, Effect or Node runtime dependency.",
    from: { path: "^packages/core/utils/src/" },
    to: {
      path: [
        "^(?:packages/(?!core/utils/)|apps/|examples/|scripts/)",
        "^node_modules/(?:effect|@effect|@efkit)/",
        String.raw`^node_modules/\.pnpm/[^/]+/node_modules/(?:effect|@effect|@efkit)/`,
      ],
    },
  },
  {
    name: "utils-no-node-builtins",
    severity: "error",
    comment: "Utils is portable and cannot depend on Node builtins.",
    from: { path: "^packages/core/utils/src/" },
    to: { dependencyTypes: ["core"] },
  },
  {
    name: "portable-no-node-builtins",
    severity: "error",
    comment:
      "Http, http-uws and schema-cli reach the runtime only through Effect's platform, so an " +
      "application can supply the Bun adapter in place of the Node one.",
    from: {
      path: "^packages/(?:http/(?:http|http-uws)|extensions/schema-cli)/src/",
    },
    to: { dependencyTypes: ["core"] },
  },
  {
    name: "event-bus-no-node-builtins",
    severity: "error",
    comment: "The standalone event bus runs in browsers and cannot depend on Node builtins.",
    from: { path: "^packages/core/event-bus/src/" },
    to: { dependencyTypes: ["core"] },
  },
  {
    name: "core-imports-only-utils",
    severity: "error",
    comment: "Core depends on utils; capabilities depend on core.",
    from: { path: "^packages/core/core/src/" },
    to: { path: "^packages/(?!core/(?:core|utils)/)" },
  },
  {
    name: "capabilities-never-import-app",
    severity: "error",
    comment: "Capability modules depend on core and other capabilities, never on app.",
    from: { path: "^packages/(?!core/app/)[^/]+/[^/]+/src/" },
    to: { path: "^packages/core/app/" },
  },
  {
    name: "config-is-development-only",
    severity: "error",
    comment: "@efkit/config is outside the runtime dependency graph.",
    from: { path: "^(?:packages/[^/]+/[^/]+|apps/[^/]+|examples/[^/]+)/src/" },
    to: { path: "^packages/core/config/" },
  },
  {
    name: "schema-cli-is-a-command-shell",
    severity: "error",
    comment: "Shared generators live in @efkit/schema; packages do not import the CLI extension.",
    from: { path: "^packages/(?!extensions/schema-cli/)[^/]+/[^/]+/src/" },
    to: { path: "^packages/extensions/schema-cli/" },
  },
  {
    name: "clients-never-import-messaging",
    severity: "error",
    comment: "@efkit/messaging is consume-only, so a publish-only app never installs it.",
    from: { path: "^packages/extensions/client[^/]*/src/" },
    to: {
      path: "^packages/(?:messaging/messaging|websockets/messaging-ws)(?:-|/)",
    },
  },
  {
    name: "types-and-contracts-are-type-only",
    severity: "error",
    comment: "Declarations import types only.",
    from: { path: "^packages/[^/]+/[^/]+/src/(types|contracts)/" },
    to: { preCompilationOnly: false },
  },
];

for (const name of packages) {
  const directory = `packages/${directories[name]}`;
  const entries = publicEntries(name);
  const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
  forbidden.push(
    {
      name: `no-private-import-of-${name}`,
      severity: "error",
      comment: "Across package boundaries, import the public entrypoints only.",
      // A lint config loads the config package's profiles by their exported names.
      from: { pathNot: [`^${directory}/`, String.raw`(?:^|/)oxlint\.config\.ts$`] },
      to: {
        path: `^${directory}/`,
        pathNot:
          entries.length === 0 ? `^${directory}/$` : entries.map((entry) => `^${escape(entry)}$`),
      },
    },
    {
      name: `no-self-import-of-${name}`,
      severity: "error",
      comment: "A package reaches its own modules through relative imports.",
      from: { path: `^${directory}/src/` },
      to: {
        path: entries.map((entry) => `^${escape(entry)}$`),
        dependencyTypes: ["aliased-tsconfig"],
      },
    },
    {
      name: `lib-of-${name}-stays-local`,
      severity: "error",
      comment: "lib is general-purpose code and must not run the rest of the package.",
      from: { path: `^${directory}/src/lib/` },
      to: {
        path: "^packages/",
        pathNot: `^${directory}/src/lib/`,
        preCompilationOnly: false,
      },
    },
  );
}

for (const name of [...apps, ...examples]) {
  const directory = apps.includes(name) ? "apps" : "examples";
  forbidden.push({
    name: `app-${name}-is-private`,
    severity: "error",
    comment: "An application is a composition root; nothing imports it.",
    from: { pathNot: `^${directory}/${name}/` },
    to: { path: `^${directory}/${name}/` },
  });
}

/** @type {import("dependency-cruiser").IConfiguration} */
const config = {
  forbidden,
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: {
      path: [
        String.raw`\.d\.ts$`,
        "^packages/[^/]+/dist/",
        "^(?:packages/[^/]+/[^/]+|apps/[^/]+|examples/[^/]+)/dist/",
        "^apps/ui-benchmark/frameworks/",
        String.raw`(^|/)\.astro/`,
        "/test/(fixtures|generated)/",
        String.raw`/\.generated-[^/]*/`,
        "^apps/docs/src/content/docs/api/",
        "^apps/docs/examples/",
      ],
    },
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: "specify",
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "require", "node", "default"],
      extensions: [".js", ".cjs", ".mjs", ".ts", ".tsx", ".cts", ".mts", ".json", ".node"],
    },
    progress: { type: "none" },
  },
};

export default config;
