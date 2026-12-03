import type { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

export abstract class Installer {
  abstract install(
    manager: string,
    directory: string,
  ): Effect.Effect<void, Error, ChildProcessSpawner.ChildProcessSpawner>;
}
