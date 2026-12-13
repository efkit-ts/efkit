import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, it } from "vitest";

it("serves a plain Effect application without any Efkit packages installed", async () => {
  const root = process.cwd();
  const directory = await mkdtemp(join(tmpdir(), "effect-uws-"));
  try {
    await mkdir(join(directory, "node_modules"));
    await writeFile(join(directory, "package.json"), '{"type":"module"}');
    await writeFile(
      join(directory, "tsdown.config.mjs"),
      `export default ${JSON.stringify({
        entry: [resolve(root, "packages/http/http-uws/src/index.ts")],
        outDir: join(directory, "dist"),
        deps: { neverBundle: true },
        fixedExtension: false,
        clean: false,
      })}`,
    );
    for (const name of ["effect", "uWebSockets.js"]) {
      await symlink(
        await realpath(resolve(root, "packages/http/http-uws/node_modules", name)),
        join(directory, "node_modules", name),
        "dir",
      );
    }
    execFileSync(
      process.execPath,
      [
        resolve(root, "node_modules/tsdown/dist/run.mjs"),
        "--config",
        join(directory, "tsdown.config.mjs"),
        "--config-loader",
        "native",
      ],
      { cwd: root, stdio: "pipe" },
    );
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        `
import { Context, Effect, Layer } from "effect";
import { HttpServer, HttpServerResponse } from "effect/http";
import { layer } from "./dist/index.js";
await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
  const services = yield* Layer.build(layer({ port: 0 }));
  const server = Context.get(services, HttpServer.HttpServer);
  yield* server.serve(Effect.succeed(HttpServerResponse.text("standalone")));
  const response = yield* Effect.promise(() => fetch(HttpServer.formatAddress(server.address)));
  if ((yield* Effect.promise(() => response.text())) !== "standalone") {
    throw new Error("Unexpected response");
  }
})));
`,
      ],
      { cwd: directory, stdio: "pipe" },
    );
    const manifest = JSON.parse(
      await readFile(resolve(root, "packages/http/http-uws/package.json"), "utf8"),
    ) as {
      dependencies: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    expect(Object.keys(manifest.dependencies).filter((name) => name.startsWith("@efkit/"))).toEqual(
      [],
    );
    expect(
      Object.keys(manifest.peerDependencies ?? {}).filter((name) => name.startsWith("@efkit/")),
    ).toEqual([]);
    expect(
      Object.keys(manifest.devDependencies ?? {}).filter((name) => name.startsWith("@efkit/")),
    ).toEqual([]);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}, 30_000);
