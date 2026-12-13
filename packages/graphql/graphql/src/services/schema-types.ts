import type { SchemaRepresentation } from "effect";
import type {
  DefinitionNode,
  FieldDefinitionNode,
  InputValueDefinitionNode,
  NamedTypeNode,
  TypeNode,
} from "graphql";
import { Kind } from "graphql";

type Representation = SchemaRepresentation.Representation;
type Document = SchemaRepresentation.Document;

const name = (value: string) => ({ kind: Kind.NAME, value }) as const;
const named = (value: string): NamedTypeNode => ({ kind: Kind.NAMED_TYPE, name: name(value) });

function validName(value: string, location: string): string {
  if (!/^[_A-Za-z][_0-9A-Za-z]*$/.test(value) || value.startsWith("__")) {
    throw new TypeError(`Invalid GraphQL name "${value}" at ${location}`);
  }
  return value;
}

function identifier(representation: Representation, fallback: string): string {
  if (!("annotations" in representation)) {
    return fallback;
  }
  const annotations = representation.annotations;
  const value = annotations?.["~identifier"] ?? annotations?.identifier;
  return typeof value === "string" ? value : fallback;
}

function shape(node: Representation, document: Document, seen = new Set<string>()): unknown {
  switch (node._tag) {
    case "Reference": {
      if (seen.has(node.$ref)) {
        return ["recursive", node.$ref];
      }
      const target = document.references[node.$ref];
      if (!target) {
        throw new TypeError(`Missing Effect schema reference ${node.$ref}`);
      }
      const next = new Set(seen);
      next.add(node.$ref);
      return ["reference", node.$ref, shape(target, document, next)];
    }
    case "Suspend":
      return shape(node.thunk, document, seen);
    case "Objects":
      return [
        node._tag,
        node.propertySignatures.map((property) => [
          String(property.name),
          property.isOptional,
          shape(property.type, document, seen),
        ]),
        node.indexSignatures.length,
      ];
    case "Arrays":
      return [
        node._tag,
        node.elements.map((element) => shape(element.type, document, seen)),
        node.rest.map((part) => shape(part, document, seen)),
      ];
    case "Union":
      return [node._tag, node.types.map((part) => shape(part, document, seen))];
    default:
      return [node._tag];
  }
}

/** Builds GraphQL AST types from Effect's encoded schema representations. */
export class GraphqlSchemaTypes {
  readonly #definitions = new Map<string, DefinitionNode>();
  readonly #shapes = new Map<string, string>();
  readonly #referenceNames = new WeakMap<Document, Map<string, string>>();

  definitions(): readonly DefinitionNode[] {
    return [...this.#definitions.values()];
  }

  type(document: Document, fallback: string, input: boolean): TypeNode {
    return this.#type(document.representation, document, fallback, input, false);
  }

  #type(
    node: Representation,
    document: Document,
    fallback: string,
    input: boolean,
    optional: boolean,
  ): TypeNode {
    if (node._tag === "Suspend") {
      return this.#type(node.thunk, document, fallback, input, optional);
    }
    if (node._tag === "Reference") {
      const target = document.references[node.$ref];
      if (!target) {
        throw new TypeError(`Missing Effect schema reference ${node.$ref} at ${fallback}`);
      }
      let names = this.#referenceNames.get(document);
      if (!names) {
        names = new Map();
        this.#referenceNames.set(document, names);
      }
      const key = `${input ? "input" : "output"}:${node.$ref}`;
      const typeName = names.get(key) ?? identifier(target, fallback);
      names.set(key, typeName);
      return this.#type(target, document, typeName, input, optional);
    }
    if (node._tag === "Union") {
      const values = node.types.filter((part) => part._tag !== "Null" && part._tag !== "Undefined");
      if (values.length !== 1 || values.length === node.types.length) {
        throw new TypeError(`Unsupported GraphQL union at ${fallback}`);
      }
      return this.#type(values[0]!, document, fallback, input, true);
    }
    const result = this.#base(node, document, fallback, input);
    return optional ? result : { kind: Kind.NON_NULL_TYPE, type: result };
  }

  #base(
    node: Representation,
    document: Document,
    fallback: string,
    input: boolean,
  ): NamedTypeNode | import("graphql").ListTypeNode {
    switch (node._tag) {
      case "String":
        return named("String");
      case "Boolean":
        return named("Boolean");
      case "Number":
        return named("Float");
      case "Arrays":
        if (node.elements.length || node.rest.length !== 1) {
          throw new TypeError(`Unsupported GraphQL tuple at ${fallback}`);
        }
        return {
          kind: Kind.LIST_TYPE,
          type: this.#type(node.rest[0]!, document, `${fallback}Item`, input, false),
        };
      case "Objects":
        return this.#object(node, document, identifier(node, fallback), input);
      default:
        throw new TypeError(`Unsupported Effect schema ${node._tag} at ${fallback}`);
    }
  }

  #object(
    node: SchemaRepresentation.Objects,
    document: Document,
    requested: string,
    input: boolean,
  ): NamedTypeNode {
    if (node.indexSignatures.length) {
      throw new TypeError(`Unsupported GraphQL record at ${requested}`);
    }
    const typeName = validName(input ? `${requested}Input` : requested, requested);
    if (["Query", "Mutation", "String", "Boolean", "Float", "Int", "ID"].includes(typeName)) {
      throw new TypeError(`GraphQL type name ${typeName} is reserved`);
    }
    const fingerprint = JSON.stringify(shape(node, document));
    const previous = this.#shapes.get(typeName);
    if (previous !== undefined) {
      if (previous !== fingerprint) {
        throw new TypeError(`Conflicting GraphQL type ${typeName} at ${requested}`);
      }
      return named(typeName);
    }
    this.#shapes.set(typeName, fingerprint);
    const fields = node.propertySignatures.map((property) => {
      if (typeof property.name !== "string") {
        throw new TypeError(`Unsupported GraphQL symbol field at ${typeName}`);
      }
      const field = validName(property.name, typeName);
      const childName = `${typeName}${field[0]!.toUpperCase()}${field.slice(1)}`;
      const type = this.#type(property.type, document, childName, input, property.isOptional);
      return input
        ? ({
            kind: Kind.INPUT_VALUE_DEFINITION,
            name: name(field),
            type,
          } satisfies InputValueDefinitionNode)
        : ({ kind: Kind.FIELD_DEFINITION, name: name(field), type } satisfies FieldDefinitionNode);
    });
    const definition: DefinitionNode = input
      ? {
          kind: Kind.INPUT_OBJECT_TYPE_DEFINITION,
          name: name(typeName),
          fields: fields as readonly InputValueDefinitionNode[],
        }
      : {
          kind: Kind.OBJECT_TYPE_DEFINITION,
          name: name(typeName),
          fields: fields as readonly FieldDefinitionNode[],
        };
    this.#definitions.set(typeName, definition);
    return named(typeName);
  }
}
