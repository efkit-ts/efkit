import * as JsonSchema from "effect/JsonSchema";
import type { MessageDeclaration } from "./declarations.js";
import { toJsonSchemas } from "../schemas/to-json-schemas.js";

function pointer(value: string) {
  return encodeURIComponent(value.replaceAll("~", "~0").replaceAll("/", "~1"));
}

export function generateAsyncApi(title: string, declarations: readonly MessageDeclaration[]) {
  const [first, ...rest] = declarations.map(({ model }) => model);
  if (!first) {
    return undefined;
  }
  const document = JsonSchema.toMultiDocumentOpenApi3_1(toJsonSchemas([first, ...rest]));
  const channels: Record<string, { address: string; messages: Record<string, unknown> }> = {};
  const operations: Record<string, unknown> = {};
  for (const [index, declaration] of declarations.entries()) {
    const { ownerName, handlerName, name, addresses, summary, description } = declaration;
    for (const address of addresses) {
      const id = `${ownerName}.${address}`;
      const channel = (channels[id] ??= { address, messages: {} });
      // Event names are declaration strings, including keys such as "__proto__".
      Object.defineProperty(channel.messages, name, {
        value: { name, payload: document.schemas[index]! },
        enumerable: true,
        configurable: true,
      });
      operations[`${id}.${handlerName}`] = {
        action: "receive",
        channel: { $ref: `#/channels/${pointer(id)}` },
        messages: [{ $ref: `#/channels/${pointer(id)}/messages/${pointer(name)}` }],
        ...(summary !== undefined && { summary }),
        ...(description !== undefined && { description }),
      };
    }
  }
  return {
    asyncapi: "3.0.0",
    info: { title, version: "1.0.0" },
    channels,
    operations,
    components: { schemas: document.definitions },
  };
}
