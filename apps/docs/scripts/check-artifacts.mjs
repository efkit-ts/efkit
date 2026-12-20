import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const root = resolve("../..");
const write = process.argv.includes("--write");
if (process.argv.slice(2).some((argument) => argument !== "--write")) {
  throw new Error("Unknown artifact-check option");
}
const directory = await mkdtemp(join(tmpdir(), "efkit-docs-artifacts-"));

try {
  for (const [example, type] of [
    ["example-grpc", "proto"],
    ["example-protocols", "openapi"],
    ["example-protocols", "openrpc"],
  ]) {
    const result = spawnSync(
      process.execPath,
      [
        join(root, "examples", example, "dist/cli.js"),
        "schema:generate",
        "--type",
        type,
        "--module",
        "all",
      ],
      { cwd: directory, encoding: "utf8", maxBuffer: 20 * 1024 * 1024 },
    );
    if (result.error) {
      throw result.error;
    }
    if (result.status !== 0 || /warning:.*skipped/i.test(result.stdout + result.stderr)) {
      process.stderr.write(result.stdout);
      process.stderr.write(result.stderr);
      throw new Error(`${example} schema generation failed or skipped registrations`);
    }
  }
  const proto = await readFile(join(directory, "schemas/all/greeter.v1.proto"), "utf8");
  assert.match(proto, /package greeter\.v1;/);
  assert.match(
    proto,
    /rpc SayHello\(\.greeter\.v1\.HelloRequest\) returns \(\.greeter\.v1\.HelloReply\)/,
  );
  const trpc = JSON.parse(await readFile(join(directory, "schemas/all/trpc.openapi.json"), "utf8"));
  assert.equal(trpc.openapi, "3.1.0");
  assert.equal(trpc.paths["/hello"].get.operationId, "hello");
  const jsonrpc = JSON.parse(
    await readFile(join(directory, "schemas/all/jsonrpc.openrpc.json"), "utf8"),
  );
  assert.equal(jsonrpc.openrpc, "1.3.2");
  assert.deepEqual(
    jsonrpc.methods.map((method) => [method.name, method.paramStructure]),
    [["hello", "by-name"]],
  );
  const artifacts = [
    {
      path: "greeter.md",
      title: "gRPC greeter protocol",
      language: "proto",
      content: proto,
    },
    {
      path: "trpc.md",
      title: "tRPC OpenAPI description",
      language: "json",
      content: await readFile(join(directory, "schemas/all/trpc.openapi.json"), "utf8"),
    },
    {
      path: "jsonrpc.md",
      title: "JSON-RPC OpenRPC description",
      language: "json",
      content: await readFile(join(directory, "schemas/all/jsonrpc.openrpc.json"), "utf8"),
    },
  ];
  const output = resolve("src/content/docs/artifacts");
  if (write) {
    await mkdir(output, { recursive: true });
  }
  await Promise.all(
    artifacts.map(async (artifact) => {
      const runs = artifact.content.match(/`{3,}/g) ?? [];
      const fence = "`".repeat(Math.max(3, ...runs.map((run) => run.length + 1)));
      const page = `---
title: ${artifact.title}
---

Generated from the development workspace. See [schema generation](/extensions/schema-generation/).

${fence}${artifact.language}
${artifact.content.trimEnd()}
${fence}
`;
      const target = join(output, artifact.path);
      if (write) {
        await writeFile(target, page);
      } else {
        assert.equal(await readFile(target, "utf8"), page, `${artifact.title} is out of date`);
      }
    }),
  );
  console.log(
    "Verified generated gRPC, tRPC and JSON-RPC artifacts with no skipped registrations.",
  );
} finally {
  await rm(directory, { recursive: true, force: true });
}
