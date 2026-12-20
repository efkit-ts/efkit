import type {
  ChangeEvent,
  ChangeSet,
  ChangeTrackerService,
  JsonPointer,
  PointerValue,
  Tracked,
} from "@efkit/change-tracker";
import type { Class, Token } from "@efkit/core";
import type { EventModuleOptions, HandlerClass } from "@efkit/events";
import type { Effect } from "effect";

/** The states a machine's field can hold: the value of its entity at the state field. */
export type StateOf<T, F extends JsonPointer<T>> = NonNullable<PointerValue<T, F>>;

/**
 * One command of a machine: where it starts, where it ends and what must hold.
 *
 * @typeParam T - The entity type inspected by the guard.
 * @typeParam State - The value type of the entity's state field.
 */
export interface Transition<T, State, Input = unknown> {
  /** The state, or one of the states, the command leaves. */
  readonly from: State | readonly State[];
  /** The state the command writes. */
  readonly to: State;
  /** A pure predicate of the entity and the command's input. It runs before the write. */
  guard?(entity: Readonly<T>, input: Input): boolean;
}

/** A machine's commands by name. */
export type TransitionTable<T extends object, F extends JsonPointer<T>> = Record<
  string,
  Transition<T, StateOf<T, F>, unknown>
>;

/** The parameters a command's guard takes after the entity: none, or the command's input. */
type GuardInput<Command> = Command extends {
  guard: (entity: never, ...input: infer Input) => boolean;
}
  ? Input
  : [];

/** What a dispatch passes after the copy: the input a guard reads, or nothing. */
type InputArgs<Command> = GuardInput<Command> extends [input: infer Input] ? [input: Input] : [];

/** A machine resolved with `serviceKey`: one dispatch path. */
export interface StateMachine<
  T extends object,
  F extends JsonPointer<T>,
  S extends TransitionTable<T, F>,
> {
  /**
   * Runs a command on a tracked copy: guard, write, notify. It fails before
   * any write when the state or the guard refuses, and resolves to the change
   * set its handlers received.
   */
  transition<K extends keyof S & string>(
    command: K,
    entity: Tracked<T>,
    ...input: InputArgs<S[K]>
  ): Effect.Effect<ChangeSet<T>, unknown>;
}

/** What a registration gives a machine when it builds it. */
export interface MachineBinding {
  /** The tracker that notifies this registration's handlers. */
  readonly tracker: ChangeTrackerService;
}

interface MachineFacts<T, StateField extends string> {
  readonly entity: Class<T>;
  readonly field: StateField;
  /** The event of each command, in declaration order. */
  readonly events: readonly ChangeEvent<unknown>[];
  /** Every `(from, to)` pair its commands declare. */
  readonly pairs: readonly (readonly [from: unknown, to: unknown])[];
}

/** What every definition exposes to a registration and to verification, whatever its entity and commands. */
export interface MachineToken extends MachineFacts<unknown, string> {
  /** Built with its registration's tracker. */
  new (binding: MachineBinding): unknown;
}

interface MachineOf<T extends object, F extends JsonPointer<T>, S extends TransitionTable<T, F>> {
  new (binding: MachineBinding): StateMachine<T, F, S>; // NOSONAR: constructor type is intentional
}

/** The event of each command, by its name. */
type CommandEvents<T, S> = { readonly [Command in keyof S & string]: ChangeEvent<T> };

/** What `defineStateMachine` returns: the token to resolve the machine with, and the event of each command. */
export type DefinedMachine<
  T extends object,
  F extends JsonPointer<T>,
  S extends TransitionTable<T, F>,
> = MachineOf<T, F, S> & MachineFacts<T, F & string> & CommandEvents<T, S>;

export interface UseStateMachineOptions extends Pick<EventModuleOptions, "errorHandlers"> {
  /** Handlers of the machine's events: each declares `OnChange` for one of them. Give them as plain options. */
  readonly handlers: readonly HandlerClass[];
  /**
   * Rejects, in this module's change handlers, a notified state-field change
   * that the machine's commands do not lead along, which a write past dispatch
   * produced. The registrations of a module share one check.
   */
  readonly verify?: boolean;
  readonly middleware?: EventModuleOptions["middleware"] | undefined;
}

export interface StateMachineModuleOptions {
  readonly machine: MachineToken;
  readonly tracker: Token<ChangeTrackerService>;
}
