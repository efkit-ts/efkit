import { createToken } from "@effex/core/contracts";
import type { HandlerClass } from "@effex/events";

export const httpRequestHandler = createToken<HandlerClass>("http:request-handler");
