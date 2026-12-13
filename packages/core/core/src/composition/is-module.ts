import type { MetadataReader } from "../services/metadata-registry.js";
import type { Class } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";

export function isModule(reader: MetadataReader, target: Class): boolean {
  return reader.has(coreMetadata.module, target);
}
