import type { SourceEdit, SyntaxNode } from "@efkit/vite/syntax";
import { walk } from "@efkit/vite/syntax";
import { declaredIn } from "./lazy-props-names.js";

/** Marks a component whose props are read when they are used, so new props reach it in place. */
const lazyPropsMarker = 'Symbol.for("efkit.lazyProps")';

/** The props of a component written `function C({ a, b })`, by local name, when each is a plain name. */
function simpleProps(component: SyntaxNode): Map<string, string> | undefined {
  const [param, ...rest] = component.params as SyntaxNode[];
  if (rest.length > 0 || param?.type !== "ObjectPattern" || param.properties.length === 0) {
    return undefined;
  }
  const props = new Map<string, string>();
  for (const property of param.properties as SyntaxNode[]) {
    if (
      property.type !== "Property" ||
      property.computed ||
      property.key.type !== "Identifier" ||
      property.value.type !== "Identifier"
    ) {
      return undefined;
    }
    props.set(property.value.name, property.key.name);
  }
  return props;
}

/** Whether an identifier at `parents` is a name read, and not a key, a member or a label. */
function isRead(node: SyntaxNode, parent: SyntaxNode | undefined): boolean {
  if (!parent) {
    return true;
  }
  switch (parent.type) {
    case "MemberExpression":
      return !(parent.property === node && !parent.computed);
    case "Property":
      return !(parent.key === node && !parent.computed && !parent.shorthand);
    case "PropertyDefinition":
    case "MethodDefinition":
      return !(parent.key === node && !parent.computed);
    case "LabeledStatement":
    case "BreakStatement":
    case "ContinueStatement":
      return parent.label !== node;
    default:
      return true;
  }
}

/** The edits that make one component read its props when it uses them, or nothing when it cannot. */
function lazyComponent(component: SyntaxNode): SourceEdit[] | undefined {
  const props = simpleProps(component);
  if (!props) {
    return undefined;
  }
  const own = declaredIn(component.body);
  if ([...props.keys()].some((name) => own.has(name) || name === "__props")) {
    return undefined;
  }
  const edits: SourceEdit[] = [
    { start: component.params[0].start, end: component.params[0].end, text: "__props" },
  ];
  let supported = true;
  walk(component.body, (node, parents) => {
    const parent = parents.at(-1);
    if (node.type === "JSXIdentifier" && props.has(node.name) && /^[A-Z]/.test(node.name)) {
      // A prop used as a component tag, such as `<Child />` from `{ Child }`, is left as it is.
      supported = false;
    }
    if (
      (node.type === "AssignmentExpression" &&
        node.left.type === "Identifier" &&
        props.has(node.left.name)) ||
      (node.type === "UpdateExpression" &&
        node.argument.type === "Identifier" &&
        props.has(node.argument.name))
    ) {
      supported = false;
    }
    if (node.type === "Identifier" && props.has(node.name) && isRead(node, parent)) {
      const read = `__props.${props.get(node.name)}`;
      // `{ data }` in an object is `{ data: __props.data }`.
      const shorthand = parent?.type === "Property" && parent.shorthand && parent.value === node;
      if (
        !(
          parent?.type === "Property" &&
          parent.shorthand &&
          parent.key === node &&
          parent.value !== node
        )
      ) {
        edits.push({
          start: node.start,
          end: node.end,
          text: shorthand ? `${node.name}: ${read}` : read,
        });
      }
    }
  });
  return supported ? edits : undefined;
}

/**
 * Rewrites the components of a `.tsrx` module that destructure plain props into components that
 * read each prop where it is used, and marks them. A prop that changes is then followed in place by
 * the part of the component that reads it, as a prop read through `props.name` is. A component
 * with a default, a rest, a nested pattern, a shadowed or assigned prop, or a prop used as a tag
 * is left as it is and unmarked.
 */
export function lazyProps(source: string, program: SyntaxNode): string | undefined {
  const edits: SourceEdit[] = [];
  const marked: string[] = [];
  for (const statement of program.body as SyntaxNode[]) {
    const component =
      statement.type === "ExportNamedDeclaration" || statement.type === "ExportDefaultDeclaration"
        ? statement.declaration
        : statement;
    if (component?.type !== "FunctionDeclaration" || component.body?.type !== "JSXCodeBlock") {
      continue;
    }
    const changes = lazyComponent(component);
    if (changes && component.id) {
      edits.push(...changes);
      marked.push(component.id.name);
    }
  }
  if (edits.length === 0) {
    return undefined;
  }
  let code = source;
  for (const edit of edits.sort((a, b) => b.start - a.start)) {
    code = code.slice(0, edit.start) + edit.text + code.slice(edit.end);
  }
  const assignments = marked.map((name) => `${name}[${lazyPropsMarker}] = true;`);
  return `${code}\n${assignments.join("\n")}\n`;
}
