import type { HttpPayloadOptions, RegisteredHttpRoute } from "@efkit/http";
import type * as Schema from "effect/Schema";

export interface HttpDeclaration {
  readonly handlerName: string;
  readonly method: RegisteredHttpRoute["method"];
  readonly path: string;
  readonly payload: HttpPayloadOptions | undefined;
  readonly responses: readonly { readonly status?: number; readonly model: unknown }[];
  readonly operation: Readonly<Record<string, unknown>> | undefined;
}

export interface MessageDeclaration {
  readonly ownerName: string;
  readonly handlerName: string;
  readonly name: string;
  readonly addresses: readonly string[];
  readonly model: Schema.Constraint;
  readonly summary: string | undefined;
  readonly description: string | undefined;
}
