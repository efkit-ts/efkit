export { MessagingModule } from "./messaging.module.js";
export { UseMessaging } from "./decorators/use-messaging.js";
export { OnMessage } from "./decorators/on-message.js";
export { prepareMessageRouting } from "./events/prepare-message-routing.js";
export { cloudEventRecord } from "./events/cloudevent-record.js";
export { On } from "@efkit/events";
export type {
  MessagingAdapterDefinition,
  UseMessagingOptions,
} from "./types/adapter-definition.js";
export type {
  MessagingAdapter,
  MessagingConsumeContext,
  MessagingDeliveryContext,
  MessagingErrorReporter,
  MessagingEventContext,
  MessagingEventHandler,
  MessagingModuleOptions,
  MessagingRecord,
} from "./types/messaging.js";
export { messagingDeclarations } from "./metadata/declarations.js";
export type { MessagingDeclaration } from "./metadata/declarations.js";
