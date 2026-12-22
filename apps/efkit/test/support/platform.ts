import { Effect, FileSystem, Path } from "effect";
import { platformServices } from "#test-platform";

// The services the CLI's module layer supplies, resolved once.
export const platform = await Effect.runPromise(
  Effect.provide(Effect.all({ fs: FileSystem.FileSystem, path: Path.Path }), platformServices()),
);
