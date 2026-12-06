import type { GrpcAdapterOptions } from "@efkit/rpc-grpc";
import { documentation } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { rpcDeclarations } from "@efkit/rpc";
import { GrpcAdapter } from "@efkit/rpc-grpc";
import { ConfigProvider, Effect } from "effect";
import { describe, expect, it } from "vitest";
import { createAppModule } from "../src/app.js";
import { grpc } from "../src/config/grpc.js";
import { SayHelloHandler } from "../src/modules/greeter/presentation/handlers/say-hello.handlers.js";

const read = (env: Record<string, unknown>) =>
  Effect.runPromise(grpc.parse(ConfigProvider.fromUnknown(env, { preserveEmptyStrings: true })));

describe("gRPC server settings", () => {
  it("defaults to port 50051", async () => {
    await expect(read({})).resolves.toEqual({ port: 50051 });
  });

  it("reads GRPC_PORT, including an ephemeral port 0", async () => {
    await expect(read({ GRPC_PORT: "50052" })).resolves.toEqual({ port: 50052 });
    await expect(read({ GRPC_PORT: "0" })).resolves.toMatchObject({ port: 0 });
    await expect(read({ GRPC_PORT: "65535" })).resolves.toMatchObject({ port: 65535 });
  });

  it.each(["", "abc", "-1", "70000", "50051.5"])(
    "rejects a malformed GRPC_PORT=%j",
    async (GRPC_PORT) => {
      await expect(read({ GRPC_PORT })).rejects.toThrow(/GRPC_PORT/);
    },
  );

  it("keeps the @UseGrpc registration on loopback and the decoded port", async () => {
    const root = createAppModule({ port: 50051 });
    const reader = metadata.fork();
    const graph = inspectModuleGraph(root, reader, [], { deferInjected: true });
    const greeter = graph.modules.find((module) => module.name === "GreeterModule");
    const registration = greeter && reader.get(rpcDeclarations, greeter)?.[0];

    expect(graph.root).toBe(root);
    expect(graph.uses.filter((use) => use.owner === root).map((use) => use.module)).toEqual([
      greeter,
    ]);
    expect(reader.get(documentation.operation, SayHelloHandler)?.summary).toBe(
      "Return a greeting.",
    );
    expect(registration).toMatchObject({
      handlers: [SayHelloHandler],
      definition: { protocol: "grpc" },
    });
    const provider = registration?.definition?.provider;
    if (provider === undefined || !("use" in provider)) {
      throw new Error("Missing gRPC adapter provider");
    }
    // The bind address is private to the adapter; reading it proves which port reached the listener options.
    const { value: adapter } = drive(provider.use as () => Generator<never, GrpcAdapter, unknown>);
    expect((adapter as unknown as { options: GrpcAdapterOptions }).options).toMatchObject({
      address: "127.0.0.1:50051",
    });
    expect(adapter).toBeInstanceOf(GrpcAdapter);
  });
});

/** Steps a provider's `use` generator, answering each yielded key from `values`, and returns both. */
function drive(
  run: () => Generator<unknown, unknown, unknown>,
  values: readonly unknown[] = [],
): { readonly keys: readonly unknown[]; readonly value: unknown } {
  const iterator = run();
  const keys: unknown[] = [];
  let step = iterator.next();
  while (!step.done) {
    const yielded = step.value as { known?: { value: unknown } };
    keys.push(yielded);
    // A `Lazy` handle with a known value is answered with it, as the factory driver does.
    step = iterator.next(yielded?.known ? yielded.known.value : values[keys.length - 1]);
  }
  return { keys, value: step.value };
}
