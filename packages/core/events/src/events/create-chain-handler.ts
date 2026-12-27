import type { ServiceClass } from "@efkit/core/contracts";
import type { InvocationValue } from "@efkit/core/runtime";
import { methodDependency } from "@efkit/core/extension";
import { invoke } from "@efkit/core/runtime";
import * as Effect from "effect/Effect";
import type { EventContext } from "../types/events.js";

type Step = ServiceClass<{ handle(input: never): unknown }>;
type StepParameters<S extends Step> = Parameters<InstanceType<S>["handle"]>;
type StepInput<S extends Step> = S extends Step
  ? StepParameters<S> extends []
    ? unknown
    : StepParameters<S>[0]
  : never;
type StepOutput<S extends Step> = InvocationValue<ReturnType<InstanceType<S>["handle"]>>;
type IsAny<T> = 0 extends 1 & T ? true : false;
type LastStep<S extends readonly Step[]> = S extends readonly [...infer _, infer Last extends Step]
  ? Last
  : never;

type CanStart<Input> =
  EventContext<unknown> extends Input
    ? true
    : [Extract<Input, EventContext<unknown>>] extends [never]
      ? false
      : true;

type RejectingSteps<S extends Step, Value> = S extends Step
  ? [Value] extends [StepInput<S>]
    ? never
    : S
  : never;

type CheckedStep<S extends Step, Previous extends Step | undefined> =
  IsAny<StepInput<S> | StepOutput<S>> extends true
    ? never
    : [Previous] extends [Step]
      ? [RejectingSteps<S, StepOutput<Previous>>] extends [never]
        ? S
        : never
      : CanStart<StepInput<S>> extends true
        ? [RejectingSteps<S, EventContext<unknown> & StepInput<S>>] extends [never]
          ? S
          : never
        : never;

type CheckedSteps<
  S extends readonly Step[],
  Previous extends Step | undefined = undefined,
> = S extends readonly [infer First extends Step, ...infer Rest extends Step[]]
  ? readonly [CheckedStep<First, Previous>, ...CheckedSteps<Rest, First>]
  : S;

type ChainHandlerClass<S extends readonly [Step, ...Step[]]> = ServiceClass<{
  handle(
    context: EventContext<unknown> & StepInput<S[0]>,
  ): Effect.Effect<StepOutput<LastStep<S>>, unknown, unknown>;
}>;

export function createChainHandler<const Steps extends readonly [Step, ...Step[]]>(
  ...tokens: Steps & NoInfer<number extends Steps["length"] ? never : CheckedSteps<Steps>>
): ChainHandlerClass<Steps> {
  if (tokens.length === 0 || tokens.some((step) => typeof step !== "function")) {
    throw new TypeError("An event chain requires one or more step classes");
  }
  type Context = EventContext<unknown> & StepInput<Steps[0]>;
  type Output = StepOutput<LastStep<Steps>>;

  class ChainHandler {
    private steps?: readonly { handle(input: unknown): unknown }[];

    handle(context: Context): Effect.Effect<Output, unknown, unknown> {
      const steps = (this.steps ??= readers.map((read) => read(this)));
      return Effect.gen({ self: this }, function* () {
        let value: unknown = context;
        for (const step of steps) {
          value = yield* invoke(() => step.handle(value));
        }
        return value as Output;
      });
    }
  }

  const readers = tokens.map((token) =>
    methodDependency(
      Object.getOwnPropertyDescriptor(ChainHandler.prototype, "handle")!.value,
      token,
      (step) => {
        if (
          typeof step !== "object" ||
          step === null ||
          !("handle" in step) ||
          typeof step.handle !== "function"
        ) {
          throw new TypeError(`${token.name} must provide a handle method`);
        }
      },
    ),
  );
  return ChainHandler;
}
