import type { Class, MetadataReader } from "@effex/core/contracts";
import type { RegisteredHttpRoute } from "../types/http.js";
import type { HttpUse } from "../types/http.js";
import type { HttpPayloadOptions } from "../types/payload.js";
import { getPayload } from "./get-payload.js";

/** The payload declared on each handler these uses list. A payload needs an HTTP route. */
export function collectPayloads(
  uses: readonly HttpUse[],
  metadata: MetadataReader,
  routes: readonly RegisteredHttpRoute[],
): Map<Class, HttpPayloadOptions> {
  const routed = new Set(routes.map((route) => route.handler));
  const payloads = new Map<Class, HttpPayloadOptions>();
  for (const handler of new Set(uses.flatMap(({ options }) => options?.handlers ?? []))) {
    const payload = getPayload(handler, metadata);
    if (!payload) {
      continue;
    }
    if (!routed.has(handler)) {
      throw new Error(`${handler.name} declares an HTTP payload without an HTTP route`);
    }
    payloads.set(handler, payload);
  }
  return payloads;
}
