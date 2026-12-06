// Astro prefixes `base` onto the links and assets it generates, but not onto root-absolute
// links written in Markdown, such as `[events](/fundamentals/events/)`. When the site is
// served from a sub-path, as GitHub project pages are, those links would leave the site.
// This plugin prefixes the base onto them while the Markdown is rendered.
const ROOT_ABSOLUTE = /^\/(?!\/)/;

export function rehypeBase(options = {}) {
  const base = (options.base ?? "").replace(/\/+$/, "");
  return (tree) => {
    if (!base) {
      return;
    }
    const walk = (node) => {
      const properties = node.type === "element" ? node.properties : undefined;
      if (properties) {
        for (const name of ["href", "src"]) {
          const value = properties[name];
          if (
            typeof value === "string" &&
            ROOT_ABSOLUTE.test(value) &&
            value !== base &&
            !value.startsWith(`${base}/`)
          ) {
            properties[name] = `${base}${value}`;
          }
        }
      }
      for (const child of node.children ?? []) {
        walk(child);
      }
    };
    walk(tree);
  };
}
