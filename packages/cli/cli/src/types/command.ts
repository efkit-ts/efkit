import type { ErrorHandlerOptions, EventContext, HandlerClass } from "@efkit/events";
import type { Schema } from "effect";
import type { CliInvocationOptions } from "../services/cli-invocation.js";

export interface CommandModel {
  readonly command: string;
}

export interface OptionalField<
  S extends Schema.ConstraintDecoder<unknown> = Schema.ConstraintDecoder<unknown>,
> {
  readonly kind: "optional";
  readonly schema: S;
}

export interface SwitchField {
  readonly kind: "switch";
}

export interface CommandFields {
  readonly [key: string]:
    | Schema.ConstraintDecoder<unknown>
    | OptionalField
    | SwitchField
    | CommandFields;
}

export type CommandPayload<Fields extends CommandFields> = {
  readonly [
    K in keyof Fields as Fields[K] extends OptionalField ? never : K
  ]: Fields[K] extends Schema.ConstraintDecoder<infer T>
    ? T
    : Fields[K] extends SwitchField
      ? boolean
      : Fields[K] extends CommandFields
        ? CommandPayload<Fields[K]>
        : never;
} & {
  readonly [
    K in keyof Fields as Fields[K] extends OptionalField ? K : never
  ]?: Fields[K] extends OptionalField<infer S> ? S["Type"] : never;
};

export interface CommandContext<P = unknown> extends EventContext<CommandModel, P> {
  readonly payload: P;
}

export interface CliInvocationContext extends EventContext<CliInvocationOptions> {}

export interface UseCliOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
}
