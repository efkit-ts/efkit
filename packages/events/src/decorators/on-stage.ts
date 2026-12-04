import { metadata } from "@efkit/core/extension";
import type { EventLifecycle, EventOrder } from "../types/events.js";
import { registrationOrder } from "../events/registration-order.js";
import { eventMetadata } from "../metadata/metadata-keys.js";

export function OnStage<const L extends EventLifecycle>(
  lifecycle: L,
  stage: NoInfer<L["before"][number] | L["after"][number]>,
  options: EventOrder = {},
) {
  if (
    !lifecycle ||
    !Array.isArray(lifecycle.before) ||
    !Array.isArray(lifecycle.after) ||
    typeof stage !== "string" ||
    ![...lifecycle.before, ...lifecycle.after].includes(stage)
  ) {
    throw new Error(`Unknown middleware stage: ${String(stage)}`);
  }
  const order = registrationOrder(options);
  return <This, Arguments extends never[], Result>(
    target: (this: This, ...arguments_: Arguments) => Result,
    context: ClassMethodDecoratorContext<This, (this: This, ...arguments_: Arguments) => Result>,
  ): void => {
    if (context.private || context.static) {
      throw new Error("@OnStage requires a public instance method");
    }
    if (
      metadata
        .get(eventMetadata.methods, target)
        ?.some(({ name, lifecycle: registered }) => registered === lifecycle && name === stage)
    ) {
      throw new Error(`Method already registered for stage: ${stage}`);
    }
    metadata.add(eventMetadata.methods, target, { lifecycle, name: stage, ...order }, true);
  };
}
