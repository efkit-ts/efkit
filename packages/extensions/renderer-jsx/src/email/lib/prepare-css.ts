import type { ChildNode, Declaration } from "postcss";
import { optimize } from "@tailwindcss/node";
import postcss from "postcss";
import { physicalProperties } from "./physical-properties.js";
import { resolveVar } from "./resolve-var.js";
import { splitTopLevel } from "./split-top-level.js";
import { toSrgbColor } from "./srgb-color.js";

const rootSelector = /^:(?:root|host)(?:\s*,\s*:(?:root|host))*$/;
const narrower = /@media not all and \(min-(width|height):([^)]+)\)/g;

export interface PreparedCss {
  readonly css: string;
  /** The initial values Tailwind registers for its internal properties. */
  readonly registered: Map<string, string>;
}

/** Replaces theme variables and colors with literal values, then simplifies the sheet. */
export function prepareCss(css: string): PreparedCss {
  const sheet = postcss.parse(css);
  const registered = new Map<string, string>();
  const theme = new Map<string, string>();
  sheet.walkAtRules("property", (rule) => {
    const initial = rule.nodes?.find(
      (node) => node.type === "decl" && node.prop === "initial-value",
    );
    if (initial?.type === "decl") {
      registered.set(rule.params, initial.value);
    }
    rule.remove();
  });
  sheet.walkRules((rule) => {
    if (!rootSelector.test(rule.selector)) {
      return;
    }
    for (const node of rule.nodes ?? []) {
      if (isCustom(node)) {
        theme.set(node.prop, node.value);
      }
    }
    if (rule.nodes?.length && rule.nodes.every(isCustom)) {
      rule.remove();
    }
  });
  for (const [property, value] of theme) {
    theme.set(property, toSrgbColor(resolveVar(value, [theme])));
  }
  sheet.walkDecls((decl) => {
    decl.value = toSrgbColor(resolveVar(decl.value, [theme]));
    const physical = physicalProperties(decl.prop.toLowerCase());
    if (!physical) {
      return;
    }
    // Mail clients read left and right more widely than inline and block.
    const values = splitTopLevel(decl.value, " \t\n").filter(Boolean);
    decl.replaceWith(
      ...physical.map((property, index) =>
        decl.clone({ prop: property, value: values[index] ?? values[0] ?? "" }),
      ),
    );
  });
  const optimized = optimize(sheet.toString(), { minify: true }).code;
  return { css: optimized.replace(narrower, "@media (max-$1:$2)"), registered };
}

function isCustom(node: ChildNode): node is Declaration {
  return node.type === "decl" && node.prop.startsWith("--");
}
