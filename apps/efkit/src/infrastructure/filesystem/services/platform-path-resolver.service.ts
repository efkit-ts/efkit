import type { Path } from "effect";
import { PathResolver } from "../../../contracts/abstracts/path-resolver.abstract.js";

/** Delegates to the platform's `Path`, which follows the selected runtime's path rules. */
export class PlatformPathResolver extends PathResolver {
  constructor(private readonly path: Path.Path) {
    super();
  }

  resolve(...paths: readonly string[]) {
    return this.path.resolve(...paths);
  }

  join(...paths: readonly string[]) {
    return this.path.join(...paths);
  }

  relative(from: string, to: string) {
    return this.path.relative(from, to);
  }

  dirname(path: string) {
    return this.path.dirname(path);
  }

  basename(path: string) {
    return this.path.basename(path);
  }

  isAbsolute(path: string) {
    return this.path.isAbsolute(path);
  }

  get sep() {
    return this.path.sep;
  }
}
