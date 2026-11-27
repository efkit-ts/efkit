import { UseModule } from "@effex/core";
import { applyDecorators, metadata } from "@effex/core/extension";
import { EventModule, MessageLifecycle, UseMiddleware } from "@effex/events";
import { Schema } from "effect";
import type { MessagingModuleOptions } from "../types/messaging.js";
import type { MessagingServerOptions } from "../types/server.js";
import { MessagingModule } from "../messaging.module.js";
import { messagingDeclarations } from "../metadata/declarations.js";
import { MessagingEnvelope } from "../middleware/envelope.js";
import { MessagingMiddlewareId } from "../middleware/ids.js";

export function UseMessaging(options: MessagingServerOptions): ReturnType<typeof applyDecorators>;
export function UseMessaging<T>(
  options: MessagingModuleOptions<T>,
): ReturnType<typeof applyDecorators>;
export function UseMessaging<T>(options: MessagingModuleOptions<T> | MessagingServerOptions) {
  if (!options || !Array.isArray(options.handlers)) {
    throw new TypeError("Messaging handlers must be an array");
  }
  if ("server" in options) {
    const { server, handlers, errorHandlers, defaultErrorHandler } = options;
    if (!server || (!("mount" in server) && typeof server.acquire !== "function")) {
      throw new TypeError("Messaging requires a consumer server definition");
    }
    if (
      !("mount" in server) &&
      (typeof server.codec?.encode !== "function" || typeof server.codec.decode !== "function")
    ) {
      throw new TypeError("Messaging codec must provide encode and decode");
    }
    if (
      !("mount" in server) &&
      server.envelope !== undefined &&
      !Schema.isSchema(server.envelope)
    ) {
      throw new TypeError("Messaging envelope must be an Effect schema");
    }
    return applyDecorators(
      (target) => {
        metadata.add(messagingDeclarations, target, options);
      },
      "mount" in server ? server.mount(options) : UseModule(MessagingModule, options),
      UseModule(
        EventModule,
        {
          handlers,
          lifecycle: MessageLifecycle,
          ...(errorHandlers !== undefined && { errorHandlers }),
          ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
        },
        { shared: true },
      ),
      (target) => {
        if (
          !("mount" in server) &&
          server.envelope &&
          !EventModule.getMiddleware(target).some(
            ({ middleware }) => middleware === MessagingEnvelope,
          )
        ) {
          UseMiddleware(MessagingEnvelope, undefined, { id: MessagingMiddlewareId.envelope })(
            target,
          );
        }
      },
    );
  }
  if (options.envelope !== undefined && !Schema.isSchema(options.envelope)) {
    throw new TypeError("Messaging envelope must be an Effect schema");
  }
  const { handlers, errorHandlers, defaultErrorHandler } = options;
  return applyDecorators(
    (target) => {
      metadata.add(messagingDeclarations, target, options as MessagingModuleOptions);
    },
    UseModule(MessagingModule, options),
    UseModule(
      EventModule,
      {
        handlers,
        lifecycle: MessageLifecycle,
        ...(errorHandlers !== undefined && { errorHandlers }),
        ...(defaultErrorHandler !== undefined && { defaultErrorHandler }),
      },
      { shared: true },
    ),
    (target) => {
      if (
        options.envelope &&
        !EventModule.getMiddleware(target).some(
          ({ middleware }) => middleware === MessagingEnvelope,
        )
      ) {
        UseMiddleware(MessagingEnvelope, undefined, { id: MessagingMiddlewareId.envelope })(target);
      }
    },
  );
}
