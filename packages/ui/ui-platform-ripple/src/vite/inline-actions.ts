import type { SourceEdit, SyntaxNode } from "@efkit/vite/syntax";
import { pruneImports } from "@efkit/vite/syntax";
import type { InlineActionSite } from "./inline-action-sites.js";
import { actionHash } from "./action-hash.js";
import { capturedNames } from "./captured-names.js";
import { inlineActionPrefix } from "./inline-action-name.js";
import { inlineActionSites } from "./inline-action-sites.js";

export interface InlineActionsInput {
  readonly source: string;
  readonly program: SyntaxNode;
  /** The component file's path from the project root, as the runtime registers it. */
  readonly path: string;
  /** The browser build gets a request in place of the body; the server build keeps the body. */
  readonly client: boolean;
}

const clientImports = `import { rpc as __efkitRpc } from "ripple/internal/client";\n`;

const dispatcherImports = [
  `import { serviceKey as __efkitServiceKey } from "@efkit/core";`,
  `import { Dispatcher as __efkitDispatcher } from "@efkit/events";`,
].join("\n");

const dispatchedBody = (name: string) =>
  `export const ${name} = function* (action) {
  const dispatcher = yield* __efkitServiceKey(__efkitDispatcher);
  return yield* dispatcher.dispatchEffect(action._tag, action);
};`;

const actionStub = (hash: string) =>
  `(action, signal) => __efkitRpc(${JSON.stringify(hash)}, [action], { s: signal, r: new Set() })`;

const functionStub = (hash: string) =>
  `(...args) => __efkitRpc(${JSON.stringify(hash)}, args, { r: new Set() })`;

const functions = new Set(["FunctionExpression", "ArrowFunctionExpression"]);

/** The function a `useServerAction` call takes, when it is a function expression whose body starts with `"use server"`. */
function serverFunction(site: InlineActionSite): SyntaxNode {
  const [argument, ...rest] = site.node.arguments as SyntaxNode[];
  const directive = argument?.body?.type === "BlockStatement" ? argument.body.body[0] : undefined;
  if (
    rest.length > 0 ||
    !argument ||
    !functions.has(argument.type) ||
    directive?.type !== "ExpressionStatement" ||
    directive.directive !== "use server"
  ) {
    throw new Error(
      `useServerAction takes one function expression whose body starts with "use server", as in useServerAction(function* (id) { "use server"; … }); to call an action, use useDispatcher(Action)`,
    );
  }
  const captured = capturedNames({ node: argument, parents: [...site.parents, site.node] });
  if (captured.length > 0) {
    throw new Error(
      `a "use server" function runs on the server and cannot read ${captured.join(", ")} from the component: take ${captured.length > 1 ? "them" : "it"} as an argument`,
    );
  }
  return argument;
}

function withoutDirective(source: string, node: SyntaxNode): string {
  const directive = node.body.body[0] as SyntaxNode;
  return source.slice(node.start, directive.start) + source.slice(directive.end, node.end);
}

/**
 * Compiles the server calls of a component. `useDispatcher(Action)` gets a server function that
 * dispatches the action: the server module exports it under a name the runtime registers and
 * passes it as the call's second argument, the browser module passes a request for that name's
 * hash instead. `useServerAction(function* () { "use server"; … })` is hoisted to the server
 * module the same way and replaced by a request in the browser, which drops the imports only the
 * function used. What the server imports, the dispatcher included, never reaches the browser.
 */
export function inlineActions(input: InlineActionsInput): string | undefined {
  const { source, program, path, client } = input;
  const sites = inlineActionSites(program);
  if (sites.length === 0) {
    return undefined;
  }
  const edits: SourceEdit[] = [];
  const exported: string[] = [];
  const cut: SyntaxNode[] = [];
  let dispatches = false;
  sites.forEach((site, index) => {
    const name = `${inlineActionPrefix}${index}`;
    const hash = actionHash(path, name);
    if (site.kind === "useDispatcher") {
      if (site.node.arguments.length !== 1) {
        throw new Error(
          `useDispatcher takes exactly one argument, the action's class, and not ${site.node.arguments.length}`,
        );
      }
      const send = client ? actionStub(hash) : name;
      // The closing parenthesis follows the argument, and a trailing comma may precede it.
      const comma = source
        .slice(0, site.node.end - 1)
        .trimEnd()
        .endsWith(",");
      edits.push({
        start: site.node.end - 1,
        end: site.node.end - 1,
        text: `${comma ? " " : ", "}${send}`,
      });
      if (!client) {
        dispatches = true;
        exported.push(dispatchedBody(name));
      }
      return;
    }
    const fn = serverFunction(site);
    cut.push(fn);
    if (client) {
      edits.push({ start: fn.start, end: fn.end, text: functionStub(hash) });
    } else {
      edits.push({ start: fn.start, end: fn.end, text: name });
      exported.push(`export const ${name} = ${withoutDirective(source, fn)};`);
    }
  });
  if (client && cut.length > 0) {
    edits.push(...pruneImports(program, cut));
  }
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  if (client) {
    return `${clientImports}${code}`;
  }
  return `${code}\n${dispatches ? `${dispatcherImports}\n` : ""}${exported.join("\n")}\n`;
}
