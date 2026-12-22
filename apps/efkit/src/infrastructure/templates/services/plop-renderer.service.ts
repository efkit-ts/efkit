import type { FileSystem, Path } from "effect";
import { Effect } from "effect";
import nodePlop from "node-plop";
import { templateRoot } from "../../../config/paths.js";
import { TemplateRenderer } from "../../../contracts/abstracts/template-renderer.abstract.js";

export class PlopRenderer extends TemplateRenderer {
  constructor(
    private readonly fs: FileSystem.FileSystem,
    private readonly path: Path.Path,
  ) {
    super();
  }

  async render(template: string, data: Readonly<Record<string, unknown>>) {
    const plop = await nodePlop();
    return plop.renderString(template, data);
  }

  async fragment(path: string, data: Readonly<Record<string, unknown>>) {
    return this.render(await this.read(this.path.join(templateRoot(), path)), data);
  }

  async files(folder: string, data: Readonly<Record<string, unknown>>) {
    const root = this.path.join(templateRoot(), folder);
    const plop = await nodePlop();
    const files: { path: string; content: string }[] = [];
    if (!(await this.exists(root))) {
      return files;
    }
    const visit = async (directory: string): Promise<(typeof files)[number][]> => {
      const entries = await this.fs.readDirectoryEntries(directory).pipe(Effect.runPromise);
      const rendered = await Promise.all(
        entries.map(async (entry): Promise<(typeof files)[number][]> => {
          const path = this.path.join(directory, entry.name);
          if (entry.type === "Directory") {
            return visit(path);
          }
          if (entry.type !== "File" || !entry.name.endsWith(".hbs")) {
            return [];
          }
          return [
            {
              path: plop.renderString(this.path.relative(root, path).slice(0, -4), data),
              content: plop.renderString(await this.read(path), data),
            },
          ];
        }),
      );
      return rendered.flat();
    };
    files.push(...(await visit(root)));
    return files;
  }

  private read(path: string) {
    return this.fs.readFileString(path).pipe(Effect.runPromise);
  }

  // Only an absent directory means "no templates here"; any other failure still rejects.
  private async exists(path: string) {
    return this.fs.stat(path).pipe(
      Effect.as(true),
      Effect.catchIf(
        (error) => error.reason._tag === "NotFound",
        () => Effect.succeed(false),
      ),
      Effect.runPromise,
    );
  }
}
