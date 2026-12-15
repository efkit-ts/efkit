interface Node {
  readonly type: string;
  readonly [key: string]: any;
}

const bindingNames = (pattern: Node): string[] =>
  pattern.type === "Identifier" ? [pattern.name] : [];

export interface ActionExports {
  /** Whether the module's first statement is the `"use server"` directive. */
  readonly serverFile: boolean;
  readonly names: readonly string[];
  /** Exports a stub cannot stand for: a default export, or a re-export from another module. */
  readonly unsupported: readonly string[];
}

/** What an action file exports, read from its program. */
export function actionExports(program: Node): ActionExports {
  const first = program.body[0] as Node | undefined;
  const names: string[] = [];
  const unsupported: string[] = [];
  for (const statement of program.body as Node[]) {
    if (statement.type === "ExportDefaultDeclaration") {
      unsupported.push("export default");
    } else if (statement.type === "ExportAllDeclaration") {
      unsupported.push("export *");
    } else if (statement.type === "ExportNamedDeclaration") {
      const declaration = statement.declaration as Node | null;
      if (statement.source) {
        unsupported.push("export … from");
      } else if (declaration?.type === "VariableDeclaration") {
        for (const declarator of declaration.declarations as Node[]) {
          names.push(...bindingNames(declarator.id));
        }
      } else if (declaration?.id) {
        names.push(declaration.id.name);
      } else {
        for (const specifier of statement.specifiers as Node[]) {
          names.push(specifier.exported.name ?? specifier.exported.value);
        }
      }
    }
  }
  return {
    serverFile: first?.type === "ExpressionStatement" && first.directive === "use server",
    names,
    unsupported,
  };
}
