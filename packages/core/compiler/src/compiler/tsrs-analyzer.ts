import type { Node, SourceFile } from "tsrs/ast";
import type { API, Checker, Program, Symbol as TypeSymbol } from "tsrs/async";
import { realpathSync } from "node:fs";
import {
  SyntaxKind,
  isClassDeclaration,
  isDecorator,
  isImportDeclaration,
  isStringLiteral,
} from "tsrs/ast";
import { SymbolFlags } from "tsrs/async";
import type { ServiceEntry } from "../types/compiler.js";
import type { LazyTypes } from "./service-access.js";
import { children } from "./children.js";
import { serviceAccess } from "./service-access.js";

/** The canonical export of an `@efkit/core` entry, as `source` resolves the package. */
async function coreExport(
  program: Program,
  checker: Checker,
  source: SourceFile,
  entry: string,
  name: string,
): Promise<TypeSymbol | undefined> {
  // A file without imports cannot reach the export, even through a local re-export.
  const specifier = source.statements.find(isImportDeclaration)?.moduleSpecifier;
  if (!specifier || !isStringLiteral(specifier)) {
    return undefined;
  }
  const mode = await program.getModeForUsageLocation(source.fileName, specifier);
  const resolved = await program.getResolvedModule(source.fileName, entry, mode);
  const module = resolved && (await program.getSourceFile(resolved.resolvedFileName));
  const owner = module && (await checker.getSymbolOfSourceFile(module.fileName));
  const member = owner && (await checker.getMemberInModuleExports(owner, name));
  if (!member) {
    return undefined;
  }
  const canonical =
    member.flags & SymbolFlags.Alias ? await checker.getAliasedSymbol(member) : member;
  return (await checker.isUnknownSymbol(canonical)) ? undefined : canonical;
}

export async function analyze(
  api: API,
  config: string,
): Promise<Map<string, readonly ServiceEntry[]>> {
  const snapshot = await api.createSnapshot({ openProjects: [config] });
  const project = snapshot.getConfiguredProject(config);
  if (!project) {
    throw new Error(`Cannot open compiler project: ${config}`);
  }
  const { program, checker } = project;
  const result = new Map<string, ServiceEntry[]>();
  for (const name of await program.getSourceFileNames()) {
    if (name.includes("/node_modules/") || /\.d\.[cm]?ts$/.test(name)) {
      continue;
    }
    const source = await program.getSourceFile(name);
    if (!source) {
      continue;
    }
    const entries: ServiceEntry[] = [];
    // Resolved once per file, on its first class.
    let canonical: TypeSymbol | undefined;
    let lazy: LazyTypes | undefined;
    let resolved = false;
    const visit = async (node: Node): Promise<void> => {
      if (
        isClassDeclaration(node) &&
        !node.modifiers?.some((modifier) => modifier.kind === SyntaxKind.DeclareKeyword)
      ) {
        if (!resolved) {
          canonical = await coreExport(program, checker, source, "@efkit/core", "serviceKey");
          lazy = {
            generator: await coreExport(program, checker, source, "@efkit/core", "LazyGenerator"),
            options: await coreExport(
              program,
              checker,
              source,
              "@efkit/core/extension",
              "LazyOptions",
            ),
          };
          resolved = true;
        }
        const services = await serviceAccess(node, checker, canonical, lazy!);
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
      for (const child of children(node)) {
        await visit(child);
      }
    };
    await visit(source);
    if (entries.length) {
      result.set(realpathSync(source.fileName), entries);
    }
  }
  return result;
}
