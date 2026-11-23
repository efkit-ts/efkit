import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule, MessageLifecycle, UseMiddleware } from "@effex/events";
import { Schema } from "effect";
import type { MessagingModuleOptions } from "../types/messaging.js";
import { MessagingModule } from "../messaging.module.js";
import { MessagingEnvelope } from "../middleware/envelope.js";
import { MessagingMiddlewareId } from "../middleware/ids.js";

export function UseMessaging<T>(options: MessagingModuleOptions<T>) {
  if (options.envelope !== undefined && !Schema.isSchema(options.envelope)) {
    throw new TypeError("Messaging envelope must be an Effect schema");
  }
  const { handlers, errorHandlers, defaultErrorHandler } = options;
  return applyDecorators(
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
