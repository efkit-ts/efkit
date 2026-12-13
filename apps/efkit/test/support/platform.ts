import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path } from "effect";

// The services the CLI's module layer supplies, resolved once.
export const platform = Effect.runSync(
  Effect.provide(Effect.all({ fs: FileSystem.FileSystem, path: Path.Path }), NodeServices.layer),
);
