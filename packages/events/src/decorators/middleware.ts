import { SetMetadata } from "@effex/core";
import { eventMetadata } from "../metadata/metadata-keys.js";

export function Middleware() {
  return SetMetadata(eventMetadata.middleware, true);
}
