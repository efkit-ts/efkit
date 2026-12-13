import { documentation } from "@efkit/core";

export const schemaMetadata = Object.freeze({
  operation: documentation.operation,
  // Written once by `BasePayload` and `BaseResponse`; a transport reads them
  // through core's `documentation` without depending on schema.
  responses: documentation.responses,
  payload: documentation.payload,
});
