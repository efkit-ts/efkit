import type { Node, SourceFile } from "tsrs/ast";
import type { Checker, Program, Symbol as TypeSymbol } from "tsrs/sync";
import { realpathSync } from "node:fs";
import {
  SyntaxKind,
  isClassDeclaration,
  isDecorator,
  isImportDeclaration,
  isStringLiteral,
} from "tsrs/ast";
import { API, SymbolFlags } from "tsrs/sync";
import type { ServiceEntry } from "../types/compiler.js";
import type { LazyTypes } from "./service-access.js";
import { serviceAccess } from "./service-access.js";

/** The canonical export of an `@efkit/core` entry, as `source` resolves the package. */
function coreExport(
  program: Program,
  checker: Checker,
  source: SourceFile,
  entry: string,
  name: string,
): TypeSymbol | undefined {
  // A file without imports cannot reach the export, even through a local re-export.
  const specifier = source.statements.find(isImportDeclaration)?.moduleSpecifier;
  if (!specifier || !isStringLiteral(specifier)) {
    return undefined;
  }
  const mode = program.getModeForUsageLocation(source.fileName, specifier);
  const resolved = program.getResolvedModule(source.fileName, entry, mode);
  const module = resolved && program.getSourceFile(resolved.resolvedFileName);
  const owner = module && checker.getSymbolOfSourceFile(module.fileName);
  const member = owner && checker.getMemberInModuleExports(owner, name);
  if (!member) {
    return undefined;
  }
  const canonical = member.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(member) : member;
  return checker.isUnknownSymbol(canonical) ? undefined : canonical;
}

export function analyze(api: API, config: string): Map<string, readonly ServiceEntry[]> {
  const snapshot = api.createSnapshot({ openProjects: [config] });
  const project = snapshot.getConfiguredProject(config);
  if (!project) {
    throw new Error(`Cannot open compiler project: ${config}`);
  }
  const { program, checker } = project;
  const result = new Map<string, ServiceEntry[]>();
  for (const name of program.getSourceFileNames()) {
    if (name.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(name)) {
      continue;
    }
    const source = program.getSourceFile(name);
    if (!source) {
      continue;
    }
    const entries: ServiceEntry[] = [];
    // Resolved once per file, on its first class.
    let canonical: TypeSymbol | undefined;
    let lazy: LazyTypes | undefined;
    let resolved = false;
    const visit = (node: Node): void => {
      if (
        isClassDeclaration(node) &&
        !node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword)
      ) {
        if (!resolved) {
          canonical = coreExport(program, checker, source, "@efkit/core", "serviceKey");
          lazy = {
            generator: coreExport(program, checker, source, "@efkit/core", "LazyGenerator"),
            options: coreExport(program, checker, source, "@efkit/core/extension", "LazyOptions"),
          };
          resolved = true;
        }
        const services = serviceAccess(node, checker, canonical, lazy!);
        if (services) {
          const decorators = node.modifiers?.filter(isDecorator) ?? [];
          const first = decorators[0];
          entries.push({
            name: node.name?.text ?? "(anonymous)",
            position: decorators.at(-1)?.end ?? node.getStart(),
            ...(first ? { outerPosition: first.getStart() } : {}),
            ...services,
          });
        }
      }
      node.forEachChild(visit);
    };
    visit(source);
    if (entries.length) {
      result.set(realpathSync(source.fileName), entries);
    }
  }
  return result;
}
