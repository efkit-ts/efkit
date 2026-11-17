export { EventBus } from "./services/event-bus.js";
export { EventBus as EventDispatcher } from "./services/event-bus.js";
export { EventModule } from "./event.module.js";
export { On } from "./decorators/on.js";
export { OnStage } from "./decorators/on-stage.js";
export { UseMiddleware } from "./decorators/use-middleware.js";
export type { LifecycleStore as EventStore } from "@effex/core/contracts";
export type { LifecycleState as DispatchState } from "@effex/core/contracts";
export type {
  EventContext,
  EventDispatchOptions,
  EventKey,
  EventMatcher,
  EventPredicate,
  EventHandler,
  EventLifecycle,
  EventMetadata,
  EventMiddleware,
  MiddlewareOptions,
  MiddlewareParameters,
  MiddlewareRegistration,
  EventModuleOptions,
} from "./types/events.js";
export { Middleware } from "./decorators/middleware.js";
