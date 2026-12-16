import type { Plugin } from "vite";
import { existsSync } from "node:fs";
import { join } from "node:path";

/** Marks the id of the component made of an SVG file: the file's path, this query, the component's extension. */
const component = "?efkit-svg.tsrx";

/**
 * `import Logo from "@assets/logo.svg"` is the file as a component: `<Logo />` renders its markup.
 * The markup is Vite's own `?raw` import of the file, so any Vite plugin that optimizes SVG (SVGO)
 * applies, and a `?url`, `?raw` or `?inline` on the import keeps what Vite does with it.
 */
export function svgComponentsPlugin(): Plugin {
  let root = process.cwd();
  /** The file an id names: an absolute path, or an address from the Vite root. */
  const fileOf = (id: string) => [id, join(root, id)].find((path) => existsSync(path));
  return {
    name: "efkit:ripple-svg-components",
    enforce: "pre",
    configResolved(config) {
      root = config.root;
    },
    async resolveId(source, importer, options) {
      if (source.includes("?") || !source.toLowerCase().endsWith(".svg")) {
        return undefined;
      }
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      const file = resolved && !resolved.external ? fileOf(resolved.id) : undefined;
      return file ? `${file}${component}` : undefined;
    },
    load(id) {
      if (!id.endsWith(component)) {
        return undefined;
      }
      const file = fileOf(id.slice(0, -component.length)) ?? id.slice(0, -component.length);
      return `import { Fragment } from "ripple";
import markup from ${JSON.stringify(`${file}?raw`)};
export default function Svg() @{
	<Fragment innerHTML={markup} />
}`;
    },
  };
}
