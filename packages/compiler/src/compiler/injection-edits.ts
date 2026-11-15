import type { Injection, SourceEdit } from "../types/compiler.js";

export function injectionEdits(code: string, entries: readonly Injection[]): readonly SourceEdit[] {
  if (!entries.length) return [];
  let helper = "__effexInjection";
  while (code.includes(helper)) helper += "_";
  return [
    {
      position: code.startsWith("#!") ? code.indexOf("\n") + 1 : 0,
      content: `import { defineInjection as ${helper} } from "@effex/core/extension";\n`,
    },
    ...entries.map((entry) => ({
      position: entry.position,
      content: `@${helper}(() => [${entry.tokens.join(", ")}], (dependencies) => new ${entry.name}(${entry.tokens.map((_, index) => `dependencies[${index}]`).join(", ")}))\n`,
    })),
  ];
}
