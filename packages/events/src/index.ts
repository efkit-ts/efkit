export { EventBus, EventBus as EventDispatcher } from "./services/event-bus.js";
export { EventModule } from "./event.module.js";
export { MessageLifecycle } from "./events/message-lifecycle.js";
export { On } from "./decorators/on.js";
export { eventMetadata } from "./metadata/metadata-keys.js";
export { eventName } from "./events/event-name.js";
export { eventRoutingKey } from "./events/event-routing-key.js";
export { patternGroup } from "./events/pattern-group.js";
export { parseEventPattern } from "./events/parse-event-pattern.js";
export { OnError } from "./decorators/on-error.js";
export { EventTimeoutError } from "./errors/event-timeout-error.js";
export { EventPriority } from "./events/event-priority.js";
export { OnStage } from "./decorators/on-stage.js";
export { UseEvents } from "./decorators/use-events.js";
export { UseMiddleware } from "./decorators/use-middleware.js";
export type {
  LifecycleStore as EventStore,
  LifecycleState as DispatchState,
} from "@efkit/core/contracts";
export type {
  EventContext,
  EventOptions,
  EventOrder,
  Route,
  EventDispatchOptions,
  EventKey,
  EventMatcher,
  EventPredicate,
  EventHandler,
  EventErrorContext,
  ErrorDispatchOptions,
  ErrorHandlerOptions,
  HandlerClass,
  EventLifecycle,
  EventMetadata,
  EventMiddleware,
  MiddlewareOptions,
  MiddlewareParameters,
  MiddlewareRegistration,
  EventModuleOptions,
  EventUse,
  MiddlewareEntry,
  AppMiddlewareEntry,
} from "./types/events.js";
export { Middleware } from "./decorators/middleware.js";
