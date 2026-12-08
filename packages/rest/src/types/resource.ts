import type { Schema } from "effect";

export interface ResourceDefinition {
  readonly name: string;
  readonly plural: string;
  readonly schema: Schema.Constraint;
  readonly idSchema: Schema.Constraint;
  readonly parent: ResourceDefinition | undefined;
}

export interface ResourceOptions<
  N extends string = string,
  I extends Schema.Constraint = Schema.Constraint,
  P extends ResourceDefinition | undefined = ResourceDefinition | undefined,
> {
  readonly name: N;
  readonly plural?: string;
  readonly idSchema?: I;
  readonly parent?: P;
}

export interface RestActionOptions {
  /** Set false to declare only the route and its payload, with no built-in response. */
  readonly response?: boolean;
}
