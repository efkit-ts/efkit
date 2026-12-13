import { existsSync, readFileSync, readdirSync } from "node:fs";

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
  ["Foundation", ["core", "app", "utils", "events"]],
  ["HTTP and WebSockets", ["http", "rest", "upload", "storage", "http-uws", "messaging-ws"]],
  ["RPC and GraphQL", ["rpc", "rpc-grpc", "rpc-trpc", "graphql", "graphql-apollo", "graphql-yoga"]],
  ["Messaging", ["messaging", "messaging-kafka", "messaging-socketio"]],
  ["Outbound clients", ["client", "client-fetch", "client-grpc", "client-kafka", "client-mailer"]],
  ["Rendering", ["renderer", "renderer-jsx"]],
  ["Schemas", ["schema", "apidocs"]],
  ["Databases", ["drizzle", "mikro-orm", "typeorm"]],
  ["Change tracking", ["change-tracker", "state-machine"]],
  ["Feature flags", ["feature", "feature-launchdarkly", "feature-unleash"]],
  ["Cache, retry, and rate limiting", ["cache", "cache-redis", "retry", "rate-limit"]],
  ["Background tasks", ["tasks", "tasks-agenda", "tasks-bullmq"]],
  ["Logging and health", ["logger", "logger-consola", "logger-pino", "health"]],
  ["CLI", ["cli"]],
  ["Tooling", ["compiler", "config", "oxlint-plugin", "schema-cli"]],
];
const listed = new Set(groups.flatMap(([, names]) => names));
for (const entry of readdirSync(new URL("../../../packages/", import.meta.url), {
  withFileTypes: true,
})) {
  if (
    entry.isDirectory() &&
    existsSync(new URL(`../../../packages/${entry.name}/package.json`, import.meta.url)) &&
    !listed.has(entry.name)
  ) {
    throw new Error(`Package is missing from the development reference index: ${entry.name}`);
  }
}

export const referencePackages = groups
  .flatMap(([group, directories]) => directories.map((directory) => ({ group, directory })))
  .map(({ group, directory }) => {
    const manifest = JSON.parse(
      readFileSync(new URL(`../../../packages/${directory}/package.json`, import.meta.url), "utf8"),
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
      const label = `${manifest.name}${suffix ? `/${suffix}` : ""}`;
      if (directory === "config" && typeof entry === "string" && entry.endsWith(".json")) {
        return {
          kind: "asset",
          label,
          output,
          href: "/tooling/development-config/#typescript-profiles",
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
        declaration: `../../packages/${directory}/${entry.types}`,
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
      experimental: directory === "http-uws",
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
