import type { ModuleClass, ModuleGraph, ModuleUse } from "@efkit/core/contracts";
import type { MessagingModuleOptions } from "@efkit/messaging";
import { documentation } from "@efkit/core";
import { EventModule, eventName } from "@efkit/events";
import { MessagingModule, messagingDeclarations } from "@efkit/messaging";
import * as Schema from "effect/Schema";
import type { MessageDeclaration } from "./declarations.js";
import { schemaMetadata } from "../metadata/metadata-keys.js";

export function readMessageDeclarations(
  { modules, metadata, uses }: ModuleGraph,
  selected?: ModuleClass,
): readonly MessageDeclaration[] {
  const byOwner = Map.groupBy(
    uses.filter(
      (use): use is ModuleUse<MessagingModuleOptions> =>
        use.module === MessagingModule && !use.deferred,
    ),
    (use) => use.owner,
  );
  return Object.freeze(
    modules
      .filter((owner) => !selected || owner === selected)
      .flatMap((owner) => {
        const declared = metadata.get(messagingDeclarations, owner) ?? [];
        const known = new Set(declared.flatMap(({ handlers }) => handlers));
        const manual = new Set(
          (byOwner.get(owner) ?? [])
            .flatMap((use) => use.options?.handlers ?? [])
            .filter((handler) => !known.has(handler)),
        );
        return [...declared, { handlers: [...manual], channels: undefined }].flatMap(
          ({ handlers, channels }) =>
            handlers.flatMap((handler) => {
              const event = EventModule.getEvent(handler, metadata);
              if (!event) {
                return [];
              }
              const name = eventName(event);
              const model = metadata.get(schemaMetadata.payload, handler);
              const operation = metadata.get(documentation.operation, handler);
              return [
                Object.freeze({
                  ownerName: owner.name,
                  handlerName: handler.name,
                  name,
                  addresses: Object.freeze([...(channels ?? [name])]),
                  model: Schema.isSchema(model) ? model : Schema.Unknown,
                  summary: typeof operation?.summary === "string" ? operation.summary : undefined,
                  description:
                    typeof operation?.description === "string" ? operation.description : undefined,
                }),
              ];
            }),
        );
      }),
  );
}
