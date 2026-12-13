import type { MessagingAdapter } from "@efkit/messaging";
import { NodeServices } from "@effect/platform-node";
import { createApplication } from "@efkit/app";
import { CliInvocation } from "@efkit/cli";
import { JsonMessageCodec } from "@efkit/client";
import { Module, createToken } from "@efkit/core";
import { metadata } from "@efkit/core/extension";
import { inspectModuleGraph } from "@efkit/core/runtime";
import { OnMessage, UseMessaging } from "@efkit/messaging";
import { Operation } from "@efkit/schema";
import { asyncApiGenerator } from "@efkit/schema/generators/documents";
import { Payload } from "@efkit/schema/messaging";
import { Effect, Schema } from "effect";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it, vi } from "vitest";
import { parse } from "yaml";
import { UseSchemaCli } from "../src/index.js";

it("filters AsyncAPI output by owner and writes YAML without acquiring an adapter", async () => {
  let acquisitions = 0;
  const Orders = createToken<MessagingAdapter>("schema-orders");
  @OnMessage("created")
  @Operation({ summary: "Order created", description: "A customer created an order." })
  @Payload(Schema.Struct({ name: Schema.String }))
  class Handler {
    handle() {}
  }
  @Module()
  @UseMessaging({
    adapter: {
      token: Orders,
      channels: ["orders"],
      codec: JsonMessageCodec,
      provider: {
        token: Orders,
        *use() {
          acquisitions++;
          return {
            client: undefined,
            publish: () => Effect.void,
            consume: () => Effect.succeed(Effect.never),
          };
        },
      },
    },
    handlers: [Handler],
  })
  class Root {}
  const graph = inspectModuleGraph(Root, metadata.fork());
  expect(asyncApiGenerator.generate(graph, Root)).toMatchObject([
    {
      kind: "document",
      path: "asyncapi",
      document: {
        channels: { "Root.orders": { address: "orders" } },
        operations: {
          "Root.orders.Handler": {
            action: "receive",
            summary: "Order created",
            description: "A customer created an order.",
          },
        },
      },
    },
  ]);
  const file = asyncApiGenerator.generate(graph, Root)[0];
  if (file?.kind !== "document") {
    throw new Error("Missing AsyncAPI document");
  }
  const out = await mkdtemp(join(tmpdir(), "efkit-asyncapi-"));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  @Module()
  @UseSchemaCli({ root: Root, out })
  class CliApp {}
  const run = (args: string[]) =>
    Effect.runPromise(
      createApplication(CliApp, { app: { logger: { level: "None" } } }).pipe(
        Effect.provideService(CliInvocation, { name: "test", version: "1.0.0", args }),
        Effect.provide(NodeServices.layer),
      ),
    );
  try {
    await run(["schema:generate", "--type=asyncapi", "--module=Root", "--format=yaml"]);
    const yaml = await readFile(join(out, "Root/asyncapi.yaml"), "utf8");
    expect(parse(yaml)).toEqual(file.document);
    await run(["schema:generate", "--type=asyncapi", "--module=Root"]);
    expect(parse(yaml)).toEqual(
      JSON.parse(await readFile(join(out, "Root/asyncapi.json"), "utf8")),
    );
    await expect(run(["schema:generate", "--type=openapi", "--module=Root"])).rejects.toThrow(
      "Root declares nothing that can produce openapi; it can generate: asyncapi",
    );
    expect(acquisitions).toBe(0);
  } finally {
    log.mockRestore();
    await rm(out, { recursive: true, force: true });
  }
});
