import { metadata } from "@effex/core/extension";
import { eventMetadata } from "../metadata/metadata-keys.js";

export function OnStage(stage: string) {
  if (!stage.trim()) {
    throw new Error("Middleware stages must be nonempty");
  }
  return <This, Arguments extends never[], Result>(
    target: (this: This, ...arguments_: Arguments) => Result,
    context: ClassMethodDecoratorContext<This, (this: This, ...arguments_: Arguments) => Result>,
  ): void => {
    if (context.private || context.static) {
      throw new Error("@OnStage requires a public instance method");
    }
    if (metadata.get(eventMetadata.methods, target)?.includes(stage)) {
      throw new Error(`Method already registered for stage: ${stage}`);
    }
    metadata.add(eventMetadata.methods, target, stage, true);
  };
}
