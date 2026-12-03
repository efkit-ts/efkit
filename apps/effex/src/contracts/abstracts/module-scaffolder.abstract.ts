import type { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import type { ScaffoldInput } from "../dtos/scaffold.dto.js";

export abstract class ModuleScaffolder {
  abstract addModule(
    input: ScaffoldInput,
  ): Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner>;
  abstract addFeature(
    input: ScaffoldInput,
  ): Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner>;
}
