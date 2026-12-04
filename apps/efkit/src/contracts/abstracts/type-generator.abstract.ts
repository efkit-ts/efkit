import type { Effect, FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import type { TypeGenerationInput } from "../dtos/type-generation.dto.js";

export abstract class TypeGenerator {
  abstract generate(
    input: TypeGenerationInput,
  ): Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem>;
}
