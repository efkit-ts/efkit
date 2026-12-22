import type { FileSystem, Path, Stdio, Terminal } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import { Effect, Layer } from "effect";
import { currentPlatform, type TestPlatform } from "./platform.js";

export type PlatformServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Stdio.Stdio
  | Terminal.Terminal;

/** The file system, path, stdio, terminal and process services the platform's runtime provides. */
export function platformServices(
  platform: TestPlatform = currentPlatform,
): Layer.Layer<PlatformServices> {
  return Layer.unwrap(
    Effect.promise(async () =>
      platform === "bun"
        ? (await import("@effect/platform-bun/BunServices")).layer
        : (await import("@effect/platform-node/NodeServices")).layer,
    ),
  );
}
