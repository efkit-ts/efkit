import type { ErrorHandlerOptions, EventContext, HandlerClass } from "@effex/events";
import type { Schema } from "effect";
import type { CliInvocationOptions } from "../services/cli-invocation.js";

export interface CommandModel {
  readonly command: string;
  readonly doc?: string;
}

export interface CommandFields {
  readonly [key: string]: Schema.ConstraintDecoder<unknown> | CommandFields;
}

export type CommandPayload<Fields extends CommandFields> = {
  readonly [K in keyof Fields]: Fields[K] extends Schema.ConstraintDecoder<infer T>
    ? T
    : Fields[K] extends CommandFields
      ? CommandPayload<Fields[K]>
      : never;
};

export interface CommandContext<P = unknown> extends EventContext<CommandModel, P> {
  readonly payload: P;
}

export interface CliInvocationContext extends EventContext<CliInvocationOptions> {}

export interface UseCliOptions extends ErrorHandlerOptions {
  readonly handlers: readonly HandlerClass[];
}
