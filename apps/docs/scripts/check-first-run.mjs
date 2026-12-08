import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { appendFile, copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve("../..");
const examples = resolve("examples");
const baseNames = [
  "app",
  "cli",
  "compiler",
  "config",
  "core",
  "create",
  "events",
  "file-storage",
  "http",
  "http-uws",
  "oxlint-plugin",
  "schema",
  "schema-cli",
  "utils",
];
const optionalNames = [
  "apidocs",
  "cache",
  "client",
  "client-fetch",
  "messaging",
  "messaging-ws",
  "tasks",
];
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && args[0] !== "--first-run-only")) {
  throw new Error("The only supported option is --first-run-only");
}
const firstRunOnly = args.length === 1;
const names = firstRunOnly ? baseNames : [...baseNames, ...optionalNames];
const directory = await mkdtemp(join(tmpdir(), "efkit-docs-consumer-"));
const packages = join(directory, "packages");
const projectName = "efkit-greeting";
const consumer = join(directory, projectName);

function run(command, args, cwd) {
  try {
    return execFileSync(command, args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 20 * 1024 * 1024,
    });
  } catch (error) {
    if (error.stdout) {
      process.stderr.write(error.stdout);
    }
    if (error.stderr) {
      process.stderr.write(error.stderr);
    }
    throw error;
  }
}

async function buildExample(file) {
  await copyFile(join(examples, file), join(consumer, "src/main.ts"));
  run("pnpm", ["typecheck"], consumer);
  run("pnpm", ["build"], consumer);
}

