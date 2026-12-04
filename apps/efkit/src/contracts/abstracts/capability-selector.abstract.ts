import type { Effect, Terminal } from "effect";
import type { Prompt } from "effect/cli";
import type { CapabilitySpec } from "../dtos/capability.dto.js";

export abstract class CapabilitySelector {
  abstract select(
    capability: string | undefined,
    adapter: string | undefined,
    addable: boolean,
  ): Effect.Effect<
    { spec: CapabilitySpec; adapter: string },
    Error | Terminal.QuitError,
    Prompt.Environment
  >;
}
