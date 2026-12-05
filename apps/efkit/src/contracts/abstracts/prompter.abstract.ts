import type { Effect, Terminal } from "effect";
import type { Prompt } from "effect/cli";

export abstract class Prompter {
  abstract choose(
    value: string | undefined,
    flag: string,
    choices: readonly string[],
  ): Effect.Effect<string, Error | Terminal.QuitError, Prompt.Environment>;
  /** Returns a supplied value, or asks for one with a free-text prompt. */
  abstract text(
    value: string | undefined,
    flag: string,
    message: string,
  ): Effect.Effect<string, Error | Terminal.QuitError, Prompt.Environment>;
}
