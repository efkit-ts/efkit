import { codegen } from "@graphql-codegen/core";
import * as typescript from "@graphql-codegen/typescript";
import { buildASTSchema, parse, validateSchema } from "graphql";

export async function graphqlTypes(text: string): Promise<string> {
  const document = parse(text);
  const schema = buildASTSchema(document);
  const errors = validateSchema(schema);
  if (errors.length) {
    throw new TypeError(errors.map((error) => error.message).join("; "));
  }
  return codegen({
    filename: "graphql.ts",
    schema: document,
    schemaAst: schema,
    documents: [],
    plugins: [{ typescript: {} }],
    pluginMap: { typescript },
    config: { enumsAsTypes: true, defaultScalarType: "unknown" },
  });
}
