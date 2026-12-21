import { Effect, Schema } from "effect";
import type { CapabilitySpec } from "../../../contracts/dtos/capability.dto.js";
import { CapabilitySelector } from "../../../contracts/abstracts/capability-selector.abstract.js";
import { Prompter } from "../../../contracts/abstracts/prompter.abstract.js";
import { capabilities } from "../../../contracts/consts/capabilities.js";

class CapabilitySelectionError extends Schema.TaggedError<CapabilitySelectionError>()(
  "CapabilitySelectionError",
  { message: Schema.String },
) {}

export class TerminalCapabilitySelector extends CapabilitySelector {
  constructor(private readonly prompter: Prompter) {
    super();
  }
  select(capability: string | undefined, adapter: string | undefined, addable: boolean) {
    const prompter = this.prompter;
    return Effect.gen({ self: this }, function* () {
      const candidates = capabilities.filter((spec) => !addable || spec.addable);
      if (
        addable &&
        capability !== undefined &&
        !candidates.some((spec) => spec.capability === capability)
      ) {
        return yield* Effect.fail(
          new CapabilitySelectionError({
            message: `feature "${capability}" is not addable; choose one of: ${candidates.map((spec) => spec.capability).join(", ")}`,
          }),
        );
      }
      const selected = yield* prompter.choose(
        capability,
        addable ? "feature" : "capability",
        candidates.map((spec) => spec.capability),
      );
      const spec: CapabilitySpec = candidates.find(
        (candidate) => candidate.capability === selected,
      )!;
      const chosen = spec.adapters.length
        ? yield* prompter.choose(adapter, "adapter", spec.adapters)
        : "default";
      if (!spec.adapters.length && adapter !== undefined) {
        return yield* Effect.fail(
          new CapabilitySelectionError({ message: `${selected} does not accept an adapter` }),
        );
      }
      return { spec, adapter: chosen };
    });
  }
}
