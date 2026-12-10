import type { MessagingCodec } from "@efkit/client";
import { UseLayer, UseModule } from "@efkit/core";
import { applyDecorators, metadata } from "@efkit/core/extension";
import { EventModule, MessageLifecycle } from "@efkit/events";
import type {
  MessagingAdapterDefinition,
  UseMessagingOptions,
} from "../types/adapter-definition.js";
import type { MessagingModuleOptions } from "../types/messaging.js";
import { MessagingModule } from "../messaging.module.js";
import { messagingDeclarations } from "../metadata/declarations.js";

function isDefinition(adapter: unknown): adapter is MessagingAdapterDefinition {
  return (
    typeof adapter === "object" && adapter !== null && "provider" in adapter && "token" in adapter
  );
}

/**
 * Declares messaging on a module. `adapter` is a token the module provides, or the definition a
 * transport returns (`ws()`, `socketio()`, `kafka()`), whose provider is registered here.
 * Messages are CloudEvents 1.0 envelopes: `type` selects the handler and `data` is the payload.
 */
export function UseMessaging<T>(options: UseMessagingOptions<T>) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Messaging handlers must be an array");
  }
  const { adapter, handlers, errorHandlers, middleware, ...rest } = options;
  const definition = isDefinition(adapter) ? adapter : undefined;
  const codec = (options.codec ?? definition?.codec) as MessagingCodec<T> | undefined;
  const messaging = {
    ...rest,
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    adapter: isDefinition(adapter) ? adapter.token : adapter,
    ...(codec && { codec }),
  } as MessagingModuleOptions<T>;
  const events = {
    handlers,
    lifecycle: MessageLifecycle,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...((middleware?.length ?? 0) > 0 && { middleware: [...middleware!] }),
  };
  return applyDecorators(
    (target) => {
      metadata.add(messagingDeclarations, target, {
        handlers,
        ...(definition?.channels && { channels: definition.channels }),
      });
    },
    ...(definition ? [UseLayer(definition.provider)] : []),
    definition?.mount
      ? definition.mount({ handlers })
      : UseModule(MessagingModule.configure(messaging)),
    UseModule(EventModule.configure(events), { shared: true }),
  );
}
