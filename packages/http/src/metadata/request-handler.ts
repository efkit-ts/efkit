import type { HandlerClass } from "@effex/events";
import { createToken } from "@effex/core/contracts";

export const httpRequestHandler = createToken<HandlerClass>("http:request-handler");
