import type { ChangeEvent, JsonPointer } from "@efkit/change-tracker";
import type { Class } from "@efkit/core";
import { createChangeEvent } from "@efkit/change-tracker";
import { Equal } from "effect";
import type { Transition, TransitionTable } from "../types/state-machine.js";

/** The JSON Pointer queries a compiled predicate and a verification make with a path known at run time only. */
export interface ChangeQuery {
  has(path: string): boolean;
  transition(path: string, from: unknown, to: unknown): boolean;
}

/** One command as a dispatch runs it. */
interface CompiledTransition {
  readonly from: readonly unknown[];
  readonly to: unknown;
  readonly guard: ((entity: never, input: never) => boolean) | undefined;
  readonly event: ChangeEvent<unknown>;
}

/** A definition as a dispatch, a registration and a verification read it. */
export interface CompiledMachine {
  /** The entity class's name. */
  readonly name: string;
  readonly field: string;
  readonly commands: ReadonlyMap<string, CompiledTransition>;
  readonly events: readonly ChangeEvent<unknown>[];
  readonly pairs: readonly (readonly [from: unknown, to: unknown])[];
}

const pointer = /^\/(?:[^~]|~[01])*$/;

/** Checks a definition and derives from it what every dispatch and verification needs. */
export function compileTransitions<
  T extends object,
  F extends JsonPointer<T>,
  S extends TransitionTable<T, F>,
>(entity: Class<T>, field: F, transitions: S): CompiledMachine {
  if (typeof entity !== "function") {
    throw new TypeError("defineStateMachine expects an entity class");
  }
  if (typeof field !== "string" || field === "/" || !pointer.test(field)) {
    throw new TypeError(
      `defineStateMachine expects a JSON Pointer naming the state field: ${String(field)}`,
    );
  }
  if (transitions === null || typeof transitions !== "object" || Array.isArray(transitions)) {
    throw new TypeError("defineStateMachine expects an object of commands");
  }
  const commands = new Map<string, CompiledTransition>();
  const events: ChangeEvent<unknown>[] = [];
  const pairs: (readonly [unknown, unknown])[] = [];
  for (const [command, spec] of Object.entries(transitions) as [string, Transition<T, unknown>][]) {
    if (spec === null || typeof spec !== "object") {
      throw new TypeError(`Command ${command} must state "from" and "to"`);
    }
    const from = Array.isArray(spec.from) ? spec.from : [spec.from];
    if (command === "" || from.length === 0 || from.some((state) => state === undefined)) {
      throw new TypeError(`Command ${command} must leave at least one state`);
    }
    if (spec.to === undefined) {
      throw new TypeError(`Command ${command} must state the state it writes`);
    }
    if (from.some((state) => Equal.equals(state, spec.to))) {
      throw new TypeError(
        `Command ${command} cannot write the state it leaves: no change would be notified`,
      );
    }
    if (spec.guard !== undefined && typeof spec.guard !== "function") {
      throw new TypeError(`The guard of command ${command} must be a function`);
    }
    const query = (change: unknown) => change as ChangeQuery;
    const guard = Reflect.get(spec, "guard") as
      | ((entity: never, input: never) => boolean)
      | undefined;
    const compiled: CompiledTransition = {
      from,
      to: spec.to,
      guard,
      event: createChangeEvent<object>(entity as Class<object>, (change) =>
        from.some((state) => query(change).transition(field, state, spec.to)),
      ),
    };
    commands.set(command, compiled);
    events.push(compiled.event);
    for (const state of from) {
      pairs.push([state, spec.to]);
    }
  }
  if (commands.size === 0) {
    throw new TypeError("defineStateMachine expects at least one command");
  }
  return { name: entity.name, field, commands, events, pairs };
}
