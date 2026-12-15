import { requestResources } from "./request-resources";
import { RequestUser } from "./request-user";

/** A request-lifetime provider: one value per operation, released when the operation ends. */
export const requestUser = {
  token: RequestUser,
  lifetime: "request" as const,
  *use() {
    requestResources.acquired++;
    return new RequestUser(++requestResources.sequence);
  },
  dispose() {
    requestResources.released++;
  },
};
