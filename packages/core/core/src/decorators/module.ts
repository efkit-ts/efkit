import type { ModuleClass, ModuleOptionsDefinition } from "../types/core.js";
import { coreMetadata } from "../metadata/metadata-keys.js";
import { SetMetadata } from "./set-metadata.js";

const segment = /^[^@/:]+$/;

export function Module<M extends ModuleClass = ModuleClass>(
  options: ModuleOptionsDefinition = {},
): (target: M) => void {
  for (const key of Object.keys(options)) {
    if (
      key !== "deps" &&
      key !== "visibility" &&
      key !== "namespace" &&
      key !== "name" &&
      key !== "rootOnly" &&
      key !== "unique"
    ) {
      throw new TypeError(`Unknown module option: ${key}`);
    }
  }
  if (options.visibility !== undefined && options.visibility !== "global") {
    throw new TypeError("Module visibility must be global or omitted");
  }
  if (options.rootOnly !== undefined && typeof options.rootOnly !== "boolean") {
    throw new TypeError("Module rootOnly must be a boolean");
  }
  if (options.unique !== undefined && typeof options.unique !== "boolean") {
    throw new TypeError("Module unique must be a boolean");
  }
  const { namespace, name } = options;
  if ((namespace === undefined) !== (name === undefined)) {
    throw new TypeError("Module namespace and name must be given together");
  }
  if (namespace !== undefined && (!segment.test(namespace) || !segment.test(name!))) {
    throw new TypeError(
      'Module namespace and name must be non-empty path segments without "@", "/" or ":"',
    );
  }
  const deps = options.deps;
  const visibility = options.visibility;
  const { rootOnly, unique } = options;
  return SetMetadata(coreMetadata.module, {
    ...(deps ? { deps: typeof deps === "function" ? deps : Object.freeze([...deps]) } : {}),
    ...(visibility ? { visibility } : {}),
    ...(rootOnly ? { rootOnly } : {}),
    ...(unique ? { unique } : {}),
    ...(namespace === undefined ? {} : { namespace, name }),
  });
}
