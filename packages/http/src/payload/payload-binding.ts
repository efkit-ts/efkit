import type { preparePayload } from "./payload-plan.js";
import type { HttpEventContext } from "../types/context.js";

export const httpPayloadPlan = Symbol("http:payload-plan");

export type PayloadContext = HttpEventContext & {
  readonly [httpPayloadPlan]?: ReturnType<typeof preparePayload>;
};
