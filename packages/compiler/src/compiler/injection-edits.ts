import type { Injection, SourceEdit } from "../types/compiler.js";

/** A decorator that defines an immutable fact on the class unless it already has one. */
function fact(target: string, key: string, definition: string): string {
  const property = `globalThis.Symbol.for("${key}")`;
  return `\n@((${target}) => { if (!globalThis.Object.hasOwn(${target}, ${property})) globalThis.Object.defineProperty(${target}, ${property}, { value: globalThis.Object.freeze({ ${definition} }) }); })\n`;
}

function definition(error: string | undefined, tokens: readonly string[]): string {
  return error
    ? `dependencies: () => { throw new Error(${JSON.stringify(error)}); }`
    : `dependencies: () => [${tokens.join(", ")}]`;
}

/** Seeds the fact before user decorators, then covers replacement constructors. */
function factPositions(entry: Injection, content: string): SourceEdit[] {
  return [
    { position: entry.position, content },
    ...(entry.outerPosition === undefined ? [] : [{ position: entry.outerPosition, content }]),
  ];
}

function receiverArgument(code: string, position: number, receiver: string): string {
  // A trailing comma already separates the token from the appended receiver.
  return `${/,\s*$/.test(code.slice(0, position)) ? "" : ","} ${receiver}`;
}

/** `const <receiver> = this;` as the method body's first statement, keeping the indentation. */
function hoistedReceiver(code: string, position: number, receiver: string): string {
  const line = code.slice(code.lastIndexOf("\n", position - 1) + 1, position);
  const eol = code.includes("\r\n") ? "\r\n" : "\n";
  return `const ${receiver} = this;${eol}${/^\s*$/.test(line) ? line : ""}`;
}

export function injectionEdits(code: string, entries: readonly Injection[]): readonly SourceEdit[] {
  if (!entries.length) {
    return [];
  }
  let target = "__effexTarget";
  let values = "__effexDependencies";
  let receiver = "__effexReceiver";
  while (code.includes(target)) {
    target += "_";
  }
  while (code.includes(values)) {
    values += "_";
  }
  while (code.includes(receiver)) {
    receiver += "_";
  }
  return entries.flatMap((entry) => {
    const arguments_ = entry.tokens.map((_, index) => `${values}[${index}]`).join(", ");
    const construct = `, construct: (${values}) => new ${target}(${arguments_})`;
    const { services } = entry;
    const access = services
      ? [
          ...factPositions(
            entry,
            fact(target, "effex:service-dependencies", definition(services.error, services.tokens)),
          ),
          ...services.hoists.map((position) => ({
            position,
            content: hoistedReceiver(code, position, receiver),
          })),
          ...services.calls.map(({ position, hoisted }) => ({
            position,
            content: receiverArgument(code, position, hoisted ? receiver : "this"),
          })),
        ]
      : [];
    return [
      ...factPositions(
        entry,
        fact(
          target,
          "effex:constructor",
          entry.error
            ? definition(entry.error, [])
            : `dependencies: () => [${entry.tokens.join(", ")}]${construct}`,
        ),
      ),
      ...access,
    ];
  });
}
