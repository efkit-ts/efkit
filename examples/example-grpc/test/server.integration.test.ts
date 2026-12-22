import type { GrpcObject, ServiceClientConstructor, ServiceError } from "@grpc/grpc-js";
import { credentials, loadPackageDefinition } from "@grpc/grpc-js";
import { loadSync } from "@grpc/proto-loader";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

function asGrpcObject(value: unknown): GrpcObject {
  if (typeof value !== "object" || value === null) {
    throw new Error("The gRPC package definition has an invalid namespace");
  }
  return value;
}

function asServiceClientConstructor(value: unknown): ServiceClientConstructor {
  if (typeof value !== "function") {
    throw new Error("The gRPC package definition has no Greeter service");
  }
  return value;
}

const example = fileURLToPath(new URL("../", import.meta.url));
// Bun applies the workspace root's `paths`, which map `@efkit/*` to source, to built files too;
// the example's own tsconfig keeps it on the built packages, as an installed application is.
const runtimeEnv = { BUN_OPTIONS: "--tsconfig-override tsconfig.json" };

describe("gRPC example", () => {
  it("starts from its built output and serves a unary call", async () => {
    const child = spawn(process.execPath, ["dist/index.js"], {
      cwd: example,
      env: { ...process.env, ...runtimeEnv, GRPC_PORT: "0", NO_COLOR: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk: Buffer) => {
      output += String(chunk);
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += String(chunk);
    });

    let client: InstanceType<ServiceClientConstructor> | undefined;
    let startupTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      let listening = false;
      const port = await Promise.race([
        new Promise<number>((resolve, reject) => {
          const lines = createInterface({ input: child.stdout });
          lines.on("line", (line) => {
            if (line.includes("gRPC server listening")) {
              listening = true;
            }
            const port = listening && /port:\s*(\d+)/.exec(line)?.[1];
            if (port !== undefined && port !== "0") {
              resolve(Number(port));
              lines.close();
            }
          });
          child.once("error", reject);
          child.once("exit", (code, signal) =>
            reject(new Error(`gRPC example exited (${code ?? signal}):\n${output}`)),
          );
        }),
        new Promise<never>((_, reject) => {
          startupTimer = setTimeout(
            () => reject(new Error(`gRPC example did not start:\n${output}`)),
            10_000,
          );
        }),
      ]).finally(() => clearTimeout(startupTimer));
      const definition = loadPackageDefinition(
        loadSync(fileURLToPath(new URL("./greeter.proto", import.meta.url))),
      );
      const version = asGrpcObject(asGrpcObject(definition["greeter"])["v1"]);
      const Greeter = asServiceClientConstructor(version["Greeter"]);
      const grpcClient = new Greeter(`127.0.0.1:${port}`, credentials.createInsecure());
      client = grpcClient;
      const reply = await new Promise<{ readonly greeting: string }>((resolve, reject) => {
        grpcClient.sayHello(
          { name: "Ada" },
          { deadline: new Date(Date.now() + 3000) },
          (error: ServiceError | null, value: { readonly greeting: string }) =>
            error ? reject(error) : resolve(value),
        );
      });
      expect(reply).toEqual({ greeting: "Hello, Ada!" });
    } finally {
      client?.close();
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGINT");
        await once(child, "exit");
      }
    }
  });
});
