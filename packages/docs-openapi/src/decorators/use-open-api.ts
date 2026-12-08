import { openApiAdapter } from "@efkit/schema-cli/openapi";
import { UseApiDocument } from "@efkit/schema/extension";

export function UseOpenApi(path = "/openapi.json") {
  return UseApiDocument({ adapter: openApiAdapter, path });
}
