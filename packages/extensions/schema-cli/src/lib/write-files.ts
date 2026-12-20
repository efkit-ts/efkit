import { Effect, FileSystem, Option, Path, Result } from "effect";
import { Yaml } from "effect/encoding";

type GeneratedFile =
  | { readonly kind: "text"; readonly path: string; readonly content: string }
  | { readonly kind: "document"; readonly path: string; readonly document: unknown };

type Missing = { readonly _tag: "Missing" };

const Missing: Missing = { _tag: "Missing" };

// Only an absent file reads as missing; any other failure, such as a permission
// error or a directory in place of a file, propagates.
function readExisting(fs: FileSystem.FileSystem, path: string) {
  return Effect.catchIf(
    fs.readFileString(path),
    (error) => error.reason._tag === "NotFound",
    () => Effect.succeed(Missing),
  );
}

export function writeFiles(
  directory: string,
  files: readonly GeneratedFile[],
  format: "json" | "yaml",
): Effect.Effect<readonly string[], unknown, FileSystem.FileSystem | Path.Path> {
  return Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = path.resolve(directory);
    const outputs = new Map<string, string>();
    for (const file of files) {
      // resolveWithin rejects an absolute path and one that climbs out of the root.
      const target = Option.getOrUndefined(
        path.resolveWithin(root, file.kind === "document" ? `${file.path}.${format}` : file.path),
      );
      if (target === undefined || target === root) {
        throw new Error(`Invalid generated file path ${file.path}`);
      }
      if (outputs.has(target)) {
        throw new Error(`Duplicate generated file ${target}`);
      }
      let content: string;
      if (file.kind === "text") {
        content = file.content;
      } else if (format === "json") {
        content = `${JSON.stringify(file.document, null, 2)}\n`;
      } else {
        content = Result.getOrThrowWith(
          Yaml.stringify(file.document, { indent: 2 }),
          (cause) =>
            new Error(`Cannot write generated YAML file ${target}: ${cause.message}`, {
              cause,
            }),
        );
      }
      outputs.set(target, content);
    }
    const lines: string[] = [];
    for (const [target, content] of outputs) {
      const existing = yield* readExisting(fs, target);
      if (existing === content) {
        lines.push(`unchanged ${target}`);
      } else {
        yield* fs.makeDirectory(path.dirname(target), { recursive: true });
        yield* fs.writeFileString(target, content);
        lines.push(`wrote ${target}`);
      }
    }
    return lines;
  });
}
