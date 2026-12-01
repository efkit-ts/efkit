export { MessagingModule } from "./messaging.module.js";
export { UseMessaging } from "./decorators/use-messaging.js";
export { OnMessage } from "./decorators/on-message.js";
export { interceptMessagingClient } from "./services/intercept-messaging-client.js";
export { messagingClient } from "./services/messaging-client.js";
export { prepareMessageRouting } from "./events/prepare-message-routing.js";
export { MessagingMiddlewareId } from "./middleware/ids.js";
export { On } from "@effex/events";
export { JsonMessageCodec } from "./codecs/json.js";
export type {
  MessagingAdapterDefinition,
  UseMessagingOptions,
} from "./types/adapter-definition.js";
export type {
  MessageBytes,
  MessageHeaders,
  MessagingAdapter,
  MessagingConsumeContext,
  MessagingClient,
  MessagingCodec,
  MessagingDeliveryContext,
  MessagingErrorReporter,
  MessagingEventContext,
  MessagingEventHandler,
  MessagingModuleOptions,
  MessagingPublish,
  MessagingPublication,
  MessagingRecord,
} from "./types/messaging.js";
export { messagingDeclarations } from "./metadata/declarations.js";
export type { MessagingDeclaration } from "./metadata/declarations.js";
