import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = await mkdtemp(join(tmpdir(), "efkit-docs-nest-"));

function run(command, args) {
  try {
    return execFileSync(command, args, {
      cwd: directory,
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

try {
  const document = await readFile("src/content/docs/get-started/nestjs.mdx", "utf8");
  const examples = [...document.matchAll(/```ts\n([\s\S]*?)\n```/g)].map((match) => match[1]);
  assert.equal(examples.length, 6, "Expected three NestJS and three Efkit code blocks");
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({
      private: true,
      type: "module",
      dependencies: {
        "@nestjs/common": "12.6.3",
        "@nestjs/core": "12.6.3",
        "@nestjs/platform-express": "12.6.3",
        "class-transformer": "0.5.1",
        "class-validator": "0.15.1",
        "reflect-metadata": "0.2.2",
        rxjs: "7.8.2",
      },
      devDependencies: { "@types/node": "24.10.1", typescript: "5.9.3" },
    }),
  );
  await writeFile(
    join(directory, "tsconfig.json"),
    JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        experimentalDecorators: true,
        emitDecoratorMetadata: true,
        skipLibCheck: true,
        outDir: "dist",
      },
      include: ["*.ts"],
    }),
  );
  await writeFile(join(directory, "greeting.module.ts"), examples[0]);
  await writeFile(join(directory, "app.module.ts"), examples[1]);
  await writeFile(join(directory, "main.ts"), examples[2]);
  await writeFile(
    join(directory, "verify.ts"),
    `import "reflect-metadata";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
const app = await NestFactory.create(AppModule, { logger: false });
try {
  await app.listen(0, "127.0.0.1");
  const server: Server = app.getHttpServer();
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing HTTP address");
  const url = \`http://127.0.0.1:\${address.port}/greeting\`;
  const request = (body: { name?: string | number }) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const response = await request({ name: "Ada" });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { message: "Hello, Ada!" });
  for (const body of [{}, { name: "" }, { name: 42 }]) {
    assert.equal((await request(body)).status, 400, JSON.stringify(body));
  }
} finally {
  await app.close();
}
`,
  );
  run("pnpm", ["install", "--ignore-scripts"]);
  run("pnpm", ["exec", "tsc", "-p", "tsconfig.json"]);
  run(process.execPath, ["dist/verify.js"]);
  console.log("Verified the documented NestJS greeting and request-body validation.");
} finally {
  await rm(directory, { recursive: true, force: true });
}
