import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { packageDirectories } from "../../../scripts/package-directories.mjs";

const scaffolder = JSON.parse(
  readFileSync(new URL("../../../apps/efkit/package.json", import.meta.url), "utf8"),
);
if (
  scaffolder.name !== "@efkit/create" ||
  typeof scaffolder.version !== "string" ||
  !scaffolder.bin ||
  typeof scaffolder.bin !== "object" ||
  Object.keys(scaffolder.bin).length === 0 ||
  Object.values(scaffolder.bin).some((path) => typeof path !== "string")
) {
  throw new Error("Invalid scaffolder manifest");
}

const groups = [
  ["Foundation", ["core", "app", "utils", "event-bus", "events"]],
  ["HTTP", ["http", "rest", "upload", "storage", "http-uws"]],
  [
    "RPC and GraphQL",
    ["rpc", "rpc-grpc", "rpc-trpc", "rpc-jsonrpc", "graphql", "graphql-apollo", "graphql-yoga"],
  ],
  ["Messaging", ["messaging", "messaging-ws", "messaging-kafka", "messaging-socketio"]],
  [
    "Outbound clients",
    ["client", "client-fetch", "client-grpc", "client-kafka", "client-mailer", "client-storage"],
  ],
  ["Rendering", ["renderer", "renderer-jsx"]],
  [
    "UI",
    [
      "ui",
      "ui-platform",
      "ui-platform-react",
      "ui-platform-ripple",
      "ui-platform-lit",
      "ui-react",
      "ui-ripple",
      "ui-lit",
      "vite",
    ],
  ],
  ["Schemas", ["schema", "apidocs"]],
  ["Databases", ["drizzle", "mikro-orm", "typeorm"]],
  ["Change tracking", ["change-tracker", "state-machine"]],
  ["Feature flags", ["feature", "feature-launchdarkly", "feature-unleash"]],
  ["Cache, retry, and rate limiting", ["cache", "cache-redis", "retry", "rate-limit"]],
  ["Background tasks", ["tasks", "tasks-agenda", "tasks-bullmq"]],
  ["Logging, health and metrics", ["logger", "logger-consola", "logger-pino", "health", "metric"]],
  ["CLI", ["cli"]],
  ["Tooling", ["compiler", "config", "oxlint-plugin", "schema-cli"]],
];
const directories = packageDirectories(
  fileURLToPath(new URL("../../../packages/", import.meta.url)),
);
const listed = new Set(groups.flatMap(([, names]) => names));
for (const name of Object.keys(directories)) {
  if (!listed.has(name)) {
    throw new Error(`Package is missing from the development reference index: ${name}`);
  }
}

export const referencePackages = groups
  .flatMap(([group, directories]) => directories.map((directory) => ({ group, directory })))
  .map(({ group, directory }) => {
    const manifest = JSON.parse(
      readFileSync(
        new URL(`../../../packages/${directories[directory]}/package.json`, import.meta.url),
        "utf8",
      ),
    );
    if (manifest.name !== `@efkit/${directory}` || typeof manifest.version !== "string") {
      throw new Error(`Invalid package identity: ${directory}`);
    }
    const entrypoints = Object.entries(manifest.exports).map(([subpath, entry]) => {
      if (subpath !== "." && !subpath.startsWith("./")) {
        throw new Error(`Invalid package subpath: ${manifest.name}/${subpath}`);
      }
      const suffix = subpath === "." ? "" : subpath.slice(2);
      const output = suffix ? `${directory}--${suffix.replaceAll("/", "--")}` : directory;
      const label = suffix ? `${manifest.name}/${suffix}` : manifest.name;
      if (directory === "config" && typeof entry === "string" && entry.endsWith(".json")) {
        return {
          kind: "asset",
          label,
          output,
          href: "/tooling/development-config/#typescript-profiles",
        };
      }
      // A side-effect-only entrypoint has no declarations for TypeDoc to render.
      if (directory === "schema" && subpath === "./jit") {
        return {
          kind: "module",
          label,
          output,
          href: "/capabilities/schemas/#compiled-decoders",
        };
      }
      if (directory === "ui-platform-lit" && subpath === "./hydrate-support") {
        return {
          kind: "module",
          label,
          output,
          href: "/ui/server-and-browser/#hydration",
        };
      }
      if (
        typeof entry !== "object" ||
        entry === null ||
        typeof entry.types !== "string" ||
        !(directory === "config"
          ? entry.types.startsWith("./")
          : entry.types.startsWith("./dist/")) ||
        !entry.types.endsWith(".d.ts")
      ) {
        throw new Error(`Invalid declaration entrypoint: ${manifest.name}/${subpath}`);
      }
      return {
        kind: "declaration",
        label,
        output,
        declaration: `../../packages/${directories[directory]}/${entry.types}`,
        href: `/api/${output}/`,
      };
    });
    if (entrypoints.length === 0) {
      throw new Error(`No public entrypoints: ${manifest.name}`);
    }
    return {
      name: manifest.name,
      version: manifest.version,
      group,
      experimental: false,
      entrypoints,
    };
  })
  .concat({
    name: scaffolder.name,
    version: scaffolder.version,
    group: "Tooling",
    experimental: false,
    entrypoints: Object.keys(scaffolder.bin).map((label) => ({
      kind: "command",
      label,
      href: "/tooling/scaffolding/",
    })),
  });

const outputs = new Set();
for (const { entrypoints } of referencePackages) {
  for (const entry of entrypoints) {
    if (entry.kind !== "declaration") {
      continue;
    }
    if (outputs.has(entry.output)) {
      throw new Error(`Duplicate reference output: ${entry.output}`);
    }
    outputs.add(entry.output);
  }
}
