import { UseLayer, UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule, MessageLifecycle } from "@effex/events";
import { Schema } from "effect";
import type {
  MessagingAdapterDefinition,
  UseMessagingOptions,
} from "../types/adapter-definition.js";
import type { MessagingCodec, MessagingModuleOptions } from "../types/messaging.js";
import { MessagingModule } from "../messaging.module.js";
import { messagingDeclarations } from "../metadata/declarations.js";
import { MessagingEnvelope } from "../middleware/envelope.js";
import { MessagingMiddlewareId } from "../middleware/ids.js";

const envelopeMiddleware = {
  middleware: MessagingEnvelope,
  id: MessagingMiddlewareId.envelope,
};

function isDefinition(adapter: unknown): adapter is MessagingAdapterDefinition {
  return (
    typeof adapter === "object" && adapter !== null && "provider" in adapter && "token" in adapter
  );
}

/**
 * Declares messaging on a module. `adapter` is a token the module provides, or the definition a
 * transport returns (`ws()`, `socketio()`, `kafkaConsumer()`), whose provider is registered here.
 */
export function UseMessaging<T>(options: UseMessagingOptions<T>) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Messaging handlers must be an array");
  }
  const { adapter, handlers, errorHandlers, defaultErrorHandler, middleware, ...rest } = options;
  const definition = isDefinition(adapter) ? adapter : undefined;
  const codec = (options.codec ?? definition?.codec) as MessagingCodec<T> | undefined;
  const envelope = options.envelope ?? definition?.envelope;
  if (envelope !== undefined && !Schema.isSchema(envelope)) {
    throw new TypeError("Messaging envelope must be an Effect schema");
  }
  const messaging = {
    ...rest,
    handlers,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    adapter: isDefinition(adapter) ? adapter.token : adapter,
    ...(codec && { codec }),
    ...(envelope && { envelope }),
  } as MessagingModuleOptions<T>;
  const events = {
    handlers,
    lifecycle: MessageLifecycle,
    ...(errorHandlers !== undefined && { errorHandlers }),
    ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
    ...(((middleware?.length ?? 0) > 0 || (envelope && !definition?.mount)) && {
      middleware: [
        ...(middleware ?? []),
        ...(envelope && !definition?.mount
          ? [definition?.envelopeMiddleware ?? envelopeMiddleware]
          : []),
      ],
    }),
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
      : UseModule(MessagingModule.configure(() => messaging)),
    UseModule(
      EventModule.configure(() => events),
      { shared: true },
    ),
  );
}
