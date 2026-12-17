import type { Schema } from "effect";

/**
 * A server action as both sides know it: a unique name, the Schema of what it takes and, when it
 * answers with a value, the Schema of that. The browser calls it by this definition
 * (`useServerAction`); the server's handler, marked `@Action(definition)`, runs it.
 */
export interface ActionDefinition<
  Name extends string = string,
  Input extends Schema.Constraint = Schema.Constraint,
  Output extends Schema.Constraint = Schema.Constraint,
> {
  readonly name: Name;
  readonly input: Input;
  readonly output?: Output;
}

/** Defines server actions. */
export const ServerAction = {
  make<
    const Name extends string,
    Input extends Schema.Constraint,
    Output extends Schema.Constraint = Schema.Constraint,
  >(
    name: Name,
    fields: { readonly input: Input; readonly output?: Output },
  ): ActionDefinition<Name, Input, Output> {
    if (typeof name !== "string" || !/^[\w.-]+$/.test(name)) {
      throw new TypeError("A server action's name is letters, digits, `_`, `.` and `-`");
    }
    return Object.freeze({ name, ...fields });
  },
};
