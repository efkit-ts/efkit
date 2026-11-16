import { createToken } from "@effex/core/contracts";
import type { HttpRouteDefinition } from "../types/http.js";

export const httpRoute = createToken<HttpRouteDefinition>("http:route");
