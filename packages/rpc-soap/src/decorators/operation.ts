import { SetMetadata, applyDecorators, createToken } from "@effex/core/extension";
import { On } from "@effex/events";
import { Schema } from "effect";

export interface SoapOperationOptions {
  readonly service: string;
  readonly port: string;
  readonly operation: string;
  readonly input: Schema.Constraint;
  readonly output: Schema.Constraint;
}

const declaration = createToken<SoapOperationOptions>("soap/operation");

export function SoapOperation(options: SoapOperationOptions) {
  if (
    ![options.service, options.port, options.operation].every((name) =>
      /^[A-Za-z_][A-Za-z0-9_]*$/.test(name),
    ) ||
    !Schema.isSchema(options.input) ||
    !Schema.isSchema(options.output)
  ) {
    throw new TypeError("Invalid SOAP operation declaration");
  }
  return applyDecorators(
    On(`soap:${options.service}.${options.port}.${options.operation}`),
    SetMetadata(declaration, Object.freeze({ ...options })),
  );
}

SoapOperation.declaration = declaration;
