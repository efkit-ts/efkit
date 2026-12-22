import { requestResources } from "./request-resources";
import { RequestUser } from "./request-user";

class RequestedUser extends RequestUser {
  constructor() {
    requestResources.acquired++;
    super(++requestResources.sequence);
  }
}

/** A request-lifetime provider: one value per operation, released when the operation ends. */
export const requestUser = {
  token: RequestUser,
  lifetime: "request" as const,
  use: RequestedUser,
  dispose() {
    requestResources.released++;
  },
};
