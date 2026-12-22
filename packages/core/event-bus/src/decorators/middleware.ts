import { SetMetadata } from "@efkit/core";
import { eventMetadata } from "../metadata/metadata-keys.js";

export function Middleware() {
  return SetMetadata(eventMetadata.middleware, true);
}
