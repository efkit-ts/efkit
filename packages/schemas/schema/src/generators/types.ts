import type { ModuleClass, ModuleGraph } from "@efkit/core/contracts";

export type SchemaType = "openapi" | "proto" | "asyncapi" | "graphql" | "openrpc";

export type GeneratedFile =
  | { readonly kind: "text"; readonly path: string; readonly content: string }
  | { readonly kind: "document"; readonly path: string; readonly document: unknown };

export interface SchemaGenerator {
  readonly type: SchemaType;
  generate(graph: ModuleGraph, owner: ModuleClass | undefined): readonly GeneratedFile[];
}
