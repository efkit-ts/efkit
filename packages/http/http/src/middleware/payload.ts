import { Middleware, OnStage } from "@efkit/events";
import * as Effect from "effect/Effect";
import type { PayloadContext } from "../payload/payload-binding.js";
import type { HttpEventContext } from "../types/context.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import { HttpRequestLifecycle } from "../events/request-lifecycle.js";
import { httpPayloadPlan } from "../payload/payload-binding.js";
import { preparePayload } from "../payload/payload-plan.js";

@Middleware()
export class HttpPayloadMiddleware {
  @OnStage(HttpRequestLifecycle, "validate")
  validate(context: HttpEventContext, options: HttpPayloadOptions) {
    const scoped: PayloadContext = context;
    const plan = scoped[httpPayloadPlan];
    return plan?.options === options
      ? plan.validate(context)
      : Effect.suspend(() => preparePayload(options, plan?.parsers).validate(context));
  }
}
