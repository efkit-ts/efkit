import type { ModuleClass, ModuleOptions } from "@effex/core/contracts";
import { metadata } from "@effex/core/extension";
import { createModuleRuntime } from "@effex/core/runtime";
import { EventModule, eventName } from "@effex/events";
import { messagingDeclarations } from "@effex/messaging";
import { JsonSchema, Schema } from "effect";
import { schemaMetadata } from "../../metadata/metadata-keys.js";
import { toJsonSchemas } from "../../schemas/to-json-schemas.js";

function pointer(value: string) {
  return encodeURIComponent(value.replaceAll("~", "~0").replaceAll("/", "~1"));
}

/** Read declarations only. No connections, listeners or documentation UI are acquired. */
export function getAsyncAPI<M extends ModuleClass>(root: M, ...configuration: ModuleOptions<M>) {
  const { graph } = createModuleRuntime().composer.compose(root, metadata.fork(), configuration);
  const declarations = graph.modules.flatMap((owner) =>
    (graph.metadata.get(messagingDeclarations, owner) ?? []).flatMap((options) =>
      options.handlers.flatMap((handler) => {
        const event = EventModule.getEvent(handler, graph.metadata);
        if (!event) {
          return [];
        }
        const name = eventName(event);
        const model = graph.metadata.get(schemaMetadata.payload, handler);
        return [
          {
            owner,
            handler,
            name,
            addresses: ("server" in options ? options.server.channels : undefined) ?? [name],
            model: Schema.isSchema(model) ? model : Schema.Unknown,
          },
        ];
      }),
    ),
  );
  const [first, ...rest] = declarations.map(({ model }) => model);
  const document = first
    ? JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]))
    : { schemas: [], definitions: {} };
  const channels: Record<string, { address: string; messages: Record<string, unknown> }> = {};
  const operations: Record<string, unknown> = {};
  for (const [index, { owner, handler, name, addresses }] of declarations.entries()) {
    for (const address of addresses) {
      const id = `${owner.name}.${address}`;
      const channel = (channels[id] ??= { address, messages: {} });
      channel.messages[name] = { name, payload: document.schemas[index]! };
      operations[`${id}.${handler.name}`] = {
        action: "receive",
        channel: { $ref: `#/channels/${pointer(id)}` },
        messages: [{ $ref: `#/channels/${pointer(id)}/messages/${pointer(name)}` }],
      };
    }
  }
  return {
    asyncapi: "3.0.0",
    info: { title: root.name, version: "1.0.0" },
    channels,
    operations,
    components: { schemas: document.definitions },
  };
}
