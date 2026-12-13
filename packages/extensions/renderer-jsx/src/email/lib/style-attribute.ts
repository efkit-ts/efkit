import type { AppliedRule } from "../types/applied-rule.js";
import { compareRanks } from "./compare-ranks.js";
import { resolveVar } from "./resolve-var.js";
import { splitTopLevel } from "./split-top-level.js";

type Scope = ReadonlyMap<string, string>;

/** The `style` attribute of an element: the declarations of its matched rules, then the ones it already carried. */
export function styleAttribute(
  existing: string | undefined,
  applied: readonly AppliedRule[],
  registered: Scope,
): string {
  const local = new Map<string, string>();
  const computed = new Map<string, { readonly text: string; readonly important: boolean }>();
  for (const { rule } of [...applied].sort((left, right) => compareRanks(left.rank, right.rank))) {
    for (const node of rule.nodes) {
      if (node.type !== "decl") {
        continue;
      }
      const important = node.important === true;
      const property = node.prop.toLowerCase();
      if (property.startsWith("--")) {
        local.set(property, resolveVar(node.value, [local, registered]));
        continue;
      }
      if (computed.get(property)?.important && !important) {
        continue;
      }
      computed.delete(property);
      computed.set(property, {
        text: `${property}: ${resolveVar(node.value, [local, registered])}${important ? " !important" : ""}`,
        important,
      });
    }
  }
  const inline = existing?.trim() || undefined;
  const authored = new Map(
    inline === undefined
      ? []
      : splitTopLevel(inline, ";").map((part) => [
          part.split(":")[0]?.trim().toLowerCase() ?? "",
          /!\s*important\s*$/i.test(part),
        ]),
  );
  const declarations = [...computed]
    .filter(
      ([property, { important }]) =>
        !(authored.has(property) && (!important || authored.get(property))),
    )
    .map(([, { text }]) => text);
  return inline === undefined ? declarations.join("; ") : [...declarations, inline].join("; ");
}
