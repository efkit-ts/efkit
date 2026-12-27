import * as ConfigProvider from "effect/ConfigProvider";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type { ConfigValues } from "../types/configuration.js";
import { ConfigAdapter } from "../contracts/abstracts/config-adapter.js";

type ProcessHost = { readonly process?: { readonly env?: Record<string, string | undefined> } };

/** Walks a provider's tree and records each value under its `_`-joined path. */
function collect(
  provider: ConfigProvider.ConfigProvider,
  path: readonly string[],
  values: Record<string, string>,
): Effect.Effect<void, ConfigProvider.SourceError> {
  return Effect.gen(function* () {
    const node = yield* provider.load(path);
    if (node === undefined) {
      return;
    }
    if (node.value !== undefined && path.length > 0) {
      values[path.join("_")] = node.value;
    }
    if (node._tag === "Record") {
      for (const key of node.keys) {
        yield* collect(provider, [...path, key], values);
      }
    } else if (node._tag === "Array") {
      for (let index = 0; index < node.length; index++) {
        yield* collect(provider, [...path, String(index)], values);
      }
    }
  });
}

/**
 * The builtin configuration adapter: the process environment over a cascade of dotenv files. The
 * files are read through the ambient `FileSystem`; a file the host cannot read or that is absent is
 * skipped. A key set by a higher-priority source is never replaced by a lower one.
 */
export class DotenvConfigAdapter extends ConfigAdapter {
  /**
   * The dotenv files to read, highest priority first, for the `NODE_ENV` mode. A subclass names
   * others. The process environment outranks every file.
   */
  files(mode: string | undefined): readonly string[] {
    return mode
      ? [`.env.${mode}.local`, ".env.local", `.env.${mode}`, ".env"]
      : [".env.local", ".env"];
  }

  load(): Effect.Effect<ConfigValues, unknown> {
    return Effect.gen({ self: this }, function* () {
      const env = (globalThis as ProcessHost).process?.env ?? {};
      const values: Record<string, string> = {};
      const fs = yield* Effect.serviceOption(FileSystem.FileSystem);
      if (fs._tag === "Some") {
        // Lowest priority first, so each higher-priority file overwrites what it shares.
        for (const path of this.files(env.NODE_ENV || undefined).toReversed()) {
          if (yield* fs.value.exists(path)) {
            const contents = yield* fs.value.readFileString(path);
            const provider = ConfigProvider.fromDotEnvContents(contents, {
              preserveEmptyStrings: true,
            });
            yield* collect(provider, [], values);
          }
        }
      }
      for (const [name, value] of Object.entries(env)) {
        if (value !== undefined) {
          values[name] = value;
        }
      }
      return values;
    });
  }
}
