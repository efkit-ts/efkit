import { existsSync } from "node:fs";
import { dirname, join, parse } from "node:path";
import { fileURLToPath } from "node:url";

export function templateRoot() {
  let directory = dirname(fileURLToPath(import.meta.url));
  while (true) {
    if (existsSync(join(directory, ".efkit-templates"))) {
      return join(directory, "templates");
    }
    const parent = dirname(directory);
    if (parent === directory || directory === parse(directory).root) {
      throw new Error("Cannot locate the Efkit templates directory");
    }
    directory = parent;
  }
}
