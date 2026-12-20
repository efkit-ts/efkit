// Astro prefixes `base` onto the links and assets it generates, but not onto root-absolute
// links written in Markdown, such as `[events](/fundamentals/events/)`. When the site is
// served from a sub-path, as GitHub project pages are, those links would leave the site.
// This plugin prefixes the base onto them while the Markdown is rendered.
import { trimBase } from "./base-path.mjs";

const ROOT_ABSOLUTE = /^\/(?!\/)/;
const REPOSITORY_MAIN = /^https:\/\/github\.com\/efkit-ts\/efkit\/(tree|blob)\/main(?=\/|[?#]|$)/;

export function rehypeBase(options = {}) {
  const base = trimBase(options.base);
  const releaseTag = options.releaseTag;
  return (tree) => {
    if (!base && !releaseTag) {
      return;
    }
    const walk = (node) => {
      const properties = node.type === "element" ? node.properties : undefined;
      if (properties) {
        for (const name of ["href", "src"]) {
          const value = properties[name];
          if (typeof value === "string" && name === "href" && releaseTag) {
            properties[name] = value.replace(REPOSITORY_MAIN, (_, kind) => {
              return `https://github.com/efkit-ts/efkit/${kind}/${releaseTag}`;
            });
          }
          if (
            typeof value === "string" &&
            base &&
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
