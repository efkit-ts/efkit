import type { ServiceEntry, SourceEdit } from "../types/compiler.js";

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
function factPositions(entry: ServiceEntry, content: string): SourceEdit[] {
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

export function injectionEdits(
  code: string,
  entries: readonly ServiceEntry[],
): readonly SourceEdit[] {
  if (!entries.length) {
    return [];
  }
  let target = "__efkitTarget";
  let receiver = "__efkitReceiver";
  while (code.includes(target)) {
    target += "_";
  }
  while (code.includes(receiver)) {
    receiver += "_";
  }
  return entries.flatMap((entry) => [
    ...factPositions(
      entry,
      fact(target, "efkit:service-dependencies", definition(entry.error, entry.tokens)),
    ),
    ...entry.hoists.map((position) => ({
      position,
      content: hoistedReceiver(code, position, receiver),
    })),
    ...entry.calls.map(({ position, hoisted }) => ({
      position,
      content: receiverArgument(code, position, hoisted ? receiver : "this"),
    })),
  ]);
}
