import type { Injection, SourceEdit } from "../types/compiler.js";

export function injectionEdits(code: string, entries: readonly Injection[]): readonly SourceEdit[] {
  if (!entries.length) return [];
  let target = "__effexTarget";
  let dependencies = "__effexDependencies";
  while (code.includes(target)) target += "_";
  while (code.includes(dependencies)) dependencies += "_";
  return entries.flatMap((entry) => {
    const definition = entry.error
      ? `dependencies: () => { throw new Error(${JSON.stringify(entry.error)}); }`
      : `dependencies: () => [${entry.tokens.join(", ")}], construct: (${dependencies}) => new ${target}(${entry.tokens.map((_, index) => `${dependencies}[${index}]`).join(", ")})`;
    const content = `\n@((${target}) => { if (!globalThis.Object.hasOwn(${target}, globalThis.Symbol.for("effex:constructor"))) globalThis.Object.defineProperty(${target}, globalThis.Symbol.for("effex:constructor"), { value: globalThis.Object.freeze({ ${definition} }) }); })\n`;
    // Seed facts before user decorators, then cover replacement constructors.
    return [
      { position: entry.position, content },
      ...(entry.outerPosition === undefined ? [] : [{ position: entry.outerPosition, content }]),
    ];
  });
}
