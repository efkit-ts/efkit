import type { Effect, Terminal } from "effect";
import type { Prompt } from "effect/cli";

export abstract class Prompter {
  abstract choose(
    value: string | undefined,
    flag: string,
    choices: readonly string[],
  ): Effect.Effect<string, Error | Terminal.QuitError, Prompt.Environment>;
}
