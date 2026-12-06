import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import { messagingDeclarations } from "@efkit/messaging";
import { schemaMetadata, toJsonSchemas } from "@efkit/schema";
import { JsonSchema, Schema } from "effect";
import type { SchemaGenerator } from "../types/generator.js";

function pointer(value: string) {
  return encodeURIComponent(value.replaceAll("~", "~0").replaceAll("/", "~1"));
}

export const asyncApiGenerator: SchemaGenerator = {
  type: "asyncapi",
  generate(graph, selected) {
    const declarations = graph.modules
      .filter((owner) => !selected || owner === selected)
      .flatMap((owner) =>
        (graph.metadata.get(messagingDeclarations, owner) ?? []).flatMap((options) =>
          options.handlers.flatMap((handler) => {
            const event = EventModule.getEvent(handler, graph.metadata);
            if (!event) {
              return [];
            }
            const name = eventName(event);
            const model = graph.metadata.get(schemaMetadata.payload, handler);
            const operation = graph.metadata.get(documentation.operation, handler);
            return [
              {
                owner,
                handler,
                name,
                addresses: options.channels ?? [name],
                model: Schema.isSchema(model) ? model : Schema.Unknown,
                summary: typeof operation?.summary === "string" ? operation.summary : undefined,
                description:
                  typeof operation?.description === "string" ? operation.description : undefined,
              },
            ];
          }),
        ),
      );
    if (declarations.length === 0) {
      return [];
    }
    const [first, ...rest] = declarations.map(({ model }) => model);
    const document = JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first!, ...rest]));
    const channels: Record<string, { address: string; messages: Record<string, unknown> }> = {};
    const operations: Record<string, unknown> = {};
    for (const [
      index,
      { owner, handler, name, addresses, summary, description },
    ] of declarations.entries()) {
      for (const address of addresses) {
        const id = `${owner.name}.${address}`;
        const channel = (channels[id] ??= { address, messages: {} });
        channel.messages[name] = { name, payload: document.schemas[index]! };
        operations[`${id}.${handler.name}`] = {
          action: "receive",
          channel: { $ref: `#/channels/${pointer(id)}` },
          messages: [{ $ref: `#/channels/${pointer(id)}/messages/${pointer(name)}` }],
          ...(summary !== undefined && { summary }),
          ...(description !== undefined && { description }),
        };
      }
    }
    return [
      {
        kind: "document",
        path: "asyncapi",
        document: {
          asyncapi: "3.0.0",
          info: { title: graph.root.name, version: "1.0.0" },
          channels,
          operations,
          components: { schemas: document.definitions },
        },
      },
    ];
  },
};