async function verifyHttpServer(use) {
  const child = spawn(process.execPath, ["dist/index.js"], {
    cwd: consumer,
    env: { ...process.env, PORT: "0" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout.on("data", (chunk) => (logs += chunk));
  child.stderr.on("data", (chunk) => (logs += chunk));
  const done = once(child, "close");
  async function stop() {
    child.kill("SIGINT");
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      const [, signal] = await done;
      assert.notEqual(signal, "SIGKILL", "HTTP application did not shut down");
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    let address;
    for (let attempt = 0; attempt < 100; attempt++) {
      address = logs.match(/127\.0\.0\.1:(\d+)/);
      if (address) {
        break;
      }
      if (child.exitCode !== null) {
        throw new Error(`HTTP application exited: ${logs}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    assert.ok(address, `HTTP application did not report its port: ${logs}`);
    const port = Number(address[1]);
    await use(port);
    await stop();
    // Whether a freed port can be bound again depends on the OS. The application's
    // contract is that it stops listening, so a new connection must be refused.
    const code = await new Promise((resolve) => {
      const socket = connect(port, "127.0.0.1");
      socket.once("connect", () => {
        socket.destroy();
        resolve("connected");
      });
      socket.once("error", (error) => resolve(error.code ?? error.message));
    });
    assert.equal(code, "ECONNREFUSED", `port ${port} still accepts connections`);
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      await stop();
    }
  }
}

async function verifyGreetingServer() {
  await verifyHttpServer(async (port) => {
    const url = `http://127.0.0.1:${port}/greeting`;
    const request = (body) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const success = await request({ name: "Ada" });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), { message: "Hello, Ada!" });
    for (const body of [{}, { name: "" }, { name: 42 }]) {
      assert.equal((await request(body)).status, 400, JSON.stringify(body));
    }
  });
}

try {
  await mkdir(packages);
  const tarballs = new Map();
  for (const name of names) {
    const packagePath = name === "create" ? "apps/efkit" : `packages/${name}`;
    const manifest = JSON.parse(await readFile(join(root, packagePath, "package.json"), "utf8"));
    const tarball = `efkit-${name}-${manifest.version}.tgz`;
    tarballs.set(name, tarball);
  }
  if (process.env.EFKIT_DOCS_PACKED_DIR) {
    for (const name of names) {
      const tarball = tarballs.get(name);
      await copyFile(join(process.env.EFKIT_DOCS_PACKED_DIR, tarball), join(packages, tarball));
    }
  } else {
    run("pnpm", ["--filter", "@efkit/create", "build"], root);
    run(
      "pnpm",
      [
        "-r",
        ...names.flatMap((name) => ["--filter", `@efkit/${name}`]),
        "pack",
        "--pack-destination",
        packages,
      ],
      root,
    );
  }
  run(
    "pnpm",
    [
      "dlx",
      "--package",
      `file:${join(packages, tarballs.get("create"))}`,
      "create",
      projectName,
      "--runtime",
      "node",
      "--package-manager",
      "pnpm",
    ],
    directory,
  );
  const overrides = [...tarballs].map(
    ([name, tarball]) => `  '@efkit/${name}': file:../packages/${tarball}`,
  );
  await appendFile(
    join(consumer, "pnpm-workspace.yaml"),
    `\noverrides:\n${overrides.join("\n")}\n`,
  );
  const packageJson = JSON.parse(await readFile(join(consumer, "package.json"), "utf8"));
  for (const name of optionalNames) {
    assert.equal(
      packageJson.dependencies[`@efkit/${name}`] ?? packageJson.devDependencies[`@efkit/${name}`],
      undefined,
      `Optional package ${name} is in the first-run project`,
    );
  }
  run("pnpm", ["install"], consumer);
  await mkdir(join(consumer, "test"));
  await copyFile(join(examples, "greeting.test.mjs"), join(consumer, "test/greeting.test.mjs"));
  run(
    "pnpm",
    ["exec", "efkit", "module:add", "--name", "hello", "--capability", "cli", "--database", "none"],
    consumer,
  );
  const moduleDir = join(consumer, "src/modules/hello");
  assert.match(await readFile(join(consumer, "src/app.ts"), "utf8"), /@UseModule\(HelloModule\)/);
  await mkdir(join(moduleDir, "application/services"), { recursive: true });
  for (const [source, target] of [
    ["greeting-service.mts", "application/services/greeting.service.ts"],
    ["hello-handler.mts", "presentation/handlers/hello.handlers.ts"],
    ["hello-module.mts", "hello.module.ts"],
  ]) {
    await copyFile(join(examples, source), join(moduleDir, target));
  }
  await buildExample("first-application.mts");
  const output = run(process.execPath, ["dist/index.js", "hello"], consumer);
  assert.match(output, /Hello, Ada!/);
  run(process.execPath, ["--test", "test/greeting.test.mjs"], consumer);

  run("pnpm", ["config", "set", "blockExoticSubdeps", "false", "--location", "project"], consumer);
  run("pnpm", ["add", "@efkit/file-storage", "@efkit/http", "@efkit/http-uws"], consumer);
  for (const [source, target] of [
    ["greeting-http-handler.mts", "presentation/handlers/greeting-http.handlers.ts"],
    ["hello-http-module.mts", "hello.module.ts"],
  ]) {
    await copyFile(join(examples, source), join(moduleDir, target));
  }
  await buildExample("first-http.mts");
  await verifyGreetingServer();
  const comparison = await readFile("src/content/docs/get-started/nestjs.mdx", "utf8");
  const comparisonBlocks = [...comparison.matchAll(/```ts\n([\s\S]*?)\n```/g)].map(
    (match) => match[1],
  );
  assert.equal(comparisonBlocks.length, 6, "Expected three NestJS and three Efkit code blocks");
  assert.match(comparisonBlocks[5], /port: 3000/);
  await writeFile(join(consumer, "src/greeting.module.ts"), comparisonBlocks[3]);
  await writeFile(join(consumer, "src/app.module.ts"), comparisonBlocks[4]);
  await writeFile(
    join(consumer, "src/main.ts"),
    comparisonBlocks[5].replace("port: 3000", "port: 0"),
  );
  run("pnpm", ["typecheck"], consumer);
  run("pnpm", ["build"], consumer);
  await verifyGreetingServer();
  await buildExample("provider-lifetimes.mts");
  const lifetimes = run(process.execPath, ["dist/index.js"], consumer);
  let position = -1;
  for (const expected of [
    "released request 1",
    "released request 2",
    "same request value: true",
    "next request id: 2",
    "distinct transient values: true",
    "released application",
  ]) {
    position = lifetimes.indexOf(expected, position + 1);
    assert.ok(position !== -1, `Missing or out-of-order lifetime output: ${expected}`);
  }
  await buildExample("dependency-injection.mts");
  assert.match(run(process.execPath, ["dist/index.js"], consumer), /Hello, Ada!/);
  const injectionGuide = await readFile("src/content/docs/guides/dependency-injection.mdx", "utf8");
  const scopeExample = [...injectionGuide.matchAll(/```ts\n([\s\S]*?)\n```/g)]
    .map((match) => match[1])
    .find(
      (block) => block.includes('lifetime: "request"') && block.includes('lifetime: "transient"'),
    );
  assert.ok(scopeExample, "Missing request and transient example");
  await writeFile(join(consumer, "src/main.ts"), scopeExample);
  run("pnpm", ["typecheck"], consumer);
  run("pnpm", ["build"], consumer);
  const scopes = run(process.execPath, ["dist/index.js"], consumer);
  assert.match(scopes, /sameRequest: true/);
  assert.match(scopes, /differentDrafts: true/);
  await buildExample("module-visibility.mts");
  const visibility = run(process.execPath, ["dist/index.js"], consumer);
  assert.match(visibility, /sibling access rejected/);
  assert.match(visibility, /direct import: available/);
  await buildExample("middleware-errors.mts");
  const middleware = run(process.execPath, ["dist/index.js"], consumer);
  assert.match(middleware, /result: hello!/);
  assert.ok(
    middleware.includes(
      "stages: first > second > handle > result > first > second > reported: failed work > caught: failed work",
    ),
  );
  if (firstRunOnly) {
    console.log("Verified packed CLI, HTTP, visibility, lifetime, middleware, and error examples.");
  } else {
    run("pnpm", ["add", "@efkit/apidocs"], consumer);
    for (const [entry, name] of [
      ["@efkit/apidocs", "UseDocumentsApi"],
      ["@efkit/apidocs/openapi", "UseOpenApi"],
      ["@efkit/apidocs/asyncapi", "UseAsyncApi"],
    ]) {
      run(
        process.execPath,
        ["--input-type=module", "-e", `import { ${name} } from "${entry}";`],
        consumer,
      );
    }
    const docsReadme = await readFile(join(root, "packages/apidocs/README.md"), "utf8");
    const [builtInDocs, customDocs] = [...docsReadme.matchAll(/```typescript\n([\s\S]*?)\n```/g)];
    assert.ok(builtInDocs && customDocs, "Missing documented API examples");
    await writeFile(
      join(consumer, "src/api-docs.ts"),
      `${builtInDocs[1]}\nexport { ApiModule };\n`,
    );
    await writeFile(
      join(consumer, "src/custom-docs.ts"),
      `${customDocs[1]}\nexport { CustomDocsModule };\n`,
    );
    await writeFile(
      join(consumer, "src/main.ts"),
      `import { NodeHttpServer, NodeRuntime } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { Module, UseModule } from "@efkit/core";
import { Effect } from "effect";
import { createServer } from "node:http";
import { ApiModule } from "./api-docs.js";
import { CustomDocsModule } from "./custom-docs.js";

@Module()
@UseModule(ApiModule)
@UseModule(CustomDocsModule)
class DocsApp {}

NodeRuntime.runMain(
  createApplication(DocsApp).pipe(
    Effect.provide(NodeHttpServer.layer(createServer, { host: "127.0.0.1", port: 0 })),
  ),
);
`,
    );
    run("pnpm", ["typecheck"], consumer);
    run("pnpm", ["build"], consumer);
    await verifyHttpServer(async (port) => {
      const get = (path) => fetch(`http://127.0.0.1:${port}${path}`);
      const readJson = async (path) => {
        const response = await get(path);
        assert.equal(response.status, 200, path);
        assert.match(response.headers.get("content-type") ?? "", /application\/json/);
        return response.json();
      };
      assert.equal(await (await get("/api/users")).text(), "ok");
      assert.equal((await get("/docs")).status, 404);
      assert.equal((await get("/api/docs/")).status, 404);
      const openapi = await readJson("/docs/");
      assert.deepEqual(Object.keys(openapi.paths), ["/api/users"]);
      assert.deepEqual(openapi.info, { title: "DocsApp", version: "1.0.0" });
      assert.deepEqual(openapi.servers, [{ url: "https://api.example.test" }]);
      assert.deepEqual(await readJson("/events/"), {
        asyncapi: "3.0.0",
        info: { title: "My events", version: "0.1.0" },
        channels: {},
        operations: {},
      });
      assert.deepEqual(await readJson("/custom/"), {
        info: { title: "Custom" },
        module: "CustomDocsModule",
      });
    });
    console.log("Verified packed OpenAPI, AsyncAPI, and custom documentation endpoints.");
    run("pnpm", ["add", "@efkit/cache"], consumer);
    await buildExample("cache.mts");
    const cache = run(process.execPath, ["dist/index.js"], consumer);
    assert.match(cache, /first: 1[\s\S]*cached: 1[\s\S]*after invalidation: 2/);
    run("pnpm", ["remove", "@efkit/cache"], consumer);
    run("pnpm", ["add", "@efkit/tasks"], consumer);
    await buildExample("tasks.mts");
    const tasks = run(process.execPath, ["dist/index.js"], consumer);
    assert.match(tasks, /handled: Hello, Ada!/);
    assert.match(tasks, /task accepted[\s\S]*task complete/);
    assert.match(tasks, /handled: Hello, Ada![\s\S]*task complete/);
    run("pnpm", ["remove", "@efkit/tasks"], consumer);
    run("pnpm", ["add", "@efkit/client", "@efkit/client-fetch"], consumer);
    await buildExample("outbound-client.mts");
    const client = run(process.execPath, ["dist/index.js"], consumer);
    assert.match(client, /Reply from https:\/\/example\.test\/greeting/);
    run("pnpm", ["add", "@efkit/messaging", "@efkit/messaging-ws"], consumer);
    const websocket = await readFile("src/content/docs/capabilities/websockets.md", "utf8");
    const websocketBlocks = [...websocket.matchAll(/```ts\n([\s\S]*?)\n```/g)].map(
      (match) => match[1],
    );
    assert.equal(websocketBlocks.length, 2);
    assert.match(websocketBlocks[1], /port: 3000/);
    await writeFile(join(consumer, "src/app.ts"), websocketBlocks[0]);
    await writeFile(
      join(consumer, "src/main.ts"),
      websocketBlocks[1].replace("port: 3000", "port: 0"),
    );
    run("pnpm", ["typecheck"], consumer);
    run("pnpm", ["build"], consumer);
    await verifyHttpServer(async (port) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
      try {
        const reply = await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("WebSocket reply timed out")), 5000);
          socket.addEventListener("open", () =>
            socket.send(JSON.stringify({ eventName: "echo", text: "Ada" })),
          );
          socket.addEventListener("message", (event) => {
            clearTimeout(timer);
            resolve(JSON.parse(event.data));
          });
          socket.addEventListener("error", () => {
            clearTimeout(timer);
            reject(new Error("WebSocket connection failed"));
          });
        });
        assert.deepEqual(reply, { echoed: { eventName: "echo", text: "Ada" } });
      } finally {
        socket.close();
      }
    });
    const httpGuide = await readFile("src/content/docs/capabilities/http.md", "utf8");
    const httpBlocks = [...httpGuide.matchAll(/```ts\n([\s\S]*?)\n```/g)].map((match) => match[1]);
    const upload = httpBlocks.find((block) => block.includes("class UploadModule"));
    const assets = httpBlocks.find((block) => block.includes("class AssetsModule"));
    const assetsHost = httpBlocks.find((block) => block.includes('from "./assets.module.js"'));
    assert.ok(upload && assets && assetsHost, "Missing documented upload or static-file examples");
    assert.match(assetsHost, /port: 3000/);
    await mkdir(join(consumer, "uploads"), { recursive: true });
    await writeFile(
      join(consumer, "src/app.ts"),
      `${upload}\nexport { UploadModule as AppModule };\n`,
    );
    run("pnpm", ["typecheck"], consumer);
    run("pnpm", ["build"], consumer);
    await verifyHttpServer(async (port) => {
      const png = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/l9sAAAAASUVORK5CYII=",
        "base64",
      );
      const form = new FormData();
      form.append("description", "avatar");
      form.append("file", new Blob([png], { type: "image/png" }), "photo.png");
      const response = await fetch(`http://127.0.0.1:${port}/upload`, {
        method: "POST",
        body: form,
      });
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { fields: { description: "avatar" }, count: 1 });
    });
    await mkdir(join(consumer, "public"), { recursive: true });
    await writeFile(join(consumer, "public/hello.txt"), "static example");
    await writeFile(join(consumer, "src/assets.module.ts"), assets);
    await writeFile(join(consumer, "src/main.ts"), assetsHost.replace("port: 3000", "port: 0"));
    run("pnpm", ["typecheck"], consumer);
    run("pnpm", ["build"], consumer);
    await verifyHttpServer(async (port) => {
      const response = await fetch(`http://127.0.0.1:${port}/assets/hello.txt`, {
        headers: { origin: "https://app.example.com" },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "static example");
      assert.equal(response.headers.get("access-control-allow-origin"), "https://app.example.com");
      assert.equal(response.headers.get("access-control-allow-credentials"), "true");
    });
    console.log(
      "Verified packed CLI, HTTP, visibility, lifetime, middleware, error, cache, task, client, WebSocket, upload, static, CORS, and cleanup examples.",
    );
  }
} finally {
  await rm(directory, { recursive: true, force: true });
}
