import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { API, SymbolFlags } from "tsrs/sync";
import { isClassDeclaration, isConstructorDeclaration, isTypeReferenceNode } from "tsrs/ast";

describe("tsrs constructor analysis", () => {
  it("distinguishes imported class aliases from erased interfaces", () => {
    using api = new API({ cwd: process.cwd() });
    const config = fileURLToPath(new URL("../../../tsconfig.json", import.meta.url));
    const snapshot = api.createSnapshot({ openProjects: [config] });
    const project = snapshot.getConfiguredProject(config);
    if (!project) {
      throw new Error("Missing compiler project");
    }
    const source = project.program.getSourceFile(
      fileURLToPath(new URL("./fixtures/proof.ts", import.meta.url)),
    );
    if (!source) {
      throw new Error("Missing fixture source");
    }
    const kinds: boolean[] = [];
    for (const statement of source.statements) {
      if (!isClassDeclaration(statement)) {
        continue;
      }
      const constructor = statement.members.find(isConstructorDeclaration);
      const type = constructor?.parameters[0]?.type;
      if (!type || !isTypeReferenceNode(type)) {
        throw new Error("Missing constructor type");
      }
      let symbol = project.checker.getSymbolAtLocation(type.typeName);
      if (!symbol) {
        throw new Error("Missing constructor symbol");
      }
      if (symbol.flags & SymbolFlags.Alias) {
        symbol = project.checker.getAliasedSymbol(symbol);
      }
      kinds.push(Boolean(symbol.flags & SymbolFlags.Class));
    }
    expect(kinds).toEqual([true, false]);
  });
});
