import type { HttpEventContext } from "../types/context.js";
import type { preparePayload } from "./payload-plan.js";

export const httpPayloadPlan = Symbol("http:payload-plan");

export type PayloadContext = HttpEventContext & {
  readonly [httpPayloadPlan]?: ReturnType<typeof preparePayload>;
};
