import { asyncApiAdapter } from "@efkit/schema-cli/asyncapi";
import { UseApiDocument } from "@efkit/schema/http";

export function UseAsyncApi(path = "/asyncapi.json") {
  return UseApiDocument({ adapter: asyncApiAdapter, path });
}
