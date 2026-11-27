export { MessagingModule } from "./messaging.module.js";
export { UseMessaging } from "./decorators/use-messaging.js";
export { OnMessage } from "./decorators/on-message.js";
export { prepareMessageRouting } from "./events/prepare-message-routing.js";
export { MessagingMiddlewareId } from "./middleware/ids.js";
export { On } from "@effex/events";
export { JsonMessageCodec } from "./codecs/json.js";
export type {
  MessagingConsumer,
  ConsumerServerDefinition,
  MountedMessagingServerDefinition,
  MessagingServerDefinition,
  MessagingServerOptions,
} from "./types/server.js";
export type {
  MessageBytes,
  MessageHeaders,
  MessagingAdapter,
  MessagingClient,
  MessagingCodec,
  MessagingDeliveryContext,
  MessagingErrorReporter,
  MessagingEventContext,
  MessagingEventHandler,
  MessagingModuleOptions,
  MessagingPublication,
  MessagingRecord,
} from "./types/messaging.js";
export { messagingDeclarations } from "./metadata/declarations.js";
