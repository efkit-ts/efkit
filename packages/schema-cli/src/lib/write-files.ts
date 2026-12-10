import { Result } from "effect";
import { Yaml } from "effect/encoding";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

type GeneratedFile =
  | { readonly kind: "text"; readonly path: string; readonly content: string }
  | { readonly kind: "document"; readonly path: string; readonly document: unknown };

export async function writeFiles(
  directory: string,
  files: readonly GeneratedFile[],
  format: "json" | "yaml",
): Promise<readonly string[]> {
  const root = resolve(directory);
  const outputs = new Map<string, string>();
  for (const file of files) {
    const path = resolve(root, file.kind === "document" ? `${file.path}.${format}` : file.path);
    const inside = relative(root, path);
    if (inside === "" || inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside)) {
      throw new Error(`Invalid generated file path ${file.path}`);
    }
    if (outputs.has(path)) {
      throw new Error(`Duplicate generated file ${path}`);
    }
    outputs.set(
      path,
      file.kind === "text"
        ? file.content
        : format === "json"
          ? `${JSON.stringify(file.document, null, 2)}\n`
          : Result.getOrThrowWith(
              Yaml.stringify(file.document, { indent: 2 }),
              (cause) =>
                new Error(`Cannot write generated YAML file ${path}: ${cause.message}`, { cause }),
            ),
    );
  }
  const lines: string[] = [];
  for (const [path, content] of outputs) {
    let existing: string | undefined;
    try {
      existing = await readFile(path, "utf8");
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
    }
    if (existing === content) {
      lines.push(`unchanged ${path}`);
    } else {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, content);
      lines.push(`wrote ${path}`);
    }
  }
  return lines;
}
