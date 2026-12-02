import nodePlop from "node-plop";
import { access, readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { templateRoot } from "../../../config/paths.js";
import { TemplateRenderer } from "../../../contracts/abstracts/template-renderer.abstract.js";

export class PlopRenderer extends TemplateRenderer {
  constructor() {
    super();
  }

  async render(template: string, data: Readonly<Record<string, unknown>>) {
    const plop = await nodePlop();
    return plop.renderString(template, data);
  }

  async fragment(path: string, data: Readonly<Record<string, unknown>>) {
    return this.render(await readFile(join(templateRoot(), path), "utf8"), data);
  }

  async files(folder: string, data: Readonly<Record<string, unknown>>) {
    const root = join(templateRoot(), folder);
    const plop = await nodePlop();
    const files: { path: string; content: string }[] = [];
    const visit = async (directory: string): Promise<void> => {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const path = join(directory, entry.name);
        if (entry.isDirectory()) {
          await visit(path);
        } else if (entry.isFile() && entry.name.endsWith(".hbs")) {
          files.push({
            path: plop.renderString(relative(root, path).slice(0, -4), data),
            content: plop.renderString(await readFile(path, "utf8"), data),
          });
        }
      }
    };
    try {
      await access(root);
    } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) {
        throw error;
      }
      return files;
    }
    await visit(root);
    return files;
  }
}
