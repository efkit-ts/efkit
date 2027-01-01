import type { SyntaxNode } from "../syntax/index.js";
import { patternNames } from "../syntax/index.js";

/**
 * The runtime of a hot component module: each exported function is exported as a proxy that
 * calls the module's latest version, so a page or layout that took the component when the
 * application started renders the new one. Any other export, or a change to the names exported,
 * cannot be replaced in place: the update then goes on to the module's importers.
 */
const runtime = `(hot, names) => {
  const state = hot && (hot.data.efkitHot ??= { entries: new Map(), names });
  if (state) {
    state.stale = state.names !== names;
  }
  return (name, value) => {
    if (!state) {
      return value;
    }
    if (typeof value !== "function" || /^class\\b/.test(Function.prototype.toString.call(value))) {
      state.stale = true;
      return value;
    }
    const known = state.entries.get(name);
    if (known) {
      known.value = value;
      return known.proxy;
    }
    const entry = { value };
    entry.proxy = new Proxy(value, {
      apply: (_, self, args) => Reflect.apply(entry.value, self, args),
      get: (_, key) => Reflect.get(entry.value, key),
    });
    state.entries.set(name, entry);
    return entry.proxy;
  };
}`;

const blank = (text: string) => text.replace(/[^\n]/g, " ");

const exportedName = (node: SyntaxNode): string =>
  node.type === "Identifier" ? node.name : String(node.value);

/**
 * Makes a component module of the server accept its own hot updates: its exports become proxies
 * of their latest version. `undefined` when the module cannot: it re-exports another module or
 * declares decorators, which the application read when it started.
 */
export function serverHotModule(source: string, program: SyntaxNode): string | undefined {
  if (source.includes("__esDecorate")) {
    return undefined;
  }
  let code = "";
  let at = 0;
  const cut = (start: number, end: number, text: string) => {
    code += source.slice(at, start) + text;
    at = end;
  };
  /** Local binding to exported name. */
  const exported: Array<readonly [string, string]> = [];
  let decorated = false;
  for (const statement of program.body as SyntaxNode[]) {
    switch (statement.type) {
      case "ExportAllDeclaration":
        return undefined;
      case "ExportNamedDeclaration": {
        if (statement.source || statement.exportKind === "type") {
          if (statement.source) {
            return undefined;
          }
          continue;
        }
        const declaration = statement.declaration as SyntaxNode | null;
        if (declaration) {
          decorated ||= Boolean(declaration.decorators?.length);
          const names =
            declaration.type === "VariableDeclaration"
              ? declaration.declarations.flatMap((declarator: SyntaxNode) =>
                  patternNames(declarator.id),
                )
              : [declaration.id.name as string];
          exported.push(...names.map((name: string) => [name, name] as const));
          cut(
            statement.start,
            declaration.start,
            blank(source.slice(statement.start, declaration.start)),
          );
        } else {
          for (const specifier of statement.specifiers as SyntaxNode[]) {
            if (specifier.exportKind !== "type") {
              exported.push([exportedName(specifier.local), exportedName(specifier.exported)]);
            }
          }
          cut(statement.start, statement.end, blank(source.slice(statement.start, statement.end)));
        }
        break;
      }
      case "ExportDefaultDeclaration": {
        const declaration = statement.declaration as SyntaxNode;
        decorated ||= Boolean(declaration.decorators?.length);
        if (
          (declaration.type === "FunctionDeclaration" || declaration.type === "ClassDeclaration") &&
          declaration.id
        ) {
          exported.push([declaration.id.name, "default"]);
          cut(
            statement.start,
            declaration.start,
            blank(source.slice(statement.start, declaration.start)),
          );
        } else {
          exported.push(["__efkitHotDefault", "default"]);
          cut(statement.start, declaration.start, "const __efkitHotDefault = ");
        }
        break;
      }
    }
  }
  if (decorated || exported.length === 0) {
    return undefined;
  }
  code += source.slice(at);
  const names = JSON.stringify(exported.map(([, name]) => name).join(","));
  const bindings = exported.map(
    ([local, name], index) =>
      `const __efkitHot${index} = __efkitHot(${JSON.stringify(name)}, ${local});`,
  );
  const specifiers = exported.map(([, name], index) => `__efkitHot${index} as ${name}`);
  return `${code}
const __efkitHot = (${runtime})(import.meta.hot, ${names});
${bindings.join("\n")}
export { ${specifiers.join(", ")} };
if (import.meta.hot) {
  import.meta.hot.accept(() => {
    if (import.meta.hot.data.efkitHot.stale) {
      import.meta.hot.invalidate("exports that cannot be replaced in place changed");
    }
  });
}
`;
}
