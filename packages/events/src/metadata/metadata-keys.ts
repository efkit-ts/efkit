import { createToken } from "@effex/core/contracts";
import type { Class } from "@effex/core/contracts";
import type { MiddlewareRegistration } from "../types/events.js";

export const eventMetadata = {
  event: createToken<Class<object>>("events:handler"),
  methods: createToken<readonly string[]>("events:stage-methods"),
  attached: createToken<readonly MiddlewareRegistration[]>("events:attached-middleware"),
};
