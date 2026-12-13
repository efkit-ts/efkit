import type { Class, Token } from "@efkit/core";
import type { EventContext, EventModuleOptions, EventHandler, HandlerClass } from "@efkit/events";
import type { ChangeSet } from "../services/change-set.js";
import type { ChangeTrackerService } from "../services/change-tracker.js";
import type { EventChangeSets } from "../services/event-change-sets.js";

/**
 * A change event: `createChangeEvent` ties a predicate to an entity class. The
 * event is raised when the predicate accepts the change set of an instance.
 */
export interface ChangeEvent<T = unknown> {
  /** What tells two events apart, whatever their names. */
  readonly id: symbol;
  /** The entity class's name. */
  readonly name: string;
  /** The class whose instances the event concerns. */
  readonly entity: Class<T>;
  /** Whether a change to an instance of `entity` raises the event. */
  predicate(change: ChangeSet<T>): boolean;
}

/**
 * What a `ChangeHandler` receives: the event that matched, its change set and the caller's notify context.
 *
 * @typeParam T - The tracked entity described by the change set.
 */
export interface ChangeContext<T, C = unknown> extends EventContext<ChangeSet<T>> {
  /** The event whose predicate accepted the change: which of the handler's events raised it. */
  readonly matched: ChangeEvent<T>;
  /** The change set that raised the event: the same value as `input`. */
  readonly change: ChangeSet<T>;
  /** The context the caller passed to `notify`. */
  readonly context: C;
}

/**
 * A handler of one or more change events. It runs once for each event that matched.
 *
 * @typeParam T - The entity type whose changes the handler receives.
 */
export interface ChangeHandler<T, C = unknown> extends EventHandler<ChangeContext<T, C>, void> {}

/** What a `CompositeChangeHandler` receives: the matched change sets and the caller's notify context. */
export interface CompositeChangeContext<C = unknown> extends EventContext<EventChangeSets> {
  /** The change set of each matched event: the same value as `input`. */
  readonly changes: EventChangeSets;
  /** The context the caller passed to `notify`. */
  readonly context: C;
}

/** A handler of `OnAllOf`. It runs once, when every one of its events matched in the same batch. */
export interface CompositeChangeHandler<C = unknown> extends EventHandler<
  CompositeChangeContext<C>,
  void
> {}

export interface UseChangeTrackerOptions extends Pick<
  EventModuleOptions,
  "middleware" | "errorHandlers"
> {
  /** The module's change handlers: each declares `OnChange` or `OnAllOf`. */
  readonly handlers: readonly HandlerClass[];
  /**
   * Binds these handlers' tracker to this token instead of the application's
   * `ChangeTrackerService`: it notifies these handlers only.
   */
  readonly tracker?: Token<ChangeTrackerService>;
}
