import { UseModule } from "@effex/core";
import { applyDecorators } from "@effex/core/extension";
import { EventModule } from "@effex/events";
import { MessagingModule } from "../messaging.module.js";
import type { MessagingModuleOptions } from "../types/messaging.js";

export function UseMessaging<T>(options: MessagingModuleOptions<T>) {
  return applyDecorators(
    UseModule(MessagingModule, options),
    UseModule(EventModule, { handlers: options.handlers }, { shared: true }),
  );
}
