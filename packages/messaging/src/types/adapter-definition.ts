import type { MessagingCodec } from "@effex/client";
import type { ModuleClass } from "@effex/core/contracts";
import type { AdapterDefinition } from "@effex/core/extension";
import type { MiddlewareEntry } from "@effex/events";
import type { Schema } from "effect";
import type { MessagingAdapter, MessagingModuleOptions } from "./messaging.js";

/**
 * A messaging adapter together with how it is provided: what `ws()`, `socketio()` and
 * `kafka()` return. `UseMessaging` registers the provider on the declaring module and
 * selects its token as the `adapter` option.
 */
export interface MessagingAdapterDefinition<
  A extends MessagingAdapter = MessagingAdapter,
> extends AdapterDefinition<A> {
  /** The addresses this transport listens on, for documentation. */
  readonly channels?: readonly string[];
  readonly codec?: MessagingCodec;
  readonly envelope?: Schema.Constraint;
  /** The middleware that applies the envelope, when the transport has its own. */
  readonly envelopeMiddleware?: MiddlewareEntry;
  /**
   * A transport that another module serves (WebSocket on HTTP) mounts itself on the declaring
   * module instead of being consumed by MessagingModule.
   */
  readonly mount?: (options: {
    readonly handlers: MessagingModuleOptions["handlers"];
  }) => (target: ModuleClass) => void;
}

/** `UseMessaging` options: an adapter token the module provides, or a definition a transport returns. */
export type UseMessagingOptions<T = unknown> = Omit<MessagingModuleOptions<T>, "adapter"> & {
  readonly adapter: MessagingModuleOptions["adapter"] | MessagingAdapterDefinition;
  /** Hooks to `MessageLifecycle` stages for these handlers, next to the envelope middleware. */
  readonly middleware?: readonly MiddlewareEntry[];
};
