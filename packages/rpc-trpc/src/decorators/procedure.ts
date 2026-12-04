import { SetMetadata, applyDecorators, createToken } from "@efkit/core/extension";
import { On } from "@efkit/events";
import { Schema } from "effect";

export interface TrpcProcedureOptions {
  readonly name: string;
  readonly type: "query" | "mutation";
  readonly input: Schema.Constraint;
  readonly output: Schema.Constraint;
}

const declaration = createToken<TrpcProcedureOptions>("trpc/procedure");

export function TrpcProcedure(options: TrpcProcedureOptions) {
  if (
    !/^[A-Za-z_][A-Za-z0-9_]*$/.test(options.name) ||
    (options.type !== "query" && options.type !== "mutation") ||
    !Schema.isSchema(options.input) ||
    !Schema.isSchema(options.output)
  ) {
    throw new TypeError("Invalid tRPC procedure declaration");
  }
  return applyDecorators(
    On(`trpc:${options.name}`),
    SetMetadata(declaration, Object.freeze({ ...options })),
  );
}

TrpcProcedure.declaration = declaration;
