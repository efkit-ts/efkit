import type { SourceEdit } from "./source-edit.js";
import type { SyntaxNode } from "./syntax-node.js";
import { actionHash } from "./action-hash.js";
import { capturedNames } from "./captured-names.js";
import { inlineActionPrefix } from "./inline-action-name.js";
import { inlineActionSites } from "./inline-action-sites.js";
import { pruneImports } from "./prune-imports.js";

export interface InlineActionsInput {
  readonly source: string;
  readonly program: SyntaxNode;
  /** The component file's path from the project root, as the runtime registers it. */
  readonly path: string;
  /** The browser build gets calls in place of the bodies; the server build keeps the bodies. */
  readonly client: boolean;
}

const imports = [
  `import { Effect as __efkitEffect } from "effect";`,
  `import { rpc as __efkitRpc } from "ripple/internal/client";`,
].join("\n");

const call = (hash: string) =>
  `(...args) => __efkitEffect.tryPromise({ try: (signal) => __efkitRpc(${JSON.stringify(hash)}, args, { s: signal, r: new Set() }), catch: (error) => error })`;

function withoutDirective(source: string, node: SyntaxNode): string {
  const directive = node.body.body[0] as SyntaxNode;
  return source.slice(node.start, directive.start) + source.slice(directive.end, node.end);
}

/**
 * Moves each `"use server"` function of a component out of its browser module. The server module
 * exports the function under a name the runtime registers; the browser module calls it by that
 * name's hash and drops the imports only the function used.
 */
export function inlineActions(input: InlineActionsInput): string | undefined {
  const { source, program, path, client } = input;
  const sites = inlineActionSites(program);
  if (sites.length === 0) {
    return undefined;
  }
  const edits: SourceEdit[] = [];
  const exported: string[] = [];
  sites.forEach((site, index) => {
    const { node } = site;
    if (node.type === "FunctionDeclaration" || node.body.type !== "BlockStatement") {
      throw new Error(
        `a "use server" function must be a function expression, as in useEffectCallback(function* () { "use server"; … })`,
      );
    }
    const captured = capturedNames(site);
    if (captured.length > 0) {
      throw new Error(
        `a "use server" function runs on the server and cannot read ${captured.join(", ")} from the component: take ${captured.length > 1 ? "them" : "it"} as an argument`,
      );
    }
    const name = `${inlineActionPrefix}${index}`;
    if (client) {
      edits.push({ start: node.start, end: node.end, text: call(actionHash(path, name)) });
    } else {
      edits.push({ start: node.start, end: node.end, text: name });
      exported.push(`export const ${name} = ${withoutDirective(source, node)};`);
    }
  });
  if (client) {
    edits.push(
      ...pruneImports(
        program,
        sites.map((site) => site.node),
      ),
    );
  }
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  return client ? `${imports}\n${code}` : `${code}\n${exported.join("\n")}\n`;
}
