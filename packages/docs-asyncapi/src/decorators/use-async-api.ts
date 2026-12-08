import { asyncApiAdapter } from "@efkit/schema-cli/asyncapi";
import { UseApiDocument } from "@efkit/schema/extension";

export function UseAsyncApi(path = "/asyncapi.json") {
  return UseApiDocument({ adapter: asyncApiAdapter, path });
}
