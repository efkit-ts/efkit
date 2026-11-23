import type { Class, Token } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata } from "./set-metadata.js";

export function defineInjection(
  dependencies: () => readonly Token[],
  construct?: (dependencies: readonly unknown[]) => unknown,
): (target: Class) => void {
  return SetMetadata(coreMetadata.injection, {
    dependencies,
    ...(construct ? { construct } : {}),
  });
}
